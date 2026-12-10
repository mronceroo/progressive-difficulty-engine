/**
 * Torre infinita en el motor de combate: el piso se cierra al terminar el combate (premio solo la primera vez, punto de control, derrota → último punto
 * de control, sin el dinero de un combate normal ni pérdida de dinero), con la IA que le toca al piso.
 */
import { describe, expect, it } from 'vitest';
import { createCreature, expForLevel, isFainted, maxHpOf } from '../src/core/creature';
import { aiRoleFor, answerShift, chooseMove, startBattle, switchTo, type Battle, type BattleEvent } from '../src/core/battle';
import { newGame } from '../src/core/state';
import { mulberry32 } from '../src/core/rng';
import { floorReward, towerRole } from '../src/core/tower';
import { MOVES } from '../src/core/data';
import type { Creature, GameState } from '../src/core/types';
import { tm } from '../src/i18n';

/** Partida de Campeón con todas las medallas y un equipo que gana (o pierde) de un golpe y el combate de un piso de la Torre contra enemigos a medida. */
function setup(opts: { floor: number; tower?: GameState['tower']; win: boolean }): { s: GameState; b: Battle; events: BattleEvent[] } {
  const rng = mulberry32(7);
  const s = newGame('Prueba', 1, rng, 0);
  s.league = { stage: 0, clears: 1, paid: 5, hall: [] };
  s.player.badges = Array.from({ length: 14 }, (_, i) => `medalla${i}`); // el tramo de premios más alto
  s.weather = { kind: 'clear', until: Number.MAX_SAFE_INTEGER };
  const hero = createCreature(6, opts.win ? 60 : 3, rng);
  hero.moves = ['placaje'];
  hero.hp = opts.win ? maxHpOf(hero) : 1;
  const second = createCreature(9, opts.win ? 60 : 3, rng);
  second.hp = opts.win ? maxHpOf(second) : 0;
  s.team = [hero, second];
  s.tower = opts.tower ?? { best: opts.floor - 1, floor: opts.floor, checkpoint: Math.floor((opts.floor - 1) / 10) * 10, claimed: [] };
  const enemy = (): Creature => {
    const e = createCreature(19, opts.win ? 50 : 90, rng);
    e.moves = ['placaje'];
    e.hp = opts.win ? 1 : maxHpOf(e);
    return e;
  };
  const { battle, events } = startBattle(s, [enemy(), enemy(), enemy()], 'trainer', rng, `Torre ${opts.floor}`, { tower: opts.floor });
  return { s, b: battle, events };
}

/** Juega hasta que acabe y devuelve los mensajes. Sin diccionarios (ver `src/i18n`), `tm` devuelve la CLAVE: las aserciones comprueban claves, no texto. */
function play(b: Battle): string[] {
  const texts: string[] = [];
  for (let i = 0; i < 120 && b.phase !== 'ended'; i++) {
    let evs: BattleEvent[];
    if (b.phase === 'choose') evs = chooseMove(b, 0);
    else if (b.phase === 'shift') evs = answerShift(b, null);
    else if (b.phase === 'forceSwitch') evs = switchTo(b, b.state.team.findIndex((c) => !isFainted(c)));
    else break;
    for (const e of evs) if (e.t === 'msg') texts.push(tm(e));
  }
  return texts;
}

describe('la IA de cada piso', () => {
  it('el combate de un piso usa el rol de IA que le toca', () => {
    for (const floor of [1, 9, 10, 15, 20, 25, 60]) {
      expect(aiRoleFor('trainer', { tower: floor }), `piso ${floor}`).toBe(towerRole(floor));
      const { b } = setup({ floor, win: true });
      expect(b.ai.role, `piso ${floor}`).toBe(towerRole(floor));
      expect(b.tower).toBe(floor);
    }
  });
});

describe('victoria', () => {
  it('la primera vez: el premio del piso (no el dinero de un combate normal), una victoria contada y el piso siguiente', () => {
    const { s, b } = setup({ floor: 3, win: true });
    const money = s.player.money;
    const wins = s.player.wins;
    const texts = play(b);
    expect(b.result).toBe('win');
    // el premio del piso y, como mucho, lo que da subir de nivel de entrenador; NUNCA el dinero de un combate normal (con estos rivales, 50 × 3 × 18 = 2.700)
    expect(s.player.money - money).toBeGreaterThanOrEqual(floorReward(3).money);
    expect(s.player.money - money).toBeLessThan(floorReward(3).money + 600);
    expect(s.player.wins).toBe(wins + 1);
    expect(s.tower).toMatchObject({ best: 3, floor: 4 });
    expect(texts.some((t) => t.includes('battle.tower.cleared'))).toBe(true);
    expect(texts.some((t) => t.includes('battle.tower.reward'))).toBe(true);
    expect(texts.some((t) => t.includes('battle.won.money'))).toBe(false); // sin el «Ganaste N monedas» de siempre
  });

  it('repetir un piso ya superado: ni dinero, ni objetos, ni victoria contada, y lo avisa', () => {
    const { s, b } = setup({ floor: 3, win: true, tower: { best: 7, floor: 3, checkpoint: 0, claimed: [] } });
    const money = s.player.money;
    const wins = s.player.wins;
    const xp = s.player.xp;
    const bag = { ...s.bag };
    const texts = play(b);
    expect(b.result).toBe('win');
    expect(s.player.money).toBe(money);
    expect(s.player.wins).toBe(wins);
    expect(s.player.xp).toBe(xp);
    expect(s.bag).toEqual(bag);
    expect(s.tower).toMatchObject({ best: 7, floor: 4 });
    expect(texts.some((t) => t.includes('battle.tower.repeat'))).toBe(true);
  });

  it('un piso con objeto lo da en la primera victoria y lo avisa', () => {
    const { s, b } = setup({ floor: 5, win: true });
    const [id] = Object.keys(floorReward(5).items);
    const before = s.bag[id] ?? 0;
    const texts = play(b);
    expect(s.bag[id]).toBe(before + 1);
    expect(texts.some((t) => t.includes('battle.tower.item'))).toBe(true);
  });

  it('el piso 10: descanso completo y punto de control, con el hito (una vez) y el aviso', () => {
    const { s, b } = setup({ floor: 10, win: true });
    s.team[1].hp = 1; // un compañero malherido (no combate)
    s.team[1].status = 'psn';
    const texts = play(b);
    expect(b.result).toBe('win');
    expect(s.tower).toMatchObject({ best: 10, floor: 11, checkpoint: 10, claimed: [10] });
    expect(s.team.every((c) => c.hp === maxHpOf(c) && !c.status)).toBe(true);
    expect(texts.some((t) => t.includes('battle.tower.checkpoint'))).toBe(true);
    expect(texts.some((t) => t.includes('battle.tower.milestone'))).toBe(true);
  });

  it('los combates de la Torre no sueltan objetos de los salvajes ni cuentan como combates normales de la zona', () => {
    const { s, b } = setup({ floor: 3, win: true });
    const caught = JSON.stringify(s.progress);
    play(b);
    expect(JSON.stringify(s.progress)).toBe(caught);
  });
});

describe('derrota', () => {
  it('vuelve al último punto de control, no pierde dinero y lo avisa', () => {
    const { s, b } = setup({ floor: 14, win: false, tower: { best: 16, floor: 14, checkpoint: 10, claimed: [10] } });
    const money = s.player.money;
    const texts = play(b);
    expect(b.result).toBe('lose');
    expect(s.tower).toMatchObject({ best: 16, floor: 11, checkpoint: 10 });
    expect(s.player.money).toBe(money);
    expect(texts.some((t) => t.includes('battle.tower.lost'))).toBe(true);
  });

  it('sin punto de control, vuelve al piso 1', () => {
    const { s, b } = setup({ floor: 6, win: false, tower: { best: 6, floor: 6, checkpoint: 0, claimed: [] } });
    play(b);
    expect(b.result).toBe('lose');
    expect(s.tower!.floor).toBe(1);
  });

  it('una derrota normal (no de la Torre) sigue quitando dinero como siempre', () => {
    const rng = mulberry32(7);
    const s = newGame('Prueba', 1, rng, 0);
    s.player.money = 5000;
    const hero = createCreature(6, 3, rng);
    hero.hp = 1;
    s.team = [hero];
    const e = createCreature(19, 90, rng);
    e.moves = ['placaje'];
    const { battle } = startBattle(s, [e], 'trainer', rng, 'Rival');
    play(battle);
    expect(battle.result).toBe('lose');
    expect(s.player.money).toBeLessThan(5000);
    expect(s.tower).toBeUndefined();
    expect(MOVES.placaje).toBeDefined();
  });
});

describe('sin experiencia en la Torre', () => {
  /** Equipo de tres con Repartir Experiencia, una criatura a punto de subir de nivel y otra con la evolución por nivel pendiente; combate contra un rival débil. */
  function xpSetup(tower: boolean): { s: GameState; b: Battle } {
    const rng = mulberry32(11);
    const s = newGame('Prueba', 1, rng, 0);
    s.weather = { kind: 'clear', until: Number.MAX_SAFE_INTEGER };
    s.player.badges = ['pradera'];
    s.player.expShare = true;
    s.bag.repartir_exp = 1;
    const hero = createCreature(4, 40, rng);
    hero.moves = ['placaje'];
    const nearLevel = createCreature(7, 15, rng);
    nearLevel.exp = expForLevel(16) - 1;
    const pendingEvo = createCreature(4, 20, rng); // Charmander nivel 20: ya le toca evolucionar por nivel
    s.team = [hero, nearLevel, pendingEvo];
    s.tower = { best: 0, floor: 1, checkpoint: 0, claimed: [] };
    const e = createCreature(19, 50, rng);
    e.moves = ['placaje'];
    e.hp = 1;
    const e2 = createCreature(19, 50, rng);
    e2.moves = ['placaje'];
    e2.hp = 1;
    const { battle } = startBattle(s, [e, e2], 'trainer', rng, 'Torre 1', tower ? { tower: 1 } : {});
    return { s, b: battle };
  }
  const snapshot = (s: GameState) => ({ team: s.team.map((c) => [c.species, c.level, c.exp]), trainerXp: s.player.xp });

  it('tras un combate de la Torre, la experiencia, los niveles y las especies de todo el equipo son idénticos (y la experiencia del entrenador)', () => {
    const { s, b } = xpSetup(true);
    const before = snapshot(s);
    const texts = play(b);
    expect(b.result).toBe('win');
    expect(snapshot(s)).toEqual(before);
    expect(texts.some((t) => t === 'battle.exp' || t === 'battle.levelUp' || t === 'battle.expShare' || t === 'battle.evo.start')).toBe(false);
    expect(s.tower).toMatchObject({ best: 1, floor: 2 }); // pero el piso sí se supera
  });

  it('control: el mismo combate fuera de la Torre sí da experiencia, sube de nivel, reparte y evoluciona (el test no es vacío)', () => {
    const { s, b } = xpSetup(false);
    const before = snapshot(s);
    const texts = play(b);
    expect(b.result).toBe('win');
    expect(texts).toEqual(expect.arrayContaining(['battle.exp', 'battle.levelUp', 'battle.expShare', 'battle.evo.start']));
    const after = snapshot(s);
    expect(after.team[0][2]).toBeGreaterThan(before.team[0][2] as number); // la que lucha
    expect(after.team[1][1]).toBeGreaterThan(before.team[1][1] as number); // el reparto la sube de nivel
    expect(after.team[2][0]).not.toBe(before.team[2][0]); // y la que tenía la evolución pendiente evoluciona
  });

  it('perder en la Torre tampoco toca la experiencia del equipo', () => {
    const rng = mulberry32(12);
    const s = newGame('Prueba', 1, rng, 0);
    s.weather = { kind: 'clear', until: Number.MAX_SAFE_INTEGER };
    s.player.badges = ['pradera'];
    const weak = createCreature(4, 20, rng);
    weak.hp = 1;
    const pending = createCreature(7, 20, rng);
    pending.hp = 0;
    s.team = [weak, pending];
    const strong = createCreature(19, 90, rng);
    strong.moves = ['placaje'];
    const { battle } = startBattle(s, [strong], 'trainer', rng, 'Torre 1', { tower: 1 });
    const before = snapshot(s);
    play(battle);
    expect(battle.result).toBe('lose');
    expect(snapshot(s)).toEqual(before);
  });
});
