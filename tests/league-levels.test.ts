/**
 * La Liga normal, congelada (docs/DISENO_MODO_DESAFIO.md §3.1): niveles de los cinco miembros y equipos completos (especies, niveles y objetos) para cada `clears`,
 * cada nivel de equipo `T` y con las habilidades encendidas y apagadas. La fixture `tests/fixtures/difficulty/league-levels.json` se generó con el código de ANTES
 * del Modo Desafío (`GEN_FIXTURES=1 npx vitest run tests/league-levels.test.ts`); si este test falla, la Liga normal ha cambiado.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LEAGUE, buildLeagueTeam, leagueDesignLevels, leagueLevels } from '../src/core/league';
import { mulberry32 } from '../src/core/rng';

const FILE = 'tests/fixtures/difficulty/league-levels.json';
const TEAM_T: (number | undefined)[] = [undefined, 20, 40, 60, 75, 95, 99];

function compute(): { levels: Record<string, number[][]>; design: Record<string, number[]>; teams: Record<string, { species: number; level: number; held: string | null }[]> } {
  const levels: Record<string, number[][]> = {};
  const design: Record<string, number[]> = {};
  const teams: Record<string, { species: number; level: number; held: string | null }[]> = {};
  for (let stage = 0; stage < LEAGUE.length; stage++) {
    for (const clears of [0, 1]) {
      design[`${stage}|${clears}`] = leagueDesignLevels(stage, clears);
      levels[`${stage}|${clears}`] = Array.from({ length: 99 }, (_, i) => leagueLevels(stage, clears, i + 1));
      for (const T of TEAM_T) {
        for (const abilities of [false, true]) {
          const team = buildLeagueTeam(stage, clears, mulberry32(7), T, abilities);
          teams[`${stage}|${clears}|${T ?? 'diseño'}|${abilities ? 'hab' : 'sin'}`] = team.map((c) => ({ species: c.species, level: c.level, held: c.held ?? null }));
        }
      }
    }
  }
  return { levels, design, teams };
}

describe('la Liga normal no ha cambiado', () => {
  it.skipIf(!process.env.GEN_FIXTURES)('genera la fixture (solo con el código de antes del Desafío)', () => {
    writeFileSync(FILE, JSON.stringify(compute()) + '\n');
  });

  it.skipIf(!!process.env.GEN_FIXTURES)('niveles de diseño, niveles por nivel de equipo y equipos completos, idénticos a la fixture congelada', () => {
    const frozen = JSON.parse(readFileSync(FILE, 'utf8')) as ReturnType<typeof compute>;
    const now = compute();
    expect(now.design).toEqual(frozen.design);
    expect(now.levels).toEqual(frozen.levels);
    expect(now.teams).toEqual(frozen.teams);
  });
});
