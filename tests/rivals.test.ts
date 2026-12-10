import { describe, expect, it } from 'vitest';
import { ALL_BIOMES, BIOMES, LEGENDS } from '../src/core/data';
import { LEAGUE, leagueDesignLevels, leagueLevels } from '../src/core/league';
import { ISLAND_RANK, gymLevels, zoneRank } from '../src/core/world';
import { DESIGN_CEILING, LEADER_KNEE, RIVAL_CAP, RIVAL_RULES, followLevel, kneeBonus, leaderBoost, leagueBoost, rivalBeyond, rivalCeiling, type RivalRule } from '../src/core/rivals';

describe('subida con codo', () => {
  it('es continua en el codo, nunca baja al subir el hueco y nunca supera el hueco', () => {
    for (const [slope, knee, beyond] of [[0.5, 7, 0.25], [0.5, 7, 0.75], [1, 6, 0.25], [1, 6, 1], [1, 0, 1]] as const) {
      let prev = 0;
      for (let gap = 0; gap <= 120; gap++) {
        const b = kneeBonus(gap, slope, knee, beyond, Math.floor);
        expect(b).toBeGreaterThanOrEqual(prev);
        expect(b - prev).toBeLessThanOrEqual(2); // sin saltos
        expect(b).toBeLessThanOrEqual(gap);
        prev = b;
      }
    }
  });

  it('antes del codo es la mitad del hueco (salvajes) o todo (líderes), exactamente como los topes de siempre', () => {
    for (let gap = 0; gap <= 14; gap++) expect(kneeBonus(gap, 0.5, 7, 0.75, Math.floor)).toBe(Math.floor(gap / 2));
    for (let gap = 0; gap <= 6; gap++) expect(kneeBonus(gap, 1, LEADER_KNEE, 0.25, Math.round)).toBe(gap);
  });

  it('pasado el codo sigue la pendiente de la zona: más en las altas', () => {
    expect(rivalBeyond(RIVAL_RULES.wild, 0)).toBe(0.25);
    expect(rivalBeyond(RIVAL_RULES.wild, 1)).toBe(0.75);
    expect(rivalBeyond(RIVAL_RULES.wild, 5)).toBe(0.75); // el rango se acota a [0, 1]
    expect(rivalBeyond(RIVAL_RULES.wild, -3)).toBe(0.25);
    expect(kneeBonus(60, 0.5, 7, 0.75, Math.floor)).toBeGreaterThan(kneeBonus(60, 0.5, 7, 0.25, Math.floor));
  });
});

describe('nivel de una criatura rival', () => {
  it('nunca baja de su nivel de diseño, nunca pasa del techo y crece con el equipo', () => {
    for (const role of ['wild', 'trainer', 'leader', 'legend'] as const) {
      for (const base of [4, 20, 50, 60]) {
        let prev = base;
        for (const T of [1, 10, 30, 58, 60, 80, 98, 99]) {
          const l = followLevel(base, T, RIVAL_RULES[role], 0.5, base);
          expect(l, `${role} base ${base} T ${T}`).toBeGreaterThanOrEqual(Math.min(base, rivalCeiling(T)));
          expect(l).toBeLessThanOrEqual(Math.max(base, rivalCeiling(T)));
          expect(l).toBeGreaterThanOrEqual(prev);
          prev = l;
        }
      }
    }
  });

  it('el techo: 60 mientras tu equipo no pasa de 58, después tu nivel + 2, y 98 como máximo', () => {
    expect(DESIGN_CEILING).toBe(60);
    expect(rivalCeiling(58)).toBe(60);
    expect(rivalCeiling(59)).toBe(61);
    expect(rivalCeiling(99)).toBe(RIVAL_CAP);
  });
});

describe('zonas', () => {
  it('el rango de zona va de 0 (Pradera) a 1 (Abismo), crece con el desbloqueo y la isla vale 0,75', () => {
    expect(zoneRank(BIOMES[0])).toBe(0);
    expect(zoneRank(BIOMES[BIOMES.length - 1])).toBeCloseTo(1, 5);
    for (let i = 1; i < BIOMES.length; i++) expect(zoneRank(BIOMES[i])).toBeGreaterThanOrEqual(zoneRank(BIOMES[i - 1]));
    const isla = ALL_BIOMES.find((b) => b.id === 'isla')!;
    expect(zoneRank(isla)).toBe(ISLAND_RANK);
    expect(ISLAND_RANK).toBe(0.75);
    for (const b of ALL_BIOMES) {
      expect(zoneRank(b)).toBeGreaterThanOrEqual(0);
      expect(zoneRank(b)).toBeLessThanOrEqual(1);
    }
  });

  it('el equipo de un líder sin equipo de jugador es el de diseño y con un equipo flojo no cambia', () => {
    for (const b of ALL_BIOMES.filter((x) => x.gym)) {
      const design = b.gym!.team.map((t) => t.level);
      expect(gymLevels(b, 1, 0)).toEqual(design);
    }
  });
});

describe('la Liga sigue al equipo por encima de su diseño', () => {
  it('sin equipo, o con un equipo al nivel de su diseño, es el de diseño; por encima sube y se mueve en bloque', () => {
    for (let stage = 0; stage < LEAGUE.length; stage++) {
      const design = leagueDesignLevels(stage, 0);
      const avg = design.reduce((n, l) => n + l, 0) / design.length;
      expect(leagueLevels(stage, 0)).toEqual(design);
      expect(leagueLevels(stage, 0, 1)).toEqual(design);
      expect(leagueLevels(stage, 0, Math.round(avg))).toEqual(design);
      let prevAvg = avg;
      for (const T of [60, 70, 80, 90, 98, 99]) {
        const lv = leagueLevels(stage, 0, T);
        // en bloque: todos suben lo mismo (salvo el tope)
        const diffs = new Set(lv.map((l, i) => (lv[i] < rivalCeiling(T) ? l - design[i] : -1)).filter((d) => d >= 0));
        expect(diffs.size).toBeLessThanOrEqual(1);
        for (const l of lv) expect(l).toBeLessThanOrEqual(Math.max(rivalCeiling(T), DESIGN_CEILING));
        const now = lv.reduce((n, l) => n + l, 0) / lv.length;
        expect(now).toBeGreaterThanOrEqual(prevAvg);
        prevAvg = now;
      }
      // el diseño de la repetición sigue topando en 60
      for (const l of leagueDesignLevels(stage, 3)) expect(l).toBeLessThanOrEqual(DESIGN_CEILING);
    }
  });
});

describe('legendarios', () => {
  it('con su nivel de diseño de suelo y, por encima, a tu nivel (margen 0)', () => {
    for (const l of LEGENDS) {
      expect(followLevel(l.level, 1, RIVAL_RULES.legend, 1, l.level)).toBe(l.level);
      expect(followLevel(l.level, l.level, RIVAL_RULES.legend, 1, l.level)).toBe(l.level);
      expect(followLevel(l.level, 80, RIVAL_RULES.legend, 1, l.level)).toBe(80);
      expect(followLevel(l.level, 99, RIVAL_RULES.legend, 1, l.level)).toBe(RIVAL_CAP);
    }
  });
});

describe('reglas como datos (para el Modo Desafío, los alfa y los jefes)', () => {
  it('techo, codo, pendientes, márgenes, as, revanchas y escalera son campos de RIVAL_RULES', () => {
    for (const r of Object.values(RIVAL_RULES)) {
      expect(typeof r.slope).toBe('number');
      expect(typeof r.knee).toBe('number');
      expect(r.beyond).toHaveLength(2);
      expect(typeof r.margin).toBe('number');
      expect(r.ceiling).toMatchObject({ design: 60, aboveTeam: 2, max: 98 });
    }
    expect(RIVAL_RULES.leader).toMatchObject({ ace: 2, rematch: { step: 3, max: 12, knee: 12, marginPerRematch: 1 } });
    expect(RIVAL_RULES.league.ladder).toEqual([0, 0, 0, 0, 0]);
  });

  it('una regla sobrescrita cambia el resultado con la misma fórmula', () => {
    const tougher: RivalRule = { ...RIVAL_RULES.wild, margin: 3, beyond: [1, 1], ceiling: { design: 60, aboveTeam: 5, max: 99 } };
    expect(followLevel(20, 90, tougher, 0, 25)).toBeGreaterThan(followLevel(20, 90, RIVAL_RULES.wild, 0, 25));
    expect(followLevel(20, 99, tougher, 0, 25)).toBeLessThanOrEqual(99);
    expect(followLevel(20, 99, { ...tougher, knee: 0, slope: 1 }, 0, 20)).toBe(99);
    const boss: RivalRule = { ...RIVAL_RULES.leader, margin: 4 };
    expect(leaderBoost(50, 80, 0, 1, boss)).toBe(leaderBoost(50, 80, 0, 1) + 3);
    expect(rivalCeiling(80, { design: 60, aboveTeam: 5, max: 99 })).toBe(85);
  });

  it('la escalera de la Liga no cambia nada al nivel de su diseño y entra al ir por encima', () => {
    const ladder: RivalRule = { ...RIVAL_RULES.league, ladder: [0, 0, 1, 1, 2] };
    for (let stage = 0; stage < 5; stage++) expect(leagueBoost(56, 56, stage, ladder)).toBe(0);
    expect([0, 1, 2, 3, 4].map((s) => leagueBoost(56, 80, s, ladder))).toEqual([24, 24, 25, 25, 26]);
    expect(leagueBoost(56, 57, 4, ladder)).toBe(2); // como mucho, tanto como niveles vas por encima
    expect(leagueBoost(56, 56.9, 4, ladder)).toBe(0);
    // la regla por defecto, sin escalera
    expect([0, 1, 2, 3, 4].map((s) => leagueBoost(56, 80, s))).toEqual([24, 24, 24, 24, 24]);
  });
});
