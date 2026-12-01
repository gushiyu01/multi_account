import type {
  AppSnapshot, ConfigurationConflictMode, ConfigurationData, ConfigurationImportPreview,
  ConfigurationImportResult, MultiChromeAPI,
} from '../shared/types';
import { parseConfigurationData } from '../shared/transfer';
import { mergeAndroidConfiguration } from './importMerge';

type ImportFilePayload = {
  token: string;
  exportedAt: string;
  counts: ConfigurationImportPreview['counts'];
  data: ConfigurationData;
};
type ApplyPayload = { snapshot: AppSnapshot; backupPath: string };

declare global {
  interface Window {
    NativeBridge?: { invoke(callId: string, method: string, argsJson: string): void; invokeChunk(callId: string, method: string, index: number, total: number, chunk: string): void };
    __multiChromeResolve?: (callId: string, ok: boolean, payloadJson: string) => void;
    __multiChromeResolveChunk?: (callId: string, ok: boolean, index: number, total: number, chunk: string) => void;
    __multiChromeProcessingStarted?: (callId: string) => void;
  }
}

const pendingImports = new Map<string, ConfigurationData>();

function nativeCall<T>(method: string, args: unknown[] = []): Promise<T> {
  const bridge = window.NativeBridge;
  if (!bridge) return Promise.reject(new Error('安卓原生服务未连接，请关闭后重新打开应用。'));
  const callId = crypto.randomUUID();
  return new Promise<T>((resolve, reject) => {
    let timer: number | undefined;
    const startProcessing = () => {
      // A repeated native signal must not extend a processing deadline.
      if (timer !== undefined) return;
      timer = window.setTimeout(() => {
        delete pendingCalls[callId];
        responseChunks.delete(callId);
        reject(new Error('安卓服务响应超时，请重试。'));
      }, 120_000);
    };
    const complete: PendingCall['complete'] = (ok, payloadJson) => {
      if (timer !== undefined) window.clearTimeout(timer);
      try {
        const payload = JSON.parse(payloadJson) as unknown;
        if (!ok) reject(new Error((payload as { message?: string })?.message || '安卓操作失败。'));
        else resolve(payload as T);
      } catch (error) {
        reject(error instanceof Error ? error : new Error('安卓响应格式无效。'));
      }
    };
    pendingCalls[callId] = { complete, startProcessing };
    // The document picker is a human interaction and may remain open indefinitely.
    // Native code starts the processing deadline after the user selects a file.
    if (method !== 'exportConfiguration' && method !== 'previewConfigurationImport') startProcessing();
    try {
      const argsJson = JSON.stringify(args);
      if (argsJson.length <= BRIDGE_CHUNK_CHARS) bridge.invoke(callId, method, argsJson);
      else {
        const chunks: string[] = [];
        for (let offset = 0; offset < argsJson.length;) {
          let end = Math.min(offset + BRIDGE_CHUNK_CHARS, argsJson.length);
          if (end < argsJson.length && /[\uD800-\uDBFF]/.test(argsJson[end - 1])) end--;
          chunks.push(argsJson.slice(offset, end));
          offset = end;
        }
        chunks.forEach((chunk, index) => bridge.invokeChunk(callId, method, index, chunks.length, chunk));
      }
    }
    catch (error) {
      if (timer !== undefined) window.clearTimeout(timer);
      delete pendingCalls[callId];
      responseChunks.delete(callId);
      reject(error instanceof Error ? error : new Error('无法调用安卓服务。'));
    }
  });
}

type PendingCall = { complete: (ok: boolean, payloadJson: string) => void; startProcessing: () => void };
type ResponseChunks = { ok: boolean; total: number; chunks: Array<string | undefined>; received: number };
const pendingCalls: Record<string, PendingCall> = Object.create(null) as Record<string, PendingCall>;
const responseChunks = new Map<string, ResponseChunks>();
const BRIDGE_CHUNK_CHARS = 160 * 1024;

function resolvePending(callId: string, ok: boolean, payloadJson: string) {
  const resolve = pendingCalls[callId];
  if (!resolve) return;
  delete pendingCalls[callId];
  responseChunks.delete(callId);
  resolve.complete(ok, payloadJson);
}

window.__multiChromeResolve = resolvePending;
window.__multiChromeProcessingStarted = callId => pendingCalls[callId]?.startProcessing();
window.__multiChromeResolveChunk = (callId, ok, index, total, chunk) => {
  if (!pendingCalls[callId]) return;
  if (!Number.isInteger(index) || !Number.isInteger(total) || total < 1 || total > 256 || index < 0 || index >= total) {
    resolvePending(callId, false, JSON.stringify({ message: '安卓响应分块格式无效。' }));
    return;
  }
  let response = responseChunks.get(callId);
  if (!response) {
    response = { ok, total, chunks: new Array<string | undefined>(total), received: 0 };
    responseChunks.set(callId, response);
  }
  if (response.ok !== ok || response.total !== total) {
    resolvePending(callId, false, JSON.stringify({ message: '安卓响应分块不一致。' }));
    return;
  }
  if (response.chunks[index] === undefined) {
    response.chunks[index] = chunk;
    response.received++;
  }
  if (response.received === response.total) resolvePending(callId, response.ok, response.chunks.join(''));
};

export function createAndroidAPI(): MultiChromeAPI {
  return {
    snapshot: () => nativeCall('snapshot'),
    createSpace: input => nativeCall('createSpace', [input]),
    updateSpace: (id, input) => nativeCall('updateSpace', [id, input]),
    deleteSpace: id => nativeCall('deleteSpace', [id]),
    createSite: input => nativeCall('createSite', [input]),
    updateSite: (id, input) => nativeCall('updateSite', [id, input]),
    deleteSite: id => nativeCall('deleteSite', [id]),
    addAccount: input => nativeCall('addAccount', [input]),
    updateAccount: (id, label) => nativeCall('updateAccount', [id, label]),
    removeAccount: id => nativeCall('removeAccount', [id]),
    addShortcut: input => nativeCall('addShortcut', [input]),
    updateShortcut: (id, input) => nativeCall('updateShortcut', [id, input]),
    removeShortcut: id => nativeCall('removeShortcut', [id]),
    openSpace: id => nativeCall('openSpace', [id]),
    openUrl: (spaceId, url) => nativeCall('openUrl', [spaceId, url]),
    focusSpace: id => nativeCall('focusSpace', [id]),
    closeSpace: id => nativeCall('closeSpace', [id]),
    openPerformanceSettings: id => nativeCall('openPerformanceSettings', [id]),
    openDataDirectory: () => nativeCall('openDataDirectory'),
    selectChrome: () => nativeCall('selectChrome'),
    exportConfiguration: password => nativeCall('exportConfiguration', [password]),
    previewConfigurationImport: async password => {
      const payload = await nativeCall<ImportFilePayload | null>('previewConfigurationImport', [password]);
      if (!payload) return null;
      const incoming = parseConfigurationData(payload.data);
      const current = await nativeCall<AppSnapshot>('snapshot');
      pendingImports.set(payload.token, incoming);
      return {
        token: payload.token,
        exportedAt: payload.exportedAt,
        counts: payload.counts,
        summaries: {
          'keep-local': mergeAndroidConfiguration(current.data, incoming, 'keep-local').summary,
          'use-imported': mergeAndroidConfiguration(current.data, incoming, 'use-imported').summary,
        },
      };
    },
    applyConfigurationImport: async (token, mode: ConfigurationConflictMode) => {
      const incoming = pendingImports.get(token);
      if (!incoming) throw new Error('导入预览已失效，请重新选择配置文件。');
      const current = await nativeCall<AppSnapshot>('snapshot');
      const merged = mergeAndroidConfiguration(current.data, incoming, mode);
      const applied = await nativeCall<ApplyPayload>('applyConfigurationImport', [token, mode, merged.portable]);
      pendingImports.delete(token);
      return { ...applied, summary: merged.summary } satisfies ConfigurationImportResult;
    },
  };
}

export function installAndroidAPI(): void {
  if (!window.NativeBridge) return;
  Object.defineProperty(window, 'multiChrome', { configurable: false, enumerable: true, value: createAndroidAPI() });
}
