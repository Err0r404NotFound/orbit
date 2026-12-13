// Persistencia en chrome.storage.local

const S = chrome.storage.local;
const get = async (k) => (await S.get(k))[k];
const set = (obj) => S.set(obj);

export async function listSnapshots() {
  const idx = (await get('snap_index')) || [];
  return idx.sort((a, b) => a.ts - b.ts);
}

export const getSnapshot = (id) => get('snap_' + id);

export async function saveSnapshot(snap, meta) {
  const idx = (await listSnapshots()).filter((m) => m.id !== meta.id);
  idx.push(meta);
  idx.sort((a, b) => a.ts - b.ts);
  await set({ ['snap_' + snap.id]: snap, snap_index: idx });
}

export async function deleteSnapshot(id) {
  const idx = (await listSnapshots()).filter((m) => m.id !== id);
  await S.remove('snap_' + id);
  await set({ snap_index: idx });
}

export async function getWhitelist() { return (await get('whitelist')) || {}; }
export async function setWhitelist(wl) { await set({ whitelist: wl }); }

export async function getSettings() {
  return { theme: 'dark', ...((await get('settings')) || {}) };
}
export async function saveSettings(s) { await set({ settings: s }); }

export const getScanState = () => get('scan_state');
export const saveScanState = (state) => set({ scan_state: state });
export const clearScanState = () => S.remove('scan_state');

export async function usage() {
  try { return await S.getBytesInUse(null); } catch (_) { return 0; }
}
