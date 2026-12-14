import { isValidGuestId, sanitizeText } from './security';

const MAX_RECENT_SEARCHES = 10;
const RECENT_EVENT = 'sonicwave:recent-searches-updated';

function getStorageKey(guestId?: string): string {
  const safeId = isValidGuestId(guestId) ? guestId : 'default';
  return `sonicwave_recent_searches_${safeId}`;
}

export function loadRecentSearches(guestId?: string): string[] {
  try {
    const raw = localStorage.getItem(getStorageKey(guestId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of parsed) {
      const cleaned = sanitizeText(item, 120);
      if (!cleaned || cleaned.length < 2) continue;
      const key = cleaned.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(cleaned);
      }
      if (out.length >= MAX_RECENT_SEARCHES) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function saveRecentSearch(term: string, guestId?: string): string[] {
  const cleaned = sanitizeText(term, 120);
  if (cleaned.length < 2) return loadRecentSearches(guestId);

  const existing = loadRecentSearches(guestId);
  const next = [
    cleaned,
    ...existing.filter((item) => item.toLowerCase() !== cleaned.toLowerCase()),
  ].slice(0, MAX_RECENT_SEARCHES);

  try {
    localStorage.setItem(getStorageKey(guestId), JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(RECENT_EVENT, { detail: { guestId, items: next } }));
  } catch {
    // Ignore storage quota errors
  }

  return next;
}

export function removeRecentSearch(term: string, guestId?: string): string[] {
  const cleaned = sanitizeText(term, 120).toLowerCase();
  const existing = loadRecentSearches(guestId);
  const next = existing.filter((item) => item.toLowerCase() !== cleaned);
  try {
    localStorage.setItem(getStorageKey(guestId), JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(RECENT_EVENT, { detail: { guestId, items: next } }));
  } catch {
    // Ignore
  }
  return next;
}

export function clearRecentSearches(guestId?: string): string[] {
  try {
    localStorage.removeItem(getStorageKey(guestId));
    window.dispatchEvent(new CustomEvent(RECENT_EVENT, { detail: { guestId, items: [] } }));
  } catch {
    // Ignore
  }
  return [];
}

export function subscribeRecentSearches(
  guestId: string | undefined,
  callback: (items: string[]) => void
): () => void {
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<{ guestId?: string; items?: string[] }>).detail;
    if (!detail || detail.guestId === guestId) {
      callback(detail?.items || loadRecentSearches(guestId));
    }
  };
  window.addEventListener(RECENT_EVENT, handler);
  return () => window.removeEventListener(RECENT_EVENT, handler);
}
