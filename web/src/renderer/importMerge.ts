import type { AppData, ConfigurationConflictMode, ConfigurationData } from '../shared/types';
import { mergeConfiguration } from '../shared/transfer';

function preserveLocalRecords<T extends { id: string }>(merged: T[], current: T[]): T[] {
  const local = new Map(current.map(record => [record.id, record]));
  return merged.map(record => structuredClone(local.get(record.id) ?? record));
}

/** Prepare the exact metadata payload accepted by Android's keep-local checks. */
export function mergeAndroidConfiguration(
  current: AppData, incoming: ConfigurationData, mode: ConfigurationConflictMode,
) {
  const merged = mergeConfiguration(current, incoming, mode);
  if (mode === 'keep-local') {
    // The shared merger validates and canonicalizes URLs for deduplication. A
    // native snapshot may validly retain :443, raw Unicode paths or dot segments;
    // keeping local data must preserve those existing records byte-for-byte.
    merged.data.sites = preserveLocalRecords(merged.data.sites, current.sites);
    merged.data.spaces = preserveLocalRecords(merged.data.spaces, current.spaces);
    merged.data.accounts = preserveLocalRecords(merged.data.accounts, current.accounts);
    merged.data.shortcuts = preserveLocalRecords(merged.data.shortcuts, current.shortcuts);
  }
  // Do not call portableFromApp here: it normalizes the existing records again.
  // The shared merge has already validated the graph; Android validates it again
  // before persistence. This payload includes only portable metadata collections.
  const { schemaVersion, sites, spaces, accounts, shortcuts } = merged.data;
  const portable: ConfigurationData = { schemaVersion, sites, spaces, accounts, shortcuts };
  return { ...merged, portable };
}
