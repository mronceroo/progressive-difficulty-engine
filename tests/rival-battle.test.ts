/**
 * Duelo amistoso del rival (BattleOpts.friendly): ni dinero, ni victorias, ni experiencia, ni objetos, ni encargos; perder no cuesta nada y deja el equipo curado.
 */
import { describe, expect, it } from 'vitest';
import { chooseMove, startBattle, type Battle, type BattleEvent } from '../src/core/battle';
import { createCreature, maxHpOf } from '../src/core/creature';
import { mulberry32 } from '../src/core/rng';
import { newGame } from '../src/core/state';
import type { Creature, GameState } from '../src/core/types';

function play(strong: boolean, friendly: boolean): { s: GameState; ev: BattleEvent[]; b: Battle; before: { money: number; wins: number; xp: number; exp: number } } {
  const s = newGame('T', 4, mulberry32(1), 0);
  const me = s.team[0];
  me.level = strong ? 60 : 5;
  me.exp = me.level ** 3;
  me.moves = ['ascuas'];
  me.hp = maxHpOf(me);
  s.player.money = 1000;
  const foe: Creature = createCreature(16, strong ? 5 : 60, mulberry32(2));
  foe.moves = ['placaje'];
  const before = { money: s.player.money, wins: s.player.wins, xp: s.player.xp, exp: me.exp };
  const { battle: b, events } = startBattle(s, [foe], 'trainer', mulberry32(3), 'Demo Traka', { friendly });
  const ev = [...events];
  for (let i = 0; i < 60 && b.phase !== 'ended'; i++) {
    if (b.phase === 'choose') ev.push(...chooseMove(b, 0));
    else break;
  }
  return { s, ev, b, before };
}
const keys = (ev: BattleEvent[]): string[] => ev.flatMap((e) => (e.t === 'msg' ? [e.key] : []));

describe('duelo amistoso', () => {
  it('ganar: sin dinero, victorias, experiencia (de la criatura ni de entrenador) ni mensaje de premio; solo el aviso amistoso', () => {
    const r = play(true, true);
    expect(r.b.result).toBe('win');
    expect(r.s.player.money).toBe(r.before.money);
    expect(r.s.player.wins).toBe(r.before.wins);
    expect(r.s.player.xp).toBe(r.before.xp);
    expect(r.s.team[0].exp).toBe(r.before.exp);
    expect(keys(r.ev)).toContain('battle.friendly.won');
    expect(keys(r.ev)).not.toContain('battle.won.money');
    expect(keys(r.ev)).not.toContain('battle.exp');
  });

  it('control: el mismo combate sin ser amistoso sí da dinero, victoria y experiencia', () => {
    const r = play(true, false);
    expect(r.b.result).toBe('win');
    expect(r.s.player.money).toBeGreaterThan(r.before.money);
    expect(r.s.player.wins).toBe(r.before.wins + 1);
    expect(keys(r.ev)).toContain('battle.won.money');
  });

  it('perder: no se pierde dinero y el equipo queda curado', () => {
    const r = play(false, true);
    expect(r.b.result).toBe('lose');
    expect(r.s.player.money).toBe(r.before.money);
    expect(r.s.team.every((c) => c.hp === maxHpOf(c))).toBe(true);
    expect(keys(r.ev)).toContain('battle.friendly.lost');
    expect(keys(r.ev)).not.toContain('battle.lose.money');
  });

  it('control: perder un combate normal cuesta dinero y deja el equipo caído', () => {
    const r = play(false, false);
    expect(r.b.result).toBe('lose');
    expect(r.s.player.money).toBeLessThan(r.before.money);
    expect(r.s.team[0].hp).toBe(0);
  });
});
