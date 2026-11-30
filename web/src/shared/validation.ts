import type {
  AccountEntry, AddAccountInput, AppData, CreateSpaceInput, MemorySaver,
  Shortcut, ShortcutInput, Site, SiteInput, Space, UpdateSpaceInput,
} from './types';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const LIMITS = { name: 120, note: 2000, label: 120, title: 160, url: 4096, path: 32767 };

function object(input: unknown, label: string, keys: readonly string[]): Record<string, unknown> {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error(`${label}必须是对象`);
  }
  const prototype = Object.getPrototypeOf(input);
  if (prototype !== Object.prototype && prototype !== null) throw new Error(`${label}格式无效`);
  const value = input as Record<string, unknown>;
  if (Object.keys(value).some(key => !keys.includes(key))) throw new Error(`${label}包含不支持的字段`);
  return value;
}

function text(input: unknown, label: string, maximum: number, allowEmpty = false): string {
  if (typeof input !== 'string') throw new Error(`${label}必须是文本`);
  const value = input.trim();
  if ((!allowEmpty && !value) || value.length > maximum || /[\u0000\u000b\u000c\u007f]/.test(value)) {
    throw new Error(`${label}不能为空且长度不能超过 ${maximum} 个字符`);
  }
  return value;
}

export function assertId(input: unknown, label = 'ID'): asserts input is string {
  if (typeof input !== 'string' || !UUID.test(input)) throw new Error(`${label}必须是有效的 UUID`);
}

export function validateId(input: unknown, label = 'ID'): string {
  assertId(input, label);
  return input.toLowerCase();
}

export function normalizeUrl(input: unknown): string {
  const value = text(input, '网址', LIMITS.url);
  if (value.startsWith('--') || /[\u0000-\u0020\u007f\\]/.test(value)) {
    throw new Error('网址不能包含命令参数、空白、控制字符或反斜线');
  }
  const hostWithPort = /^(?:localhost|[a-z\d][a-z\d.-]*\.[a-z\d.-]+|\[[a-f\d:]+\]):\d+(?:[/?#]|$)/i.test(value);
  const hasScheme = /^[a-z][a-z\d+.-]*:/i.test(value) && !hostWithPort;
  const candidate = value.startsWith('//') ? `https:${value}` : hasScheme ? value : `https://${value}`;
  let url: URL;
  try { url = new URL(candidate); } catch { throw new Error('请输入有效的 HTTP 或 HTTPS 网址'); }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) {
    throw new Error('只支持不含用户名和密码的 HTTP 或 HTTPS 网址');
  }
  if (url.href.length > LIMITS.url) throw new Error(`网址长度不能超过 ${LIMITS.url} 个字符`);
  return url.href;
}

function memorySaver(input: unknown): MemorySaver {
  if (input !== 'maximum' && input !== 'off') throw new Error('内存节省选项无效');
  return input;
}

function color(input: unknown): string {
  if (typeof input !== 'string' || !/^#[0-9a-f]{6}$/i.test(input)) throw new Error('颜色必须为六位十六进制色值');
  return input.toLowerCase();
}

function array(input: unknown, label: string, maximum: number): unknown[] {
  if (!Array.isArray(input) || input.length > maximum) throw new Error(`${label}必须是最多 ${maximum} 项的数组`);
  return input;
}

export function parseSpaceTags(input: unknown): string[] {
  const tags = array(input, '标签', 20).map(item => text(item, '标签', 30, true)).filter(Boolean);
  return [...new Set(tags)];
}

export function parseCreateSpaceInput(input: unknown): CreateSpaceInput {
  const value = object(input, '账号空间', ['name', 'note', 'tags', 'memorySaver', 'siteIds']);
  const siteIds = value.siteIds === undefined ? undefined
    : array(value.siteIds, '网站空间', 1000).map(item => validateId(item, '网站空间 ID'));
  if (siteIds && new Set(siteIds).size !== siteIds.length) throw new Error('网站空间不能重复');
  return {
    name: text(value.name, '账号空间名称', LIMITS.name),
    ...(value.note === undefined ? {} : { note: text(value.note, '备注', LIMITS.note, true) }),
    ...(value.tags === undefined ? {} : { tags: parseSpaceTags(value.tags) }),
    ...(value.memorySaver === undefined ? {} : { memorySaver: memorySaver(value.memorySaver) }),
    ...(siteIds === undefined ? {} : { siteIds }),
  };
}

export function parseUpdateSpaceInput(input: unknown): UpdateSpaceInput {
  const value = object(input, '账号空间', ['name', 'note', 'tags', 'memorySaver']);
  if (Object.keys(value).length === 0) throw new Error('请选择需要更新的账号空间字段');
  return {
    ...(value.name === undefined ? {} : { name: text(value.name, '账号空间名称', LIMITS.name) }),
    ...(value.note === undefined ? {} : { note: text(value.note, '备注', LIMITS.note, true) }),
    ...(value.tags === undefined ? {} : { tags: parseSpaceTags(value.tags) }),
    ...(value.memorySaver === undefined ? {} : { memorySaver: memorySaver(value.memorySaver) }),
  };
}

export function parseSiteInput(input: unknown): SiteInput {
  const value = object(input, '网站空间', ['name', 'url', 'color']);
  return {
    name: text(value.name, '网站空间名称', LIMITS.name), url: normalizeUrl(value.url),
    ...(value.color === undefined ? {} : { color: color(value.color) }),
  };
}

export function parseAccountLabel(input: unknown): string { return text(input, '账号名称', LIMITS.label); }

export function parseAddAccountInput(input: unknown): AddAccountInput {
  const value = object(input, '账号', ['siteId', 'spaceId', 'spaceName', 'label', 'tags']);
  if (value.spaceId !== undefined && value.spaceName !== undefined) throw new Error('请在已有账号空间和新账号空间中选择一种');
  return {
    siteId: validateId(value.siteId, '网站空间 ID'), label: parseAccountLabel(value.label),
    ...(value.spaceId === undefined ? {} : { spaceId: validateId(value.spaceId, '账号空间 ID') }),
    ...(value.spaceName === undefined ? {} : { spaceName: text(value.spaceName, '账号空间名称', LIMITS.name) }),
    ...(value.tags === undefined ? {} : { tags: parseSpaceTags(value.tags) }),
  };
}

export function parseShortcutInput(input: unknown): ShortcutInput {
  const value = object(input, '快捷方式', ['spaceId', 'siteId', 'title', 'url']);
  return {
    spaceId: validateId(value.spaceId, '账号空间 ID'), title: text(value.title, '快捷方式名称', LIMITS.title),
    url: normalizeUrl(value.url),
    ...(value.siteId === undefined ? {} : { siteId: validateId(value.siteId, '网站空间 ID') }),
  };
}

export function parseUpdateShortcutInput(input: unknown): Omit<ShortcutInput, 'spaceId'> {
  const value = object(input, '快捷方式', ['siteId', 'title', 'url']);
  return {
    title: text(value.title, '快捷方式名称', LIMITS.title), url: normalizeUrl(value.url),
    ...(value.siteId === undefined ? {} : { siteId: validateId(value.siteId, '网站空间 ID') }),
  };
}

export function parseChromePath(input: unknown): string | undefined {
  if (input === undefined || input === null || input === '') return undefined;
  const value = text(input, 'Chrome 路径', LIMITS.path);
  if (/^--|[\u0000-\u001f\u007f]/.test(value) || !/^(?:[a-z]:[\\/]|\\\\[^\\]+\\[^\\]+\\|\/)/i.test(value)) {
    throw new Error('Chrome 路径必须是完整的可执行文件路径');
  }
  return value;
}

/** Validates persisted data as well as relationships; returns a detached, normalized document. */
export function parseAppData(input: unknown): AppData {
  const value = object(input, '存储数据', ['schemaVersion', 'sites', 'spaces', 'accounts', 'shortcuts', 'settings']);
  if (value.schemaVersion !== 1) throw new Error('不支持此存储数据版本');
  const sites: Site[] = array(value.sites, '网站空间', 1000).map(item => {
    const site = object(item, '网站空间', ['id', 'name', 'url', 'color']);
    return { id: validateId(site.id), ...parseSiteInput({ name: site.name, url: site.url, color: site.color }), color: color(site.color) };
  });
  const spaces: Space[] = array(value.spaces, '账号空间', 5000).map(item => {
    const space = object(item, '账号空间', ['id', 'name', 'note', 'tags', 'memorySaver', 'createdAt']);
    const createdAt = text(space.createdAt, '创建时间', 40);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(createdAt)
      || !Number.isFinite(Date.parse(createdAt)) || new Date(createdAt).toISOString() !== createdAt) {
      throw new Error('账号空间创建时间无效');
    }
    return { id: validateId(space.id), name: text(space.name, '账号空间名称', LIMITS.name),
      note: text(space.note, '备注', LIMITS.note, true), tags: space.tags === undefined ? [] : parseSpaceTags(space.tags),
      memorySaver: memorySaver(space.memorySaver), createdAt };
  });
  const accounts: AccountEntry[] = array(value.accounts, '账号', 50000).map(item => {
    const account = object(item, '账号', ['id', 'siteId', 'spaceId', 'label']);
    return { id: validateId(account.id), siteId: validateId(account.siteId, '网站空间 ID'),
      spaceId: validateId(account.spaceId, '账号空间 ID'), label: parseAccountLabel(account.label) };
  });
  const shortcuts: Shortcut[] = array(value.shortcuts, '快捷方式', 100000).map(item => {
    const shortcut = object(item, '快捷方式', ['id', 'spaceId', 'siteId', 'title', 'url']);
    return { id: validateId(shortcut.id), ...parseShortcutInput({ spaceId: shortcut.spaceId,
      siteId: shortcut.siteId, title: shortcut.title, url: shortcut.url }) };
  });
  const settingsValue = object(value.settings, '设置', ['chromePath']);
  const chromePath = parseChromePath(settingsValue.chromePath);
  const ids = [...sites, ...spaces, ...accounts, ...shortcuts].map(entity => entity.id);
  if (new Set(ids).size !== ids.length) throw new Error('存储数据包含重复 ID');
  const siteIds = new Set(sites.map(site => site.id));
  const spaceIds = new Set(spaces.map(space => space.id));
  const pairs = new Set<string>();
  for (const account of accounts) {
    if (!siteIds.has(account.siteId) || !spaceIds.has(account.spaceId)) throw new Error('账号引用的网站空间或账号空间不存在');
    const pair = `${account.siteId}/${account.spaceId}`;
    if (pairs.has(pair)) throw new Error('同一网站空间在同一账号空间不能重复关联账号');
    pairs.add(pair);
  }
  for (const shortcut of shortcuts) {
    if (!spaceIds.has(shortcut.spaceId)) throw new Error('快捷方式引用的账号空间不存在');
    if (shortcut.siteId && (!siteIds.has(shortcut.siteId) || !pairs.has(`${shortcut.siteId}/${shortcut.spaceId}`))) {
      throw new Error('快捷方式引用的网站空间与账号空间关联不存在');
    }
  }
  return { schemaVersion: 1, sites, spaces, accounts, shortcuts, settings: chromePath === undefined ? {} : { chromePath } };
}
