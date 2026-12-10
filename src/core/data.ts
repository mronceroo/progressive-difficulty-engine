import creaturesJson from '../data/creatures.json';
import movesJson from '../data/moves.json';
import biomesJson from '../data/biomes.json';
import itemsJson from '../data/items.json';
import typeChartJson from '../data/typechart.json';
import weatherJson from '../data/weather.json';
import dropsJson from '../data/drops.json';
import rewardsJson from '../data/rewards.json';
import legendsJson from '../data/legends.json';
import secretJson from '../data/secret.json';
import type { Biome, DropDef, Item, LegendaryDef, LevelReward, Move, Species, StatusId, TypeId, WeatherDef, WeatherKind } from './types';

// El JSON se tipa aquí, en un único punto. La validación en profundidad
// (referencias cruzadas) está cubierta por tests/data.test.ts.
const speciesList = creaturesJson as unknown as Species[];
const moveList = movesJson as unknown as Move[];
const itemList = itemsJson as unknown as Item[];

export const SPECIES: ReadonlyMap<number, Species> = new Map(speciesList.map((s) => [s.id, s]));
export const SPECIES_LIST: readonly Species[] = [...speciesList].sort((a, b) => a.id - b.id);
export const MOVES: Readonly<Record<string, Move>> = Object.fromEntries(moveList.map((m) => [m.id, m]));
export const ITEMS: Readonly<Record<string, Item>> = Object.fromEntries(itemList.map((i) => [i.id, i]));
export const ITEM_LIST: readonly Item[] = itemList;
export const BIOMES: readonly Biome[] = biomesJson as unknown as Biome[];
/** Biomas secretos (no salen en el mapa salvo en su ventana): hoy, la Isla Eevee. */
export const SECRET_BIOMES: readonly Biome[] = secretJson as unknown as Biome[];
/** Todos los lugares a los que se puede estar: los del mapa y los secretos. */
export const ALL_BIOMES: readonly Biome[] = [...BIOMES, ...SECRET_BIOMES];
export const LEGENDS: readonly LegendaryDef[] = legendsJson as unknown as LegendaryDef[];
export const DROPS: readonly DropDef[] = dropsJson as unknown as DropDef[];
export const LEVEL_REWARDS: readonly LevelReward[] = rewardsJson as unknown as LevelReward[];
export const TYPE_CHART = typeChartJson as unknown as Readonly<Record<string, Readonly<Record<string, number>>>>;
export const WEATHER = weatherJson as unknown as Readonly<Record<WeatherKind, WeatherDef>>;
export const WEATHER_KINDS = Object.keys(weatherJson) as WeatherKind[];

/** Color de cada tipo (el nombre está en los diccionarios: type.<id>). */
export const TYPE_INFO: Readonly<Record<TypeId, { color: string }>> = {
  normal: { color: '#a8a77a' },
  fire: { color: '#ee8130' },
  water: { color: '#6390f0' },
  grass: { color: '#7ac74c' },
  electric: { color: '#e0b81a' },
  bug: { color: '#a6b91a' },
  fairy: { color: '#d685ad' },
  ghost: { color: '#735797' },
  rock: { color: '#b6a136' },
  ground: { color: '#c9a54f' },
  poison: { color: '#a33ea1' },
  flying: { color: '#8e79e8' },
  dark: { color: '#705746' },
  psychic: { color: '#f95587' },
  fighting: { color: '#c22e28' },
  ice: { color: '#74cec0' },
  dragon: { color: '#6f35fc' },
  steel: { color: '#8a8aa8' },
};

/** Color de cada estado alterado (nombre y abreviatura: status.<id> y status.<id>.short). */
export const STATUS_INFO: Readonly<Record<StatusId, { color: string }>> = {
  psn: { color: '#a33ea1' },
  brn: { color: '#ee8130' },
  par: { color: '#d4a90f' },
  slp: { color: '#7a85a0' },
  frz: { color: '#4fb7c9' },
};

/** Biomas con gimnasio (los que dan medalla). */
export const GYM_BIOMES: readonly Biome[] = BIOMES.filter((b) => b.gym);
/** Las 13 rutas: las zonas sin gimnasio (la Isla Eevee no está en `BIOMES`). Cada una tiene su guardián (`core/boss.ts`, guardado v14). */
export const ROUTE_BIOMES: readonly Biome[] = BIOMES.filter((b) => !b.gym);

const EVOLVES_FROM = new Map<number, { from: number; level?: number }>();
for (const s of speciesList) for (const e of s.evolves ?? []) if (!EVOLVES_FROM.has(e.to)) EVOLVES_FROM.set(e.to, { from: s.id, level: e.level });
const powerCache = new Map<number, number>();

/**
 * Nivel de «poder» de una especie: el nivel al que de verdad se alcanza su forma. Una forma base vale 1;
 * una evolución por nivel vale ese nivel (y al menos 5 más que su anterior); por piedra, al menos 26.
 * Sirve para que una 3.ª etapa no salga salvaje a nivel 6.
 */
export function speciesPower(id: number): number {
  const known = powerCache.get(id);
  if (known !== undefined) return known;
  const link = EVOLVES_FROM.get(id);
  let p = 1;
  if (link) {
    const pp = speciesPower(link.from);
    p = link.level !== undefined ? Math.max(link.level, pp + 5) : Math.max(pp + 8, 26);
  }
  powerCache.set(id, p);
  return p;
}

export const STARTERS = [1, 4, 7] as const;
