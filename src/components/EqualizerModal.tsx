import React from 'react';
import { RotateCcw, Sliders, X } from 'lucide-react';
import { EqualizerPresetId } from '../types/music';
import { EQ_LABELS, EQ_PRESETS, usePlayer } from '../context/PlayerContext';

const PRESET_KEYS: Array<Exclude<EqualizerPresetId, 'custom'>> = [
  'normal',
  'bass_boost',
  'pop',
  'rock',
  'vocal',
];

export const EqualizerModal: React.FC = () => {
  const {
    isEqualizerOpen,
    setIsEqualizerOpen,
    eqEnabled,
    setEqEnabled,
    eqPreset,
    eqBands,
    applyEqPreset,
    setEqBandGain,
  } = usePlayer();

  if (!isEqualizerOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => setIsEqualizerOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-labelledby="equalizer-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-[#181818] border border-white/10 rounded-2xl shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Sliders size={18} className="text-[#1DB954]" />
            <h2 id="equalizer-title" className="text-base font-bold text-white">
              Equalizer
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setEqEnabled(!eqEnabled)}
              className={`px-3 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                eqEnabled
                  ? 'bg-[#1DB954] text-black'
                  : 'bg-[#282828] text-[#B3B3B3] hover:text-white'
              }`}
            >
              {eqEnabled ? 'On' : 'Bypassed'}
            </button>
            <button
              type="button"
              onClick={() => setIsEqualizerOpen(false)}
              aria-label="Close equalizer"
              className="p-1.5 rounded-full text-[#B3B3B3] hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-6">
          {/* Preset Selector Chips */}
          <div>
            <p className="text-xs font-semibold text-[#B3B3B3] mb-2.5">Sound Presets</p>
            <div className="flex flex-wrap gap-2">
              {PRESET_KEYS.map((key) => {
                const active = eqEnabled && eqPreset === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => applyEqPreset(key)}
                    className={`px-3.5 py-2 rounded-full text-xs font-semibold transition-colors cursor-pointer border ${
                      active
                        ? 'bg-[#1DB954] text-black border-[#1DB954] font-bold'
                        : 'bg-[#242424] text-white border-white/10 hover:bg-[#2E2E2E]'
                    }`}
                  >
                    {EQ_PRESETS[key].label}
                  </button>
                );
              })}
              {eqPreset === 'custom' && eqEnabled && (
                <span className="px-3.5 py-2 text-xs font-semibold text-[#1DB954]">
                  Custom
                </span>
              )}
            </div>
          </div>

          {/* 5-Band BiquadFilterNode Sliders */}
          <div className="bg-[#121212] border border-white/[0.07] rounded-xl p-4">
            <div className="grid grid-cols-5 gap-3">
              {EQ_LABELS.map((label, idx) => {
                const gain = eqBands[idx] || 0;
                const fillPct = ((gain + 12) / 24) * 100;
                return (
                  <div key={label} className="flex flex-col items-center">
                    <span className="text-[11px] font-mono tabular-nums text-white mb-2">
                      {gain > 0 ? `+${gain}` : gain} dB
                    </span>

                    <div className="relative h-36 w-8 flex items-center justify-center">
                      {/* Track Visual */}
                      <div className="w-1.5 h-full bg-white/15 rounded-full overflow-hidden relative">
                        <div
                          className={`absolute bottom-0 inset-x-0 rounded-full transition-all duration-100 ${
                            eqEnabled ? 'bg-[#1DB954]' : 'bg-white/30'
                          }`}
                          style={{ height: `${fillPct}%` }}
                        />
                      </div>
                      {/* Rotated Range Input for smooth vertical drag */}
                      <input
                        type="range"
                        min={-12}
                        max={12}
                        step={1}
                        value={gain}
                        onChange={(e) => setEqBandGain(idx, Number(e.target.value))}
                        aria-label={`${label} gain`}
                        className="absolute w-36 h-8 -rotate-90 opacity-0 cursor-pointer"
                      />
                    </div>

                    <span className="text-[11px] font-mono text-[#B3B3B3] mt-2">{label}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Footer Reset */}
          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px] text-[#B3B3B3]">
              Direct hardware audio output (zero software resampling)
            </span>
            <button
              type="button"
              onClick={() => applyEqPreset('normal')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              <RotateCcw size={13} />
              <span>Reset Flat</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
