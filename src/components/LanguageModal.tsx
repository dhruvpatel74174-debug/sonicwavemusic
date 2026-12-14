import React, { useEffect, useState } from 'react';
import { Check, Languages } from 'lucide-react';
import { ALL_MUSIC_LANGUAGES, MusicLanguage } from '../types/music';
import { useGuest } from '../context/GuestContext';

export const LanguageModal: React.FC = () => {
  const { guest, showLanguageModal, saveLanguages, skipLanguages } = useGuest();
  const [selected, setSelected] = useState<MusicLanguage[]>(guest?.languages || []);

  useEffect(() => {
    if (showLanguageModal) {
      setSelected(guest?.languages || []);
    }
  }, [showLanguageModal, guest?.guestId]);

  if (!showLanguageModal || !guest) return null;

  const toggleLanguage = (lang: MusicLanguage) => {
    setSelected((prev) =>
      prev.includes(lang) ? prev.filter((item) => item !== lang) : [...prev, lang]
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="language-modal-title"
    >
      <div className="w-full max-w-lg bg-[#181818] border border-white/10 rounded-2xl shadow-2xl overflow-hidden">
        <div
          className="px-6 pt-6 pb-5 border-b border-white/10"
          style={{
            background:
              'linear-gradient(180deg, rgba(29, 185, 84, 0.16) 0%, rgba(24, 24, 24, 0) 100%)',
          }}
        >
          <div className="flex items-center gap-2.5 text-[#1DB954] text-xs font-semibold mb-2">
            <Languages size={16} />
            <span className="font-mono">{guest.guestId}</span>
          </div>
          <h2 id="language-modal-title" className="text-2xl font-bold text-white tracking-tight">
            Select Your Music Languages
          </h2>
          <p className="text-sm text-[#B3B3B3] mt-1.5">
            Pick one or more languages to personalize your Home feed. You can change these anytime.
          </p>
        </div>

        <div className="p-6">
          <div className="flex flex-wrap gap-2.5 mb-7">
            {ALL_MUSIC_LANGUAGES.map((lang) => {
              const isSelected = selected.includes(lang);
              return (
                <button
                  key={lang}
                  type="button"
                  onClick={() => toggleLanguage(lang)}
                  className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-sm font-medium transition-all duration-150 cursor-pointer border whitespace-nowrap ${
                    isSelected
                      ? 'bg-[#1DB954] text-black border-[#1DB954] font-semibold'
                      : 'bg-[#242424] text-white border-white/10 hover:bg-[#2E2E2E] hover:border-white/25'
                  }`}
                >
                  {isSelected && <Check size={15} strokeWidth={2.6} />}
                  <span>{lang}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col-reverse sm:flex-row items-center justify-between gap-3 pt-2 border-t border-white/10">
            <button
              type="button"
              onClick={skipLanguages}
              className="w-full sm:w-auto px-5 py-2.5 rounded-full text-sm font-semibold text-[#B3B3B3] hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
            >
              Skip
            </button>
            <button
              type="button"
              onClick={() => saveLanguages(selected)}
              className="w-full sm:w-auto px-7 py-2.5 rounded-full bg-[#1DB954] hover:bg-[#1ED760] active:scale-[0.98] text-black text-sm font-bold transition-all cursor-pointer"
            >
              Save &amp; Continue{selected.length > 0 ? ` (${selected.length})` : ''}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
