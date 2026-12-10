/**
 * Torre infinita en el simulador (docs/PLAN_FASE_1.md §5). Va con los tests de simulación (`npm run test:sim`).
 *
 * Celdas: equipos de nivel 15, 30, 45, 60, 75 y 95 frente a ventanas de 10 pisos (`tests/sim/tower.ts`). La referencia está en `tests/fixtures/difficulty/tower-reference.json`
 * (10.000 combates por celda, hecha con la curva de nivel de `TOWER_RULES`: mínimo 4 + 0,6 por piso + 2 en cada punto de control, techo 98).
 *
 *  - Cada celda queda a ±10 puntos de la referencia. Con la muestra de 800 combates el ruido de una celda es de ±3 puntos; una que se sale NO falla todavía: se repite con una
 *    muestra grande (`CONFIRM_PER_FLOOR`, otra semilla) y solo falla si el intervalo del 95 % de la diferencia queda ENTERO fuera de la banda (`judgeTowerCell`). La banda no se ensancha.
 *  - Los turnos medios de una celda no pasan de 22 (el Campeón, ≈ 17–18).
 *  - La Torre marca cuánto avanza cada etapa de la historia: los equipos flojos tienen un muro (por encima de él, ≤ 15 %), los dos equipos máximos llegan al 100 con ≥ 25 %
 *    y el último piso con ≥ 25 % no baja al subir de equipo.
 *
 * Rehacer la referencia (solo si cambia a propósito la curva o el motor):  npm run sim:torre-referencia -- --motivo "…"
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { TOWER_TEAMS, TOWER_WINDOWS, cellKey, diffCi, judgeTowerCell, reach, towerCell, towerCells, towerReport, type TowerCell } from './sim/tower';

const REFERENCE_FILE = 'tests/fixtures/difficulty/tower-reference.json';
const PER_FLOOR = 80;
const CONFIRM_PER_FLOOR = 1500;
const REFERENCE_PER_FLOOR = 1000;
const BAND = 10;
const MAX_TURNS = 22;
/** Primer piso por encima del muro de cada equipo flojo: desde aquí, ≤ 15 %. */
const WALL: Record<number, number> = { 15: 20, 30: 40, 45: 50, 60: 80 };
const WALL_MAX = 15;

interface TowerReference {
  note: string;
  perFloor: number;
  cells: TowerCell[];
}

describe('Torre infinita en el simulador', () => {
  if (process.env.GEN_TOWER_REF) {
    it('rehace la referencia (solo a propósito)', () => {
      const cells = towerCells(REFERENCE_PER_FLOOR, 1);
      const note = `${new Date().toISOString().slice(0, 10)}: ${process.env.SIM_NOTE ?? ''}`.trim();
      writeFileSync(REFERENCE_FILE, JSON.stringify({ note, perFloor: REFERENCE_PER_FLOOR, cells } satisfies TowerReference, null, 1) + '\n');
      if (process.env.SIM_REPORT) writeFileSync(process.env.SIM_REPORT, towerReport(cells));
    }, 3_600_000);
    return;
  }

  const reference = JSON.parse(readFileSync(REFERENCE_FILE, 'utf8')) as TowerReference;
  const ref = new Map(reference.cells.map((c) => [cellKey(c), c]));
  let cells: TowerCell[];
  beforeAll(() => {
    cells = towerCells(PER_FLOOR);
    if (process.env.SIM_REPORT) writeFileSync(process.env.SIM_REPORT, towerReport(cells));
  }, 600_000);

  it('la referencia tiene las 60 celdas (6 equipos × 10 ventanas)', () => {
    expect(reference.cells).toHaveLength(TOWER_TEAMS.length * TOWER_WINDOWS.length);
    for (const c of cells) expect(ref.has(cellKey(c)), cellKey(c)).toBe(true);
  });

  it(`cada celda queda a ±${BAND} puntos de la referencia (las que se salen se confirman con una muestra grande)`, () => {
    const problems: string[] = [];
    for (const c of cells) {
      const r = ref.get(cellKey(c))!;
      const d = Math.round((c.rate - r.rate) * 10) / 10;
      const j = judgeTowerCell(d, BAND, () => {
        const big = towerCell(c.T, c.from, c.to, CONFIRM_PER_FLOOR, 2);
        return { diff: big.rate - r.rate, ci: diffCi(big.rate, big.n, r.rate, r.n), n: big.n };
      });
      if (j.confirmed) console.log(`${cellKey(c)}: muestra ${d} puntos; precisa ${Math.round(j.confirmed.diff * 10) / 10} ± ${Math.round(j.confirmed.ci * 10) / 10} (${j.confirmed.n} combates), banda ±${BAND}: ${j.fail ? 'FALLA' : 'dentro'}`);
      if (j.fail) problems.push(`${cellKey(c)}: victorias ${r.rate} → ${c.rate} (${d} puntos en la muestra); ${j.fail}`);
    }
    expect(problems).toEqual([]);
  }, 1_200_000);

  it(`los combates no se alargan: como mucho ${MAX_TURNS} turnos de media por celda`, () => {
    expect(cells.filter((c) => c.turns > MAX_TURNS).map((c) => `${cellKey(c)}: ${c.turns} turnos`)).toEqual([]);
  });

  it('la Torre marca el avance de la historia: los equipos flojos tienen su muro y hasta dónde llega cada equipo crece con él', () => {
    for (const [T, wall] of Object.entries(WALL)) {
      const above = cells.filter((c) => c.T === Number(T) && c.from > wall);
      expect(above.length).toBeGreaterThan(0);
      expect(above.filter((c) => c.rate > WALL_MAX).map((c) => `${cellKey(c)}: ${c.rate} %`), `equipo ${T}: por encima del piso ${wall}`).toEqual([]);
    }
    for (const T of [75, 95]) expect(reach(cells, T, 25).last, `equipo ${T}`).toBe(100);
    for (const T of [15, 30, 45, 60, 75, 95]) expect(reach(cells, T, 70).streak, `equipo ${T}: pisos seguidos con ≥ 70 %`).toBeGreaterThan(0);
    const lasts = TOWER_TEAMS.map((T) => reach(cells, T, 25).last);
    for (let i = 1; i < lasts.length; i++) expect(lasts[i], `equipo ${TOWER_TEAMS[i]}`).toBeGreaterThanOrEqual(lasts[i - 1]);
  });
});
