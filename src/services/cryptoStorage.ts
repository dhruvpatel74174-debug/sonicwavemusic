/**
 * Cryptographic Local Storage & Integrity Engine
 * Uses native Web Crypto API (AES-GCM 256-bit + HMAC-SHA256) with non-extractable
 * CryptoKeys persisted inside IndexedDB to encrypt & verify all Guest session data,
 * security audit logs, and offline records against manual tampering.
 */

const KEY_DB_NAME = 'SonicWaveCryptoVault';
const KEY_DB_STORE = 'deviceKeys';
const KEY_DB_VERSION = 1;
const AES_KEY_ID = 'aes_gcm_256_v2';
const HMAC_KEY_ID = 'hmac_sha256_v2';
const FALLBACK_KEY_STORAGE = 'sonicwave_vault_meta_v2';

export interface EncryptedEnvelope {
  __ps_enc: 2;
  alg: 'AES-GCM-256+HMAC-SHA256';
  ns: string;
  iv: string;
  ct: string;
  mac: string;
  ts: number;
}

export interface DecryptResult<T> {
  ok: boolean;
  data?: T;
  legacyMigrated?: boolean;
  tampered?: boolean;
  reason?: string;
}

interface DeviceKeyPair {
  aesKey: CryptoKey;
  hmacKey: CryptoKey;
}

let cachedKeyPairPromise: Promise<DeviceKeyPair | null> | null = null;
const tamperListeners = new Set<(namespace: string, reason: string) => void>();

export function onStorageTamperDetected(
  listener: (namespace: string, reason: string) => void
): () => void {
  tamperListeners.add(listener);
  return () => {
    tamperListeners.delete(listener);
  };
}

function notifyTamper(namespace: string, reason: string): void {
  for (const listener of tamperListeners) {
    try {
      listener(namespace, reason);
    } catch {
      // Ignore listener errors
    }
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function openKeyDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    try {
      const req = indexedDB.open(KEY_DB_NAME, KEY_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(KEY_DB_STORE)) {
          db.createObjectStore(KEY_DB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    } catch (err) {
      reject(err);
    }
  });
}

async function idbGetKey(db: IDBDatabase, id: string): Promise<CryptoKey | null> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(KEY_DB_STORE, 'readonly');
      const req = tx.objectStore(KEY_DB_STORE).get(id);
      req.onsuccess = () => {
        resolve(req.result instanceof CryptoKey ? req.result : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPutKey(db: IDBDatabase, id: string, key: CryptoKey): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(KEY_DB_STORE, 'readwrite');
      tx.objectStore(KEY_DB_STORE).put(key, id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    } catch (err) {
      reject(err);
    }
  });
}

async function getOrCreateDeviceKeys(): Promise<DeviceKeyPair | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    return null;
  }
  if (cachedKeyPairPromise) return cachedKeyPairPromise;

  cachedKeyPairPromise = (async () => {
    let db: IDBDatabase | null = null;
    try {
      db = await openKeyDb();
      let aesKey = await idbGetKey(db, AES_KEY_ID);
      let hmacKey = await idbGetKey(db, HMAC_KEY_ID);

      if (!aesKey) {
        aesKey = await crypto.subtle.generateKey(
          { name: 'AES-GCM', length: 256 },
          false, // non-extractable device vault key
          ['encrypt', 'decrypt']
        );
        await idbPutKey(db, AES_KEY_ID, aesKey);
      }

      if (!hmacKey) {
        hmacKey = await crypto.subtle.generateKey(
          { name: 'HMAC', hash: 'SHA-256', length: 256 },
          false, // non-extractable device signing key
          ['sign', 'verify']
        );
        await idbPutKey(db, HMAC_KEY_ID, hmacKey);
      }

      return { aesKey, hmacKey };
    } catch {
      // Fallback when IndexedDB is restricted (e.g. private browsing): derive session-persistent keys
      try {
        let seedB64 = localStorage.getItem(FALLBACK_KEY_STORAGE);
        if (!seedB64) {
          const seed = crypto.getRandomValues(new Uint8Array(32));
          seedB64 = bytesToBase64(seed);
          localStorage.setItem(FALLBACK_KEY_STORAGE, seedB64);
        }
        const rawSeed = base64ToBytes(seedB64);
        const seedBuffer = rawSeed.buffer.slice(
          rawSeed.byteOffset,
          rawSeed.byteOffset + rawSeed.byteLength
        ) as ArrayBuffer;

        const aesKey = await crypto.subtle.importKey(
          'raw',
          seedBuffer,
          { name: 'AES-GCM', length: 256 },
          false,
          ['encrypt', 'decrypt']
        );
        const hmacKey = await crypto.subtle.importKey(
          'raw',
          seedBuffer,
          { name: 'HMAC', hash: 'SHA-256' },
          false,
          ['sign', 'verify']
        );
        return { aesKey, hmacKey };
      } catch {
        return null;
      }
    } finally {
      try {
        db?.close();
      } catch {
        // Ignore
      }
    }
  })();

  return cachedKeyPairPromise;
}

export function isEncryptedEnvelope(value: unknown): value is EncryptedEnvelope {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  return (
    obj.__ps_enc === 2 &&
    obj.alg === 'AES-GCM-256+HMAC-SHA256' &&
    typeof obj.ns === 'string' &&
    typeof obj.iv === 'string' &&
    typeof obj.ct === 'string' &&
    typeof obj.mac === 'string' &&
    typeof obj.ts === 'number'
  );
}

/**
 * Encrypts a JSON-serializable payload using AES-GCM 256-bit and signs the ciphertext
 * + namespace + IV + timestamp using HMAC-SHA256.
 */
export async function encryptAndSignPayload(
  namespace: string,
  payload: unknown
): Promise<EncryptedEnvelope | null> {
  const keys = await getOrCreateDeviceKeys();
  if (!keys) return null;

  try {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plaintextBytes = new TextEncoder().encode(JSON.stringify(payload));
    const cipherBuf = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      keys.aesKey,
      plaintextBytes
    );

    const ivB64 = bytesToBase64(iv);
    const ctB64 = bytesToBase64(new Uint8Array(cipherBuf));
    const ts = Date.now();
    const signingInput = new TextEncoder().encode(`v2:${namespace}:${ivB64}:${ctB64}:${ts}`);
    const macBuf = await crypto.subtle.sign('HMAC', keys.hmacKey, signingInput);
    const macB64 = bytesToBase64(new Uint8Array(macBuf));

    return {
      __ps_enc: 2,
      alg: 'AES-GCM-256+HMAC-SHA256',
      ns: namespace,
      iv: ivB64,
      ct: ctB64,
      mac: macB64,
      ts,
    };
  } catch {
    return null;
  }
}

/**
 * Verifies the HMAC-SHA256 signature and decrypts an AES-GCM 256-bit envelope.
 * Immediately flags tampering if MAC verification, namespace binding, or GCM auth tag fails.
 */
export async function verifyAndDecryptPayload<T>(
  namespace: string,
  envelope: EncryptedEnvelope
): Promise<DecryptResult<T>> {
  const keys = await getOrCreateDeviceKeys();
  if (!keys) {
    return { ok: false, reason: 'Web Crypto API unavailable' };
  }

  if (envelope.ns !== namespace) {
    const reason = `Storage namespace mismatch (expected ${namespace}, got ${envelope.ns})`;
    notifyTamper(namespace, reason);
    return { ok: false, tampered: true, reason };
  }

  try {
    const signingInput = new TextEncoder().encode(
      `v2:${envelope.ns}:${envelope.iv}:${envelope.ct}:${envelope.ts}`
    );
    const macBytes = base64ToBytes(envelope.mac);
    const macBuffer = macBytes.buffer.slice(
      macBytes.byteOffset,
      macBytes.byteOffset + macBytes.byteLength
    ) as ArrayBuffer;

    const macValid = await crypto.subtle.verify('HMAC', keys.hmacKey, macBuffer, signingInput);
    if (!macValid) {
      const reason = `HMAC-SHA256 signature verification failed for ${namespace}`;
      notifyTamper(namespace, reason);
      return { ok: false, tampered: true, reason };
    }

    const ivBytes = base64ToBytes(envelope.iv);
    const ctBytes = base64ToBytes(envelope.ct);
    const ivBuffer = ivBytes.buffer.slice(
      ivBytes.byteOffset,
      ivBytes.byteOffset + ivBytes.byteLength
    ) as ArrayBuffer;
    const ctBuffer = ctBytes.buffer.slice(
      ctBytes.byteOffset,
      ctBytes.byteOffset + ctBytes.byteLength
    ) as ArrayBuffer;

    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(ivBuffer) },
      keys.aesKey,
      ctBuffer
    );
    const text = new TextDecoder().decode(plainBuf);
    const data = JSON.parse(text) as T;
    return { ok: true, data };
  } catch {
    const reason = `AES-GCM decryption or authentication tag failed for ${namespace}`;
    notifyTamper(namespace, reason);
    return { ok: false, tampered: true, reason };
  }
}

/**
 * Writes an AES-GCM + HMAC-SHA256 encrypted record to localStorage.
 */
export async function writeEncryptedStorage(key: string, payload: unknown): Promise<boolean> {
  try {
    const envelope = await encryptAndSignPayload(key, payload);
    if (!envelope) return false;
    localStorage.setItem(key, JSON.stringify(envelope));
    return true;
  } catch {
    return false;
  }
}

/**
 * Reads & cryptographically verifies an item from localStorage.
 * Detects manual plaintext injection / tampering if an existing key is expected to be encrypted
 * or if JSON/HMAC/GCM fails.
 */
export async function readEncryptedStorage<T>(
  key: string,
  options?: { allowLegacyMigration?: boolean; validateLegacy?: (raw: unknown) => boolean }
): Promise<DecryptResult<T>> {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(key);
  } catch {
    return { ok: false, reason: 'localStorage unavailable' };
  }

  if (!raw) {
    return { ok: false, reason: 'not_found' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const reason = `Corrupted or manually tampered JSON payload in ${key}`;
    notifyTamper(key, reason);
    return { ok: false, tampered: true, reason };
  }

  if (isEncryptedEnvelope(parsed)) {
    return verifyAndDecryptPayload<T>(key, parsed);
  }

  // Check if this is a clean legacy pre-encryption record eligible for one-time migration
  if (
    options?.allowLegacyMigration &&
    (!options.validateLegacy || options.validateLegacy(parsed))
  ) {
    await writeEncryptedStorage(key, parsed);
    return { ok: true, data: parsed as T, legacyMigrated: true };
  }

  const reason = `Unsigned or tampered plaintext injection detected in ${key}`;
  notifyTamper(key, reason);
  return { ok: false, tampered: true, reason };
}

/**
 * Encrypts a binary audio Blob using AES-GCM 256-bit + HMAC-SHA256 for secure IndexedDB persistence.
 */
export interface EncryptedBlobRecord {
  __ps_blob_enc: 2;
  ns: string;
  mimeType: string;
  iv: string;
  ct: ArrayBuffer;
  mac: string;
  ts: number;
}

export async function encryptBlobForIdb(
  namespace: string,
  blob: Blob
): Promise<EncryptedBlobRecord | null> {
  const keys = await getOrCreateDeviceKeys();
  if (!keys) return null;

  try {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const rawBuf = await blob.arrayBuffer();
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, keys.aesKey, rawBuf);
    const ivB64 = bytesToBase64(iv);
    const ts = Date.now();
    const headerBytes = new TextEncoder().encode(
      `blob:v2:${namespace}:${blob.type || 'audio/mpeg'}:${ivB64}:${ct.byteLength}:${ts}`
    );
    const macBuf = await crypto.subtle.sign('HMAC', keys.hmacKey, headerBytes);
    return {
      __ps_blob_enc: 2,
      ns: namespace,
      mimeType: blob.type || 'audio/mpeg',
      iv: ivB64,
      ct,
      mac: bytesToBase64(new Uint8Array(macBuf)),
      ts,
    };
  } catch {
    return null;
  }
}

export async function decryptBlobFromIdb(
  namespace: string,
  record: unknown
): Promise<Blob | null> {
  // Support transparent backward compatibility for legacy unencrypted blobs
  if (record instanceof Blob && record.size > 0) {
    return record;
  }
  if (!record || typeof record !== 'object') return null;
  const obj = record as Partial<EncryptedBlobRecord>;
  if (obj.__ps_blob_enc !== 2 || !(obj.ct instanceof ArrayBuffer) || !obj.iv || !obj.mac) {
    return null;
  }
  if (obj.ns !== namespace) {
    notifyTamper(namespace, `IndexedDB blob namespace tampering detected for ${namespace}`);
    return null;
  }

  const keys = await getOrCreateDeviceKeys();
  if (!keys) return null;

  try {
    const headerBytes = new TextEncoder().encode(
      `blob:v2:${obj.ns}:${obj.mimeType || 'audio/mpeg'}:${obj.iv}:${obj.ct.byteLength}:${obj.ts}`
    );
    const macBytes = base64ToBytes(obj.mac);
    const macBuffer = macBytes.buffer.slice(
      macBytes.byteOffset,
      macBytes.byteOffset + macBytes.byteLength
    ) as ArrayBuffer;
    const valid = await crypto.subtle.verify('HMAC', keys.hmacKey, macBuffer, headerBytes);
    if (!valid) {
      notifyTamper(namespace, `IndexedDB HMAC signature mismatch for ${namespace}`);
      return null;
    }

    const ivBytes = base64ToBytes(obj.iv);
    const ivBuffer = ivBytes.buffer.slice(
      ivBytes.byteOffset,
      ivBytes.byteOffset + ivBytes.byteLength
    ) as ArrayBuffer;
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(ivBuffer) },
      keys.aesKey,
      obj.ct
    );
    return new Blob([plainBuf], { type: obj.mimeType || 'audio/mpeg' });
  } catch {
    notifyTamper(namespace, `IndexedDB AES-GCM decryption failed for ${namespace}`);
    return null;
  }
}

export function isWebCryptoSupported(): boolean {
  return typeof crypto !== 'undefined' && Boolean(crypto.subtle);
}
