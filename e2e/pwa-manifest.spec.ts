import { expect, test, type Page } from '@playwright/test';
import { mockAuth } from './support/auth-mock';

// PLAN-11/TK-02, SPEC-12: manifest, icon và các thẻ link ở index.html. `request` của Playwright không mang cookie nên là lấy tệp không có phiên (SPEC-12/R-06, P-01).
const PNG_SIGNATURE = '89504e470d0a1a0a';
const pngSize = (body: Buffer) => ({ type: body.subarray(0, 8).toString('hex'), width: body.readUInt32BE(16), height: body.readUInt32BE(20) });

const headLinks = (page: Page, rel: string) => page.locator(`head link[rel="${rel}"]`);

test.describe('SPEC-12/AC-01 thẻ link ở <head>', () => {
  test('chưa đăng nhập, mở /login: đúng một link manifest và một link apple-touch-icon', async ({ page }) => {
    await mockAuth(page, { session: 'anonymous' });
    await page.goto('/login');
    await expect(headLinks(page, 'manifest')).toHaveCount(1);
    await expect(headLinks(page, 'manifest')).toHaveAttribute('href', '/manifest.webmanifest');
    await expect(headLinks(page, 'apple-touch-icon')).toHaveCount(1);
    await expect(headLinks(page, 'apple-touch-icon')).toHaveAttribute('href', '/icons/apple-touch-icon.png');
  });

  test('alias đã đăng nhập, mở /: đúng một link manifest và một link apple-touch-icon', async ({ page }) => {
    await mockAuth(page, { session: 'alias' });
    await page.goto('/');
    await expect(page.locator('#root')).not.toBeEmpty();
    await expect(headLinks(page, 'manifest')).toHaveCount(1);
    await expect(headLinks(page, 'manifest')).toHaveAttribute('href', '/manifest.webmanifest');
    await expect(headLinks(page, 'apple-touch-icon')).toHaveCount(1);
    await expect(headLinks(page, 'apple-touch-icon')).toHaveAttribute('href', '/icons/apple-touch-icon.png');
  });
});

test.describe('manifest và icon lấy được không cần phiên', () => {
  test('SPEC-12/AC-02 GET /manifest.webmanifest: 200, JSON với các giá trị DF-01 đến DF-07, không phải HTML', async ({ request }) => {
    const response = await request.get('/manifest.webmanifest');
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type'] ?? '').not.toContain('text/html');
    const manifest = JSON.parse(await response.text()) as Record<string, unknown>;
    expect(manifest).toMatchObject({
      name: 'Mail Alias',
      short_name: 'Mail Alias',
      lang: 'vi',
      display: 'standalone',
      start_url: '/',
      theme_color: '#ffffff',
      background_color: '#fbf7f2',
    });
  });

  test('SPEC-12/AC-03 icons có đúng ba mục; mỗi icon trả 200 image/png, kích thước thật khớp khai báo', async ({ request }) => {
    const manifest = JSON.parse(await (await request.get('/manifest.webmanifest')).text()) as {
      icons: { src: string; sizes: string; type?: string; purpose?: string }[];
    };
    expect(manifest.icons.map((icon) => [icon.sizes, icon.purpose ?? 'any'])).toEqual([
      ['192x192', 'any'],
      ['512x512', 'any'],
      ['512x512', 'maskable'],
    ]);
    for (const icon of manifest.icons) {
      const response = await request.get(icon.src);
      expect(response.status(), icon.src).toBe(200);
      expect(response.headers()['content-type'], icon.src).toBe('image/png');
      const [width, height] = icon.sizes.split('x').map(Number);
      expect(pngSize(await response.body()), icon.src).toEqual({ type: PNG_SIGNATURE, width, height });
    }
  });

  test('SPEC-12/AC-04 GET /icons/apple-touch-icon.png: 200 image/png 180×180', async ({ request }) => {
    const response = await request.get('/icons/apple-touch-icon.png');
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toBe('image/png');
    expect(pngSize(await response.body())).toEqual({ type: PNG_SIGNATURE, width: 180, height: 180 });
  });
});
