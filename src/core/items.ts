import { ITEMS } from './data';
import { MAX_LEVEL, RELEARN_COST, evolutionBlocked, addExp, clearStatus, pendingMoves, relearnable, teachMove, ppFull, restorePp, evolveTo, expForLevel, getSpecies, isFainted, itemEvolution, levelEvolution, maxHpOf } from './creature';
import { markCaught } from './state';
import { registerShiny } from './shiny';
import type { Creature, GameState, Item } from './types';
import { msg, seqMsg, type Msg } from '../i18n';

export interface UseResult {
  ok: boolean;
  msg: Msg;
  /** Si la criatura evolucionó al usar el objeto. */
  evolved?: { from: number; to: number };
}

export function countOf(state: GameState, itemId: string): number {
  return state.bag[itemId] ?? 0;
}

export function addItem(state: GameState, itemId: string, qty = 1): void {
  state.bag[itemId] = countOf(state, itemId) + qty;
}

/** Descuenta una unidad. Devuelve false si no quedan. */
export function consumeItem(state: GameState, itemId: string): boolean {
  const n = countOf(state, itemId);
  if (n <= 0) return false;
  if (n === 1) delete state.bag[itemId];
  else state.bag[itemId] = n - 1;
  return true;
}

/**
 * Aplica una poción o un revivir a una criatura. NO descuenta el objeto
 * (lo hace quien llama solo si `ok` es true).
 */
export function applyItemToCreature(item: Item, c: Creature): UseResult {
  const name = { sp: c.species };
  const max = maxHpOf(c);
  if (item.kind === 'heal') {
    if (isFainted(c) || c.hp >= max) return { ok: false, msg: msg('item.noEffect', { name }) };
    const gained = Math.min(item.heal ?? 0, max - c.hp);
    c.hp += gained;
    return { ok: true, msg: msg('item.healed', { name, hp: gained }) };
  }
  if (item.kind === 'revive') {
    if (!isFainted(c)) return { ok: false, msg: msg('item.notFainted', { name }) };
    c.hp = Math.max(1, Math.floor(max * (item.revive ?? 0.5)));
    clearStatus(c);
    delete c.pp; // revivir también devuelve todos los PP
    return { ok: true, msg: msg('item.revived', { name }) };
  }
  if (item.kind === 'cure') {
    if (isFainted(c) || !c.status) return { ok: false, msg: msg('item.noEffect', { name }) };
    clearStatus(c);
    return { ok: true, msg: msg('item.cured', { name }) };
  }
  if (item.kind === 'pp') {
    if (isFainted(c)) return { ok: false, msg: msg('item.fainted', { name }) };
    if (ppFull(c)) return { ok: false, msg: msg('item.noEffect', { name }) };
    restorePp(c, item.restorePp ?? 0);
    return { ok: true, msg: msg('item.ppRestored', { name }) };
  }
  if (item.kind === 'stone') {
    if (evolutionBlocked(c) && getSpecies(c.species).evolves?.some((e) => e.item === item.id)) return { ok: false, msg: msg('item.everstone', { name }) };
    const evo = itemEvolution(c, item.id);
    if (!evo) return { ok: false, msg: msg('item.noEffectSeems', { name }) };
    return doEvolve(c, evo.to, [msg('item.evolving', { name })]);
  }
  if (item.kind === 'candy') {
    if (c.level >= MAX_LEVEL) return { ok: false, msg: msg('item.maxLevel', { name }) };
    const res = addExp(c, expForLevel(c.level + 1) - c.exp);
    const lines: Msg[] = [msg('item.levelUp', { name, level: c.level })];
    for (const l of res.learned) lines.push(msg('item.learned', { move: { mv: l.move } }));
    if (res.pending.length) lines.push(msg('item.wantsToLearn', { moves: { list: res.pending.map((m) => ({ mv: m })) } }));
    const evo = levelEvolution(c);
    if (evo) return doEvolve(c, evo.to, lines);
    return { ok: true, msg: seqMsg(...lines) };
  }
  return { ok: false, msg: msg('item.cantUse') };
}

/** ¿Serviría este objeto a esta criatura ahora mismo? (se prueba sobre una copia; no cambia nada) */
export function canUseOn(item: Item, c: Creature): boolean {
  const copy: Creature = { ...c, moves: [...c.moves], pp: c.pp ? [...c.pp] : undefined, pending: c.pending ? [...c.pending] : undefined, forgotten: c.forgotten ? [...c.forgotten] : undefined };
  return applyItemToCreature(item, copy).ok;
}

function doEvolve(c: Creature, to: number, before: Msg[]): UseResult {
  const from = c.species;
  evolveTo(c, to);
  return { ok: true, msg: seqMsg(...before, msg('item.nowIs', { name: { sp: to } })), evolved: { from, to } };
}

/** Registra la especie evolucionada en la Pokédex (para llamarlo tras evolucionar). */
export function registerEvolution(state: GameState, to: number, evolved?: Creature): boolean {
  const isNew = markCaught(state, to);
  if (evolved) registerShiny(state, evolved); // un variocolor evolucionado cuenta como variocolor de la nueva especie
  return isNew;
}

/**
 * Enseña un ataque a una criatura. Si estaba pendiente es gratis; si no, es del Recordador de ataques y cuesta RELEARN_COST.
 * `forgetIdx` es obligatorio cuando ya conoce 4 ataques.
 */
export function learnMove(state: GameState, c: Creature, move: string, forgetIdx?: number): UseResult {
  const name = { sp: c.species };
  const free = pendingMoves(c).includes(move);
  if (!free && !relearnable(c).includes(move)) return { ok: false, msg: msg('item.cantRemember', { name }) };
  if (!free && state.player.money < RELEARN_COST) return { ok: false, msg: msg('common.noMoney') };
  const res = teachMove(c, move, forgetIdx);
  if (!res) return { ok: false, msg: msg('item.chooseForget') };
  if (!free) state.player.money -= RELEARN_COST;
  const mv = { mv: move };
  return { ok: true, msg: res.forgot ? msg('item.forgotLearned', { name, old: { mv: res.forgot }, move: mv }) : msg('item.learnedMove', { name, move: mv }) };
}

export function buyItem(state: GameState, itemId: string, qty: number): UseResult {
  const item = ITEMS[itemId];
  if (!item || qty <= 0) return { ok: false, msg: msg('common.buyInvalid') };
  const cost = item.price * qty;
  if (state.player.money < cost) return { ok: false, msg: msg('common.noMoney') };
  state.player.money -= cost;
  addItem(state, itemId, qty);
  return { ok: true, msg: msg('common.bought', { qty, item: { it: itemId } }) };
}
