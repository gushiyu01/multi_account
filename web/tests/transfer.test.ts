import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { AppData, ConfigurationData } from '../src/shared/types';
import { mergeConfiguration, parseConfigurationData, portableFromApp } from '../src/shared/transfer';

function fixture(): AppData {
  const siteId = randomUUID(); const spaceId = randomUUID();
  return {
    schemaVersion: 1,
    sites: [{ id: siteId, name: 'Google', url: 'https://www.google.com/', color: '#4285f4' }],
    spaces: [{ id: spaceId, name: '工作空间', note: '账号备注', tags: [], memorySaver: 'maximum', createdAt: '2026-11-23T00:00:00.000Z' }],
    accounts: [{ id: randomUUID(), siteId, spaceId, label: '工作身份' }],
    shortcuts: [{ id: randomUUID(), siteId, spaceId, title: '项目入口', url: 'https://github.com/example/project?a=1#readme' }],
    settings: { chromePath: 'C:\\Chrome\\chrome.exe' },
  };
}

describe('portable configuration validation', () => {
  it('exports a detached metadata document without machine settings', () => {
    const current = fixture();
    const portable = portableFromApp(current);
    expect(Object.keys(portable)).toEqual(['schemaVersion', 'sites', 'spaces', 'accounts', 'shortcuts']);
    expect(JSON.stringify(portable)).not.toContain('chromePath');
    portable.spaces[0].name = 'changed';
    expect(current.spaces[0].name).toBe('工作空间');
  });

  it.each(['settings', 'cookies', 'dataDirectory', '__proto__'])('rejects forbidden top-level field %s', key => {
    const portable = portableFromApp(fixture()) as unknown as Record<string, unknown>;
    Object.defineProperty(portable, key, { value: {}, enumerable: true });
    expect(() => parseConfigurationData(portable)).toThrow('不支持的字段');
  });

  it('normalizes complete URLs and UUIDs and checks every reference', () => {
    const portable = portableFromApp(fixture());
    portable.sites[0].id = portable.sites[0].id.toUpperCase();
    portable.sites[0].url = 'WWW.GOOGLE.COM';
    portable.accounts[0].siteId = portable.sites[0].id;
    portable.shortcuts[0].siteId = portable.sites[0].id;
    const normalized = parseConfigurationData(portable);
    expect(normalized.sites[0].url).toBe('https://www.google.com/');
    expect(normalized.accounts[0].siteId).toBe(normalized.sites[0].id);
    portable.accounts[0].spaceId = randomUUID();
    expect(() => parseConfigurationData(portable)).toThrow('不存在');
  });

  it('refuses UUID reuse, unsafe URLs, unknown entity fields and unsupported versions', () => {
    const portable = portableFromApp(fixture());
    const duplicate = structuredClone(portable);
    duplicate.spaces[0].id = duplicate.sites[0].id;
    expect(() => parseConfigurationData(duplicate)).toThrow('重复 ID');
    const unsafe = structuredClone(portable); unsafe.shortcuts[0].url = 'file:///C:/Windows/system.ini';
    expect(() => parseConfigurationData(unsafe)).toThrow('HTTP');
    const unknown = structuredClone(portable);
    Object.assign(unknown.spaces[0], { userDataDir: 'ignored' });
    expect(() => parseConfigurationData(unknown)).toThrow('不支持的字段');
    expect(() => parseConfigurationData({ ...portable, schemaVersion: 2 })).toThrow('版本');
  });
});

describe('additive configuration merge', () => {
  it('treats tag-only changes as space conflicts and honors the selected policy', () => {
    const local = fixture(); local.spaces[0].tags = ['本地', '工作'];
    const incoming = portableFromApp(local); incoming.spaces[0].tags = ['远端', '常用'];
    const kept = mergeConfiguration(local, incoming, 'keep-local');
    expect(kept.data.spaces[0].tags).toEqual(['本地', '工作']);
    expect(kept.summary.conflictCount).toBe(1);
    expect(kept.summary.spaces).toEqual({ added: 0, updated: 0, kept: 1 });
    const updated = mergeConfiguration(local, incoming, 'use-imported');
    expect(updated.data.spaces[0].tags).toEqual(['远端', '常用']);
    expect(updated.summary.conflictCount).toBe(1);
    expect(updated.summary.spaces).toEqual({ added: 0, updated: 1, kept: 0 });
    expect(mergeConfiguration(updated.data, incoming).summary.conflictCount).toBe(0);
    expect(local.spaces[0].tags).toEqual(['本地', '工作']);
  });

  it('normalizes legacy configurations without tags and reports no artificial tag conflicts', () => {
    const local = fixture(); delete local.spaces[0].tags;
    const incoming = portableFromApp(local);
    expect(incoming.spaces[0].tags).toEqual([]);
    delete incoming.spaces[0].tags;
    const merged = mergeConfiguration(local, incoming, 'use-imported');
    expect(merged.data.spaces[0].tags).toEqual([]);
    expect(merged.summary.conflictCount).toBe(0);
    expect(merged.summary.spaces).toEqual({ added: 0, updated: 0, kept: 1 });
  });

  it('maps a foreign default website UUID, preserves new profile IDs, and imports idempotently', () => {
    const local = fixture(); local.spaces = []; local.accounts = []; local.shortcuts = [];
    const remote = portableFromApp(fixture());
    const before = structuredClone(local); const source = structuredClone(remote);
    const first = mergeConfiguration(local, remote);
    expect(first.data.settings).toEqual(local.settings);
    expect(first.data.sites).toEqual(local.sites);
    expect(first.data.spaces[0].id).toBe(remote.spaces[0].id);
    expect(first.data.accounts[0]).toMatchObject({ id: remote.accounts[0].id, siteId: local.sites[0].id, spaceId: remote.spaces[0].id });
    expect(first.data.shortcuts[0]).toMatchObject({ id: remote.shortcuts[0].id, siteId: local.sites[0].id, url: remote.shortcuts[0].url });
    expect(first.summary).toEqual({ sites: { added: 0, updated: 0, kept: 1 }, spaces: { added: 1, updated: 0, kept: 0 }, accounts: { added: 1, updated: 0, kept: 0 }, shortcuts: { added: 1, updated: 0, kept: 0 }, conflictCount: 0 });
    const second = mergeConfiguration(first.data, remote, 'use-imported');
    expect(second.data).toEqual(first.data);
    expect(Object.values(second.summary).filter(value => typeof value === 'object').every(value => value.added === 0 && value.updated === 0)).toBe(true);
    expect(local).toEqual(before); expect(remote).toEqual(source);
  });

  it.each(['keep-local', 'use-imported'] as const)('recovers a foreign website identity after its URL changes under %s', mode => {
    const local = fixture(); local.spaces = []; local.accounts = []; local.shortcuts = [];
    const remote = portableFromApp(fixture());
    const first = mergeConfiguration(local, remote).data;
    const websiteId = local.sites[0].id;
    remote.sites[0].url = 'https://accounts.google.com/';
    remote.sites[0].name = 'Updated Google';
    remote.shortcuts[0].url = remote.sites[0].url;

    const merged = mergeConfiguration(first, remote, mode);
    expect(merged.data.sites).toHaveLength(1);
    expect(merged.data.sites[0]).toMatchObject({ id: websiteId,
      url: mode === 'use-imported' ? remote.sites[0].url : local.sites[0].url });
    expect(merged.data.accounts).toEqual(first.accounts);
    expect(merged.summary.sites).toEqual({ added: 0, updated: mode === 'use-imported' ? 1 : 0, kept: mode === 'keep-local' ? 1 : 0 });
    expect(mergeConfiguration(merged.data, remote, mode).data).toEqual(merged.data);
  });

  it.each(['keep-local', 'use-imported'] as const)('anchors website aliases to the recovered identity effective URL under %s', mode => {
    for (const reverse of [false, true]) {
      const local = fixture(); local.spaces = []; local.accounts = []; local.shortcuts = [];
      const remote = portableFromApp(fixture());
      const first = mergeConfiguration(local, remote).data;
      const oldAlias = { ...remote.sites[0], id: randomUUID(), name: 'Old URL' };
      remote.sites[0].url = 'https://accounts.google.com/';
      remote.sites[0].name = 'Updated Google';
      const newAlias = { ...remote.sites[0], id: randomUUID(), name: 'New URL' };
      remote.sites.push(oldAlias, newAlias);
      if (reverse) remote.sites.reverse();

      const merged = mergeConfiguration(first, remote, mode);
      expect(merged.data.sites).toHaveLength(2);
      expect(merged.data.sites.find(site => site.id === local.sites[0].id)?.url)
        .toBe(mode === 'use-imported' ? newAlias.url : oldAlias.url);
      expect(merged.data.sites.find(site => site.id === local.sites[0].id)?.name)
        .toBe(mode === 'use-imported' ? 'Updated Google' : local.sites[0].name);
      expect(merged.data.sites.some(site => site.id === (mode === 'use-imported' ? oldAlias.id : newAlias.id))).toBe(true);
      expect(mergeConfiguration(merged.data, remote, mode).data).toEqual(merged.data);
    }
  });

  it.each(['keep-local', 'use-imported'] as const)('refuses conflicting account evidence for a foreign website under %s', mode => {
    const local = fixture();
    const secondSite = { ...local.sites[0], id: randomUUID(), url: 'https://muse.ai/' };
    const secondSpace = { ...local.spaces[0], id: randomUUID() };
    const secondAccount = { ...local.accounts[0], id: randomUUID(), siteId: secondSite.id, spaceId: secondSpace.id };
    local.sites.push(secondSite); local.spaces.push(secondSpace); local.accounts.push(secondAccount);
    const remote = portableFromApp(local);
    const foreignSite = { ...remote.sites[0], id: randomUUID(), url: 'https://accounts.google.com/' };
    remote.sites = [foreignSite]; remote.shortcuts = [];
    for (const account of remote.accounts) account.siteId = foreignSite.id;
    const before = structuredClone(local);
    expect(() => mergeConfiguration(local, remote, mode)).toThrow('网站');
    remote.accounts.reverse();
    expect(() => mergeConfiguration(local, remote, mode)).toThrow('网站');
    expect(local).toEqual(before);
  });

  it.each(['keep-local', 'use-imported'] as const)('prefers recovered identity when its URL matches another local website under %s', mode => {
    const local = fixture(); local.spaces = []; local.accounts = []; local.shortcuts = [];
    const secondSite = { ...local.sites[0], id: randomUUID(), name: 'Accounts', url: 'https://accounts.google.com/' };
    local.sites.push(secondSite);
    const remote = portableFromApp(fixture());
    const first = mergeConfiguration(local, remote).data;
    const oldAlias = { ...remote.sites[0], id: randomUUID(), name: 'Old URL' };
    remote.sites[0].url = secondSite.url;
    remote.sites.push(oldAlias);

    const merged = mergeConfiguration(first, remote, mode);
    expect(merged.data.accounts).toEqual(first.accounts);
    expect(merged.data.sites.find(site => site.id === secondSite.id)).toEqual(secondSite);
    expect(merged.data.sites.find(site => site.id === local.sites[0].id)?.url)
      .toBe(mode === 'use-imported' ? secondSite.url : local.sites[0].url);
    expect(merged.data.sites.some(site => site.id === oldAlias.id)).toBe(mode === 'use-imported');
    expect(mergeConfiguration(merged.data, remote, mode).data).toEqual(merged.data);
  });

  it('allows a shortcut to move to a genuinely new website without treating its UUID as alias evidence', () => {
    const local = fixture();
    const remote = portableFromApp(local);
    const newSite = { ...local.sites[0], id: randomUUID(), url: 'https://muse.ai/' };
    remote.sites.push(newSite);
    remote.accounts.push({ ...local.accounts[0], id: randomUUID(), siteId: newSite.id });
    remote.shortcuts[0].siteId = newSite.id;
    const merged = mergeConfiguration(local, remote, 'use-imported');
    expect(merged.data.sites).toHaveLength(2);
    expect(merged.data.shortcuts[0].siteId).toBe(newSite.id);
    expect(merged.data.accounts).toHaveLength(2);
  });

  it.each(['keep-local', 'use-imported'] as const)('keeps exact website UUIDs authoritative over account alias evidence under %s', mode => {
    const local = fixture();
    const secondSite = { ...local.sites[0], id: randomUUID(), url: 'https://muse.ai/' };
    local.sites.push(secondSite);
    const remote = portableFromApp(local);
    remote.accounts[0].siteId = secondSite.id; remote.shortcuts = [];
    expect(() => mergeConfiguration(local, remote, mode)).toThrow('账号');
  });

  it.each(['keep-local', 'use-imported'] as const)('does not recover website aliases from accounts moved to another space under %s', mode => {
    const local = fixture();
    const remote = portableFromApp(local);
    remote.sites[0].id = randomUUID(); remote.sites[0].url = 'https://accounts.google.com/';
    remote.spaces[0].id = randomUUID();
    remote.accounts[0].siteId = remote.sites[0].id; remote.accounts[0].spaceId = remote.spaces[0].id;
    remote.shortcuts = [];
    expect(() => mergeConfiguration(local, remote, mode)).toThrow('账号');
  });

  it('matches the complete normalized website URL rather than only its host', () => {
    const local: AppData = { schemaVersion: 1, sites: [{ id: randomUUID(), name: 'page one', color: '#123456', url: 'https://example.com/path?a=1#one' }], spaces: [], accounts: [], shortcuts: [], settings: {} };
    const remote: ConfigurationData = { schemaVersion: 1, sites: [{ id: randomUUID(), name: 'same', color: '#123456', url: 'example.com/path?a=1#one' }, { id: randomUUID(), name: 'different', color: '#123456', url: 'https://example.com/path?a=1#two' }], spaces: [], accounts: [], shortcuts: [] };
    const merged = mergeConfiguration(local, remote);
    expect(merged.data.sites).toHaveLength(2);
    expect(merged.summary.sites).toEqual({ added: 1, updated: 0, kept: 1 });
  });

  it('counts mutable conflicts by record and supports explicit replacement without changing identity', () => {
    const local = fixture(); const incoming = portableFromApp(local);
    Object.assign(incoming.sites[0], { name: 'Imported Google', color: '#123456', url: 'https://www.google.com/?lang=zh#home' });
    Object.assign(incoming.spaces[0], { name: 'Imported space', note: 'new note', memorySaver: 'off' });
    incoming.accounts[0].label = 'Imported identity';
    Object.assign(incoming.shortcuts[0], { title: 'Imported URL', url: 'https://muse.ai/?a=2#three' });
    delete incoming.shortcuts[0].siteId;
    const kept = mergeConfiguration(local, incoming);
    expect(kept.data).toEqual(local); expect(kept.summary.conflictCount).toBe(4);
    expect(kept.summary.spaces).toEqual({ added: 0, updated: 0, kept: 1 });
    const replaced = mergeConfiguration(local, incoming, 'use-imported');
    expect(portableFromApp(replaced.data)).toEqual(incoming);
    expect(replaced.data.settings).toEqual(local.settings);
    expect(replaced.summary.conflictCount).toBe(4);
    expect(replaced.summary.shortcuts).toEqual({ added: 0, updated: 1, kept: 0 });
    expect(replaced.data.shortcuts[0].siteId).toBeUndefined();
    expect(mergeConfiguration(replaced.data, incoming, 'use-imported').summary.conflictCount).toBe(0);
  });

  it('keeps local entries omitted by the incoming file', () => {
    const local = fixture(); const incoming = portableFromApp(local);
    incoming.accounts = []; incoming.shortcuts = [];
    const merged = mergeConfiguration(local, incoming, 'use-imported');
    expect(merged.data).toEqual(local);
  });

  it('deduplicates account pairs and exact shortcut contents under foreign UUIDs', () => {
    const local = fixture(); const incoming = portableFromApp(local);
    const oldSiteId = incoming.sites[0].id; incoming.sites[0].id = randomUUID();
    incoming.accounts[0].siteId = incoming.sites[0].id;
    incoming.accounts[0].id = randomUUID(); incoming.accounts[0].label = 'new label';
    incoming.shortcuts[0].siteId = incoming.sites[0].id; incoming.shortcuts[0].id = randomUUID();
    const merged = mergeConfiguration(local, incoming, 'use-imported');
    expect(merged.data.accounts).toHaveLength(1);
    expect(merged.data.accounts[0]).toMatchObject({ id: local.accounts[0].id, siteId: oldSiteId, label: 'new label' });
    expect(merged.data.shortcuts).toEqual(local.shortcuts);
    expect(merged.summary.accounts).toEqual({ added: 0, updated: 1, kept: 0 });
    expect(merged.summary.shortcuts).toEqual({ added: 0, updated: 0, kept: 1 });
    expect(mergeConfiguration(merged.data, incoming, 'use-imported').data).toEqual(merged.data);
  });

  it('deduplicates aliases within one file deterministically instead of oscillating on re-import', () => {
    const local = fixture(); local.spaces = []; local.accounts = []; local.shortcuts = [];
    const incoming = portableFromApp(fixture());
    const extraSite = { ...incoming.sites[0], id: randomUUID(), name: 'Another category' };
    incoming.sites.push(extraSite);
    incoming.accounts.push({ ...incoming.accounts[0], id: randomUUID(), siteId: extraSite.id, label: 'Another label' });
    incoming.shortcuts.push({ ...incoming.shortcuts[0], id: randomUUID(), siteId: extraSite.id });
    const first = mergeConfiguration(local, incoming, 'use-imported');
    expect(first.data.sites).toHaveLength(1); expect(first.data.accounts).toHaveLength(1); expect(first.data.shortcuts).toHaveLength(1);
    const second = mergeConfiguration(first.data, incoming, 'use-imported');
    expect(second.data).toEqual(first.data); expect(second.summary.conflictCount).toBe(0);
    expect(second.summary.accounts).toEqual({ added: 0, updated: 0, kept: 2 });
  });

  it.each(['keep-local', 'use-imported'] as const)('matches website aliases against the effective URL under %s', mode => {
    for (const reverse of [false, true]) {
      const local = fixture();
      const incoming = portableFromApp(local);
      const oldUrl = local.sites[0].url;
      const newUrl = 'https://muse.ai/';
      incoming.sites[0].url = newUrl;
      const oldAlias = { ...local.sites[0], id: randomUUID(), name: 'Old URL alias' };
      const newAlias = { ...incoming.sites[0], id: randomUUID(), name: 'New URL alias' };
      incoming.sites.push(oldAlias, newAlias);
      if (reverse) incoming.sites.reverse();
      const first = mergeConfiguration(local, incoming, mode);
      expect(first.data.sites).toHaveLength(2);
      expect(first.data.sites.find(site => site.id === local.sites[0].id)?.url).toBe(mode === 'use-imported' ? newUrl : oldUrl);
      expect(first.data.sites.find(site => site.id === (mode === 'use-imported' ? oldAlias.id : newAlias.id))?.url).toBe(mode === 'use-imported' ? oldUrl : newUrl);
      expect(mergeConfiguration(first.data, incoming, mode).data).toEqual(first.data);
    }
  });

  it.each(['keep-local', 'use-imported'] as const)('matches shortcut aliases against the effective content under %s', mode => {
    for (const reverse of [false, true]) {
      const local = fixture();
      const incoming = portableFromApp(local);
      const oldAlias = { ...local.shortcuts[0], id: randomUUID() };
      incoming.shortcuts[0].title = 'New title';
      incoming.shortcuts[0].url = 'https://muse.ai/';
      const newAlias = { ...incoming.shortcuts[0], id: randomUUID() };
      incoming.shortcuts.push(oldAlias, newAlias);
      if (reverse) incoming.shortcuts.reverse();
      const first = mergeConfiguration(local, incoming, mode);
      expect(first.data.shortcuts).toHaveLength(2);
      expect(first.data.shortcuts.find(shortcut => shortcut.id === local.shortcuts[0].id)?.title).toBe(mode === 'use-imported' ? 'New title' : local.shortcuts[0].title);
      expect(first.data.shortcuts.some(shortcut => shortcut.id === (mode === 'use-imported' ? oldAlias.id : newAlias.id))).toBe(true);
      expect(mergeConfiguration(first.data, incoming, mode).data).toEqual(first.data);
    }
  });

  it('retains a distinct shortcut title even when its URL matches another shortcut', () => {
    const local = fixture(); const incoming = portableFromApp(local);
    incoming.shortcuts[0].id = randomUUID(); incoming.shortcuts[0].title = 'Second title';
    const merged = mergeConfiguration(local, incoming);
    expect(merged.data.shortcuts).toHaveLength(2);
    expect(merged.data.shortcuts.map(item => item.title)).toEqual(['项目入口', 'Second title']);
  });

  it.each(['keep-local', 'use-imported'] as const)('rejects immutable space/account/shortcut changes under %s', mode => {
    const local = fixture();
    const time = portableFromApp(local); time.spaces[0].createdAt = '2026-11-22T00:00:00.000Z';
    expect(() => mergeConfiguration(local, time, mode)).toThrow('创建时间');
    const account = portableFromApp(local); const extraSpace = { ...account.spaces[0], id: randomUUID() }; account.spaces.push(extraSpace);
    account.accounts[0].spaceId = extraSpace.id; account.shortcuts = [];
    expect(() => mergeConfiguration(local, account, mode)).toThrow('账号');
    const shortcut = portableFromApp(local); shortcut.spaces.push(extraSpace);
    shortcut.shortcuts[0].spaceId = extraSpace.id; delete shortcut.shortcuts[0].siteId;
    expect(() => mergeConfiguration(local, shortcut, mode)).toThrow('快捷网址');
  });

  it('rejects cross-type UUID collisions and unknown conflict modes before touching either document', () => {
    const local = fixture(); const incoming = portableFromApp(fixture()); const before = structuredClone(local);
    incoming.sites[0].id = local.spaces[0].id;
    incoming.accounts[0].siteId = incoming.sites[0].id; incoming.shortcuts[0].siteId = incoming.sites[0].id;
    expect(() => mergeConfiguration(local, incoming)).toThrow('其他类型');
    expect(() => mergeConfiguration(local, portableFromApp(fixture()), 'overwrite' as never)).toThrow('冲突处理');
    expect(local).toEqual(before);
  });
});
