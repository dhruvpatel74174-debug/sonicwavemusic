import { GuestUserData } from '../types/music';
import { isValidGuestId, sanitizeText, validateGuestUserData } from '../utils/security';
import {
  decryptBlobFromIdb,
  encryptBlobForIdb,
  isEncryptedEnvelope,
  readEncryptedStorage,
  writeEncryptedStorage,
} from './cryptoStorage';

const ACTIVE_GUEST_KEY = 'sonicwave_active_guest_id';
const SAVED_GUEST_IDS_KEY = 'sonicwave_saved_guest_ids';
const LEGACY_GUEST_REGISTRY_KEY = 'sonicwave_guest_registry';
const GUEST_DATA_PREFIX = 'sonicwave_guest_data_';
const RECENT_SEARCH_PREFIX = 'sonicwave_recent_searches_';

const IDB_NAME = 'SonicWaveLocalAudio';
const IDB_STORE = 'audioBlobs';
const IDB_VERSION = 1;

function sanitizeFileKey(fileKey: string): string {
  return sanitizeText(fileKey, 120).replace(/[^a-zA-Z0-9._-]/g, '_');
}

export function generateGuestId(): string {
  let randomHex = '';
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    randomHex = crypto.randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
  } else {
    randomHex = Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, 'X');
  }
  return `Guest_#${randomHex}`;
}

export function createEmptyGuestData(guestId: string): GuestUserData {
  const safeId = isValidGuestId(guestId) ? guestId : generateGuestId();
  return {
    guestId: safeId,
    createdAt: Date.now(),
    onboardingCompleted: false,
    languages: [],
    likedSongs: [],
    playlists: [],
    followedArtists: [],
    recentlyPlayed: [],
    uploadedTracks: [],
    downloadedTracks: [],
    playCounts: {},
  };
}

export function getActiveGuestId(): string | null {
  try {
    const raw = localStorage.getItem(ACTIVE_GUEST_KEY);
    return isValidGuestId(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function setActiveGuestId(guestId: string | null): void {
  try {
    if (guestId && isValidGuestId(guestId)) {
      localStorage.setItem(ACTIVE_GUEST_KEY, guestId);
      addGuestToRegistry(guestId);
    } else {
      localStorage.removeItem(ACTIVE_GUEST_KEY);
    }
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function normalizeGuestIdList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const valid: string[] = [];
  for (const item of raw) {
    if (isValidGuestId(item) && !seen.has(item)) {
      seen.add(item);
      valid.push(item);
    }
    if (valid.length >= 20) break;
  }
  return valid;
}

export function getGuestRegistry(): string[] {
  try {
    const combined: string[] = [];
    const seen = new Set<string>();

    const readKey = (key: string) => {
      const raw = localStorage.getItem(key);
      if (!raw) return;
      try {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          for (const id of normalizeGuestIdList(parsed)) {
            if (!seen.has(id)) {
              seen.add(id);
              combined.push(id);
            }
          }
        }
      } catch {
        // Ignore malformed
      }
    };

    readKey(SAVED_GUEST_IDS_KEY);
    readKey(LEGACY_GUEST_REGISTRY_KEY);

    const active = getActiveGuestId();
    if (active && !seen.has(active)) {
      combined.unshift(active);
    }

    return combined.slice(0, 20);
  } catch {
    return [];
  }
}

function persistGuestRegistry(ids: string[]): void {
  const clean = normalizeGuestIdList(ids);
  try {
    const serialized = JSON.stringify(clean);
    localStorage.setItem(SAVED_GUEST_IDS_KEY, serialized);
    localStorage.setItem(LEGACY_GUEST_REGISTRY_KEY, serialized);
  } catch {
    // Ignore
  }
}

function addGuestToRegistry(guestId: string): void {
  if (!isValidGuestId(guestId)) return;
  const existing = getGuestRegistry();
  if (!existing.includes(guestId)) {
    persistGuestRegistry([guestId, ...existing].slice(0, 20));
  }
}

function removeGuestFromRegistry(guestId: string): void {
  const next = getGuestRegistry().filter((id) => id !== guestId);
  persistGuestRegistry(next);
}

/**
 * Synchronous bootstrap helper used for immediate UI boot before async AES-GCM hydration.
 * If the stored payload is already AES-GCM encrypted, returns null so GuestProvider hydrates asynchronously.
 */
export function loadGuestDataSync(guestId: string): GuestUserData | null {
  if (!isValidGuestId(guestId)) return null;
  try {
    const raw = localStorage.getItem(`${GUEST_DATA_PREFIX}${guestId}`);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (isEncryptedEnvelope(parsed)) {
      return null; // Must be decrypted via Web Crypto async path
    }
    return validateGuestUserData(parsed, guestId);
  } catch {
    return null;
  }
}

/**
 * Cryptographically verifies (HMAC-SHA256) and decrypts (AES-GCM 256-bit) a Guest profile.
 * Automatically migrates pre-encryption legacy profiles on first read.
 */
export async function loadGuestDataSecure(guestId: string): Promise<{
  data: GuestUserData;
  tampered: boolean;
}> {
  if (!isValidGuestId(guestId)) {
    return { data: createEmptyGuestData(generateGuestId()), tampered: false };
  }

  const storageKey = `${GUEST_DATA_PREFIX}${guestId}`;
  const existingRaw = (() => {
    try {
      return localStorage.getItem(storageKey);
    } catch {
      return null;
    }
  })();

  if (!existingRaw) {
    const fresh = createEmptyGuestData(guestId);
    await saveGuestDataSecure(fresh);
    return { data: fresh, tampered: false };
  }

  const res = await readEncryptedStorage<unknown>(storageKey, {
    allowLegacyMigration: true,
    validateLegacy: (raw) => {
      if (!raw || typeof raw !== 'object') return false;
      const obj = raw as Record<string, unknown>;
      return obj.guestId === guestId && Array.isArray(obj.likedSongs) && Array.isArray(obj.playlists);
    },
  });

  if (res.ok && res.data) {
    return {
      data: validateGuestUserData(res.data, guestId),
      tampered: false,
    };
  }

  if (res.tampered) {
    return {
      data: createEmptyGuestData(guestId),
      tampered: true,
    };
  }

  const fresh = createEmptyGuestData(guestId);
  await saveGuestDataSecure(fresh);
  return { data: fresh, tampered: false };
}

/**
 * Encrypts (AES-GCM 256-bit) and signs (HMAC-SHA256) GuestUserData before persisting to localStorage.
 */
export async function saveGuestDataSecure(data: GuestUserData): Promise<void> {
  if (!data || !isValidGuestId(data.guestId)) return;
  try {
    const validated = validateGuestUserData(data, data.guestId);
    const storageKey = `${GUEST_DATA_PREFIX}${validated.guestId}`;
    const ok = await writeEncryptedStorage(storageKey, validated);
    if (!ok) {
      // Only fallback if SubtleCrypto is genuinely unavailable in an older environment
      localStorage.setItem(storageKey, JSON.stringify(validated));
    }
    addGuestToRegistry(validated.guestId);
  } catch {
    // Ignore storage quota or serialization errors
  }
}

/**
 * Verifies the HMAC-SHA256 signature of the active Guest profile without mutating state.
 */
export async function verifyGuestStorageIntegrity(guestId: string): Promise<boolean> {
  if (!isValidGuestId(guestId)) return true;
  const storageKey = `${GUEST_DATA_PREFIX}${guestId}`;
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return true;
    const res = await readEncryptedStorage<unknown>(storageKey, {
      allowLegacyMigration: false,
    });
    return res.ok && !res.tampered;
  } catch {
    return true;
  }
}

/**
 * Permanently erases a Guest ID's encrypted data from localStorage, recent searches,
 * savedGuestIds registry, and ALL associated encrypted audio blobs in IndexedDB.
 */
export async function permanentlyDeleteGuestData(guestId: string): Promise<void> {
  if (!isValidGuestId(guestId)) return;

  try {
    localStorage.removeItem(`${GUEST_DATA_PREFIX}${guestId}`);
    localStorage.removeItem(`${RECENT_SEARCH_PREFIX}${guestId}`);
    if (getActiveGuestId() === guestId) {
      localStorage.removeItem(ACTIVE_GUEST_KEY);
    }
    removeGuestFromRegistry(guestId);
  } catch {
    // Ignore storage errors
  }

  // Purge all IndexedDB audio blobs belonging strictly to this Guest ID
  let db: IDBDatabase | null = null;
  try {
    db = await openAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const req = store.openCursor();
      const prefix = `${guestId}::`;
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        if (typeof cursor.key === 'string' && cursor.key.startsWith(prefix)) {
          cursor.delete();
        }
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch {
    // Non-fatal if IndexedDB is unavailable
  } finally {
    try {
      db?.close();
    } catch {
      // Ignore
    }
  }
}

// IndexedDB helper for persisting uploaded MP3 / offline audio blobs encrypted & strictly isolated per Guest ID
function openAudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    } catch (err) {
      reject(err);
    }
  });
}

export async function saveLocalAudioBlob(
  guestId: string,
  fileKey: string,
  blob: Blob
): Promise<void> {
  if (!isValidGuestId(guestId) || !(blob instanceof Blob) || blob.size === 0) return;
  const safeKey = sanitizeFileKey(fileKey);
  if (!safeKey) return;

  const fullKey = `${guestId}::${safeKey}`;
  const encryptedRecord = await encryptBlobForIdb(fullKey, blob);

  let db: IDBDatabase | null = null;
  try {
    db = await openAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(encryptedRecord || blob, fullKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch {
    // Non-fatal: in-memory object URL still plays for current session
  } finally {
    try {
      db?.close();
    } catch {
      // Ignore close error
    }
  }
}

export async function loadLocalAudioBlobUrl(
  guestId: string,
  fileKey: string
): Promise<string | null> {
  if (!isValidGuestId(guestId)) return null;
  const safeKey = sanitizeFileKey(fileKey);
  if (!safeKey) return null;

  const fullKey = `${guestId}::${safeKey}`;
  let db: IDBDatabase | null = null;
  try {
    db = await openAudioDb();
    const stored = await new Promise<unknown>((resolve, reject) => {
      const tx = db!.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(fullKey);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const decryptedBlob = await decryptBlobFromIdb(fullKey, stored);
    if (decryptedBlob && decryptedBlob.size > 0) {
      return URL.createObjectURL(decryptedBlob);
    }
    return null;
  } catch {
    return null;
  } finally {
    try {
      db?.close();
    } catch {
      // Ignore
    }
  }
}

export async function deleteLocalAudioBlob(guestId: string, fileKey: string): Promise<void> {
  if (!isValidGuestId(guestId)) return;
  const safeKey = sanitizeFileKey(fileKey);
  if (!safeKey) return;

  let db: IDBDatabase | null = null;
  try {
    db = await openAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(`${guestId}::${safeKey}`);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  } finally {
    try {
      db?.close();
    } catch {
      // Ignore
    }
  }
}
