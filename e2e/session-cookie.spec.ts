import { expect, test } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setSessionCookie } from '../apps/api/src/common/session-cookie';

const TOKEN = 'tok-e2e-0123456789';

let server: Server;
let origin: string;

test.beforeAll(async () => {
  // Route thử: cấp cookie phiên bằng setSessionCookie, trả một trang trống.
  server = createServer((request, response) => {
    if (request.url === '/issue') {
      // 127.0.0.1 là ngữ cảnh an toàn của trình duyệt nên Secure vẫn được nhận qua HTTP.
      setSessionCookie(response, TOKEN, new Date(Date.now() + 3600_000));
    }
    response.setHeader('Content-Type', 'text/html');
    response.end('<!doctype html><title>route thử</title>');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('SPEC-4/AC-80: script của trang không đọc được token phiên từ document.cookie, localStorage, sessionStorage', async ({ page, context }, testInfo) => {
  const response = await page.goto(`${origin}/issue`);

  // Thuộc tính cookie kiểm ngay ở tiêu đề Set-Cookie của máy chủ, không phụ thuộc trình duyệt có nhận cookie Secure qua HTTP hay không.
  const setCookie = (await response!.allHeaders())['set-cookie'] ?? '';
  expect(setCookie).toContain(`=${TOKEN}`);
  for (const attribute of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) expect(setCookie).toContain(attribute);

  // WebKit bản Linux (CI) không nhận cookie Secure qua HTTP dù là 127.0.0.1, nên chỉ ở đó bỏ qua kiểm cookie đã lưu; mọi trình duyệt khác vẫn kiểm đủ.
  const [cookie] = await context.cookies(origin);
  if (!(testInfo.project.name.startsWith('webkit') && process.platform === 'linux')) {
    expect(cookie).toMatchObject({ value: TOKEN, httpOnly: true, secure: true, sameSite: 'Strict', path: '/' });
  }

  const seenByScript = await page.evaluate(() =>
    JSON.stringify({ cookie: document.cookie, local: { ...localStorage }, session: { ...sessionStorage } }),
  );
  expect(seenByScript).not.toContain(TOKEN);
  expect(await page.evaluate(() => document.cookie)).toBe('');
});

test('SPEC-4/AC-80: web không lưu token vào localStorage hay sessionStorage', async ({ page }) => {
  await page.goto('/');
  const stores = await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length }));
  expect(stores).toEqual({ local: 0, session: 0 });
});
