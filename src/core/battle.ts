import { ALL_BIOMES, BIOMES, DROPS, ITEMS, LEGENDS, MOVES, TYPE_CHART } from './data';
import {
  STRUGGLE,
  TEAM_SIZE,
  addExp,
  clearStatus,
  clearTemporary,
  evolveTo,
  expProgress,
  genderOf,
  getSpecies,
  heldDef,
  isFainted,
  levelEvolution,
  maxHpOf,
  noPpLeft,
  ppOf,
  restorePp,
  spendPp,
  statsOf,
} from './creature';
import { addItem, applyItemToCreature, consumeItem, countOf } from './items';
import { grantMilestones, recordShinyCapture, registerShiny } from './shiny';
import { loseFloor, towerRole, winFloor } from './tower';
import { noteQuest } from './quests';
import { isFeatureOn, type FeatureOverrides } from '../config/features';
import { claimLevelRewards, currentBiome, hasAlive, healTeam, markCaught, markSeen, progressOf, requiredGymBefore, trainerLevel, unlockStatus } from './state';
import { weatherDamageMult } from './weather';
import { expFactor, zoneRank } from './world';
// el motor usa la habilidad PARA EL COMBATE (`fxAbilityOf`: ninguna si está en `DISABLED_ABILITIES`; la efectiva del combate la da `abOf`); la ficha y la Pokédex usan `abilityOf`
import { fxAbilityOf } from './abilities';
import {
  absorbOf,
  accuracyMultOf,
  attackStatMult,
  blocksConfusion,
  blocksCrit,
  blocksFlinch,
  blocksStageDrop,
  berryThreshold,
  blocksStatus,
  defenseStatMult,
  critDamageMult,
  drySkinTick,
  healsWhenPoisoned,
  curesWithRain,
  evasionMultOf,
  healsInRain,
  healsInSnow,
  ignoresBurnPenalty,
  ignoresEvasion,
  incomingMult,
  maxHits,
  noIndirectDamage,
  noRecoil,
  raiseOnDrop,
  retype,
  secondaryMult,
  boostsSpeedEachTurn,
  regeneratesOnExit,
  onlySuperEffective,
  powerMult,
  removesSecondary,
  resistedMult,
  SHED_SKIN_CHANCE,
  sleepTurnsWith,
  speedMultOf,
  stabMult,
  sureHit,
  survivesAtFull,
  type Absorb,
  type AbilityCtx,
  aftermathChip,
  alwaysFlees,
  blocksMoveFlag,
  blocksSecondary,
  boostsOnFlinch,
  badDreamsChip,
  blocksMoveId,
  breaksMold,
  changesStance,
  hasIllusion,
  ILLUSION_CUT,
  multitypeMult,
  PICKUP_CHANCE,
  PICKUP_ENABLED,
  PICKUP_ITEM,
  ignoresDefBoosts,
  isPlusMinus,
  CUTE_CHARM_CHANCE,
  cuteCharms,
  HEALER_CHANCE,
  ignoresConfusionHurt,
  dampensExplosions,
  EXPLOSIVE_MOVES,
  canBeTraced,
  copiesFoe,
  priorityBonus,
  statusAccuracyCap,
  cannotUseItems,
  cheekPouchHeal,
  boostsOnKo,
  cancelsWeather,
  FIELD_WEATHER_TURNS,
  forecastTypes,
  ridesWind,
  solarPowerChip,
  weatherSetBy,
  critStageBonus,
  downloadStat,
  hasFlag,
  changesTypeOnHit,
  disablesOnHit,
  holdsItem,
  spreadsOnContact,
  stealsItem,
  CURSED_BODY_CHANCE,
  CURSED_BODY_TURNS,
  hitStages,
  ignoresStages,
  oozesDrain,
  contactChip,
  contactStatus,
  loafsThisTurn,
  stenchFlinch,
  typesHit,
  touchStatus,
  pressuresPp,
  transformStage,
  trapsFoe,
  turnSpeedMult,
  unnervesFoe,
} from './ability-effects';
import { CURABLE, EARLY_LEADER_RANK, LIVE_AI, newAiState, type AiRole, type AiRule, type AiState, type EnemyAction } from './ai';
import { beginRunBattle, runActive } from './nuzlocke';
import { awardChallenge, loseChallenge } from './challenge';
import { MAX_REMATCHES } from './state';
import { ALPHA } from './alpha';
import { BOSS, claimBossReward, type BossReward } from './boss';
import { LEAGUE, LEAGUE_REPEAT_MONEY, LEAGUE_SIZE, HALL_MAX, emptyLeague } from './league';

/** Fracción del dinero que da una revancha respecto a la primera victoria. */
const REMATCH_MONEY = 0.4;
/** `ballMult` de la Master Ball: no se ve afectada por la resistencia de un alfa. */
const MASTER_BALL_MULT = 255;
import { defaultRng, randInt, type Rng } from './rng';
import { ref, type Key, type Msg, type Param, type Params, type Ref } from '../i18n';
import { STAGE_KEYS, type Creature, type Gender, type GameState, type Move, type MoveCategory, type StageKey, type Stages, type StatusId, type TypeId, type WeatherKind } from './types';

/**
 * Motor de combate. No toca el DOM: cada acción modifica el estado de juego
 * y devuelve una lista de eventos que la interfaz reproduce después.
 */

export type Side = 'player' | 'enemy';
export type BattleKind = 'wild' | 'trainer';
export type BattleResult = 'win' | 'lose' | 'flee' | 'caught';
/** `shift`: el entrenador rival va a enviar otra criatura y el jugador decide si cambia la suya antes. */
export type BattlePhase = 'choose' | 'forceSwitch' | 'shift' | 'ended';

export interface CreatureView {
  uid: string;
  species: number;
  level: number;
  hp: number;
  max: number;
  expPct: number;
  status?: StatusId;
  shiny?: boolean;
  gender?: Gender;
}

/** Efectos "de sensación" que la interfaz convierte en sonido o animación. */
export type FxKind = 'buff' | 'debuff' | 'super' | 'weak' | 'crit' | 'miss' | 'levelup' | 'drop' | 'status' | 'legend' | 'badge' | 'heal' | 'shiny' | 'victory' | 'defeat';

export type BattleEvent =
  /** Texto con clave y parámetros: la interfaz lo traduce al mostrarlo (el motor no conoce el idioma). */
  | { t: 'msg'; key: Key; params?: Params; soft?: boolean }
  | { t: 'hp'; side: Side; hp: number; max: number }
  | { t: 'anim'; side: Side; kind: 'attack' | 'hit' | 'faint'; moveType?: TypeId; category?: MoveCategory }
  | { t: 'swap'; side: Side; view: CreatureView }
  | { t: 'refresh'; side: Side; view: CreatureView }
  | { t: 'ball'; stage: 'throw' | 'shake' | 'caught' | 'break'; n?: number; ball?: string }
  | { t: 'pause' }
  | { t: 'status'; side: Side; status: StatusId | null }
  | { t: 'evolve'; side: Side; from: number; view: CreatureView }
  /** Cambian las etapas de estadísticas o la confusión de quien está en combate. */
  | { t: 'vol'; side: Side; confused: boolean; stages: Stages }
  /** La criatura (del equipo del jugador) tiene ataques pendientes: la interfaz le pregunta cuál olvidar. */
  | { t: 'learn'; uid: string; species: number }
  | { t: 'fx'; kind: FxKind }
  /** Cambia el clima efectivo del combate (oleada 2b): la arena cambia su fondo y su icono. */
  | { t: 'weather'; kind: WeatherKind }
  | { t: 'end'; result: BattleResult };

export interface BattleOpts {
  /** Combate de gimnasio: id del bioma cuyo líder se enfrenta. */
  gymBiome?: string;
  /** Combate de la Liga: posición del miembro (0..4). */
  league?: number;
  /** Revancha contra un líder ya vencido: premio reducido y sin medalla. */
  rematch?: boolean;
  /** Encuentro con un legendario (sobrevive al primer golpe mortal). */
  legendary?: boolean;
  /** Cómo se nombra al rival en los textos («Líder Rosa», «Cazabichos Pablo»…); si falta, `trainerName`. */
  trainerLabel?: Param;
  /** Regla de IA propia del rival (el Modo Desafío, los jefes y el simulador); si falta, la de su rol (`LIVE_AI`). */
  ai?: AiRule;
  /** Funciones nuevas apagadas (Ajustes → Funciones nuevas): solo afectan a los avisos del combate. */
  features?: FeatureOverrides;
  /** Piso de la Torre infinita que se combate (el estado `tower` de la partida lo lleva `core/tower.ts`). En la Torre nadie gana experiencia ni evoluciona por nivel. */
  tower?: number;
  /** Duelo amistoso (el rival, parte A): no da dinero, victorias, experiencia, objetos ni logros, y perder no cuesta nada (el equipo se cura). */
  friendly?: boolean;
  /**
   * Combate de un intento del Modo Desafío (`core/challenge.ts`): rango y miembro de la Liga. Se lanza JUNTO con `league` (arena, frases y rol de IA) y no toca la Liga normal:
   * ni su racha, ni sus premios, ni el Salón de la Fama, ni el dinero por combate, las victorias o la experiencia de entrenador; perder no cuesta dinero. No existe en una carrera Nuzlocke.
   */
  challenge?: { rank: number; stage: number };
  /** Salvaje alfa (`core/alpha.ts`): se captura con menos probabilidad, paga más dinero y suelta su objeto al caer. Solo en combates salvajes y nunca en una carrera Nuzlocke. */
  alpha?: boolean;
  /** Guardián de una ruta (`core/boss.ts`): un combate de entrenador de dos fases (escoltas y guardián); solo se capturan al guardián y premia al vencerlo o capturarlo. Nunca en una carrera Nuzlocke. */
  boss?: { zone: string };
}

/** Rol del rival, que decide su regla de IA: salvaje, entrenador, líder (de las primeras zonas o del resto), Liga o Campeón. */
export function aiRoleFor(kind: BattleKind, opts: BattleOpts = {}): AiRole {
  if (kind === 'wild') return 'wild';
  if (opts.tower !== undefined) return towerRole(opts.tower);
  if (opts.league !== undefined) return opts.league >= LEAGUE.length - 1 ? 'champion' : 'league';
  if (opts.gymBiome) {
    const biome = ALL_BIOMES.find((x) => x.id === opts.gymBiome);
    return biome && zoneRank(biome) <= EARLY_LEADER_RANK ? 'leaderEarly' : 'leaderLate';
  }
  return 'trainer';
}

export interface Battle {
  kind: BattleKind;
  /** Identificador del entrenador rival (también es la semilla de su dibujo; no se traduce). */
  trainerName?: string;
  /** Nombre del rival en los textos, en el idioma activo. */
  trainerLabel?: Param;
  gymBiome?: string;
  league?: number;
  rematch: boolean;
  legendary: boolean;
  legendSaved: boolean;
  features?: FeatureOverrides;
  /** Las habilidades están encendidas en este combate (función `abilities`); apagadas, no se consulta ninguna y el combate es el de siempre. */
  abilities: boolean;
  tower?: number;
  friendly?: boolean;
  challenge?: { rank: number; stage: number };
  /** Salvaje alfa (`BattleOpts.alpha`): solo vive en el combate; la criatura capturada es una corriente. */
  alpha: boolean;
  /** Objeto del alfa al empezar el combate (se suelta al vencerlo aunque se lo hayan quitado a mitad). */
  alphaItem?: string;
  /** Guardián de una ruta (`BattleOpts.boss`): solo vive en el combate. */
  boss?: { zone: string };
  /** Solo en una carrera Nuzlocke (`core/nuzlocke.ts`): si en este combate se puede capturar. Sin carrera no existe y el motor es el de siempre. */
  nz?: { catchable: boolean };
  /** Referencia al estado real de la partida: el combate lo modifica. */
  state: GameState;
  activeIdx: number;
  enemies: Creature[];
  enemyIdx: number;
  phase: BattlePhase;
  result?: BattleResult;
  fleeAttempts: number;
  rng: Rng;
  /** Criaturas del equipo que han alcanzado su nivel de evolución, por orden de llegada: evolucionan al acabar el combate. */
  evoQueue: string[];
  /** Mientras la fase es `shift`: índice del rival que saldrá a continuación. */
  nextEnemy?: number;
  /** Lo que solo dura mientras una criatura está en combate (etapas, confusión...). */
  vols: Partial<Record<Side, Vol>>;
  /** Turnos jugados (cada acción del jugador que gasta turno cuenta uno). Lo usan el simulador y la IA del rival. */
  turns: number;
  /** Clima propio del combate (oleada 2b): lo fijan Llovizna, Sequía, Chorro Arena y Nevada al entrar. Nunca toca el del mundo, no se guarda y desaparece con el combate. */
  fieldWeather?: { kind: WeatherKind; turns: number };
  /** El último clima efectivo que se ha enseñado a la interfaz. */
  shownWeather?: WeatherKind;
  /** Lado que está atacando con una habilidad que ignora las del rival (Rompemoldes, Turbollama, Terravoltaje): mientras dura el movimiento, las habilidades del que defiende no cuentan. */
  breaker?: Side;
  /** Objetos cambiados SOLO en este combate (Prestidigitador): `uid` → objeto que lleva ahora (`null` = lo perdió). La criatura y la partida no se tocan. */
  itemFx?: Record<string, string | null>;
  /** Lo que recuerda la IA del rival (reglas por rol, bolsa, cambios hechos y ataques tuyos ya vistos). No se guarda. */
  ai: AiState;
}

/** Estado temporal de la criatura que está luchando: se pierde al salir del combate. */
export interface Vol {
  uid: string;
  stages: Stages;
  /** Turnos de confusión que le quedan (0 = no está confusa). */
  confused: number;
  flinched: boolean;
  /** Veces que ha intentado actuar desde que entró (para «solo el primer turno»). */
  acted: number;
  /** Ha usado o perdido su objeto equipado (Liviano). */
  itemGone?: boolean;
  /** Absorbe Fuego activa: ha absorbido un ataque de Fuego y sus ataques de Fuego suben (hasta que salga del combate). */
  flash?: boolean;
  /** Habilidad que lleva SOLO mientras dure esta estancia en combate (copiada por Calco o sustituida por Momia); la criatura no cambia. */
  ab?: string;
  /** Tipos que lleva SOLO en este combate (Cambio Color). */
  types?: readonly TypeId[];
  /** Cambio Táctico (adaptada): ya ha atacado por primera vez en este combate. */
  stanced?: boolean;
  /** Ilusión (adaptada): el engaño ya se ha roto con el primer golpe recibido. */
  unmasked?: boolean;
  /** Movimiento anulado por Cuerpo Maldito y turnos que le quedan (solo en este combate). */
  disabled?: { id: string; left: number };
}

// ---------------------------------------------------------------- utilidades

export function viewOf(c: Creature): CreatureView {
  return {
    uid: c.uid,
    species: c.species,
    level: c.level,
    hp: c.hp,
    max: maxHpOf(c),
    expPct: expProgress(c).pct,
    status: c.status,
    shiny: c.shiny,
    gender: genderOf(c),
  };
}

export const activePlayer = (b: Battle): Creature => b.state.team[b.activeIdx];
export const activeEnemy = (b: Battle): Creature => b.enemies[b.enemyIdx];
const activeOf = (b: Battle, side: Side): Creature => (side === 'player' ? activePlayer(b) : activeEnemy(b));
const other = (side: Side): Side => (side === 'player' ? 'enemy' : 'player');

/**
 * Habilidad EFECTIVA de una criatura en este combate (el único punto por el que el motor lee habilidades): sin habilidades encendidas, ninguna; la suya, salvo que Calco o Momia
 * se la hayan cambiado en este combate (`Vol.ab`); ninguna si hay un Gas Reactivo en juego (salvo el propio Gas Reactivo) y ninguna la del que defiende mientras ataca una
 * habilidad que ignora las del rival (`Battle.breaker`).
 */
function abOf(b: Battle, c: Creature): string | undefined {
  if (!b.abilities) return undefined;
  const id = rawAbOf(b, c);
  if (id !== 'neutralizing_gas' && (rawAbOf(b, activePlayer(b)) === 'neutralizing_gas' || rawAbOf(b, activeEnemy(b)) === 'neutralizing_gas')) return undefined;
  if (b.breaker && c === activeOf(b, other(b.breaker))) return undefined;
  return id;
}

/** Objeto que lleva la criatura EN ESTE COMBATE: el suyo, salvo que Prestidigitador se lo haya quitado o dado (`itemFx`); la criatura y la partida no se tocan. */
function heldOf(b: Battle, c: Creature): string | undefined {
  if (b.itemFx && c.uid in b.itemFx) return b.itemFx[c.uid] ?? undefined;
  return c.held;
}
const heldDefOf = (b: Battle, c: Creature) => {
  const id = heldOf(b, c);
  return id ? ITEMS[id]?.held : undefined;
};
/** Gasta el objeto (una baya): el de este combate si es prestado, el de la criatura si no (como siempre). */
function spendHeld(b: Battle, c: Creature): void {
  if (b.itemFx && c.uid in b.itemFx) b.itemFx[c.uid] = null;
  else delete c.held;
}

/** Habilidades de las dos criaturas en juego (para las auras de campo: el Rompemoldes no las ignora, pero sí el Gas Reactivo). */
function fieldAbilities(b: Battle): (string | undefined)[] {
  const brk = b.breaker;
  b.breaker = undefined;
  const out = [abOf(b, activePlayer(b)), abOf(b, activeEnemy(b))];
  b.breaker = brk;
  return out;
}

/** La habilidad de la criatura con los cambios de este combate, sin Gas Reactivo ni Rompemoldes. */
function rawAbOf(b: Battle, c: Creature): string | undefined {
  const v = b.vols?.player?.uid === c.uid ? b.vols.player : b.vols?.enemy?.uid === c.uid ? b.vols.enemy : undefined;
  return v?.ab ?? fxAbilityOf(c);
}

/**
 * Clima efectivo del COMBATE (docs/PLAN_HABILIDADES.md §15): sin habilidades, el del mundo; con ellas, `clear` si alguien en juego lleva Aclimatación o Bucle Aire; si no, el que
 * fijó una habilidad mientras le queden turnos; si no, el del mundo. Solo lo leen el daño, la velocidad, la evasión y el fin de turno: la captura y las apariciones siguen con el del mundo.
 */
export function battleWeather(b: Battle): WeatherKind {
  if (!b.abilities) return b.state.weather.kind;
  if (cancelsWeather(abOf(b, activePlayer(b))) || cancelsWeather(abOf(b, activeEnemy(b)))) return 'clear';
  return b.fieldWeather && b.fieldWeather.turns > 0 ? b.fieldWeather.kind : b.state.weather.kind;
}

/** Avisa a la interfaz si el clima efectivo ha cambiado desde la última vez. */
function syncWeather(b: Battle, ev: BattleEvent[]): void {
  if (!b.abilities) return;
  const now = battleWeather(b);
  if ((b.shownWeather ?? b.state.weather.kind) !== now) ev.push({ t: 'weather', kind: now });
  b.shownWeather = now;
}

/** Nombre de quien está en combate tal como sale en las frases («Pikachu», «Pikachu salvaje», «Pikachu rival»). */
function label(b: Battle, side: Side): Ref {
  const name = { sp: activeOf(b, side).species };
  return { k: side === 'player' ? 'battle.who.player' : b.kind === 'wild' ? 'battle.who.wild' : 'battle.who.foe', p: { name } };
}

/** Nombre del entrenador rival en los textos. */
const trainerOf = (b: Battle): Param => b.trainerLabel ?? b.trainerName ?? '';

/** Mensaje que exige un toque para continuar. */
const msg = (key: Key, params?: Params): BattleEvent => (params ? { t: 'msg', key, params } : { t: 'msg', key });
/** Mensaje "de ritmo" (anuncio de ataque, eficacia...): avanza solo tras un momento, o antes con un toque. */
const soft = (key: Key, params?: Params): BattleEvent => (params ? { t: 'msg', key, params, soft: true } : { t: 'msg', key, soft: true });
/** Un mensaje del núcleo (objetos, etc.) como evento de combate. */
const fromMsg = (m: Msg): BattleEvent => msg(m.key, m.params);

export function effectiveness(moveType: TypeId, defenderTypes: readonly TypeId[]): number {
  let m = 1;
  for (const t of defenderTypes) m *= TYPE_CHART[moveType]?.[t] ?? 1;
  return m;
}

// ------------------------------------------------------------------- daño

export interface DamageResult {
  hit: boolean;
  damage: number;
  crit: boolean;
  effectiveness: number;
  /** El ataque lo anula una habilidad de inmunidad del defensor (efectividad 0; el motor aplica lo que da la habilidad). */
  absorbed?: Absorb;
}

const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));

/** Multiplicador de una etapa de ataque, defensa o velocidad (de -6 a +6). */
export const stageMult = (n: number): number => (n >= 0 ? (2 + n) / 2 : 2 / (2 - n));
/** Multiplicador de la precisión: etapa de precisión propia menos etapa de evasión del rival. */
export const accuracyMult = (n: number): number => (n >= 0 ? (3 + n) / 3 : 3 / (3 - n));
/** Probabilidad de golpe crítico según las etapas del ataque (0 a 3). */
const CRIT_RATE = [1 / 16, 1 / 8, 1 / 2, 1];

/** Etapas de estadísticas de quien ataca (`a`) y de quien defiende (`d`). */
export interface StageCtx {
  a?: Stages;
  d?: Stages;
  /** Habilidades de quien ataca y de quien defiende (solo con la función encendida). */
  ab?: AbilityCtx;
  /** Objeto que lleva quien ataca EN ESTE COMBATE si no es el de la criatura (`undefined` = el suyo; `null` = ninguno). */
  held?: string | null;
}

export function computeDamage(
  attacker: Creature,
  defender: Creature,
  move: Move,
  weather: WeatherKind,
  rng: Rng,
  st: StageCtx = {},
): DamageResult {
  const ab = st.ab;
  const accStage = clamp((ab && ignoresStages(ab.d) ? 0 : (st.a?.acc ?? 0)) - (ab && ignoresEvasion(ab.a) ? 0 : (st.d?.eva ?? 0)), -6, 6);
  const abAcc = ab ? accuracyMultOf(ab.a, move.category === 'physical') * evasionMultOf(ab.d, weather, !!ab.confusedD) : 1;
  if (!(ab && sureHit(ab.a, ab.d)) && rng() * 100 >= move.accuracy * accuracyMult(accStage) * abAcc) return { hit: false, damage: 0, crit: false, effectiveness: 1 };

  const defTypes = ab ? forecastTypes(ab.d, ab.dTypes ?? getSpecies(defender.species).types, weather) : getSpecies(defender.species).types;
  const struggle = move.id === STRUGGLE; // no tiene tipo: ni bonificación ni inmunidades
  const mv = ab && !struggle ? retype(ab.a, move) : move; // Normalidad / Piel Helada cambian el tipo del movimiento
  const absorbed = ab && !struggle ? absorbOf(ab.d, mv.type) : null;
  if (absorbed) return { hit: true, damage: 0, crit: false, effectiveness: 0, absorbed };
  // Insonorizar / Funda: no le afectan los movimientos de sonido / de polvo
  if (ab && blocksMoveFlag(ab.d, move)) return { hit: true, damage: 0, crit: false, effectiveness: 0, absorbed: { kind: 'immune' } };
  const eff = struggle ? 1 : effectiveness(mv.type, ab ? typesHit(ab.a, mv.type, defTypes) : defTypes);
  if (eff === 0) return { hit: true, damage: 0, crit: false, effectiveness: 0 };
  // Superguarda: lo que no es supereficaz no le hace nada (el motor lo cuenta como inmunidad de la habilidad)
  if (ab && !struggle && onlySuperEffective(ab.d) && eff <= 1) return { hit: true, damage: 0, crit: false, effectiveness: 0, absorbed: { kind: 'immune' } };

  const { damage, crit } = strike(attacker, defender, move, weather, rng, st, eff);
  return { hit: true, damage, crit, effectiveness: eff };
}

/** Bonificación del objeto equipado por la categoría o el tipo del ataque (Cinta Fuerza, Gafas, imanes). */
export function heldBoost(attacker: Creature, move: Move, klutz = false, held?: string | null): number {
  // `held`: el objeto de este combate si es otro que el de la criatura (Prestidigitador); null = ya no lleva ninguno
  const def = held === undefined ? heldDef(attacker) : held === null ? undefined : ITEMS[held]?.held;
  const boost = klutz ? undefined : def?.boost;
  if (!boost || move.id === STRUGGLE) return 1;
  if (boost.category && boost.category !== move.category) return 1;
  if (boost.type && boost.type !== move.type) return 1;
  return boost.mult;
}

/** Un golpe que ya ha acertado: calcula el daño (con crítico, etapas, tipo y clima). */
function strike(
  attacker: Creature,
  defender: Creature,
  move: Move,
  weather: WeatherKind,
  rng: Rng,
  st: StageCtx,
  eff: number,
): { damage: number; crit: boolean } {
  const struggle = move.id === STRUGGLE;
  const a = statsOf(attacker);
  const d = statsOf(defender);
  const physical = move.category === 'physical';
  const ab = st.ab;
  const mv = ab && !struggle ? retype(ab.a, move) : move; // el tipo con el que golpea (Normalidad / Piel Helada)
  const crit = rng() < CRIT_RATE[clamp((move.crit ?? 0) + (ab ? critStageBonus(ab.a) : 0), 0, 3)] && !(ab && blocksCrit(ab.d));
  let aStage = ab && ignoresStages(ab.d) ? 0 : (st.a?.[physical ? 'atk' : 'spa'] ?? 0); // Ignorante: pasa por alto las mejoras del rival
  let dStage = ab && ignoresStages(ab.a) ? 0 : (st.d?.[physical ? 'def' : 'spd'] ?? 0);
  if (crit) {
    // un golpe crítico ignora lo que le perjudica al atacante y lo que protege al defensor
    aStage = Math.max(0, aStage);
    dStage = Math.min(0, dStage);
  }
  if (ab && ignoresDefBoosts(ab.a)) dStage = Math.min(0, dStage); // Allanamiento (adaptada): ignora las subidas de defensa del rival
  const atk = Math.max(1, Math.floor((physical ? a.atk : a.spa) * stageMult(aStage) * (ab ? attackStatMult(ab.a, physical, !!attacker.status, !!ab.weakA, !!ab.earlyA, weather, !!ab.partnerA) : 1)));
  const def = Math.max(1, Math.floor((physical ? d.def : d.spd) * stageMult(dStage) * (ab ? defenseStatMult(ab.d, physical, !!ab.statusD, weather) : 1)));
  const power = ab ? move.power * powerMult({ ...ab, weather }, mv) : move.power;
  const base = Math.floor(Math.floor(((Math.floor((2 * attacker.level) / 5) + 2) * power * atk) / def) / 50) + 2;

  const sameType = !struggle && (ab ? forecastTypes(ab.a, ab.aTypes ?? getSpecies(attacker.species).types, weather) : getSpecies(attacker.species).types).includes(mv.type);
  const stab = sameType ? (ab ? stabMult(ab.a) : 1.5) : 1;
  const burn = physical && attacker.status === 'brn' && !(ab && ignoresBurnPenalty(ab.a)) ? 0.5 : 1;
  const roll = 0.85 + rng() * 0.15;
  const damage = Math.max(
    1,
    Math.floor(base * stab * (ab ? multitypeMult(ab.a, sameType) : 1) * eff * burn * heldBoost(attacker, mv, !!ab && cannotUseItems(ab.a), st.held) * weatherDamageMult(weather, mv.type) * (crit ? 1.5 * (ab ? critDamageMult(ab.a) : 1) : 1) * (ab ? incomingMult(ab.d, mv, eff) * resistedMult(ab.a, eff) : 1) * roll),
  );
  return { damage, crit };
}

// ------------------------------------------------------------ estado temporal

/** Estado temporal de quien está luchando (se reinicia si cambia la criatura). */
function volOf(b: Battle, side: Side): Vol {
  const c = activeOf(b, side);
  b.vols ??= {};
  let v = b.vols[side];
  if (!v || v.uid !== c.uid) {
    v = { uid: c.uid, stages: {}, confused: 0, flinched: false, acted: 0 };
    b.vols[side] = v;
  }
  return v;
}

function emitVol(b: Battle, side: Side, ev: BattleEvent[]): void {
  const v = volOf(b, side);
  ev.push({ t: 'vol', side, confused: v.confused > 0, stages: { ...v.stages } });
}

// ------------------------------------------------------------------ habilidades

/** Enseña la habilidad de una criatura (un aviso con su nombre). Si es la tuya, la IA del rival ya la conoce desde ahora (como un ataque que has usado). */
function showAbility(b: Battle, side: Side, id: string, ev: BattleEvent[], key: Key = 'battle.ability.show', extra: Params = {}): void {
  ev.push(msg(key, { who: label(b, side), ability: { ab: id }, ...extra }));
  if (side === 'player') b.ai.abilities[activePlayer(b).uid] = id;
}

/**
 * Clima de combate al entrar (oleada 2b): Llovizna, Sequía, Chorro Arena y Nevada lo fijan 5 turnos (el último en entrar sustituye al anterior; si es igual, no pasa nada). Al EMPEZAR el combate,
 * si los dos fijan uno, prevalece el del jugador. Aclimatación / Bucle Aire solo avisan (el clima efectivo lo calcula `battleWeather`). Surcavientos sube el Ataque si entra con viento.
 */
function enterWeather(b: Battle, side: Side, c: Creature, ev: BattleEvent[], atStart: boolean): void {
  const ab = abOf(b, c);
  const set = weatherSetBy(ab);
  if (set && !(atStart && side === 'enemy' && b.fieldWeather) && !(b.fieldWeather && b.fieldWeather.kind === set && b.fieldWeather.turns > 0)) {
    b.fieldWeather = { kind: set, turns: FIELD_WEATHER_TURNS };
    showAbility(b, side, ab!, ev, `battle.weather.set.${set}` as Key);
  } else if (cancelsWeather(ab)) {
    showAbility(b, side, ab!, ev, 'battle.weather.cancel');
  }
  syncWeather(b, ev);
  if (ridesWind(ab, battleWeather(b)) && !isFainted(activeOf(b, other(side)))) {
    showAbility(b, side, ab!, ev);
    changeStages(b, side, { atk: 1 }, ev);
  }
}

/** Habilidades que actúan al salir a combatir: Intimidación (−1 de Ataque al rival). */
function onEntry(b: Battle, side: Side, ev: BattleEvent[], atStart = false): void {
  if (!b.abilities) return;
  const c = activeOf(b, side);
  if (isFainted(c)) return;
  // Calco (adaptada): copia la habilidad del rival SOLO al empezar el combate; queda dicho y, si el rival es el jugador, la IA ya la conoce
  if (atStart && copiesFoe(abOf(b, c))) {
    const foeC = activeOf(b, other(side));
    const theirs = isFainted(foeC) ? undefined : abOf(b, foeC);
    if (canBeTraced(theirs)) {
      volOf(b, side).ab = theirs;
      showAbility(b, side, theirs, ev, 'battle.ability.trace', { target: label(b, other(side)) });
      if (side === 'enemy') b.ai.abilities[foeC.uid] = theirs;
    }
  }
  enterWeather(b, side, c, ev, atStart);
  const foe = other(side);
  if (isFainted(activeOf(b, foe))) return;
  const ab = abOf(b, c);
  if (breaksMold(ab)) showAbility(b, side, ab!, ev, 'battle.ability.moldBreaker');
  if (ab === 'neutralizing_gas') showAbility(b, side, ab, ev, 'battle.ability.gas');
  if (ab === 'intimidate') {
    showAbility(b, side, 'intimidate', ev);
    changeStages(b, foe, { atk: -1 }, ev, true);
  } else if (ab === 'anticipation' || ab === 'forewarn' || ab === 'frisk') {
    entryInfo(b, side, ab, ev);
  } else if (ab === 'download') {
    // Descarga: compara la Defensa y la Defensa Especial del rival y sube el ataque que mejor le viene
    const s = statsOf(activeOf(b, foe));
    showAbility(b, side, 'download', ev);
    changeStages(b, side, { [downloadStat(s.def, s.spd)]: 1 }, ev);
  }
}

/**
 * Avisos de entrada: Anticipación (si el rival tiene algún ataque supereficaz contra ti), Alerta (su ataque más potente) y Cacheo (el objeto que lleva). Solo informan, con el
 * texto en la superposición y el cuadro de siempre.
 */
function entryInfo(b: Battle, side: Side, ab: 'anticipation' | 'forewarn' | 'frisk', ev: BattleEvent[]): void {
  const foe = activeOf(b, other(side));
  const me = activeOf(b, side);
  if (ab === 'frisk') {
    const fh = heldOf(b, foe);
    if (fh) showAbility(b, side, ab, ev, 'battle.ability.frisk', { item: { it: fh } });
    return;
  }
  const attacks = foe.moves.map((id) => MOVES[id]).filter((m) => m && m.category !== 'status' && m.power > 0);
  if (ab === 'anticipation') {
    const myTypes = getSpecies(me.species).types;
    if (attacks.some((m) => effectiveness(m.type, myTypes) > 1)) showAbility(b, side, ab, ev, 'battle.ability.anticipation');
    return;
  }
  const best = attacks.reduce<Move | undefined>((x, m) => (!x || m.power * (m.hits ? (m.hits[0] + m.hits[1]) / 2 : 1) > x.power * (x.hits ? (x.hits[0] + x.hits[1]) / 2 : 1) ? m : x), undefined);
  if (best) showAbility(b, side, ab, ev, 'battle.ability.forewarn', { move: { mv: best.id } });
}

/** Cura Natural: al retirar a la criatura se le quita el estado. */
function onSwitchOut(b: Battle, side: Side, old: Creature, ev: BattleEvent[]): void {
  if (!b.abilities || isFainted(old)) return;
  // Regeneración: al retirarla recupera un tercio de sus PS
  if (regeneratesOnExit(abOf(b, old)) && old.hp < maxHpOf(old)) {
    const max = maxHpOf(old);
    old.hp = Math.min(max, old.hp + Math.max(1, Math.floor(max / 3)));
    ev.push({ t: 'fx', kind: 'heal' });
    showAbility(b, side, abOf(b, old)!, ev, 'battle.ability.heal');
    ev.push({ t: 'hp', side, hp: old.hp, max });
  }
  if (!old.status || abOf(b, old) !== 'natural_cure') return;
  clearStatus(old);
  ev.push(msg('battle.ability.cured', { who: { sp: old.species }, ability: { ab: 'natural_cure' } }));
  if (side === 'player') b.ai.abilities[old.uid] = 'natural_cure';
}

/** Lo que hace una habilidad de inmunidad al anular un ataque o un movimiento de estado del rival. */
function applyAbsorb(b: Battle, side: Side, absorb: Absorb, ev: BattleEvent[]): void {
  const c = activeOf(b, side);
  const id = abOf(b, c)!;
  if (absorb.kind === 'flash') {
    volOf(b, side).flash = true;
    showAbility(b, side, id, ev, 'battle.ability.flash');
    return;
  }
  if (absorb.kind === 'heal') {
    const max = maxHpOf(c);
    if (c.hp < max) {
      c.hp = Math.min(max, c.hp + Math.max(1, Math.floor(max / 4)));
      ev.push({ t: 'fx', kind: 'heal' });
      showAbility(b, side, id, ev, 'battle.ability.heal');
      ev.push({ t: 'hp', side, hp: c.hp, max });
      return;
    }
  }
  showAbility(b, side, id, ev, 'battle.ability.immune');
  if (absorb.kind === 'stage') changeStages(b, side, { [absorb.stat]: 1 }, ev);
}

/** Fin de turno: Mudar y Cura con lluvia (Hidratación) quitan el estado; Gélido cura con nieve. */
function abilityResidual(b: Battle, ev: BattleEvent[]): void {
  if (!b.abilities) return;
  // el clima de combate gasta un turno; al acabar vuelve el del mundo
  if (b.fieldWeather) {
    b.fieldWeather.turns--;
    if (b.fieldWeather.turns <= 0) {
      delete b.fieldWeather;
      ev.push(msg('battle.weather.end'));
    }
    syncWeather(b, ev);
  }
  const weather = battleWeather(b);
  for (const side of ['player', 'enemy'] as const) {
    const dv = b.vols?.[side];
    if (dv?.disabled && --dv.disabled.left <= 0) {
      ev.push(soft('battle.disable.end', { who: label(b, side), move: { mv: dv.disabled.id } }));
      delete dv.disabled;
    }
  }
  for (const side of ['player', 'enemy'] as const) {
    if (b.phase !== 'choose') return;
    const c = activeOf(b, side);
    if (isFainted(c)) continue;
    const ab = abOf(b, c);
    if (c.status && ab === 'shed_skin' && b.rng() < SHED_SKIN_CHANCE) {
      cure(b, side, ev);
      showAbility(b, side, ab, ev, 'battle.ability.cured');
    } else if (c.status && ab === 'healer' && b.rng() < HEALER_CHANCE) {
      cure(b, side, ev); // Alma Cura (adaptada): se cura su propio estado
      showAbility(b, side, ab, ev, 'battle.ability.cured');
    } else if (c.status && ab && curesWithRain(ab, weather)) {
      cure(b, side, ev);
      showAbility(b, side, ab, ev, 'battle.ability.cured');
    }
    const max = maxHpOf(c);
    if (ab && healsInSnow(ab, weather) && c.hp < max) {
      c.hp = Math.min(max, c.hp + Math.max(1, Math.floor(max / 16)));
      ev.push({ t: 'fx', kind: 'heal' });
      showAbility(b, side, ab, ev, 'battle.ability.heal');
      ev.push({ t: 'hp', side, hp: c.hp, max });
    }
    // Cura Lluvia
    if (ab && healsInRain(ab, weather) && c.hp < max) {
      c.hp = Math.min(max, c.hp + Math.max(1, Math.floor(max / 16)));
      ev.push({ t: 'fx', kind: 'heal' });
      showAbility(b, side, ab, ev, 'battle.ability.heal');
      ev.push({ t: 'hp', side, hp: c.hp, max });
    }
    // Impulso: +1 de Velocidad cada turno (hasta el tope)
    if (ab && boostsSpeedEachTurn(ab) && (volOf(b, side).stages.spe ?? 0) < 6) {
      showAbility(b, side, ab, ev);
      changeStages(b, side, { spe: 1 }, ev);
    }
    // Poder Solar: con sol pierde 1/8 de los PS (no si no recibe daño indirecto)
    const solar = noIndirectDamage(ab) ? 0 : solarPowerChip(ab, weather);
    if (solar > 0) {
      c.hp = Math.max(0, c.hp - Math.max(1, Math.floor(max * solar)));
      showAbility(b, side, ab!, ev, 'battle.ability.hurt');
      ev.push({ t: 'anim', side, kind: 'hit' }, { t: 'hp', side, hp: c.hp, max });
      if (c.hp <= 0) {
        resolveFaint(b, side, ev);
        continue;
      }
    }
    // Mal Sueño: el rival dormido pierde PS (se resuelve aparte, abajo)
    // Piel Seca: cura con lluvia y daña con sol
    const dry = drySkinTick(ab, weather);
    if (dry > 0 && c.hp < max) {
      c.hp = Math.min(max, c.hp + Math.max(1, Math.floor(max / 8)));
      ev.push({ t: 'fx', kind: 'heal' });
      showAbility(b, side, ab!, ev, 'battle.ability.heal');
      ev.push({ t: 'hp', side, hp: c.hp, max });
    } else if (dry < 0) {
      c.hp = Math.max(0, c.hp - Math.max(1, Math.floor(max / 8)));
      showAbility(b, side, ab!, ev, 'battle.ability.hurt');
      ev.push({ t: 'anim', side, kind: 'hit' }, { t: 'hp', side, hp: c.hp, max });
      if (c.hp <= 0) resolveFaint(b, side, ev);
    }
  }
  // Mal Sueño: quien lo lleva hace perder 1/8 de los PS al rival dormido
  for (const side of ['player', 'enemy'] as const) {
    if (b.phase !== 'choose') return;
    const c = activeOf(b, side);
    const foeSide = other(side);
    const foe = activeOf(b, foeSide);
    const chip = isFainted(c) || isFainted(foe) ? 0 : badDreamsChip(abOf(b, c), foe.status);
    if (chip > 0 && !noIndirectDamage(abOf(b, foe))) {
      const max = maxHpOf(foe);
      foe.hp = Math.max(0, foe.hp - Math.max(1, Math.floor(max * chip)));
      showAbility(b, side, abOf(b, c)!, ev, 'battle.ability.badDreams', { target: label(b, foeSide) });
      ev.push({ t: 'anim', side: foeSide, kind: 'hit' }, { t: 'hp', side: foeSide, hp: foe.hp, max });
      if (foe.hp <= 0) resolveFaint(b, foeSide, ev);
    }
  }
}


/**
 * Sube o baja etapas. Devuelve true si algo cambió (si ya estaba en el tope, solo lo dice). `fromFoe`: lo provoca el rival (un ataque suyo o Intimidación): las
 * habilidades que impiden bajadas (Cuerpo Puro, Corte Fuerte, Vista Lince) lo evitan.
 */
function changeStages(b: Battle, side: Side, changes: Stages, ev: BattleEvent[], fromFoe = false): boolean {
  const v = volOf(b, side);
  const who = label(b, side);
  const lines: BattleEvent[] = [];
  const guard = b.abilities && fromFoe ? abOf(b, activeOf(b, side)) : undefined;
  let shown = false;
  let dir = 0;
  let dropped = false;
  const own = b.abilities ? abOf(b, activeOf(b, side)) : undefined; // Simple y Respondón cambian lo que recibe
  for (const key of STAGE_KEYS) {
    const n = transformStage(own, changes[key] ?? 0);
    if (!n) continue;
    if (n < 0 && blocksStageDrop(guard, key)) {
      if (!shown) {
        shown = true;
        showAbility(b, side, guard!, lines, 'battle.ability.protects');
      }
      continue;
    }
    const cur = v.stages[key] ?? 0;
    const next = clamp(cur + n, -6, 6);
    if (next === cur) {
      lines.push(soft(n > 0 ? 'battle.stage.max' : 'battle.stage.min', { stat: { k: `battle.stat.${key}` }, who }));
      continue;
    }
    if (next === 0) delete v.stages[key];
    else v.stages[key] = next;
    const mag = Math.abs(next - cur);
    lines.push(soft(`battle.stage.${n > 0 ? 'up' : 'down'}${Math.min(3, mag) as 1 | 2 | 3}`, { stat: { k: `battle.stat.${key}` }, who }));
    if (!dir) dir = n > 0 ? 1 : -1;
    if (n < 0) dropped = true;
  }
  if (dir) ev.push({ t: 'fx', kind: dir > 0 ? 'buff' : 'debuff' });
  ev.push(...lines);
  if (dir) emitVol(b, side, ev);
  // Tenacidad / Competitivo: si el rival le ha bajado algo, sube lo suyo
  const react = dropped && fromFoe && b.abilities ? raiseOnDrop(own) : null;
  if (react) {
    showAbility(b, side, own!, ev);
    changeStages(b, side, react, ev);
  }
  return dir !== 0 || shown;
}

/** Confunde a la criatura (2 a 5 turnos). Devuelve false si ya lo estaba. */
function applyConfusion(b: Battle, side: Side, ev: BattleEvent[]): boolean {
  const c = activeOf(b, side);
  const v = volOf(b, side);
  if (v.confused > 0 || isFainted(c)) return false;
  const ab = b.abilities ? abOf(b, c) : undefined;
  if (blocksConfusion(ab)) {
    showAbility(b, side, ab!, ev, 'battle.ability.immune');
    return false;
  }
  v.confused = randInt(b.rng, 2, 5);
  ev.push(msg('battle.confused', { who: label(b, side) }), { t: 'fx', kind: 'status' });
  emitVol(b, side, ev);
  return true;
}

/** Probabilidad en %, sin gastar números aleatorios cuando es segura. */
const chance = (b: Battle, pct: number): boolean => pct >= 100 || b.rng() * 100 < pct;

function rollHits(rng: Rng, [min, max]: [number, number]): number {
  if (min >= max) return min;
  if (min === 2 && max === 5) {
    const r = rng();
    return r < 0.35 ? 2 : r < 0.7 ? 3 : r < 0.85 ? 4 : 5;
  }
  return randInt(rng, min, max);
}

// ------------------------------------------------------------------ estados

/** Tipos inmunes a cada estado alterado. */
const STATUS_IMMUNE: Record<StatusId, TypeId[]> = {
  psn: ['poison', 'steel'],
  brn: ['fire'],
  par: ['electric'],
  slp: [],
  frz: ['ice'],
};

export function statusImmune(c: Creature, status: StatusId): boolean {
  return getSpecies(c.species).types.some((t) => STATUS_IMMUNE[status].includes(t));
}


/** Intenta aplicar un estado. Devuelve true si se aplicó. `from`: de quién viene (para Sincronía). */
function applyStatus(b: Battle, side: Side, status: StatusId, ev: BattleEvent[], from?: Side): boolean {
  const c = activeOf(b, side);
  if (c.status || isFainted(c) || statusImmune(c, status)) return false;
  const ab = b.abilities ? abOf(b, c) : undefined;
  if (blocksStatus(ab, status, battleWeather(b))) {
    showAbility(b, side, ab!, ev, 'battle.ability.immune');
    return false;
  }
  c.status = status;
  if (status === 'slp') c.sleepTurns = sleepTurnsWith(ab, randInt(b.rng, 1, 3));
  ev.push(msg(`battle.status.${status}`, { who: label(b, side) }), { t: 'status', side, status }, { t: 'fx', kind: 'status' });
  // Sincronía: el veneno, la quemadura y la parálisis que le provoca el rival se los devuelve
  if (ab === 'synchronize' && from !== undefined && (status === 'psn' || status === 'brn' || status === 'par')) {
    showAbility(b, side, ab, ev);
    applyStatus(b, from, status, ev);
  }
  return true;
}

function cure(b: Battle, side: Side, ev: BattleEvent[]): void {
  clearStatus(activeOf(b, side));
  ev.push({ t: 'status', side, status: null });
}

/** ¿Puede actuar este turno? Gestiona sueño, congelación, retroceso, confusión y parálisis. 'faint' = se debilitó por su propia confusión. */
function canAct(b: Battle, side: Side, ev: BattleEvent[]): boolean | 'faint' {
  const c = activeOf(b, side);
  const who = label(b, side);
  const v = volOf(b, side);
  if (c.status === 'slp') {
    if ((c.sleepTurns ?? 0) > 0) {
      c.sleepTurns = (c.sleepTurns ?? 0) - 1;
      ev.push(msg('battle.sleeping', { who }));
      return false;
    }
    cure(b, side, ev);
    ev.push(msg('battle.woke', { who }));
  } else if (c.status === 'frz') {
    if (b.rng() < 0.2) {
      cure(b, side, ev);
      ev.push(msg('battle.thawed', { who }));
    } else {
      ev.push(msg('battle.frozen', { who }));
      return false;
    }
  }
  if (v.flinched) {
    v.flinched = false;
    ev.push(msg('battle.flinched', { who }));
    if (b.abilities && boostsOnFlinch(abOf(b, c))) {
      showAbility(b, side, abOf(b, c)!, ev);
      changeStages(b, side, { spe: 1 }, ev);
    }
    return false;
  }
  if (v.confused > 0) {
    v.confused -= 1;
    if (v.confused === 0) {
      ev.push(soft('battle.confusionEnd', { who }));
      emitVol(b, side, ev);
    } else {
      ev.push(soft('battle.isConfused', { who }));
      if (b.rng() < 0.5) {
        // Telepatía (adaptada): no se hace daño, pero pierde el turno
        if (b.abilities && ignoresConfusionHurt(abOf(b, c))) {
          showAbility(b, side, abOf(b, c)!, ev, 'battle.ability.immune');
          return false;
        }
        // se golpea a sí mismo: ataque físico sin tipo de potencia 40
        const s = statsOf(c);
        const base = Math.floor(Math.floor(((Math.floor((2 * c.level) / 5) + 2) * 40 * s.atk) / s.def) / 50) + 2;
        const dmg = Math.max(1, Math.floor(base * (0.85 + b.rng() * 0.15)));
        const max = maxHpOf(c);
        c.hp = Math.max(0, c.hp - dmg);
        ev.push(msg('battle.hurtItself'), { t: 'anim', side, kind: 'hit' }, { t: 'hp', side, hp: c.hp, max });
        if (c.hp <= 0) return resolveFaint(b, side, ev) ? 'faint' : false;
        return false;
      }
    }
  }
  if (c.status === 'par' && b.rng() < 0.25) {
    ev.push(msg('battle.fullPara', { who }));
    return false;
  }
  return true;
}

/** Daño de fin de turno por veneno o quemaduras, y recuperación con los Restos. */
function residual(b: Battle, ev: BattleEvent[]): void {
  for (const side of ['player', 'enemy'] as const) {
    if (b.phase !== 'choose') return;
    const c = activeOf(b, side);
    if (isFainted(c)) continue;
    const max = maxHpOf(c);
    const ab = b.abilities ? abOf(b, c) : undefined;
    if (c.status === 'psn' && healsWhenPoisoned(ab)) {
      // Antídoto: el veneno cura en vez de dañar
      if (c.hp < max) {
        c.hp = Math.min(max, c.hp + Math.max(1, Math.floor(max / 8)));
        ev.push({ t: 'fx', kind: 'heal' });
        showAbility(b, side, ab!, ev, 'battle.ability.heal');
        ev.push({ t: 'hp', side, hp: c.hp, max });
      }
    } else if ((c.status === 'psn' || c.status === 'brn') && !noIndirectDamage(ab)) {
      const dmg = Math.max(1, Math.floor(max / (c.status === 'psn' ? 8 : 16)));
      c.hp = Math.max(0, c.hp - dmg);
      ev.push(
        msg(`battle.residual.${c.status}`, { who: label(b, side) }),
        { t: 'anim', side, kind: 'hit' },
        { t: 'hp', side, hp: c.hp, max },
      );
      if (c.hp <= 0) {
        resolveFaint(b, side, ev);
        continue;
      }
    }
    if (heldDefOf(b, c)?.leftovers && c.hp < max && !(b.abilities && cannotUseItems(abOf(b, c)))) {
      c.hp = Math.min(max, c.hp + Math.max(1, Math.floor(max / 16)));
      ev.push({ t: 'fx', kind: 'heal' }, soft('battle.leftovers', { who: label(b, side), item: { it: heldOf(b, c)! } }), { t: 'hp', side, hp: c.hp, max });
    }
  }
  abilityResidual(b, ev);
}

/** Bayas equipadas: se comen solas cuando toca (PS por debajo de la mitad, o un estado alterado). */
function eatBerries(b: Battle, ev: BattleEvent[]): void {
  for (const side of ['player', 'enemy'] as const) {
    if (b.phase !== 'choose') return;
    const c = activeOf(b, side);
    const berry = heldDefOf(b, c)?.berry;
    if (!berry || isFainted(c)) continue;
    const ab = b.abilities ? abOf(b, c) : undefined;
    // Zoquete no usa su objeto y Nerviosismo del rival impide comerse la baya
    if (cannotUseItems(ab) || (b.abilities && unnervesFoe(abOf(b, activeOf(b, other(side)))))) continue;
    const item = { it: heldOf(b, c)! };
    const max = maxHpOf(c);
    if (berry.kind === 'heal' && c.hp < max * berryThreshold(ab)) {
      c.hp = Math.min(max, c.hp + Math.max(1, Math.floor((max * berry.pct) / 100)));
      spendHeld(b, c);
      volOf(b, side).itemGone = true;
      ev.push({ t: 'fx', kind: 'heal' }, msg('battle.berry.heal', { who: label(b, side), item }), { t: 'hp', side, hp: c.hp, max });
      if (cheekPouchHeal(ab) > 0 && c.hp < max) cheekPouch(b, side, c, ev);
    } else if (berry.kind === 'cure' && c.status) {
      spendHeld(b, c);
      volOf(b, side).itemGone = true;
      cure(b, side, ev);
      ev.push({ t: 'fx', kind: 'heal' }, msg('battle.berry.cure', { who: label(b, side), item }));
      if (cheekPouchHeal(ab) > 0 && c.hp < max) cheekPouch(b, side, c, ev);
    }
  }
}

/** Carrillo: tras comerse una baya recupera además un tercio de sus PS. */
function cheekPouch(b: Battle, side: Side, c: Creature, ev: BattleEvent[]): void {
  const max = maxHpOf(c);
  c.hp = Math.min(max, c.hp + Math.max(1, Math.floor(max * cheekPouchHeal('cheek_pouch'))));
  showAbility(b, side, 'cheek_pouch', ev, 'battle.ability.heal');
  ev.push({ t: 'hp', side, hp: c.hp, max });
}

// ------------------------------------------------------------------ rival

/** Peso de cada estado (fracción del daño del mejor ataque que «vale» provocarlo, con los PS del rival al máximo). */
const STATUS_WEIGHT: Record<StatusId, number> = { slp: 1.8, frz: 1.8, par: 1.1, brn: 1.0, psn: 0.8 };
const CONFUSE_WEIGHT = 0.9;
const SELF_BOOST_WEIGHT = 0.8;
const FOE_DEBUFF_WEIGHT = 0.6;
/** Daño de referencia mínimo (el de un ataque flojo) para valorar un estado cuando los ataques del rival no sirven de nada. */
const STATUS_REFERENCE_FLOOR = 40;
/** Potencia que se supone a un ataque de tipo propio del jugador si aún no ha usado ninguno. */
const ASSUMED_POWER = 80;

/** Puntuación de un ataque directo del rival (potencia × tipo propio × eficacia × precisión, con pequeños ajustes). */
function attackScore(m: Move, eTypes: readonly TypeId[], defTypes: readonly TypeId[], acted: number, foeAb?: string): number {
  if (foeAb && absorbOf(foeAb, m.type)) return 0; // una inmunidad que tu criatura ya ha enseñado
  const stab = eTypes.includes(m.type) ? 1.5 : 1;
  let score = m.power * stab * effectiveness(m.type, defTypes) * (m.accuracy / 100);
  if (m.hits) score *= (m.hits[0] + m.hits[1]) / 2;
  if (m.drain) score *= m.drain > 0 ? 1.15 : 0.85;
  if (m.flinch && acted === 0) score *= 1.2;
  return score;
}

/** Los ataques directos que `c` puede usar ahora (con PP y sin condiciones que hoy no se cumplen). */
function usableAttacks(c: Creature, vsStatus: StatusId | undefined, acted: number): Move[] {
  return c.moves
    .filter((_, i) => ppOf(c, i) > 0)
    .map((id) => MOVES[id])
    .filter((m) => m && m.category !== 'status' && !(m.firstTurn && acted > 0) && !(m.needsSleep && vsStatus !== 'slp'));
}

/** El mejor ataque directo de `c` contra la criatura activa del jugador (0 si no tiene ninguno). */
function bestAttackScore(b: Battle, c: Creature): number {
  const player = activePlayer(b);
  const defTypes = getSpecies(player.species).types;
  const eTypes = getSpecies(c.species).types;
  const foeAb = knownAbility(b, player);
  return usableAttacks(c, player.status, 1).reduce((best, m) => Math.max(best, attackScore(m, eTypes, defTypes, 1, foeAb)), 0);
}

/**
 * Amenaza del jugador sobre `target`: la mejor eficacia que puede tener contra ella, con los tipos de su criatura activa (por tipo
 * propio) y los ataques que ya ha usado en este combate. No mira sus ataques sin revelar.
 */
function threatOn(b: Battle, target: Creature): number {
  const p = activePlayer(b);
  const tTypes = getSpecies(target.species).types;
  const ownAb = b.abilities ? abOf(b, target) : undefined; // sus propias habilidades las conoce
  let best = 0;
  for (const t of getSpecies(p.species).types) best = Math.max(best, absorbOf(ownAb, t) ? 0 : effectiveness(t, tTypes));
  return Math.max(best, revealedThreat(b, target));
}

/** Lo mismo, pero solo con los ataques tuyos ya vistos (0 si no ha visto ninguno o la regla no los usa). */
function revealedThreat(b: Battle, target: Creature): number {
  if (!b.ai.rule.useRevealed) return 0;
  const tTypes = getSpecies(target.species).types;
  const ownAb = b.abilities ? abOf(b, target) : undefined;
  let best = 0;
  for (const id of b.ai.revealed[activePlayer(b).uid] ?? []) {
    const m = MOVES[id];
    if (m && m.category !== 'status' && m.power > 0) best = Math.max(best, absorbOf(ownAb, m.type) ? 0 : effectiveness(m.type, tTypes));
  }
  return best;
}

/** Daño esperado de tu mejor golpe sobre el rival activo, con lo que se ve: los ataques que ya has usado o, si aún no has usado ninguno, un ataque medio de cada uno de tus tipos. */
function expectedHit(b: Battle): number {
  const p = activePlayer(b);
  const e = activeEnemy(b);
  const eTypes = getSpecies(e.species).types;
  const st: StageCtx = { a: volOf(b, 'player').stages, d: volOf(b, 'enemy').stages };
  const seen = (b.ai.rule.useRevealed ? (b.ai.revealed[p.uid] ?? []) : []).map((id) => MOVES[id]).filter((m) => m && m.category !== 'status' && m.power > 0);
  const stats = statsOf(p);
  const cat: MoveCategory = stats.atk >= stats.spa ? 'physical' : 'special';
  const cands: Move[] = seen.length
    ? seen
    : getSpecies(p.species).types.map((type) => ({ id: 'assumed', type, category: cat, power: ASSUMED_POWER, accuracy: 100, pp: 10 }));
  let best = 0;
  const ownAb = b.abilities ? abOf(b, e) : undefined;
  for (const m of cands) {
    const eff = effectiveness(m.type, eTypes);
    if (eff === 0 || absorbOf(ownAb, m.type)) continue;
    const dmg = strike(p, e, m, battleWeather(b), () => 0.5, st, eff).damage;
    best = Math.max(best, dmg * (m.hits ? (m.hits[0] + m.hits[1]) / 2 : 1) * (m.accuracy / 100));
  }
  return best;
}

/** Cambio por desventaja de tipo (ver `docs/PROPUESTA_IA.md` §1.1). Solo tira el dado si todo lo demás se cumple. */
function chooseSwitch(b: Battle): EnemyAction | null {
  const ai = b.ai;
  const rule = ai.rule.switchOut;
  if (!rule || b.kind !== 'trainer' || ai.switches >= rule.max) return null;
  if (trappedBy(b, 'enemy')) return null; // atrapado por tu Sombra Trampa o Imán: no puede cambiar
  if (b.turns - ai.lastSwitchTurn < rule.cooldown) return null;
  const e = activeEnemy(b);
  const player = activePlayer(b);
  if (e.hp <= maxHpOf(e) * rule.minHp || threatOn(b, e) < rule.threat) return null;
  if (rule.confirmed && revealedThreat(b, e) < rule.threat) return null;
  if (rule.koFraction !== undefined && expectedHit(b) < e.hp * rule.koFraction) return null;
  const outScore = rule.betterBy !== undefined ? bestAttackScore(b, e) : 0;
  const defTypes = getSpecies(player.species).types;
  let best = -1;
  let bestScore = -1;
  b.enemies.forEach((c, i) => {
    if (i === b.enemyIdx || isFainted(c)) return;
    if (b.turns - (ai.recalled[c.uid] ?? -99) < rule.recallLock) return;
    const threat = threatOn(b, c);
    if (threat > (rule.maxInThreat ?? 1)) return;
    const foeAb = knownAbility(b, player);
    const hits = usableAttacks(c, player.status, 1).some((m) => m.power > 0 && effectiveness(m.type, defTypes) >= 1 && !(foeAb && absorbOf(foeAb, m.type)));
    if (!hits) return;
    if (rule.betterBy !== undefined && bestAttackScore(b, c) < outScore * rule.betterBy) return;
    const score = bestAttackScore(b, c) / Math.max(0.25, threat);
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  });
  if (best < 0) return null;
  if (b.rng() >= rule.chance) return null;
  return { kind: 'switch', idx: best };
}

/** Objetos del rival (§1.2): curarse con poca vida o quitarse un estado con vida de sobra. Solo tira el dado si todo se cumple. */
function chooseItem(b: Battle): EnemyAction | null {
  const ai = b.ai;
  if (b.kind !== 'trainer' || b.turns - ai.lastItemTurn < 1) return null;
  const e = activeEnemy(b);
  if (ai.itemUsedOn.includes(e.uid)) return null;
  const max = maxHpOf(e);
  const have = (id: string) => (ai.bag[id] ?? 0) > 0 && !!ITEMS[id];
  let pick: string | null = null;
  if (e.hp < max * ai.rule.healBelow) {
    const id = ['hiperpocion', 'superpocion', 'pocion'].find(have);
    if (id) {
      const gain = Math.min(ITEMS[id].heal ?? 0, max - e.hp);
      // si tu mejor golpe le quita más de lo que recupera, gastar el turno no sirve de nada
      if (gain > 0 && expectedHit(b) <= gain) pick = id;
    }
  } else if (e.status && CURABLE.includes(e.status) && e.hp > max * ai.rule.cureAbove && have('cura_total') && expectedHit(b) < e.hp) {
    pick = 'cura_total';
  }
  if (!pick) return null;
  if (b.rng() >= ai.rule.itemChance) return null;
  return { kind: 'item', item: pick };
}

/** Qué hace el rival este turno. Decide con lo que se ve ANTES de ejecutar nada: no conoce tu acción. */
function decideEnemy(b: Battle): EnemyAction {
  return chooseItem(b) ?? chooseSwitch(b) ?? { kind: 'move', id: chooseEnemyMove(b) };
}

function chooseEnemyMove(b: Battle): string {
  const rule = b.ai.rule;
  const e = activeEnemy(b);
  const player = activePlayer(b);
  const defTypes = getSpecies(player.species).types;
  const eTypes = getSpecies(e.species).types;
  const ev = volOf(b, 'enemy');
  const pv = volOf(b, 'player');
  const usable = e.moves.filter((id, i) => ppOf(e, i) > 0 && !(b.abilities && ev.disabled?.id === id) && !(b.abilities && EXPLOSIVE_MOVES.has(id) && aiKnowsDamp(b)));
  if (usable.length === 0) return STRUGGLE;
  const eMax = maxHpOf(e);
  // con la regla de valor relativo, un estado vale una fracción del daño de su mejor ataque (más cuantos más PS te quedan)
  const relative = rule.relativeStatus;
  // con un suelo: si ningún ataque hace nada (inmunidades), un estado sigue valiendo algo, como con los valores fijos de siempre
  const foeAb = knownAbility(b, player);
  const best = relative === null ? 0 : usableAttacks(e, player.status, ev.acted).reduce((n, m) => Math.max(n, attackScore(m, eTypes, defTypes, ev.acted, foeAb)), STATUS_REFERENCE_FLOOR);
  const worth = (weight: number, acc: number): number => best * weight * (relative ?? 0) * acc * (0.3 + 0.7 * (player.hp / maxHpOf(player)));
  const scored = usable.map((id) => {
    const m = MOVES[id];
    const acc = m.accuracy / 100;
    if (m.firstTurn && ev.acted > 0) return { id, score: 0 };
    if (m.needsSleep && player.status !== 'slp') return { id, score: 0 };
    if (m.category === 'status') {
      // con memoria, no repite un movimiento que ya no sirvió contra esa criatura
      if (rule.memory && b.ai.useless.includes(`${m.stages?.who === 'self' ? e.uid : player.uid}:${id}`)) return { id, score: 0 };
      let top = 0;
      if (m.effect) {
        const useful = !player.status && !statusImmune(player, m.effect.status) && effectiveness(m.type, defTypes) > 0;
        if (useful) top = relative === null ? 45 * acc : worth(STATUS_WEIGHT[m.effect.status], acc);
      }
      if (m.heal) top = Math.max(top, e.hp < eMax * 0.5 ? 70 : e.hp < eMax * 0.8 ? 15 : 0);
      if (m.confuse && pv.confused === 0) top = Math.max(top, relative === null ? 36 * acc : worth(CONFUSE_WEIGHT, acc));
      if (m.stages) {
        const mine = m.stages.who === 'self';
        const v = mine ? ev : pv;
        // solo compensa si todavía hay margen para lo que busca (subirse las propias, bajarle las suyas al rival)
        const room = (Object.entries(m.stages.changes) as [StageKey, number][]).some(([k, n]) =>
          mine ? n > 0 && (v.stages[k] ?? 0) < 2 : n < 0 && (v.stages[k] ?? 0) > -2,
        );
        if (room) top = Math.max(top, relative === null ? (mine ? 36 : 28) * acc : worth(mine ? SELF_BOOST_WEIGHT : FOE_DEBUFF_WEIGHT, acc));
      }
      return { id, score: top };
    }
    return { id, score: attackScore(m, eTypes, defTypes, ev.acted, foeAb) };
  });
  if (b.rng() < 1 - rule.randomMove) return scored.reduce((top, s) => (s.score > top.score ? s : top)).id;
  return scored[Math.floor(b.rng() * scored.length)].id;
}

/** La habilidad de tu criatura que el rival conoce: solo la que ya se ha enseñado en este combate (como tus ataques ya usados), nunca la que no ha salido. */
function knownAbility(b: Battle, creature: Creature): string | undefined {
  return b.abilities ? b.ai.abilities[creature.uid] : undefined;
}

/** Apunta un ataque tuyo como «ya visto»: la IA del rival puede tenerlo en cuenta desde el turno siguiente. */
function noteRevealed(b: Battle, creature: Creature, moveId: string): void {
  if (moveId === STRUGGLE) return;
  const seen = (b.ai.revealed[creature.uid] ??= []);
  if (!seen.includes(moveId)) seen.push(moveId);
}

/** Con memoria, el rival apunta que un movimiento suyo no sirvió contra esa criatura. */
function noteUseless(b: Battle, side: Side, uid: string, moveId: string): void {
  if (side === 'enemy' && b.ai.rule.memory && !b.ai.useless.includes(`${uid}:${moveId}`)) b.ai.useless.push(`${uid}:${moveId}`);
}

/** Qué rival sale cuando cae uno: el siguiente por orden o, con esa regla, el que mejor encaja contra tu criatura. */
function pickNextEnemy(b: Battle): number {
  const alive = b.enemies.map((_, i) => i).filter((i) => i !== b.enemyIdx && !isFainted(b.enemies[i]));
  if (alive.length <= 1 || b.ai.rule.bestOnFaint <= 0 || b.boss || isFainted(activePlayer(b))) return alive.length ? alive[0] : -1;
  if (b.rng() >= b.ai.rule.bestOnFaint) return alive[0];
  let best = alive[0];
  let bestScore = -1;
  for (const i of alive) {
    const c = b.enemies[i];
    const score = bestAttackScore(b, c) / Math.max(0.25, threatOn(b, c));
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

// ------------------------------------------------------------------- inicio

export function startBattle(
  state: GameState,
  enemies: Creature[],
  kind: BattleKind,
  rng: Rng = defaultRng,
  trainerName?: string,
  opts: BattleOpts = {},
): { battle: Battle; events: BattleEvent[] } {
  if (!hasAlive(state.team)) throw new Error('No hay criaturas en condiciones de combatir.');
  if (runActive(state) && (opts.tower !== undefined || opts.friendly)) throw new Error('La Torre y los duelos amistosos no están permitidos en una carrera Nuzlocke.');
  if (state.nuzlocke && opts.challenge) throw new Error('El Modo Desafío no está permitido en una carrera Nuzlocke.');
  if (state.nuzlocke && opts.alpha) throw new Error('Los salvajes alfa no están permitidos en una carrera Nuzlocke.');
  if (opts.alpha && kind !== 'wild') throw new Error('Solo un combate salvaje puede ser un alfa.');
  if (state.nuzlocke && opts.boss) throw new Error('Los guardianes de las rutas no están permitidos en una carrera Nuzlocke.');
  if (opts.boss && kind !== 'trainer') throw new Error('Solo un combate de entrenador puede ser un guardián.');
  if (opts.boss && (opts.challenge || opts.league !== undefined || opts.gymBiome || opts.tower !== undefined || opts.friendly)) throw new Error('Un guardián no es de la Liga, el Desafío, un gimnasio, la Torre ni un duelo.');
  if (enemies.length === 0) throw new Error('El combate necesita al menos un rival.');
  for (const c of state.team) clearTemporary(c);
  const battle: Battle = {
    kind,
    trainerName,
    gymBiome: opts.gymBiome,
    league: opts.league,
    rematch: !!opts.rematch,
    legendary: !!opts.legendary,
    legendSaved: false,
    features: opts.features,
    abilities: isFeatureOn(opts.features, 'abilities'),
    tower: opts.tower,
    friendly: opts.friendly,
    challenge: opts.challenge && { rank: opts.challenge.rank, stage: opts.challenge.stage }, // copia: el intento guardado se modifica al acabar el combate
    alpha: !!opts.alpha,
    alphaItem: opts.alpha ? enemies[0].held : undefined,
    boss: opts.boss && { zone: opts.boss.zone },
    state,
    activeIdx: state.team.findIndex((c) => !isFainted(c)),
    enemies,
    enemyIdx: 0,
    phase: 'choose',
    fleeAttempts: 0,
    rng,
    evoQueue: [],
    vols: {},
    turns: 0,
    ai: newAiState(aiRoleFor(kind, opts), opts.ai ?? LIVE_AI[aiRoleFor(kind, opts)]),
  };
  if (runActive(state)) battle.nz = beginRunBattle(state, kind === 'wild' ? 'wild' : 'trainer', enemies[0], opts);
  markSeen(state, enemies[0].species);
  if (opts.trainerLabel !== undefined) battle.trainerLabel = opts.trainerLabel;
  const enemyName = { sp: enemies[0].species };
  const trainer = trainerOf(battle);
  const events: BattleEvent[] = [];
  if (battle.legendary) {
    events.push(msg('battle.appear.legend', { name: enemyName }), { t: 'fx', kind: 'legend' });
  } else if (kind === 'wild') {
    events.push(msg(battle.alpha ? 'battle.appear.alpha' : 'battle.appear.wild', { name: enemyName }));
  } else {
    const gym = opts.gymBiome ? ALL_BIOMES.find((x) => x.id === opts.gymBiome)?.gym : undefined;
    events.push(msg('battle.challenge', { trainer }));
    if (gym) events.push(msg('battle.quote', { text: { k: `gym.${opts.gymBiome}.intro` as Key } }));
    else if (opts.league !== undefined && LEAGUE[opts.league]) events.push(msg('battle.quote', { text: { k: `league.${LEAGUE[opts.league].id}.intro` as Key } }));
    events.push(msg('battle.sendOut', { trainer, name: enemyName }));
  }
  if (enemies[0].shiny && kind === 'wild') events.push({ t: 'fx', kind: 'shiny' }, msg('battle.shiny', { name: enemyName }));
  events.push(msg('battle.go', { name: { sp: activePlayer(battle).species } }));
  onEntry(battle, 'player', events, true);
  onEntry(battle, 'enemy', events, true);
  return { battle, events };
}

// ------------------------------------------------------------------ turnos

interface Act {
  side: Side;
  priority: number;
  speed: number;
  tie: number;
  run: (ev: BattleEvent[]) => boolean;
}

/** Velocidad efectiva: estadística, etapas de velocidad y parálisis. */
const effSpeed = (b: Battle, side: Side): number => {
  const c = activeOf(b, side);
  const base = Math.floor(statsOf(c).spe * stageMult(volOf(b, side).stages.spe ?? 0));
  if (!b.abilities) return base * (c.status === 'par' ? 0.5 : 1);
  const ab = abOf(b, c);
  const v = volOf(b, side);
  return base * turnSpeedMult(ab, { status: !!c.status, paralyzed: c.status === 'par', itemGone: !!v.itemGone, turnsIn: v.acted }) * speedMultOf(ab, battleWeather(b));
};

/**
 * Ejecuta las acciones ordenadas. Una acción devuelve true para cortar el turno.
 * Entre una acción y la siguiente se inserta una pausa para que no parezcan simultáneas.
 */
function runTurn(b: Battle, acts: Act[], ev: BattleEvent[]): void {
  b.turns += 1;
  acts.sort((x, y) => y.priority - x.priority || y.speed - x.speed || y.tie - x.tie);
  let cut = false;
  let lastProduced = false;
  for (const act of acts) {
    if (b.phase !== 'choose') {
      cut = true;
      break;
    }
    if (lastProduced) ev.push({ t: 'pause' });
    const before = ev.length;
    if (act.run(ev)) {
      cut = true;
      break;
    }
    eatBerries(b, ev);
    lastProduced = ev.length > before;
  }
  for (const v of Object.values(b.vols ?? {})) if (v) v.flinched = false; // el retroceso solo dura este turno
  if (!cut && b.phase === 'choose') {
    const before = ev.length;
    if (lastProduced) ev.push({ t: 'pause' });
    residual(b, ev);
    eatBerries(b, ev);
    if (ev.length === before + 1 && ev[before]?.t === 'pause') ev.pop();
  }
}

function playerAct(b: Battle, priority: number, run: Act['run']): Act {
  return { side: 'player', priority, speed: effSpeed(b, 'player'), tie: b.rng(), run };
}

function enemyAct(b: Battle): Act {
  const action = decideEnemy(b);
  b.ai.last = action;
  const enemyUid = activeEnemy(b).uid;
  const base = { side: 'enemy' as const, speed: effSpeed(b, 'enemy'), tie: b.rng() };
  if (action.kind !== 'move') {
    // cambiar de criatura o usar un objeto gasta el turno y va antes que los ataques, como tu cambio o tu objeto
    return {
      ...base,
      priority: 6,
      run: (ev) => {
        const e = activeEnemy(b);
        if (e.uid !== enemyUid || isFainted(e)) return false;
        if (action.kind === 'switch') enemySwitch(b, action.idx, ev);
        else enemyUseItem(b, action.item, ev);
        return false;
      },
    };
  }
  return {
    ...base,
    priority: movePriority(b, 'enemy', MOVES[action.id]),
    run: (ev) => {
      const e = activeEnemy(b);
      if (e.uid !== enemyUid || isFainted(e)) return false;
      return doAttack(b, 'enemy', action.id, ev);
    },
  };
}

/** El rival retira a su criatura y saca otra a mitad de combate (no es lo mismo que sacar la siguiente cuando cae una). */
function enemySwitch(b: Battle, idx: number, ev: BattleEvent[]): void {
  const old = activeEnemy(b);
  ev.push(msg('battle.enemy.recall', { trainer: trainerOf(b), name: { sp: old.species } }));
  onSwitchOut(b, 'enemy', old, ev);
  b.ai.recalled[old.uid] = b.turns;
  b.ai.switches += 1;
  b.ai.lastSwitchTurn = b.turns;
  sendNextEnemy(b, idx, ev);
}

/** El rival usa un objeto de su bolsa en su criatura activa (pociones y Cura Total). */
function enemyUseItem(b: Battle, itemId: string, ev: BattleEvent[]): void {
  const e = activeEnemy(b);
  const res = applyItemToCreature(ITEMS[itemId], e);
  b.ai.lastItemTurn = b.turns;
  if (!res.ok) return;
  b.ai.bag[itemId] = (b.ai.bag[itemId] ?? 1) - 1;
  b.ai.itemUsedOn.push(e.uid);
  ev.push(msg('battle.enemy.useItem', { trainer: trainerOf(b), item: { it: itemId }, name: { sp: e.species } }), { t: 'fx', kind: 'heal' }, fromMsg(res.msg));
  ev.push({ t: 'hp', side: 'enemy', hp: e.hp, max: maxHpOf(e) }, { t: 'status', side: 'enemy', status: e.status ?? null });
}

/** Un ataque (o movimiento de estado) de `side`. La marca de Rompemoldes solo dura mientras se resuelve el movimiento. */
function doAttack(b: Battle, side: Side, moveId: string, ev: BattleEvent[]): boolean {
  try {
    return doAttackCore(b, side, moveId, ev);
  } finally {
    b.breaker = undefined;
  }
}

/** Resuelve algo que NO ignora el Rompemoldes (reacciones de contacto, lo que sube o baja al golpeado): las habilidades del que defiende vuelven a contar. */
function unbroken<T>(b: Battle, fn: () => T): T {
  const brk = b.breaker;
  b.breaker = undefined;
  try {
    return fn();
  } finally {
    b.breaker = brk;
  }
}

function doAttackCore(b: Battle, side: Side, moveId: string, ev: BattleEvent[]): boolean {
  const attacker = activeOf(b, side);
  const defSide = other(side);
  const defender = activeOf(b, defSide);
  const move = MOVES[moveId];
  const myVol = volOf(b, side);
  const first = myVol.acted === 0;
  myVol.acted += 1;

  if (b.abilities && loafsThisTurn(abOf(b, attacker), myVol.acted)) {
    showAbility(b, side, abOf(b, attacker)!, ev, 'battle.ability.loafing'); // Ausente: este turno holgazanea
    return false;
  }
  const go = canAct(b, side, ev);
  if (go === 'faint') return true;
  if (!go) return false;
  if (b.abilities && breaksMold(abOf(b, attacker))) b.breaker = side; // Rompemoldes: desde aquí, las habilidades del rival no cuentan para este movimiento
  if (side === 'player') noteRevealed(b, attacker, moveId);
  const slot = attacker.moves.indexOf(moveId);
  if (slot >= 0) spendPp(attacker, slot);
  if (slot >= 0 && b.abilities && pressuresPp(abOf(b, defender))) spendPp(attacker, slot); // Presión: gasta un PP más
  ev.push(soft('battle.used', { who: label(b, side), move: { mv: moveId } }), { t: 'anim', side, kind: 'attack', moveType: move.type, category: move.category });

  if (move.firstTurn && !first) {
    ev.push(soft('battle.failed'), { t: 'fx', kind: 'miss' });
    return false;
  }
  if (b.abilities && EXPLOSIVE_MOVES.has(moveId) && dampInPlay(b)) {
    showDamp(b, ev); // Humedad (adaptada): el movimiento explosivo falla (el rival lo intentó sin saber que estaba)
    return false;
  }
  if (move.category === 'status') return doStatusMove(b, side, move, ev);
  if (move.needsSleep && defender.status !== 'slp') {
    ev.push(soft('battle.noEffect'));
    return false;
  }

  // Cambio Táctico (adaptada): al atacar por primera vez, +1 de Ataque y −1 de Defensa
  if (b.abilities && !myVol.stanced && changesStance(abOf(b, attacker))) {
    myVol.stanced = true;
    showAbility(b, side, 'stance_change', ev);
    changeStages(b, side, { atk: 1, def: -1 }, ev);
  }
  const st: StageCtx = { a: myVol.stages, d: volOf(b, defSide).stages };
  if (b.abilities) st.ab = { a: abOf(b, attacker), d: abOf(b, defender), partnerA: isPlusMinus(abOf(b, attacker)) && hasPartner(b, side, attacker), ga: genderOf(attacker), gd: genderOf(defender), inPlay: fieldAbilities(b), aTypes: myVol.types, dTypes: volOf(b, defSide).types, flash: myVol.flash, pinch: attacker.hp * 3 <= maxHpOf(attacker), statusD: !!defender.status, confusedD: volOf(b, defSide).confused > 0, weakA: attacker.hp * 2 <= maxHpOf(attacker), earlyA: myVol.acted <= 5 };
  if (b.itemFx && attacker.uid in b.itemFx) st.held = b.itemFx[attacker.uid];
  const res = computeDamage(attacker, defender, move, battleWeather(b), b.rng, st);

  if (!res.hit) {
    ev.push(soft('battle.failed'), { t: 'fx', kind: 'miss' });
    return false;
  }
  if (res.absorbed) {
    applyAbsorb(b, defSide, res.absorbed, ev);
    return false;
  }
  if (res.effectiveness === 0) {
    ev.push(soft('battle.notAffect', { who: label(b, defSide) }), { t: 'fx', kind: 'miss' });
    return false;
  }

  const hits = move.hits ? (st.ab && maxHits(st.ab.a) ? move.hits[1] : rollHits(b.rng, move.hits)) : 1;
  let dealt = 0;
  let landed = 0;
  let saved = false;
  let sturdy = false;
  let thawed = false;
  let critted = false;
  let illusionBroke = false;
  for (let i = 0; i < hits; i++) {
    const r = i === 0 ? res : strike(attacker, defender, move, battleWeather(b), b.rng, st, res.effectiveness);
    let damage = r.damage;
    // Ilusión (adaptada): el primer golpe que recibe hace un 25 % menos y rompe el engaño
    if (i === 0 && st.ab && hasIllusion(st.ab.d) && !volOf(b, defSide).unmasked) {
      damage = Math.max(1, Math.floor(damage * ILLUSION_CUT));
      volOf(b, defSide).unmasked = true;
      illusionBroke = true;
    }
    if (defSide === 'enemy' && b.legendary && !b.legendSaved && damage >= defender.hp) {
      damage = defender.hp - 1;
      b.legendSaved = true;
      saved = true;
    }
    // Robustez: con los PS al máximo, un golpe que lo debilitaría lo deja con 1 PS
    if (!saved && st.ab && survivesAtFull(st.ab.d) && defender.hp === maxHpOf(defender) && damage >= defender.hp) {
      damage = defender.hp - 1;
      sturdy = true;
    }
    if (!thawed && defender.status === 'frz' && move.type === 'fire') {
      thawed = true;
      cure(b, defSide, ev);
      ev.push(msg('battle.thawed', { who: label(b, defSide) }));
    }
    const before = defender.hp;
    defender.hp = Math.max(0, defender.hp - damage);
    dealt += before - defender.hp;
    landed += 1;
    ev.push({ t: 'anim', side: defSide, kind: 'hit', moveType: move.type }, { t: 'hp', side: defSide, hp: defender.hp, max: maxHpOf(defender) });
    if (r.crit) {
      critted = true;
      ev.push(soft('battle.crit'), { t: 'fx', kind: 'crit' });
    }
    if (saved || defender.hp <= 0) break;
  }
  if (illusionBroke) showAbility(b, defSide, 'illusion', ev, 'battle.ability.illusion');
  if (hits > 1) ev.push(soft(landed === 1 ? 'battle.hits.one' : 'battle.hits.other', { n: landed }));
  if (res.effectiveness > 1) ev.push(soft('battle.super'), { t: 'fx', kind: 'super' });
  else if (res.effectiveness < 1) ev.push(soft('battle.weak'), { t: 'fx', kind: 'weak' });
  if (saved) ev.push(msg('battle.endure', { who: label(b, defSide) }), { t: 'fx', kind: 'legend' });
  if (sturdy) {
    showAbility(b, defSide, st.ab!.d!, ev);
    ev.push(msg('battle.endure', { who: label(b, defSide) }));
  }

  // Retroceso (Forcejeo: un cuarto de los PS máximos; otros ataques: parte del daño hecho) o drenaje.
  let recoilFaint = false;
  const max = maxHpOf(attacker);
  const guarded = b.abilities && noIndirectDamage(abOf(b, attacker)); // Muro Mágico: sin retroceso
  const rockHead = b.abilities && noRecoil(abOf(b, attacker)); // Cabeza Roca: sin el retroceso de sus ataques (no el de Forcejeo)
  const selfDmg = guarded
    ? 0
    : moveId === STRUGGLE
      ? Math.max(1, Math.floor(max / 4))
      : move.drain && move.drain < 0 && dealt > 0 && !rockHead
        ? Math.max(1, Math.floor((dealt * -move.drain) / 100))
        : 0;
  if (selfDmg > 0) {
    attacker.hp = Math.max(defender.hp <= 0 ? 1 : 0, attacker.hp - selfDmg);
    ev.push(
      soft(moveId === STRUGGLE ? 'battle.struggleRecoil' : 'battle.recoil', { who: label(b, side) }),
      { t: 'anim', side, kind: 'hit' },
      { t: 'hp', side, hp: attacker.hp, max },
    );
    recoilFaint = attacker.hp <= 0;
  } else if (move.drain && move.drain > 0 && dealt > 0 && b.abilities && oozesDrain(abOf(b, defender))) {
    // Lodo Líquido: en vez de curarse, el agresor pierde lo mismo (sin debilitarse si el rival ya cayó; con Muro Mágico, nada)
    if (!noIndirectDamage(abOf(b, attacker))) {
      const loss = Math.max(1, Math.floor((dealt * move.drain) / 100));
      attacker.hp = Math.max(defender.hp <= 0 ? 1 : 0, attacker.hp - loss);
      showAbility(b, defSide, abOf(b, defender)!, ev, 'battle.ability.hurtFoe');
      ev.push({ t: 'anim', side, kind: 'hit' }, { t: 'hp', side, hp: attacker.hp, max });
      recoilFaint = attacker.hp <= 0;
    }
  } else if (move.drain && move.drain > 0 && dealt > 0) {
    const gain = Math.min(max - attacker.hp, Math.max(1, Math.floor((dealt * move.drain) / 100)));
    if (gain > 0) {
      attacker.hp += gain;
      ev.push(soft('battle.drain', { who: label(b, side), target: label(b, defSide) }), { t: 'hp', side, hp: attacker.hp, max });
    }
  }

  // Lo que le pasa a quien ataca (p. ej. baja su defensa tras A Bocajarro) ocurre aunque el rival caiga.
  // Potencia Bruta: sin efectos secundarios (ni los cambios propios que no son seguros)
  const noSecondary = !!st.ab && removesSecondary(st.ab.a, move);
  if (move.stages?.who === 'self' && !recoilFaint && !(noSecondary && move.stages.chance < 100) && chance(b, move.stages.chance)) changeStages(b, side, move.stages.changes, ev);

  // Oleada 2a: reacciones de contacto de quien defiende y de quien ataca
  if (b.abilities && dealt > 0 && unbroken(b, () => contactReactions(b, side, move, ev))) recoilFaint = true;
  // Oleada 3c: Momia, Cambio Color, Cuerpo Maldito y Prestidigitador (todo en el estado del combate)
  if (b.abilities && dealt > 0) unbroken(b, () => afterHitAbilities(b, side, move, ev));
  // Oleada 2c: lo que le sube o baja al golpeado (Justiciero, Armadura Frágil, Irascible) y Autoestima de quien lo debilita
  if (b.abilities && dealt > 0 && defender.hp > 0) {
    unbroken(b, () => {
      const hs = hitStages(abOf(b, defender), move, critted);
      if (hs) {
        showAbility(b, defSide, abOf(b, defender)!, ev);
        changeStages(b, defSide, hs, ev);
      }
    });
  }
  if (b.abilities && defender.hp <= 0 && !recoilFaint && boostsOnKo(abOf(b, attacker))) {
    showAbility(b, side, abOf(b, attacker)!, ev);
    changeStages(b, side, { atk: 1 }, ev);
  }

  if (defender.hp <= 0) return resolveFaint(b, defSide, ev);
  if (recoilFaint) return resolveFaint(b, side, ev);

  if (noSecondary) return false;
  if (b.abilities && blocksSecondary(abOf(b, defender))) return false; // Polvo Escudo
  const more = b.abilities ? secondaryMult(abOf(b, attacker)) : 1; // Dicha: ×2 a las probabilidades
  const pct = (x: number): number => Math.min(100, x * more);
  if (move.effect && b.rng() * 100 < pct(move.effect.chance)) applyStatus(b, defSide, move.effect.status, ev, side);
  if (move.flinch && chance(b, pct(move.flinch)) && !(b.abilities && blocksFlinch(abOf(b, defender)))) volOf(b, defSide).flinched = true;
  if (move.confuse && chance(b, pct(move.confuse))) applyConfusion(b, defSide, ev);
  if (move.stages?.who === 'foe' && chance(b, pct(move.stages.chance))) changeStages(b, defSide, move.stages.changes, ev, true);
  return false;
}

/**
 * Oleada 3c, tras un golpe que ha dado: Momia (contacto: el agresor pasa a tener Momia), Cambio Color (el golpeado cambia al tipo del movimiento), Cuerpo Maldito (30 %: anula
 * ese movimiento 3 turnos más) y Prestidigitador (roba el objeto del rival si no lleva ninguno; Viscosidad lo impide). Nada de esto toca la criatura ni la partida: vive en
 * `Vol` y en `Battle.itemFx`, y lo que se copia o se roba queda dicho en un mensaje (y la IA lo conoce desde entonces).
 */
function afterHitAbilities(b: Battle, side: Side, move: Move, ev: BattleEvent[]): void {
  const defSide = other(side);
  const attacker = activeOf(b, side);
  const defender = activeOf(b, defSide);
  const aAb = abOf(b, attacker);
  const dAb = abOf(b, defender);
  if (move.id === STRUGGLE) return;
  if (spreadsOnContact(dAb) && hasFlag(move, 'contact') && aAb !== 'mummy' && !isFainted(attacker)) {
    volOf(b, side).ab = 'mummy';
    showAbility(b, defSide, 'mummy', ev, 'battle.ability.mummy', { target: label(b, side) });
    if (side === 'player') b.ai.abilities[attacker.uid] = 'mummy';
  }
  if (!isFainted(defender) && changesTypeOnHit(dAb)) {
    const v = volOf(b, defSide);
    if (!(v.types?.length === 1 && v.types[0] === move.type)) {
      v.types = [move.type];
      showAbility(b, defSide, dAb!, ev, 'battle.ability.colorChange', { type: { ty: move.type } });
    }
  }
  if (!isFainted(defender) && disablesOnHit(dAb)) {
    const v = volOf(b, side);
    if (!v.disabled && attacker.moves.includes(move.id) && b.rng() * 100 < CURSED_BODY_CHANCE) {
      v.disabled = { id: move.id, left: CURSED_BODY_TURNS };
      showAbility(b, defSide, dAb!, ev, 'battle.ability.cursedBody', { move: { mv: move.id } });
    }
  }
  if (stealsItem(aAb) && !isFainted(defender) && !heldOf(b, attacker)) {
    const item = heldOf(b, defender);
    if (item && ITEMS[item]) {
      if (holdsItem(dAb)) {
        showAbility(b, defSide, dAb!, ev, 'battle.ability.immune');
      } else {
        const fx = (b.itemFx ??= {});
        fx[attacker.uid] = item;
        fx[defender.uid] = null;
        volOf(b, defSide).itemGone = true;
        showAbility(b, side, aAb!, ev, 'battle.ability.magician', { item: { it: item } });
      }
    }
  }
}

/** ¿Hay en el equipo de `side`, además de `c`, otra criatura viva con Más o Menos? (Más y Menos, adaptadas: necesitan un compañero.) */
function hasPartner(b: Battle, side: Side, c: Creature): boolean {
  const team = side === 'player' ? b.state.team : b.enemies;
  return team.some((o) => o !== c && !isFainted(o) && isPlusMinus(fxAbilityOf(o)));
}

/** Prioridad del movimiento: la suya, con +1 si lo usa Bromista y es de estado. */
function movePriority(b: Battle, side: Side, m: Move): number {
  const base = m.priority ?? 0;
  return b.abilities ? base + priorityBonus(abOf(b, activeOf(b, side)), m) : base;
}

/** ¿Hay en juego una criatura con Humedad (de cualquier lado)? Entonces nada explota. */
function dampInPlay(b: Battle): boolean {
  return b.abilities && fieldAbilities(b).some(dampensExplosions);
}

/** ¿Sabe el rival que hay Humedad en juego? La suya sí; la tuya, solo si ya se ha revelado en este combate. */
function aiKnowsDamp(b: Battle): boolean {
  return dampensExplosions(abOf(b, activeEnemy(b))) || (dampensExplosions(abOf(b, activePlayer(b))) && b.ai.abilities[activePlayer(b).uid] === 'damp');
}

/** Un movimiento que Cuerpo Maldito tiene anulado ahora mismo para esa criatura, o un movimiento explosivo con Humedad en juego (solo en este combate). */
export function moveBlocked(b: Battle, side: Side, moveId: string | undefined): boolean {
  if (!moveId || !b.abilities) return false;
  return volOf(b, side).disabled?.id === moveId || (EXPLOSIVE_MOVES.has(moveId) && dampInPlay(b));
}

/** Lo que dice Humedad cuando impide una explosión: queda revelada (si es la tuya, la IA ya la conoce). */
function showDamp(b: Battle, ev: BattleEvent[]): void {
  const side: Side = dampensExplosions(abOf(b, activePlayer(b))) ? 'player' : 'enemy';
  showAbility(b, side, 'damp', ev, 'battle.ability.damp');
}

/** ¿No le queda ningún movimiento que pueda usar (sin PP o anulado)? Entonces solo queda Forcejeo. */
export function mustStruggle(b: Battle): boolean {
  const p = activePlayer(b);
  return p.moves.every((id, i) => ppOf(p, i) <= 0 || moveBlocked(b, 'player', id));
}

/**
 * Habilidades de contacto tras un golpe que ha dado (una sola vez por movimiento, aunque tenga varios golpes): Piel Tosca / Punta Acero (1/8 al agresor), Detonación
 * (1/4 si lo debilita), Electricidad Estática / Cuerpo Llama / Punto Tóxico / Efecto Espora (30 % de estado al agresor, si sigue en pie) y Toque Tóxico (30 % de veneno
 * al rival); Hedor no necesita contacto. Muro Mágico no sufre el daño. Devuelve true si el agresor se debilita.
 */
function contactReactions(b: Battle, side: Side, move: Move, ev: BattleEvent[]): boolean {
  const defSide = other(side);
  const attacker = activeOf(b, side);
  const defender = activeOf(b, defSide);
  const aAb = abOf(b, attacker);
  const dAb = abOf(b, defender);
  const contact = hasFlag(move, 'contact');
  let attackerDown = false;
  const hurtAttacker = (fraction: number, floor: number): void => {
    if (noIndirectDamage(aAb)) return;
    const max = maxHpOf(attacker);
    attacker.hp = Math.max(floor, attacker.hp - Math.max(1, Math.floor(max * fraction)));
    showAbility(b, defSide, dAb!, ev, 'battle.ability.hurtFoe');
    ev.push({ t: 'anim', side, kind: 'hit' }, { t: 'hp', side, hp: attacker.hp, max });
    if (attacker.hp <= 0) attackerDown = true;
  };
  if (contact) {
    const chip = contactChip(dAb);
    if (chip > 0) hurtAttacker(chip, defender.hp <= 0 ? 1 : 0);
    if (defender.hp <= 0 && aftermathChip(dAb) > 0) {
      if (dampInPlay(b)) showDamp(b, ev); // Humedad (adaptada): la Detonación no se activa
      else hurtAttacker(aftermathChip(dAb), 1);
    }
    const cs = contactStatus(dAb);
    if (cs && defender.hp > 0 && !attackerDown && !attacker.status && b.rng() * 100 < cs.chance) {
      const status = cs.statuses[cs.statuses.length === 1 ? 0 : Math.floor(b.rng() * cs.statuses.length)];
      showAbility(b, defSide, dAb!, ev);
      applyStatus(b, side, status, ev, defSide);
    }
    // Gran Encanto (adaptada): quien le golpea con contacto pierde una etapa de Ataque (30 %)
    if (cuteCharms(dAb) && defender.hp > 0 && !attackerDown && b.rng() * 100 < CUTE_CHARM_CHANCE) {
      showAbility(b, defSide, dAb!, ev);
      changeStages(b, side, { atk: -1 }, ev, true);
    }
    const pt = touchStatus(aAb);
    if (pt && defender.hp > 0 && !attackerDown && !defender.status && b.rng() * 100 < pt.chance) {
      showAbility(b, side, aAb!, ev);
      applyStatus(b, defSide, pt.status, ev, side);
    }
  }
  const stench = stenchFlinch(aAb);
  if (stench > 0 && !move.flinch && defender.hp > 0 && !attackerDown && b.rng() * 100 < stench && !blocksFlinch(dAb)) {
    showAbility(b, side, aAb!, ev);
    volOf(b, defSide).flinched = true;
  }
  return attackerDown;
}

function doStatusMove(b: Battle, side: Side, move: Move, ev: BattleEvent[]): boolean {
  const defSide = other(side);
  const user = activeOf(b, side);
  const target = activeOf(b, defSide);

  if (move.heal) {
    const max = maxHpOf(user);
    if (user.hp >= max) {
      ev.push(soft('battle.fullHp', { who: label(b, side) }));
      return false;
    }
    user.hp += Math.min(max - user.hp, Math.max(1, Math.floor((max * move.heal) / 100)));
    ev.push({ t: 'fx', kind: 'heal' }, soft('battle.healed', { who: label(b, side) }), { t: 'hp', side, hp: user.hp, max });
    return false;
  }

  // Lo que se lanza contra el rival puede fallar; lo que se aplica a uno mismo, no.
  if (move.effect || move.confuse || move.stages?.who === 'foe') {
    const aAb = b.abilities ? abOf(b, user) : undefined;
    const dAb = b.abilities ? abOf(b, target) : undefined;
    const accStage = clamp((volOf(b, side).stages.acc ?? 0) - (ignoresEvasion(aAb) ? 0 : (volOf(b, defSide).stages.eva ?? 0)), -6, 6);
    const abAcc = b.abilities ? accuracyMultOf(aAb, false) * evasionMultOf(dAb, battleWeather(b), volOf(b, defSide).confused > 0) : 1;
    if (!sureHit(aAb, dAb) && b.rng() * 100 >= statusAccuracyCap(dAb, move.accuracy) * accuracyMult(accStage) * abAcc) {
      ev.push(soft('battle.failed'), { t: 'fx', kind: 'miss' });
      return false;
    }
    const absorb = b.abilities ? (blocksMoveFlag(dAb, move) || blocksMoveId(dAb, move.id) ? ({ kind: 'immune' } as const) : absorbOf(dAb, move.type)) : null;
    if (absorb) {
      applyAbsorb(b, defSide, absorb, ev);
      return false;
    }
    if (move.effect && effectiveness(move.type, getSpecies(target.species).types) === 0) {
      ev.push(soft('battle.notAffect', { who: label(b, defSide) }), { t: 'fx', kind: 'miss' });
      noteUseless(b, side, target.uid, move.id);
      return false;
    }
  }
  let did = false;
  if (move.effect) did = applyStatus(b, defSide, move.effect.status, ev, side) || did;
  if (move.confuse) did = applyConfusion(b, defSide, ev) || did;
  if (move.stages) did = changeStages(b, move.stages.who === 'self' ? side : defSide, move.stages.changes, ev, move.stages.who === 'foe') || did;
  if (!did) {
    ev.push(soft('battle.noEffect'));
    noteUseless(b, side, move.stages?.who === 'self' ? user.uid : target.uid, move.id);
  }
  return false;
}

/** Nombre de un bioma en los textos. */
const biomeRef = (id: string): Ref => ({ k: `biome.${id}.name` as Key });

function gainTrainerXp(state: GameState, amount: number, ev: BattleEvent[]): void {
  const before = trainerLevel(state.player.xp);
  state.player.xp += amount;
  const after = trainerLevel(state.player.xp);
  if (after > before) {
    ev.push(msg('battle.trainerLevel', { level: after }), { t: 'fx', kind: 'levelup' });
    for (const line of claimLevelRewards(state)) ev.push(msg('battle.reward', { line: ref(line) }), { t: 'fx', kind: 'drop' });
    for (const biome of BIOMES) {
      if (biome.unlockLevel > before && biome.unlockLevel <= after && !state.player.unlocked.includes(biome.id)) {
        const st = unlockStatus(state, biome);
        if (st.needsBadgeFrom) ev.push(msg('battle.unlock.needBadge', { biome: biomeRef(biome.id), gym: biomeRef(st.needsBadgeFrom.id) }));
        else ev.push(msg(biome.gym ? 'battle.unlock.biome' : 'battle.unlock.route', { biome: biomeRef(biome.id) }));
      }
    }
  }
}

/**
 * Monedas que se pierden al caer derrotado: un 20 % (con un mínimo de 100 y un tope según el nivel) y nada si
 * llevas muy pocas. Un gimnasio resta la mitad. Así debilitar a todo el equipo sale más caro que cuidarlo.
 */
export function defeatPenalty(money: number, level: number, gym: boolean): number {
  if (money < 150) return 0;
  const cap = 200 + 60 * level;
  const lost = Math.max(Math.min(Math.floor(money * 0.2), cap), Math.min(100, Math.floor(money / 2)));
  return gym ? Math.floor(lost / 2) : lost;
}

/** ¿Ya se ha capturado el legendario que se despierta con este objeto clave? */
function keyItemSpent(state: GameState, itemId: string): boolean {
  return LEGENDS.some((l) => l.key === itemId && state.dex.caught.includes(l.id));
}

function rollDrops(b: Battle, fallen: Creature, ev: BattleEvent[]): void {
  if (b.alpha && b.alphaItem && ITEMS[b.alphaItem]) {
    // el alfa suelta siempre su objeto (si lo captura el jugador, se queda puesto)
    addItem(b.state, b.alphaItem, 1);
    ev.push(msg('battle.drop', { name: { sp: fallen.species }, item: { it: b.alphaItem } }), { t: 'fx', kind: 'drop' });
  }
  if (b.legendary || b.gymBiome || b.league !== undefined || b.tower !== undefined || b.friendly || b.boss) return; // el guardián solo da su premio
  const types = getSpecies(fallen.species).types;
  const biome = currentBiome(b.state).id;
  const name = { sp: fallen.species };
  for (const d of DROPS) {
    const item = ITEMS[d.item];
    if (!item) continue;
    if (d.biome && d.biome !== biome) continue;
    if (d.types && !d.types.some((t) => types.includes(t))) continue;
    if (d.minBadges && b.state.player.badges.length < d.minBadges) continue;
    if (d.minCaught && b.state.dex.caught.length < d.minCaught) continue;
    if (item.kind === 'key' && (countOf(b.state, item.id) > 0 || keyItemSpent(b.state, item.id))) continue;
    if (b.rng() >= d.chance) continue;
    addItem(b.state, item.id, 1);
    ev.push(
      msg(item.kind === 'key' ? 'battle.drop.key' : 'battle.drop', { name, item: { it: item.id } }),
      { t: 'fx', kind: 'drop' },
    );
  }
}

function endBattle(b: Battle, result: BattleResult, ev: BattleEvent[]): void {
  b.phase = 'ended';
  b.result = result;
  const s = b.state;
  // Veneno, quemadura y parálisis siguen tras el combate (hay que curarlos); sueño y congelación no; los PP gastados tampoco se recuperan solos.
  for (const c of s.team) {
    if (isFainted(c)) clearStatus(c);
    else clearTemporary(c);
  }
  if (b.friendly) {
    // duelo amistoso: sin premios ni castigos (el equipo vuelve curado, también si pierdes)
    if (result === 'lose') healTeam(s);
    if (result === 'win') ev.push({ t: 'fx', kind: 'victory' });
    if (result !== 'flee') ev.push(msg(result === 'win' ? 'battle.friendly.won' : 'battle.friendly.lost'));
  } else if (result === 'win') {
    const totalLevels = b.enemies.reduce((n, c) => n + c.level, 0);
    const repeatRun = b.league !== undefined && (s.league?.clears ?? 0) > 0;
    // Torre: el premio ordinario de un piso es el suyo (solo la primera vez que se supera); no hay el dinero de un combate normal ni victoria contada al repetir
    const tw = b.tower !== undefined ? winFloor(s) : null;
    const money = tw || b.challenge || b.boss ? 0 : Math.floor(totalLevels * (b.kind === 'wild' ? 8 * (b.alpha ? ALPHA.moneyMult : 1) : 18) * (b.rematch ? REMATCH_MONEY : repeatRun ? LEAGUE_REPEAT_MONEY : 1));
    s.player.money += money;
    if (!b.challenge && !b.boss && (!tw || tw.first)) s.player.wins += 1;
    if (b.kind === 'trainer' && !tw && !b.challenge && !b.boss) noteQuest(s, { t: 'win', biome: b.league !== undefined ? undefined : (b.gymBiome ?? currentBiome(s).id), gym: !!b.gymBiome });
    ev.push({ t: 'fx', kind: 'victory' });
    if (!tw && !b.challenge && !b.boss) ev.push(msg('battle.won.money', { money }));
    const gym = b.gymBiome ? ALL_BIOMES.find((x) => x.id === b.gymBiome) : undefined;
    if (gym) {
      for (const c of s.team) restorePp(c); // un gimnasio vencido deja al equipo con los PP completos
      if (b.rematch) {
        awardRematch(s, gym.id, ev);
        gainTrainerXp(s, 60, ev);
      } else {
        awardBadge(s, gym.id, ev);
        gainTrainerXp(s, 150, ev);
      }
    } else if (b.challenge) {
      awardChallenge(s, b.challenge, ev); // el Desafío no toca la Liga normal ni da experiencia de entrenador
    } else if (b.league !== undefined) {
      awardLeague(s, b.league, ev);
      gainTrainerXp(s, 100, ev);
    } else if (tw) {
      ev.push(...towerEvents(tw)); // sin experiencia de entrenador: la Torre no es un atajo para subir de nivel
    } else if (b.boss) {
      // el premio del guardián se cobra al final (también si lo captura); no cuenta como entrenador de la zona ni da experiencia de entrenador
    } else {
      if (b.kind === 'trainer') progressOf(s, currentBiome(s).id).wins += 1;
      gainTrainerXp(s, b.kind === 'wild' ? 12 : 30, ev);
    }
  } else if (result === 'lose') {
    // El equipo NO se cura aquí: la interfaz lanza el minijuego de revivir (o se cura al volver a abrir).
    let lost = b.tower !== undefined ? 0 : defeatPenalty(s.player.money, trainerLevel(s.player.xp), !!b.gymBiome || b.league !== undefined);
    const back = b.tower !== undefined ? loseFloor(s) : 0; // en la Torre no se pierde dinero: se vuelve al último punto de control
    if (b.challenge) {
      lost = 0; // el Desafío es opcional: perder termina el intento sin costar dinero y la Liga normal no se toca
      loseChallenge(s, b.challenge, ev);
    } else if (b.league !== undefined) {
      lost = Math.floor(lost / 2); // en la Liga la derrota duele menos, pero la racha vuelve a empezar
      if (s.league) s.league.stage = 0;
    }
    s.player.money -= lost;
    ev.push({ t: 'fx', kind: 'defeat' }, msg('battle.lose.all'));
    if (b.tower !== undefined) ev.push(msg('battle.tower.lost', { floor: back }));
    else if (!b.challenge) ev.push(lost > 0 ? msg('battle.lose.money', { money: lost }) : msg('battle.lose.noMoney'));
  }
  if (b.boss && (result === 'win' || result === 'caught')) bossEvents(claimBossReward(s, b.boss.zone), ev);
  if (result === 'win' && b.abilities && !b.friendly && b.tower === undefined && b.league === undefined && !b.boss) pickupFinds(b, ev); // el guardián solo da su premio
  if (result !== 'lose' && b.tower === undefined && !b.friendly) runEvolutions(b, ev); // y en la Torre tampoco hay evolución por nivel
  ev.push({ t: 'end', result });
}

/**
 * Recogida y Recogemiel (adaptadas): tras ganar un combate salvaje o contra un entrenador (no en la Torre, la Liga ni los duelos amistosos), cada criatura viva del equipo con una de
 * ellas tiene su oportunidad de encontrar una Poción; como mucho una por combate. Solo toca la mochila (como un premio de combate), nunca la criatura.
 */
function pickupFinds(b: Battle, ev: BattleEvent[]): void {
  if (!PICKUP_ENABLED || !ITEMS[PICKUP_ITEM]) return;
  for (const c of b.state.team) {
    if (isFainted(c)) continue;
    const id = abOf(b, c);
    const p = id ? PICKUP_CHANCE[id] : undefined;
    if (!id || !p || b.rng() >= p) continue;
    addItem(b.state, PICKUP_ITEM, 1);
    ev.push(msg('battle.ability.pickup', { who: { sp: c.species }, ability: { ab: id }, item: { it: PICKUP_ITEM } }));
    return;
  }
}

/** Avisos del premio del guardián: dinero, objeto (solo la primera vez) y, si se repite, que no hay objeto. */
function bossEvents(r: BossReward, ev: BattleEvent[]): void {
  ev.push(msg(r.first ? 'battle.boss.reward' : 'battle.boss.repeat', { money: r.money }));
  if (r.item) ev.push(msg('battle.receive', { qty: r.item.qty, item: { it: r.item.id } }));
}

/** Avisos de un piso superado: premio (solo la primera vez), objetos, punto de control y hito. */
function towerEvents(tw: ReturnType<typeof winFloor>): BattleEvent[] {
  const out: BattleEvent[] = [msg('battle.tower.cleared', { floor: tw.cleared })];
  if (!tw.first) out.push(msg('battle.tower.repeat'));
  else {
    out.push(msg('battle.tower.reward', { money: tw.reward.money }));
    for (const [id, n] of Object.entries(tw.reward.items)) out.push(msg('battle.tower.item', { item: { it: id }, n }));
  }
  if (tw.milestone) {
    out.push(msg('battle.tower.milestone', { floor: tw.milestone.floor, money: tw.milestone.reward.money }), { t: 'fx', kind: 'badge' });
    for (const [id, n] of Object.entries(tw.milestone.reward.items)) out.push(msg('battle.tower.item', { item: { it: id }, n }));
  }
  if (tw.checkpoint) out.push(msg('battle.tower.checkpoint', { floor: tw.cleared }));
  return out;
}

/** Victoria contra un miembro de la Liga: avanza la racha; al vencer al Campeón te coronas y entras en el Salón de la Fama. */
function awardLeague(s: GameState, stage: number, ev: BattleEvent[]): void {
  const m = LEAGUE[stage];
  if (!m) return;
  const l = (s.league ??= emptyLeague());
  if (stage >= l.paid) {
    l.paid = stage + 1;
    s.player.money += m.reward.money;
    ev.push(msg('battle.pays', { name: m.name, money: m.reward.money }));
    for (const [id, qty] of Object.entries(m.reward.items)) {
      if (!ITEMS[id]) continue;
      addItem(s, id, qty);
      ev.push(msg('battle.receive', { qty, item: { it: id } }));
    }
  }
  if (stage < LEAGUE_SIZE - 1) {
    l.stage = stage + 1;
    const left = LEAGUE_SIZE - 1 - stage;
    ev.push(msg(left === 1 ? 'battle.league.beaten.one' : 'battle.league.beaten.other', { name: m.name, n: left }));
    return;
  }
  l.stage = 0;
  l.clears += 1;
  l.hall = [...l.hall, { n: l.clears, at: Date.now(), team: s.team.map((c) => (c.shiny ? { species: c.species, level: c.level, shiny: true, nick: c.nick } : { species: c.species, level: c.level, nick: c.nick })) }].slice(-HALL_MAX);
  ev.push({ t: 'fx', kind: 'badge' }, (l.clears === 1 ? msg('battle.league.champion') : msg('battle.league.again', { n: l.clears })));
}

/** Premio de una revancha: parte del dinero del líder y solo el primer objeto de su recompensa; sin medalla. */
function awardRematch(s: GameState, biomeId: string, ev: BattleEvent[]): void {
  const g = ALL_BIOMES.find((x) => x.id === biomeId)?.gym;
  if (!g) return;
  const p = progressOf(s, biomeId);
  p.rematches = Math.min(MAX_REMATCHES, (p.rematches ?? 0) + 1);
  const money = Math.floor(g.reward.money * REMATCH_MONEY);
  s.player.money += money;
  ev.push(msg('battle.rematch.won', { name: g.leader, money }));
  const first = Object.keys(g.reward.items).find((id) => ITEMS[id]);
  if (first) {
    addItem(s, first, 1);
    ev.push(msg('battle.receive', { qty: 1, item: { it: first } }));
  }
}

function awardBadge(s: GameState, biomeId: string, ev: BattleEvent[]): void {
  const biome = ALL_BIOMES.find((x) => x.id === biomeId);
  if (!biome || s.player.badges.includes(biomeId)) return;
  const g = biome.gym;
  if (!g) return;
  s.player.badges.push(biomeId);
  s.player.money += g.reward.money;
  ev.push(msg('battle.badge', { badge: { k: `gym.${biomeId}.badge` as Key } }), { t: 'fx', kind: 'badge' }, msg('battle.pays', { name: g.leader, money: g.reward.money }));
  // la medalla puede abrir el siguiente bioma con gimnasio si ya tenías el nivel
  for (const next of BIOMES) {
    if (requiredGymBefore(next)?.id !== biomeId || trainerLevel(s.player.xp) < next.unlockLevel) continue;
    ev.push(msg(next.gym ? 'battle.unlock.biome' : 'battle.unlock.route', { biome: biomeRef(next.id) }));
  }
  for (const [id, qty] of Object.entries(g.reward.items)) {
    if (!ITEMS[id]) continue;
    addItem(s, id, qty);
    ev.push(msg('battle.receive', { qty, item: { it: id } }));
  }
}

/** Gestiona la derrota de una criatura. Devuelve true si el turno debe cortarse. */
function resolveFaint(b: Battle, side: Side, ev: BattleEvent[]): boolean {
  clearStatus(activeOf(b, side)); // una criatura debilitada pierde su estado
  ev.push({ t: 'anim', side, kind: 'faint' }, msg('battle.fainted', { who: label(b, side) }));

  if (side === 'player') {
    if (hasAlive(b.state.team)) {
      b.phase = 'forceSwitch';
      ev.push(msg('battle.chooseNext'));
    } else {
      endBattle(b, 'lose', ev);
    }
    return true;
  }

  // Cae el rival: experiencia para la criatura activa (en la Torre nadie gana experiencia).
  const fallen = activeEnemy(b);
  if (b.tower === undefined && !b.friendly) awardExp(b, fallen, ev);
  rollDrops(b, fallen, ev);

  const next = pickNextEnemy(b);
  if (next >= 0) {
    const p = activePlayer(b);
    const canShift = b.kind === 'trainer' && !isFainted(p) && b.state.team.some((c, i) => i !== b.activeIdx && !isFainted(c));
    if (canShift) {
      // Como en los juegos clásicos: antes de que salga el siguiente rival, puedes cambiar de criatura sin perder turno.
      b.phase = 'shift';
      b.nextEnemy = next;
      ev.push(msg('battle.willSend', { trainer: trainerOf(b), name: { sp: b.enemies[next].species } }));
      return true;
    }
    sendNextEnemy(b, next, ev);
    return true;
  }
  endBattle(b, 'win', ev);
  return true;
}

function sendNextEnemy(b: Battle, next: number, ev: BattleEvent[]): void {
  b.enemyIdx = next;
  const e = activeEnemy(b);
  markSeen(b.state, e.species);
  ev.push(msg('battle.sendOut', { trainer: trainerOf(b), name: { sp: e.species } }), { t: 'swap', side: 'enemy', view: viewOf(e) });
  if (b.boss && next === b.enemies.length - 1) ev.push(msg('battle.boss.phase2', { name: { sp: e.species } }));
  onEntry(b, 'enemy', ev);
}

/** Experiencia por vencer (o capturar) a `fallen`: la gana la criatura activa y, con Repartir Experiencia, el resto. */
function awardExp(b: Battle, fallen: Creature, ev: BattleEvent[]): void {
  const p = activePlayer(b);
  if (isFainted(p)) return;
  const base = getSpecies(fallen.species).baseExp;
  const raw = ((base * fallen.level) / 5) * (b.kind === 'trainer' ? 1.5 : 1);
  const gain = Math.max(1, Math.floor(raw * expFactor(p.level, fallen.level)));
  const pname = { sp: p.species };
  const res = addExp(p, gain);
  ev.push(msg('battle.exp', { name: pname, exp: gain }), { t: 'refresh', side: 'player', view: viewOf(p) });
  for (const lv of res.levels) ev.push(msg('battle.levelUp', { name: pname, level: lv }), { t: 'fx', kind: 'levelup' });
  for (const l of res.learned) ev.push(msg('battle.learned', { name: pname, move: { mv: l.move } }));
  for (const m of res.pending) ev.push(msg('battle.wantsLearn', { name: pname, move: { mv: m } }));
  if (res.pending.length) ev.push({ t: 'learn', uid: p.uid, species: p.species });
  if (res.levels.length) ev.push({ t: 'refresh', side: 'player', view: viewOf(p) });
  queueEvolution(b, p);
  shareExp(b, p, raw, fallen.level, ev);
}

/** Apunta a la criatura para evolucionar al acabar el combate (sin avisar durante la pelea). */
function queueEvolution(b: Battle, c: Creature): void {
  if (levelEvolution(c) && !b.evoQueue.includes(c.uid)) b.evoQueue.push(c.uid);
}

/** Repartir Experiencia: el resto del equipo, si está en pie, gana la mitad. */
function shareExp(b: Battle, active: Creature, raw: number, enemyLevel: number, ev: BattleEvent[]): void {
  const s = b.state;
  if (!s.player.expShare || countOf(s, 'repartir_exp') <= 0) return;
  const others = s.team.filter((c) => c !== active && !isFainted(c));
  if (others.length === 0) return;
  const halfFor = (c: Creature): number => Math.max(1, Math.floor((raw / 2) * expFactor(c.level, enemyLevel)));
  ev.push(msg('battle.expShare'));
  for (const c of others) {
    const name = { sp: c.species };
    const res = addExp(c, halfFor(c));
    for (const lv of res.levels) ev.push(soft('battle.levelUp', { name, level: lv }), { t: 'fx', kind: 'levelup' });
    for (const l of res.learned) ev.push(soft('battle.learnedSoft', { name, move: { mv: l.move } }));
    for (const m of res.pending) ev.push(soft('battle.wantsLearnSoft', { name, move: { mv: m } }));
    queueEvolution(b, c);
  }
}

/**
 * Al acabar el combate evolucionan, una a una y por orden de llegada al nivel, las criaturas que les toca
 * (también las que se quedaron sin evolucionar en un combate perdido).
 */
function runEvolutions(b: Battle, ev: BattleEvent[]): void {
  const team = b.state.team;
  const order = b.evoQueue.map((uid) => team.find((c) => c.uid === uid)).filter((c): c is Creature => !!c);
  for (const c of team) if (!order.includes(c) && levelEvolution(c)) order.push(c);
  b.evoQueue = [];
  for (const c of order) {
    for (let i = 0; i < 3; i++) {
      const evo = levelEvolution(c);
      if (!evo) break;
      const from = c.species;
      const fromName = { sp: from };
      ev.push(msg('battle.evo.start', { name: fromName }));
      evolveTo(c, evo.to);
      const toName = { sp: c.species };
      ev.push({ t: 'evolve', side: 'player', from, view: viewOf(c) }, msg('battle.evo.done', { from: fromName, to: toName }));
      if (markCaught(b.state, c.species)) ev.push(msg('battle.dex.registered', { name: toName }));
      registerShiny(b.state, c);
      ev.push(...grantEvents(b));
    }
  }
}

/** Avisos de lo que se gana por la Pokédex (el Amuleto Iris al llegar a 100 especies). */
function grantEvents(b: Battle): BattleEvent[] {
  return grantMilestones(b.state, b.features).map((m) => msg(m.key, m.params));
}

// ---------------------------------------------------------------- acciones

export function chooseMove(b: Battle, moveIdx: number): BattleEvent[] {
  if (b.phase !== 'choose') return [];
  const player = activePlayer(b);
  // -1 = Forcejeo: solo cuando no queda ningún PP.
  const struggling = moveIdx < 0;
  if (struggling && !(noPpLeft(player) || mustStruggle(b))) return [msg('battle.ppLeft')];
  const moveId = struggling ? STRUGGLE : player.moves[moveIdx];
  if (!moveId || !MOVES[moveId]) return [msg('battle.noMove')];
  if (!struggling && ppOf(player, moveIdx) <= 0) return [msg('battle.noPp')];
  if (!struggling && moveBlocked(b, 'player', moveId)) return [msg('battle.moveDisabled', { move: { mv: moveId } })];

  const ev: BattleEvent[] = [];
  const playerUid = player.uid;
  runTurn(
    b,
    [
      playerAct(b, movePriority(b, 'player', MOVES[moveId]), (e) => {
        const p = activePlayer(b);
        if (p.uid !== playerUid || isFainted(p)) return false;
        return doAttack(b, 'player', moveId, e);
      }),
      enemyAct(b),
    ],
    ev,
  );
  return ev;
}

function doSwitch(b: Battle, idx: number, ev: BattleEvent[], forced: boolean): void {
  const old = activePlayer(b);
  b.activeIdx = idx;
  const now = activePlayer(b);
  if (!forced) ev.push(msg('battle.comeBack', { name: { sp: old.species } }));
  if (!forced) onSwitchOut(b, 'player', old, ev);
  ev.push(msg('battle.go', { name: { sp: now.species } }), { t: 'swap', side: 'player', view: viewOf(now) });
  onEntry(b, 'player', ev);
}

export function switchTo(b: Battle, idx: number): BattleEvent[] {
  const target = b.state.team[idx];
  if (b.phase === 'ended' || b.phase === 'shift') return [];
  if (!target || isFainted(target) || idx === b.activeIdx) {
    return [msg('battle.cantChoose')];
  }
  const ev: BattleEvent[] = [];
  if (b.phase === 'forceSwitch') {
    doSwitch(b, idx, ev, true);
    b.phase = 'choose';
    return ev;
  }
  const trap = trappedBy(b, 'player');
  if (trap) {
    showAbility(b, 'enemy', trap, ev, 'battle.ability.trapped'); // atrapado: no se puede cambiar a voluntad y no se gasta el turno
    return ev;
  }
  runTurn(
    b,
    [
      playerAct(b, 6, (e) => {
        doSwitch(b, idx, e, false);
        return false;
      }),
      enemyAct(b),
    ],
    ev,
  );
  return ev;
}

/**
 * Respuesta a «¿quieres cambiar?» (fase `shift`): `idx` = criatura que sale, o null para seguir con la misma.
 * No consume turno: a continuación sale el rival y le toca elegir al jugador.
 */
export function answerShift(b: Battle, idx: number | null): BattleEvent[] {
  if (b.phase !== 'shift' || b.nextEnemy === undefined) return [];
  const ev: BattleEvent[] = [];
  if (idx !== null) {
    const target = b.state.team[idx];
    if (!target || isFainted(target) || idx === b.activeIdx) return [msg('battle.cantChoose')];
    doSwitch(b, idx, ev, false);
  }
  const next = b.nextEnemy;
  b.nextEnemy = undefined;
  b.phase = 'choose';
  sendNextEnemy(b, next, ev);
  return ev;
}

/** Habilidad rival que mantiene atrapada a la criatura activa de `side` (Trampa Arena, Sombra Trampa, Imán), o undefined. */
function trappedBy(b: Battle, side: Side): string | undefined {
  if (!b.abilities) return undefined;
  const foeAb = abOf(b, activeOf(b, other(side)));
  const me = activeOf(b, side);
  return foeAb && trapsFoe(foeAb, getSpecies(me.species).types, abOf(b, me)) ? foeAb : undefined;
}

export function flee(b: Battle): BattleEvent[] {
  if (b.phase !== 'choose') return [];
  if (b.kind === 'trainer') return [msg('battle.noFleeTrainer')];
  const trap = trappedBy(b, 'player');
  if (trap) {
    const ev: BattleEvent[] = [];
    showAbility(b, 'enemy', trap, ev, 'battle.ability.trapped'); // no se gasta el turno
    return ev;
  }
  const ev: BattleEvent[] = [];
  runTurn(
    b,
    [
      playerAct(b, 6, (e) => {
        b.fleeAttempts += 1;
        const p = effSpeed(b, 'player');
        const en = Math.max(1, effSpeed(b, 'enemy'));
        const f = Math.floor((p * 128) / en) + 30 * b.fleeAttempts;
        const runAway = b.abilities && alwaysFlees(abOf(b, activePlayer(b)));
        if (runAway) showAbility(b, 'player', abOf(b, activePlayer(b))!, e);
        if (runAway || f > 255 || b.rng() * 256 < f) {
          e.push(msg('battle.fled'));
          endBattle(b, 'flee', e);
          return true;
        }
        e.push(msg('battle.fleeFail'));
        return false;
      }),
      enemyAct(b),
    ],
    ev,
  );
  return ev;
}

/** Probabilidad de que cada una de las 4 sacudidas salga bien (fórmula clásica). */
export function shakeProbability(c: Creature, ballMult: number, resist = 1): number {
  const max = maxHpOf(c);
  const rate = getSpecies(c.species).catchRate;
  const statusBonus = c.status === 'slp' || c.status === 'frz' ? 2 : c.status ? 1.5 : 1;
  const res = ballMult >= MASTER_BALL_MULT ? 1 : resist; // la Master Ball vence cualquier resistencia
  const a = Math.floor(((3 * max - 2 * c.hp) * rate * ballMult * statusBonus * res) / (3 * max));
  if (a >= 255) return 1;
  const b = Math.floor(1048560 / Math.sqrt(Math.sqrt(16711680 / Math.max(1, a))));
  return b / 65536;
}

function throwBall(b: Battle, itemId: string, ev: BattleEvent[]): boolean {
  const item = ITEMS[itemId];
  const target = activeEnemy(b);
  const name = { sp: target.species };
  consumeItem(b.state, itemId);
  ev.push(msg('battle.ball.throw', { item: { it: itemId } }), { t: 'ball', stage: 'throw', ball: itemId });

  const p = shakeProbability(target, item.ballMult ?? 1, b.alpha ? ALPHA.catchMult : b.boss ? BOSS.catchMult : 1);
  let shakes = 0;
  if (p >= 1) shakes = 4;
  else {
    for (let i = 0; i < 4; i++) {
      if (b.rng() < p) shakes += 1;
      else break;
    }
  }
  const shown = Math.min(shakes, 3);
  if (shown > 0) ev.push({ t: 'ball', stage: 'shake', n: shown });

  if (shakes < 4) {
    ev.push({ t: 'ball', stage: 'break' }, msg(b.alpha || b.boss ? 'battle.ball.resists' : 'battle.ball.escaped', { name }));
    return false;
  }

  const s = b.state;
  clearStatus(target);
  const toTeam = s.team.length < TEAM_SIZE;
  (toTeam ? s.team : s.box).push(target);
  const isNew = markCaught(s, target.species);
  s.player.captures += 1;
  recordShinyCapture(s, target);
  noteQuest(s, { t: 'capture', types: getSpecies(target.species).types });
  const prog = progressOf(s, currentBiome(s).id);
  if (!prog.caught.includes(target.species)) prog.caught.push(target.species);
  ev.push({ t: 'ball', stage: 'caught' }, msg('battle.ball.caught', { name }));
  if (isNew) ev.push(msg('battle.dex.registered', { name }));
  ev.push(...grantEvents(b));
  if (!toTeam) ev.push(msg('battle.ball.toBox', { name }));
  awardExp(b, target, ev);
  gainTrainerXp(s, isNew ? 40 : 10, ev);
  endBattle(b, 'caught', ev);
  return true;
}

/**
 * ¿Se puede lanzar una Ball ahora? ÚNICA regla de las Balls: la usan el motor (`useItem`) y la mochila de la interfaz (`ui/battle.ts`).
 * Salvaje sí; entrenador no; salvo el guardián de una ruta y solo con SU criatura en pie (la última), nunca con los escoltas.
 */
export function canThrowBall(b: Pick<Battle, 'kind' | 'boss' | 'enemyIdx' | 'enemies'>): boolean {
  return b.kind !== 'trainer' || (!!b.boss && b.enemyIdx === b.enemies.length - 1);
}

/** Usa un objeto durante el combate (consume el turno si tiene efecto). */
export function useItem(b: Battle, itemId: string, targetIdx?: number): BattleEvent[] {
  if (b.phase !== 'choose') return [];
  const item = ITEMS[itemId];
  if (!item || countOf(b.state, itemId) <= 0) return [msg('battle.item.none')];

  const ev: BattleEvent[] = [];
  if (b.nz && item.kind === 'revive') return [msg('nz.noRevive')];
  if (item.kind === 'ball') {
    if (!canThrowBall(b)) return [msg(b.boss ? 'battle.boss.noCatch' : 'battle.item.steal')]; // del guardián solo se captura el último
    if (b.nz && !b.nz.catchable) return [msg('nz.noCatch')]; // sin gastar turno ni la Ball
    runTurn(b, [playerAct(b, 6, (e) => throwBall(b, itemId, e)), enemyAct(b)], ev);
    return ev;
  }
  if (item.kind !== 'heal' && item.kind !== 'revive' && item.kind !== 'cure' && item.kind !== 'pp') {
    return [msg('battle.item.cantUse')];
  }

  const target = targetIdx === undefined ? undefined : b.state.team[targetIdx];
  if (!target) return [msg('battle.item.chooseTarget')];
  // Comprueba si tendría efecto sobre una copia, para no gastar el turno en balde.
  const check = applyItemToCreature(item, { ...target, moves: [...target.moves], pp: target.pp ? [...target.pp] : undefined });
  if (!check.ok) return [fromMsg(check.msg)];

  runTurn(
    b,
    [
      playerAct(b, 6, (e) => {
        const res = applyItemToCreature(item, target);
        consumeItem(b.state, itemId);
        noteQuest(b.state, { t: 'item' });
        e.push(msg('battle.item.used', { item: { it: itemId }, result: ref(res.msg) }), { t: 'fx', kind: 'heal' });
        const view = viewOf(target);
        if (target === activePlayer(b)) {
          e.push({ t: 'hp', side: 'player', hp: view.hp, max: view.max }, { t: 'status', side: 'player', status: target.status ?? null });
        }
        return false;
      }),
      enemyAct(b),
    ],
    ev,
  );
  return ev;
}
