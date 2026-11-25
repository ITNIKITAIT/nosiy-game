import { defaultSave, parseSave, serializeSave, type SaveData } from './logic/meta';

const SAVE_KEY = 'nosiy.save';

let current: SaveData | null = null;
// Set after a failed write: memory then holds progress the disk lacks, so it must not reload.
let unsaved = false;

// Re-reads storage unless a write failed: another tab may have saved since.
export function getSave(): SaveData {
  if (!unsaved) {
    try {
      current = parseSave(localStorage.getItem(SAVE_KEY));
    } catch {
    }
  }
  return (current ??= defaultSave());
}

export function updateSave(change: (latest: SaveData) => SaveData): SaveData {
  const save = change(getSave());
  current = save;
  try {
    localStorage.setItem(SAVE_KEY, serializeSave(save));
    unsaved = false;
  } catch {
    unsaved = true;
  }
  return save;
}
