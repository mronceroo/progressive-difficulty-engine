import { BIOMES, ITEMS, SPECIES } from './data';
import { addItem } from './items';
import { runActive } from './nuzlocke';
import { progressOf } from './state';
import type { Biome, GameState } from './types';

/** Misión de una ruta (tramo sin gimnasio): capturar especies distintas y vencer entrenadores allí. */
export interface RouteMission {
  biome: string;
  species: number;
  trainers: number;
  money: number;
  items: Record<string, number>;
}

const ROUTES: readonly Biome[] = BIOMES.filter((b) => !b.gym);

/** Tipo más frecuente entre las criaturas de la ruta (para el imán de la recompensa). */
function routeType(b: Biome): string {
  const top = [...b.spawns].sort((x, y) => y.w - x.w)[0];
  return SPECIES.get(top.id)?.types[0] ?? 'normal';
}

/** Recompensa según el tramo del camino: 1-4 Super Balls, 5-9 Éter/Elixir + imán, 10+ Caramelo Raro/Restos + piedra. */
function reward(i: number, b: Biome): { money: number; items: Record<string, number> } {
  if (i < 4) return { money: 1500, items: { superball: 5 } };
  if (i < 9) return { money: 2500, items: { [i % 2 ? 'elixir' : 'eter']: 1, [`iman_${routeType(b)}`]: 1 } };
  const stones = ['piedra_trueno', 'piedra_agua', 'piedra_fuego', 'piedra_hoja', 'piedra_lunar'];
  return { money: 4000, items: { [i % 2 ? 'restos' : 'caramelo_raro']: 1, [stones[i % stones.length]]: 1 } };
}

/** La misión de una ruta; undefined si el bioma tiene gimnasio. */
export function missionOf(b: Biome): RouteMission | undefined {
  const i = ROUTES.findIndex((r) => r.id === b.id);
  if (i < 0) return undefined;
  const t = i / Math.max(1, ROUTES.length - 1);
  const r = reward(i, b);
  return { biome: b.id, species: Math.round(5 + 5 * t), trainers: Math.round(3 + 5 * t), money: r.money, items: Object.fromEntries(Object.entries(r.items).filter(([id]) => ITEMS[id])) };
}

export interface MissionStatus {
  species: number;
  /** Especies que se exigen: 0 en una carrera Nuzlocke (solo se captura el primer salvaje de cada zona). */
  needSpecies: number;
  trainers: number;
  done: boolean;
  claimed: boolean;
}

export function missionStatus(state: GameState, b: Biome): (MissionStatus & { mission: RouteMission }) | null {
  const mission = missionOf(b);
  if (!mission) return null;
  const p = progressOf(state, b.id);
  const species = p.caught.length;
  const trainers = p.wins;
  const needSpecies = runActive(state) ? 0 : mission.species;
  return { mission, species, needSpecies, trainers, done: species >= needSpecies && trainers >= mission.trainers, claimed: !!p.claimed };
}

/** Cobra la recompensa si la misión está cumplida y no se cobró. Devuelve lo recibido o null. */
export function claimMission(state: GameState, b: Biome): RouteMission | null {
  const st = missionStatus(state, b);
  if (!st || !st.done || st.claimed) return null;
  progressOf(state, b.id).claimed = true;
  state.player.money += st.mission.money;
  for (const [id, n] of Object.entries(st.mission.items)) addItem(state, id, n);
  return st.mission;
}
