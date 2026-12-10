/**
 * Efecto neto de las habilidades por rol frente a hoy (docs/PLAN_HABILIDADES.md §6). Va con los tests de simulación (`npm run test:sim`).
 *
 * Las mismas celdas del simulador (salvajes, entrenadores, líderes, Alto Mando, Campeón, legendarios, y la Torre) jugadas con las habilidades apagadas (lo de hoy; las
 * referencias de `baseline.json`, `ai-reference.json` y `tower-reference.json` siguen siendo las de siempre; la Torre de las habilidades usa `tower-reference-habilidades.json`) y encendidas. El bot del simulador, con las habilidades
 * encendidas, no repite un ataque que el rival anula (lo que haría cualquier jugador). Bandas (las mismas de siempre):
 *  - salvajes, entrenadores, líderes de las primeras zonas y legendarios: el cambio de un grupo, como mucho ±5 puntos (falla solo si el intervalo del 95 % queda entero fuera); salvajes ≥ 90 % y entrenadores ≥ 80 % con ellas;
 *  - líderes altos, Alto Mando y Campeón: ningún grupo empeora más de 10 puntos y ninguna celda tampoco (una celda por debajo se confirma con 20.000 combates por lado y solo
 *    falla si el intervalo del 95 % queda entero por debajo de −10, como `judgeCell` de las bandas de la IA);
 *  - turnos: como mucho un 20 % más por grupo;
 *  - Torre: cada celda (equipo × 10 pisos) a ±10 puntos de `tower-reference-habilidades.json` (confirmación con 15.000 combates).
 * `SIM_ABILITIES=archivo.md` escribe el informe. `SIM_SCALE=4` mide con más combates por celda (como el informe de la IA).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { towerCells as towerCellsFor } from './sim/tower';
import { setMatchAbilityShare, withSimFeatures } from './sim/difficulty';
import { aboveLimits, coverage, diffCi95, measureAbilities, rerunCell, summarize, type GroupStat, type Pair } from './sim/abilities';
import { cellKey, diffCi, judgeTowerCell, towerCell, towerCells, TOWER_TEAMS, type TowerCell } from './sim/tower';

// el equipo de referencia lleva habilidades con efecto en la proporción real del juego (6b del plan, §13); sin habilidades el combate es el mismo
setMatchAbilityShare(true);

const BAND_FLAT = 5;
const MAX_DROP = 10;
const MAX_TURNS_UP = 20;
const CONFIRM_N = 20_000;
const TOWER_PER_FLOOR = 80;
const TOWER_CONFIRM_PER_FLOOR = 1500;
const TOWER_BAND = 10;

const FLAT = new Set(['salvaje', 'entrenador', 'lider-temprano', 'legendario']);
const DROP_ONLY = new Set(['lider-alto', 'liga', 'campeon']);

/**
 * Referencia de la Torre CON HABILIDADES APAGADAS y el equipo de referencia de las mediciones de habilidades (`ABILITY_REFERENCE_LINES`): 10.000 combates por celda.
 * Se rehace solo a propósito:  GEN_TOWER_REF_ABIL=1 SIM_NOTE="motivo" npx vitest run tests/abilities.sim.test.ts  (≈ 2,5 min).
 */
const TOWER_REF_FILE = 'tests/fixtures/difficulty/tower-reference-habilidades.json';
const GEN_REF = !!process.env.GEN_TOWER_REF_ABIL;
if (GEN_REF) {
  describe('rehace la referencia de la Torre de las habilidades (solo a propósito)', () => {
    it('escribe el archivo', () => {
      const cells = towerCellsFor(1000, 1);
      const note = `${new Date().toISOString().slice(0, 10)}: ${process.env.SIM_NOTE ?? ''}`.trim();
      writeFileSync(TOWER_REF_FILE, JSON.stringify({ note, perFloor: 1000, cells }, null, 1) + '\n');
    }, 3_600_000);
  });
}

let pairs: Pair[];
let stats: GroupStat[];
let tower: { ref: TowerCell; on: TowerCell }[];
let cover: Record<string, number>;

beforeAll(() => {
  if (GEN_REF) return;
  pairs = measureAbilities();
  stats = summarize(pairs);
  const ref = new Map((JSON.parse(readFileSync(TOWER_REF_FILE, 'utf8')).cells as TowerCell[]).map((c) => [cellKey(c), c]));
  tower = withSimFeatures({}, () => towerCells(TOWER_PER_FLOOR)).map((on) => ({ ref: ref.get(cellKey(on))!, on }));
  cover = coverage();
  if (process.env.SIM_ABILITIES) writeFileSync(process.env.SIM_ABILITIES, report());
}, 1_800_000);

function report(): string {
  const out: string[] = ['## Habilidades (oleada 1) · efecto neto por rol frente a hoy', ''];
  out.push('Victorias del equipo de referencia del simulador (bot que no repite lo que el rival anula), con las habilidades apagadas (hoy) y encendidas.', '');
  out.push('| Escenario | Grupo | Celdas | Combates | Hoy % | Con habilidades % | Δ puntos | ±IC 95 % | Peor celda (Δ) | Turnos hoy → con |', '|---|---|---|---|---|---|---|---|---|---|');
  for (const s of stats) out.push(`| ${s.scenario} | ${s.group} | ${s.cells} | ${s.n} | ${s.off} | ${s.on} | ${s.delta} | ${s.ci} | ${s.worstCell.key.split('|').slice(2).join('·')} (${s.worstCell.delta}) | ${s.turnsOff} → ${s.turnsOn} |`);
  out.push('', '### Torre (equipo × 10 pisos; referencia = hoy, 10.000 combates por celda)', '', `| Pisos | ${TOWER_TEAMS.map((T) => `T${T}`).join(' | ')} |`, `|---|${TOWER_TEAMS.map(() => '---').join('|')}|`);
  for (let w = 0; w < 10; w++) {
    const row = TOWER_TEAMS.map((T) => {
      const t = tower.find((x) => x.on.T === T && x.on.from === w * 10 + 1)!;
      return `${Math.round(t.ref.rate)} → ${Math.round(t.on.rate)} (${t.on.rate - t.ref.rate >= 0 ? '+' : ''}${Math.round(t.on.rate - t.ref.rate)})`;
    });
    out.push(`| ${w * 10 + 1}–${w * 10 + 10} | ${row.join(' | ')} |`);
  }
  const tw = tower.map((t) => t.on.rate - t.ref.rate);
  out.push('', `Torre: Δ medio ${(tw.reduce((a, b) => a + b, 0) / tw.length).toFixed(1)} puntos; mayor caída ${Math.min(...tw).toFixed(1)}; mayor subida ${Math.max(...tw).toFixed(1)}.`, '', '### Criaturas con una habilidad con efecto en esta versión', '', '| Origen | % con efecto |', '|---|---|');
  for (const [k, v] of Object.entries(cover)) out.push(`| ${k} | ${v} % |`);
  return out.join('\n') + '\n';
}

describe.skipIf(GEN_REF)('habilidades · efecto neto por rol frente a hoy', () => {
  it('salvajes, entrenadores, líderes de las primeras zonas y legendarios: el grupo cambia como mucho ±5 puntos; salvajes ≥ 90 % y entrenadores ≥ 80 % con habilidades', () => {
    const problems: string[] = [];
    for (const s of stats) {
      if (!FLAT.has(s.group)) continue;
      if (Math.abs(s.delta) - s.ci > BAND_FLAT) problems.push(`${s.scenario} ${s.group}: ${s.off} → ${s.on} (${s.delta} puntos, banda ±${BAND_FLAT})`);
      if (s.group === 'salvaje' && s.on < 90) problems.push(`salvajes ${s.scenario}: ${s.on} % (< 90 %)`);
      if (s.group === 'entrenador' && s.on < 80) problems.push(`entrenadores ${s.scenario}: ${s.on} % (< 80 %)`);
    }
    expect(problems).toEqual([]);
  });

  it(`líderes altos, Alto Mando y Campeón: ningún grupo empeora más de ${MAX_DROP} puntos`, () => {
    const problems = stats.filter((s) => DROP_ONLY.has(s.group) && s.delta + s.ci < -MAX_DROP).map((s) => `${s.scenario} ${s.group}: ${s.delta} ± ${s.ci}`);
    expect(problems).toEqual([]);
  });

  it('límites superiores (más fácil que hoy): Campeón +4, Liga y líderes altos +5; falla solo si el intervalo del 95 % queda entero por encima', () => {
    expect(aboveLimits(stats)).toEqual([]);
  });

  it(`ninguna celda empeora más de ${MAX_DROP} puntos (las que lo parecen se confirman con ${CONFIRM_N} combates por lado y solo fallan si el intervalo del 95 % queda entero por debajo)`, () => {
    const problems: string[] = [];
    for (const p of pairs) {
      if (p.delta >= -MAX_DROP) continue;
      const c = p.on;
      const off = rerunCell(c, CONFIRM_N, false);
      const on = rerunCell(c, CONFIRM_N, true);
      const diff = on.rate - off.rate;
      const ci = diffCi95(off.rate, on.rate, CONFIRM_N);
      console.log(`${p.key}: muestra ${p.delta}; precisa ${diff.toFixed(1)} ± ${ci.toFixed(1)} (${CONFIRM_N} combates por lado)`);
      if (diff + ci < -MAX_DROP) problems.push(`${p.key}: ${off.rate} → ${on.rate} (${diff.toFixed(1)} ± ${ci.toFixed(1)} puntos)`);
    }
    expect(problems).toEqual([]);
  }, 1_200_000);

  it(`los combates no se alargan: como mucho un ${MAX_TURNS_UP} % más de turnos por grupo`, () => {
    expect(stats.filter((s) => s.turnsOn > s.turnsOff * (1 + MAX_TURNS_UP / 100)).map((s) => `${s.scenario} ${s.group}: ${s.turnsOff} → ${s.turnsOn}`)).toEqual([]);
  });

  it(`Torre: cada celda queda a ±${TOWER_BAND} puntos de la referencia de hoy (las que se salen se confirman con muestra grande)`, () => {
    const problems: string[] = [];
    for (const { ref, on } of tower) {
      const d = Math.round((on.rate - ref.rate) * 10) / 10;
      const j = judgeTowerCell(d, TOWER_BAND, () => {
        const big = withSimFeatures({}, () => towerCell(on.T, on.from, on.to, TOWER_CONFIRM_PER_FLOOR, 2));
        return { diff: big.rate - ref.rate, ci: diffCi(big.rate, big.n, ref.rate, ref.n), n: big.n };
      });
      if (j.confirmed) console.log(`${cellKey(on)}: muestra ${d} puntos; precisa ${Math.round(j.confirmed.diff * 10) / 10} ± ${Math.round(j.confirmed.ci * 10) / 10}: ${j.fail ? 'FALLA' : 'dentro'}`);
      if (j.fail) problems.push(`${cellKey(on)}: victorias ${ref.rate} → ${on.rate} (${d}); ${j.fail}`);
    }
    expect(problems).toEqual([]);
  }, 1_200_000);

  it('las habilidades con efecto llegan a una parte razonable de las criaturas (más del 30 %; con las oleadas nuevas la meta es el 100 %)', () => {
    for (const [k, v] of Object.entries(cover)) {
      expect(v, k).toBeGreaterThan(30);
      expect(v, k).toBeLessThanOrEqual(100);
    }
  });
});
