import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';

export const ToastBanner: React.FC = () => {
  const { toastMessage } = usePlayer();

  if (!toastMessage) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-32 md:bottom-24 left-1/2 -translate-x-1/2 z-[80] pointer-events-none px-4"
    >
      <div className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#282828] border border-white/15 text-xs sm:text-sm font-semibold text-white shadow-2xl shadow-black/70 whitespace-nowrap">
        <CheckCircle2 size={15} className="text-[#1DB954] shrink-0" />
        <span>{toastMessage}</span>
      </div>
    </div>
  );
};
