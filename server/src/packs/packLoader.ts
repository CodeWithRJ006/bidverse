import {
  THEMES,
  getBasePriceForTier,
  type Character,
  type ThemeId,
  type Tier,
} from '@bidverse/shared';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACK_DIR = path.resolve(__dirname, '../../data/packs');

function buildFallbackPack(themeId: ThemeId, count = 85): Character[] {
  const tiers: Tier[] = ['S', 'A', 'B', 'C'];
  const label = THEMES[themeId].label;
  return Array.from({ length: count }, (_, idx) => {
    const tier = tiers[idx % tiers.length]!;
    const rating = tier === 'S' ? 92 : tier === 'A' ? 84 : tier === 'B' ? 75 : 65;
    return {
      id: `${themeId}-${idx + 1}`,
      name: `${label} Contender ${idx + 1}`,
      description: `Notable figure #${idx + 1} from ${label}.`,
      rating: rating + (idx % 7),
      tier,
      basePrice: getBasePriceForTier(tier),
      emoji: '⚡',
    };
  });
}

export function getBuiltInPack(themeId: ThemeId): Character[] {
  if (themeId === 'custom') {
    return [];
  }
  const filePath = path.join(PACK_DIR, `${themeId}.json`);
  if (fs.existsSync(filePath)) {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as Character[];
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
  }
  return buildFallbackPack(themeId);
}
