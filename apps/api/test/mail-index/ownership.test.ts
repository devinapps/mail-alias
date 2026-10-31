import { describe, expect, it } from 'vitest';
import { messageBelongsToAlias, ownerAddresses, type MessageHeader } from '../../src/mail-index/ownership';

const header = (name: string, value: string): MessageHeader => ({ name, value });

describe('so khớp sở hữu theo header (SPEC-3/R-02, SPEC-3/R-01)', () => {
  it('SPEC-3/AC-04 To "a@x" <evil@y> và To ba@x đều không thuộc a@x', () => {
    expect(messageBelongsToAlias([header('To', '"a@x" <evil@y>')], 'a@x')).toBe(false);
    expect(messageBelongsToAlias([header('To', 'ba@x')], 'a@x')).toBe(false);
  });

  it('SPEC-3/AC-05 hai header To với a@x chỉ ở header thứ hai vẫn thuộc a@x', () => {
    const twoTo = [header('To', 'c@x'), header('to', 'a@x')];
    expect(messageBelongsToAlias(twoTo, 'a@x')).toBe(true);
  });

  it('SPEC-3/AC-05 To "Team: a@x, b@x;" thuộc cả a@x và b@x', () => {
    const group = [header('To', 'Team: a@x, b@x;')];
    expect(messageBelongsToAlias(group, 'a@x')).toBe(true);
    expect(messageBelongsToAlias(group, 'B@X')).toBe(true);
    expect(ownerAddresses(group)).toEqual(['a@x', 'b@x']);
  });

  it('SPEC-3/AC-05 Cc và Delivered-To tính, From của thư đến không bao giờ tính', () => {
    expect(messageBelongsToAlias([header('Cc', 'a@x')], 'a@x')).toBe(true);
    expect(messageBelongsToAlias([header('Delivered-To', 'a@x')], 'a@x')).toBe(true);
    expect(messageBelongsToAlias([header('From', 'a@x'), header('To', 'b@x')], 'a@x')).toBe(false);
  });

  it('SPEC-3/AC-04 alias rỗng hoặc chỉ có ký tự trắng không thuộc thư nào', () => {
    expect(messageBelongsToAlias([header('To', 'a@x')], '')).toBe(false);
    expect(messageBelongsToAlias([header('To', 'a@x')], '   ')).toBe(false);
  });

  it('SPEC-3/AC-04 khoảng trắng trong quoted local-part là một phần của địa chỉ, không bao giờ bị trim thành alias khác', () => {
    const quoted = (local: string) => [header('To', `"${local}"@x`)];
    expect(messageBelongsToAlias(quoted(' a'), 'a@x')).toBe(false);
    expect(messageBelongsToAlias(quoted('a '), 'a@x')).toBe(false);
    expect(messageBelongsToAlias(quoted('a'), 'a@x')).toBe(true);
    // Hai trường hợp có khoảng trắng giữ nguyên khoảng trắng, nhất quán với nhau.
    expect(ownerAddresses(quoted(' a'))).toEqual([' a@x']);
    expect(ownerAddresses(quoted('a '))).toEqual(['a @x']);
    expect(messageBelongsToAlias(quoted(' a'), ' a@x')).toBe(false);
  });
});
