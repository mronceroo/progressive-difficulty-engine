/**
 * Lógica de las bandas de la IA (tests/sim/ai-bands.ts): una celda que salta con la muestra de 2000 combates se confirma con una muestra grande y solo falla
 * si el intervalo del 95 % queda COMPLETO por debajo del límite. Aquí se prueba con confirmaciones inventadas, sin simular nada.
 */
import { describe, expect, it } from 'vitest';
import { EXCEPTIONS, MAX_DROP, MAX_TURNS_UP, PRECISE, confirmCell, exceptionLimit, judgeCell, preciseDiff, type Confirmation } from './sim/ai-bands';
import { leaderCell, GYM_ZONES } from './sim/difficulty';

const conf = (diff: number, ci: number): (() => Confirmation) => () => ({ diff, ci, n: 50_000, refN: 1_000_000 });
const never = (): Confirmation => {
  throw new Error('no debía repetirse la celda');
};

describe('bandas de la IA: confirmación de las celdas que saltan', () => {
  it('una celda dentro del límite en la muestra no se repite', () => {
    expect(judgeCell(-9.9, -10, never).fail).toBeNull();
    expect(judgeCell(-10, -10, never).fail).toBeNull();
    expect(judgeCell(3, -10, never).fail).toBeNull();
  });

  it('una celda que salta pero cuyo intervalo cruza el límite pasa (era ruido de la muestra)', () => {
    expect(judgeCell(-12, -10, conf(-9.5, 0.4)).fail).toBeNull();
    expect(judgeCell(-12, -10, conf(-10.2, 0.4)).fail).toBeNull(); // el intervalo llega a −9,8: aún cabe dentro del límite
    expect(judgeCell(-12, -10, conf(-10.4, 0.4)).fail).toBeNull(); // justo en el borde: el techo del intervalo es −10,0
  });

  it('falla solo si todo el intervalo del 95 % queda por debajo del límite', () => {
    const r = judgeCell(-12, -10, conf(-11, 0.4));
    expect(r.fail).toMatch(/medición precisa -11 ± 0\.4/);
    expect(r.confirmed?.n).toBe(50_000);
    expect(judgeCell(-18, -14.5, conf(-16.7, 0.2)).fail).not.toBeNull();
  });

  it('el límite no se ensancha: -10 para todas las celdas vigiladas salvo las excepciones', () => {
    expect(Object.keys(EXCEPTIONS)).toEqual(['zona|lider|coliseo|54']);
    expect(exceptionLimit('zona|lider|coliseo|54')).toBe(-14.5);
    expect(EXCEPTIONS['zona|lider|coliseo|54'].measured).toBeGreaterThan(exceptionLimit('zona|lider|coliseo|54'));
  });

  it('la confirmación usa la IA de hoy de la fixture precisa cuando la celda está en ella, y la mide si no (reproducible)', () => {
    const coliseo = leaderCell(GYM_ZONES.find((b) => b.id === 'coliseo')!, 54, 50); // está en ai-precise.json
    const a = confirmCell(coliseo, 300);
    expect(confirmCell(coliseo, 300)).toEqual(a);
    expect(a.n).toBe(300);
    expect(a.refN).toBe(1_000_000);
    expect(a.ci).toBeGreaterThan(0);
    const fuera = leaderCell(GYM_ZONES.find((b) => b.id === 'coliseo')!, 40, 50); // no está
    const b = confirmCell(fuera, 200);
    expect(confirmCell(fuera, 200)).toEqual(b);
    expect(b.refN).toBe(200);
  });

  it('las excepciones están atadas a la medición precisa: solo supera −10 la celda que tiene excepción, y su límite queda por debajo de lo medido', () => {
    const over = Object.keys(PRECISE.cells).filter((k) => preciseDiff(k, 'G').diff < -MAX_DROP);
    // clave de las bandas = «escenario|rol|zona|T»
    expect(over).toEqual(Object.keys(EXCEPTIONS));
    for (const key of over) {
      const d = preciseDiff(key, 'G');
      expect(Math.abs(d.diff - EXCEPTIONS[key].measured), key).toBeLessThan(0.15);
      expect(d.diff - d.ci, key).toBeGreaterThan(exceptionLimit(key)); // el intervalo entero queda dentro del límite propio
    }
  });

  it('la medición precisa de las celdas dudosas y del Campeón no sube los turnos más de lo permitido', () => {
    for (const key of Object.keys(PRECISE.cells)) expect(preciseDiff(key, 'G').turnsPct, key).toBeLessThanOrEqual(MAX_TURNS_UP);
  });
});
