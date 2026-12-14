import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlbumSummary,
  AppView,
  ArtistRef,
  CategorySection,
  Track,
  UserPlaylist,
} from './types/music';
import { GuestProvider, useGuest } from './context/GuestContext';
import { PlayerProvider, usePlayer } from './context/PlayerContext';
import { WelcomeScreen } from './components/WelcomeScreen';
import { LanguageModal } from './components/LanguageModal';
import { AddToPlaylistModal, CreatePlaylistModal } from './components/PlaylistModals';
import { Sidebar } from './components/Sidebar';
import { TopHeader } from './components/TopHeader';
import { PlayerBar } from './components/PlayerBar';
import { NowPlayingOverlay } from './components/NowPlayingOverlay';
import { QueueDrawer } from './components/QueueDrawer';
import { EqualizerModal } from './components/EqualizerModal';
import { SecurityShieldOverlay } from './components/SecurityShieldOverlay';
import { SecuritySettingsModal } from './components/SecuritySettingsModal';
import { ToastBanner } from './components/ToastBanner';
import { OfflineIndicator } from './components/PWAInstallButton';
import { SecurityShieldState, securityMonitor } from './services/securityMonitor';
import { HomeView } from './views/HomeView';
import { SearchView } from './views/SearchView';
import { CategoryView } from './views/CategoryView';
import { ArtistView } from './views/ArtistView';
import { AlbumView } from './views/AlbumView';
import { LibraryView } from './views/LibraryView';
import { PlaylistDetailView } from './views/PlaylistDetailView';
import { ImportPlaylistView } from './views/ImportPlaylistView';
import { UploadMp3View } from './views/UploadMp3View';

const SonicWaveShell: React.FC = () => {
  const { guest, isHydratingGuest } = useGuest();
  const { currentTrack, isNowPlayingOpen, setIsNowPlayingOpen, isQueueDrawerOpen, setIsQueueDrawerOpen, isEqualizerOpen, setIsEqualizerOpen } = usePlayer();

  const [navState, setNavState] = useState<{ stack: AppView[]; index: number }>({
    stack: [{ type: 'home' }],
    index: 0,
  });
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createInitialTrack, setCreateInitialTrack] = useState<Track | null>(null);
  const [addToPlaylistTrack, setAddToPlaylistTrack] = useState<Track | null>(null);
  const [securityModalOpen, setSecurityModalOpen] = useState(false);
  const [shieldState, setShieldState] = useState<SecurityShieldState>(() =>
    securityMonitor.getState()
  );

  const mainScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // disabled
    const unsub = securityMonitor.subscribe(setShieldState);
    return () => {
      unsub();
    };
  }, []);

  const currentView = navState.stack[navState.index] || { type: 'home' };

  const navigate = useCallback((view: AppView) => {
    setNavState((prev) => {
      const sliced = prev.stack.slice(0, prev.index + 1);
      const top = sliced[sliced.length - 1];
      if (top && top.type === view.type && JSON.stringify(top) === JSON.stringify(view)) {
        return prev;
      }
      return {
        stack: [...sliced, view],
        index: sliced.length,
      };
    });
  }, []);

  // Scroll main view back to top on view change
  useEffect(() => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [navState.index, navState.stack]);

  // Reset navigation cleanly if Guest ID switches
  useEffect(() => {
    setNavState({ stack: [{ type: 'home' }], index: 0 });
    setSearchQuery('');
  }, [guest?.guestId]);

  const canGoBack = navState.index > 0; useEffect(function(){if(isQueueDrawerOpen||isNowPlayingOpen||isEqualizerOpen||createModalOpen||addToPlaylistTrack||securityModalOpen||navState.index>0)try{window.history.pushState({ps:Date.now()},'');window.history.pushState({ps:Date.now()+1},'')}catch(e){}},[isQueueDrawerOpen,isNowPlayingOpen,isEqualizerOpen,createModalOpen,addToPlaylistTrack,securityModalOpen,navState.index]); useEffect(function(){function fn(){if(isQueueDrawerOpen)return setIsQueueDrawerOpen(false);if(isEqualizerOpen)return setIsEqualizerOpen(false);if(createModalOpen)return setCreateModalOpen(false);if(addToPlaylistTrack)return setAddToPlaylistTrack(null);if(securityModalOpen)return setSecurityModalOpen(false);if(isNowPlayingOpen)return setIsNowPlayingOpen(false);setNavState(function(p){return p.index>0?{stack:p.stack,index:p.index-1}:p})}window.addEventListener('popstate',fn);return function(){window.removeEventListener('popstate',fn)}},[isQueueDrawerOpen,isNowPlayingOpen,isEqualizerOpen,createModalOpen,addToPlaylistTrack,securityModalOpen]);
  const canGoForward = navState.index < navState.stack.length - 1;

  const goBack = useCallback(() => {
    setNavState((prev) => ({
      ...prev,
      index: prev.index > 0 ? prev.index - 1 : 0,
    }));
  }, []);

  const goForward = useCallback(() => {
    setNavState((prev) => ({
      ...prev,
      index: prev.index < prev.stack.length - 1 ? prev.index + 1 : prev.index,
    }));
  }, []);

  const handleSelectArtist = useCallback(
    (artist: ArtistRef) => {
      navigate({
        type: 'artist',
        artistId: artist.id,
        artistName: artist.name,
        artistImage: artist.image,
      });
    },
    [navigate]
  );

  const handleSelectAlbum = useCallback(
    (album: AlbumSummary) => {
      navigate({
        type: 'album',
        albumId: album.id,
        albumName: album.name,
        albumImage: album.image,
      });
    },
    [navigate]
  );

  const handleOpenCategory = useCallback(
    (section: CategorySection) => {
      navigate({
        type: 'category',
        categoryId: section.id,
        title: section.title,
        subtitle: section.subtitle,
        query: section.query,
        accentColor: section.accentColor,
        initialTracks: section.tracks,
      });
    },
    [navigate]
  );

  if (isHydratingGuest) {
    return (
      <div className="min-h-screen w-full bg-[#000000] text-white flex items-center justify-center">
        <div className="w-7 h-7 rounded-full border-2 border-white/15 border-t-[#1DB954] animate-spin" />
        {shieldState.locked && <SecurityShieldOverlay incident={shieldState.activeIncident} />}
      </div>
    );
  }

  if (!guest) {
    return (
      <>
        <WelcomeScreen />
        {shieldState.locked && <SecurityShieldOverlay incident={shieldState.activeIncident} />}
      </>
    );
  }

  return (
    <div className="h-screen w-screen bg-[#000000] text-white flex flex-col overflow-hidden">
      {/* Main Horizontal Workspace: Fixed Sidebar + Scrollable Canvas */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <Sidebar
          currentView={currentView}
          onNavigate={navigate}
          onOpenCreatePlaylist={() => {
            setCreateInitialTrack(null);
            setCreateModalOpen(true);
          }}
        />

        <div
          ref={mainScrollRef}
          className={`flex-1 min-w-0 bg-[#121212] overflow-y-auto overflow-x-hidden smooth-scroll-surface md:rounded-tl-lg ${
            currentTrack ? 'pb-36 md:pb-6' : 'pb-20 md:pb-6'
          }`}
        >
          <TopHeader
            canGoBack={canGoBack}
            canGoForward={canGoForward}
            onBack={goBack}
            onForward={goForward}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            onFocusSearch={() => {
              if (currentView.type !== 'search') {
                navigate({ type: 'search' });
              }
            }}
            onSelectArtist={handleSelectArtist}
            onGoHome={() => navigate({ type: 'home' })}
            onOpenSecuritySettings={() => setSecurityModalOpen(true)}
          />

          <main
            key={`${currentView.type}-${navState.index}`}
            className="animate-view-enter"
          >
            {currentView.type === 'home' && (
              <HomeView
                onSelectArtist={handleSelectArtist}
                onSelectAlbum={handleSelectAlbum}
                onOpenCategory={handleOpenCategory}
                onOpenLiked={() => navigate({ type: 'liked' })}
                onOpenDownloads={() => navigate({ type: 'library', tab: 'downloads' })}
                onOpenPlaylist={(playlistId) => navigate({ type: 'playlist', playlistId })}
              />
            )}

            {currentView.type === 'search' && (
              <SearchView
                query={searchQuery}
                onQueryChange={setSearchQuery}
                onSelectArtist={handleSelectArtist}
                onSelectAlbum={handleSelectAlbum}
                onOpenCategory={handleOpenCategory}
                onRequestAddToPlaylist={setAddToPlaylistTrack}
              />
            )}

            {currentView.type === 'category' && (
              <CategoryView
                title={currentView.title}
                subtitle={currentView.subtitle}
                query={currentView.query}
                accentColor={currentView.accentColor}
                initialTracks={currentView.initialTracks}
                onBack={goBack}
                onSelectArtist={handleSelectArtist}
                onRequestAddToPlaylist={setAddToPlaylistTrack}
              />
            )}

            {currentView.type === 'artist' && (
              <ArtistView
                artistId={currentView.artistId}
                artistName={currentView.artistName}
                artistImage={currentView.artistImage}
                onBack={goBack}
                onSelectArtist={handleSelectArtist}
                onSelectAlbum={handleSelectAlbum}
                onRequestAddToPlaylist={setAddToPlaylistTrack}
              />
            )}

            {currentView.type === 'album' && (
              <AlbumView
                albumId={currentView.albumId}
                albumName={currentView.albumName}
                albumImage={currentView.albumImage}
                onBack={goBack}
                onSelectArtist={handleSelectArtist}
                onRequestAddToPlaylist={setAddToPlaylistTrack}
              />
            )}

            {currentView.type === 'library' && (
              <LibraryView
                initialTab={currentView.tab}
                onSelectArtist={handleSelectArtist}
                onOpenLiked={() => navigate({ type: 'liked' })}
                onOpenPlaylist={(playlistId) => navigate({ type: 'playlist', playlistId })}
                onOpenCreatePlaylist={() => {
                  setCreateInitialTrack(null);
                  setCreateModalOpen(true);
                }}
                onOpenImport={() => navigate({ type: 'import' })}
                onOpenUpload={() => navigate({ type: 'upload' })}
                onRequestAddToPlaylist={setAddToPlaylistTrack}
              />
            )}

            {currentView.type === 'liked' && (
              <PlaylistDetailView
                mode="liked"
                onBack={goBack}
                onSelectArtist={handleSelectArtist}
                onRequestAddToPlaylist={setAddToPlaylistTrack}
              />
            )}

            {currentView.type === 'playlist' && (
              <PlaylistDetailView
                mode="playlist"
                playlistId={currentView.playlistId}
                onBack={goBack}
                onSelectArtist={handleSelectArtist}
                onRequestAddToPlaylist={setAddToPlaylistTrack}
                onDeleted={() => navigate({ type: 'library', tab: 'playlists' })}
              />
            )}

            {currentView.type === 'import' && (
              <ImportPlaylistView
                onPlaylistCreated={(playlist: UserPlaylist) =>
                  navigate({ type: 'playlist', playlistId: playlist.id })
                }
                onSelectArtist={handleSelectArtist}
                onRequestAddToPlaylist={setAddToPlaylistTrack}
              />
            )}

            {currentView.type === 'upload' && (
              <UploadMp3View
                onSelectArtist={handleSelectArtist}
                onRequestAddToPlaylist={setAddToPlaylistTrack}
              />
            )}
          </main>
        </div>
      </div>

      {/* Persistent Desktop Player Bar + Mobile Mini-Player & Bottom Nav */}
      <PlayerBar
        currentView={currentView}
        onNavigate={navigate}
        onSelectArtist={handleSelectArtist}
        onRequestAddToPlaylist={setAddToPlaylistTrack}
      />

      {/* Full-Screen Now Playing & Lyrics Overlay */}
      <NowPlayingOverlay
        onSelectArtist={handleSelectArtist}
        onRequestAddToPlaylist={setAddToPlaylistTrack}
      />

      {/* 3-Section Queue Drawer (Now Playing / Next in Queue / Next Up) */}
      <QueueDrawer onSelectArtist={handleSelectArtist} />

      {/* 5-Band Web Audio Equalizer Modal */}
      <EqualizerModal />

      {/* Toast Notifications & Offline Indicator */}
      <ToastBanner />
      <OfflineIndicator />

      {/* Onboarding / Preferences Language Modal */}
      <LanguageModal />

      {/* Playlist Creation & Add Track Modals */}
      <CreatePlaylistModal
        open={createModalOpen}
        onClose={() => {
          setCreateModalOpen(false);
          setCreateInitialTrack(null);
        }}
        initialTrack={createInitialTrack}
        onCreated={(pl) => navigate({ type: 'playlist', playlistId: pl.id })}
      />

      <AddToPlaylistModal
        track={addToPlaylistTrack}
        onClose={() => setAddToPlaylistTrack(null)}
        onOpenCreateWithTrack={(t) => {
          setCreateInitialTrack(t);
          setCreateModalOpen(true);
        }}
      />

      {/* Security Settings & Encrypted Audit Log Modal */}
      <SecuritySettingsModal
        open={securityModalOpen}
        onClose={() => setSecurityModalOpen(false)}
        shieldState={shieldState}
      />

      {/* Real-Time Intrusion / Tampering Lock Screen */}
      {shieldState.locked && <SecurityShieldOverlay incident={shieldState.activeIncident} />}
    </div>
  );
};

export default function App() {
  return (
    <GuestProvider>
      <PlayerProvider>
        <SonicWaveShell />
      </PlayerProvider>
    </GuestProvider>
  );
}
