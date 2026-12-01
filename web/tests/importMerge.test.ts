import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { AppData, ConfigurationData } from '../src/shared/types';
import { portableFromApp } from '../src/shared/transfer';
import { mergeAndroidConfiguration } from '../src/renderer/importMerge';

function localFixture(): AppData {
  const siteId = randomUUID();
  const spaceId = randomUUID();
  return {
    schemaVersion: 1,
    sites: [{ id: siteId, name: '本机网站', url: 'https://example.com:443/目录/../账号', color: '#28634f' }],
    spaces: [{ id: spaceId, name: '本机空间', note: '保留备注', tags: ['工作'], memorySaver: 'maximum', createdAt: '2026-11-30T00:00:00.000Z' }],
    accounts: [{ id: randomUUID(), siteId, spaceId, label: '本机账号' }],
    shortcuts: [{ id: randomUUID(), spaceId, siteId, title: '本机网址', url: 'http://example.com:80/目录?q=中文#书签' }],
    settings: {},
  };
}

function emptyIncoming(): ConfigurationData {
  return { schemaVersion: 1, sites: [], spaces: [], accounts: [], shortcuts: [] };
}

describe('Android native import payload', () => {
  it('preserves every existing native record exactly when keeping local data', () => {
    const current = localFixture();
    const before = structuredClone(current);
    const merged = mergeAndroidConfiguration(current, emptyIncoming(), 'keep-local');

    expect(merged.data).toEqual(before);
    expect(JSON.parse(JSON.stringify(merged.portable))).toEqual({
      schemaVersion: 1, sites: before.sites, spaces: before.spaces,
      accounts: before.accounts, shortcuts: before.shortcuts,
    });
    expect(merged.portable).not.toHaveProperty('settings');
    merged.portable.spaces[0].tags?.push('changed');
    expect(current).toEqual(before);
  });

  it('keeps exact local values for conflicts while importing new related records', () => {
    const current = localFixture();
    const incoming = portableFromApp(current);
    incoming.sites[0].name = '导入网站';
    incoming.spaces[0].tags = ['导入标签'];
    incoming.accounts[0].label = '导入账号';
    incoming.shortcuts[0].title = '导入网址';
    const newSpace = { ...incoming.spaces[0], id: randomUUID(), name: '新增空间' };
    incoming.spaces.push(newSpace);
    incoming.accounts.push({ ...incoming.accounts[0], id: randomUUID(), spaceId: newSpace.id });
    incoming.shortcuts.push({ ...incoming.shortcuts[0], id: randomUUID(), spaceId: newSpace.id, url: 'https://example.com:443/新页面' });

    const merged = mergeAndroidConfiguration(current, incoming, 'keep-local');
    expect(merged.portable.sites[0]).toEqual(current.sites[0]);
    expect(merged.portable.spaces[0]).toEqual(current.spaces[0]);
    expect(merged.portable.accounts[0]).toEqual(current.accounts[0]);
    expect(merged.portable.shortcuts[0]).toEqual(current.shortcuts[0]);
    expect(merged.portable.spaces[1]).toEqual(newSpace);
    expect(merged.portable.shortcuts[1].url).toBe(new URL(incoming.shortcuts[1].url).href);
    expect(merged.summary.conflictCount).toBe(4);
    expect(merged.summary.spaces.added).toBe(1);
  });

  it('retains shared website deduplication and remapped relationships', () => {
    const current = localFixture();
    const incoming = portableFromApp(localFixture());
    const merged = mergeAndroidConfiguration(current, incoming, 'keep-local');

    expect(merged.portable.sites).toEqual(current.sites);
    expect(merged.portable.accounts[1].siteId).toBe(current.sites[0].id);
    expect(merged.portable.shortcuts[1].siteId).toBe(current.sites[0].id);
    expect(merged.portable.spaces[1].id).toBe(incoming.spaces[0].id);
  });

  it('applies imported changes in use-imported mode without changing stable identities', () => {
    const current = localFixture();
    const incoming = portableFromApp(current);
    incoming.sites[0].url = 'https://imported.example.com:8443/account';
    incoming.spaces[0].name = '导入空间';
    incoming.accounts[0].label = '导入身份';
    incoming.shortcuts[0].url = 'https://imported.example.com:8443/start';

    const merged = mergeAndroidConfiguration(current, incoming, 'use-imported');
    expect(merged.portable).toEqual(incoming);
    expect(merged.summary.conflictCount).toBe(4);
    expect(current.spaces[0].name).toBe('本机空间');
  });

  it('still rejects invalid relationships and forbidden imported fields', () => {
    const current = localFixture();
    const incoming = portableFromApp(current);
    incoming.accounts[0].spaceId = randomUUID();
    expect(() => mergeAndroidConfiguration(current, incoming, 'keep-local')).toThrow('不存在');
    expect(() => mergeAndroidConfiguration(current, { ...emptyIncoming(), cookies: [] } as ConfigurationData, 'keep-local')).toThrow('不支持的字段');
  });
});
