import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ROLES_KEY } from '../../src/common/guards/roles.guard';
import { PUBLIC_ROUTE } from '../../src/common/guards/session.guard';

export interface DiscoveredRoute {
  method: string;
  path: string;
  public: boolean;
  // Vai trò khai bằng @Roles() ở route hoặc controller (route thắng); undefined khi không giới hạn.
  roles: readonly string[] | undefined;
}

const joinPath = (...parts: string[]): string => `/${parts.join('/').split('/').filter(Boolean).join('/')}`;

// PATH_METADATA có thể là chuỗi hoặc mảng chuỗi (một route phục vụ nhiều đường dẫn). Kiểu khác (regex...) không thể so tiền tố nên ném lỗi:
// im lặng bỏ qua sẽ để lọt route không có @Roles.
function pathsOf(meta: unknown): string[] {
  const list = Array.isArray(meta) ? meta : [meta];
  return list.map((entry) => {
    if (typeof entry !== 'string') throw new Error(`Đường dẫn route không phải chuỗi: ${String(entry)}`);
    return entry;
  });
}

// Mọi route của app đang chạy, đọc từ metadata của mọi controller trong mọi module (kể cả handler kế thừa từ lớp cha).
export function discoverRoutes(app: NestExpressApplication): DiscoveredRoute[] {
  const routes: DiscoveredRoute[] = [];
  for (const module of app.get(ModulesContainer).values()) {
    for (const wrapper of module.controllers.values()) {
      const type = wrapper.metatype as (new (...args: never[]) => object) | null;
      if (!type) continue;
      // Nest quét cả chuỗi prototype: handler của lớp cha (controller extends base) cũng là route.
      const names = new Set<string>();
      for (let proto: object | null = type.prototype; proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
        for (const name of Object.getOwnPropertyNames(proto)) names.add(name);
      }
      for (const name of names) {
        const handler = (type.prototype as Record<string, unknown>)[name];
        if (name === 'constructor' || typeof handler !== 'function') continue;
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as number | undefined;
        if (method === undefined) continue;
        for (const base of pathsOf(Reflect.getMetadata(PATH_METADATA, type) ?? '')) {
          for (const own of pathsOf(Reflect.getMetadata(PATH_METADATA, handler) ?? '')) {
            routes.push({
              method: RequestMethod[method]!,
              path: joinPath(base, own),
              public: Reflect.getMetadata(PUBLIC_ROUTE, handler) === true || Reflect.getMetadata(PUBLIC_ROUTE, type) === true,
              roles: (Reflect.getMetadata(ROLES_KEY, handler) ?? Reflect.getMetadata(ROLES_KEY, type)) as readonly string[] | undefined,
            });
          }
        }
      }
    }
  }
  return routes;
}
