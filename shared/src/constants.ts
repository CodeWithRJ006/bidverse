import type { ThemeId, Tier } from './types.js';

export const SQUAD_SIZE = 5;
export const STARTING_PURSE = 1000;
export const MIN_RESERVE_PER_SLOT = 10;
export const MIN_BID_INCREMENT = 5;
export const ROUND_2_BASE_PRICE = 10;

export const LOT_DURATION_MS = 20_000;
export const BID_EXTENSION_MIN_MS = 10_000;
export const HOST_DROP_TIMEOUT_MS = 30_000;
export const IDLE_ROOM_TTL_MS = 2 * 60 * 60 * 1000;

export const MIN_POOL_FLOOR = 50;
export const POOL_PER_PLAYER = 7;
export const MAX_PLAYERS = 10;
export const DEFAULT_MIN_PLAYERS = 2;

export const MAX_AI_GENERATIONS_PER_ROOM = 3;

export const TIER_BASE_PRICE: Record<Tier, number> = {
  S: 50,
  A: 30,
  B: 20,
  C: 10,
};

export const QUICK_BID_STEPS = [5, 10, 25, 50] as const;

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;

export interface ThemeMeta {
  id: ThemeId;
  label: string;
  accentColor: string;
}

export const THEMES: Record<ThemeId, ThemeMeta> = {
  marvel: { id: 'marvel', label: 'Marvel', accentColor: '#ef4444' },
  dc: { id: 'dc', label: 'DC', accentColor: '#3b82f6' },
  'gods-and-mythology': {
    id: 'gods-and-mythology',
    label: 'Gods & Mythology',
    accentColor: '#f59e0b',
  },
  'indian-cricketers': {
    id: 'indian-cricketers',
    label: 'Indian Cricketers',
    accentColor: '#0ea5e9',
  },
  'world-cricketers': {
    id: 'world-cricketers',
    label: 'World Cricketers',
    accentColor: '#10b981',
  },
  cartoons: { id: 'cartoons', label: 'Cartoons', accentColor: '#ec4899' },
  anime: { id: 'anime', label: 'Anime', accentColor: '#8b5cf6' },
  footballers: { id: 'footballers', label: 'Footballers', accentColor: '#22c55e' },
  custom: { id: 'custom', label: 'Custom Topic', accentColor: '#f97316' },
};
