import React from 'react';
import { ArrowRight, Disc3, Globe2, Headphones, UserCheck } from 'lucide-react';
import { useGuest } from '../context/GuestContext';
import { BrandMark } from './MediaArtwork';

export const WelcomeScreen: React.FC = () => {
  const { createAndLoginGuest, switchGuest, savedGuestIds } = useGuest();

  return (
    <div className="min-h-screen w-full bg-[#000000] text-white flex flex-col relative overflow-hidden">
      {/* Subtle studio top ambient gradient */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[520px]"
        style={{
          background:
            'radial-gradient(ellipse 75% 65% at 50% -10%, rgba(29, 185, 84, 0.22) 0%, rgba(18, 18, 18, 0.4) 55%, rgba(0, 0, 0, 0) 100%)',
        }}
      />

      {/* Minimal Top Bar */}
      <header className="relative z-10 w-full max-w-6xl mx-auto px-6 py-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <BrandMark size={34} />
          <span className="text-xl font-bold tracking-tight font-[var(--font-display)]">
            SonicWave
          </span>
        </div>
        <span className="text-xs text-[#B3B3B3] hidden sm:inline">
          No signup required · Encrypted private session
        </span>
      </header>

      {/* Main Centered Hero */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-6 py-10">
        <div className="w-full max-w-2xl text-center">
          <h1 className="text-4xl sm:text-5xl md:text-6xl font-extrabold tracking-tight leading-[1.08] text-white mb-5">
            Global &amp; Indian music, ready in one click.
          </h1>
          <p className="text-base sm:text-lg text-[#B3B3B3] max-w-xl mx-auto leading-relaxed mb-9">
            Stream full tracks across Hindi, Punjabi, English, Tamil, Telugu, K-Pop, and more.
            Your likes, custom playlists, followed artists, and MP3 uploads stay isolated to your
            unique Guest ID.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 mb-12">
            <button
              type="button"
              onClick={createAndLoginGuest}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 bg-[#1DB954] hover:bg-[#1ED760] active:scale-[0.98] text-black font-bold text-base px-8 py-4 rounded-full transition-all duration-150 shadow-xl shadow-[#1DB954]/20 cursor-pointer whitespace-nowrap"
            >
              <span>Continue as Guest</span>
              <ArrowRight size={19} strokeWidth={2.4} />
            </button>
          </div>

          {/* Resume Previous Guest Sessions if present */}
          {savedGuestIds.length > 0 && (
            <div className="mb-12 bg-[#121212] border border-white/10 rounded-xl p-5 max-w-lg mx-auto text-left">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#B3B3B3] mb-3">
                <div className="flex items-center gap-2">
                  <UserCheck size={14} className="text-[#1DB954]" />
                  <span>Resume a saved Guest profile</span>
                </div>
                <span className="text-[11px] font-mono text-[#7A7A7A]">
                  {savedGuestIds.length} saved
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {savedGuestIds.slice(0, 8).map((gid) => (
                  <button
                    key={gid}
                    type="button"
                    onClick={() => switchGuest(gid)}
                    className="px-3.5 py-2 rounded-lg bg-[#181818] hover:bg-[#282828] border border-white/10 text-xs font-mono text-white transition-colors cursor-pointer"
                  >
                    {gid}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Clean 3-column capability strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-left border-t border-white/10 pt-8">
            <div className="p-4 rounded-lg bg-[#121212]">
              <Globe2 size={18} className="text-[#1DB954] mb-2.5" />
              <h2 className="text-sm font-semibold text-white mb-1">11 Music Languages</h2>
              <p className="text-xs text-[#B3B3B3] leading-relaxed">
                Tailor your home feed across Bollywood, Punjabi, Global Pop, Tamil, Telugu, and K-Pop.
              </p>
            </div>
            <div className="p-4 rounded-lg bg-[#121212]">
              <Disc3 size={18} className="text-[#1DB954] mb-2.5" />
              <h2 className="text-sm font-semibold text-white mb-1">Original Release Search</h2>
              <p className="text-xs text-[#B3B3B3] leading-relaxed">
                Exact-match ranking prioritizes official studio versions and full artist discographies.
              </p>
            </div>
            <div className="p-4 rounded-lg bg-[#121212]">
              <Headphones size={18} className="text-[#1DB954] mb-2.5" />
              <h2 className="text-sm font-semibold text-white mb-1">Import &amp; Local MP3s</h2>
              <p className="text-xs text-[#B3B3B3] leading-relaxed">
                Import playlists or drop your own MP3 files into your isolated Guest library.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
