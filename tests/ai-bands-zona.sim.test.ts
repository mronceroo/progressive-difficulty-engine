/**
 * Bandas de la IA de entrenadores (ver tests/sim/ai-bands.ts), equipo al nivel de la zona. Mide la IA que usa el juego (`LIVE_AI`);
 * un archivo por escenario para que Vitest los reparta entre procesos.
 */
import { describe, expect, it } from 'vitest';
import { AI_N_BIG, AI_N_SMALL, aiZona } from './sim/difficulty';
import { checkBands } from './sim/ai-bands';

describe('IA de entrenadores: bandas con el equipo al nivel de la zona', () => {
  it('entrenadores y líderes tempranos a ±5 puntos; líderes altos, Alto Mando y Campeón a como mucho −10 (una excepción por celda; las celdas que saltan se confirman con una muestra grande); turnos como mucho +20 %', () => {
    expect(checkBands('zona', aiZona(AI_N_BIG, AI_N_SMALL))).toEqual([]);
  }, 1_200_000);
});
