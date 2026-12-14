import React, { useEffect } from 'react';
import { Lock, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import { SecurityAuditEvent, securityMonitor } from '../services/securityMonitor';
import { useGuest } from '../context/GuestContext';
import { usePlayer } from '../context/PlayerContext';

interface SecurityShieldOverlayProps {
  incident: SecurityAuditEvent | null;
}

const EVENT_LABELS: Record<SecurityAuditEvent['type'], string> = {
  DEVTOOLS_INSPECTION: 'DevTools / Debugger Inspection',
  SHORTCUT_BLOCKED: 'Source Inspection Shortcut Blocked',
  API_RATE_LIMIT: 'Automated Scraping / API Flood',
  STORAGE_TAMPERING: 'Encrypted Storage Signature Tampering',
  UNAUTHORIZED_IFRAME: 'Unauthorized Frame Embedding',
};

export const SecurityShieldOverlay: React.FC<SecurityShieldOverlayProps> = ({ incident }) => {
  const { permanentlyDeleteActiveGuest, guest } = useGuest();
  const { stopPlayback } = usePlayer();

  // Immediately freeze/pause active media playback whenever Security Shield triggers
  useEffect(() => {
    stopPlayback();
  }, [stopPlayback]);

  if (!incident) return null;

  const isStorageTamper = incident.type === 'STORAGE_TAMPERING';

  const handleResetTamperedProfile = async () => {
    await permanentlyDeleteActiveGuest();
    securityMonitor.dismissShieldLock();
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-[#060606]/95 backdrop-blur-xl flex items-center justify-center p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="security-shield-heading"
    >
      <div className="w-full max-w-lg bg-[#141414] border border-red-500/35 rounded-2xl p-6 sm:p-7 shadow-2xl shadow-red-950/50">
        <div className="flex items-start gap-4 mb-5">
          <div className="w-12 h-12 rounded-xl bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400 shrink-0">
            <ShieldAlert size={26} />
          </div>
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-red-400">
              <Lock size={12} />
              <span>Sensitive Actions Frozen</span>
            </span>
            <h1
              id="security-shield-heading"
              className="text-lg sm:text-xl font-extrabold text-white leading-snug mt-1"
            >
              Security Shield Triggered: Unauthorized Inspection / Tampering Blocked
            </h1>
          </div>
        </div>

        <div className="bg-black/60 border border-white/10 rounded-xl p-4 space-y-2.5 text-xs mb-6">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#8A8A8A]">Event Type</span>
            <span className="font-semibold text-red-300 text-right">
              {EVENT_LABELS[incident.type]}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#8A8A8A]">Timestamp</span>
            <span className="font-mono text-white">
              {new Date(incident.timestamp).toLocaleString()}
            </span>
          </div>
          {incident.guestId && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#8A8A8A]">Session ID</span>
              <span className="font-mono text-[#1DB954]">{incident.guestId}</span>
            </div>
          )}
          <div className="pt-2 border-t border-white/10">
            <p className="text-[#CCCCCC] leading-relaxed">{incident.message}</p>
            <p className="text-[11px] text-[#7A7A7A] mt-1.5 truncate">{incident.deviceInfo}</p>
          </div>
        </div>

        <p className="text-xs text-[#A3A3A3] leading-relaxed mb-5">
          This event has been recorded in the encrypted Security Audit Log. Close any inspection
          tools or restore untampered session storage before resuming.
        </p>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
          {isStorageTamper && guest && (
            <button
              type="button"
              onClick={() => void handleResetTamperedProfile()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-red-600/20 hover:bg-red-600/30 border border-red-500/40 text-xs font-semibold text-red-300 transition-colors cursor-pointer"
            >
              <Trash2 size={14} />
              <span>Wipe Tampered Profile</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => securityMonitor.dismissShieldLock()}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-[#1DB954] hover:bg-[#1ED760] text-xs font-bold text-black transition-colors cursor-pointer"
          >
            <RefreshCw size={14} />
            <span>Re-verify Session &amp; Resume</span>
          </button>
        </div>
      </div>
    </div>
  );
};
