import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { AppData } from '../src/shared/types';
import {
  assertId, normalizeUrl, parseAddAccountInput, parseAppData, parseChromePath,
  parseCreateSpaceInput, parseSiteInput, parseSpaceTags, parseUpdateShortcutInput, parseUpdateSpaceInput,
} from '../src/shared/validation';

function document(): AppData {
  const siteId = randomUUID(); const spaceId = randomUUID();
  return { schemaVersion: 1,
    sites: [{ id: siteId, name: 'GitHub', url: 'https://github.com/', color: '#24292f' }],
    spaces: [{ id: spaceId, name: '工作', note: '', memorySaver: 'maximum', createdAt: new Date().toISOString() }],
    accounts: [{ id: randomUUID(), siteId, spaceId, label: '工作账号' }],
    shortcuts: [{ id: randomUUID(), siteId, spaceId, title: 'Issue', url: 'https://github.com/openai?tab=repositories#list' }],
    settings: {},
  };
}

describe('URL normalization', () => {
  it('keeps paths, queries and fragments when adding HTTPS', () => {
    expect(normalizeUrl(' github.com/openai/codex/issues?q=is%3Aopen&return=https%3A%2F%2Fmuse.ai#issue-12 '))
      .toBe('https://github.com/openai/codex/issues?q=is%3Aopen&return=https%3A%2F%2Fmuse.ai#issue-12');
    expect(normalizeUrl('https://muse.ai/?next=%2Fchat%3Fa%3D1#section')).toBe('https://muse.ai/?next=%2Fchat%3Fa%3D1#section');
  });

  it('supports HTTP local services and normalizes hostname ports correctly', () => {
    expect(normalizeUrl('http://localhost:8080/account?a=1#test')).toBe('http://localhost:8080/account?a=1#test');
    expect(normalizeUrl('http://127.0.0.1:8123/')).toBe('http://127.0.0.1:8123/');
    expect(normalizeUrl('localhost:8080/account')).toBe('https://localhost:8080/account');
    expect(normalizeUrl('127.0.0.1:8080/account')).toBe('https://127.0.0.1:8080/account');
  });

  it.each([
    'javascript:alert(1)', 'file:///C:/Users/secret', 'chrome://settings', 'data:text/html,hello',
    'ftp://example.com/', 'https://user:password@example.com/', 'https://user@example.com/',
    '--user-data-dir=C:/other', ' --remote-debugging-port=9222 ', 'https://example.com/\n--flag',
    'C:\\Windows\\system32', 'http://999.999.999.999/', '', 'example.com/a\\b',
  ])('rejects an unsafe URL: %s', input => {
    expect(() => normalizeUrl(input)).toThrow();
  });
});

describe('untrusted inputs', () => {
  it('normalizes custom space tags while preserving their order and allows clearing them', () => {
    const tags = [' 工作 ', '常用', '工作', '', '  '];
    expect(parseCreateSpaceInput({ name: 'work', tags }).tags).toEqual(['工作', '常用']);
    expect(parseUpdateSpaceInput({ tags }).tags).toEqual(['工作', '常用']);
    expect(parseAddAccountInput({ siteId: randomUUID(), label: 'work', tags }).tags).toEqual(['工作', '常用']);
    expect(parseUpdateSpaceInput({ tags: [] })).toEqual({ tags: [] });
    expect(parseUpdateSpaceInput({ note: 'only the note changes' })).not.toHaveProperty('tags');
    expect(tags).toEqual([' 工作 ', '常用', '工作', '', '  ']);
  });

  it('rejects malformed or oversized space tags at the shared input boundary', () => {
    for (const tags of [null, '工作', [123], ['a'.repeat(31)], ['😀'.repeat(16)], ['bad\u0000tag'], Array.from({ length: 21 }, (_, index) => `tag ${index}`)]) {
      expect(() => parseSpaceTags(tags)).toThrow('标签');
      expect(() => parseCreateSpaceInput({ name: 'work', tags })).toThrow('标签');
      expect(() => parseUpdateSpaceInput({ tags })).toThrow('标签');
      expect(() => parseAddAccountInput({ siteId: randomUUID(), label: 'work', tags })).toThrow('标签');
    }
    expect(parseSpaceTags(Array.from({ length: 20 }, (_, index) => `${index}`))).toHaveLength(20);
    expect(parseSpaceTags(['a'.repeat(30)])).toEqual(['a'.repeat(30)]);
    expect(parseSpaceTags(['😀'.repeat(15)])).toEqual(['😀'.repeat(15)]);
  });

  it('requires UUID identities and rejects traversal/CLI identities', () => {
    expect(() => assertId(randomUUID())).not.toThrow();
    for (const id of ['../Default', '--profile-directory=Default', 'a'.repeat(36), ` ${randomUUID()}`, null]) {
      expect(() => assertId(id)).toThrow();
    }
  });

  it('rejects unknown fields and enforces meaningful text limits', () => {
    expect(() => parseCreateSpaceInput({ name: 'work', userDataDir: '../other' })).toThrow();
    expect(() => parseCreateSpaceInput({ name: 'a'.repeat(121) })).toThrow();
    expect(() => parseCreateSpaceInput({ name: 'work', note: 'a'.repeat(2001) })).toThrow();
    expect(() => parseCreateSpaceInput({ name: 'work', memorySaver: 'balanced' })).toThrow();
    expect(() => parseSiteInput({ name: 'Google', url: 'google.com', color: 'red' })).toThrow();
    expect(() => parseCreateSpaceInput(null)).toThrow();
    expect(() => parseCreateSpaceInput(['work'])).toThrow();
  });

  it('rejects ambiguous account creation and immutable-space updates', () => {
    const siteId = randomUUID(); const spaceId = randomUUID();
    expect(() => parseAddAccountInput({ siteId, spaceId, spaceName: 'new', label: 'work' })).toThrow();
    expect(() => parseCreateSpaceInput({ name: 'work', siteIds: [siteId, siteId] })).toThrow();
    expect(() => parseUpdateShortcutInput({ spaceId, title: 'x', url: 'google.com' })).toThrow();
  });

  it('requires a complete Chrome executable path and supports clearing it', () => {
    expect(parseChromePath('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'))
      .toBe('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
    expect(parseChromePath(null)).toBeUndefined();
    expect(() => parseChromePath('--remote-debugging-port=9222')).toThrow();
    expect(() => parseChromePath('chrome.exe')).toThrow();
  });
});

describe('persisted document validation', () => {
  it('upgrades legacy spaces to empty tags and normalizes stored tags without mutating the source', () => {
    const input = document();
    expect(parseAppData(input).spaces[0].tags).toEqual([]);
    expect(input.spaces[0]).not.toHaveProperty('tags');
    input.spaces[0].tags = [' 工作 ', '常用', '工作'];
    const parsed = parseAppData(input);
    expect(parsed.spaces[0].tags).toEqual(['工作', '常用']);
    parsed.spaces[0].tags!.push('另一标签');
    expect(input.spaces[0].tags).toEqual([' 工作 ', '常用', '工作']);
    expect(() => parseAppData({ ...input, spaces: [{ ...input.spaces[0], tags: ['x'.repeat(31)] }] })).toThrow('标签');
  });

  it('returns detached data while retaining a valid account/shortcut relationship', () => {
    const input = document(); const result = parseAppData(input);
    result.spaces[0].name = 'changed';
    expect(input.spaces[0].name).toBe('工作');
    expect(result.shortcuts[0].url).toBe(input.shortcuts[0].url);
  });

  it('rejects unknown schema, invalid UUIDs and invalid timestamps', () => {
    const input = document();
    expect(() => parseAppData({ ...input, schemaVersion: 2 })).toThrow();
    expect(() => parseAppData({ ...input, sites: [{ ...input.sites[0], id: '../other' }] })).toThrow();
    expect(() => parseAppData({ ...input, spaces: [{ ...input.spaces[0], createdAt: '2026-02-31T00:00:00.000Z' }] })).toThrow();
  });

  it('rejects duplicate identifiers and duplicate site/space pairs', () => {
    const input = document();
    expect(() => parseAppData({ ...input, accounts: [input.accounts[0], { ...input.accounts[0], id: randomUUID() }] })).toThrow();
    expect(() => parseAppData({ ...input, shortcuts: [{ ...input.shortcuts[0], id: input.sites[0].id }] })).toThrow();
  });

  it('rejects dangling references and site-linked shortcuts without their account', () => {
    const input = document();
    expect(() => parseAppData({ ...input, accounts: [{ ...input.accounts[0], spaceId: randomUUID() }] })).toThrow();
    expect(() => parseAppData({ ...input, shortcuts: [{ ...input.shortcuts[0], siteId: randomUUID() }] })).toThrow();
    expect(() => parseAppData({ ...input, accounts: [] })).toThrow();
    expect(() => parseAppData({ ...input, shortcuts: [{ ...input.shortcuts[0], spaceId: randomUUID() }] })).toThrow();
  });
});
