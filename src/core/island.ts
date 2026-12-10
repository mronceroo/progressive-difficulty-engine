import { ALL_BIOMES, SPECIES } from './data';
import type { Biome, Creature } from './types';

export const ISLAND_ID = 'isla';
/** Cada bloque de 2 horas la isla se abre 2 veces (una en cada mitad del bloque, en un minuto al azar)... */
export const ISLAND_BLOCK_MS = 2 * 3_600_000;
export const ISLAND_PER_BLOCK = 2;
/** ...cada tanda dura solo esto. */
export const ISLAND_OPEN_MS = 60_000;

/** Tramo en el que cae una tanda: una mitad del bloque. */
export const ISLAND_SLOT_MS = ISLAND_BLOCK_MS / ISLAND_PER_BLOCK;

export const island = (): Biome => ALL_BIOMES.find((b) => b.id === ISLAND_ID)!;

/** Eevee y todas sus evoluciones (9 formas). */
export const EEVEE_LINE: readonly number[] = [133, ...(SPECIES.get(133)?.evolves ?? []).map((e) => e.to)];

function mix(n: number): number {
  let x = (Math.imul(n | 0, 0x9e3779b1) + 0x7f4a7c15) | 0;
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
}

export interface IslandWindow {
  /** ¿Está abierta ahora mismo? */
  open: boolean;
  start: number;
  end: number;
}

/**
 * La ventana actual (si está abierta) o la próxima. Es determinista: depende solo de la hora, así que
 * no hace falta guardar nada y a todos los jugadores les coincide. Cada bloque de 2 horas se reparte en 2 tramos
 * de 1 hora, y cada tramo tiene una tanda de 1 minuto en un momento al azar: en 2 horas aparece 2 veces, siempre
 * por separado.
 */
export function islandWindow(now: number): IslandWindow {
  const startOf = (slot: number) => slot * ISLAND_SLOT_MS + (mix(slot) % (ISLAND_SLOT_MS - ISLAND_OPEN_MS));
  let slot = Math.floor(now / ISLAND_SLOT_MS);
  let start = startOf(slot);
  if (now >= start + ISLAND_OPEN_MS) {
    slot += 1;
    start = startOf(slot);
  }
  return { open: now >= start, start, end: start + ISLAND_OPEN_MS };
}

/** ¿Lleva el equipo 6 formas de Eevee distintas? (Es el único requisito del gimnasio Eevee.) */
export function eeveeTeamStatus(team: readonly Creature[]): { distinct: number; need: number; ok: boolean; species: number[] } {
  const species = [...new Set(team.map((c) => c.species).filter((s) => EEVEE_LINE.includes(s)))];
  const need = 6;
  return { distinct: species.length, need, ok: team.length >= need && species.length === team.length && species.length >= need, species };
}
