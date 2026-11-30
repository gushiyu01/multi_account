import type { AppData, AppSnapshot, MultiChromeAPI } from '../shared/types';
import { parseSpaceTags } from '../shared/validation';

/** Browser preview is intentionally separate from the real Electron bridge. */
export function createPreviewAPI(): MultiChromeAPI {
  const data: AppData = {
    schemaVersion: 1,
    sites: [
      { id: 'google', name: 'Google', url: 'https://www.google.com', color: '#4285f4' },
      { id: 'muse', name: 'muse.ai', url: 'https://muse.ai', color: '#755dd8' },
      { id: 'github', name: 'GitHub', url: 'https://github.com', color: '#24292f' }
    ],
    spaces: [], accounts: [], shortcuts: [], settings: {}
  };
  const runtime: AppSnapshot['runtime'] = [];
  const snap = async (): Promise<AppSnapshot> => structuredClone({ data, runtime, chrome: { path: '演示 · 未控制真实 Chrome', version: '158.0' }, dataDirectory: '演示数据，仅保留于本次预览', warnings: [], platform: 'preview' });
  const id = () => crypto.randomUUID();
  const url = (v: string) => {
    const normalized = new URL(/^[a-z][a-z\d+.-]*:/i.test(v.trim()) ? v.trim() : `https://${v.trim()}`);
    if (!['http:', 'https:'].includes(normalized.protocol)) throw new Error('网址仅支持 HTTP 或 HTTPS。');
    return normalized.href;
  };
  const bind = (siteId: string, spaceId: string, label = '') => {
    if (data.accounts.some(a => a.spaceId === spaceId && a.siteId === siteId)) throw new Error('这个账号空间已绑定该网站空间，请选择其他账号空间。');
    const site = data.sites.find(s => s.id === siteId)!;
    data.accounts.push({ id: id(), siteId, spaceId, label: label || data.spaces.find(s => s.id === spaceId)!.name });
    data.shortcuts.push({ id: id(), spaceId, siteId, title: site.name, url: site.url });
  };
  return {
    snapshot: snap,
    createSpace: async input => { const spaceId = id(); data.spaces.push({ id: spaceId, name: input.name, note: input.note || '', tags: parseSpaceTags(input.tags ?? []), memorySaver: input.memorySaver || 'maximum', createdAt: new Date().toISOString() }); runtime.push({ spaceId, state: 'stopped', windowCount: 0, configurationPending: false }); input.siteIds?.forEach(siteId => bind(siteId, spaceId)); return snap(); },
    updateSpace: async (spaceId, input) => { const space = data.spaces.find(s => s.id === spaceId)!; Object.assign(space, input, { tags: input.tags === undefined ? space.tags ?? [] : parseSpaceTags(input.tags) }); const r = runtime.find(r => r.spaceId === spaceId)!; if (input.memorySaver && r.state !== 'stopped') r.configurationPending = true; return snap(); },
    deleteSpace: async spaceId => { data.spaces = data.spaces.filter(s => s.id !== spaceId); data.accounts = data.accounts.filter(s => s.spaceId !== spaceId); data.shortcuts = data.shortcuts.filter(s => s.spaceId !== spaceId); runtime.splice(runtime.findIndex(r => r.spaceId === spaceId), 1); return snap(); },
    createSite: async input => { data.sites.push({ id: id(), ...input, url: url(input.url), color: input.color || '#28634f' }); return snap(); },
    updateSite: async (siteId, input) => { const site = data.sites.find(s => s.id === siteId)!; const nextUrl = url(input.url); data.shortcuts.filter(s => s.siteId === siteId).forEach(s => { if (s.title === site.name) s.title = input.name; if (s.url === site.url || s.url === url(site.url)) s.url = nextUrl; }); Object.assign(site, input, { url: nextUrl }); return snap(); },
    deleteSite: async siteId => { data.sites = data.sites.filter(s => s.id !== siteId); data.accounts = data.accounts.filter(a => a.siteId !== siteId); data.shortcuts.forEach(s => { if (s.siteId === siteId) delete s.siteId; }); return snap(); },
    addAccount: async input => { let spaceId = input.spaceId; if (!spaceId) { spaceId = id(); data.spaces.push({ id: spaceId, name: input.spaceName || input.label, note: '', tags: parseSpaceTags(input.tags ?? []), memorySaver: 'maximum', createdAt: new Date().toISOString() }); runtime.push({ spaceId, state: 'stopped', windowCount: 0, configurationPending: false }); } bind(input.siteId, spaceId, input.label); return snap(); },
    updateAccount: async (accountId, label) => { data.accounts.find(a => a.id === accountId)!.label = label; return snap(); },
    removeAccount: async accountId => { const account = data.accounts.find(a => a.id === accountId); data.accounts = data.accounts.filter(a => a.id !== accountId); data.shortcuts.forEach(s => { if (s.spaceId === account?.spaceId && s.siteId === account?.siteId) delete s.siteId; }); return snap(); },
    addShortcut: async input => { data.shortcuts.push({ id: id(), ...input, url: url(input.url) }); return snap(); },
    updateShortcut: async (shortcutId, input) => { const shortcut = data.shortcuts.find(s => s.id === shortcutId)!; delete shortcut.siteId; Object.assign(shortcut, input, { url: url(input.url) }); return snap(); },
    removeShortcut: async shortcutId => { data.shortcuts = data.shortcuts.filter(s => s.id !== shortcutId); return snap(); },
    openSpace: async spaceId => { const r = runtime.find(r => r.spaceId === spaceId)!; Object.assign(r, { state: 'running', windowCount: 1, configurationPending: false }); return snap(); },
    openUrl: async (spaceId, _url) => { const r = runtime.find(r => r.spaceId === spaceId)!; Object.assign(r, { state: 'running', windowCount: 1, configurationPending: false }); return snap(); },
    focusSpace: async spaceId => ({ focused: runtime.find(r => r.spaceId === spaceId)?.state === 'running', windowCount: 1 }),
    closeSpace: async spaceId => { Object.assign(runtime.find(r => r.spaceId === spaceId)!, { state: 'stopped', windowCount: 0 }); return snap(); },
    openPerformanceSettings: async () => {}, openDataDirectory: async () => {}, selectChrome: snap,
    exportConfiguration: async () => { throw new Error('界面演示不导出真实文件，请使用 MultiChrome 桌面应用。'); },
    previewConfigurationImport: async () => { throw new Error('界面演示不读取真实文件，请使用 MultiChrome 桌面应用。'); },
    applyConfigurationImport: async () => { throw new Error('界面演示不导入真实配置，请使用 MultiChrome 桌面应用。'); }
  };
}
