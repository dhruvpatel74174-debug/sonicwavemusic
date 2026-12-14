import React, { useRef, useState } from 'react';
import { FileAudio2, Loader2, Play, Upload } from 'lucide-react';
import { ArtistRef, Track } from '../types/music';
import { useGuest } from '../context/GuestContext';
import { usePlayer } from '../context/PlayerContext';
import { TrackRow } from '../components/TrackRow';

interface UploadMp3ViewProps {
  onSelectArtist: (artist: ArtistRef) => void;
  onRequestAddToPlaylist: (track: Track) => void;
}

export const UploadMp3View: React.FC<UploadMp3ViewProps> = ({
  onSelectArtist,
  onRequestAddToPlaylist,
}) => {
  const { guest, uploadLocalMp3Files, deleteUploadedTrack } = useGuest();
  const { playTrackList } = usePlayer();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  if (!guest) return null;

  const handleFiles = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    setStatusMessage(null);
    try {
      const added = await uploadLocalMp3Files(files);
      if (added.length > 0) {
        setStatusMessage(
          `Added ${added.length} audio ${added.length === 1 ? 'file' : 'files'} to ${guest.guestId}.`
        );
      } else {
        setStatusMessage('Please select valid MP3, WAV, M4A, AAC, or FLAC audio files.');
      }
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="min-h-full px-4 sm:px-6 lg:px-8 pt-4 pb-12 max-w-5xl">
      <div className="mb-6">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
          Upload MP3 &amp; Local Audio
        </h1>
        <p className="text-sm text-[#B3B3B3] mt-1">
          Drop your own MP3, WAV, M4A, or FLAC files here. Audio files are stored locally in your
          browser and strictly isolated under <span className="font-mono text-white">{guest.guestId}</span>.
        </p>
      </div>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void handleFiles(e.dataTransfer.files);
        }}
        onClick={() => fileInputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
        }}
        className={`border-2 border-dashed rounded-xl p-8 sm:p-12 text-center transition-colors cursor-pointer mb-8 ${
          dragging
            ? 'border-[#1DB954] bg-[#1DB954]/10'
            : 'border-white/15 bg-[#181818] hover:border-white/30 hover:bg-[#1F1F1F]'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
          multiple
          onChange={(e) => void handleFiles(e.target.files)}
          className="hidden"
        />

        <div className="w-14 h-14 rounded-full bg-[#1DB954]/15 text-[#1DB954] flex items-center justify-center mx-auto mb-4">
          {uploading ? <Loader2 size={26} className="animate-spin" /> : <Upload size={26} />}
        </div>
        <h2 className="text-lg font-bold text-white mb-1">
          {uploading ? 'Processing audio files...' : 'Drag & drop audio files or browse'}
        </h2>
        <p className="text-xs text-[#B3B3B3] mb-4">
          Supports MP3, WAV, M4A, AAC, OGG, FLAC · Naming files “Artist - Song.mp3” auto-detects artist
        </p>
        <span className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#1DB954] text-black text-xs font-bold">
          Choose Audio Files
        </span>
      </div>

      {statusMessage && (
        <p className="text-xs font-medium text-[#1DB954] mb-6">{statusMessage}</p>
      )}

      {/* Uploaded Tracks List */}
      <div className="flex items-center justify-between gap-4 mb-4">
        <div className="flex items-center gap-2">
          <FileAudio2 size={18} className="text-[#1DB954]" />
          <h2 className="text-xl font-bold text-white">
            Your Uploaded Tracks ({guest.uploadedTracks.length})
          </h2>
        </div>

        {guest.uploadedTracks.length > 0 && (
          <button
            type="button"
            onClick={() => playTrackList(guest.uploadedTracks, 0)}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-[#1DB954] hover:bg-[#1ED760] text-black text-xs font-bold cursor-pointer"
          >
            <Play size={14} fill="currentColor" />
            <span>Play All</span>
          </button>
        )}
      </div>

      {guest.uploadedTracks.length > 0 ? (
        <div className="space-y-0.5">
          {guest.uploadedTracks.map((track, idx) => (
            <TrackRow
              key={track.id}
              track={track}
              index={idx}
              trackList={guest.uploadedTracks}
              onSelectArtist={onSelectArtist}
              onRequestAddToPlaylist={onRequestAddToPlaylist}
              onRemove={() => deleteUploadedTrack(track.id)}
              removeLabel="Delete local track"
            />
          ))}
        </div>
      ) : (
        <div className="bg-[#181818] rounded-xl p-8 text-center">
          <p className="text-sm text-[#B3B3B3]">
            No local tracks uploaded yet for this Guest ID.
          </p>
        </div>
      )}
    </div>
  );
};
