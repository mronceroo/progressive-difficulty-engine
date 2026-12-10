/**
 * Habilidades de las criaturas (docs/PLAN_HABILIDADES.md). Este módulo reúne lo que NO depende del motor de combate: qué habilidad tiene una criatura y
 * cuáles hacen algo en esta versión. Los efectos en combate están en `core/ability-effects.ts` y los ganchos, en `core/battle.ts`.
 *
 * Asignación (docs/PLAN_HABILIDADES.md §3): la habilidad se DERIVA del identificador de la criatura (`uid`), como el sexo (`rollGender`). No hay campo nuevo en la
 * criatura ni en el código de intercambio (el `uid` ya viaja en él), así que no cambian `SAVE_VERSION` ni `TRADE_VERSION` y no hay migración: las criaturas que ya
 * existen reciben su habilidad solas. Con una sola ranura, esa; con dos, una u otra según un hash del `uid` (con otra sal que el sexo, para que no correlacionen). Las
 * habilidades ocultas no se asignan.
 */
import { WAVE_1, WAVE_1B, WAVE_2A, WAVE_2B, WAVE_2C, WAVE_3, WAVE_4 } from './ability-effects';
import { getSpecies } from './creature';
import type { Creature } from './types';

/** Habilidades con efecto en combate en esta versión (oleada 1 del plan: las 35 más repartidas con ganchos simples). El resto muestra su nombre y la nota «sin efecto». */
export const IMPLEMENTED_ABILITIES: ReadonlySet<string> = new Set<string>([...WAVE_1, ...WAVE_1B, ...WAVE_2A, ...WAVE_2B, ...WAVE_2C, ...WAVE_3, ...WAVE_4]);

/**
 * Habilidades DESACTIVADAS a propósito (ids): siguen asignadas a las criaturas y se ven en su ficha (con la nota «sin efecto»), pero no hacen nada en combate. Sirve para apagar
 * una habilidad concreta que dé problemas sin tocar el interruptor global ni migrar partidas (la habilidad se deriva del `uid`, no se guarda). Vacía hoy.
 */
export const DISABLED_ABILITIES: readonly string[] = [];

let disabled: ReadonlySet<string> = new Set(DISABLED_ABILITIES);

/** Solo para pruebas y simuladores: ejecuta `run` con otras habilidades desactivadas (además de las de `DISABLED_ABILITIES`). */
export function withDisabledAbilities<T>(ids: readonly string[], run: () => T): T {
  const before = disabled;
  disabled = new Set([...DISABLED_ABILITIES, ...ids]);
  try {
    return run();
  } finally {
    disabled = before;
  }
}

/**
 * Habilidades con efecto pero en una VERSIÓN ADAPTADA a los combates individuales (decisión del autor, 2026-10-13; `docs/CATALOGO_HABILIDADES_ADAPTADAS.md`). La ficha enseña su
 * descripción propia (`ability.adapted.<id>`, en es/en/zh) y la marca «adaptada», no la de PokeAPI. Ninguna asignación cambia.
 */
export const ADAPTED_ABILITIES: ReadonlySet<string> = new Set<string>(['wind_rider', 'forecast', 'flower_gift', 'sand_force', 'dark_aura', 'sharpness', 'cursed_body', 'trace', 'damp', ...WAVE_4]);

/** ¿Hace algo esta habilidad en esta versión? (Una que no hace nada, o está desactivada, no se presenta como si lo hiciera.) */
export const abilityHasEffect = (id: string): boolean => IMPLEMENTED_ABILITIES.has(id) && !disabled.has(id);

/** Habilidades posibles de una especie (sus ranuras normales). */
export const speciesAbilities = (speciesId: number): readonly string[] => getSpecies(speciesId).abilities ?? [];

/** Hash del `uid` para elegir ranura (no es el del sexo: otra semilla y otro multiplicador). */
function slotHash(uid: string): number {
  let h = 23;
  for (let i = 0; i < uid.length; i++) h = (h * 41 + uid.charCodeAt(i) + 5) >>> 0;
  return h;
}

/** La habilidad de una criatura PARA EL COMBATE: la suya, salvo que esté desactivada (entonces, ninguna). El motor usa esta; la ficha y la Pokédex, `abilityOf`. */
export function fxAbilityOf(c: Pick<Creature, 'uid' | 'species'>): string | undefined {
  const id = abilityOf(c);
  return id !== undefined && !disabled.has(id) ? id : undefined;
}

/** Habilidad que le toca a una criatura (la de su especie si solo tiene una; si tiene dos, la que decida su `uid`). */
export function abilityOf(c: Pick<Creature, 'uid' | 'species'>): string | undefined {
  const slots = speciesAbilities(c.species);
  if (slots.length === 0) return undefined;
  return slots.length === 1 ? slots[0] : slots[slotHash(c.uid) % slots.length];
}
