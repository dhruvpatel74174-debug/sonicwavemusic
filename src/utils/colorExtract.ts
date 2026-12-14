import { pickGradientColor } from './format';

export interface ArtworkPalette {
  bgColor: string;
  cardColor: string;
  lyricsBgColor: string;
}

const paletteCache = new Map<string, ArtworkPalette>();

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }

  return [Math.round(h * 360), Math.round(s * 100), Math.round(l * 100)];
}

function makePaletteFromHsl(h: number, s: number, l: number): ArtworkPalette {
  const clampedSat = Math.max(32, Math.min(72, s));
  const bgL = Math.max(18, Math.min(30, l));
  const cardL = Math.max(24, Math.min(36, bgL + 7));
  const lyricsL = Math.max(22, Math.min(34, bgL + 5));

  return {
    bgColor: `hsl(${h}, ${clampedSat}%, ${bgL}%)`,
    cardColor: `hsl(${h}, ${Math.min(76, clampedSat + 6)}%, ${cardL}%)`,
    lyricsBgColor: `hsl(${h}, ${Math.min(74, clampedSat + 4)}%, ${lyricsL}%)`,
  };
}

export function getFallbackPalette(seed: string): ArtworkPalette {
  const hex = pickGradientColor(seed);
  const clean = hex.replace('#', '');
  const r = Number.parseInt(clean.slice(0, 2), 16) || 31;
  const g = Number.parseInt(clean.slice(2, 4), 16) || 78;
  const b = Number.parseInt(clean.slice(4, 6), 16) || 61;
  const [h, s, l] = rgbToHsl(r, g, b);
  return makePaletteFromHsl(h, Math.max(40, s), l);
}

/**
 * Extracts a vibrant, high-contrast Spotify-style palette from album artwork using
 * an offscreen canvas, falling back cleanly if the image host omits CORS headers.
 */
export async function extractArtworkPalette(
  imageUrl: string | undefined,
  seed: string
): Promise<ArtworkPalette> {
  const cacheKey = imageUrl || seed;
  const cached = paletteCache.get(cacheKey);
  if (cached) return cached;

  const fallback = getFallbackPalette(seed);
  if (!imageUrl || typeof document === 'undefined') {
    paletteCache.set(cacheKey, fallback);
    return fallback;
  }

  try {
    const palette = await new Promise<ArtworkPalette>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'no-referrer';

      const timer = window.setTimeout(() => resolve(fallback), 2500);

      img.onload = () => {
        window.clearTimeout(timer);
        try {
          const canvas = document.createElement('canvas');
          const size = 24;
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) {
            resolve(fallback);
            return;
          }
          ctx.drawImage(img, 0, 0, size, size);
          const { data } = ctx.getImageData(0, 0, size, size);

          let rSum = 0;
          let gSum = 0;
          let bSum = 0;
          let weightSum = 0;

          for (let i = 0; i < data.length; i += 4) {
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            const a = data[i + 3];
            if (a < 180) continue;

            const max = Math.max(r, g, b);
            const min = Math.min(r, g, b);
            const sat = max === 0 ? 0 : (max - min) / max;
            const lum = (r + g + b) / 3;

            // Favor colorful mid-tone pixels over near-black or near-white corners
            if (lum < 22 || lum > 235) continue;
            const weight = 0.35 + sat * 2.4;
            rSum += r * weight;
            gSum += g * weight;
            bSum += b * weight;
            weightSum += weight;
          }

          if (weightSum < 1) {
            resolve(fallback);
            return;
          }

          const [h, s, l] = rgbToHsl(
            Math.round(rSum / weightSum),
            Math.round(gSum / weightSum),
            Math.round(bSum / weightSum)
          );
          resolve(makePaletteFromHsl(h, s, l));
        } catch {
          resolve(fallback);
        }
      };

      img.onerror = () => {
        window.clearTimeout(timer);
        resolve(fallback);
      };

      img.src = imageUrl;
    });

    paletteCache.set(cacheKey, palette);
    return palette;
  } catch {
    paletteCache.set(cacheKey, fallback);
    return fallback;
  }
}
