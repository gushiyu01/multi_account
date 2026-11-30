import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Check, ChevronRight, CircleHelp, Download, ExternalLink, FolderOpen, Globe2, Layers3, Leaf, Link2, Loader2, LockKeyhole, Monitor, PanelLeftClose, PanelLeftOpen, Pencil, Plus, Search, Settings2, ShieldCheck, Square, Tag, Trash2, Upload, X } from 'lucide-react';
import type { AccountEntry, AppSnapshot, ConfigurationConflictMode, ConfigurationExportResult, ConfigurationImportPreview, ConfigurationImportResult, MemorySaver, Shortcut, Site, Space, SpaceRuntime } from '../shared/types';
import { createPreviewAPI } from './preview';
import { TagEditor } from './TagEditor';

const isPreview = !window.multiChrome;
const api = window.multiChrome || createPreviewAPI();
type View = 'sites' | 'spaces';
type ModalKind = 'space' | 'site' | 'account' | 'accountName' | 'shortcut' | 'settings' | 'export' | 'import' | 'deleteSpace' | 'deleteSite' | 'deleteAccount' | 'deleteShortcut';
interface Form { name: string; note: string; tags: string[]; memorySaver: MemorySaver; siteIds: string[]; url: string; color: string; label?: string; spaceId: string; spaceQuery: string; choice: 'new' | 'existing'; title: string; siteId: string }
const emptyForm = (): Form => ({ name: '', note: '', tags: [], memorySaver: 'maximum', siteIds: [], url: '', color: '#28634f', spaceId: '', spaceQuery: '', choice: 'new', title: '', siteId: '' });
const runtimeLabel: Record<SpaceRuntime['state'], string> = { stopped: '未启动', running: '运行中', background: '后台运行', opening: '正在打开', closing: '正在关闭', error: '状态异常' };
const configurationGroups = [['sites', '网站空间'], ['spaces', '账号空间'], ['accounts', '账号入口'], ['shortcuts', '快捷网址']] as const;
function remembered(key: string, fallback: string) { try { return localStorage.getItem(key) || fallback; } catch { return fallback; } }
function initialSidebarCollapsed() {
  const stored = remembered('mc-sidebar-collapsed', '');
  return stored ? stored === 'true' : window.matchMedia('(max-width: 760px)').matches;
}
function siteHostname(url: string) { try { return new URL(url).host; } catch { return url; } }
function SiteMark({ site, large = false }: { site: Site; large?: boolean }) { return <span className={`site-mark ${large ? 'large' : ''}`} style={{ '--site-color': site.color } as React.CSSProperties}>{site.name === 'GitHub' ? <Globe2 size={large ? 25 : 17} /> : site.name === 'Google' ? <span className="google-mark">G</span> : site.name.charAt(0).toUpperCase()}</span>; }
function IconButton({ title, children, onClick, disabled = false, danger = false }: { title: string; children: ReactNode; onClick: () => void; disabled?: boolean; danger?: boolean }) { return <button type="button" className={`icon-button ${danger ? 'danger' : ''}`} title={title} aria-label={title} onClick={onClick} disabled={disabled}>{children}</button>; }
function Status({ runtime }: { runtime?: SpaceRuntime }) { const state = runtime?.state || 'stopped'; return <span className={`status status-${state}`}><i />{runtimeLabel[state]}{state === 'running' && runtime?.windowCount ? ` · ${runtime.windowCount} 个窗口` : ''}</span>; }

function accountSpaceSearchTerms(query: string) { return query.toLowerCase().match(/\S+/g) ?? []; }
function matchesAccountSpace(space: Space, terms: string[]) {
  if (!terms.length) return true;
  const fields = [space.name, space.note, ...(space.tags ?? [])].map(value => value.toLowerCase());
  return terms.every(term => fields.some(value => value.includes(term)));
}

export default function App() {
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [loadError, setLoadError] = useState('');
  const [view, setView] = useState<View>(remembered('mc-view', 'sites') === 'spaces' ? 'spaces' : 'sites');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(initialSidebarCollapsed);
  const [selectedSite, setSelectedSite] = useState(remembered('mc-site', 'google'));
  const [selectedSpace, setSelectedSpace] = useState(remembered('mc-space', ''));
  const [query, setQuery] = useState('');
  const [accountQuery, setAccountQuery] = useState('');
  const [modal, setModal] = useState<ModalKind | null>(null);
  const [editingId, setEditingId] = useState('');
  const [form, setForm] = useState<Form>(emptyForm);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const [transferPassword, setTransferPassword] = useState('');
  const [transferConfirmation, setTransferConfirmation] = useState('');
  const [importPreview, setImportPreview] = useState<ConfigurationImportPreview | null>(null);
  const [importMode, setImportMode] = useState<ConfigurationConflictMode>('keep-local');
  const busyRef = useRef(false);
  const refreshingRef = useRef(false);
  const revision = useRef(0);
  const modalRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const accountListRef = useRef<HTMLDivElement>(null);
  const data = snapshot?.data;
  const isAndroid = snapshot?.platform === 'android';
  const browserAvailable = snapshot?.browserCapability?.supported !== false;
  const memoryConfigurationMode = !snapshot?.chrome ? 'missing' : /^158(?:\.|$)/.test(snapshot.chrome.version) ? 'automatic' : 'manual';
  const keyword = query.trim().toLowerCase();
  const accountKeyword = accountQuery.trim().toLowerCase();
  const matchesSite = (item: Site) => !keyword || [item.name, item.url].some(value => value.toLowerCase().includes(keyword));
  const matchesAccountKeyword = (account: AccountEntry, term: string) => {
    const accountSpace = data?.spaces.find(s => s.id === account.spaceId);
    return !term || [account.label, accountSpace?.name || '', accountSpace?.note || '', ...(accountSpace?.tags || [])].some(value => value.toLowerCase().includes(term));
  };
  const matchesAccount = (account: AccountEntry) => matchesAccountKeyword(account, keyword);
  const visibleSites = data?.sites.filter(s => matchesSite(s) || data.accounts.some(a => a.siteId === s.id && matchesAccount(a))) || [];
  const siteOptions = view === 'sites' && keyword ? visibleSites : data?.sites || [];
  const site = siteOptions.find(s => s.id === selectedSite) || siteOptions[0];
  const siteAccounts = data?.accounts.filter(a => a.siteId === site?.id) || [];
  const matchingSiteAccounts = (!site || matchesSite(site) ? siteAccounts : siteAccounts.filter(matchesAccount)).filter(account => matchesAccountKeyword(account, accountKeyword));
  const accountCountLabel = accountKeyword || (keyword && site && !matchesSite(site)) ? `${matchingSiteAccounts.length} / ${siteAccounts.length} 个` : `共 ${siteAccounts.length} 个`;
  const visibleSpaces = data?.spaces.filter(s => !keyword || [s.name, s.note, ...(s.tags || []), ...data.accounts.filter(a => a.spaceId === s.id).map(a => a.label), ...data.shortcuts.filter(a => a.spaceId === s.id).flatMap(a => [a.title, a.url])].some(v => v.toLowerCase().includes(keyword))) || [];
  const effectiveSpaceId = view === 'sites' ? (matchingSiteAccounts.some(a => a.spaceId === selectedSpace) ? selectedSpace : matchingSiteAccounts[0]?.spaceId) : (visibleSpaces.some(s => s.id === selectedSpace) ? selectedSpace : visibleSpaces[0]?.id);
  const space = data?.spaces.find(s => s.id === effectiveSpaceId);
  const runtime = snapshot?.runtime.find(r => r.spaceId === space?.id);
  const spaceAccounts = data?.accounts.filter(a => a.spaceId === space?.id) || [];
  const shortcuts = data?.shortcuts.filter(s => s.spaceId === space?.id) || [];
  const runningCount = snapshot?.runtime.filter(r => r.state === 'running' || r.state === 'background').length || 0;
  const knownTags = useMemo(() => [...new Set(data?.spaces.flatMap(s => s.tags || []) || [])], [data]);

  const notify = (text: string, error = false) => setNotice({ text, error });
  function reportFocus(result: unknown) {
    const focus = result as { focused: boolean; windowCount: number; attentionRequested?: boolean };
    notify(isAndroid ? (focus.focused ? '已打开该账号空间的应用内浏览器' : '该账号空间尚未打开浏览器') : focus.focused ? '已定位到账号空间窗口' : focus.windowCount > 0 ? focus.attentionRequested ? '已找到账号空间窗口，但 Windows 未允许切到前台。已请求任务栏提醒，请点击该账号空间的 Chrome 窗口。' : '已找到账号空间窗口，但 Windows 未允许切到前台。请从任务栏进入该账号空间。' : '未找到可定位的窗口，请重新打开账号空间');
  }
  const refresh = async () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    const before = revision.current;
    try { const next = await api.snapshot(); if (!busyRef.current && before === revision.current) { setSnapshot(next); setLoadError(''); } }
    catch (error) { if (!snapshot) setLoadError(error instanceof Error ? error.message : '读取应用数据失败，请重试。'); }
    finally { refreshingRef.current = false; }
  };
  useEffect(() => { void refresh(); const timer = window.setInterval(() => { if (!busyRef.current) void refresh(); }, 5000); return () => window.clearInterval(timer); }, []);
  useEffect(() => { try { localStorage.setItem('mc-view', view); localStorage.setItem('mc-site', selectedSite); localStorage.setItem('mc-space', selectedSpace); } catch {} }, [view, selectedSite, selectedSpace]);
  useEffect(() => { try { localStorage.setItem('mc-sidebar-collapsed', String(sidebarCollapsed)); } catch {} }, [sidebarCollapsed]);
  useEffect(() => {
    if (sidebarCollapsed) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setSidebarCollapsed(true); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sidebarCollapsed]);
  useEffect(() => { setAccountQuery(''); }, [view, site?.id]);
  useEffect(() => {
    const list = accountListRef.current;
    const row = list?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!list || !row) return;
    const listBounds = list.getBoundingClientRect();
    const rowBounds = row.getBoundingClientRect();
    if (rowBounds.top < listBounds.top) list.scrollTop -= listBounds.top - rowBounds.top + 8;
    else if (rowBounds.bottom > listBounds.bottom) list.scrollTop += rowBounds.bottom - listBounds.bottom + 8;
  }, [view, site?.id, space?.id, keyword, accountKeyword]);
  useEffect(() => { if (!notice) return; const timer = window.setTimeout(() => setNotice(null), notice.error ? 9000 : 4500); return () => window.clearTimeout(timer); }, [notice]);
  useEffect(() => {
    const handler = (event: KeyboardEvent) => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !modal) { event.preventDefault(); setSidebarCollapsed(false); window.requestAnimationFrame(() => searchRef.current?.focus()); } };
    window.addEventListener('keydown', handler); return () => window.removeEventListener('keydown', handler);
  }, [modal]);
  useEffect(() => { if (modal === 'import') modalRef.current?.querySelector<HTMLElement>(importPreview ? '[data-import-summary]' : '#configuration-import-password')?.focus(); }, [modal, importPreview]);
  useEffect(() => {
    if (!modal) return;
    const previous = document.activeElement as HTMLElement | null;
    const container = modalRef.current;
    const nodes = () => Array.from(container?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]') || []);
    const target = container?.querySelector<HTMLElement>('[data-initial-focus]') || nodes()[0];
    target?.focus();
    const handle = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busyRef.current) { event.preventDefault(); closeModal(); }
      if (event.key === 'Tab') { const list = nodes(); if (event.shiftKey && document.activeElement === list[0]) { event.preventDefault(); list.at(-1)?.focus(); } else if (!event.shiftKey && document.activeElement === list.at(-1)) { event.preventDefault(); list[0]?.focus(); } }
    };
    window.addEventListener('keydown', handle);
    return () => { window.removeEventListener('keydown', handle); previous?.focus(); };
  }, [modal]);

  async function perform(label: string, action: () => Promise<unknown>, success?: string, onSuccess?: (result: unknown) => void) {
    if (busyRef.current) return;
    busyRef.current = true; revision.current++; setBusy(label);
    try { const result = await action(); if (result && typeof result === 'object' && 'data' in result) setSnapshot(result as AppSnapshot); if (success) notify(success); onSuccess?.(result); }
    catch (error) { notify(error instanceof Error ? error.message : '操作未完成，请重试。', true); }
    finally { busyRef.current = false; setBusy(''); }
  }
  function resetTransfer() { setTransferPassword(''); setTransferConfirmation(''); setImportPreview(null); setImportMode('keep-local'); }
  function closeModal() { resetTransfer(); setModal(null); }
  function show(kind: ModalKind, id = '', values: Partial<Form> = {}) { resetTransfer(); setForm({ ...emptyForm(), ...values }); setEditingId(id); setModal(kind); }
  const update = <K extends keyof Form>(key: K, value: Form[K]) => setForm(current => ({ ...current, [key]: value }));
  function createSpace() { show('space', '', { siteIds: data?.sites.map(s => s.id) || [] }); }
  function editSpace(target: Space) { show('space', target.id, { name: target.name, note: target.note, tags: target.tags || [], memorySaver: target.memorySaver }); }
  function editSite(target: Site) { show('site', target.id, { name: target.name, url: target.url, color: target.color }); }
  function addAccount(targetSite = site?.id || '', targetSpace = '') { show('account', '', { siteId: targetSite, spaceId: targetSpace, choice: targetSpace ? 'existing' : 'new' }); }
  function editShortcut(target: Shortcut) { show('shortcut', target.id, { title: target.title, url: target.url, siteId: target.siteId || '', spaceId: target.spaceId }); }
  function openShortcut(target: Shortcut) { void perform(`open-${target.id}`, () => api.openUrl(target.spaceId, target.url), isPreview ? '演示：已模拟在所属账号空间打开标签' : isAndroid ? '已在该账号空间的应用内浏览器打开页面' : '已发送到该账号空间的 Chrome 标签'); }
  function chooseSpace(id: string) { setSelectedSpace(id); setSidebarCollapsed(true); }
  function chooseSite(item: Site) {
    setSidebarCollapsed(true);
    setAccountQuery('');
    setSelectedSite(item.id);
    const accounts = data?.accounts.filter(a => a.siteId === item.id && (matchesSite(item) || matchesAccount(a))) || [];
    const match = accounts.find(a => a.spaceId === selectedSpace) || accounts[0];
    if (match) setSelectedSpace(match.spaceId);
  }

  const modalTitle = modal === 'space' ? (editingId ? '编辑账号空间' : '创建账号空间') : modal === 'site' ? (editingId ? '编辑网站空间' : '添加网站空间') : modal === 'account' ? '添加账号入口' : modal === 'accountName' ? '编辑账号备注' : modal === 'shortcut' ? (editingId ? '编辑快捷网址' : '添加快捷网址') : modal === 'settings' ? '应用设置' : modal === 'export' ? '导出加密配置' : modal === 'import' ? '导入加密配置' : modal === 'deleteSpace' ? '删除整个账号空间？' : modal === 'deleteSite' ? '删除网站空间？' : modal === 'deleteAccount' ? '移除账号入口？' : '删除快捷网址？';
  const isDelete = modal?.startsWith('delete');
  const accountCandidates = data?.spaces ?? [];
  const isExistingSpaceChoice = modal === 'account' && form.choice === 'existing';
  const accountSpaceTerms = isExistingSpaceChoice ? accountSpaceSearchTerms(form.spaceQuery) : [];
  const matchingAccountSpaces = accountSpaceTerms.length ? accountCandidates.filter(candidate => matchesAccountSpace(candidate, accountSpaceTerms)) : accountCandidates;
  const selectedAccountSpace = isExistingSpaceChoice ? matchingAccountSpaces.find(candidate => candidate.id === form.spaceId) : undefined;
  const accountSiteLinks = new Map<string, AccountEntry>();
  if (isExistingSpaceChoice) {
    for (const account of data?.accounts ?? []) {
      if (account.siteId === form.siteId) accountSiteLinks.set(account.spaceId, account);
    }
  }
  const existingAccount = selectedAccountSpace ? accountSiteLinks.get(selectedAccountSpace.id) : undefined;
  const accountLabel = existingAccount?.label ?? form.label ?? selectedAccountSpace?.name ?? '';
  const accountSpaceHint = !accountCandidates.length ? '还没有创建账号空间，请先创建新的账号空间。'
    : !matchingAccountSpaces.length ? '没有匹配的账号空间，请更换或清空关键词。'
    : existingAccount ? '该网站已有账号入口，点击“使用此账号”即可切换。'
    : accountSpaceTerms.length ? `找到 ${matchingAccountSpaces.length} 个账号空间，请从下拉列表选择。`
    : '显示全部账号空间；已添加的网站可以直接使用原有账号。';
  function chooseAccountSite(siteId: string) {
    setForm(current => ({ ...current, siteId, spaceId: '', spaceQuery: '' }));
  }
  function chooseAccountSpaceMode(choice: Form['choice']) {
    setForm(current => ({ ...current, choice, spaceQuery: '' }));
  }
  function searchAccountSpaces(spaceQuery: string) {
    const terms = accountSpaceSearchTerms(spaceQuery);
    setForm(current => {
      const selected = accountCandidates.find(candidate => candidate.id === current.spaceId);
      return { ...current, spaceQuery, spaceId: selected && matchesAccountSpace(selected, terms) ? selected.id : '' };
    });
  }
  const transferPasswordLength = Array.from(transferPassword).length;
  const exportPasswordValid = transferPasswordLength >= 8 && transferPasswordLength <= 256 && transferConfirmation === transferPassword;
  const transferSubmitDisabled = modal === 'export' ? !exportPasswordValid : modal === 'import' && !importPreview ? transferPasswordLength < 8 || transferPasswordLength > 256 : false;
  const modalSubmitLabel = busy ? '正在处理…' : modal === 'export' ? '选择位置并导出' : modal === 'import' ? importPreview ? '确认导入配置' : '选择文件并预览' : isDelete ? modal === 'deleteSpace' ? '继续删除账号空间' : '确认删除' : editingId ? '保存修改' : modal === 'account' ? existingAccount ? '使用此账号' : '添加账号入口' : modal === 'space' ? '创建账号空间' : '保存';
  async function submit() {
    const done = () => closeModal();
    if (modal === 'export') {
      if (!exportPasswordValid) { notify('请输入 8–256 个字符的密码，并确保两次输入一致。', true); return; }
      await perform('export', () => api.exportConfiguration(transferPassword), undefined, result => {
        const exported = result as ConfigurationExportResult;
        notify(exported.canceled ? '已取消导出配置' : `加密配置已导出：${exported.filePath || '所选文件'}`);
        done();
      });
    } else if (modal === 'import') {
      if (!importPreview) {
        if (transferPasswordLength < 8 || transferPasswordLength > 256) { notify('请输入导出配置时设置的 8–256 个字符的密码。', true); return; }
        await perform('import-preview', () => api.previewConfigurationImport(transferPassword), undefined, result => {
          setTransferPassword(''); setTransferConfirmation('');
          if (!result) { notify('已取消选择配置文件'); return; }
          setImportPreview(result as ConfigurationImportPreview);
        });
      } else {
        await perform('import-apply', () => api.applyConfigurationImport(importPreview.token, importMode), undefined, result => {
          const imported = result as ConfigurationImportResult;
          setSnapshot(imported.snapshot); setQuery('');
          notify(`配置已导入。导入前备份：${imported.backupPath}`);
          done();
        });
      }
    } else if (modal === 'space') {
      if (editingId) await perform('save', () => api.updateSpace(editingId, { name: form.name.trim(), note: form.note.trim(), tags: form.tags, memorySaver: form.memorySaver }), '账号空间设置已保存', done);
      else await perform('save', () => api.createSpace({ name: form.name.trim(), note: form.note.trim(), tags: form.tags, memorySaver: form.memorySaver, siteIds: form.siteIds }), '账号空间已创建', result => { const next = result as AppSnapshot; const newest = next.data.spaces.at(-1); if (newest) setSelectedSpace(newest.id); setQuery(''); setView('spaces'); done(); });
    } else if (modal === 'site') {
      const input = { name: form.name.trim(), url: form.url.trim(), color: form.color };
      await perform('save', () => editingId ? api.updateSite(editingId, input) : api.createSite(input), '网站空间已保存', result => {
        const next = result as AppSnapshot;
        if (!editingId) {
          setSelectedSite(next.data.sites.at(-1)!.id);
          setQuery('');
          setAccountQuery('');
        }
        setView('sites'); done();
      });
    } else if (modal === 'account') {
      const selectAccount = (spaceId: string) => { setQuery(''); setAccountQuery(''); setSelectedSite(form.siteId); setSelectedSpace(spaceId); setView('sites'); done(); };
      if (existingAccount) { selectAccount(existingAccount.spaceId); notify('已切换到已有账号'); return; }
      if (form.choice === 'existing' && !selectedAccountSpace) { notify('请选择一个已有账号空间。', true); return; }
      const label = accountLabel.trim();
      await perform('save', () => api.addAccount({ siteId: form.siteId, label, ...(form.choice === 'existing' ? { spaceId: form.spaceId } : { spaceName: form.name.trim() || label, tags: form.tags }) }), (isAndroid ? '账号入口已添加，请在应用内浏览器中手动登录' : '账号入口已添加，请在 Chrome 中手动登录'), result => { const next = result as AppSnapshot; const added = form.choice === 'existing' ? next.data.accounts.find(a => a.siteId === form.siteId && a.spaceId === form.spaceId) : next.data.accounts.at(-1); if (added) selectAccount(added.spaceId); });
    } else if (modal === 'accountName') {
      await perform('save', () => api.updateAccount(editingId, accountLabel.trim()), '账号备注已保存', done);
    } else if (modal === 'shortcut') {
      const input = { title: form.title.trim(), url: form.url.trim(), ...(form.siteId ? { siteId: form.siteId } : {}) };
      await perform('save', () => editingId ? api.updateShortcut(editingId, input) : api.addShortcut({ ...input, spaceId: form.spaceId }), '快捷网址已保存', done);
    } else if (modal === 'deleteSpace') {
      await perform('delete', () => api.deleteSpace(editingId), undefined, result => { const next = result as AppSnapshot; notify(next.data.spaces.some(s => s.id === editingId) ? '已取消删除，账号空间已保留' : '账号空间及其浏览器数据已删除'); done(); });
    } else if (modal === 'deleteSite') await perform('delete', () => api.deleteSite(editingId), '网站空间已删除，账号空间和浏览器数据已保留', done);
    else if (modal === 'deleteAccount') await perform('delete', () => api.removeAccount(editingId), '账号入口已移除，账号空间和浏览器数据已保留', done);
    else if (modal === 'deleteShortcut') await perform('delete', () => api.removeShortcut(editingId), '快捷网址已删除', done);
  }

  const renderTransfer = () => <>
    <div className="transfer-scope"><LockKeyhole size={19} /><div><strong>只迁移管理配置，不迁移登录数据</strong><p>包含网站空间、账号空间、标签、账号备注和快捷网址。不包含{isAndroid ? '应用内浏览器' : 'Chrome'}登录状态或浏览数据；导入后仍需在对应账号空间登录。</p></div></div>
    {modal === 'export' && <>
      <label className="field" htmlFor="configuration-export-password">配置导出密码<input id="configuration-export-password" aria-label="配置导出密码" data-initial-focus type="password" autoComplete="off" spellCheck={false} required minLength={8} maxLength={512} disabled={!!busy} value={transferPassword} onChange={event => setTransferPassword(event.target.value)} /><small>8–256 个字符。请妥善保管密码，读取此配置文件时需要使用。</small></label>
      <label className="field" htmlFor="configuration-export-confirmation">确认导出密码<input id="configuration-export-confirmation" aria-label="确认导出密码" type="password" autoComplete="off" spellCheck={false} required minLength={8} maxLength={512} disabled={!!busy} aria-invalid={!!transferConfirmation && transferConfirmation !== transferPassword} aria-describedby="configuration-confirmation-help" value={transferConfirmation} onChange={event => setTransferConfirmation(event.target.value)} /><small id="configuration-confirmation-help" className={transferConfirmation && transferConfirmation !== transferPassword ? 'password-mismatch' : ''}>{transferConfirmation && transferConfirmation !== transferPassword ? '两次输入的密码不一致。' : '再次输入相同密码后，选择加密配置的保存位置。'}</small></label>
      <div className="configuration-counts" aria-label="当前配置数量">{configurationGroups.map(([key, label]) => <div key={key}><strong>{data?.[key].length || 0}</strong><span>{label}</span></div>)}</div>
    </>}
    {modal === 'import' && !importPreview && <label className="field" htmlFor="configuration-import-password">配置文件密码<input id="configuration-import-password" aria-label="配置文件密码" data-initial-focus type="password" autoComplete="off" spellCheck={false} required minLength={8} maxLength={512} disabled={!!busy} value={transferPassword} onChange={event => setTransferPassword(event.target.value)} /><small>输入导出时设置的 8–256 个字符的密码，再选择 .multichrome 文件。读取后先预览，不会立即修改本机配置。</small></label>}
    {modal === 'import' && importPreview && <>
      <div className="transfer-review-heading" data-import-summary tabIndex={-1}><h3>配置预览</h3><span>导出于 {new Date(importPreview.exportedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}</span></div>
      <div className="configuration-counts" aria-label="导入文件配置数量">{configurationGroups.map(([key, label]) => <div key={key}><strong>{importPreview.counts[key]}</strong><span>{label}</span></div>)}</div>
      <table className="configuration-summary"><caption>记录差异预览 · 确认后按所选方案应用</caption><thead><tr><th scope="col">管理记录</th><th scope="col">新增</th><th scope="col">更新</th><th scope="col">保留 / 相同</th></tr></thead><tbody>{configurationGroups.map(([key, label]) => <tr key={key}><th scope="row">{label}</th><td>{importPreview.summaries[importMode][key].added}</td><td>{importPreview.summaries[importMode][key].updated}</td><td>{importPreview.summaries[importMode][key].kept}</td></tr>)}</tbody></table>
      <div className="transfer-conflicts" role="status">{importPreview.summaries[importMode].conflictCount ? `发现 ${importPreview.summaries[importMode].conflictCount} 条管理字段差异，请选择处理方式。` : '没有发现管理字段差异。新增记录会合并到本机配置。'}</div>
      <fieldset className="field"><legend>遇到管理字段差异时</legend><div className="choice-cards"><label className={importMode === 'keep-local' ? 'selected' : ''}><input type="radio" name="configuration-conflict-mode" aria-label="保留本机配置（推荐）" checked={importMode === 'keep-local'} disabled={!!busy} onChange={() => setImportMode('keep-local')} /><span><strong>保留本机配置 <em>推荐</em></strong><small>保留本机已有记录的名称、备注、网址等字段，仅添加新记录。</small></span></label><label className={importMode === 'use-imported' ? 'selected' : ''}><input type="radio" name="configuration-conflict-mode" aria-label="使用导入配置" checked={importMode === 'use-imported'} disabled={!!busy} onChange={() => setImportMode('use-imported')} /><span><strong>使用导入配置</strong><small>用导入文件覆盖有差异的管理字段，保留其他本机记录。</small></span></label></div></fieldset>
      <div className="form-note"><ShieldCheck size={16} /><span>确认导入前会保存一份本机配置备份。不会删除账号空间或{isAndroid ? '应用内浏览器' : 'Chrome'}数据，也不会打开浏览器窗口。</span></div>
      <button type="button" className="text-button transfer-reselect" disabled={!!busy} onClick={() => resetTransfer()}><FolderOpen size={14} />重新选择文件</button>
    </>}
  </>;

  const renderSpace = () => space && <section className="space-detail" aria-label="账号空间详情">
    <div className="detail-heading"><div className="space-emblem"><Layers3 size={27} strokeWidth={1.5} /></div><div className="detail-title"><div className="eyebrow">独立账号空间</div><h2>{space.name}</h2><p title={space.note || undefined}>{space.note || '一个独立的浏览环境，容纳你的多个网站。'}</p></div><div className="detail-menu"><IconButton title="编辑账号空间" onClick={() => editSpace(space)} disabled={!!busy}><Pencil size={17} /></IconButton><IconButton title="删除账号空间" onClick={() => show('deleteSpace', space.id)} disabled={!!busy} danger><Trash2 size={17} /></IconButton></div></div>
    <div className="space-tags"><Status runtime={runtime} /><span className="divider" /><span><ShieldCheck size={13} /> 独立浏览数据</span><span className="space-id" title={`账号空间 ID：${space.id}`}>{space.id.slice(0, 8)}</span></div>
    <div className="custom-tags" aria-label="账号空间标签"><Tag size={14} />{(space.tags || []).map(tag => <span className="tag-chip" key={tag}>{tag}</span>)}<button type="button" className="text-button" disabled={!!busy} onClick={() => editSpace(space)}><Plus size={13} />{space.tags?.length ? '编辑标签' : '添加标签'}</button></div>
    <div className="browser-controls"><button className="button primary" disabled={!!busy || !snapshot?.chrome || !browserAvailable} onClick={() => void perform(`open-${space.id}`, () => runtime?.state === 'running' ? api.focusSpace(space.id) : api.openSpace(space.id), runtime?.state === 'running' ? undefined : isPreview ? '演示：已模拟打开账号空间' : isAndroid ? '已打开该账号空间的应用内浏览器' : '已请求打开该账号空间的 Chrome', runtime?.state === 'running' ? reportFocus : undefined)}><Monitor size={16} />{busy === `open-${space.id}` ? '正在打开…' : runtime?.state === 'running' ? (isAndroid ? '打开浏览器' : '打开 / 定位账号空间') : '打开账号空间'}<ArrowRight size={15} /></button>{!isAndroid && <button className="button secondary" disabled={!!busy || runtime?.state !== 'running'} onClick={() => void perform('focus', () => api.focusSpace(space.id), undefined, reportFocus)}><ExternalLink size={15} />定位窗口</button>}<button className="button secondary" disabled={!!busy || !runtime || !['running', 'background'].includes(runtime.state)} onClick={() => void perform('close', () => api.closeSpace(space.id), undefined, result => { const r = (result as AppSnapshot).runtime.find(r => r.spaceId === space.id); notify(isAndroid ? '已关闭应用内浏览器，登录数据已保留' : r?.state === 'stopped' ? '账号空间窗口已关闭，登录数据已保留' : r?.windowCount === 0 ? '账号空间窗口已关闭，但 Chrome 后台进程尚未退出。待完全退出后应用内存设置。' : '窗口仍在运行，请查看 Chrome 中的关闭提示'); })}><Square size={14} />{isAndroid ? '关闭浏览器' : '关闭账号空间'}</button></div>
    {runtime?.error && <div className="inline-alert error">{runtime.error}</div>}
    {!isAndroid && runtime?.configurationPending && <div className="inline-alert"><Leaf size={16} />{memoryConfigurationMode === 'automatic' ? '内存节省设置待应用：该账号空间的 Chrome 完全退出后，下次启动时生效。' : memoryConfigurationMode === 'manual' ? `当前 Chrome ${snapshot?.chrome?.version} 未验证自动配置。请打开此账号空间的 Chrome 性能设置，手动${space.memorySaver === 'maximum' ? '启用内存节省并选择 Maximum' : '关闭内存节省'}。` : '尚未检测到 Chrome。请选择 Chrome 后配置本账号空间的内存节省。'}</div>}
    <div className="section-title"><div><h3>快捷网址 <span>{shortcuts.length}</span></h3><p>在此账号空间的 Chrome 标签中打开，共享这里的登录状态。</p></div><button className="text-button" disabled={!!busy} onClick={() => show('shortcut', '', { spaceId: space.id })}><Plus size={15} />添加网址</button></div>
    <div className="shortcut-grid">{shortcuts.map(shortcut => { const linkedSite = data?.sites.find(s => s.id === shortcut.siteId); return <article className="shortcut-card" key={shortcut.id}><button className="shortcut-open" disabled={!!busy || !snapshot?.chrome || !browserAvailable} onClick={() => openShortcut(shortcut)} title={shortcut.url}>{linkedSite ? <SiteMark site={linkedSite} /> : <span className="custom-mark"><Link2 size={17} /></span>}<span className="shortcut-copy"><strong>{shortcut.title}</strong><span>{siteHostname(shortcut.url)}</span></span><ArrowRight size={16} className="card-arrow" /></button><div className="shortcut-footer"><span title={shortcut.url}>{shortcut.url}</span><IconButton title={`编辑网址 ${shortcut.title}`} disabled={!!busy} onClick={() => editShortcut(shortcut)}><Pencil size={13} /></IconButton><IconButton title={`删除网址 ${shortcut.title}`} disabled={!!busy} onClick={() => show('deleteShortcut', shortcut.id)} danger><Trash2 size={13} /></IconButton></div></article>; })}<button className="add-shortcut" disabled={!!busy} onClick={() => show('shortcut', '', { spaceId: space.id })}><span><Plus size={20} /></span><strong>自定义网址</strong><small>添加任何 HTTP / HTTPS 页面</small></button></div>
    <div className="space-bottom-grid"><section className="info-card"><div className="info-heading"><div className="info-icon"><Globe2 size={17} /></div><h3>网站账号</h3><button className="text-button" disabled={!!busy} onClick={() => { const unbound = data?.sites.find(s => !spaceAccounts.some(a => a.siteId === s.id)); if (unbound) addAccount(unbound.id, space.id); else { setView('sites'); notify('该账号空间已包含所有网站，可先添加一个新网站空间。'); } }}><Plus size={14} />添加</button></div>{spaceAccounts.length ? <div className="membership-list">{spaceAccounts.map(account => { const accountSite = data?.sites.find(s => s.id === account.siteId); return <div className="membership" key={account.id}>{accountSite && <SiteMark site={accountSite} />}<div><strong>{accountSite?.name || '网站'}</strong><span>{account.label}</span></div><IconButton title={`编辑账号备注 ${account.label}`} disabled={!!busy} onClick={() => show('accountName', account.id, { label: account.label })}><Pencil size={14} /></IconButton><IconButton title={`移除账号入口 ${account.label}`} disabled={!!busy} danger onClick={() => show('deleteAccount', account.id)}><X size={15} /></IconButton></div>; })}</div> : <p className="quiet">暂未绑定网站。自定义网址也会使用本账号空间的独立浏览数据。</p>}</section>{isAndroid ? <section className="info-card memory-card"><div className="info-heading"><div className="info-icon"><ShieldCheck size={17} /></div><h3>浏览数据隔离</h3><span className="small-tag green">独立 Profile</span></div><p>此账号空间的标签共享登录状态，其他账号空间使用独立的浏览数据。网页内存由 Android 系统管理。</p><span className="footnote">设备 WebView 不支持多 Profile 时，应用会阻止打开网页。</span></section> : <section className="info-card memory-card"><div className="info-heading"><div className="info-icon"><Leaf size={17} /></div><h3>内存节省</h3><span className={`small-tag ${space.memorySaver === 'maximum' ? 'green' : ''}`}>{space.memorySaver === 'maximum' ? 'Maximum' : '关闭'}{memoryConfigurationMode === 'manual' ? ' · 手动配置' : ''}</span></div><p>{memoryConfigurationMode === 'manual' ? '此版本需在账号空间的 Chrome 性能设置中手动配置；上方显示的是目标设置，管理器不会自动写入。' : space.memorySaver === 'maximum' ? 'Chrome 会回收不活跃标签的内存，再次查看时自动恢复。' : '已关闭 Chrome 内存节省。后台网页仍可能按浏览器规则暂停。'}</p><button className="text-button" disabled={!!busy || !snapshot?.chrome || !browserAvailable} onClick={() => void perform('performance', () => api.openPerformanceSettings(space.id), isPreview ? '演示：真实应用会打开 Chrome 性能设置' : '已打开该账号空间的 Chrome 性能设置')}>打开 Chrome 性能设置<ExternalLink size={13} /></button><span className="footnote">停用时机由 Chrome 决定，不保证固定时间休眠。</span></section>}</div>
    <div className="detail-footnote"><ShieldCheck size={14} /><span>状态仅表示浏览器是否运行。登录与授权请在 Chrome 网页中完成。</span></div>
  </section>;

  return <div className={`app-shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
    {!sidebarCollapsed && <button type="button" className="sidebar-backdrop" aria-label="关闭左侧菜单" onClick={() => setSidebarCollapsed(true)} />}
    <aside id="main-sidebar" className="sidebar" aria-label="主菜单" hidden={sidebarCollapsed}><a className="brand" href="#" onClick={event => { event.preventDefault(); setQuery(''); }} aria-label="MultiChrome 首页"><span className="brand-icon"><Layers3 size={25} strokeWidth={1.65} /></span><span>MultiChrome<small>网站空间 · 账号空间</small></span></a><button type="button" className="mobile-sidebar-close" aria-label="关闭左侧菜单" onClick={() => setSidebarCollapsed(true)}><X size={18} /><span>关闭菜单</span></button>
      <div className="view-switch" role="group" aria-label="空间类型"><button className={view === 'sites' ? 'active' : ''} onClick={() => { setView('sites'); setQuery(''); }}><Globe2 size={15} />网站空间</button><button className={view === 'spaces' ? 'active' : ''} onClick={() => { setView('spaces'); setQuery(''); }}><Layers3 size={15} />账号空间</button></div>
      <div className="search"><Search size={15} /><input ref={searchRef} aria-label="搜索网站空间、账号空间或账号" placeholder={view === 'sites' ? '搜索网站空间或账号' : '搜索名称、网址或标签'} value={query} onChange={event => setQuery(event.target.value)} /><kbd>Ctrl K</kbd>{query && <button aria-label="清空搜索" onClick={() => setQuery('')}><X size={13} /></button>}</div>
      <div className="sidebar-label"><span>{view === 'sites' ? '我的网站空间' : '我的账号空间'}</span><span>{view === 'sites' ? data?.sites.length || 0 : visibleSpaces.length}</span></div>
      <nav className="sidebar-list" aria-label={view === 'sites' ? '网站空间列表' : '账号空间列表'}>{view === 'sites' ? visibleSites.map(item => <button key={item.id} className={`nav-item ${site?.id === item.id ? 'selected' : ''}`} onClick={() => chooseSite(item)}><SiteMark site={item} /><span><strong>{item.name}</strong><small>{siteHostname(item.url)}</small></span><span className="nav-count">{data?.accounts.filter(a => a.siteId === item.id).length || 0}</span></button>) : visibleSpaces.map(item => { const r = snapshot?.runtime.find(r => r.spaceId === item.id); return <button key={item.id} className={`nav-item ${space?.id === item.id ? 'selected' : ''}`} onClick={() => { chooseSpace(item.id); setQuery(''); }}><span className="nav-space-icon"><Layers3 size={17} /></span><span><strong>{item.name}</strong><small>{data?.accounts.filter(a => a.spaceId === item.id).length || 0} 个网站 · {data?.shortcuts.filter(s => s.spaceId === item.id).length || 0} 个网址</small></span><i className={`nav-dot ${r?.state === 'running' ? 'running' : ''}`} /></button>; })}{query && !(view === 'sites' ? visibleSites.length : visibleSpaces.length) && <div className="no-search">没有匹配结果<br /><button className="text-button" onClick={() => setQuery('')}>清空搜索</button></div>}{view === 'spaces' && !query && !data?.spaces.length && <div className="sidebar-empty"><Layers3 size={24} /><span>还没有账号空间</span><small>从第一个账号空间开始</small></div>}</nav>
      <button className="sidebar-add" disabled={!!busy || !data} onClick={() => { setSidebarCollapsed(true); view === 'sites' ? show('site') : createSpace(); }}><Plus size={16} />{view === 'sites' ? '添加网站空间' : '创建账号空间'}</button>
      <div className="sidebar-bottom"><div className="isolation-note"><ShieldCheck size={19} /><div><strong>每个账号空间，独立身份</strong><small>同账号共享 · 跨账号隔离</small></div></div><button className="settings-link" onClick={() => { setSidebarCollapsed(true); show('settings'); }}><Settings2 size={16} />应用设置<ChevronRight size={15} /></button></div>
    </aside>
    <div className="workspace"><header className="topbar"><div className="topbar-navigation"><button type="button" className="icon-button" title={sidebarCollapsed ? '展开左侧菜单' : '收起左侧菜单'} aria-label={sidebarCollapsed ? '展开左侧菜单' : '收起左侧菜单'} aria-expanded={!sidebarCollapsed} aria-controls="main-sidebar" onClick={() => setSidebarCollapsed(current => !current)}>{sidebarCollapsed ? <PanelLeftOpen size={19} /> : <PanelLeftClose size={19} />}</button><div className="breadcrumb"><span>工作台</span><ChevronRight size={13} /><strong>{view === 'sites' ? '网站空间' : '账号空间'}</strong></div></div><div className="topbar-stats"><span><i className="live-dot" />{runningCount} 个运行中</span><span className="stat-divider" /><span>{data?.spaces.length || 0} 个账号空间</span><button className="button small primary" disabled={!!busy || !data} onClick={createSpace}><Plus size={15} />创建账号空间</button></div></header>
      <main className="main-content">
        {isPreview && <div className="preview-banner"><Monitor size={15} /><strong>界面演示</strong><span>本页只模拟操作。真实 Chrome 管理请打开桌面应用。</span></div>}
        {snapshot && !isAndroid && !snapshot.chrome && <div className="chrome-alert"><CircleHelp size={19} /><div><strong>尚未找到 Google Chrome</strong><span>安装 Chrome，或在设置中选择 chrome.exe 后即可打开账号空间。</span></div><button className="button secondary small" onClick={() => show('settings')}>选择 Chrome</button></div>}
        {snapshot?.browserCapability?.supported === false && <div className="chrome-alert"><CircleHelp size={19} /><div><strong>此设备暂不支持账号隔离浏览</strong><span>{snapshot.browserCapability.message}</span></div></div>}{snapshot?.warnings.filter(warning => warning !== snapshot.browserCapability?.message).map((warning, i) => <div className="inline-alert" key={i}><CircleHelp size={16} />{warning}</div>)}
        {!snapshot ? <div className="loading-page">{loadError ? <><CircleHelp size={28} /><h2>暂时无法读取数据</h2><p>{loadError}</p><button className="button primary" onClick={() => void refresh()}>重新读取</button></> : <><Loader2 className="spin" size={28} /><p>正在准备你的工作台…</p></>}</div> : <>
          <div className={`page-heading ${view === 'sites' && site ? 'site-page-heading' : ''}`}><div className="page-heading-copy"><div className="eyebrow">YOUR BROWSER, ORGANIZED</div><h1>{view === 'sites' ? '一个网站空间，多种身份。' : '把每一种身份，放进账号空间。'}</h1><p>{view === 'sites' ? '为不同账号建立独立账号空间，登录数据各自保留。' : '一个账号空间可以打开多个网站，标签间自然共享登录状态。'}</p></div>{view === 'sites' && site ? <div className="site-heading"><SiteMark site={site} /><div><h2 title={site.name}>{site.name}</h2><p title={site.url}>{site.url}</p></div><div className="site-heading-actions"><IconButton title="编辑网站空间" disabled={!!busy} onClick={() => editSite(site)}><Pencil size={16} /></IconButton><IconButton title="删除网站空间" disabled={!!busy} danger onClick={() => show('deleteSite', site.id)}><Trash2 size={16} /></IconButton><button className="button secondary small" disabled={!!busy} onClick={() => addAccount()}><Plus size={15} />添加账号</button></div></div> : <span className="heading-decoration"><Layers3 size={44} strokeWidth={0.8} /><span>LOCAL & PRIVATE</span></span>}</div>
          <div className={view === 'sites' && site ? 'site-workspace' : undefined}>
            {view === 'sites' && site && <section className="account-panel" aria-label="账号列表">
              <div className="account-list-heading"><h3>账号列表</h3><div className="account-search"><Search size={12} /><input type="search" aria-label="搜索当前网站空间账号" placeholder="搜索账号" value={accountQuery} onChange={event => setAccountQuery(event.target.value)} />{accountQuery && <button type="button" aria-label="清空账号搜索" onClick={() => setAccountQuery('')}><X size={12} /></button>}</div><span title={accountKeyword || keyword ? `匹配 ${matchingSiteAccounts.length} 个，共 ${siteAccounts.length} 个账号` : `当前网站共 ${siteAccounts.length} 个账号`}>{accountCountLabel}</span></div>
              <div className="account-list" ref={accountListRef} role="group" aria-label="选择账号空间">{matchingSiteAccounts.map(account => {
                const target = data!.spaces.find(s => s.id === account.spaceId);
                const r = snapshot.runtime.find(r => r.spaceId === account.spaceId);
                const active = space?.id === account.spaceId;
                return <button type="button" className={`account-row ${active ? 'active' : ''}`} aria-pressed={active} key={account.id} onClick={() => chooseSpace(account.spaceId)}>
                  <span className={`account-avatar ${r?.state === 'running' ? 'online' : ''}`}>{account.label.charAt(0).toUpperCase()}</span>
                  <span className="account-copy"><strong title={account.label}>{account.label}</strong><small title={target?.name}>账号空间：{target?.name}</small><span className={`account-note ${target?.note ? '' : 'muted'}`} title={target?.note || undefined}>备注：{target?.note || '未填写'}</span>{!!target?.tags?.length && <span className="account-tags" title={target.tags.join('、')}>{target.tags.slice(0, 2).map(tag => <span className="tag-chip" key={tag}>{tag}</span>)}{target.tags.length > 2 && <span className="tag-overflow">+{target.tags.length - 2}</span>}</span>}</span>
                  <ChevronRight size={14} />
                </button>;
              })}{matchingSiteAccounts.length === 0 && <div className="account-list-empty" role="status">{siteAccounts.length ? '没有匹配的账号' : '暂无账号'}{accountQuery && <button type="button" className="text-button" onClick={() => setAccountQuery('')}>清空搜索</button>}</div>}</div>
            </section>}
          {space ? renderSpace() : view === 'sites' && site && siteAccounts.length > 0 ? <section className="empty-state account-results-empty"><Search size={34} /><h2>没有匹配的账号</h2><p>试试账号备注、账号空间名称、账号空间备注或标签。</p><button className="button secondary" onClick={() => { setAccountQuery(''); setQuery(''); }}>清空搜索</button></section> : keyword && view === 'spaces' && !visibleSpaces.length ? <section className="empty-state account-results-empty"><Search size={34} /><h2>没有匹配的账号空间</h2><p>试试账号空间名称、备注或标签。</p><button className="button secondary" onClick={() => setQuery('')}>清空搜索</button></section> : keyword && view === 'sites' && !site ? <section className="empty-state"><Search size={34} /><h2>没有匹配的网站空间或账号</h2><p>试试网站空间名称、网址、账号备注、账号空间名称或标签。</p><button className="button secondary" onClick={() => setQuery('')}>清空搜索</button></section> : <section className="empty-state"><div className="empty-illustration"><div className="mini-browser browser-back"><span /><span /><span /><i /></div><div className="mini-browser browser-front"><div><span /><span /><span /></div><div className="browser-icon"><Layers3 size={34} strokeWidth={1.45} /><i><ShieldCheck size={14} /></i></div><div className="browser-lines"><span /><span /></div></div><div className="floating-site site-one">G</div><div className="floating-site site-two"><Globe2 size={20} /></div><div className="floating-site site-three">m</div></div><span className="small-tag green">从第一个账号空间开始</span><h2>{view === 'sites' && site ? `为 ${site.name} 添加你的第一个账号` : '创建属于你的账号空间'}</h2><p>每个账号空间都有自己的 Cookie、缓存和登录状态。<br />同一账号空间的多个网站与标签，共享同一份浏览数据。</p><button className="button primary" disabled={!!busy} onClick={() => view === 'sites' && site ? addAccount() : createSpace()}><Plus size={17} />{view === 'sites' && site ? '添加第一个账号' : '创建第一个账号空间'}<ArrowRight size={16} /></button><div className="empty-benefits"><span><ShieldCheck size={14} />账号互不影响</span><span><Link2 size={14} />跨网站授权</span><span><Monitor size={14} />{isAndroid ? '应用内浏览器标签' : '原生 Chrome 标签'}</span></div></section>}
          </div>
          {!site && !keyword && view === 'sites' && <button className="button secondary" onClick={() => show('site')}><Plus size={16} />先添加一个网站空间</button>}
        </>}
      </main><footer className="app-footer"><span><i />本机存储 · 登录信息由 {isAndroid ? '账号空间的应用内浏览器' : 'Chrome'} 保管</span><span>MultiChrome Android 1.0.0</span></footer>
    </div>
    {notice && <div className={`toast ${notice.error ? 'error' : ''}`} role={notice.error ? 'alert' : 'status'}>{notice.error ? <CircleHelp size={18} /> : <Check size={18} />}<span>{notice.text}</span><button aria-label="关闭提示" onClick={() => setNotice(null)}><X size={15} /></button></div>}
    {modal && <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !busyRef.current) closeModal(); }}><div className={`modal ${modal === 'settings' || modal === 'import' ? 'settings-modal' : ''}`} role="dialog" aria-modal="true" aria-labelledby="modal-title" ref={modalRef}><form onSubmit={event => { event.preventDefault(); void submit(); }}><div className="modal-heading"><div><span className="eyebrow">{isDelete ? '请确认你的操作' : modal === 'settings' ? '本机配置' : 'MULTICHROME'}</span><h2 id="modal-title">{modalTitle}</h2></div><IconButton title="关闭对话框" disabled={!!busy} onClick={() => closeModal()}><X size={20} /></IconButton></div><div className="modal-body">
      {(modal === 'export' || modal === 'import') && renderTransfer()}
      {modal === 'space' && <><label className="field">账号空间名称<input data-initial-focus required maxLength={80} placeholder="例如：工作账号、个人账号" value={form.name} onChange={event => update('name', event.target.value)} /></label><label className="field">备注 <span>可选</span><textarea maxLength={500} rows={2} placeholder="记下这个账号空间的用途，方便之后找到" value={form.note} onChange={event => update('note', event.target.value)} /></label><TagEditor tags={form.tags} suggestions={knownTags} onChange={tags => update('tags', tags)} disabled={!!busy} />{!editingId && <fieldset className="field checkbox-field"><legend>初始网站空间 <span>在同一账号空间中共享登录状态</span></legend><div className="site-checkboxes">{data?.sites.map(s => <label key={s.id}><input type="checkbox" checked={form.siteIds.includes(s.id)} onChange={event => update('siteIds', event.target.checked ? [...form.siteIds, s.id] : form.siteIds.filter(id => id !== s.id))} /><SiteMark site={s} /><span>{s.name}</span></label>)}</div></fieldset>}{!isAndroid && <fieldset className="field"><legend>Chrome 内存节省</legend><div className="choice-cards"><label className={form.memorySaver === 'maximum' ? 'selected' : ''}><input type="radio" name="memorySaver" checked={form.memorySaver === 'maximum'} onChange={() => update('memorySaver', 'maximum')} /><span><strong><Leaf size={15} />Maximum <em>推荐</em></strong><small>由 Chrome 停用不活跃的标签。</small></span></label><label className={form.memorySaver === 'off' ? 'selected' : ''}><input type="radio" name="memorySaver" checked={form.memorySaver === 'off'} onChange={() => update('memorySaver', 'off')} /><span><strong>关闭内存节省</strong><small>后台网页仍可能被浏览器暂停。</small></span></label></div></fieldset>}<div className="form-note"><ShieldCheck size={16} /><span>{isAndroid ? '账号空间会映射到独立的 Android WebView Profile。创建后可在应用内浏览器中手动登录。' : memoryConfigurationMode === 'manual' ? '当前 Chrome 版本未验证自动配置。保存后请打开该账号空间的 Chrome 性能设置，手动应用所选内存节省设置。' : editingId ? '浏览器运行期间不会修改其配置。Chrome 158 的内存设置在完全退出后的下次启动生效。' : '账号空间 ID 与浏览数据目录固定。创建后在 Chrome 中手动登录即可。'}</span></div></>}
      {modal === 'site' && <><label className="field">网站空间名称<input data-initial-focus required maxLength={80} placeholder="例如：Notion" value={form.name} onChange={event => update('name', event.target.value)} /></label><label className="field">默认网址<input required placeholder="https://www.example.com" value={form.url} onChange={event => update('url', event.target.value)} /><small>仅支持 HTTP / HTTPS，省略协议时自动补全 HTTPS。</small></label><label className="field color-field">网站空间标识颜色<input type="color" value={form.color} onChange={event => update('color', event.target.value)} /><span>{form.color}</span></label><div className="form-note"><Globe2 size={16} /><span>网站空间用于整理账号。网址与授权跳转始终留在所属账号空间。</span></div></>}
      {modal === 'account' && <>
        <label className="field">网站空间<select data-initial-focus required value={form.siteId} onChange={event => chooseAccountSite(event.target.value)}>{data?.sites.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label className="field">账号备注<input required={!existingAccount} disabled={!!existingAccount} maxLength={80} placeholder="例如：工作邮箱 / 个人账号" value={accountLabel} onChange={event => update('label', event.target.value)} /><small>{existingAccount ? '此账号空间已添加该网站，将直接使用已有账号。' : selectedAccountSpace ? '默认使用所选账号空间名称，可修改。' : '这是便于辨认的备注，不会自动填写网页账号。'}</small></label>
        <fieldset className="field">
          <legend>账号空间归属</legend>
          <div className="choice-cards">
            <label className={form.choice === 'new' ? 'selected' : ''}><input type="radio" name="accountSpace" checked={form.choice === 'new'} onChange={() => chooseAccountSpaceMode('new')} /><span><strong>创建新的账号空间 <em>推荐</em></strong><small>与其他账号隔离浏览数据。</small></span></label>
            <label className={form.choice === 'existing' ? 'selected' : ''}><input type="radio" name="accountSpace" checked={form.choice === 'existing'} onChange={() => chooseAccountSpaceMode('existing')} /><span><strong>使用已有账号空间</strong><small>与该账号空间已有网站共享登录状态。</small></span></label>
          </div>
        </fieldset>
        {form.choice === 'new' ? <>
          <label className="field">新账号空间名称 <span>可选</span><input maxLength={80} placeholder={accountLabel || '未填写时使用账号备注'} value={form.name} onChange={event => update('name', event.target.value)} /></label>
          <TagEditor tags={form.tags} suggestions={knownTags} onChange={tags => update('tags', tags)} disabled={!!busy} />
        </> : <>
          <div className="field">
            <label htmlFor="existing-account-space">选择账号空间</label>
            <div className="account-space-controls">
              {!!accountCandidates.length && <input
                type="search"
                aria-label="搜索账号空间"
                aria-controls="existing-account-space"
                placeholder="搜索名称、备注或标签"
                autoComplete="off"
                spellCheck={false}
                disabled={!!busy}
                value={form.spaceQuery}
                onChange={event => searchAccountSpaces(event.target.value)}
                onKeyDown={event => {
                  if (event.nativeEvent.isComposing) {
                    if (event.key === 'Escape') event.stopPropagation();
                  } else if (event.key === 'Enter') event.preventDefault();
                }}
              />}
              <select id="existing-account-space" aria-describedby="existing-account-space-hint" required disabled={!!busy || !matchingAccountSpaces.length} value={selectedAccountSpace?.id ?? ''} onChange={event => update('spaceId', event.target.value)}>
                <option value="">{!accountCandidates.length ? '暂无已有账号空间' : matchingAccountSpaces.length ? '请选择一个账号空间' : '没有匹配结果'}</option>
                {matchingAccountSpaces.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.name} · {accountSiteLinks.has(candidate.id) ? '已添加' : '可添加'}</option>)}
              </select>
            </div>
            <small id="existing-account-space-hint" role="status">{accountSpaceHint}</small>
          </div>
          {!accountCandidates.length && <button type="button" className="text-button" onClick={() => chooseAccountSpaceMode('new')}><Plus size={14} />创建新的账号空间</button>}
        </>}
        <div className="form-note"><ShieldCheck size={16} /><span>同一网站的不同隔离账号，需要使用不同账号空间。</span></div>
      </>}
      {modal === 'accountName' && <label className="field">账号备注<input data-initial-focus required maxLength={80} value={accountLabel} onChange={event => update('label', event.target.value)} /><small>只修改管理器中的备注，浏览器登录状态保持不变。</small></label>}
      {modal === 'shortcut' && <><label className="field">网址名称<input data-initial-focus required maxLength={80} placeholder="例如：GitHub 项目 / muse.ai 视频库" value={form.title} onChange={event => update('title', event.target.value)} /></label><label className="field">完整网址<input required placeholder="https://example.com/path?query=value#section" value={form.url} onChange={event => update('url', event.target.value)} /><small>保留路径、参数与锚点。省略协议时自动补全 HTTPS。</small></label><label className="field">关联网站空间 <span>可选，仅用于分类</span><select value={form.siteId} onChange={event => update('siteId', event.target.value)}><option value="">自定义网址</option>{data?.sites.filter(s => data.accounts.some(a => a.spaceId === form.spaceId && a.siteId === s.id)).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label><div className="form-note"><Link2 size={16} /><span>网址会在「{data?.spaces.find(s => s.id === form.spaceId)?.name}」的{isAndroid ? '应用内浏览器标签' : '原生 Chrome 标签'}中打开。跳转不会切换账号空间。</span></div></>}
      {modal === 'settings' && <>{isAndroid ? <section className="settings-section"><div className="info-heading"><Monitor size={18} /><h3>应用内浏览器</h3><span className={`small-tag ${snapshot?.browserCapability?.supported ? 'green' : ''}`}>{snapshot?.browserCapability?.supported ? '可用' : '不可用'}</span></div><p>浏览器使用 Android System WebView，为每个账号空间分配独立 Profile。</p><code>WebView {snapshot?.chrome?.version || '未知'}</code>{snapshot?.browserCapability?.message && <p>{snapshot.browserCapability.message}</p>}</section> : <section className="settings-section"><div className="info-heading"><Monitor size={18} /><h3>Google Chrome</h3><span className={`small-tag ${snapshot?.chrome ? 'green' : ''}`}>{snapshot?.chrome ? '已检测到' : '未检测到'}</span></div><p>{snapshot?.chrome ? `版本 ${snapshot.chrome.version}` : '请选择已安装的 Chrome 可执行文件。'}</p><code>{snapshot?.chrome?.path || '尚未配置 Chrome 路径'}</code><button type="button" className="button secondary small" disabled={!!busy} onClick={() => void perform('selectChrome', () => api.selectChrome())}><FolderOpen size={15} />{busy === 'selectChrome' ? '正在选择…' : '选择 chrome.exe'}</button></section>}{isAndroid ? <section className="settings-section"><div className="info-heading"><FolderOpen size={18} /><h3>本机数据</h3></div><p>管理配置保存在应用私有存储中；浏览器登录数据保存在对应账号空间的 WebView Profile 中。</p></section> : <section className="settings-section"><div className="info-heading"><FolderOpen size={18} /><h3>本机数据目录</h3></div><code>{snapshot?.dataDirectory || '正在读取…'}</code><p>管理记录与每个账号空间的 Chrome 数据保存在本机。重命名账号空间不会改变其目录。</p><button type="button" className="button secondary small" disabled={!!busy} onClick={() => void perform('directory', () => api.openDataDirectory(), isPreview ? '演示：真实应用会在资源管理器中打开数据目录' : undefined)}><FolderOpen size={15} />打开数据目录</button></section>}<section className="settings-section"><div className="info-heading"><LockKeyhole size={18} /><h3>配置导入与导出</h3><span className="small-tag green">密码加密</span></div><p>备份或迁移网站空间、账号空间标签、账号备注与快捷网址。配置文件不包含{isAndroid ? '应用内浏览器' : 'Chrome'}登录状态或浏览数据。</p><div className="configuration-actions"><button type="button" className="button secondary small" disabled={!!busy || isPreview || !data} onClick={() => show('export')}><Download size={15} />导出配置</button><button type="button" className="button secondary small" disabled={!!busy || isPreview || !data} onClick={() => show('import')}><Upload size={15} />导入配置</button></div>{isPreview && <p>界面演示不读取或导出真实文件，请使用 MultiChrome 桌面应用。</p>}</section><div className="form-note"><Leaf size={17} /><span>{isAndroid ? '网页内存由 Android 系统管理；每个账号空间的浏览数据彼此隔离。' : 'Maximum 的自动配置已验证 Chrome 158；其他版本请使用账号空间内的 Chrome 性能设置。退出管理器默认保留 Chrome 窗口。'}</span></div>{isPreview && <div className="inline-alert">当前为浏览器演示，操作不会修改真实浏览器与文件。</div>}</>}
      {modal === 'deleteSpace' && <div className="delete-message"><div className="delete-symbol"><Trash2 size={24} /></div><p>将永久删除「<strong>{data?.spaces.find(s => s.id === editingId)?.name}</strong>」及其全部浏览器数据。</p><ul><li>Cookie、登录状态、缓存与本地网站数据</li><li>该账号空间的网站账号入口与快捷网址</li></ul><p className="danger-copy">此操作无法恢复。{isAndroid ? '应用会先关闭该账号空间的应用内浏览器，然后删除对应的浏览数据。' : '应用会先请求 Chrome 正常关闭；如有未保存提示，请在 Chrome 中处理。桌面应用还会要求最后确认。'}</p></div>}
      {modal === 'deleteSite' && <div className="delete-message"><p>删除「<strong>{data?.sites.find(s => s.id === editingId)?.name}</strong>」网站空间及其账号入口。</p><div className="form-note"><ShieldCheck size={16} /><span>已有账号空间、快捷网址和浏览器数据会保留。</span></div></div>}
      {modal === 'deleteAccount' && <div className="delete-message"><p>移除账号入口「<strong>{data?.accounts.find(a => a.id === editingId)?.label}</strong>」？</p><div className="form-note"><ShieldCheck size={16} /><span>只删除这条管理记录。账号空间、快捷网址和浏览器登录数据会保留。</span></div></div>}
      {modal === 'deleteShortcut' && <div className="delete-message"><p>删除快捷网址「<strong>{data?.shortcuts.find(s => s.id === editingId)?.title}</strong>」？</p><div className="form-note"><Link2 size={16} /><span>只删除快捷入口，不影响已打开的标签与网站数据。</span></div></div>}
    </div><div className="modal-footer"><button type="button" className="button secondary" disabled={!!busy} onClick={() => closeModal()}>{modal === 'settings' ? '完成' : '取消'}</button>{modal !== 'settings' && <button type="submit" className={`button ${isDelete ? 'destructive' : 'primary'}`} disabled={!!busy || transferSubmitDisabled || (modal === 'account' && (!form.siteId || (form.choice === 'existing' && !selectedAccountSpace)))}>{busy ? <Loader2 className="spin" size={15} /> : isDelete ? <Trash2 size={15} /> : <Check size={15} />}{modalSubmitLabel}</button>}</div></form></div></div>}
  </div>;
}
