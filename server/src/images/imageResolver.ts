import type { ThemeId } from '@bidverse/shared';
import { getBuiltInPack } from '../packs/packLoader.js';

const imageCache = new Map<string, string | null>();
const MAX_CACHE_SIZE = 2500;

const THEME_HINTS: Partial<Record<ThemeId, string>> = {
  marvel: 'Marvel Comics',
  dc: 'DC Comics',
  'gods-and-mythology': 'mythology',
  'indian-cricketers': 'cricketer',
  'world-cricketers': 'cricketer',
  cartoons: 'animated character',
  anime: 'anime character',
  footballers: 'footballer',
};

function setCache(key: string, value: string | null): void {
  if (imageCache.size >= MAX_CACHE_SIZE) {
    const firstKey = imageCache.keys().next().value;
    if (firstKey !== undefined) {
      imageCache.delete(firstKey);
    }
  }
  imageCache.set(key, value);
}

async function fetchSummaryThumbnail(title: string): Promise<string | null> {
  try {
    const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
      title.replace(/\s+/g, '_'),
    )}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'BidVerse/1.0 (https://bidverse-yaiu.onrender.com)' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      type?: string;
      thumbnail?: { source?: string };
      originalimage?: { source?: string };
    };
    if (data.type === 'disambiguation') return null;
    return data.thumbnail?.source ?? data.originalimage?.source ?? null;
  } catch {
    return null;
  }
}

async function fetchSearchThumbnail(query: string): Promise<string | null> {
  try {
    const url = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
      query,
    )}&gsrlimit=3&prop=pageimages&pithumbsize=400&format=json&origin=*`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'BidVerse/1.0 (https://bidverse-yaiu.onrender.com)' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      query?: {
        pages?: Record<string, { index?: number; thumbnail?: { source?: string } }>;
      };
    };
    const pages = Object.values(data.query?.pages ?? {}).sort(
      (a, b) => (a.index ?? 99) - (b.index ?? 99),
    );
    for (const page of pages) {
      if (page.thumbnail?.source) {
        return page.thumbnail.source;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function resolveCharacterImage(
  name: string,
  themeId?: ThemeId,
): Promise<string | null> {
  const norm = name.trim().toLowerCase();
  const cacheKey = `${themeId ?? 'any'}::${norm}`;
  if (imageCache.has(cacheKey)) {
    return imageCache.get(cacheKey) ?? null;
  }

  if (themeId && themeId !== 'custom') {
    const packMatch = getBuiltInPack(themeId).find(
      (c) => c.name.trim().toLowerCase() === norm && c.imageUrl,
    );
    if (packMatch?.imageUrl) {
      setCache(cacheKey, packMatch.imageUrl);
      return packMatch.imageUrl;
    }
  }

  const hint = themeId ? THEME_HINTS[themeId] : undefined;

  // 1. Try hinted summary first for fictional/ambiguous themes (Marvel/DC/Cartoons/Anime)
  let imageUrl: string | null = null;
  if (hint && (themeId === 'marvel' || themeId === 'dc' || themeId === 'gods-and-mythology')) {
    imageUrl = await fetchSummaryThumbnail(`${name} (${hint})`);
  }

  // 2. Try direct Wikipedia summary
  if (!imageUrl) {
    imageUrl = await fetchSummaryThumbnail(name);
  }

  // 3. Fallback to Wikipedia search with theme hint
  if (!imageUrl) {
    const query = hint ? `${name} ${hint}` : name;
    imageUrl = await fetchSearchThumbnail(query);
  }

  setCache(cacheKey, imageUrl);
  return imageUrl;
}
