import { WEATHER, WEATHER_KINDS } from './data';
import { pickWeighted, randInt, type Rng } from './rng';
import type { GameState, TypeId, WeatherKind } from './types';

/** El clima base. Es el más probable en todos los biomas y no modifica nada. */
export const BASE_WEATHER: WeatherKind = 'clear';

export function rollWeather(rng: Rng, now: number, biomeId?: string): { kind: WeatherKind; until: number } {
  const kind = pickWeighted(rng, WEATHER_KINDS, (k) => WEATHER[k].weight * (biomeId ? (WEATHER[k].affinity?.[biomeId] ?? 1) : 1));
  const [minM, maxM] = WEATHER[kind].minutes;
  return { kind, until: now + randInt(rng, minM, maxM) * 60_000 };
}

/** Cambia el clima si el actual ha caducado. Devuelve true si cambió. */
export function ensureWeather(state: GameState, now: number, rng: Rng): boolean {
  if (now < state.weather.until) return false;
  state.weather = rollWeather(rng, now, state.biome);
  return true;
}

export function weatherMinutesLeft(state: GameState, now: number): number {
  return Math.max(0, Math.ceil((state.weather.until - now) / 60_000));
}

/** Multiplicador de daño del clima para un tipo de movimiento. */
export function weatherDamageMult(kind: WeatherKind, moveType: TypeId): number {
  return WEATHER[kind].mult[moveType] ?? 1;
}

/** Multiplicador de aparición: el mayor "boost" entre los tipos de la criatura. */
export function weatherSpawnMult(kind: WeatherKind, types: readonly TypeId[]): number {
  let m = 1;
  for (const t of types) m = Math.max(m, WEATHER[kind].boost[t] ?? 1);
  return m;
}
