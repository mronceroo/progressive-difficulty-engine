/**
 * Nivel máximo 99 (punto 4): criaturas hasta el 99 y rivales con techo propio (`rivalCeiling`).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { ALL_BIOMES, GYM_BIOMES, ITEMS, LEGENDS, SPECIES_LIST } from '../src/core/data';
import { MAX_LEVEL, addExp, calcMaxHp, calcStat, createCreature, expForLevel, expProgress, statsOf } from '../src/core/creature';
import { applyItemToCreature } from '../src/core/items';
import { LEAGUE, buildLeagueTeam, leagueLevels } from '../src/core/league';
import { buildGymTeam, rollLegendary, rollTrainer, rollWildCreature } from '../src/core/world';
import { DESIGN_CEILING, RIVAL_CAP, rivalCeiling } from '../src/core/rivals';
import { mulberry32 } from '../src/core/rng';
import { simState } from './sim/difficulty';

describe('criaturas hasta el nivel 99', () => {
  it('el tope es 99 y la curva sigue siendo nivel³ (970.299 de experiencia)', () => {
    expect(MAX_LEVEL).toBe(99);
    expect(expForLevel(60)).toBe(216000);
    expect(expForLevel(99)).toBe(970299);
  });

  it('una criatura del nivel 60 con el tope viejo de experiencia sube del 60 al 61 con la siguiente ganancia', () => {
    const c = createCreature(6, 60, mulberry32(1));
    expect(c.exp).toBe(216000);
    const r = addExp(c, 11000);
    expect(c.level).toBe(61);
    expect(r.levels).toEqual([61]);
  });

  it('recorre los niveles 61–99 y los ataques que solo se aprenden por encima del 60 se aprenden o quedan pendientes', () => {
    const sp = SPECIES_LIST.find((s) => s.learnset.some(([lv]) => lv === 61))!;
    const c = createCreature(sp.id, 60, mulberry32(2));
    const res = addExp(c, 10_000_000);
    expect(c.level).toBe(99);
    expect(c.exp).toBe(expForLevel(99));
    expect(res.levels).toHaveLength(39);
    const news = sp.learnset.filter(([lv]) => lv > 60 && lv <= 99).map(([, m]) => m);
    for (const m of new Set(news)) expect(c.moves.includes(m) || c.pending?.includes(m), m).toBe(true);
  });

  it('no sube del 99: experiencia de sobra no hace nada más', () => {
    const c = createCreature(25, 99, mulberry32(3));
    const r = addExp(c, 5_000_000);
    expect(c.level).toBe(99);
    expect(c.exp).toBe(expForLevel(99));
    expect(r.levels).toEqual([]);
    expect(expProgress(c).pct).toBe(1);
  });

  it('el Caramelo Raro llega hasta el 99 y ahí se niega', () => {
    const c = createCreature(25, 60, mulberry32(4));
    expect(applyItemToCreature(ITEMS.caramelo_raro, c).ok).toBe(true);
    expect(c.level).toBe(61);
    const top = createCreature(25, 99, mulberry32(4));
    const res = applyItemToCreature(ITEMS.caramelo_raro, top);
    expect(res.ok).toBe(false);
    expect(top.level).toBe(99);
  });

  it('las estadísticas a nivel 99 son números enteros razonables (máximo: base 255 de PS)', () => {
    expect(calcStat(130, 99)).toBe(262);
    expect(calcMaxHp(255, 99)).toBe(613);
    for (const sp of SPECIES_LIST) {
      const s = statsOf({ ...createCreature(sp.id, 99, mulberry32(5)) });
      for (const v of Object.values(s)) {
        expect(Number.isInteger(v)).toBe(true);
        expect(v).toBeGreaterThan(0);
        expect(v).toBeLessThan(1000);
      }
    }
  });
});

describe('datos: ataques por nivel', () => {
  it('ningún ataque se aprende por encima del nivel máximo y los de nivel 100 de PokeAPI quedan en el 99', () => {
    const over = SPECIES_LIST.flatMap((s) => s.learnset.filter(([lv]) => lv > MAX_LEVEL).map(([lv, m]) => `${s.id}: ${m} nv. ${lv}`));
    expect(over).toEqual([]);
    const at99 = SPECIES_LIST.flatMap((s) => s.learnset.filter(([lv]) => lv === 99).map(([, m]) => `${s.id}:${m}`)).sort();
    // las 10 entradas que PokeAPI daba en el nivel 100 (Mewtwo, Mew, Regigigas, Shaymin, Arceus, Larvesta, Volcarona x2, Reshiram, Zekrom)
    for (const x of ['150:onda_mental', '151:esfera_aural', '486:gigaimpacto', '492:fulgor_semilla', '493:sentencia', '636:envite_igneo', '637:envite_igneo', '637:danza_llama', '643:llama_azul', '644:ataque_fulgor'])
      expect(at99).toContain(x);
  });

  it('el aprendizaje sigue ordenado por nivel', () => {
    for (const s of SPECIES_LIST) for (let i = 1; i < s.learnset.length; i++) expect(s.learnset[i][0], `#${s.id}`).toBeGreaterThanOrEqual(s.learnset[i - 1][0]);
  });
});

describe('rivales: techo de nivel', () => {
  const rng = mulberry32(11);
  const strong = () => [createCreature(6, 99, rng), createCreature(9, 99, rng), createCreature(3, 99, rng)];

  it('el techo es el del diseño (60) hasta que tu equipo lo alcanza y después tu nivel + 2, sin pasar de 98', () => {
    expect(RIVAL_CAP).toBe(98);
    expect(DESIGN_CEILING).toBe(60);
    expect([1, 30, 58].map((T) => rivalCeiling(T))).toEqual([60, 60, 60]);
    expect([59, 60, 70, 96, 97, 98, 99].map((T) => rivalCeiling(T))).toEqual([61, 62, 72, 98, 98, 98, 98]);
  });

  it('con un equipo de nivel 99 ningún rival normal pasa de 98 (el 99 es del jefe final)', () => {
    for (const b of ALL_BIOMES) {
      const s = simState(b, strong(), rng);
      for (let i = 0; i < 60; i++) {
        expect(rollWildCreature(s, rng).level).toBeLessThanOrEqual(RIVAL_CAP);
        if (b.trainerClasses.length) for (const e of rollTrainer(s, rng).enemies) expect(e.level).toBeLessThanOrEqual(RIVAL_CAP);
      }
    }
    for (const b of GYM_BIOMES) {
      for (const rematch of [0, 1, 4]) for (const c of buildGymTeam(b, rng, { teamLevel: 99, rematch })) expect(c.level).toBeLessThanOrEqual(RIVAL_CAP);
    }
    for (let stage = 0; stage < LEAGUE.length; stage++) {
      for (const clears of [0, 1, 5]) {
        for (const l of leagueLevels(stage, clears, 99)) expect(l).toBeLessThanOrEqual(RIVAL_CAP);
        for (const c of buildLeagueTeam(stage, clears, rng, 99)) expect(c.level).toBeLessThanOrEqual(RIVAL_CAP);
      }
    }
    for (const l of LEGENDS) {
      const biome = ALL_BIOMES.find((b) => b.id === l.biome)!;
      const s = simState(biome, strong(), rng);
      s.bag[l.key] = 1;
      if (l.weather) s.weather = { kind: l.weather, until: Number.MAX_SAFE_INTEGER };
      s.player.badges = Array.from({ length: 14 }, (_, i) => `m${i}`);
      s.dex.caught = SPECIES_LIST.map((x) => x.id).filter((id) => id !== l.id);
      const found = rollLegendary(s, () => 0);
      if (found) expect(found.enemy.level).toBeLessThanOrEqual(RIVAL_CAP);
    }
  });

  it('con un equipo de nivel ≤ 58 ningún rival normal pasa de 60, como antes del punto 4', () => {
    const team = () => [createCreature(6, 58, rng), createCreature(9, 58, rng), createCreature(3, 58, rng)];
    for (const b of ALL_BIOMES) {
      const s = simState(b, team(), rng);
      for (let i = 0; i < 60; i++) {
        expect(rollWildCreature(s, rng).level).toBeLessThanOrEqual(60);
        if (b.trainerClasses.length) for (const e of rollTrainer(s, rng).enemies) expect(e.level).toBeLessThanOrEqual(60);
      }
    }
    for (const b of GYM_BIOMES) for (const c of buildGymTeam(b, rng, { teamLevel: 58, rematch: 4 })) expect(c.level).toBeLessThanOrEqual(60);
    for (let stage = 0; stage < LEAGUE.length; stage++) for (const clears of [0, 1, 5]) for (const c of buildLeagueTeam(stage, clears, rng, 58)) expect(c.level).toBeLessThanOrEqual(60);
  });

  it('un único 60 de diseño (DESIGN_CEILING) y ningún otro tope de nivel suelto', () => {
    const files = ['src/core'].flatMap((d) => readdirSync(d).filter((f) => f.endsWith('.ts')).map((f) => `${d}/${f}`));
    const hits = files.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/\b[A-Z_]*(?:CEILING|LEVEL_CAP)\b/g)].map((m) => `${f}: ${m[0]}`));
    expect([...new Set(hits)].sort()).toEqual(['src/core/league.ts: DESIGN_CEILING', 'src/core/rivals.ts: CEILING', 'src/core/rivals.ts: DESIGN_CEILING']);
  });
});
