/** Ayudas del simulador de la Torre (tests/sim/tower.ts): el juicio de una celda con confirmación y el cálculo de hasta dónde llega un equipo. */
import { describe, expect, it } from 'vitest';
import { diffCi, judgeTowerCell, reach, type TowerCell } from './sim/tower';

const cell = (T: number, from: number, rate: number): TowerCell => ({ T, from, to: from + 9, n: 1000, wins: rate * 10, rate, turns: 10, level: 10 });

describe('judgeTowerCell', () => {
  it('una celda dentro de la banda no falla y no repite nada', () => {
    let calls = 0;
    const j = judgeTowerCell(9.9, 10, () => ((calls++), { diff: 0, ci: 0, n: 0 }));
    expect(j.fail).toBeNull();
    expect(calls).toBe(0);
  });

  it('una que se sale se confirma, y solo falla si el intervalo entero queda fuera de la banda', () => {
    const noisy = judgeTowerCell(-12, 10, () => ({ diff: -8, ci: 1, n: 15000 })); // la muestra grande la devuelve a la banda
    expect(noisy.fail).toBeNull();
    expect(noisy.confirmed).toBeDefined();
    const edge = judgeTowerCell(-12, 10, () => ({ diff: -10.5, ci: 1, n: 15000 })); // el intervalo todavía toca la banda
    expect(edge.fail).toBeNull();
    const real = judgeTowerCell(-14, 10, () => ({ diff: -12, ci: 1, n: 15000 }));
    expect(real.fail).toContain('fuera de ±10');
    const up = judgeTowerCell(15, 10, () => ({ diff: 13, ci: 1.5, n: 15000 }));
    expect(up.fail).not.toBeNull();
  });

  it('el intervalo de la diferencia se estrecha con la muestra', () => {
    expect(diffCi(50, 800, 50, 10000)).toBeGreaterThan(diffCi(50, 15000, 50, 10000));
    expect(diffCi(0, 800, 0, 10000)).toBe(0);
  });
});

describe('reach', () => {
  const cells = [cell(30, 1, 100), cell(30, 11, 90), cell(30, 21, 40), cell(30, 31, 80), cell(30, 41, 0)];
  it('cuenta los pisos seguidos desde el 1 y el último piso de cualquier ventana que llega al mínimo', () => {
    expect(reach(cells, 30, 70)).toEqual({ streak: 20, last: 40 });
    expect(reach(cells, 30, 35)).toEqual({ streak: 40, last: 40 });
    expect(reach(cells, 30, 85)).toEqual({ streak: 20, last: 20 });
    expect(reach(cells, 30, 101)).toEqual({ streak: 0, last: 0 });
    expect(reach(cells, 99, 10)).toEqual({ streak: 0, last: 0 });
  });
});
