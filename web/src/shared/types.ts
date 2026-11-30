export type MemorySaver = 'maximum' | 'off';
export interface Site { id: string; name: string; url: string; color: string }
export interface Space { id: string; name: string; note: string; tags?: string[]; memorySaver: MemorySaver; createdAt: string }
export interface AccountEntry { id: string; siteId: string; spaceId: string; label: string }
export interface Shortcut { id: string; spaceId: string; siteId?: string; title: string; url: string }
export interface AppData { schemaVersion: 1; sites: Site[]; spaces: Space[]; accounts: AccountEntry[]; shortcuts: Shortcut[]; settings: { chromePath?: string } }
export type ConfigurationData = Omit<AppData, 'settings'>;
export type ConfigurationConflictMode = 'keep-local' | 'use-imported';
export interface ConfigurationChangeCount { added: number; updated: number; kept: number }
export interface ConfigurationSummary {
  sites: ConfigurationChangeCount;
  spaces: ConfigurationChangeCount;
  accounts: ConfigurationChangeCount;
  shortcuts: ConfigurationChangeCount;
  conflictCount: number;
}
export interface ConfigurationImportPreview {
  token: string;
  exportedAt: string;
  counts: { sites: number; spaces: number; accounts: number; shortcuts: number };
  summaries: Record<ConfigurationConflictMode, ConfigurationSummary>;
}
export interface ConfigurationExportResult { canceled: boolean; filePath?: string }
export interface ConfigurationImportResult { snapshot: AppSnapshot; summary: ConfigurationSummary; backupPath: string }
export interface ChromeInstallation { path: string; version: string }
export interface SpaceFocusResult { focused: boolean; windowCount: number; attentionRequested?: boolean }
export interface SpaceRuntime {
  spaceId: string; windowCount: number;
  state: 'stopped' | 'running' | 'background' | 'opening' | 'closing' | 'error';
  configurationPending: boolean; error?: string;
}
export interface AppSnapshot { data: AppData; chrome: ChromeInstallation | null; runtime: SpaceRuntime[]; dataDirectory: string; warnings: string[]; platform: string; browserCapability?: { supported: boolean; message?: string } }
export interface CreateSpaceInput { name: string; note?: string; tags?: string[]; memorySaver?: MemorySaver; siteIds?: string[] }
export interface UpdateSpaceInput { name?: string; note?: string; tags?: string[]; memorySaver?: MemorySaver }
export interface SiteInput { name: string; url: string; color?: string }
export interface AddAccountInput { siteId: string; spaceId?: string; spaceName?: string; label: string; tags?: string[] }
export interface ShortcutInput { spaceId: string; siteId?: string; title: string; url: string }
export interface MultiChromeAPI {
  snapshot(): Promise<AppSnapshot>;
  createSpace(input: CreateSpaceInput): Promise<AppSnapshot>;
  updateSpace(id: string, input: UpdateSpaceInput): Promise<AppSnapshot>;
  deleteSpace(id: string): Promise<AppSnapshot>;
  createSite(input: SiteInput): Promise<AppSnapshot>;
  updateSite(id: string, input: SiteInput): Promise<AppSnapshot>;
  deleteSite(id: string): Promise<AppSnapshot>;
  addAccount(input: AddAccountInput): Promise<AppSnapshot>;
  updateAccount(id: string, label: string): Promise<AppSnapshot>;
  removeAccount(id: string): Promise<AppSnapshot>;
  addShortcut(input: ShortcutInput): Promise<AppSnapshot>;
  updateShortcut(id: string, input: Omit<ShortcutInput, 'spaceId'>): Promise<AppSnapshot>;
  removeShortcut(id: string): Promise<AppSnapshot>;
  openSpace(id: string): Promise<AppSnapshot>;
  openUrl(spaceId: string, url: string): Promise<AppSnapshot>;
  focusSpace(id: string): Promise<SpaceFocusResult>;
  closeSpace(id: string): Promise<AppSnapshot>;
  openPerformanceSettings(id: string): Promise<void>;
  openDataDirectory(): Promise<void>;
  selectChrome(): Promise<AppSnapshot>;
  exportConfiguration(password: string): Promise<ConfigurationExportResult>;
  previewConfigurationImport(password: string): Promise<ConfigurationImportPreview | null>;
  applyConfigurationImport(token: string, mode: ConfigurationConflictMode): Promise<ConfigurationImportResult>;
}
declare global { interface Window { multiChrome: MultiChromeAPI } }
