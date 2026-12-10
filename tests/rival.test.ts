/**
 * El rival, parte A (src/core/rival.ts): la máquina de estados de las etapas 1–3, los regalos y las curas una sola vez por etapa, el duelo amistoso y su equipo.
 */
import { describe, expect, it } from 'vitest';
import { effectiveness } from '../src/core/battle';
import { createCreature, getSpecies, maxHpOf } from '../src/core/creature';
import { GYM_BIOMES } from '../src/core/data';
import { countOf } from '../src/core/items';
import { mulberry32 } from '../src/core/rng';
import {
  DUEL_LEVEL_MARGIN,
  DUEL_SIZE,
  RIVAL_GIFTS,
  RIVAL_STAGES,
  STAGE_BADGES,
  buildDuelTeam,
  canDuel,
  cleanRival,
  cureAfterGym,
  emptyRival,
  gymBadges,
  markDuel,
  meetRival,
  pendingStage,
  rivalStageFor,
} from '../src/core/rival';
import { newGame } from '../src/core/state';
import { teamLevel } from '../src/core/world';
import type { GameState } from '../src/core/types';

/** Partida con `n` medallas de gimnasio. */
function game(n: number, starter = 4): GameState {
  const s = newGame('T', starter, mulberry32(5), 0);
  s.player.badges = GYM_BIOMES.slice(0, n).map((b) => b.id);
  return s;
}

describe('etapas según las medallas', () => {
  it('1, 3 y 5 medallas abren las etapas 1, 2 y 3; antes, ninguna', () => {
    expect(STAGE_BADGES).toEqual([1, 3, 5]);
    const stages = [0, 1, 2, 3, 4, 5, 6, 14].map((n) => rivalStageFor(game(n)));
    expect(stages).toEqual([0, 1, 1, 2, 2, 3, 3, 3]);
    expect(RIVAL_STAGES).toBe(3);
  });

  it('la medalla de la Isla Eevee no cuenta', () => {
    const s = game(0);
    s.player.badges = ['isla'];
    expect(gymBadges(s)).toBe(0);
    expect(rivalStageFor(s)).toBe(0);
  });

  it('se presenta una sola vez por etapa y en orden; si ya hay varias medallas, salta a la que corresponde sin repetir las anteriores', () => {
    const s = game(1);
    expect(pendingStage(s)).toBe(1);
    expect(meetRival(s, 1)?.stage).toBe(1);
    expect(pendingStage(s)).toBeNull();
    expect(meetRival(s, 1)).toBeNull();
    s.player.badges = GYM_BIOMES.slice(0, 3).map((b) => b.id);
    expect(pendingStage(s)).toBe(2);
    // una partida con 5 medallas que nunca lo conoció: aparece en la etapa 3 (no retrocede a la 1)
    const late = game(5);
    expect(pendingStage(late)).toBe(3);
    expect(meetRival(late, 3)?.stage).toBe(3);
    expect(late.rival!.stage).toBe(3);
    expect(pendingStage(late)).toBeNull();
    expect(meetRival(late, 1)).toBeNull();
  });

  it('no se puede presentar una etapa que aún no corresponde ni una inexistente', () => {
    const s = game(1);
    expect(meetRival(s, 2)).toBeNull();
    expect(meetRival(s, 3)).toBeNull();
    expect(meetRival(s, 0)).toBeNull();
    expect(meetRival(s, 4)).toBeNull();
    expect(meetRival(s, 1.5)).toBeNull();
    expect(s.rival).toBeUndefined();
  });
});

describe('regalos', () => {
  it('solo en las etapas 2 y 3, una vez cada uno, y pequeños', () => {
    expect(Object.keys(RIVAL_GIFTS)).toEqual(['2', '3']);
    for (const g of Object.values(RIVAL_GIFTS)) expect(g.qty).toBeLessThanOrEqual(3);
    const s = game(3);
    expect(meetRival(s, 1)).toBeNull(); // 3 medallas: la etapa 1 ya no se presenta
    const before2 = countOf(s, 'pocion');
    s.rival = { ...emptyRival(), stage: 1 };
    const m2 = meetRival(s, 2)!;
    expect(m2.gift).toEqual({ item: 'pocion', qty: 3 });
    expect(countOf(s, 'pocion')).toBe(before2 + 3);
    expect(meetRival(s, 2)).toBeNull();
    expect(countOf(s, 'pocion')).toBe(before2 + 3);
    s.player.badges = GYM_BIOMES.slice(0, 5).map((b) => b.id);
    const m3 = meetRival(s, 3)!;
    expect(m3.gift).toEqual({ item: 'superpocion', qty: 2 });
    expect(s.rival!.gift).toEqual([2, 3]);
  });

  it('un regalo ya anotado no se repite aunque se vuelva a presentar la etapa', () => {
    const s = game(3);
    s.rival = { stage: 1, gift: [2], cure: [], duel: [] };
    const before = countOf(s, 'pocion');
    expect(meetRival(s, 2)!.gift).toBeUndefined();
    expect(countOf(s, 'pocion')).toBe(before);
  });
});

describe('cura al salir de un gimnasio', () => {
  it('desde la etapa 2, una vez por etapa: cura PS y estados del equipo', () => {
    const s = game(3);
    s.rival = { stage: 2, gift: [], cure: [], duel: [] };
    const c = s.team[0];
    c.hp = 1;
    c.status = 'psn';
    expect(cureAfterGym(s)).toBe(2);
    expect(c.hp).toBe(maxHpOf(c));
    expect(c.status).toBeUndefined();
    // segunda vez en la misma etapa: nada
    c.hp = 1;
    expect(cureAfterGym(s)).toBeNull();
    expect(c.hp).toBe(1);
    // al llegar a la etapa 3 vuelve a curar una vez
    s.rival.stage = 3;
    expect(cureAfterGym(s)).toBe(3);
    expect(cureAfterGym(s)).toBeNull();
    expect(s.rival.cure).toEqual([2, 3]);
  });

  it('en la etapa 1, o sin rival, no cura', () => {
    const s = game(1);
    s.team[0].hp = 1;
    expect(cureAfterGym(s)).toBeNull();
    s.rival = { stage: 1, gift: [], cure: [], duel: [] };
    expect(cureAfterGym(s)).toBeNull();
    expect(s.team[0].hp).toBe(1);
  });
});

describe('duelo amistoso', () => {
  it('se ofrece en cada etapa mientras no hayas hecho ninguno (rechazarlo no lo pierde) y, una vez hecho, no se vuelve a ofrecer', () => {
    const s = game(1);
    expect(meetRival(s, 1)!.duel).toBe(true);
    // lo rechazas: en la etapa siguiente vuelve a ofrecerse, y en la otra también
    s.player.badges = GYM_BIOMES.slice(0, 3).map((b) => b.id);
    expect(meetRival(s, 2)!.duel).toBe(true);
    s.player.badges = GYM_BIOMES.slice(0, 5).map((b) => b.id);
    expect(meetRival(s, 3)!.duel).toBe(true);
    // lo haces (se anota al empezarlo, una sola vez): ya no
    markDuel(s, 3);
    markDuel(s, 3);
    expect(s.rival!.duel).toEqual([3]);
    expect(canDuel(s, 1)).toBe(false);
    expect(canDuel(s, 2)).toBe(false);
    expect(canDuel(s, 3)).toBe(false);
    expect(canDuel(s, 4)).toBe(false);
    // hecho en la etapa 1, no se ofrece en la 2
    const t = game(1);
    meetRival(t, 1);
    markDuel(t, 1);
    t.player.badges = GYM_BIOMES.slice(0, 3).map((b) => b.id);
    expect(meetRival(t, 2)!.duel).toBe(false);
  });

  it('el equipo es de 3, unos niveles por debajo del tuyo, y el primero lleva ventaja de tipo sobre tu inicial', () => {
    for (const starter of [1, 4, 7]) {
      const s = game(1, starter);
      s.team[0].level = 20;
      const team = buildDuelTeam(s, mulberry32(11));
      expect(team).toHaveLength(DUEL_SIZE);
      expect(new Set(team.map((c) => c.species)).size).toBe(DUEL_SIZE);
      const level = Math.round(teamLevel(s.team)) - DUEL_LEVEL_MARGIN;
      for (const c of team) expect(c.level).toBe(level);
      const target = getSpecies(starter).types;
      const best = Math.max(...team.map((c) => Math.max(...getSpecies(c.species).types.map((t) => effectiveness(t, target)))));
      const lead = Math.max(...getSpecies(team[0].species).types.map((t) => effectiveness(t, target)));
      expect(lead, `inicial ${starter}`).toBe(best);
      expect(lead, `inicial ${starter}`).toBeGreaterThan(1);
    }
  });

  it('con un equipo de nivel bajo el mínimo es 2 y la partida no se toca', () => {
    const s = game(1);
    s.team[0].level = 3;
    const before = JSON.stringify(s);
    const team = buildDuelTeam(s, mulberry32(3));
    expect(team.every((c) => c.level >= 2)).toBe(true);
    expect(JSON.stringify(s)).toBe(before);
  });
});

describe('saneado', () => {
  it('sin datos válidos no hay estado; con ellos, listas cerradas y dentro de la etapa', () => {
    expect(cleanRival(undefined)).toBeUndefined();
    expect(cleanRival(null)).toBeUndefined();
    expect(cleanRival('x')).toBeUndefined();
    expect(cleanRival([])).toBeUndefined();
    expect(cleanRival({})).toEqual({ stage: 0, gift: [], cure: [], duel: [] });
    expect(cleanRival({ stage: 2, gift: [2, 2, 3, 99], cure: [1, 2], duel: ['1'] })).toEqual({ stage: 2, gift: [2], cure: [1, 2], duel: [1] });
  });

  it('createCreature para el equipo del duelo no usa uid repetidos', () => {
    const team = buildDuelTeam(game(1), mulberry32(2));
    expect(new Set(team.map((c) => c.uid)).size).toBe(team.length);
    void createCreature;
  });
});
