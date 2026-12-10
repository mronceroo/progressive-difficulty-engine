/**
 * Efecto neto de las habilidades por rol (docs/PLAN_HABILIDADES.md §6): las mismas celdas del simulador de dificultad, jugadas con las habilidades APAGADAS (lo de hoy) y
 * ENCENDIDAS, con la misma semilla por celda, y la diferencia en puntos de victoria de quien juega (equipo de referencia del simulador). Se agrupan como las bandas de la IA.
 */
import { GYM_ZONES, TRAINER_ZONES, ZONES, aiAhead, aiAlto, leaderCell, leagueCell, legendCell, trainerCell, wildCell, withSimFeatures, zoneScenario, type Cell } from './difficulty';
import { LEGENDS, SPECIES_LIST } from '../../src/core/data';
import { abilityHasEffect, abilityOf, withDisabledAbilities } from '../../src/core/abilities';
import { mulberry32 } from '../../src/core/rng';
import { WAVE_1, WAVE_1B, WAVE_2A, WAVE_2B, WAVE_2C, WAVE_3A, WAVE_3B, WAVE_3C, WAVE_3D, WAVE_3E, WAVE_3F, WAVE_3G, ADAPTED_1, ADAPTED_2, ADAPTED_3 } from '../../src/core/ability-effects';
import { buildLeagueTeam } from '../../src/core/league';
import { buildTowerTeam } from '../../src/core/tower';
import { buildGymTeam, rollTrainer, rollWildCreature } from '../../src/core/world';
import { leaderT, leagueT, referenceTeam, simState, zoneT } from './difficulty';
import type { Creature } from '../../src/core/types';
import { EARLY_LEADER_RANK } from '../../src/core/ai';
import { LEAGUE } from '../../src/core/league';
import { zoneRank } from '../../src/core/world';

export type Group = 'salvaje' | 'entrenador' | 'lider-temprano' | 'lider-alto' | 'liga' | 'campeon' | 'legendario';
export const GROUPS: readonly Group[] = ['salvaje', 'entrenador', 'lider-temprano', 'lider-alto', 'liga', 'campeon', 'legendario'];

export const groupOf = (c: Cell): Group => {
  if (c.role === 'salvaje') return 'salvaje';
  if (c.role === 'entrenador') return 'entrenador';
  if (c.role === 'legendario') return 'legendario';
  if (c.role === 'lider') return zoneRank(ZONES.find((z) => z.id === c.zone) ?? GYM_ZONES[0]) <= EARLY_LEADER_RANK ? 'lider-temprano' : 'lider-alto';
  return c.zone === LEAGUE[LEAGUE.length - 1].id ? 'campeon' : 'liga';
};

export const cellKey = (scenario: string, c: Cell): string => `${scenario}|${c.role}|${c.zone}|${c.T}`;

export interface Pair {
  scenario: string;
  key: string;
  group: Group;
  off: Cell;
  on: Cell;
  /** ON − OFF, en puntos. */
  delta: number;
}

const SCENARIOS: [string, () => Cell[]][] = [
  ['zona', zoneScenario],
  ['por delante (+10)', () => aiAhead()],
  ['equipos 60/75/95', () => aiAlto()],
];

/** Los escenarios con las habilidades APAGADAS (lo de hoy). No depende de qué habilidades haya: se mide una vez para todas las etapas. */
export function measureOff(): Cell[][] {
  return SCENARIOS.map(([, run]) => run());
}

/** Los mismos escenarios con las habilidades encendidas (menos las de `disable`) emparejados con los de hoy, misma semilla. */
export function measureOn(off: Cell[][], disable: readonly string[] = []): Pair[] {
  const out: Pair[] = [];
  SCENARIOS.forEach(([name, run], k) => {
    const on = withDisabledAbilities(disable, () => withSimFeatures({}, run));
    off[k].forEach((c, i) => out.push({ scenario: name, key: cellKey(name, c), group: groupOf(c), off: c, on: on[i], delta: Math.round((on[i].rate - c.rate) * 10) / 10 }));
  });
  return out;
}

/** Mide cada escenario con las habilidades apagadas y encendidas. */
export function measureAbilities(): Pair[] {
  return measureOn(measureOff());
}

/** Las oleadas de habilidades en el orden en que se hicieron (cada nueva se añade al final): para medir cada una contra hoy y contra la anterior. */
export const WAVES: readonly { name: string; ids: readonly string[] }[] = [
  { name: 'oleada 1', ids: WAVE_1 },
  { name: '1b', ids: WAVE_1B.filter((id) => id !== 'rock_head') },
  { name: 'Cabeza Roca', ids: ['rock_head'] },
  { name: '2a', ids: WAVE_2A },
  { name: '2c', ids: WAVE_2C },
  { name: '2b', ids: WAVE_2B },
  { name: '3a', ids: WAVE_3A },
  { name: '3b', ids: WAVE_3B },
  { name: '3c', ids: WAVE_3C },
  { name: '3d', ids: WAVE_3D },
  { name: '3e', ids: WAVE_3E },
  { name: '3e2', ids: WAVE_3F },
  { name: '3g', ids: WAVE_3G },
  { name: '4a', ids: ADAPTED_1 },
  { name: '4b', ids: ADAPTED_2 },
  { name: '4c', ids: ADAPTED_3 },
];

/** La 2c por grupos (cada grupo es un commit): para medir de dónde viene su efecto (`SIM_STAGES_2C=1` en `tests/abilities-stages.sim.test.ts`). */
export const WAVES_2C_GROUPS: readonly { name: string; ids: readonly string[] }[] = [
  { name: '2c estadísticas', ids: ['moxie', 'justified', 'competitive', 'defiant', 'steadfast', 'weak_armor', 'anger_point', 'download', 'simple', 'contrary', 'unaware', 'big_pecks'] },
  { name: '2c turnos', ids: ['tangled_feet', 'quick_feet', 'truant', 'defeatist', 'slow_start', 'stall', 'unburden'] },
  { name: '2c objetos', ids: ['klutz', 'gluttony', 'cheek_pouch', 'unnerve'] },
  { name: '2c huida', ids: ['arena_trap', 'shadow_tag', 'magnet_pull', 'run_away'] },
  { name: '2c entrada', ids: ['pressure', 'anticipation', 'forewarn', 'frisk'] },
];

/** Etapas acumuladas de las oleadas (para medir cada una contra hoy y contra la anterior): nombre y habilidades que aún NO cuentan en esa etapa. */
export function stagesOf(waves: readonly { name: string; ids: readonly string[] }[]): { name: string; disable: string[] }[] {
  return waves.map((w, k) => ({ name: w.name, disable: waves.slice(k + 1).flatMap((x) => x.ids) }));
}

export interface GroupStat {
  scenario: string;
  group: Group;
  cells: number;
  n: number;
  off: number;
  on: number;
  delta: number;
  /** Intervalo del 95 % de la diferencia (puntos). */
  ci: number;
  worstCell: { key: string; delta: number };
  turnsOff: number;
  turnsOn: number;
}

const r1 = (x: number): number => Math.round(x * 10) / 10;

/** Resumen por escenario y grupo (tasas ponderadas por combates). */
export function summarize(pairs: readonly Pair[]): GroupStat[] {
  const out: GroupStat[] = [];
  for (const scenario of [...new Set(pairs.map((p) => p.scenario))]) {
    for (const group of GROUPS) {
      const ps = pairs.filter((p) => p.scenario === scenario && p.group === group);
      if (ps.length === 0) continue;
      const n = ps.reduce((s, p) => s + p.off.n, 0);
      const wOff = ps.reduce((s, p) => s + p.off.wins, 0);
      const wOn = ps.reduce((s, p) => s + p.on.wins, 0);
      const a = wOff / n;
      const b = wOn / n;
      const ci = 1.96 * Math.sqrt((a * (1 - a)) / n + (b * (1 - b)) / n) * 100;
      const worst = ps.reduce((w, p) => (p.delta < w.delta ? p : w), ps[0]);
      out.push({
        scenario,
        group,
        cells: ps.length,
        n,
        off: r1(a * 100),
        on: r1(b * 100),
        delta: r1((b - a) * 100),
        ci: r1(ci),
        worstCell: { key: worst.key, delta: worst.delta },
        turnsOff: r1(ps.reduce((s, p) => s + p.off.turns * p.off.n, 0) / n),
        turnsOn: r1(ps.reduce((s, p) => s + p.on.turns * p.on.n, 0) / n),
      });
    }
  }
  return out;
}

/** Repite una celda con otro número de combates (misma semilla: la muestra grande extiende la pequeña), con las habilidades apagadas o encendidas. */
export function rerunCell(c: Cell, n: number, on: boolean): Cell {
  const run = (): Cell => {
    switch (c.role) {
      case 'salvaje':
        return wildCell(ZONES.find((z) => z.id === c.zone)!, c.T, n);
      case 'entrenador':
        return trainerCell(TRAINER_ZONES.find((z) => z.id === c.zone)!, c.T, n);
      case 'lider':
        return leaderCell(GYM_ZONES.find((z) => z.id === c.zone)!, c.T, n);
      case 'liga':
        return leagueCell(LEAGUE.findIndex((m) => m.id === c.zone), c.T, n);
      default:
        return legendCell(LEGENDS.find((l) => String(l.id) === c.zone)!, c.T, n);
    }
  };
  return on ? withSimFeatures({}, run) : run();
}

/** Intervalo del 95 % (puntos) de la diferencia entre dos tasas medidas con `n` combates cada una. */
export const diffCi95 = (offRate: number, onRate: number, n: number): number => {
  const a = offRate / 100;
  const b = onRate / 100;
  return 1.96 * Math.sqrt((a * (1 - a)) / n + (b * (1 - b)) / n) * 100;
};

/** ¿Tiene esta criatura una habilidad con efecto en esta versión? */
const active = (c: Creature): boolean => abilityHasEffect(abilityOf(c) ?? '');

/** Qué parte de las criaturas tiene una habilidad con efecto, según de dónde salgan (porcentaje; las muestras son deterministas). */
export function coverage(perCase = 300): Record<string, number> {
  const out: Record<string, number> = {};
  // el reparto teórico: cada especie con el mismo peso y cada ranura con la misma probabilidad
  out['las 721 especies (ranuras al 50 %)'] = r1((SPECIES_LIST.reduce((n, sp) => n + sp.abilities.filter((a) => abilityHasEffect(a)).length / sp.abilities.length, 0) / SPECIES_LIST.length) * 100);
  const share = (label: string, gen: () => Creature[]): void => {
    let act = 0;
    let all = 0;
    for (const c of gen()) {
      all++;
      if (active(c)) act++;
    }
    out[label] = r1((act / Math.max(1, all)) * 100);
  };
  const rng = mulberry32(42);
  share('salvajes (todas las zonas, por su reparto de apariciones)', () => ZONES.flatMap((b) => Array.from({ length: perCase }, () => rollWildCreature(simState(b, referenceTeam(zoneT(b), rng), rng), rng))));
  share('entrenadores sueltos', () => TRAINER_ZONES.flatMap((b) => Array.from({ length: perCase / 10 }, () => rollTrainer(simState(b, referenceTeam(zoneT(b), rng), rng), rng).enemies).flat()));
  share('equipos de los líderes', () => GYM_ZONES.flatMap((b) => Array.from({ length: perCase / 10 }, () => buildGymTeam(b, rng, { teamLevel: leaderT(b), rematch: 0 })).flat()));
  share('Alto Mando y Campeón', () => LEAGUE.flatMap((_, st) => Array.from({ length: perCase / 10 }, () => buildLeagueTeam(st, 0, rng, leagueT(st))).flat()));
  share('Torre (pisos 1–100)', () => Array.from({ length: 100 }, (_, i) => Array.from({ length: perCase / 100 + 1 }, () => buildTowerTeam(i + 1, rng, 60)).flat()).flat());
  share('el equipo de referencia del simulador', () => [15, 30, 45, 60, 75, 95].flatMap((T) => Array.from({ length: perCase / 3 }, () => referenceTeam(T, rng)).flat()));
  return out;
}

/**
 * Límites superiores (positivo = más fácil para el jugador, medido contra HOY) por grupo: Campeón +4 (era +3 hasta el 2026-10-14; el autor lo subió porque a escala 16 el Campeón ya estaba en ≈ +4,0
 * sin Calco: de +3 a +4 es una victoria más cada 100 intentos y sigue siendo de los más difíciles), Liga y líderes altos +5 (2026-10-12). Mismo criterio que el resto
 * de bandas: falla solo si el intervalo del 95 % queda ENTERO por encima del límite. Valen para todas las oleadas.
 */
export const UPPER_LIMITS: Partial<Record<Group, number>> = { 'lider-alto': 5, liga: 5, campeon: 4 };

/** Freno por oleada: ninguna sube al Campeón más de +1,5 puntos sobre la oleada anterior (mismo criterio del intervalo). Solo para las oleadas nuevas (`LEGACY_STAGES` ya se midieron). */
export const WAVE_BRAKE = 1.5;
export const LEGACY_STAGES: ReadonlySet<string> = new Set(['oleada 1', '1b', 'Cabeza Roca', '2a', '2c', '2c estadísticas', '2c turnos', '2c objetos', '2c huida', '2c entrada']);

/** Qué grupos superan su límite superior (el intervalo entero por encima). */
export const aboveLimits = (stats: readonly GroupStat[]): string[] =>
  stats.flatMap((s) => {
    const lim = UPPER_LIMITS[s.group];
    return lim !== undefined && s.delta - s.ci > lim ? [`${s.scenario} ${s.group}: ${s.delta} ± ${s.ci} (límite +${lim})`] : [];
  });

/** Dónde una oleada sube al Campeón más de `WAVE_BRAKE` sobre la anterior (cada lista, del mismo escenario y orden). */
export const brakeBreaks = (prev: readonly GroupStat[], next: readonly GroupStat[]): string[] =>
  next.flatMap((s, i) => (s.group === 'campeon' && s.delta - prev[i].delta - s.ci > WAVE_BRAKE ? [`${s.scenario} campeon: ${prev[i].delta} → ${s.delta} (± ${s.ci}; freno +${WAVE_BRAKE})`] : []));
