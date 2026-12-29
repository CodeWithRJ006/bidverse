import {
  CharacterSchema,
  getBasePriceForTier,
  type ThemeId,
} from '@bidverse/shared';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACK_DIR = path.resolve(__dirname, '../../data/packs');

const BUILT_IN_THEMES: Exclude<ThemeId, 'custom'>[] = [
  'marvel',
  'dc',
  'gods-and-mythology',
  'indian-cricketers',
  'world-cricketers',
  'cartoons',
  'anime',
  'footballers',
];

function loadPack(theme: Exclude<ThemeId, 'custom'>) {
  const filePath = path.join(PACK_DIR, `${theme}.json`);
  expect(fs.existsSync(filePath), `Missing pack file: ${filePath}`).toBe(true);
  const raw = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(raw) as unknown[];
}

describe('Built-in Character Packs', () => {
  for (const theme of BUILT_IN_THEMES) {
    it(`${theme}.json has 80+ unique, schema-valid entries with matching tier basePrices`, () => {
      const items = loadPack(theme);
      expect(items.length).toBeGreaterThanOrEqual(80);

      const seenIds = new Set<string>();
      const seenNames = new Set<string>();

      for (const item of items) {
        const parsed = CharacterSchema.parse(item);
        expect(parsed.basePrice).toBe(getBasePriceForTier(parsed.tier));

        expect(seenIds.has(parsed.id), `Duplicate id ${parsed.id} in ${theme}`).toBe(false);
        seenIds.add(parsed.id);

        const normName = parsed.name.trim().toLowerCase();
        expect(seenNames.has(normName), `Duplicate name "${parsed.name}" in ${theme}`).toBe(false);
        seenNames.add(normName);
      }
    });
  }

  it('has no wrong-universe overlaps between related packs', () => {
    const getNames = (theme: Exclude<ThemeId, 'custom'>) =>
      new Set(
        loadPack(theme).map((c) =>
          CharacterSchema.parse(c).name.trim().toLowerCase(),
        ),
      );

    const marvel = getNames('marvel');
    const dc = getNames('dc');
    for (const name of marvel) {
      expect(dc.has(name), `Overlap between marvel & dc: ${name}`).toBe(false);
    }

    const indian = getNames('indian-cricketers');
    const world = getNames('world-cricketers');
    for (const name of indian) {
      expect(world.has(name), `Overlap between indian & world cricketers: ${name}`).toBe(false);
    }

    const cartoons = getNames('cartoons');
    const anime = getNames('anime');
    for (const name of cartoons) {
      expect(anime.has(name), `Overlap between cartoons & anime: ${name}`).toBe(false);
    }
  });
});
