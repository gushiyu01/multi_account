import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppData, AppSnapshot, MultiChromeAPI } from '../src/shared/types';

type Call = { id: string; method: string; args: unknown[] };
let calls: Call[];
let api: MultiChromeAPI;
let browser: Window;

const data: AppData = {
  schemaVersion: 1,
  sites: [{ id: '11111111-1111-4111-8111-111111111111', name: 'Example', url: 'https://example.com:443/', color: '#28634f' }],
  spaces: [], accounts: [], shortcuts: [], settings: {},
};
const snapshot = { data, runtime: [], warnings: [], dataDirectory: '/test', platform: 'android' } as unknown as AppSnapshot;
const emptyImport = { schemaVersion: 1, sites: [], spaces: [], accounts: [], shortcuts: [] };

function reply(call: Call, value: unknown, ok = true) {
  browser.__multiChromeResolve!(call.id, ok, JSON.stringify(value));
}

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  calls = [];
  browser = {
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    NativeBridge: {
      invoke: (id: string, method: string, args: string) => calls.push({ id, method, args: JSON.parse(args) }),
      invokeChunk: vi.fn(),
    },
  } as unknown as Window;
  vi.stubGlobal('window', browser);
  api = (await import('../src/renderer/android')).createAndroidAPI();
});

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('Android interactive file operations', () => {
  it('allows a long export picker wait and completes after native processing', async () => {
    const request = api.exportConfiguration('password-for-test');
    let settled = false;
    void request.then(() => { settled = true; });
    await vi.advanceTimersByTimeAsync(600_000);
    expect(settled).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    browser.__multiChromeProcessingStarted!(calls[0].id);
    await vi.advanceTimersByTimeAsync(10_000);
    reply(calls[0], { canceled: false, filePath: 'content://test/backup' });
    await expect(request).resolves.toEqual({ canceled: false, filePath: 'content://test/backup' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('accepts a delayed import and preserves native URLs in its final keep-local payload', async () => {
    const request = api.previewConfigurationImport('password-for-test');
    await vi.advanceTimersByTimeAsync(600_000);
    browser.__multiChromeProcessingStarted!(calls[0].id);
    reply(calls[0], {
      token: 'test-token', exportedAt: '2026-12-01T00:00:00.000Z',
      counts: { sites: 0, spaces: 0, accounts: 0, shortcuts: 0 }, data: emptyImport,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(calls[1].method).toBe('snapshot');
    reply(calls[1], snapshot);
    const preview = await request;
    expect(preview?.token).toBe('test-token');
    const applied = api.applyConfigurationImport('test-token', 'keep-local');
    reply(calls[2], snapshot);
    await vi.advanceTimersByTimeAsync(0);
    expect(calls[3].method).toBe('applyConfigurationImport');
    expect((calls[3].args[2] as typeof emptyImport).sites).toEqual(data.sites);
    reply(calls[3], { snapshot, backupPath: '/test/backup' });
    await expect(applied).resolves.toMatchObject({ backupPath: '/test/backup' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps a bounded processing deadline after the picker, even for duplicate start signals', async () => {
    const request = api.exportConfiguration('password-for-test');
    const rejected = expect(request).rejects.toThrow('安卓服务响应超时');
    await vi.advanceTimersByTimeAsync(600_000);
    browser.__multiChromeProcessingStarted!(calls[0].id);
    await vi.advanceTimersByTimeAsync(60_000);
    browser.__multiChromeProcessingStarted!(calls[0].id);
    await vi.advanceTimersByTimeAsync(60_000);
    await rejected;
    reply(calls[0], { canceled: false, filePath: 'late-result' });
    browser.__multiChromeProcessingStarted!(calls[0].id);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('resolves cancellation after any picker wait without starting processing', async () => {
    const imported = api.previewConfigurationImport('password-for-test');
    const exported = api.exportConfiguration('password-for-test');
    await vi.advanceTimersByTimeAsync(600_000);
    reply(calls[0], null);
    reply(calls[1], { canceled: true });
    await expect(imported).resolves.toBeNull();
    await expect(exported).resolves.toEqual({ canceled: true });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('reports native picker-launch errors without waiting for a timeout', async () => {
    const request = api.exportConfiguration('password-for-test');
    reply(calls[0], { message: '无法打开文件选择器' }, false);
    await expect(request).rejects.toThrow('无法打开文件选择器');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('retains the timeout for ordinary native requests', async () => {
    const request = api.snapshot();
    const rejected = expect(request).rejects.toThrow('安卓服务响应超时');
    await vi.advanceTimersByTimeAsync(120_000);
    await rejected;
  });
});
