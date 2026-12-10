/**
 * Modo Desafío por rangos (docs/DISENO_MODO_DESAFIO.md): una Liga más difícil y opcional que se abre al ser Campeón. Cinco rangos (Maestro I–V); cada uno es una
 * vuelta completa a la Liga con niveles, IA y objetos propios. Su progreso (`challenge`, guardado v13) es el rango más alto superado y el intento en curso; los valores
 * de los rangos (niveles, IA, objetos y premios) viven TODOS en `CHALLENGE_RANKS` y no se guardan: cambiarlos no migra nada.
 */
import { AI_PROPOSAL, type AiRule } from './ai';
import { LEAGUE, LEAGUE_REPEAT_MONEY, LEAGUE_SIZE, buildLeagueTeam } from './league';
import { clampInt } from './limits';
import { RIVAL_RULES, type RivalRule } from './rivals';
import type { Key, Params } from '../i18n';
import type { Rng } from './rng';
import type { ChallengeState, Creature, GameState } from './types';
import type { BattleEvent } from './battle';

/** Cuántos rangos hay (Maestro I a V). */
export const MAX_RANK = 5;
/** Combates de un intento: los miembros de la Liga (Selene, Brunilda, Ámbar, Eolo y Zenit). */
export const ATTEMPT_STAGES = 5;

export const emptyChallenge = (): ChallengeState => ({ best: 0 });

/** Saneado del bloque guardado: rangos y miembro acotados, un intento de un rango aún no abierto se descarta y lo desconocido no pasa. */
export function cleanChallenge(raw: unknown): ChallengeState | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const best = clampInt(r.best, 0, MAX_RANK, 0);
  const out: ChallengeState = { best };
  const a = r.attempt;
  if (typeof a === 'object' && a !== null && !Array.isArray(a)) {
    const rank = clampInt((a as Record<string, unknown>).rank, 0, MAX_RANK, 0);
    const stage = clampInt((a as Record<string, unknown>).stage, 0, ATTEMPT_STAGES - 1, 0);
    if (rank >= 1 && rank <= best + 1) out.attempt = { rank, stage };
  }
  return out.best > 0 || out.attempt ? out : undefined;
}

// ------------------------------------------------------------------ los rangos (TODOS los valores, en un solo sitio)

/** Un rango del Desafío. Nada de esto se guarda en la partida: cambiar un valor no migra nada (docs/DISENO_MODO_DESAFIO.md §1.4). */
export interface ChallengeRank {
  /** Regla de niveles de la Liga de este rango (`margin`, `ladder`, `ceiling`…): se pasa a `leagueLevels` / `buildLeagueTeam`. */
  rule: RivalRule;
  /** IA de Selene, Brunilda, Ámbar y Eolo. */
  memberAi: AiRule;
  /** IA del Campeón (Zenit). */
  championAi: AiRule;
  /** Imán de su tipo en las seis criaturas de cada miembro (si no, los objetos son los de la Liga de un Campeón). */
  allMagnets: boolean;
  /** Premio la primera vez que se supera; repetir paga el `LEAGUE_REPEAT_MONEY` (30 %) de esto. */
  money: number;
}

const LEAGUE_AI = AI_PROPOSAL.league;
const CHAMPION_AI = AI_PROPOSAL.champion;
const BASE = RIVAL_RULES.league;
/** Regla de niveles de un rango: la de la Liga con más margen, otra escalera y otro techo (el 99 solo en el último rango). */
const rule = (margin: number, ladder: readonly number[], aboveTeam: number, max = BASE.ceiling.max): RivalRule => ({ ...BASE, margin, ladder, ceiling: { ...BASE.ceiling, aboveTeam, max } });

/**
 * Los cinco rangos. Valores de partida de docs/DISENO_MODO_DESAFIO.md §1.3; el ajuste fino sale de la medición (`docs/INFORME_MODO_DESAFIO.md`) y de la lista de
 * comprobación de `docs/PRUEBAS_EN_MOVIL.md` §24 (los rangos IV y V no se pueden medir con el bot).
 */
export const CHALLENGE_RANKS: readonly ChallengeRank[] = [
  {
    rule: rule(1, [0, 0, 0, 1, 1], 2),
    memberAi: { ...LEAGUE_AI, randomMove: 0.15, bestOnFaint: 0.35 },
    championAi: { ...CHAMPION_AI, randomMove: 0.15, bestOnFaint: 0.35 },
    allMagnets: false,
    money: 15_000,
  },
  {
    rule: rule(2, [0, 0, 1, 1, 2], 3),
    memberAi: { ...LEAGUE_AI, switchOut: CHAMPION_AI.switchOut, randomMove: 0.14, bestOnFaint: 0.5 },
    championAi: { ...CHAMPION_AI, randomMove: 0.14, bestOnFaint: 0.5 },
    allMagnets: false,
    money: 20_000,
  },
  {
    rule: rule(3, [0, 1, 1, 2, 3], 4),
    memberAi: { ...CHAMPION_AI, randomMove: 0.1, bestOnFaint: 0.7 },
    championAi: { ...CHAMPION_AI, randomMove: 0.1, bestOnFaint: 0.7 },
    allMagnets: false,
    money: 30_000,
  },
  {
    rule: rule(4, [1, 1, 2, 3, 4], 5),
    memberAi: { ...CHAMPION_AI, randomMove: 0.05, bestOnFaint: 0.9, bag: { hiperpocion: 2 } },
    championAi: { ...CHAMPION_AI, randomMove: 0.05, bestOnFaint: 0.9, bag: { hiperpocion: 3, cura_total: 1 } },
    allMagnets: true,
    money: 45_000,
  },
  {
    rule: rule(5, [1, 2, 3, 4, 5], 6, 99),
    memberAi: { ...CHAMPION_AI, randomMove: 0, bestOnFaint: 1, bag: { hiperpocion: 2, cura_total: 1 }, itemChance: 0.8 },
    championAi: { ...CHAMPION_AI, randomMove: 0, bestOnFaint: 1, bag: { hiperpocion: 3, cura_total: 2 }, itemChance: 0.8 },
    allMagnets: true,
    money: 60_000,
  },
];

/** Los equipos del Desafío parten de la Liga de un Campeón (`clears` 1: niveles de diseño +2 y los objetos de siempre). */
const CHALLENGE_CLEARS = 1;

/** Evento de mensaje del combate (el mismo que construye `battle.ts`). */
const msg = (key: Key, params?: Params): BattleEvent => (params ? { t: 'msg', key, params } : { t: 'msg', key });

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'] as const;
/** «I»…«V» (no se traduce: es el nombre del rango). */
export const rankName = (rank: number): string => ROMAN[rank] ?? String(rank);

export const rankOf = (rank: number): ChallengeRank => CHALLENGE_RANKS[clampInt(rank, 1, MAX_RANK, 1) - 1];

/** Equipo de un miembro de la Liga en un rango. */
export function challengeTeam(rank: number, stage: number, rng: Rng, teamLvl: number | undefined, abilitiesOn: boolean): Creature[] {
  const r = rankOf(rank);
  return buildLeagueTeam(stage, CHALLENGE_CLEARS, rng, teamLvl, abilitiesOn, { rule: r.rule, allMagnets: r.allMagnets });
}

/** Regla de IA del miembro `stage` en un rango (`BattleOpts.ai`). */
export const challengeAi = (rank: number, stage: number): AiRule => (stage >= LEAGUE_SIZE - 1 ? rankOf(rank).championAi : rankOf(rank).memberAi);

// ------------------------------------------------------------------ cuándo se abre y el intento

/** El Desafío se abre al ganar la Liga (la partida real, no una carrera Nuzlocke). El interruptor lo mira la interfaz. */
export const challengeOpen = (s: GameState): boolean => (s.league?.clears ?? 0) >= 1 && !s.nuzlocke;

export const challengeOf = (s: GameState): ChallengeState => s.challenge ?? emptyChallenge();

export type RankStatus = 'locked' | 'available' | 'cleared';

/** Estado de un rango: superado, disponible (el siguiente al más alto superado) o bloqueado. */
export function rankStatus(s: GameState, rank: number): RankStatus {
  const best = challengeOf(s).best;
  return rank <= best ? 'cleared' : rank === best + 1 ? 'available' : 'locked';
}

/** Empieza un intento (desde Selene) de un rango abierto: el siguiente al superado o uno ya superado. Sustituye un intento anterior. */
export function startAttempt(s: GameState, rank: number): boolean {
  if (!challengeOpen(s) || !Number.isInteger(rank) || rank < 1 || rank > MAX_RANK || rank > challengeOf(s).best + 1) return false;
  (s.challenge ??= emptyChallenge()).attempt = { rank, stage: 0 };
  return true;
}

/** Abandona el intento en curso: no cuesta nada y no toca el rango superado. */
export function abandonAttempt(s: GameState): void {
  if (s.challenge) delete s.challenge.attempt;
}

/** Combate al que toca en el intento en curso (undefined si no hay). */
export const attemptOf = (s: GameState): { rank: number; stage: number } | undefined => s.challenge?.attempt;

/**
 * Fin de un combate ganado de un intento (la rama de `endBattle`): avanza al miembro siguiente o, tras el último, supera el rango. El premio de la primera vez entra una
 * sola vez (`rank > best`); repetir un rango paga el 30 %. No toca `league` ni el dinero por combate ni las victorias.
 */
export function awardChallenge(s: GameState, c: { rank: number; stage: number }, ev: BattleEvent[]): void {
  const ch = s.challenge;
  const at = ch?.attempt;
  const { rank: r, stage } = c; // copia: `c` puede ser el propio intento guardado, que se modifica más abajo
  if (!ch || !at || at.rank !== r || at.stage !== stage) return; // un combate que ya no es el del intento (o repetido) no cuenta
  const rank = rankName(r);
  if (stage < LEAGUE_SIZE - 1) {
    at.stage = stage + 1;
    const n = LEAGUE_SIZE - 1 - stage;
    ev.push(msg(n === 1 ? 'battle.challenge.beaten.one' : 'battle.challenge.beaten.other', { name: LEAGUE[stage].name, n, rank }));
    return;
  }
  delete ch.attempt;
  const first = r > ch.best;
  const money = first ? rankOf(r).money : Math.floor(rankOf(r).money * LEAGUE_REPEAT_MONEY);
  if (first) ch.best = r;
  s.player.money += money;
  ev.push({ t: 'fx', kind: 'badge' }, msg(first ? 'battle.challenge.cleared' : 'battle.challenge.repeat', { rank, money }));
}

/** Fin de un combate perdido de un intento: el intento termina (hay que volver a empezar el rango), sin perder dinero y sin tocar el rango superado. */
export function loseChallenge(s: GameState, c: { rank: number; stage: number }, ev: BattleEvent[]): void {
  if (s.challenge?.attempt?.rank !== c.rank) return;
  delete s.challenge.attempt;
  ev.push(msg('battle.challenge.lost', { rank: rankName(c.rank) }));
}
