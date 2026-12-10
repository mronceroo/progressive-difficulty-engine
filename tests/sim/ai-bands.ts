/**
 * Bandas de la IA de entrenadores (docs/PROPUESTA_IA.md §9.3), aprobadas por el autor el 2026-10-07. Comparan la IA que usa el juego
 * (`LIVE_AI`) con la IA de antes («hoy»), medida con los mismos combates y la misma semilla (2000 por celda en líderes y Liga, 800 en
 * entrenadores) y guardada en `tests/fixtures/difficulty/ai-reference.json`:
 *
 *  - Entrenadores y líderes tempranos (rango de zona ≤ 0,3): la tasa de victorias del jugador queda a ±5 puntos de «hoy».
 *  - Líderes altos, Alto Mando y Campeón: no bajan más de 10 puntos, por rol y por celda, en todos los escenarios.
 *  - Los turnos medios por combate no suben más de un 20 %, por rol y por celda.
 *  - Una celda cuya muestra de 2000 combates cae más allá del límite NO falla todavía: con 2000 combates el ruido de una celda es de ±3 puntos. Se repite con una muestra
 *    grande (`CONFIRM_N`: la IA del juego con la misma semilla, frente a la IA de hoy medida con 1.000.000) y solo falla si el intervalo de confianza del 95 % de la diferencia queda COMPLETO por debajo
 *    del límite (`judgeCell`). El límite no se ensancha.
 *  - Una sola celda-escenario supera los 10 puntos con la medición precisa (Coliseo en la zona); su límite propio está en `EXCEPTIONS`, con la causa.
 *
 * Rehacer la referencia (solo si cambia a propósito la IA de «hoy» o el motor):  npm run sim:ia-referencia
 */
import { readFileSync } from 'node:fs';
import { GYM_ZONES, ZONES, leaderCell, leagueCell, withAi, type Cell } from './difficulty';
import { AI_TODAY_RULE, EARLY_LEADER_RANK } from '../../src/core/ai';
import { LEAGUE } from '../../src/core/league';
import { zoneRank } from '../../src/core/world';

export interface AiReference {
  note: string;
  zona: Cell[];
  ahead: Cell[];
  alto: Cell[];
}
export const REFERENCE = JSON.parse(readFileSync('tests/fixtures/difficulty/ai-reference.json', 'utf8')) as AiReference;

export type Scenario = 'zona' | 'ahead' | 'alto';
export type Group = 'entrenador' | 'lider-temprano' | 'lider-alto' | 'liga' | 'campeon';
export const groupOf = (c: Cell): Group => {
  if (c.role === 'entrenador') return 'entrenador';
  if (c.role === 'lider') return zoneRank(ZONES.find((z) => z.id === c.zone)!) <= EARLY_LEADER_RANK ? 'lider-temprano' : 'lider-alto';
  return c.zone === LEAGUE[LEAGUE.length - 1].id ? 'campeon' : 'liga';
};

export const MAX_DROP = 10;
export const EARLY_BAND = 5;
export const MAX_TURNS_UP = 20;

/**
 * Celdas-escenario que, MEDIDAS CON PRECISIÓN (1.000.000 de combates, `tests/ai-cells.test.ts`, `tests/fixtures/difficulty/ai-precise.json`), bajan más de 10 puntos con la IA
 * del juego (D4 y objetos del Alto Mando al 0,2). `measured` es la caída medida (puntos) y `limit`, la banda propia (lo medido más un margen pequeño).
 *  - Coliseo (líder de rango 0,85) en la zona, −13,3 ± 0,13: el cambio de criatura le sienta muy bien (la que entra recibe una quinta parte del daño) y suma con el azar menor y
 *    sacar la mejor al caer; ninguna pieza sola lo explica. Con D4 es más suave que con el disparador anterior (−16,7 con la misma dosis de objetos).
 * Las demás celdas que saltaban con la muestra de 2000 combates (Brunilda, Eolo, Ámbar, Selene, Pantano, Coliseo con 60) quedan DENTRO de −10 con la medición precisa: no son excepciones.
 */
export const EXCEPTIONS: Record<string, { measured: number; limit: number; why: string }> = {
  'zona|lider|coliseo|54': { measured: -13.3, limit: -14.5, why: 'Coliseo al nivel de la zona' },
};
export const exceptionLimit = (key: string): number => EXCEPTIONS[key].limit;

/** Mediciones precisas (1.000.000 de combates por celda y variante) de las celdas dudosas y del Campeón, frente a la IA de hoy. Se rehacen a propósito con `tests/ai-cells.test.ts`. */
export interface PreciseRun {
  n: number;
  wins: number;
  turns: number;
}
export const PRECISE = JSON.parse(readFileSync('tests/fixtures/difficulty/ai-precise.json', 'utf8')) as { note: string; cells: Record<string, Record<string, PreciseRun>> };

/** Diferencia (puntos de victorias del jugador y % de turnos) de una variante frente a «hoy» en una celda precisa, con el intervalo del 95 % de la diferencia de victorias. */
export function preciseDiff(key: string, variant: string): { diff: number; ci: number; turnsPct: number } {
  const cell = PRECISE.cells[key];
  const was = cell.hoy;
  const now = cell[variant];
  const p = now.wins / now.n;
  const q = was.wins / was.n;
  return { diff: (p - q) * 100, ci: 196 * Math.sqrt((p * (1 - p)) / now.n + (q * (1 - q)) / was.n), turnsPct: ((now.turns - was.turns) * 100) / was.turns };
}

/**
 * Combates de la medición de confirmación de la IA del juego, con la misma semilla de la celda. Son 50.000 y no 100.000 porque una celda de la Liga a nivel 75 simula
 * ≈ 570 combates por segundo y la suite no puede esperar minutos por cada celda; la IA de «hoy» sale de `ai-precise.json` (1.000.000 de combates) cuando la celda está allí
 * (y se mide con el mismo tamaño si no). El intervalo del 95 % queda en ± 0,45 puntos con la celda en la fixture.
 */
export const CONFIRM_N = 50_000;
export interface Confirmation {
  /** Diferencia de la tasa de victorias del jugador (juego − hoy), en puntos. */
  diff: number;
  /** Semianchura del intervalo del 95 % de esa diferencia, en puntos. */
  ci: number;
  /** Combates de la IA del juego. */
  n: number;
  /** Combates de la IA de hoy (1.000.000 si salen de `ai-precise.json`). */
  refN: number;
}

/** Repite una celda con una muestra grande con la IA del juego (`LIVE_AI`) y la compara con la IA de hoy (de la fixture precisa si la celda está en ella). */
export function confirmCell(c: Cell, n: number = CONFIRM_N): Confirmation {
  const run = (): Cell => (c.role === 'lider' ? leaderCell(GYM_ZONES.find((b) => b.id === c.zone)!, c.T, n) : leagueCell(LEAGUE.findIndex((m) => m.id === c.zone), c.T, n));
  const now = run();
  const cached = Object.entries(PRECISE.cells).find(([k]) => k.endsWith(`|${c.role}|${c.zone}|${c.T}`))?.[1].hoy;
  const was = cached ?? { ...withAi(() => AI_TODAY_RULE, run), n };
  const p = now.wins / n;
  const q = was.wins / was.n;
  return { diff: (p - q) * 100, ci: 196 * Math.sqrt((p * (1 - p)) / n + (q * (1 - q)) / was.n), n, refN: was.n };
}

/**
 * ¿Falla una celda de los grupos vigilados? `d` es su caída en la muestra de 2000 combates. Si no pasa del límite, no falla y no se repite nada. Si pasa, se confirma con `confirm`
 * y solo falla si el intervalo del 95 % queda completo por debajo del límite. Devuelve el motivo del fallo o `null`.
 */
export function judgeCell(d: number, limit: number, confirm: () => Confirmation): { fail: string | null; confirmed?: Confirmation } {
  if (d >= limit) return { fail: null };
  const m = confirm();
  const top = m.diff + m.ci;
  return top < limit ? { fail: `medición precisa ${r1(m.diff)} ± ${r1(m.ci)} puntos con ${m.n} combates (y ${m.refN} de la IA de hoy) (todo el intervalo por debajo de ${limit})`, confirmed: m } : { fail: null, confirmed: m };
}

const cellKey = (c: Cell): string => `${c.role}|${c.zone}|${c.T}`;
const pct = (now: number, was: number): number => (was === 0 ? 0 : ((now - was) / was) * 100);
const r1 = (x: number): number => Math.round(x * 10) / 10;

/** Compara las celdas medidas de un escenario con la referencia y devuelve lo que se sale de las bandas (vacío = todo bien). */
export function checkBands(scenario: Scenario, now: Cell[], confirm: (c: Cell) => Confirmation = confirmCell): string[] {
  const ref = new Map(REFERENCE[scenario].map((c) => [cellKey(c), c]));
  const problems: string[] = [];
  const sums = new Map<Group, { wins: number; refWins: number; n: number; turns: number; refTurns: number }>();
  if (now.length !== ref.size) problems.push(`hay ${now.length} celdas y la referencia tiene ${ref.size}`);
  for (const c of now) {
    const r = ref.get(cellKey(c));
    if (!r) {
      problems.push(`${scenario} ${cellKey(c)}: no está en la referencia`);
      continue;
    }
    if (r.n !== c.n) problems.push(`${scenario} ${cellKey(c)}: se midió con ${c.n} combates y la referencia con ${r.n}`);
    const g = groupOf(c);
    const d = r1(c.rate - r.rate);
    const dt = r1(pct(c.turns, r.turns));
    const key = `${scenario}|${cellKey(c)}`;
    const acc = sums.get(g) ?? { wins: 0, refWins: 0, n: 0, turns: 0, refTurns: 0 };
    acc.wins += c.wins;
    acc.refWins += r.wins;
    acc.n += c.n;
    acc.turns += c.turns * c.n;
    acc.refTurns += r.turns * r.n;
    sums.set(g, acc);
    if (g === 'lider-temprano' && Math.abs(d) > EARLY_BAND) problems.push(`${key}: victorias ${r.rate} → ${c.rate} (${d} puntos; banda ±${EARLY_BAND})`);
    if (g !== 'entrenador' && g !== 'lider-temprano') {
      const limit = key in EXCEPTIONS ? exceptionLimit(key) : -MAX_DROP;
      const j = judgeCell(d, limit, () => confirm(c));
      if (j.confirmed) console.log(`${key}: muestra ${d} puntos; precisa ${r1(j.confirmed.diff)} ± ${r1(j.confirmed.ci)} (${j.confirmed.n} combates), límite ${limit}: ${j.fail ? 'FALLA' : 'dentro'}`);
      if (j.fail) problems.push(`${key}: victorias ${r.rate} → ${c.rate} (${d} puntos en la muestra; límite ${limit}${key in EXCEPTIONS ? ', excepción aprobada' : ''}); ${j.fail}`);
    }
    if (g !== 'entrenador' && dt > MAX_TURNS_UP) problems.push(`${key}: turnos ${r.turns} → ${c.turns} (+${dt} %; máximo +${MAX_TURNS_UP} %)`);
  }
  // por rol
  for (const [g, a] of sums) {
    const d = r1(((a.wins - a.refWins) * 100) / a.n);
    const dt = r1(pct(a.turns, a.refTurns));
    if ((g === 'entrenador' || g === 'lider-temprano') && Math.abs(d) > EARLY_BAND) problems.push(`${scenario} ${g}: victorias ${d} puntos (banda ±${EARLY_BAND})`);
    if (g !== 'entrenador' && g !== 'lider-temprano' && d < -MAX_DROP) problems.push(`${scenario} ${g}: victorias ${d} puntos (máximo -${MAX_DROP})`);
    if (dt > MAX_TURNS_UP) problems.push(`${scenario} ${g}: turnos +${dt} % (máximo +${MAX_TURNS_UP} %)`);
  }
  return problems;
}
