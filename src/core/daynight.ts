/**
 * Día y noche (punto 11) por TIEMPO DE JUEGO ACTIVO, no por la hora del dispositivo: así cualquier sesión, sea la hora que sea, ve el día y la noche.
 *
 * El contador (`GameState.clock`) son segundos de juego activo que se guardan en la partida (los suma `ui/clock.ts`: solo con la pantalla visible y con el
 * jugador activo). El ciclo completo dura `DAY_CYCLE` segundos (24 minutos): día 12 min, ocaso 2, noche 8, alba 2. La fase más larga (12 min) es menor que una
 * sesión corta de 15 minutos, así que cualquier sesión de 15–20 minutos ve al menos un cambio de fase.
 *
 * Efectos: el tinte de la escena y los multiplicadores de aparición de los salvajes del jugador (`timeSpawnMult`). EL DÍA ES LA IDENTIDAD (×1 para todo): de día,
 * y con la función apagada, el juego es exactamente el de antes, y la línea base y las bandas del simulador no cambian. Todo es función pura con el contador
 * como parámetro (como `ensureWeather` con la hora), para probarla y simularla.
 */
import { isFeatureOn, type FeatureOverrides } from '../config/features';
import type { TypeId } from './types';

/** Duración del ciclo completo, en segundos de juego activo (24 min). */
export const DAY_CYCLE = 24 * 60;

export const DAY_PHASES = ['day', 'dusk', 'night', 'dawn'] as const;
export type DayPhase = (typeof DAY_PHASES)[number];

/** Duración de cada fase dentro del ciclo, en segundos (suman `DAY_CYCLE`): día 12 min, ocaso 2, noche 8, alba 2. */
export const PHASE_LENGTH: Readonly<Record<DayPhase, number>> = { day: 12 * 60, dusk: 2 * 60, night: 8 * 60, dawn: 2 * 60 };

/** Ajuste manual (en `salvaje:meta`): `auto` sigue el ciclo; `day` y `night` fuerzan la fase, tanto la imagen como las apariciones. */
export const DAYNIGHT_SETTINGS = ['auto', 'day', 'night'] as const;
export type DayNightSetting = (typeof DAYNIGHT_SETTINGS)[number];
export const isDayNightSetting = (v: unknown): v is DayNightSetting => typeof v === 'string' && (DAYNIGHT_SETTINGS as readonly string[]).includes(v);

/** Fase del ciclo para un contador de segundos de juego activo. Un valor raro (negativo, no finito) no rompe: cae en el día. */
export function dayPhase(clock: number): DayPhase {
  if (typeof clock !== 'number' || !Number.isFinite(clock) || clock < 0) return 'day';
  let t = Math.floor(clock) % DAY_CYCLE;
  for (const p of DAY_PHASES) {
    if (t < PHASE_LENGTH[p]) return p;
    t -= PHASE_LENGTH[p];
  }
  return 'day';
}

/** Segundos que faltan para que cambie la fase (para el contador de depuración y las pruebas). */
export function secondsToNextPhase(clock: number): number {
  const c = typeof clock === 'number' && Number.isFinite(clock) && clock >= 0 ? Math.floor(clock) : 0;
  let t = c % DAY_CYCLE;
  for (const p of DAY_PHASES) {
    if (t < PHASE_LENGTH[p]) return PHASE_LENGTH[p] - t;
    t -= PHASE_LENGTH[p];
  }
  return DAY_CYCLE;
}

/**
 * La fase que se ve y que cuenta para las apariciones: con la función apagada, siempre el día; si no, el ajuste manual (`day`/`night`) o el ciclo (`auto`).
 */
export function effectivePhase(clock: number, setting: DayNightSetting, features?: FeatureOverrides): DayPhase {
  if (!isFeatureOn(features, 'daynight')) return 'day';
  if (setting === 'day') return 'day';
  if (setting === 'night') return 'night';
  return dayPhase(clock);
}

/**
 * Multiplicador de aparición por fase y tipo (el mayor entre los tipos de la criatura, como el del clima). Tabla de datos: el día y el alba no cambian nada.
 * Los valores se fijan con el simulador (`tests/daynight.sim.test.ts`): de noche, más fantasmas, siniestros y venenosos, sin quitar a nadie.
 */
export const TIME_SPAWN_BOOST: Readonly<Record<DayPhase, Readonly<Partial<Record<TypeId, number>>>>> = {
  day: {},
  dawn: {},
  dusk: { ghost: 1.3, dark: 1.3 },
  night: { ghost: 2, dark: 2, poison: 1.5, psychic: 1.25 },
};

export function timeSpawnMult(phase: DayPhase, types: readonly TypeId[]): number {
  let m = 1;
  for (const t of types) m = Math.max(m, TIME_SPAWN_BOOST[phase][t] ?? 1);
  return m;
}
