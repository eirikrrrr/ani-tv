// Catalogue answers kept in memory and in localStorage for an hour.

const TTL_MS = 60 * 60 * 1000;
const memory = new Map<string, { at: number; p: Promise<unknown> }>();

function hashKey(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `atv.al.${(h >>> 0).toString(36)}`;
}

function fromDisk<T>(key: string): { at: number; data: T } | undefined {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return undefined;
    const hit = JSON.parse(raw) as { at: number; data: T };
    return Date.now() - hit.at < TTL_MS ? hit : undefined;
  } catch {
    return undefined;
  }
}

/** Drops expired answers, so they do not fill the storage shared with the
 *  user's own data (favourites, notes…). */
function sweep() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith("atv.al.")) continue;
      if (!fromDisk(key)) localStorage.removeItem(key);
    }
  } catch {
    /* storage unavailable */
  }
}
sweep();

function toDisk(key: string, data: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify({ at: Date.now(), data }));
  } catch {
    /* full or unavailable: memory cache still works */
  }
}

/** The answer for `query`: from memory, from disk, or loaded (failures are
 *  not kept). */
export function cached<T>(query: string, load: () => Promise<T>): Promise<T> {
  const key = hashKey(query);
  const hit = memory.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.p as Promise<T>;
  const disk = fromDisk<T>(key);
  if (disk) {
    const p = Promise.resolve(disk.data);
    memory.set(key, { at: disk.at, p });
    return p;
  }
  const p = load().then((data) => {
    toDisk(key, data);
    return data;
  });
  memory.set(key, { at: Date.now(), p });
  p.catch(() => memory.delete(key));
  return p;
}
