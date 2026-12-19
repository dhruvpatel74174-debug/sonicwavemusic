export interface RecentlyPlayedItem {
  track: any;
  playedAt: number;
}

const RECENT_KEY = 'sonicwave_recently_played';
const MAX_RECENT = 100;

export function getRecentlyPlayed(): RecentlyPlayedItem[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function addRecentlyPlayed(track: any): RecentlyPlayedItem[] {
  if (!track || !track.id) return getRecentlyPlayed();
  try {
    const list = getRecentlyPlayed();
    // Duplicate hata kar naye timestamp ke saath top (Today) par daal do
    const filtered = list.filter((item) => item.track?.id !== track.id);
    const updated: RecentlyPlayedItem[] = [
      { track, playedAt: Date.now() },
      ...filtered,
    ].slice(0, MAX_RECENT);
    localStorage.setItem(RECENT_KEY, JSON.stringify(updated));
    window.dispatchEvent(new Event('sonicwave-recent-updated'));
    return updated;
  } catch {
    return [];
  }
}

export function groupRecentlyPlayed(items: RecentlyPlayedItem[]) {
  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  ).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;

  const today: RecentlyPlayedItem[] = [];
  const yesterday: RecentlyPlayedItem[] = [];
  const earlier: RecentlyPlayedItem[] = [];

  for (const item of items) {
    if (item.playedAt >= startOfToday) {
      today.push(item);
    } else if (item.playedAt >= startOfYesterday) {
      yesterday.push(item);
    } else {
      earlier.push(item);
    }
  }

  return [
    { label: 'Today', items: today },
    { label: 'Yesterday', items: yesterday },
    { label: 'Earlier', items: earlier },
  ].filter((g) => g.items.length > 0);
}
