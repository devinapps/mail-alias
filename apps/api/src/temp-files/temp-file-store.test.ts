import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { TempFileStore } from './temp-file-store';

async function* chunks(...parts: string[]): AsyncIterable<Buffer> {
  for (const part of parts) yield Buffer.from(part);
}

describe('TempFileStore', () => {
  const roots: string[] = [];
  afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

  // SPEC-3/AC-42: thư mục mail.temp_dir chưa có trên máy (container mới, volume mới) thì PATCH đầu tiên vẫn ghi được, không 500.
  it('SPEC-3/AC-42 append tạo thư mục tạm khi chưa có', async () => {
    const root = mkdtempSync(join(tmpdir(), 'tfs-'));
    roots.push(root);
    const store = new TempFileStore(join(root, 'chua-co', 'uploads'));
    const path = store.pathFor('a');
    const result = await store.append(path, chunks('hello ', 'test'), 100);
    expect(result).toEqual({ written: 10, exceeded: false, interrupted: false });
    expect(readFileSync(path, 'utf8')).toBe('hello test');
  });
});
