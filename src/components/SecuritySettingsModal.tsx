import React, { useEffect, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Lock,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { isWebCryptoSupported } from '../services/cryptoStorage';
import { SecurityShieldState, securityMonitor } from '../services/securityMonitor';

interface SecuritySettingsModalProps {
  open: boolean;
  onClose: () => void;
  shieldState: SecurityShieldState;
}

export const SecuritySettingsModal: React.FC<SecuritySettingsModalProps> = ({
  open,
  onClose,
  shieldState,
}) => {
  const [webhookInput, setWebhookInput] = useState('');
  const [statusMessage, setStatusMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    if (open) {
      setWebhookInput(securityMonitor.getConfiguredWebhookUrl());
      setStatusMessage(null);
    }
  }, [open]);

  if (!open) return null;

  const cryptoReady = isWebCryptoSupported();

  const handleSaveWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMessage(null);
    try {
      const res = await securityMonitor.saveOwnerWebhookUrl(webhookInput);
      setStatusMessage({ ok: res.ok, text: res.message });
    } finally {
      setSaving(false);
    }
  };

  const handleClearWebhook = async () => {
    setSaving(true);
    setStatusMessage(null);
    try {
      const res = await securityMonitor.saveOwnerWebhookUrl('');
      setWebhookInput('');
      setStatusMessage({ ok: res.ok, text: res.message });
    } finally {
      setSaving(false);
    }
  };

  const handleTestAlert = async () => {
    setTesting(true);
    setStatusMessage(null);
    try {
      const res = await securityMonitor.sendTestWebhookAlert();
      setStatusMessage({ ok: res.ok, text: res.message });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="security-settings-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[88vh] flex flex-col bg-[#181818] border border-white/12 rounded-2xl shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#1DB954]/15 border border-[#1DB954]/30 flex items-center justify-center text-[#1DB954]">
              <ShieldCheck size={20} />
            </div>
            <div>
              <h2 id="security-settings-title" className="text-base font-bold text-white">
                Security Shield &amp; Audit Alerts
              </h2>
              <p className="text-xs text-[#B3B3B3]">
                AES-GCM 256-bit vault, HMAC-SHA256 tamper protection &amp; owner webhook alerts
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close security settings"
            className="p-2 rounded-full text-[#B3B3B3] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Active Protection Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="bg-[#121212] border border-white/[0.07] rounded-xl p-3.5">
              <div className="flex items-center gap-2 text-xs font-bold text-white mb-1">
                <Lock size={14} className="text-[#1DB954]" />
                <span>Cryptographic Local Vault</span>
              </div>
              <p className="text-[11px] text-[#B3B3B3]">
                {cryptoReady
                  ? 'Active · AES-GCM 256-bit encryption + HMAC-SHA256 signatures on localStorage & IndexedDB.'
                  : 'Web Crypto unavailable in this browser context.'}
              </p>
            </div>
            <div className="bg-[#121212] border border-white/[0.07] rounded-xl p-3.5">
              <div className="flex items-center gap-2 text-xs font-bold text-white mb-1">
                <CheckCircle2 size={14} className="text-[#1DB954]" />
                <span>Real-Time Intrusion Monitor</span>
              </div>
              <p className="text-[11px] text-[#B3B3B3]">
                Active · Monitors DevTools inspection, API flood (&gt;25 req/10s), storage tampering &amp; unauthorized iframes.
              </p>
            </div>
          </div>

          {/* Owner Webhook Alert URL (Discord / Telegram) */}
          <form onSubmit={(e) => void handleSaveWebhook(e)} className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="owner-webhook-input"
                className="flex items-center gap-2 text-xs font-bold text-white"
              >
                <Bell size={14} className="text-[#1DB954]" />
                <span>Owner Webhook Alert URL (Optional · Discord / Telegram)</span>
              </label>
              {shieldState.webhookConfigured && (
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#1DB954]">
                  {shieldState.webhookProvider === 'telegram' ? 'Telegram' : 'Discord'} Active
                </span>
              )}
            </div>

            <input
              id="owner-webhook-input"
              type="url"
              value={webhookInput}
              onChange={(e) => setWebhookInput(e.target.value)}
              placeholder="https://discord.com/api/webhooks/... or https://api.telegram.org/bot.../sendMessage?chat_id=..."
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#121212] border border-white/15 focus:border-[#1DB954] text-xs font-mono text-white placeholder-[#6B6B6B] focus:outline-none"
            />

            <p className="text-[11px] text-[#8A8A8A]">
              Stored encrypted in AES-GCM vault. Only official HTTPS Discord webhook or Telegram
              Bot API URLs are permitted.
            </p>

            {statusMessage && (
              <p
                className={`text-xs font-medium ${
                  statusMessage.ok ? 'text-[#1DB954]' : 'text-red-400'
                }`}
              >
                {statusMessage.text}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-full bg-[#1DB954] hover:bg-[#1ED760] text-black text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Encrypted Webhook'}
              </button>

              {shieldState.webhookConfigured && (
                <>
                  <button
                    type="button"
                    disabled={testing}
                    onClick={() => void handleTestAlert()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Send size={12} />
                    <span>{testing ? 'Sending...' : 'Send Test Alert'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleClearWebhook()}
                    className="px-3.5 py-2 rounded-full text-xs font-medium text-[#B3B3B3] hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                  >
                    Remove
                  </button>
                </>
              )}
            </div>
          </form>

          {/* Encrypted Security Audit Log */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-white uppercase tracking-wider">
                Security Audit Log ({shieldState.logs.length})
              </h3>
              {shieldState.logs.length > 0 && (
                <button
                  type="button"
                  onClick={() => void securityMonitor.clearAuditLogs()}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#B3B3B3] hover:text-white cursor-pointer"
                >
                  <Trash2 size={12} />
                  <span>Clear Log</span>
                </button>
              )}
            </div>

            {shieldState.logs.length === 0 ? (
              <div className="bg-[#121212] border border-white/[0.06] rounded-xl p-5 text-center">
                <p className="text-xs text-[#B3B3B3]">
                  No security incidents recorded. All encrypted session signatures verified.
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {shieldState.logs.map((entry) => (
                  <div
                    key={entry.id}
                    className="bg-[#121212] border border-white/[0.08] rounded-lg p-3 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`font-bold text-[11px] ${
                          entry.severity === 'critical' ? 'text-red-400' : 'text-amber-400'
                        }`}
                      >
                        {entry.type}
                      </span>
                      <span className="text-[10px] font-mono text-[#8A8A8A]">
                        {new Date(entry.timestamp).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-[#D4D4D4] leading-snug">{entry.message}</p>
                    <p className="text-[10px] text-[#7A7A7A] truncate">
                      {entry.guestId ? `${entry.guestId} · ` : ''}
                      {entry.deviceInfo}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
