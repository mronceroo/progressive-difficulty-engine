/** Compensación del Campeón con las habilidades encendidas (docs/INFORME_HABILIDADES_OLEADA2AC.md): objetos a las seis criaturas y +2 niveles al Slaking; apagadas, el equipo de siempre. */
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/core/rng';
import { getSpecies } from '../src/core/creature';
import { LEAGUE, buildLeagueTeam, leagueLevels } from '../src/core/league';

const CHAMPION = LEAGUE.length - 1;
const SLAKING = 289;

describe('compensación del Campeón (habilidades encendidas)', () => {
  it('apagadas es el equipo de siempre; encendidas, solo cambia el Campeón', () => {
    for (let st = 0; st < LEAGUE.length - 1; st++) for (const clears of [0, 1]) expect(buildLeagueTeam(st, clears, mulberry32(4), 60, true)).toEqual(buildLeagueTeam(st, clears, mulberry32(4), 60, false));
    const off = buildLeagueTeam(CHAMPION, 0, mulberry32(4), 60);
    expect(off).toEqual(buildLeagueTeam(CHAMPION, 0, mulberry32(4), 60, false));
    expect(off.filter((c) => c.held === undefined).length).toBeGreaterThan(0);
  });

  it('encendidas: seis criaturas con el imán de su tipo (sin Restos ni Baya Zidra) y el Slaking, dos niveles por encima sin pasar del techo', () => {
    for (const teamLvl of [undefined, 40, 60, 90]) {
      const off = buildLeagueTeam(CHAMPION, 0, mulberry32(4), teamLvl);
      const on = buildLeagueTeam(CHAMPION, 0, mulberry32(4), teamLvl, true);
      expect(on.map((c) => c.species)).toEqual(off.map((c) => c.species));
      on.forEach((c, i) => {
        expect(c.held, `${i}`).toBeDefined();
        expect(c.held).toBe(`iman_${getSpecies(c.species).types[0]}`);
        if (c.species !== SLAKING) expect(c.level).toBe(off[i].level);
      });
      const k = on.findIndex((c) => c.species === SLAKING);
      expect(on[k].level).toBeGreaterThanOrEqual(off[k].level);
      expect(on[k].level).toBeLessThanOrEqual(off[k].level + 2);
      if (teamLvl === 60) expect(on[k].level).toBe(off[k].level + 2);
    }
    expect(leagueLevels(CHAMPION, 0).length).toBe(6);
  });
});
