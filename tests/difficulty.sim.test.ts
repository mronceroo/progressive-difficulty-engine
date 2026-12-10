/**
 * Dificultad (punto 4): tasa de victorias de un equipo de referencia contra los rivales que genera el juego, con el
 * simulador de `tests/sim/difficulty.ts`. Bandas acordadas con el autor (2026-10-06):
 *
 *  1. Equipo al nivel de la zona, contra la línea base (`tests/fixtures/difficulty/baseline.json`, medida con las reglas de
 *     nivel del punto 4 y la IA de antes de la IA de entrenadores). Aquí se comparan los roles que la IA nueva casi no toca: salvajes,
 *     legendarios y entrenadores. Los líderes, el Alto Mando y el Campeón tienen sus propias bandas en `tests/ai-bands-*.test.ts`:
 *       · el nivel medio de los rivales queda a ±1 del de la línea base (es determinista);
 *       · la tasa de victorias queda a ±5 puntos (200 combates por celda en salvajes y entrenadores, 500 en líderes, Liga,
 *         legendarios e isla). Las celdas con línea base < 10 % solo se comparan en niveles.
 *  2. Salvajes ≥ 90 % y entrenadores ≥ 80 %, absolutas, con equipos desde el nivel de la zona hasta 60 niveles por encima.
 *  3. Ir por delante nunca empeora: con el equipo 10 niveles por encima, la tasa no baja más de 5 puntos respecto a la del
 *     equipo al nivel de la zona.
 *
 * Rehacer la línea base (solo a propósito, con motivo):  npm run sim:linea-base -- --motivo "…"   (scripts/sim.mjs)
 * Informe (línea base frente a reglas actuales, +10 niveles y por encima del 60):  npm run sim:informe -- informe.md
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { AHEAD, REFERENCE_LINES, aheadScenario, highScenario, referenceSpeciesOk, referenceTeam, stageFor, sweepScenario, zoneScenario, type Cell } from './sim/difficulty';
import { speciesPower } from '../src/core/data';
import { mulberry32 } from '../src/core/rng';

const TOLERANCE = 5;
const LEVEL_TOLERANCE = 1;
const MIN_TRACKED_RATE = 10;
const BASELINE = 'tests/fixtures/difficulty/baseline.json';
const key = (c: Cell) => `${c.role}:${c.zone}:${c.T}`;
/**
 * ¿Es una celda que se compara con la línea base a ±5? Los líderes (todos) y la Liga tienen sus bandas en `tests/ai-bands-*.test.ts`, medidas con
 * 2000 combates por celda: con los 500 de aquí el ruido de una celda (±3 puntos por cada lado) hace saltar el ±5 sin que haya un cambio real.
 */
const vsBaseline = (c: Cell): boolean => c.role === 'salvaje' || c.role === 'legendario' || c.role === 'entrenador';

/** Informe en Markdown (SIM_REPORT): línea base frente a las reglas actuales, con el veredicto de cada banda. */
function report(zone: Cell[], ahead: Cell[], sweep: Cell[]): string {
  const base = new Map<string, Cell>((JSON.parse(readFileSync(BASELINE, 'utf8')).cells as Cell[]).map((c) => [key(c), c]));
  const aheadBy = new Map(ahead.map((c) => [`${c.role}:${c.zone}`, c]));
  const out: string[] = ['## 1. Equipo al nivel de la zona: línea base → reglas actuales', ''];
  out.push('| Rol | Zona | T | Nivel rival | % victorias | Δ nivel | Δ puntos | Banda | +10 niveles: % | Δ vs. zona |');
  out.push('|---|---|---|---|---|---|---|---|---|---|');
  let bad = 0;
  for (const c of zone) {
    const b = base.get(key(c))!;
    const dl = Math.round((c.rivalLevel - b.rivalLevel) * 10) / 10;
    const dp = Math.round((c.rate - b.rate) * 10) / 10;
    const okL = Math.abs(dl) <= LEVEL_TOLERANCE;
    const okR = b.rate < MIN_TRACKED_RATE || Math.abs(dp) <= TOLERANCE;
    const a = aheadBy.get(`${c.role}:${c.zone}`);
    const okA = !a || a.rate >= c.rate - TOLERANCE;
    if (!okL || !okR || !okA) bad++;
    out.push(`| ${c.role} | ${c.zone} | ${c.T} | ${b.rivalLevel} → ${c.rivalLevel} | ${b.rate} → ${c.rate} | ${dl} ${okL ? '' : '✗'} | ${dp} ${okR ? '' : '✗'} | ${b.rate < MIN_TRACKED_RATE ? 'solo niveles' : ''} | ${a ? a.rate : '—'} | ${a ? Math.round((a.rate - c.rate) * 10) / 10 : '—'} ${okA ? '' : '✗'} |`);
  }
  out.push('', `Celdas fuera de banda: ${bad} de ${zone.length}.`, '');
  const abs = [...zone, ...sweep].filter((c) => (c.role === 'salvaje' && c.rate < 90) || (c.role === 'entrenador' && c.rate < 80));
  out.push(`## 2. Bandas absolutas (salvajes ≥ 90 %, entrenadores ≥ 80 %): ${abs.length === 0 ? 'se cumplen en las ' + (zone.length + sweep.length) + ' celdas' : 'FALLAN ' + abs.map((c) => `${key(c)}=${c.rate}`).join(', ')}`, '');
  if (process.env.SIM_HIGH) {
    out.push('## 3. Por encima del 60 (informativo)', '', '| Rol | Zona | T | Nivel rival | % victorias |', '|---|---|---|---|---|');
    for (const c of highScenario()) out.push(`| ${c.role} | ${c.zone} | ${c.T} | ${c.rivalLevel} | ${c.rate} |`);
  }
  return out.join('\n') + '\n';
}

describe('equipo de referencia del simulador', () => {
  it('usa la etapa de evolución que corresponde a cada nivel, no siempre la forma final', () => {
    expect(referenceSpeciesOk()).toBe(true);
    expect(stageFor([1, 2, 3], 10)).toBe(1);
    expect(stageFor([1, 2, 3], 16)).toBe(2);
    expect(stageFor([1, 2, 3], 40)).toBe(3);
    expect(stageFor([147, 148, 149], 54)).toBe(148);
    expect(stageFor([147, 148, 149], 55)).toBe(149);
    for (const T of [5, 10, 15, 20, 30, 40, 55, 60, 98]) {
      const team = referenceTeam(T, mulberry32(T));
      expect(team).toHaveLength(6);
      expect(new Set(team.map((c) => REFERENCE_LINES.findIndex((l) => l.includes(c.species)))).size).toBe(6);
      for (const c of team) {
        const line = REFERENCE_LINES.find((l) => l.includes(c.species))!;
        expect(c.species, `T=${T}`).toBe(stageFor(line, T));
        expect(c.level).toBe(T);
        expect(speciesPower(c.species)).toBeLessThanOrEqual(Math.max(T, speciesPower(line[0])));
      }
    }
  });
});

describe('dificultad', () => {
  let zone: Cell[];
  let ahead: Cell[];
  let sweep: Cell[];
  beforeAll(() => {
    zone = zoneScenario();
    ahead = aheadScenario();
    sweep = sweepScenario();
    if (process.env.GEN_BASELINE) {
      if (!existsSync('tests/fixtures/difficulty')) mkdirSync('tests/fixtures/difficulty', { recursive: true });
      writeFileSync(BASELINE, JSON.stringify({ note: process.env.SIM_NOTE ?? 'Reglas de rivales anteriores al punto 4 (equipo al nivel de la zona).', cells: zone }, null, 1) + '\n');
    }
    if (process.env.SIM_REPORT) writeFileSync(process.env.SIM_REPORT, report(zone, ahead, sweep));
  }, 300_000);

  it('al nivel de la zona: niveles de los rivales a ±1 de la línea base y tasa de victorias a ±5 puntos', () => {
    const base = new Map<string, Cell>((JSON.parse(readFileSync(BASELINE, 'utf8')).cells as Cell[]).map((c) => [key(c), c]));
    const off: string[] = [];
    for (const c of zone) {
      if (!vsBaseline(c)) continue;
      const b = base.get(key(c));
      if (!b) {
        off.push(`${key(c)}: no está en la línea base`);
        continue;
      }
      if (Math.abs(c.rivalLevel - b.rivalLevel) > LEVEL_TOLERANCE) off.push(`${key(c)}: nivel ${b.rivalLevel} → ${c.rivalLevel}`);
      if (b.rate >= MIN_TRACKED_RATE && Math.abs(c.rate - b.rate) > TOLERANCE) off.push(`${key(c)}: victorias ${b.rate} → ${c.rate}`);
    }
    expect(off).toEqual([]);
    expect(zone.length).toBe(base.size);
  });

  it('salvajes ≥ 90 % y entrenadores ≥ 80 % con equipos desde el nivel de la zona hasta muy por encima', () => {
    const low = [...zone, ...sweep]
      .filter((c) => (c.role === 'salvaje' && c.rate < 90) || (c.role === 'entrenador' && c.rate < 80))
      .map((c) => `${key(c)}: ${c.rate} %`);
    expect(low).toEqual([]);
    expect(sweep.length).toBeGreaterThan(100);
  });

  it(`ir ${AHEAD} niveles por delante nunca empeora más de ${TOLERANCE} puntos`, () => {
    const at = new Map(zone.map((c) => [`${c.role}:${c.zone}`, c]));
    const worse: string[] = [];
    for (const a of ahead) {
      const z = at.get(`${a.role}:${a.zone}`)!;
      if (a.rate < z.rate - TOLERANCE) worse.push(`${a.role}:${a.zone}: ${z.rate} (T=${z.T}) → ${a.rate} (T=${a.T})`);
    }
    expect(worse).toEqual([]);
    expect(ahead.length).toBeGreaterThan(70);
  });
});
