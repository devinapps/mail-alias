import type { RouteObject } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FORBIDDEN_OPS_ACTIONS } from '../../api/test/security/forbidden-ops-actions';
import { routes } from './routes';

// PLAN-5/TK-19, SPEC-4/R-23: app không có màn hình vận hành. Đối chiếu mọi đường dẫn màn hình với cùng danh sách cấm của test API,
// nên màn hình mới trùng một việc vận hành tự làm test này đỏ.
const pathsOf = (list: readonly RouteObject[]): string[] =>
  list.flatMap((route) => [...(route.path === undefined ? [] : [route.path]), ...pathsOf(route.children ?? [])]);

describe('web không có màn hình vận hành (PLAN-5/TK-19)', () => {
  it('SPEC-4/AC-38 không đường dẫn màn hình nào làm việc vận hành, kể cả công tắc bằng chứng mời mail', () => {
    const paths = pathsOf(routes);
    expect(paths).toContain('/admin');
    expect(paths.filter((path) => FORBIDDEN_OPS_ACTIONS.some((action) => action.pattern.test(path)))).toEqual([]);
    expect(paths.filter((path) => /\/ops\b|operator|van-hanh/i.test(path))).toEqual([]);
  });
});
