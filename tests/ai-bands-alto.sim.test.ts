/** Bandas de la IA de entrenadores (ver tests/sim/ai-bands.ts) con equipos de nivel 60, 75 y 95 (los de las partidas de equipo máximo). */
import { describe, expect, it } from 'vitest';
import { AI_N_BIG, aiAlto } from './sim/difficulty';
import { checkBands } from './sim/ai-bands';

describe('IA de entrenadores: bandas con equipos de nivel 60, 75 y 95', () => {
  it('líderes tempranos a ±5 puntos; líderes altos, Alto Mando y Campeón a como mucho −10 (una excepción por celda; las celdas que saltan se confirman con una muestra grande); turnos como mucho +20 %', () => {
    expect(checkBands('alto', aiAlto(AI_N_BIG))).toEqual([]);
  }, 1_200_000);
});
