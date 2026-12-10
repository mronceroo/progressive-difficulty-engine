/** Series de `exploreTile` para comparar con la fixture congelada de los encuentros de hoy (`tests/explore-today.test.ts`, `tests/alpha-rules.test.ts`). */
import { createHash } from 'node:crypto';
import { ALL_BIOMES } from '../../src/core/data';
import { createCreature } from '../../src/core/creature';
import { exploreTile } from '../../src/core/world';
import { newGame } from '../../src/core/state';
import { mulberry32 } from '../../src/core/rng';
import type { FeatureOverrides } from '../../src/config/features';
import type { GameState } from '../../src/core/types';

export const SEEDS = [11, 222, 3333];
export const TILES = 1000;
const BADGES = ['pradera', 'bosque', 'cueva', 'mansion', 'mar', 'volcan'];

export interface Series { hash: string; head: string[] }

/** `tweak` prepara la partida antes de la serie (p. ej. una carrera Nuzlocke); no gasta azar. */
export function series(zone: string, seed: number, level: number, badges: number, night: boolean, features?: FeatureOverrides, tweak?: (s: GameState) => void): Series {
  const rng = mulberry32(seed);
  const s: GameState = newGame('Fix', 1, rng, 0);
  s.biome = zone;
  s.team = [25, 4, 7].map((id) => createCreature(id, level, rng));
  s.player.badges = BADGES.slice(0, badges);
  s.weather = { kind: 'clear', until: Number.MAX_SAFE_INTEGER };
  tweak?.(s);
  const out: string[] = [];
  for (let i = 0; i < TILES; i++) {
    const r = exploreTile(s, rng, features, night ? 'night' : 'day');
    out.push(JSON.stringify(r));
  }
  return { hash: createHash('sha256').update(out.join('\n')).digest('hex'), head: out.slice(0, 3) };
}

export function computeAll(features?: FeatureOverrides, tweak?: (s: GameState) => void): Record<string, Series> {
  const all: Record<string, Series> = {};
  for (const b of ALL_BIOMES) {
    for (const seed of SEEDS) {
      for (const level of [5, 60]) {
        for (const badges of [0, 6]) {
          for (const night of [false, true]) {
            all[`${b.id}|${seed}|L${level}|M${badges}|${night ? 'noche' : 'dia'}`] = series(b.id, seed, level, badges, night, features, tweak);
          }
        }
      }
    }
  }
  return all;
}
