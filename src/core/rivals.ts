/**
 * Nivel de los rivales (punto 4). Una sola tabla de reglas (`RIVAL_RULES`) para salvajes, entrenadores, líderes, Liga y
 * legendarios. TODOS los parámetros (techo, codo, pendientes, márgenes, as, revanchas, escalera de la Liga) son campos de la
 * regla: el Modo Desafío (punto 13), los salvajes alfa (14) y los jefes (15) pasan su propia regla (p. ej.
 * `{ ...RIVAL_RULES.leader, margin: 3 }`) a las mismas funciones, sin reescribir la fórmula.
 *
 * Los topes absolutos de antes (zona + 5, entrenador + 7, líder + 6, 60 global) son CODOS y un techo que se mueve con tu
 * equipo. Hasta el codo el rival sube exactamente como siempre (con el equipo al nivel de la zona, el juego es el de antes)
 * y, pasado el codo, sigue subiendo con una pendiente que crece con la zona:
 *
 *   hueco  = T + margen − base                       T = media de las 3 criaturas más fuertes del equipo
 *   subida = hueco · pendiente                        hasta llegar al codo
 *          = codo + (hueco − hueco del codo) · más allá(zona)       después
 *   nivel  = mín(base + subida, techo(T))           techo(T) = mín(máx, máx(diseño, T + margen del techo))
 *
 * `base` es el nivel de diseño (sorteo de la zona, equipo del gimnasio o de la Liga): nada baja de su diseño.
 * Salvajes y entrenadores suben criatura a criatura; líderes y Liga, todo el equipo lo mismo (con la media de su equipo).
 */
import { MAX_LEVEL } from './creature';

export interface RivalCeiling {
  /** Techo mientras tu equipo no lo alcanza (el diseño original llegaba a 60). */
  design: number;
  /** Por encima del diseño, ningún rival pasa de tu nivel más esto. */
  aboveTeam: number;
  /** Máximo absoluto (98: el 99 queda para el jefe final del postjuego). */
  max: number;
}

export interface RivalRule {
  /** Fracción del hueco que cierra el rival antes del codo (0,5 = la mitad, como siempre en salvajes y entrenadores). */
  slope: number;
  /** Codo (el antiguo tope): salvajes y entrenadores, niveles sobre el techo de la zona; líderes y Liga, niveles de subida. */
  knee: number;
  /** Más allá del codo: fracción del hueco que cierra, en la zona 0 y en la zona 1 (la zona se interpola). */
  beyond: readonly [number, number];
  /** Margen sobre `T`, en niveles (−1 = hasta el nivel anterior al tuyo, como siempre en salvajes y entrenadores). */
  margin: number;
  ceiling: RivalCeiling;
  /** Niveles extra del último del equipo (el as) en cuanto el equipo sube (líderes). */
  ace?: number;
  /** Revanchas de líder: suelo de diseño (+`step` por revancha hasta `max`), codo propio y margen extra por revancha desde la 2.ª. */
  rematch?: { step: number; max: number; knee: number; marginPerRematch: number };
  /**
   * Liga: margen extra de cada miembro (de Selene al Campeón), que solo entra al ir por encima de su diseño. A cero: una escalera
   * (0, 0, 1, 1, 2 o solo el Campeón +1) rompe la banda «ir 10 niveles por delante no empeora más de 5 puntos» del simulador
   * (2026-10-06); queda como campo para el Modo Desafío.
   */
  ladder?: readonly number[];
}

export type RivalRole = 'wild' | 'trainer' | 'leader' | 'league' | 'legend';

const CEILING: RivalCeiling = { design: 60, aboveTeam: 2, max: MAX_LEVEL - 1 };

export const RIVAL_RULES: Readonly<Record<RivalRole, RivalRule>> = {
  wild: { slope: 0.5, knee: 5, beyond: [0.25, 0.75], margin: -1, ceiling: CEILING },
  trainer: { slope: 0.5, knee: 7, beyond: [0.25, 0.75], margin: -1, ceiling: CEILING },
  leader: { slope: 1, knee: 6, beyond: [0.25, 1], margin: 1, ceiling: CEILING, ace: 2, rematch: { step: 3, max: 12, knee: 12, marginPerRematch: 1 } },
  league: { slope: 1, knee: 0, beyond: [1, 1], margin: 0, ceiling: CEILING, ladder: [0, 0, 0, 0, 0] },
  legend: { slope: 1, knee: 0, beyond: [1, 1], margin: 0, ceiling: CEILING },
};

/** Valores por defecto con nombre (para la interfaz y los tests). */
export const RIVAL_CAP = CEILING.max;
export const DESIGN_CEILING = CEILING.design;
export const WILD_KNEE = RIVAL_RULES.wild.knee;
export const TRAINER_KNEE = RIVAL_RULES.trainer.knee;
export const LEADER_KNEE = RIVAL_RULES.leader.knee;

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/** Techo de nivel de un rival frente a un equipo de nivel `T`. */
export function rivalCeiling(T: number, c: RivalCeiling = CEILING): number {
  return Math.min(c.max, Math.max(c.design, Math.round(T) + c.aboveTeam));
}

/** Fracción del hueco que cierra una regla más allá del codo en una zona (`rank` entre 0 y 1). */
export function rivalBeyond(rule: RivalRule, rank: number): number {
  const [a, b] = rule.beyond;
  return a + (b - a) * clamp(rank, 0, 1);
}

/** Subida con codo: lineal hasta `knee` y, pasado el codo, con la pendiente `beyond`. */
export function kneeBonus(gap: number, slope: number, knee: number, beyond: number, rnd: (x: number) => number): number {
  if (gap <= 0) return 0;
  const lin = rnd(gap * slope);
  if (lin <= knee) return lin;
  return knee + Math.round((gap - knee / slope) * beyond);
}

/**
 * Nivel de una criatura de nivel de diseño `base` (salvajes, entrenadores, legendarios). El codo está en `kneeFrom + knee`
 * (para salvajes y entrenadores, `kneeFrom` es el techo de la zona; para legendarios, su propio nivel).
 */
export function followLevel(base: number, T: number, rule: RivalRule, rank: number, kneeFrom: number): number {
  const bonus = kneeBonus(T + rule.margin - base, rule.slope, Math.max(0, kneeFrom + rule.knee - base), rivalBeyond(rule, rank), Math.floor);
  return Math.min(rivalCeiling(T, rule.ceiling), base + bonus);
}

/** Niveles que se suman a todo un equipo de diseño con media `avg` (líderes y Liga). */
export function blockBoost(avg: number, T: number, rule: RivalRule, rank: number, knee = rule.knee, extraMargin = 0, rnd: (x: number) => number = Math.round): number {
  return kneeBonus(T + rule.margin + extraMargin - avg, rule.slope, knee, rivalBeyond(rule, rank), rnd);
}

/** Subida de un líder: adaptación con codo y, en revancha, el suelo de diseño y el margen por revancha. */
export function leaderBoost(avg: number, T: number, rematch: number, rank: number, rule: RivalRule = RIVAL_RULES.leader): number {
  const rm = rule.rematch;
  if (rematch <= 0 || !rm) return blockBoost(avg, T, rule, rank);
  const adapt = blockBoost(avg, T, rule, rank, rm.knee, rm.marginPerRematch * Math.max(0, rematch - 1));
  return Math.max(Math.min(rm.max, rm.step * rematch), adapt);
}

/** Niveles extra del as de un equipo que sube. */
export const aceExtra = (boost: number, rule: RivalRule = RIVAL_RULES.leader): number => (boost > 0 ? (rule.ace ?? 0) : 0);

/**
 * Subida de un miembro de la Liga (`stage`): todo su equipo sube lo mismo; la escalera solo entra al ir por encima de su
 * diseño (como mucho, tanto como niveles vas por encima), así que con el equipo al nivel de su diseño es la Liga de siempre.
 */
export function leagueBoost(avg: number, T: number, stage: number, rule: RivalRule = RIVAL_RULES.league): number {
  const over = Math.max(0, Math.floor(T - avg));
  const step = Math.min(rule.ladder?.[stage] ?? 0, over);
  return blockBoost(avg, T, rule, 1, rule.knee, step, Math.floor);
}
