import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Languages,
  LogOut,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useGuest } from '../context/GuestContext';
import { usePlayer } from '../context/PlayerContext';
import { fetchPredictiveSuggestions } from '../services/saavnApi';
import { ArtistRef, PredictiveSuggestion } from '../types/music';
import { saveRecentSearch } from '../utils/recentSearches';
import { BrandMark } from './MediaArtwork';
import { PredictiveSuggestionsDropdown } from './PredictiveSuggestionsDropdown';
import { PWAInstallButton } from './PWAInstallButton';

interface TopHeaderProps {
  canGoBack: boolean;
  canGoForward: boolean;
  onBack: () => void;
  onForward: () => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onFocusSearch: () => void;
  onSelectArtist: (artist: ArtistRef) => void;
  onGoHome: () => void;
  onOpenSecuritySettings: () => void;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  canGoBack,
  canGoForward,
  onBack,
  onForward,
  searchQuery,
  onSearchChange,
  onFocusSearch,
  onSelectArtist,
  onGoHome,
  onOpenSecuritySettings,
}) => {
  const {
    guest,
    savedGuestIds,
    createAndLoginGuest,
    switchGuest,
    signOutToWelcome,
    permanentlyDeleteActiveGuest,
    setShowLanguageModal,
  } = useGuest();
  const { playTrack, stopPlayback, showToast } = usePlayer();

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Desktop live predictive autocomplete state
  const [searchSuggestOpen, setSearchSuggestOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<PredictiveSuggestion[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const searchWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!dropdownOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [dropdownOpen]);

  useEffect(() => {
    if (!searchSuggestOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setSearchSuggestOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [searchSuggestOpen]);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!searchSuggestOpen || trimmed.length < 2) {
      if (trimmed.length < 2) {
        setSuggestions([]);
        setLoadingSuggestions(false);
      }
      return;
    }

    let cancelled = false;
    setLoadingSuggestions(true);

    const timer = window.setTimeout(async () => {
      try {
        const res = await fetchPredictiveSuggestions(trimmed);
        if (!cancelled) setSuggestions(res);
      } catch {
        if (!cancelled) setSuggestions([]);
      } finally {
        if (!cancelled) setLoadingSuggestions(false);
      }
    }, 200);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, searchSuggestOpen]);

  if (!guest) return null;

  const otherGuestIds = savedGuestIds.filter((gid) => gid !== guest.guestId);

  const handleCopyGuestId = async () => {
    try {
      await navigator.clipboard.writeText(guest.guestId);
      setCopiedId(true);
      showToast(`Copied ${guest.guestId}`);
      window.setTimeout(() => setCopiedId(false), 2000);
    } catch {
      showToast(`Active ID: ${guest.guestId}`);
    }
  };

  const handleSwitchGuest = (gid: string) => {
    setDropdownOpen(false);
    if (gid === guest.guestId) return;
    stopPlayback();
    switchGuest(gid);
    showToast(`Switched to ${gid}`);
  };

  const handleCreateNewGuest = () => {
    setDropdownOpen(false);
    stopPlayback();
    createAndLoginGuest();
  };

  const handleSignOut = () => {
    setDropdownOpen(false);
    stopPlayback();
    signOutToWelcome();
  };

  const handleConfirmPermanentWipe = async () => {
    setIsDeleting(true);
    try {
      stopPlayback();
      await permanentlyDeleteActiveGuest();
      setDeleteConfirmOpen(false);
      setDropdownOpen(false);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSelectSuggestion = (item: PredictiveSuggestion) => {
    setSearchSuggestOpen(false);
    saveRecentSearch(item.title, guest.guestId);
    if (item.type === 'artist' && item.artist) {
      onSearchChange(item.artist.name);
      onSelectArtist(item.artist);
      return;
    }
    if (item.type === 'song' && item.track) {
      onFocusSearch();
      onSearchChange(item.queryText);
      playTrack(item.track, [item.track]);
      return;
    }
    onFocusSearch();
    onSearchChange(item.queryText);
  };

  const handleFillQuery = (text: string) => {
    setSearchSuggestOpen(false);
    saveRecentSearch(text, guest.guestId);
    onFocusSearch();
    onSearchChange(text);
  };

  return (
    <>
      <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 bg-[#121212]/96 border-b border-white/[0.06]">
        {/* Left: Mobile Brand + Desktop History Controls */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onGoHome}
            className="md:hidden flex items-center gap-2 cursor-pointer"
          >
            <BrandMark size={28} />
            <span className="text-base font-extrabold tracking-tight text-white font-[var(--font-display)]">
              SonicWave
            </span>
          </button>

          <div className="hidden md:flex items-center gap-2">
            <button
              type="button"
              disabled={!canGoBack}
              onClick={onBack}
              aria-label="Go back"
              className="w-8 h-8 rounded-full bg-black/70 hover:bg-black disabled:opacity-35 disabled:cursor-not-allowed text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <ChevronLeft size={18} />
            </button>
            <button
              type="button"
              disabled={!canGoForward}
              onClick={onForward}
              aria-label="Go forward"
              className="w-8 h-8 rounded-full bg-black/70 hover:bg-black disabled:opacity-35 disabled:cursor-not-allowed text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>

        {/* Center: Desktop Search Bar with Live Predictive Autocomplete */}
        <div className="hidden md:flex flex-1 max-w-md" ref={searchWrapRef}>
          <div className="relative w-full">
            <Search
              size={17}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#B3B3B3] pointer-events-none"
            />
            <input
              type="search"
              value={searchQuery}
              onFocus={() => {
                onFocusSearch();
                setSearchSuggestOpen(true);
              }}
              onChange={(e) => {
                onFocusSearch();
                onSearchChange(e.target.value);
                setSearchSuggestOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  setSearchSuggestOpen(false);
                  if (searchQuery.trim().length >= 2) {
                    saveRecentSearch(searchQuery.trim(), guest.guestId);
                  }
                } else if (e.key === 'Escape') {
                  setSearchSuggestOpen(false);
                }
              }}
              placeholder="Search songs, artists, albums (e.g. Veezha Veera, Hukum Hindi)..."
              className="w-full pl-10 pr-9 py-2.5 rounded-full bg-[#242424] hover:bg-[#2A2A2A] focus:bg-[#2A2A2A] text-sm text-white placeholder-[#B3B3B3] border border-transparent focus:border-white/25 focus:outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  onSearchChange('');
                  setSuggestions([]);
                  setSearchSuggestOpen(false);
                }}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#B3B3B3] hover:text-white cursor-pointer"
              >
                <X size={15} />
              </button>
            )}

            {searchSuggestOpen && searchQuery.trim().length >= 2 && (
              <PredictiveSuggestionsDropdown
                query={searchQuery}
                suggestions={suggestions}
                loading={loadingSuggestions}
                onSelectSuggestion={handleSelectSuggestion}
                onFillQuery={handleFillQuery}
              />
            )}
          </div>
        </div>

        {/* Right: In-App PWA Install Button + Multi-Guest Account Pill Menu */}
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton />
          <div className="relative" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => setDropdownOpen((prev) => !prev)}
              aria-expanded={dropdownOpen}
              aria-haspopup="menu"
              className="inline-flex items-center gap-2 pl-1.5 pr-3 py-1.5 rounded-full bg-black/80 hover:bg-[#282828] active:scale-95 border border-white/15 transition-all cursor-pointer"
            >
              <span className="w-6 h-6 rounded-full bg-[#1DB954] text-black text-xs font-extrabold flex items-center justify-center">
                G
              </span>
              <span className="text-xs font-mono font-semibold text-white whitespace-nowrap">
                {guest.guestId}
              </span>
              <ChevronDown
                size={14}
                className={`text-[#B3B3B3] transition-transform duration-150 ${
                  dropdownOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {dropdownOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full mt-2 w-72 sm:w-80 bg-[#222222] border border-white/12 rounded-xl shadow-2xl shadow-black/80 py-2 z-50 overflow-hidden"
              >
                {/* a) Active Account Badge + Quick Copy Guest ID */}
                <div className="px-4 py-3 border-b border-white/10 bg-white/[0.02]">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#1DB954]">
                      <span className="w-2 h-2 rounded-full bg-[#1DB954]" />
                      Active Account
                    </span>
                    <span className="text-[10px] text-[#8A8A8A] font-mono">AES-256 Vault</span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-mono font-bold text-white truncate">
                      {guest.guestId}
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleCopyGuestId()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white/[0.09] hover:bg-white/[0.16] text-[11px] font-semibold text-white transition-colors cursor-pointer shrink-0"
                    >
                      {copiedId ? (
                        <>
                          <Check size={12} className="text-[#1DB954]" />
                          <span className="text-[#1DB954]">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy size={12} />
                          <span>Copy Guest ID</span>
                        </>
                      )}
                    </button>
                  </div>

                  <p className="text-[11px] text-[#B3B3B3] mt-1.5 truncate">
                    {guest.likedSongs.length} liked · {guest.playlists.length} playlists ·{' '}
                    {guest.languages.length > 0 ? guest.languages.slice(0, 3).join(', ') : 'All languages'}
                  </p>
                </div>

                {/* b) Switch Account List */}
                <div className="py-1.5 border-b border-white/10">
                  <div className="px-4 py-1 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#B3B3B3]">
                      <Users size={12} />
                      <span>Switch Account</span>
                    </span>
                    <span className="text-[10px] font-mono text-[#8A8A8A]">
                      {savedGuestIds.length} on device
                    </span>
                  </div>

                  {otherGuestIds.length > 0 ? (
                    <div className="max-h-36 overflow-y-auto px-1.5">
                      {otherGuestIds.map((gid) => (
                        <button
                          key={gid}
                          type="button"
                          onClick={() => handleSwitchGuest(gid)}
                          className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-mono text-[#E5E5E5] hover:text-white hover:bg-white/10 text-left transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-5 h-5 rounded-full bg-white/15 text-[10px] font-sans font-bold text-white flex items-center justify-center shrink-0">
                              G
                            </span>
                            <span className="truncate">{gid}</span>
                          </div>
                          <span className="text-[10px] font-sans font-semibold text-[#1DB954] shrink-0">
                            Switch
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="px-4 py-1.5 text-[11px] text-[#8A8A8A]">
                      No other Guest profiles yet. Create another below.
                    </p>
                  )}
                </div>

                {/* c) Create New Guest ID + Preferences & Security */}
                <div className="py-1 border-b border-white/10">
                  <button
                    type="button"
                    onClick={handleCreateNewGuest}
                    className="w-full flex items-center gap-2.5 px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/10 text-left cursor-pointer"
                  >
                    <UserPlus size={15} className="text-[#1DB954]" />
                    <span>+ Create New Guest ID</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setDropdownOpen(false);
                      setShowLanguageModal(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-4 py-2.5 text-xs font-medium text-[#E5E5E5] hover:text-white hover:bg-white/10 text-left cursor-pointer"
                  >
                    <Languages size={15} className="text-[#B3B3B3]" />
                    <span>Music Languages</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setDropdownOpen(false);
                      onOpenSecuritySettings();
                    }}
                    className="w-full flex items-center gap-2.5 px-4 py-2.5 text-xs font-medium text-[#E5E5E5] hover:text-white hover:bg-white/10 text-left cursor-pointer"
                  >
                    <ShieldCheck size={15} className="text-[#1DB954]" />
                    <span>Security Shield &amp; Alerts</span>
                  </button>
                </div>

                {/* d) Sign Out & e) Permanent Account Wipe */}
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="w-full flex items-center gap-2.5 px-4 py-2.5 text-xs font-medium text-[#D4D4D4] hover:text-white hover:bg-white/10 text-left cursor-pointer"
                  >
                    <LogOut size={15} />
                    <span>Log Out of Current ID</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setDropdownOpen(false);
                      setDeleteConfirmOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-4 py-2.5 text-xs font-semibold text-red-400 hover:text-red-300 hover:bg-red-500/10 text-left cursor-pointer"
                  >
                    <Trash2 size={15} />
                    <span>Log Out &amp; Delete Account Data</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Permanent Account Wipe Confirmation Modal */}
      {deleteConfirmOpen && (
        <div
          className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-guest-title"
        >
          <div className="w-full max-w-md bg-[#181818] border border-white/12 rounded-2xl p-6 shadow-2xl">
            <div className="flex items-start gap-3.5 mb-4">
              <div className="w-10 h-10 rounded-full bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400 shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h2 id="delete-guest-title" className="text-lg font-bold text-white">
                  Delete Account Data?
                </h2>
                <p className="text-xs font-mono text-[#1DB954] mt-0.5">{guest.guestId}</p>
              </div>
            </div>

            <p className="text-sm text-[#CCCCCC] leading-relaxed mb-6">
              Delete all playlists, liked songs, and history for this Guest ID? This permanently
              erases its encrypted storage from this browser and offline IndexedDB audio cache and
              logs you out immediately.
            </p>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeleteConfirmOpen(false)}
                className="px-4 py-2.5 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold text-white transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => void handleConfirmPermanentWipe()}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-red-600 hover:bg-red-500 text-xs font-bold text-white transition-colors cursor-pointer disabled:opacity-50"
              >
                <Trash2 size={14} />
                <span>{isDeleting ? 'Erasing Data...' : 'Delete Permanently & Log Out'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
