/**
 * Celdas de la Torre infinita en el simulador (docs/PLAN_FASE_1.md §5). Una celda es un equipo de nivel T frente a una ventana de 10 pisos.
 *
 * El bot es el de `difficulty.ts`: juega cada piso con el equipo de referencia completo y curado (no usa objetos ni cambia de criatura salvo cuando cae la que
 * lucha), así que las tasas absolutas son una medida de la regla, no de lo que consigue un jugador. Lo que cuenta es la forma: hasta dónde llega cada etapa de la historia.
 * Equipos: 15 (primeras medallas), 30, 45, 60 (final de la historia), 75 y 95 (equipo máximo).
 */
import { BIOMES } from '../../src/core/data';
import { mulberry32 } from '../../src/core/rng';
import { TOWER_RULES, buildTowerTeam, type TowerRule } from '../../src/core/tower';
import { playBattle, referenceTeam, simState } from './difficulty';

export const TOWER_TEAMS: readonly number[] = [15, 30, 45, 60, 75, 95];
/** Ventanas de 10 pisos: la última acaba en el 100. */
export const TOWER_WINDOWS: readonly (readonly [number, number])[] = Array.from({ length: 10 }, (_, i) => [i * 10 + 1, i * 10 + 10] as const);

export interface TowerCell {
  T: number;
  from: number;
  to: number;
  /** Combates jugados (pisos de la ventana × combates por piso). */
  n: number;
  wins: number;
  /** Tasa de victorias del bot, en puntos (0–100, una cifra decimal). */
  rate: number;
  /** Turnos medios por combate. */
  turns: number;
  /** Nivel medio de los rivales de la ventana. */
  level: number;
}

const HOME = BIOMES[BIOMES.length - 1];

/** Combates del bot en los pisos `from`–`to` con un equipo de nivel `T`, `perFloor` por piso. `salt` cambia la semilla (la confirmación no repite la muestra). */
export function towerCell(T: number, from: number, to: number, perFloor: number, salt = 0, rule: TowerRule = TOWER_RULES): TowerCell {
  const rng = mulberry32(5000 + T * 7 + from + salt * 100003);
  let wins = 0;
  let turns = 0;
  let level = 0;
  let n = 0;
  for (let f = from; f <= to; f++) {
    for (let i = 0; i < perFloor; i++) {
      const s = simState(HOME, referenceTeam(T, rng), rng);
      s.tower = { best: 0, floor: f, checkpoint: 0, claimed: [] };
      const enemies = buildTowerTeam(f, rng, T, rule);
      level += enemies[0].level;
      const r = playBattle(s, enemies, 'trainer', rng, { tower: f });
      if (r.win) wins++;
      turns += r.turns;
      n++;
    }
  }
  return { T, from, to, n, wins, rate: Math.round((wins * 1000) / n) / 10, turns: Math.round((turns * 10) / n) / 10, level: Math.round((level * 10) / n) / 10 };
}

/** Todas las celdas (6 equipos × 10 ventanas). */
export function towerCells(perFloor: number, salt = 0, rule: TowerRule = TOWER_RULES): TowerCell[] {
  return TOWER_TEAMS.flatMap((T) => TOWER_WINDOWS.map(([a, b]) => towerCell(T, a, b, perFloor, salt, rule)));
}

export const cellKey = (c: Pick<TowerCell, 'T' | 'from' | 'to'>): string => `${c.T}|${c.from}-${c.to}`;

/** Intervalo del 95 % (en puntos) de la diferencia entre dos tasas medidas con `n1` y `n2` combates. */
export function diffCi(p1: number, n1: number, p2: number, n2: number): number {
  const a = p1 / 100;
  const b = p2 / 100;
  return 1.96 * Math.sqrt((a * (1 - a)) / n1 + (b * (1 - b)) / n2) * 100;
}

export interface Confirmation {
  diff: number;
  ci: number;
  n: number;
}

/**
 * ¿Falla una celda? `d` es su diferencia con la referencia en la muestra pequeña. Si cabe en la banda, no falla y no se repite nada. Si no cabe, se confirma con una muestra
 * grande (`confirm`) y solo falla si el intervalo del 95 % de la diferencia queda ENTERO fuera de la banda (±`band`). La banda no se ensancha.
 */
export function judgeTowerCell(d: number, band: number, confirm: () => Confirmation): { fail: string | null; confirmed?: Confirmation } {
  if (Math.abs(d) <= band) return { fail: null };
  const m = confirm();
  const outside = m.diff - m.ci > band || m.diff + m.ci < -band;
  return outside ? { fail: `medición precisa ${r1(m.diff)} ± ${r1(m.ci)} puntos con ${m.n} combates (todo el intervalo fuera de ±${band})`, confirmed: m } : { fail: null, confirmed: m };
}
const r1 = (x: number): number => Math.round(x * 10) / 10;

/** Hasta qué piso llega un equipo: último piso de las ventanas seguidas desde el 1 cuya tasa llega a `min`, y último piso de cualquier ventana que la alcanza. */
export function reach(cells: readonly TowerCell[], T: number, min: number): { streak: number; last: number } {
  const row = cells.filter((c) => c.T === T).sort((a, b) => a.from - b.from);
  let streak = 0;
  let last = 0;
  let broken = false;
  for (const c of row) {
    if (c.rate >= min) {
      last = c.to;
      if (!broken) streak = c.to;
    } else broken = true;
  }
  return { streak, last };
}

/** Informe en Markdown: tasa de victorias, nivel de los rivales y turnos por equipo y ventana, y hasta dónde llega cada equipo. */
export function towerReport(cells: readonly TowerCell[]): string {
  const out: string[] = ['## Torre infinita en el simulador', '', `Bot sin objetos, equipo de referencia de 6 criaturas curado en cada piso. ${cells[0]?.n ?? 0} combates por celda.`, ''];
  out.push(`| Pisos | ${TOWER_TEAMS.map((T) => `T${T}`).join(' | ')} |`, `|---|${TOWER_TEAMS.map(() => '---').join('|')}|`);
  for (const [a, b] of TOWER_WINDOWS) {
    out.push(`| ${a}–${b} | ${TOWER_TEAMS.map((T) => { const c = cells.find((x) => x.T === T && x.from === a)!; return `L${Math.round(c.level)} · ${Math.round(c.rate)} % · ${c.turns} t`; }).join(' | ')} |`);
  }
  out.push('', '| Equipo | Seguidas con ≥ 70 % | Seguidas con ≥ 50 % | Último piso con ≥ 25 % |', '|---|---|---|---|');
  for (const T of TOWER_TEAMS) out.push(`| ${T} | ${reach(cells, T, 70).streak} | ${reach(cells, T, 50).streak} | ${reach(cells, T, 25).last} |`);
  return out.join('\n') + '\n';
}
