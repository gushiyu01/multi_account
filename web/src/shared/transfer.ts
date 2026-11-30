import type {
  AccountEntry, AppData, ConfigurationChangeCount, ConfigurationConflictMode,
  ConfigurationData, ConfigurationSummary, Shortcut,
} from './types';
import { parseAppData } from './validation';

export type { ConfigurationData, ConfigurationConflictMode, ConfigurationSummary } from './types';

const collections = ['sites', 'spaces', 'accounts', 'shortcuts'] as const;
type Collection = typeof collections[number];
const portableKeys = ['schemaVersion', ...collections];

/** A portable document contains metadata only, never machine settings or browser files. */
export function parseConfigurationData(input: unknown): ConfigurationData {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) throw new Error('配置必须是对象');
  const prototype = Object.getPrototypeOf(input);
  if (prototype !== Object.prototype && prototype !== null) throw new Error('配置格式无效');
  if (Reflect.ownKeys(input).some(key => typeof key !== 'string' || !portableKeys.includes(key))) {
    throw new Error('配置包含不支持的字段；不能导入本机设置或浏览器数据');
  }
  const value = input as Record<string, unknown>;
  const validated = parseAppData({
    schemaVersion: value.schemaVersion, sites: value.sites, spaces: value.spaces,
    accounts: value.accounts, shortcuts: value.shortcuts, settings: {},
  });
  const { settings: _settings, ...portable } = validated;
  return portable;
}

export function portableFromApp(data: AppData): ConfigurationData {
  return parseConfigurationData({
    schemaVersion: data.schemaVersion, sites: data.sites, spaces: data.spaces,
    accounts: data.accounts, shortcuts: data.shortcuts,
  });
}

function summary(): ConfigurationSummary {
  const count = (): ConfigurationChangeCount => ({ added: 0, updated: 0, kept: 0 });
  return { sites: count(), spaces: count(), accounts: count(), shortcuts: count(), conflictCount: 0 };
}

function assertNoCrossTypeCollisions(current: AppData, incoming: ConfigurationData): void {
  const types = new Map<string, Collection>();
  for (const collection of collections) for (const record of current[collection]) types.set(record.id, collection);
  for (const collection of collections) {
    for (const record of incoming[collection]) {
      const existingType = types.get(record.id);
      if (existingType && existingType !== collection) throw new Error('配置 UUID 与本机其他类型记录冲突，未导入');
    }
  }
}

/** Choose one representative per identity, preferring a source record with the exact local UUID. */
function mergeGroups<T extends { id: string }>(
  records: T[], incoming: T[], targetFor: (record: T) => string,
  count: ConfigurationChangeCount, result: ConfigurationSummary, mode: ConfigurationConflictMode,
  identifiedIds?: ReadonlySet<string>,
): void {
  const groups = new Map<string, T[]>();
  for (const record of incoming) {
    const target = targetFor(record);
    const group = groups.get(target) || [];
    group.push(record); groups.set(target, group);
  }
  const positions = new Map(records.map((record, index) => [record.id, index]));
  for (const [target, group] of groups) {
    const representative = group.find(record => record.id === target)
      || group.find(record => identifiedIds?.has(record.id)) || group[0];
    const candidate = { ...representative, id: target };
    const position = positions.get(target);
    if (position === undefined) {
      positions.set(target, records.length);
      records.push(candidate); count.added++;
    } else if (JSON.stringify(records[position]) === JSON.stringify(candidate)) count.kept++;
    else {
      result.conflictCount++;
      if (mode === 'use-imported') { records[position] = candidate; count.updated++; }
      else count.kept++;
    }
    // Multiple foreign UUIDs can refer to one canonical website/account/shortcut.
    count.kept += group.length - 1;
  }
}

function accountKey(account: AccountEntry): string { return `${account.siteId}/${account.spaceId}`; }
function shortcutKey(shortcut: Shortcut): string {
  return JSON.stringify([shortcut.spaceId, shortcut.siteId || null, shortcut.title, shortcut.url]);
}

/** Merge validated metadata without deleting records, changing profile identities, or changing local settings. */
export function mergeConfiguration(
  current: AppData, input: ConfigurationData, mode: ConfigurationConflictMode = 'keep-local',
): { data: AppData; summary: ConfigurationSummary } {
  if (mode !== 'keep-local' && mode !== 'use-imported') throw new Error('配置冲突处理方式无效');
  const data = parseAppData(current);
  const incoming = parseConfigurationData(input);
  assertNoCrossTypeCollisions(data, incoming);
  const result = summary();

  const siteById = new Map(data.sites.map(site => [site.id, site]));
  const accountById = new Map(data.accounts.map(account => [account.id, account]));
  const siteAliases = new Map<string, string>();
  for (const site of incoming.sites) if (siteById.has(site.id)) siteAliases.set(site.id, site.id);
  // Account UUIDs and spaces survive URL deduplication, so they can recover a
  // previously imported foreign website identity even after either URL changes.
  for (const account of incoming.accounts) {
    const existing = accountById.get(account.id);
    if (!existing) continue;
    if (existing.spaceId !== account.spaceId) throw new Error('已有账号入口关联的账号空间与网站空间不能改变，未导入');
    if (siteById.has(account.siteId)) continue;
    const target = siteAliases.get(account.siteId);
    if (target && target !== existing.siteId) throw new Error('配置网站空间 UUID 的账号关联与本机冲突，未导入');
    siteAliases.set(account.siteId, existing.siteId);
  }
  const identifiedSiteIds = new Set(siteAliases.keys());
  // Mirror mergeGroups' representative choice before anchoring other URL aliases.
  const incomingSiteByTarget = new Map<string, typeof incoming.sites[number]>();
  for (const site of incoming.sites) {
    const target = siteAliases.get(site.id);
    if (target && (!incomingSiteByTarget.has(target) || site.id === target)) incomingSiteByTarget.set(target, site);
  }
  const siteByUrl = new Map<string, string>();
  // Only the chosen URL can anchor foreign UUIDs; discarded old/new values must not absorb records.
  for (const site of data.sites) {
    const effective = mode === 'use-imported' ? incomingSiteByTarget.get(site.id) || site : site;
    if (!siteByUrl.has(effective.url)) siteByUrl.set(effective.url, site.id);
  }
  for (const site of incoming.sites) {
    const identifiedTarget = siteAliases.get(site.id);
    const target = identifiedTarget || siteByUrl.get(site.url) || site.id;
    siteAliases.set(site.id, target);
    if (!identifiedTarget && !siteByUrl.has(site.url)) siteByUrl.set(site.url, target);
  }
  mergeGroups(data.sites, incoming.sites, site => siteAliases.get(site.id)!, result.sites, result, mode, identifiedSiteIds);

  const spaceById = new Map(data.spaces.map(space => [space.id, space]));
  for (const space of incoming.spaces) {
    const existing = spaceById.get(space.id);
    if (existing && existing.createdAt !== space.createdAt) throw new Error('已有账号空间的创建时间不能改变，未导入');
  }
  mergeGroups(data.spaces, incoming.spaces, space => space.id, result.spaces, result, mode);

  const accounts = incoming.accounts.map(account => ({ ...account, siteId: siteAliases.get(account.siteId)! }));
  const accountByPair = new Map(data.accounts.map(account => [accountKey(account), account.id]));
  const accountAliases = new Map<string, string>();
  for (const account of accounts) {
    const existing = accountById.get(account.id);
    if (existing && accountKey(existing) !== accountKey(account)) throw new Error('已有账号入口关联的账号空间与网站空间不能改变，未导入');
    const pair = accountKey(account);
    const target = existing?.id || accountByPair.get(pair) || account.id;
    accountAliases.set(account.id, target);
    if (!accountByPair.has(pair)) accountByPair.set(pair, target);
  }
  mergeGroups(data.accounts, accounts, account => accountAliases.get(account.id)!, result.accounts, result, mode);

  const shortcuts = incoming.shortcuts.map(shortcut => ({
    ...shortcut, ...(shortcut.siteId ? { siteId: siteAliases.get(shortcut.siteId)! } : {}),
  }));
  const shortcutById = new Map(data.shortcuts.map(shortcut => [shortcut.id, shortcut]));
  for (const shortcut of shortcuts) {
    const existing = shortcutById.get(shortcut.id);
    if (existing && existing.spaceId !== shortcut.spaceId) throw new Error('已有快捷网址不能更换账号空间，未导入');
  }
  const incomingShortcutById = new Map(shortcuts.map(shortcut => [shortcut.id, shortcut]));
  const shortcutByContent = new Map<string, string>();
  for (const shortcut of data.shortcuts) {
    const effective = mode === 'use-imported' ? incomingShortcutById.get(shortcut.id) || shortcut : shortcut;
    const key = shortcutKey(effective);
    if (!shortcutByContent.has(key)) shortcutByContent.set(key, shortcut.id);
  }
  const shortcutAliases = new Map<string, string>();
  for (const shortcut of shortcuts) {
    const key = shortcutKey(shortcut);
    const target = shortcutById.has(shortcut.id) ? shortcut.id : shortcutByContent.get(key) || shortcut.id;
    shortcutAliases.set(shortcut.id, target);
    if (!shortcutById.has(shortcut.id) && !shortcutByContent.has(key)) shortcutByContent.set(key, target);
  }
  mergeGroups(data.shortcuts, shortcuts, shortcut => shortcutAliases.get(shortcut.id)!, result.shortcuts, result, mode);
  return { data: parseAppData(data), summary: result };
}
