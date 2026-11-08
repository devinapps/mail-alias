import { mkdirSync, readFileSync, rmdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

// SPEC-6/AC-124: kiểm axe ở mỗi trạng thái đã chụp ảnh; kết quả ghi vào axe.json, không làm test fail.
const configPath = '.skyline/config.json';
const outPath = (() => {
  try {
    const cfg = JSON.parse(readFileSync(configPath, 'utf8')) as { tests?: { axeResults?: string } };
    return cfg.tests?.axeResults ?? 'test-results/ui/axe.json';
  } catch {
    return 'test-results/ui/axe.json';
  }
})();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Khoá bằng mkdir (nguyên tử) để các worker song song không ghi đè nhau.
async function withLock(fn: () => void) {
  const lock = `${outPath}.lock`;
  for (let i = 0; ; i++) {
    try {
      mkdirSync(lock);
      break;
    } catch {
      if (i > 500) rmdirSync(lock); // khoá mồ côi sau ~10s
      await sleep(20);
    }
  }
  try {
    fn();
  } finally {
    rmdirSync(lock);
  }
}

/** name: tên ảnh như 'SPEC-6-AC-60' hay 'SPEC-6-AC-68-loading'. */
export async function checkAxe(page: Page, name: string) {
  const m = /^(SPEC-\d+)-(AC-\d+)(?:-(.+))?$/.exec(name);
  const ac = m ? `${m[1]}/${m[2]}` : name;
  const width = `w${page.viewportSize()!.width}`;
  const config = m?.[3] ? `${m[3]}-${width}` : width;
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  const pick = (list: typeof results.violations) =>
    list.filter((r) => r.id === 'color-contrast').map((r) => ({ id: r.id, impact: r.impact, nodes: r.nodes }));
  const entry = {
    ac,
    config,
    url: page.url(),
    violations: results.violations,
    contrast: {
      violations: pick(results.violations),
      incomplete: pick(results.incomplete),
      passes: results.passes.filter((r) => r.id === 'color-contrast').reduce((n, r) => n + r.nodes.length, 0),
    },
  };
  mkdirSync(dirname(outPath), { recursive: true });
  await withLock(() => {
    const all = existsSync(outPath) ? (JSON.parse(readFileSync(outPath, 'utf8')) as (typeof entry)[]) : [];
    const rest = all.filter((e) => !(e.ac === ac && e.config === config));
    writeFileSync(outPath, JSON.stringify([...rest, entry], null, 2));
  });
}
