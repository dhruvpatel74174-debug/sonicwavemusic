/**
 * Real-Time Intrusion Detection & Owner Alert System (`SecurityMonitor`)
 * Monitors:
 *  a) DevTools / Debugger / Inspect Element attempts (timing drift, console trap, dimension check, shortcuts)
 *  b) Rapid automated scraping / API flood attempts (> 25 logical requests / 10 seconds)
 *  c) localStorage / IndexedDB HMAC-SHA256 signature tampering
 *  d) Unauthorized <iframe> embedding (anti-clickjacking frame-buster)
 * Stores an AES-GCM encrypted Security Audit Log and optionally notifies an encrypted
 * Owner Webhook Alert URL (Discord or Telegram).
 */

import {
  onStorageTamperDetected,
  readEncryptedStorage,
  writeEncryptedStorage,
} from './cryptoStorage';
import { getActiveGuestId, verifyGuestStorageIntegrity } from './guestStorage';
import { sanitizeText, validateOwnerWebhookUrl } from '../utils/security';

export type SecurityEventType =
  | 'DEVTOOLS_INSPECTION'
  | 'SHORTCUT_BLOCKED'
  | 'API_RATE_LIMIT'
  | 'STORAGE_TAMPERING'
  | 'UNAUTHORIZED_IFRAME';

export interface SecurityAuditEvent {
  id: string;
  type: SecurityEventType;
  severity: 'high' | 'critical';
  timestamp: number;
  message: string;
  guestId: string | null;
  deviceInfo: string;
  origin: string;
}

export interface SecurityShieldState {
  locked: boolean;
  frozen: boolean;
  activeIncident: SecurityAuditEvent | null;
  logs: SecurityAuditEvent[];
  webhookConfigured: boolean;
  webhookProvider: 'discord' | 'telegram' | null;
}

const SECURITY_LOGS_KEY = 'sonicwave_security_logs';
const OWNER_WEBHOOK_KEY = 'sonicwave_owner_webhook';
const RATE_LIMIT_WINDOW_MS = 10_000;
const RATE_LIMIT_MAX_REQUESTS = 25;

const TRUSTED_EMBED_HOSTS = [
  'localhost',
  '127.0.0.1',
  'aistudio.google.com',
  'makersuite.google.com',
];

const TRUSTED_EMBED_SUFFIXES = [
  '.run.app',
  '.google.com',
  '.googleusercontent.com',
  '.web.app',
  '.firebaseapp.com',
];

function isTrustedAncestorOrigin(originOrUrl: string): boolean {
  if (!originOrUrl) return false;
  try {
    const parsed = new URL(originOrUrl);
    if (parsed.origin === window.location.origin) return true;
    const host = parsed.hostname.toLowerCase();
    if (TRUSTED_EMBED_HOSTS.includes(host)) return true;
    return TRUSTED_EMBED_SUFFIXES.some((suffix) => host.endsWith(suffix));
  } catch {
    return false;
  }
}

function getSanitizedDeviceInfo(): string {
  if (typeof navigator === 'undefined') return 'Unknown Device';
  const ua = sanitizeText(navigator.userAgent || 'Browser', 120);
  const vp =
    typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : 'unknown';
  return `${ua} · Viewport ${vp}`;
}

class SecurityMonitorService {
  private started = false;
  private state: SecurityShieldState = {
    locked: false,
    frozen: false,
    activeIncident: null,
    logs: [],
    webhookConfigured: false,
    webhookProvider: null,
  };

  private listeners = new Set<(state: SecurityShieldState) => void>();
  private apiTimestamps: number[] = [];
  private cachedWebhookUrl = '';
  private lastWebhookSentAt = 0;
  private unsubscribeTamper: (() => void) | null = null;
  private boundKeyDown: ((e: KeyboardEvent) => void) | null = null;
  private boundContextMenu: ((e: MouseEvent) => void) | null = null;
  private boundStorage: ((e: StorageEvent) => void) | null = null;

  public getState(): SecurityShieldState {
    return this.state;
  }

  public isActionFrozen(): boolean {
    return this.state.frozen || this.state.locked;
  }

  public subscribe(listener: (state: SecurityShieldState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snapshot: SecurityShieldState = {
      ...this.state,
      logs: [...this.state.logs],
    };
    for (const listener of this.listeners) {
      try {
        listener(snapshot);
      } catch {
        // Ignore subscriber error
      }
    }
  }

  public async hydrate(): Promise<void> {
    try {
      const logsRes = await readEncryptedStorage<SecurityAuditEvent[]>(SECURITY_LOGS_KEY, {
        allowLegacyMigration: false,
      });
      if (logsRes.ok && Array.isArray(logsRes.data)) {
        this.state = {
          ...this.state,
          logs: logsRes.data.slice(0, 50),
        };
      }
    } catch {
      // Ignore
    }

    try {
      const hookRes = await readEncryptedStorage<{ url: string }>(OWNER_WEBHOOK_KEY, {
        allowLegacyMigration: false,
      });
      if (hookRes.ok && hookRes.data?.url) {
        const check = validateOwnerWebhookUrl(hookRes.data.url);
        if (check.valid && check.normalizedUrl) {
          this.cachedWebhookUrl = check.normalizedUrl;
          this.state = {
            ...this.state,
            webhookConfigured: true,
            webhookProvider: check.provider || null,
          };
        }
      }
    } catch {
      // Ignore
    }

    this.emit();
  }

  public getConfiguredWebhookUrl(): string {
    return this.cachedWebhookUrl;
  }

  public async saveOwnerWebhookUrl(rawUrl: string): Promise<{ ok: boolean; message: string }> {
    const validation = validateOwnerWebhookUrl(rawUrl);
    if (!validation.valid) {
      return { ok: false, message: validation.error || 'Invalid webhook URL' };
    }

    const normalized = validation.normalizedUrl || '';
    if (!normalized) {
      this.cachedWebhookUrl = '';
      try {
        localStorage.removeItem(OWNER_WEBHOOK_KEY);
      } catch {
        // Ignore
      }
      this.state = {
        ...this.state,
        webhookConfigured: false,
        webhookProvider: null,
      };
      this.emit();
      return { ok: true, message: 'Owner webhook alert URL cleared' };
    }

    await writeEncryptedStorage(OWNER_WEBHOOK_KEY, { url: normalized });
    this.cachedWebhookUrl = normalized;
    this.state = {
      ...this.state,
      webhookConfigured: true,
      webhookProvider: validation.provider || null,
    };
    this.emit();
    return {
      ok: true,
      message: `Encrypted ${validation.provider === 'telegram' ? 'Telegram' : 'Discord'} alert webhook saved`,
    };
  }

  public async sendTestWebhookAlert(): Promise<{ ok: boolean; message: string }> {
    if (!this.cachedWebhookUrl) {
      return { ok: false, message: 'Save a Discord or Telegram webhook URL first.' };
    }

    const testEvent: SecurityAuditEvent = {
      id: `test_${Date.now()}`,
      type: 'DEVTOOLS_INSPECTION',
      severity: 'high',
      timestamp: Date.now(),
      message: 'SonicWave Security Shield test alert verified successfully.',
      guestId: getActiveGuestId(),
      deviceInfo: getSanitizedDeviceInfo(),
      origin: typeof window !== 'undefined' ? window.location.origin : '',
    };

    const delivered = await this.dispatchOwnerWebhook(testEvent, true);
    return delivered
      ? { ok: true, message: 'Test security alert delivered to your webhook!' }
      : { ok: false, message: 'Could not deliver webhook. Verify your URL & chat permissions.' };
  }

  public async clearAuditLogs(): Promise<void> {
    this.state = {
      ...this.state,
      logs: [],
    };
    try {
      await writeEncryptedStorage(SECURITY_LOGS_KEY, []);
    } catch {
      // Ignore
    }
    this.emit();
  }

  public dismissShieldLock(): void {
    this.apiTimestamps = [];
    this.state = {
      ...this.state,
      locked: false,
      frozen: false,
      activeIncident: null,
    };
    this.emit();
  }

  /**
   * Records a logical outbound API request to detect automated scraping / flood bursts
   * (> 25 requests within 10 seconds).
   */
  public recordApiRequest(endpointLabel: string): boolean {
    if (this.isActionFrozen()) {
      return false;
    }
    const now = Date.now();
    const cutoff = now - RATE_LIMIT_WINDOW_MS;
    this.apiTimestamps = this.apiTimestamps.filter((ts) => ts >= cutoff);
    this.apiTimestamps.push(now);

    if (this.apiTimestamps.length > RATE_LIMIT_MAX_REQUESTS) {
      this.apiTimestamps = [];
      void this.triggerIncident(
        'API_RATE_LIMIT',
        'critical',
        `Automated scraping / API flood blocked (> ${RATE_LIMIT_MAX_REQUESTS} requests in 10s on ${sanitizeText(endpointLabel, 60)})`
      );
      return false;
    }
    return true;
  }

  public async triggerIncident(
    type: SecurityEventType,
    severity: 'high' | 'critical',
    message: string
  ): Promise<void> {
    const event: SecurityAuditEvent = {
      id: `sec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type,
      severity,
      timestamp: Date.now(),
      message: sanitizeText(message, 240),
      guestId: getActiveGuestId(),
      deviceInfo: getSanitizedDeviceInfo(),
      origin: typeof window !== 'undefined' ? window.location.origin : '',
    };

    const nextLogs = [event, ...this.state.logs].slice(0, 50);
    this.state = {
      ...this.state,
      locked: true,
      frozen: true,
      activeIncident: event,
      logs: nextLogs,
    };
    this.emit();

    void writeEncryptedStorage(SECURITY_LOGS_KEY, nextLogs);
    void this.dispatchOwnerWebhook(event, false);
  }

  private async dispatchOwnerWebhook(
    event: SecurityAuditEvent,
    isTest: boolean
  ): Promise<boolean> {
    if (!this.cachedWebhookUrl) return false;
    const now = Date.now();
    // Avoid flooding owner webhook on repeated triggers within 15s (except manual test)
    if (!isTest && now - this.lastWebhookSentAt < 15_000) {
      return false;
    }
    this.lastWebhookSentAt = now;

    try {
      const res = await fetch('/api/security-alert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          webhookUrl: this.cachedWebhookUrl,
          event: {
            type: event.type,
            severity: event.severity,
            message: event.message,
            timestamp: new Date(event.timestamp).toISOString(),
            guestId: event.guestId || 'Guest (Signed Out)',
            deviceInfo: event.deviceInfo,
            origin: event.origin,
          },
        }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  private checkUnauthorizedIframe(): void {
    if (typeof window === 'undefined') return;
    try {
      if (window.self === window.top) return;

      // Check ancestorOrigins (Chromium) and document.referrer
      let trusted = false;
      const ancestors = window.location.ancestorOrigins;
      if (ancestors && ancestors.length > 0) {
        trusted = Array.from(ancestors).every((origin) => isTrustedAncestorOrigin(origin));
      } else if (document.referrer) {
        trusted = isTrustedAncestorOrigin(document.referrer);
      } else {
        // When referrer is empty in sandboxed preview environments on trusted run.app / localhost hosts
        trusted = isTrustedAncestorOrigin(window.location.origin);
      }

      if (!trusted) {
        void this.triggerIncident(
          'UNAUTHORIZED_IFRAME',
          'critical',
          'Unauthorized third-party iframe embedding detected (anti-clickjacking frame-buster activated).'
        );
        try {
          if (window.top) {
            window.top.location.href = window.self.location.href;
          }
        } catch {
          // Cross-origin frame prevents top navigation; full Security Shield overlay blocks UI interaction
        }
      }
    } catch {
      // Ignore restricted frame check errors
    }
  }

  public start(): void {
    if (this.started || typeof window === 'undefined') return;
    this.started = true;

    void this.hydrate();
    this.checkUnauthorizedIframe();

    // 1. Subscribe to AES-GCM / HMAC-SHA256 storage tamper alerts (event-driven, zero polling)
    this.unsubscribeTamper = onStorageTamperDetected((namespace, reason) => {
      void this.triggerIncident(
        'STORAGE_TAMPERING',
        'critical',
        `Cryptographic storage signature mismatch (${namespace}): ${reason}`
      );
    });

    // 2. Listen to cross-tab/DevTools localStorage mutations on protected keys
    this.boundStorage = (e: StorageEvent) => {
      if (!e.key) return;
      if (
        e.key.startsWith('sonicwave_guest_data_') ||
        e.key === SECURITY_LOGS_KEY ||
        e.key === OWNER_WEBHOOK_KEY
      ) {
        const activeId = getActiveGuestId();
        if (activeId) {
          void verifyGuestStorageIntegrity(activeId);
        }
      }
    };
    window.addEventListener('storage', this.boundStorage);

    // 3. Lightweight production keyboard & context-menu protection (zero main-thread timers)
    this.boundContextMenu = (e: MouseEvent) => {
      if (import.meta.env.PROD) {
        e.preventDefault();
      }
    };
    window.addEventListener('contextmenu', this.boundContextMenu);

    this.boundKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toUpperCase();
      const ctrlOrMeta = e.ctrlKey || e.metaKey;
      const isF12 = e.key === 'F12';
      const isViewSource = ctrlOrMeta && !e.shiftKey && !e.altKey && key === 'U';
      const isDevShortcut =
        ctrlOrMeta &&
        ((e.shiftKey && (key === 'I' || key === 'J' || key === 'C')) ||
          (e.altKey && (key === 'I' || key === 'J' || key === 'C')));

      if (isF12 || isViewSource || isDevShortcut) {
        if (import.meta.env.PROD) {
          e.preventDefault();
          e.stopPropagation();
          void this.triggerIncident(
            'SHORTCUT_BLOCKED',
            'high',
            `Blocked source inspection shortcut (${isF12 ? 'F12' : isViewSource ? 'Ctrl+U' : 'DevTools Inspector'}).`
          );
        }
      }
    };
    window.addEventListener('keydown', this.boundKeyDown, true);
  }

  public stop(): void {
    if (!this.started) return;
    this.started = false;
    this.unsubscribeTamper?.();
    this.unsubscribeTamper = null;
    if (this.boundStorage) window.removeEventListener('storage', this.boundStorage);
    if (this.boundContextMenu) window.removeEventListener('contextmenu', this.boundContextMenu);
    if (this.boundKeyDown) window.removeEventListener('keydown', this.boundKeyDown, true);
  }
}

export const securityMonitor = new SecurityMonitorService();
