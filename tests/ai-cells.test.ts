/**
 * Medición precisa de celdas sueltas de la IA (docs/INFORME_IA.md, «Medición precisa»). NO se ejecuta en `npm test`: solo con SIM_CELLS.
 *
 *   SIM_CELLS="liga|eolo|57,lider|coliseo|54" SIM_N=300000 SIM_VARIANTS_CELLS="hoy,G,G·D1,G·mixto" SIM_OUT=salida.json npx vitest run tests/ai-cells.test.ts
 *
 * Cada celda es `rol|zona|T` (como en las bandas). La semilla de una celda es fija, así que los primeros 2000 combates son los mismos que miden las bandas.
 * Devuelve, por celda y variante, victorias del jugador y turnos; la diferencia frente a «hoy» lleva el intervalo del 95 % (sin emparejar).
 */
import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { GYM_ZONES, leaderCell, leagueCell, withAi, type Cell } from './sim/difficulty';
import { LEAGUE } from '../src/core/league';
import { ruleFor, type Variant } from './sim/ai-variants';

const cellOf = (key: string, n: number): Cell => {
  const [role, zone, T] = key.split('|');
  if (role === 'lider') return leaderCell(GYM_ZONES.find((b) => b.id === zone)!, Number(T), n);
  return leagueCell(LEAGUE.findIndex((m) => m.id === zone), Number(T), n);
};

it.skipIf(!process.env.SIM_CELLS)(
  'medición precisa de celdas',
  () => {
    const n = Number(process.env.SIM_N ?? '100000');
    const variants = (process.env.SIM_VARIANTS_CELLS ?? 'hoy,G').split(',') as Variant[];
    const out: Record<string, Record<string, Cell>> = {};
    for (const key of process.env.SIM_CELLS!.split(',')) {
      out[key] = {};
      for (const v of variants) {
        out[key][v] = withAi((role) => ruleFor(role, v), () => cellOf(key, n));
        console.log(`${key} ${v}: ${out[key][v].rate} % (${out[key][v].turns} turnos)`);
      }
    }
    if (process.env.SIM_OUT) writeFileSync(process.env.SIM_OUT, JSON.stringify(out));
  },
  7_200_000,
);
