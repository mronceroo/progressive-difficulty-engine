/**
 * Ajuste (c) del punto 4 (decisión del autor, opción A): el incremento dinámico de nivel de los salvajes no debe provocar
 * evoluciones inesperadas.
 *
 * Propiedad: con la misma semilla (misma especie y mismo nivel de diseño), subir el nivel del equipo del jugador nunca
 * deja a un salvaje en condiciones de evolucionar por nivel (`levelEvolution`) si con el nivel de diseño no lo estaba.
 * Los niveles de diseño de cada zona se quedan como están: hoy 53 especies salen siempre por encima de su nivel de
 * evolución (p. ej. Cyndaquil en el Volcán: evoluciona a 14 y la zona empieza en 15) y no se tocan; solo se exige que el
 * incremento nuevo no lo haga más frecuente. Al capturar uno de esos salvajes con hueco en el equipo evoluciona al acabar
 * ese mismo combate.
 *
 * Con las reglas de hoy (antes del paso 4) no se cumplía (569 casos); `clipEvolution` en `core/world.ts` lo garantiza.
 */
import { describe, expect, it } from 'vitest';
import { BIOMES } from '../src/core/data';
import { createCreature, levelEvolution } from '../src/core/creature';
import { rollWildCreature, zoneLevels } from '../src/core/world';
import { mulberry32 } from '../src/core/rng';
import { simState } from './sim/difficulty';

/** Salvajes que evolucionan solo por el incremento dinámico: (zona, especie, nivel de diseño → nivel con el equipo alto). */
function evolvedByIncrement(): string[] {
  const found = new Set<string>();
  for (const b of BIOMES) {
    const [, hi] = zoneLevels(b);
    for (const T of [hi + 5, hi + 15, 60, 98]) {
      for (let i = 0; i < 150; i++) {
        const seed = T * 7919 + BIOMES.indexOf(b) * 131 + i;
        const lowTeam = [createCreature(1, 1, mulberry32(0))];
        const highTeam = [createCreature(1, T, mulberry32(0)), createCreature(4, T, mulberry32(0)), createCreature(7, T, mulberry32(0))];
        const design = rollWildCreature(simState(b, lowTeam, mulberry32(seed)), mulberry32(seed));
        const dynamic = rollWildCreature(simState(b, highTeam, mulberry32(seed)), mulberry32(seed));
        if (design.species !== dynamic.species) throw new Error('la especie no debe depender del nivel del equipo');
        if (levelEvolution(dynamic) && !levelEvolution(design)) found.add(`${b.id}: #${dynamic.species} nv. ${design.level} → ${dynamic.level}`);
      }
    }
  }
  return [...found];
}

describe('salvajes y evoluciones', () => {
  it('el incremento dinámico de nivel no deja a ningún salvaje listo para evolucionar (reglas del paso 4)', () => {
    expect(evolvedByIncrement()).toEqual([]);
  });
});
