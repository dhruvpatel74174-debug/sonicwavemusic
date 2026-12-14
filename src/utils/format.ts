import { sanitizeText } from './security';

/**
 * Safely decodes HTML entities and strips all HTML tags, scripts, and unsafe characters
 * without raw HTML injection.
 */
export function decodeHtml(input?: string | null): string {
  return sanitizeText(input, 500);
}

export function formatDuration(seconds?: number | null): string {
  if (!seconds || !Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatCount(count?: number | string | null): string {
  const num = typeof count === 'string' ? Number.parseInt(count, 10) : count;
  if (!num || !Number.isFinite(num) || num <= 0) return '';
  if (num >= 1_000_000_000) return `${(num / 1_000_000_000).toFixed(1)}B`;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return num.toLocaleString();
}

export function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

const ACCENT_PALETTE = [
  '#1f4e3d',
  '#2d3b5e',
  '#522b3e',
  '#4e3a1f',
  '#1f4452',
  '#3e2b52',
  '#4f2c26',
  '#244a42',
];

export function pickGradientColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return ACCENT_PALETTE[Math.abs(hash) % ACCENT_PALETTE.length];
}
