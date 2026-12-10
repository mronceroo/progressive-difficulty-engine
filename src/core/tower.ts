/**
 * Torre infinita (punto 5, docs/PLAN_FASE_1.md §5). Una escalera de combates de entrenador que se abre al conseguir la primera medalla.
 *
 * Reglas (decididas por el autor, 2026-10-07; revisadas el 2026-10-08: abierta tras la primera medalla, sin experiencia, nivel mínimo por piso y premios por medallas):
 *  - cada piso es un combate de entrenador generado por una función del número de piso: equipo de 3 criaturas al principio, subiendo a 6 hacia el
 *    piso 20 (pisos 1–6: 3; 7–12: 4; 13–19: 5; desde el 20: 6), tipos por tramo de 5 pisos y un jefe cada 10 pisos con la IA del Campeón;
 *  - SIN curación gratuita entre pisos (solo con los objetos de la mochila); DESCANSO COMPLETO cada 10 pisos, que además es el PUNTO DE CONTROL:
 *    al perder, la carrera se reanuda en el último punto de control (no en el piso 1);
 *  - el premio ordinario de un piso se cobra SOLO LA PRIMERA VEZ que se supera (`floor > best`): repetir tramos no da dinero ni objetos ni victorias
 *    contadas; los hitos (pisos 10, 25, 50 y 100) se reclaman una sola vez;
 *  - los niveles son el mayor entre el MÍNIMO del piso (sube poco a poco y da un escalón en cada punto de control) y el nivel que sigue a tu equipo
 *    (como líderes y Liga, con un margen que crece con el piso), con techo 98;
 *  - SIN EXPERIENCIA: en la Torre ninguna criatura gana experiencia (ni sube de nivel, ni evoluciona por nivel, ni reparte experiencia) y tampoco el
 *    entrenador: la Torre mide lo que ya has conseguido fuera, no es un atajo para subir de nivel;
 *  - los premios dependen del progreso de la historia: el tope de dinero por piso, los objetos y el dinero de los hitos crecen con las medallas (y los
 *    mejores objetos exigen ser Campeón), para que abrirla pronto no sea un atajo económico.
 *
 * Todo es función pura sobre el estado y el azar que se le pasa (`rng`), para probarlo y simularlo. El motor de combate (`battle.ts`) llama a
 * `winFloor` / `loseFloor` al cerrar un combate de la Torre.
 */
import { createCreature, fullHeal } from './creature';
import { ITEMS, SPECIES_LIST } from './data';
import { addItem } from './items';
import { clampInt } from './limits';
import { RIVAL_CAP, rivalCeiling } from './rivals';
import type { AiRole } from './ai';
import type { Rng } from './rng';
import type { Creature, GameState, TypeId } from './types';

/** Último piso posible (tope de los números guardados; en la práctica no se llega). */
export const MAX_FLOOR = 999;
/** Cada cuántos pisos hay descanso completo, punto de control y un jefe. */
export const CHECKPOINT_EVERY = 10;

/** Lo que se guarda de la Torre (`GameState.tower`). */
export interface TowerState {
  /** Piso más alto superado alguna vez. */
  best: number;
  /** Piso al que toca combatir ahora (1-based). */
  floor: number;
  /** Último punto de control alcanzado (múltiplo de 10; 0 = ninguno): al perder se vuelve a `checkpoint + 1`. */
  checkpoint: number;
  /** Hitos ya reclamados (pisos). */
  claimed: number[];
}

export const emptyTower = (): TowerState => ({ best: 0, floor: 1, checkpoint: 0, claimed: [] });

/** La Torre se abre al conseguir la primera medalla. */
export const towerOpen = (s: GameState): boolean => s.player.badges.length >= 1 && !s.nuzlocke; // la carrera Nuzlocke no admite la Torre

/** El estado de la Torre de la partida (vacío si no se ha empezado). */
export const towerOf = (s: GameState): TowerState => s.tower ?? emptyTower();

export const isBossFloor = (floor: number): boolean => floor > 0 && floor % CHECKPOINT_EVERY === 0;

/** Criaturas del equipo rival: 3 al principio, 6 desde el piso 20. */
export function towerTeamSize(floor: number): number {
  if (floor <= 6) return 3;
  if (floor <= 12) return 4;
  if (floor <= 19) return 5;
  return 6;
}

/** Rol de IA de un piso: entrenador común al principio, y la IA de los líderes, la Liga y el Campeón según se sube (los jefes, siempre con la del Campeón). */
export function towerRole(floor: number): AiRole {
  if (isBossFloor(floor)) return 'champion';
  if (floor >= 20) return 'league';
  if (floor >= 10) return 'leaderLate';
  return 'trainer';
}

/**
 * Reglas de nivel de la Torre (campos, como `RIVAL_RULES`: los modos futuros pasan su propia regla). El nivel de un piso es el MAYOR de dos:
 *  - el nivel que sigue a tu equipo (`T`): empieza muy por debajo (sin curación entre pisos, los primeros pisos tienen que poder superarse con pocos
 *    objetos) y sube con el piso hasta un margen máximo, sin pasar del techo de siempre (`rivalCeiling`);
 *  - el MÍNIMO del piso, que no depende de tu equipo: sube poco a poco por piso y da un escalón en cada punto de control. Con un equipo flojo es el
 *    que manda: la Torre deja de ser un paseo y marca hasta dónde llega cada etapa de la historia.
 * El resultado nunca pasa de `cap` (98).
 */
export interface TowerRule {
  /** Margen sobre `T` en el piso 1 (negativo). */
  marginStart: number;
  /** Niveles de margen que se ganan por piso. */
  marginPerFloor: number;
  /** Margen máximo. */
  marginMax: number;
  /** Niveles extra de los jefes sobre el nivel que sigue a tu equipo. */
  boss: number;
  /** Nivel mínimo del piso 1. */
  minBase: number;
  /** Niveles que sube el mínimo por cada piso. */
  minPerFloor: number;
  /** Escalón del mínimo en cada punto de control (se suma desde el piso del jefe: 10, 20, 30…). */
  minStep: number;
  /** Techo absoluto de nivel (98: el 99 queda para el jefe final del postjuego). */
  cap: number;
}
export const TOWER_RULES: TowerRule = { marginStart: -24, marginPerFloor: 0.7, marginMax: 8, boss: 2, minBase: 4, minPerFloor: 0.6, minStep: 2, cap: RIVAL_CAP };

/** Margen de nivel sobre tu equipo (`T`): empieza por debajo y sube con el piso. */
export function towerMargin(floor: number, rule: TowerRule = TOWER_RULES): number {
  return Math.min(rule.marginMax, rule.marginStart + Math.floor(floor * rule.marginPerFloor));
}

/** Nivel mínimo de un piso (no depende de tu equipo): sube por piso y con un escalón en cada punto de control. */
export function towerMinLevel(floor: number, rule: TowerRule = TOWER_RULES): number {
  return Math.min(rule.cap, Math.max(1, Math.round(rule.minBase + rule.minPerFloor * (floor - 1) + rule.minStep * Math.floor(floor / CHECKPOINT_EVERY))));
}

/** Nivel que sigue a tu equipo de nivel `T` en un piso: su margen (más el de los jefes) sin pasar del techo de siempre. */
export function towerAdaptiveLevel(floor: number, T: number, rule: TowerRule = TOWER_RULES): number {
  return Math.min(rivalCeiling(T), Math.round(T) + towerMargin(floor, rule) + (isBossFloor(floor) ? rule.boss : 0));
}

/** Nivel de las criaturas de un piso para un equipo de nivel `T`: el mayor entre el mínimo del piso y el que sigue a tu equipo, con techo 98. */
export function towerLevel(floor: number, T: number, rule: TowerRule = TOWER_RULES): number {
  return Math.min(rule.cap, Math.max(towerMinLevel(floor, rule), towerAdaptiveLevel(floor, T, rule)));
}

/** Tipo del tramo de 5 pisos (cada tramo, un tipo distinto). */
export const TRAMO_TYPES: readonly TypeId[] = [
  'normal', 'fire', 'water', 'grass', 'electric', 'ice', 'fighting', 'poison', 'ground', 'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy',
];
export const towerTheme = (floor: number): TypeId => TRAMO_TYPES[Math.floor((Math.max(1, floor) - 1) / 5) % TRAMO_TYPES.length];

const bst = (id: number): number => {
  const b = SPECIES_LIST.find((s) => s.id === id)!.base;
  return b.hp + b.atk + b.def + b.spa + b.spd + b.spe;
};

/** Especies disponibles: formas finales (sin evolución), sin legendarios ni crías. */
const FINAL_FORMS = SPECIES_LIST.filter((s) => !s.legendary && !s.baby && (s.evolves ?? []).length === 0);
const BST = new Map(FINAL_FORMS.map((s) => [s.id, bst(s.id)]));

/** Fuerza mínima de las especies de un piso (suma de estadísticas base): sube de 330 a 500. */
export const towerMinBst = (floor: number): number => Math.min(500, 330 + floor * 4);

/** Especies candidatas de un tipo en un piso, de más flojas a más fuertes (siempre hay alguna: si ninguna llega a la fuerza mínima, las mejores del tipo). */
export function towerPool(type: TypeId | null, floor: number): number[] {
  const min = towerMinBst(floor);
  const of = FINAL_FORMS.filter((s) => (type === null || s.types.includes(type)) && (BST.get(s.id) ?? 0) >= min).map((s) => s.id);
  if (of.length > 0) return of;
  return FINAL_FORMS.filter((s) => type === null || s.types.includes(type))
    .sort((a, b) => (BST.get(b.id) ?? 0) - (BST.get(a.id) ?? 0))
    .slice(0, 6)
    .map((s) => s.id);
}

/** Equipo de un piso: sobre todo del tipo del tramo (70 %) con algo de variedad; los jefes llevan un imán de su tipo y, desde el 20, Restos. */
export function buildTowerTeam(floor: number, rng: Rng, T: number, rule: TowerRule = TOWER_RULES): Creature[] {
  const size = towerTeamSize(floor);
  const level = towerLevel(floor, T, rule);
  const theme = towerTheme(floor);
  const themed = towerPool(theme, floor);
  const any = towerPool(null, floor);
  const used = new Set<number>();
  const team: Creature[] = [];
  for (let i = 0; i < size; i++) {
    const pool = rng() < 0.7 ? themed : any;
    let id = pool[Math.floor(rng() * pool.length)];
    for (let t = 0; t < 8 && used.has(id); t++) id = pool[Math.floor(rng() * pool.length)];
    used.add(id);
    team.push(createCreature(id, level, rng));
  }
  if (isBossFloor(floor)) {
    const last = team[team.length - 1];
    const sp = SPECIES_LIST.find((s) => s.id === last.species)!;
    if (ITEMS[`iman_${sp.types[0]}`]) last.held = `iman_${sp.types[0]}`;
    if (floor >= 20 && team.length > 1) team[team.length - 2].held = 'restos';
  }
  return team;
}

// ---------------------------------------------------------------- premios

export interface FloorReward {
  money: number;
  items: Record<string, number>;
}

/**
 * Tramos de premio, ligados al progreso de la historia (medallas; el último, además, exige ser Campeón). El tramo cambia el tope de dinero de cada piso, los objetos de
 * cada 5 pisos y el dinero y los objetos de los hitos: abrir la Torre pronto da premios pequeños, no un atajo económico. Los mejores objetos (Caramelo Raro, Master Ball)
 * son solo del Campeón. Como el premio de un piso se cobra una sola vez (la primera que se supera), subirlo con pocas medallas no se recupera luego.
 */
export interface TowerTier {
  /** Medallas necesarias. */
  medals: number;
  /** Además hay que ser Campeón de la Liga. */
  champion?: boolean;
  /** Tope de dinero de un piso. */
  moneyCap: number;
  /** Porcentaje del dinero de los hitos. */
  milestonePct: number;
  /** Objetos de cada 5 pisos, por orden (el doble en los jefes). */
  pool: readonly string[];
  /** Objetos de cada hito. */
  milestoneItems: Readonly<Record<number, Record<string, number>>>;
}

const POOL_LOW: readonly string[] = ['superpocion', 'eter', 'cura_total', 'superpocion', 'revivir'];
const POOL_MID: readonly string[] = ['hiperpocion', 'revivir', 'cura_total', 'eter', 'revivir'];
const POOL_TOP: readonly string[] = ['hiperpocion', 'revivir', 'cura_total', 'eter', 'elixir'];
const ITEMS_LOW: Readonly<Record<number, Record<string, number>>> = {
  10: { superpocion: 3 },
  25: { revivir: 2, cura_total: 2 },
  50: { hiperpocion: 3, revivir: 2 },
  100: { ultraball: 10 },
};
const ITEMS_MID: Readonly<Record<number, Record<string, number>>> = {
  10: { hiperpocion: 2, eter: 2 },
  25: { revivir: 3, elixir: 1 },
  50: { hiperpocion: 5, revivir: 3 },
  100: { ultraball: 10, elixir: 3 },
};
const ITEMS_TOP: Readonly<Record<number, Record<string, number>>> = {
  10: { caramelo_raro: 1 },
  25: { elixir: 2, revivir: 3 },
  50: { caramelo_raro: 3 },
  100: { masterball: 1 },
};

/** De menos a más progreso: el tramo de un jugador es el último que cumple. */
export const TOWER_TIERS: readonly TowerTier[] = [
  { medals: 1, moneyCap: 200, milestonePct: 15, pool: POOL_LOW, milestoneItems: ITEMS_LOW },
  { medals: 4, moneyCap: 450, milestonePct: 35, pool: POOL_LOW, milestoneItems: ITEMS_LOW },
  { medals: 8, moneyCap: 800, milestonePct: 60, pool: POOL_MID, milestoneItems: ITEMS_MID },
  { medals: 12, moneyCap: 1300, milestonePct: 85, pool: POOL_MID, milestoneItems: ITEMS_MID },
  { medals: 12, champion: true, moneyCap: 2500, milestonePct: 100, pool: POOL_TOP, milestoneItems: ITEMS_TOP },
];

/** Tramo de premio de la partida: el más alto cuyas medallas (y Campeón) se cumplen (el primero si aún no hay medallas). */
export function towerTier(s: GameState): TowerTier {
  const medals = s.player.badges.length;
  const champion = (s.league?.clears ?? 0) >= 1;
  let tier = TOWER_TIERS[0];
  for (const t of TOWER_TIERS) if (medals >= t.medals && (!t.champion || champion)) tier = t;
  return tier;
}

/** Dinero de un piso antes del tope del tramo: crece con el piso. */
export const floorMoney = (floor: number): number => 100 + 15 * floor;

/** Premio ordinario de un piso (solo la primera vez que se supera): dinero con el tope de tu tramo y, cada 5 pisos, un objeto (el doble en los jefes). */
export function floorReward(floor: number, tier: TowerTier = TOWER_TIERS[TOWER_TIERS.length - 1]): FloorReward {
  const money = Math.min(tier.moneyCap, floorMoney(floor));
  const items: Record<string, number> = {};
  if (floor % 5 === 0) {
    const pick = tier.pool[(floor / 5 - 1) % tier.pool.length];
    if (ITEMS[pick]) items[pick] = isBossFloor(floor) ? 2 : 1;
  }
  return { money, items };
}

/** Dinero de los hitos del Campeón (el 100 %); los demás tramos cobran su porcentaje. */
export const MILESTONE_MONEY: Readonly<Record<number, number>> = { 10: 3000, 25: 6000, 50: 12000, 100: 24000 };
export const MILESTONE_FLOORS: readonly number[] = Object.keys(MILESTONE_MONEY).map(Number).sort((a, b) => a - b);

/** Premio único de un hito según el tramo. */
export function milestoneReward(floor: number, tier: TowerTier = TOWER_TIERS[TOWER_TIERS.length - 1]): FloorReward {
  return { money: Math.round(((MILESTONE_MONEY[floor] ?? 0) * tier.milestonePct) / 100), items: { ...(tier.milestoneItems[floor] ?? {}) } };
}

// ---------------------------------------------------------------- estado

export interface FloorResult {
  /** Primera vez que se supera este piso (`floor > best`): solo entonces hay premio. */
  first: boolean;
  /** Premio ordinario cobrado (vacío si ya se había superado). */
  reward: FloorReward;
  /** Descanso completo y punto de control (el piso era múltiplo de 10). */
  checkpoint: boolean;
  /** Hito reclamado ahora, si lo hay. */
  milestone?: { floor: number; reward: FloorReward };
  /** El piso superado y el siguiente. */
  cleared: number;
  next: number;
}

function pay(s: GameState, r: FloorReward): void {
  s.player.money += r.money;
  for (const [id, n] of Object.entries(r.items)) if (ITEMS[id]) addItem(s, id, n);
}

/**
 * Se ha superado el piso actual. Cobra el premio de tu tramo SOLO si es la primera vez (`floor > best`), reclama el hito si toca (una sola vez), sube al siguiente
 * piso y, en los múltiplos de 10, da el descanso completo y fija el punto de control.
 */
export function winFloor(s: GameState): FloorResult {
  const t = (s.tower ??= emptyTower());
  const cleared = t.floor;
  const first = cleared > t.best;
  const tier = towerTier(s);
  const reward: FloorReward = first ? floorReward(cleared, tier) : { money: 0, items: {} };
  if (first) {
    t.best = cleared;
    pay(s, reward);
  }
  let milestone: FloorResult['milestone'];
  for (const m of MILESTONE_FLOORS) {
    if (t.best >= m && !t.claimed.includes(m)) {
      t.claimed = [...t.claimed, m].sort((a, b) => a - b);
      const mr = milestoneReward(m, tier);
      pay(s, mr);
      milestone = { floor: m, reward: mr };
    }
  }
  const checkpoint = isBossFloor(cleared);
  if (checkpoint) {
    t.checkpoint = Math.max(t.checkpoint, cleared);
    for (const c of s.team) fullHeal(c);
    for (const c of s.box) fullHeal(c);
  }
  t.floor = Math.min(MAX_FLOOR + 1, cleared + 1);
  return { first, reward, checkpoint, milestone, cleared, next: t.floor };
}

/** Se ha perdido en la Torre: la carrera se reanuda en el último punto de control (no en el piso 1). Devuelve el piso al que se vuelve. */
export function loseFloor(s: GameState): number {
  const t = (s.tower ??= emptyTower());
  t.floor = t.checkpoint + 1;
  return t.floor;
}

/**
 * Abandona el tramo a medias: el piso actual vuelve a `checkpoint + 1`, como al perder pero SIN derrota. No toca `best`, `claimed`, `checkpoint`, el dinero, el equipo ni
 * la curación. Devuelve `false` y no hace nada si no hay tramo empezado (`floor <= checkpoint + 1`, o la Torre sin empezar: no la crea).
 */
export function abandonTowerSection(s: GameState): boolean {
  const t = s.tower;
  if (!t || t.floor <= t.checkpoint + 1) return false;
  t.floor = t.checkpoint + 1;
  return true;
}

/** Saneado de lo que viene de una partida guardada o importada: enteros acotados, punto de control múltiplo de 10 y no mayor que el mejor piso, hitos de la lista cerrada y ya alcanzados. */
export function cleanTower(raw: unknown): TowerState | undefined {
  const clamp = clampInt;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const best = clamp(r.best, 0, MAX_FLOOR, 0);
  const checkpoint = Math.floor(Math.min(best, clamp(r.checkpoint, 0, MAX_FLOOR, 0)) / CHECKPOINT_EVERY) * CHECKPOINT_EVERY;
  const floor = clamp(r.floor, checkpoint + 1, Math.min(MAX_FLOOR + 1, best + 1), checkpoint + 1);
  const claimed = Array.isArray(r.claimed) ? [...new Set(r.claimed.filter((m): m is number => typeof m === 'number' && MILESTONE_FLOORS.includes(m) && m <= best))].sort((a, b) => a - b) : [];
  if (best === 0 && floor === 1 && claimed.length === 0) return undefined;
  return { best, floor, checkpoint, claimed };
}
