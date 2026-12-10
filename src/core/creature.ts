import { ITEMS, MOVES, SPECIES } from './data';
import type { Creature, Evolution, Gender, HeldDef, Species, Stats } from './types';
import { makeUid, type Rng } from './rng';

/** Nivel máximo de cualquier criatura (jugador y rivales). Las validaciones de carga usan solo esta constante. */
export const MAX_LEVEL = 99;
export const MAX_MOVES = 4;
export const TEAM_SIZE = 6;

export function getSpecies(id: number): Species {
  const s = SPECIES.get(id);
  if (!s) throw new Error(`Especie desconocida: ${id}`);
  return s;
}

export function calcStat(base: number, level: number): number {
  return Math.floor((2 * base * level) / 100) + 5;
}

export function calcMaxHp(base: number, level: number): number {
  return Math.floor((2 * base * level) / 100) + level + 10;
}

export function statsOf(c: Creature): Stats {
  const b = getSpecies(c.species).base;
  return {
    hp: calcMaxHp(b.hp, c.level),
    atk: calcStat(b.atk, c.level),
    def: calcStat(b.def, c.level),
    spa: calcStat(b.spa, c.level),
    spd: calcStat(b.spd, c.level),
    spe: calcStat(b.spe, c.level),
  };
}

export function maxHpOf(c: Creature): number {
  return calcMaxHp(getSpecies(c.species).base.hp, c.level);
}

/** Curva "media-rápida": experiencia total necesaria para alcanzar un nivel. */
export function expForLevel(level: number): number {
  return level ** 3;
}

export function expProgress(c: Creature): { current: number; needed: number; pct: number } {
  if (c.level >= MAX_LEVEL) return { current: 1, needed: 1, pct: 1 };
  const floor = expForLevel(c.level);
  const next = expForLevel(c.level + 1);
  const current = Math.max(0, c.exp - floor);
  const needed = next - floor;
  return { current, needed, pct: Math.min(1, current / needed) };
}

export function isFainted(c: Creature): boolean {
  return c.hp <= 0;
}

/** Ataque directo o estado mayor: el repertorio «de siempre». El resto (estadísticas, curación, confusión) es de apoyo. */
function isMainMove(id: string): boolean {
  const m = MOVES[id];
  return !!m && (m.category !== 'status' || !!m.effect);
}

/**
 * Ataques con los que nace una criatura de ese nivel: los últimos que aprende. Siempre prioriza los ataques directos:
 * si conoce 4 o más, lleva 3 de ellos y 1 de apoyo (si lo hay).
 */
export function initialMoves(species: Species, level: number): string[] {
  const known: [number, string][] = [];
  for (const [lv, mv] of species.learnset) {
    if (lv <= level && !known.some((k) => k[1] === mv)) known.push([lv, mv]);
  }
  const main = known.filter(([, m]) => isMainMove(m));
  const support = known.filter(([, m]) => !isMainMove(m));
  let pick: [number, string][];
  if (main.length >= MAX_MOVES && support.length > 0) pick = [...main.slice(-(MAX_MOVES - 1)), support[support.length - 1]];
  else pick = [...main.slice(-MAX_MOVES), ...support.slice(-(MAX_MOVES - Math.min(MAX_MOVES, main.length)))];
  pick = pick.slice(0, MAX_MOVES);
  pick.sort((x, y) => x[0] - y[0]);
  return pick.map(([, m]) => m);
}

/** Probabilidad de que una criatura salvaje sea variocolor (1/200: la real, 1/4096, no la vería nadie). */
export const SHINY_CHANCE = 1 / 200;

/** Sexo que toca a un identificador con esa proporción de hembras (octavos). Sin números aleatorios extra. */
export function rollGender(uid: string, genderRate: number): Gender | undefined {
  if (genderRate < 0) return undefined;
  if (genderRate === 0) return 'm';
  if (genderRate >= 8) return 'f';
  let h = 7;
  for (let i = 0; i < uid.length; i++) h = (h * 37 + uid.charCodeAt(i) + 11) >>> 0;
  return h % 8 < genderRate ? 'f' : 'm';
}

/** Sexo de la criatura: el guardado, o el que le corresponde por su identificador. Las especies de un solo sexo mandan. */
export function genderOf(c: Creature): Gender | undefined {
  const rate = getSpecies(c.species).genderRate;
  if (rate < 0) return undefined;
  if (rate === 0) return 'm';
  if (rate >= 8) return 'f';
  return c.gender ?? rollGender(c.uid, rate);
}

export function createCreature(speciesId: number, level: number, rng: Rng, shinyChance = 0): Creature {
  const sp = getSpecies(speciesId);
  const c: Creature = {
    uid: makeUid(rng),
    species: speciesId,
    level,
    exp: expForLevel(level),
    hp: 0,
    moves: initialMoves(sp, level),
  };
  c.hp = maxHpOf(c);
  const g = rollGender(c.uid, sp.genderRate);
  if (g) c.gender = g;
  if (shinyChance > 0 && rng() < shinyChance) c.shiny = true;
  return c;
}

export function fullHeal(c: Creature): void {
  c.hp = maxHpOf(c);
  delete c.status;
  delete c.sleepTurns;
  delete c.pp; // sin dato = todos los PP al máximo
}

// ----------------------------------------------------------------- PP

/** Fracción de los PP máximos que recupera todo el equipo tras cada combate. */
export const PP_REGEN_PER_BATTLE = 0.25;
/** Movimiento que se usa cuando no queda ningún PP; no gasta PP. */
export const STRUGGLE = 'forcejeo';

export function maxPpOf(moveId: string): number {
  return MOVES[moveId]?.pp ?? 10;
}

/** PP restantes del movimiento en la posición `i`. */
export function ppOf(c: Creature, i: number): number {
  const max = maxPpOf(c.moves[i]);
  const v = c.pp?.[i];
  return v === undefined ? max : Math.max(0, Math.min(max, v));
}

function ensurePp(c: Creature): number[] {
  const pp = c.moves.map((_, i) => ppOf(c, i));
  c.pp = pp;
  return pp;
}

export function spendPp(c: Creature, i: number): void {
  const pp = ensurePp(c);
  pp[i] = Math.max(0, pp[i] - 1);
}

/** Devuelve PP a todos los movimientos (`amount` = 0 → completos). Devuelve cuántos PP se recuperaron en total. */
export function restorePp(c: Creature, amount = 0): number {
  const before = c.moves.map((_, i) => ppOf(c, i));
  const pp = c.moves.map((m, i) => (amount > 0 ? Math.min(maxPpOf(m), before[i] + amount) : maxPpOf(m)));
  c.pp = pp;
  return pp.reduce((n, v, i) => n + v - before[i], 0);
}

/** Recupera una fracción de los PP máximos de cada movimiento (mínimo 1). */
export function regenPp(c: Creature, fraction = PP_REGEN_PER_BATTLE): void {
  const pp = c.moves.map((m, i) => Math.min(maxPpOf(m), ppOf(c, i) + Math.max(1, Math.ceil(maxPpOf(m) * fraction))));
  if (pp.every((v, i) => v >= maxPpOf(c.moves[i]))) delete c.pp;
  else c.pp = pp;
}

export function ppFull(c: Creature): boolean {
  return c.moves.every((_, i) => ppOf(c, i) >= maxPpOf(c.moves[i]));
}

export function noPpLeft(c: Creature): boolean {
  return c.moves.every((_, i) => ppOf(c, i) <= 0);
}

export interface LevelUpResult {
  levels: number[];
  /** Ataques aprendidos al instante (había hueco). */
  learned: { level: number; move: string }[];
  /** Ataques nuevos que esperan a que el jugador elija cuál olvidar. */
  pending: string[];
}

/** Suma experiencia, sube de nivel y aprende movimientos (si no hay hueco, quedan pendientes). Modifica la criatura. */
export function addExp(c: Creature, amount: number): LevelUpResult {
  const result: LevelUpResult = { levels: [], learned: [], pending: [] };
  c.exp = Math.min(c.exp + Math.max(0, Math.floor(amount)), expForLevel(MAX_LEVEL));
  while (c.level < MAX_LEVEL && c.exp >= expForLevel(c.level + 1)) {
    const before = maxHpOf(c);
    c.level += 1;
    if (c.hp > 0) c.hp += maxHpOf(c) - before;
    result.levels.push(c.level);
    for (const [lv, mv] of getSpecies(c.species).learnset) {
      if (lv !== c.level || c.moves.includes(mv) || c.pending?.includes(mv)) continue;
      if (c.moves.length < MAX_MOVES) {
        c.moves.push(mv);
        if (c.pp) c.pp[c.moves.length - 1] = maxPpOf(mv);
        result.learned.push({ level: lv, move: mv });
      } else {
        (c.pending ??= []).push(mv);
        result.pending.push(mv);
      }
    }
  }
  return result;
}

// ----------------------------------------------------------------- aprender y recordar ataques

/** Precio de que el Recordador de ataques enseñe de nuevo un ataque que se olvidó o se rechazó. */
export const RELEARN_COST = 400;

export function pendingMoves(c: Creature): string[] {
  return c.pending ?? [];
}

/** Ataques que la criatura conoció (o rechazó) y ya no tiene: se pueden recordar pagando. Nunca incluye ataques que no tuvo. */
export function relearnable(c: Creature): string[] {
  return (c.forgotten ?? []).filter((m) => m in MOVES && !c.moves.includes(m) && !c.pending?.includes(m));
}

function removePending(c: Creature, move: string): void {
  if (!c.pending) return;
  c.pending = c.pending.filter((m) => m !== move);
  if (c.pending.length === 0) delete c.pending;
}

function addForgotten(c: Creature, move: string): void {
  const list = (c.forgotten ??= []);
  if (!list.includes(move)) list.push(move);
}

function removeForgotten(c: Creature, move: string): void {
  if (!c.forgotten) return;
  c.forgotten = c.forgotten.filter((m) => m !== move);
  if (c.forgotten.length === 0) delete c.forgotten;
}

/** El jugador decide no aprender un ataque pendiente: deja de estar pendiente y pasa a ser recordable de pago. */
export function declinePending(c: Creature, move: string): void {
  if (!c.pending?.includes(move)) return;
  removePending(c, move);
  addForgotten(c, move);
}

/**
 * Enseña `move` a la criatura. Si ya conoce 4, `forgetIdx` es la posición del ataque que olvida.
 * Devuelve el ataque olvidado (o null si había hueco) o undefined si no se pudo.
 */
export function teachMove(c: Creature, move: string, forgetIdx?: number): { forgot: string | null } | undefined {
  if (!(move in MOVES) || c.moves.includes(move)) return undefined;
  if (c.moves.length < MAX_MOVES) {
    c.moves.push(move);
    if (c.pp) c.pp[c.moves.length - 1] = maxPpOf(move);
    removePending(c, move);
    removeForgotten(c, move);
    return { forgot: null };
  }
  if (forgetIdx === undefined || !Number.isInteger(forgetIdx) || forgetIdx < 0 || forgetIdx >= c.moves.length) return undefined; // NaN o fraccionario: no es una posición
  const forgot = c.moves[forgetIdx];
  c.moves[forgetIdx] = move;
  if (c.pp) c.pp[forgetIdx] = maxPpOf(move);
  removePending(c, move);
  removeForgotten(c, move);
  addForgotten(c, forgot);
  return { forgot };
}

// ----------------------------------------------------------------- evolución

/** Qué efecto tiene el objeto que lleva equipado (si lleva alguno y existe). */
export function heldDef(c: Creature): HeldDef | undefined {
  return c.held ? ITEMS[c.held]?.held : undefined;
}

/** ¿Lleva la Piedra Eterna (o algo parecido) que le impide evolucionar? */
export const evolutionBlocked = (c: Creature): boolean => heldDef(c)?.noEvolve === true;

/** Evolución por nivel disponible ahora mismo (si la hay). */
export function levelEvolution(c: Creature): Evolution | undefined {
  if (evolutionBlocked(c)) return undefined;
  const g = genderOf(c);
  const options = (getSpecies(c.species).evolves ?? []).filter((e) => e.level !== undefined && c.level >= e.level && (!e.gender || e.gender === g));
  if (options.length <= 1) return options[0];
  // Varias posibilidades (Wurmple, Tyrogue…): la criatura elige siempre la misma según su identificador.
  let h = 0;
  for (let i = 0; i < c.uid.length; i++) h = (h * 31 + c.uid.charCodeAt(i)) >>> 0;
  return options[h % options.length];
}

/** Evolución que provoca un objeto (piedra) en esta criatura. */
export function itemEvolution(c: Creature, itemId: string): Evolution | undefined {
  if (evolutionBlocked(c)) return undefined;
  const g = genderOf(c);
  return getSpecies(c.species).evolves?.find((e) => e.item === itemId && (!e.gender || e.gender === g));
}

/** Cambia de especie conservando el daño recibido (gana la diferencia de PS máximos). */
export function evolveTo(c: Creature, to: number): void {
  const before = maxHpOf(c);
  const g = genderOf(c);
  c.species = to;
  const rate = getSpecies(to).genderRate;
  if (rate < 0) delete c.gender;
  else if (rate === 0) c.gender = 'm';
  else if (rate >= 8) c.gender = 'f';
  else if (g) c.gender = g;
  if (c.hp > 0) c.hp += maxHpOf(c) - before;
}

/** Estados que no sobreviven al combate: sueño y congelación (veneno, quemadura y parálisis sí persisten). */
export function clearTemporary(c: Creature): void {
  if (c.status === 'slp' || c.status === 'frz') clearStatus(c);
  else delete c.sleepTurns;
}

export function clearStatus(c: Creature): void {
  delete c.status;
  delete c.sleepTurns;
}

// ------------------------------------------------------------ intercambio

/** Recibida por intercambio pero aún sin la confirmación final: no se puede usar, equipar ni liberar. */
export const isInert = (c: Creature): boolean => c.trade?.state === 'pending';

/** Bloqueada por una oferta de intercambio que sigue abierta. */
export const isLocked = (c: Creature, now: number): boolean => !!c.lock && c.lock.until > now;
