/**
 * El rival, parte A: Demo Traka, el amigo (docs/PLAN_FASE_1.md §7, etapas 1–3). Una máquina de estados pequeña guardada en `rival` (guardado v11): en qué etapa
 * está, qué regalos ya dio, en qué etapas ya te curó y en cuáles ya hubo duelo amistoso. NO bloquea nada: sin la función `rival`, o sin datos, el juego es el de antes.
 *
 *   etapa 1 (1 medalla de gimnasio) · se presenta y te da un consejo; duelo amistoso opcional
 *   etapa 2 (3 medallas) · consejo, un regalo pequeño y, al salir de un gimnasio, te cura el equipo (una vez por etapa); el duelo, si aún no lo has hecho
 *   etapa 3 (5 medallas) · igual
 * El duelo se hace una sola vez en total; rechazarlo (con confirmación en dos pasos) no lo pierde: se vuelve a ofrecer en la etapa siguiente.
 *
 * Las ayudas son gratuitas y chicas: cada regalo y cada cura, una sola vez por etapa (se anota en el estado), nunca durante un combate de gimnasio (la cura llega
 * al salir de él) y sin tocar la tienda ni el dinero. Si el nivel de la partida ya supera varias etapas, aparece en la que corresponde (no se retrocede ni se repite).
 * La parte B (etapas 4–8: caída, escena final, «Destino final» y Darkrai) necesita el arco del villano y no está.
 */
import { effectiveness } from './battle';
import { createCreature, getSpecies } from './creature';
import { speciesPower } from './data';
import { ISLAND_ID } from './island';
import { addItem } from './items';
import { clampInt } from './limits';
import { healTeam } from './state';
import { teamLevel } from './world';
import type { Rng } from './rng';
import type { Creature, GameState, RivalState } from './types';

/** Nombre propio del rival (no se traduce). */
export const RIVAL_NAME = 'Demo Traka'; // i18n-ok

/** Medallas de gimnasio (sin la de la Isla Eevee) que abren cada etapa de la parte A. */
export const STAGE_BADGES: readonly number[] = [1, 3, 5];
export const RIVAL_STAGES = STAGE_BADGES.length;

/** Regalos pequeños y raros: solo en las etapas 2 y 3, una vez cada uno. */
export const RIVAL_GIFTS: Readonly<Record<number, { item: string; qty: number }>> = {
  2: { item: 'pocion', qty: 3 },
  3: { item: 'superpocion', qty: 2 },
};

/** Etapas en las que se ofrece el duelo amistoso (opcional): en cada una mientras todavía no hayas hecho ninguno (rechazarlo no lo pierde). */
export const DUEL_STAGES: readonly number[] = [1, 2, 3];

/** Cuántas criaturas lleva en el duelo y cuántos niveles por debajo de tu equipo (es un duelo de amigos). */
export const DUEL_SIZE = 3;
export const DUEL_LEVEL_MARGIN = 2;

export const emptyRival = (): RivalState => ({ stage: 0, gift: [], cure: [], duel: [] });

/** Medallas de gimnasio ganadas (la de la isla no cuenta para las etapas). */
export function gymBadges(state: GameState): number {
  return state.player.badges.filter((b) => b !== ISLAND_ID).length;
}

/** Etapa que corresponde a tu progreso (0 = todavía no te ha conocido). */
export function rivalStageFor(state: GameState): number {
  const n = gymBadges(state);
  return STAGE_BADGES.filter((b) => n >= b).length;
}

/** La etapa que toca presentar ahora (la de tu progreso, si aún no la has visto), o null. */
export function pendingStage(state: GameState): number | null {
  if (state.nuzlocke) return null; // sin rival en la carrera Nuzlocke
  const reached = rivalStageFor(state);
  return reached > (state.rival?.stage ?? 0) ? reached : null;
}

export interface Meeting {
  stage: number;
  /** Regalo recibido en este encuentro (solo la primera vez que se ve la etapa). */
  gift?: { item: string; qty: number };
  /** ¿Ofrece el duelo amistoso? */
  duel: boolean;
}

/** Presenta la etapa: la anota y entrega el regalo de esa etapa una sola vez. */
export function meetRival(state: GameState, stage: number): Meeting | null {
  if (state.nuzlocke) return null;
  // solo la etapa que corresponde a tu progreso (no se presentan las que ya quedaron atrás)
  if (!Number.isInteger(stage) || stage < 1 || stage !== rivalStageFor(state)) return null;
  const r = (state.rival ??= emptyRival());
  if (stage <= r.stage) return null;
  r.stage = stage;
  const meeting: Meeting = { stage, duel: canDuel(state, stage) };
  const g = RIVAL_GIFTS[stage];
  if (g && !r.gift.includes(stage)) {
    r.gift.push(stage);
    addItem(state, g.item, g.qty);
    meeting.gift = { ...g };
  }
  return meeting;
}

/** ¿Ofrece el duelo amistoso en esta etapa? Sí mientras no hayas hecho ninguno: si lo rechazas, se vuelve a ofrecer en la etapa siguiente. */
export const canDuel = (state: GameState, stage: number): boolean => DUEL_STAGES.includes(stage) && (state.rival?.duel ?? []).length === 0;

/** Anota el duelo de la etapa (una sola vez; se llama al empezarlo). */
export function markDuel(state: GameState, stage: number): void {
  const r = (state.rival ??= emptyRival());
  if (!r.duel.includes(stage)) r.duel.push(stage);
}

/**
 * Al salir de un gimnasio (tras el combate, nunca durante): a partir de la etapa 2 te cura el equipo (PS, estados y PP, como al vencer un gimnasio) una vez por etapa.
 * Devuelve la etapa en la que cura, o null si no toca.
 */
export function cureAfterGym(state: GameState): number | null {
  if (state.nuzlocke) return null;
  const r = state.rival;
  if (!r || r.stage < 2) return null;
  if (r.cure.includes(r.stage)) return null;
  r.cure.push(r.stage);
  healTeam(state);
  return r.stage;
}

/** Líneas evolutivas con las que se arma el duelo (variadas; cada una en la etapa que corresponde al nivel). */
export const FRIEND_LINES: readonly (readonly number[])[] = [
  [1, 2, 3], // Planta/Veneno
  [4, 5, 6], // Fuego
  [7, 8, 9], // Agua
  [16, 17, 18], // Normal/Volador
  [179, 180, 181], // Eléctrico
  [66, 67, 68], // Lucha
  [63, 64, 65], // Psíquico
  [74, 75, 76], // Roca/Tierra
  [92, 93, 94], // Fantasma/Veneno
  [363, 364, 365], // Hielo/Agua
];

const stageFor = (line: readonly number[], level: number): number => {
  let id = line[0];
  for (const s of line) if (speciesPower(s) <= level) id = s;
  return id;
};

/** Cuánto pega esa especie a tu inicial con sus tipos (el mejor de los suyos). */
function edgeOver(species: number, targetTypes: readonly string[]): number {
  return Math.max(...getSpecies(species).types.map((t) => effectiveness(t, targetTypes as never)));
}

/**
 * Equipo del duelo amistoso: el primero se adapta a tu inicial (la primera especie de tu Pokédex) con ventaja de tipo; los demás, líneas distintas al azar. Niveles
 * `DUEL_LEVEL_MARGIN` por debajo de tu equipo (mínimo 2).
 */
export function buildDuelTeam(state: GameState, rng: Rng): Creature[] {
  const level = Math.max(2, Math.round(teamLevel(state.team)) - DUEL_LEVEL_MARGIN);
  const starter = state.dex.caught[0] ?? state.team[0]?.species ?? 1;
  const targetTypes = getSpecies(starter).types;
  const pool = FRIEND_LINES.map((line) => stageFor(line, level));
  const lead = pool.reduce((best, s) => (edgeOver(s, targetTypes) > edgeOver(best, targetTypes) ? s : best), pool[0]);
  const rest = pool.filter((s) => s !== lead);
  const picks = [lead];
  while (picks.length < DUEL_SIZE && rest.length) picks.push(rest.splice(Math.floor(rng() * rest.length), 1)[0]);
  return picks.map((s) => createCreature(s, level, rng));
}

/** Saneado de lo que se carga: etapa y listas dentro de sus límites (listas cerradas de etapas, sin repetidos). */
export function cleanRival(raw: unknown): RivalState | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const stages = (v: unknown): number[] => {
    if (!Array.isArray(v)) return [];
    const out: number[] = [];
    for (const x of v) {
      const n = clampInt(x, 0, RIVAL_STAGES, 0);
      if (n >= 1 && !out.includes(n)) out.push(n);
    }
    return out.sort((a, b) => a - b);
  };
  const stage = clampInt(r.stage, 0, RIVAL_STAGES, 0);
  return { stage, gift: stages(r.gift).filter((n) => n <= stage), cure: stages(r.cure).filter((n) => n <= stage), duel: stages(r.duel).filter((n) => n <= stage) };
}
