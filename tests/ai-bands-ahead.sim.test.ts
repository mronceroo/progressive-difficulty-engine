/** Bandas de la IA de entrenadores (ver tests/sim/ai-bands.ts) con el equipo 10 niveles por delante de la zona. */
import { describe, expect, it } from 'vitest';
import { AI_N_BIG, aiAhead } from './sim/difficulty';
import { checkBands } from './sim/ai-bands';

describe('IA de entrenadores: bandas con el equipo 10 niveles por delante', () => {
  it('líderes tempranos a ±5 puntos; líderes altos, Alto Mando y Campeón a como mucho −10; turnos como mucho +20 %', () => {
    expect(checkBands('ahead', aiAhead(AI_N_BIG))).toEqual([]);
  }, 1_200_000);
});
