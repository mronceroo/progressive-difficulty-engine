/**
 * Simulador de combates para medir la dificultad (punto 4). No es un test por sí mismo: lo usan
 * `tests/difficulty.sim.test.ts` (comparación con la línea base) y el modo informe (`SIM_REPORT=1`).
 *
 * Qué simula: un jugador «bot» con un equipo de referencia de 6 criaturas al nivel T contra los rivales que genera el
 * juego (salvajes, entrenadores, líderes y Liga), con el motor de combate real y azar con semilla.
 * El bot hace lo mismo que la IA rival de hoy, pero sin azar: elige siempre el ataque con más daño esperado; no cambia
 * de criatura (salvo cuando cae la que lucha), no usa objetos y no huye. Cada combate empieza con el equipo curado,
 * salvo la racha de la Liga, que se juega entera sin curar (como en el juego).
 */
import { ALL_BIOMES, BIOMES, GYM_BIOMES, LEGENDS, MOVES, SPECIES, SPECIES_LIST, speciesPower } from '../../src/core/data';
import { createCreature, getSpecies, isFainted, ppOf } from '../../src/core/creature';
import { activeEnemy, activePlayer, aiRoleFor, answerShift, chooseMove, effectiveness, startBattle, switchTo, type Battle } from '../../src/core/battle';
import type { AiRole, AiRule } from '../../src/core/ai';
import { abilityHasEffect, abilityOf, fxAbilityOf, speciesAbilities } from '../../src/core/abilities';
import { absorbOf } from '../../src/core/ability-effects';
import { buildGymTeam, rollLegendary, rollTrainer, rollWildCreature, teamLevel, zoneLevels } from '../../src/core/world';
import { ISLAND_ID, island } from '../../src/core/island';
import { LEAGUE, buildLeagueTeam, emptyLeague, leagueLevels } from '../../src/core/league';
import { newGame, trainerXpForLevel, MAX_TRAINER_LEVEL } from '../../src/core/state';
import { makeUid, mulberry32, type Rng } from '../../src/core/rng';
import type { Biome, Creature, GameState, LegendaryDef } from '../../src/core/types';
import type { FeatureOverrides } from '../../src/config/features';

/**
 * Líneas evolutivas del equipo de referencia (tipos variados; todas cambian de etapa con el nivel, por nivel o, si es por
 * intercambio, en el nivel que el juego da a esa forma). Cada combate saca 6 al azar (con semilla) para que el resultado no
 * dependa de un único emparejamiento de tipos, y para cada T usa la etapa que corresponde a ese nivel (la más alta cuyo
 * `speciesPower` no pasa de T), no la forma final.
 */
export const REFERENCE_LINES: readonly (readonly number[])[] = [
  [1, 2, 3], // Planta/Veneno
  [4, 5, 6], // Fuego
  [7, 8, 9], // Agua
  [16, 17, 18], // Normal/Volador
  [179, 180, 181], // Eléctrico
  [147, 148, 149], // Dragón
  [66, 67, 68], // Lucha
  [74, 75, 76], // Roca/Tierra
  [63, 64, 65], // Psíquico
  [92, 93, 94], // Fantasma/Veneno
  [280, 281, 282], // Psíquico/Hada
  [304, 305, 306], // Acero/Roca
  [363, 364, 365], // Hielo/Agua
  [443, 444, 445], // Dragón/Tierra
];

/**
 * Líneas del equipo de referencia para las MEDICIONES DE HABILIDADES (`setMatchAbilityShare(true)`): las 14 de siempre cambiando las 6 en las que TODAS las ranuras
 * de todas sus etapas tienen ya una habilidad con efecto (Charizard, Golem, Alakazam, Aggron, Walrein y Garchomp: con ellas el equipo no podía bajar del ≈ 70 % de
 * criaturas con efecto aunque se eligieran los `uid`, frente al ≈ 59 % de la población real) por líneas del mismo tipo con una habilidad sin efecto en alguna ranura.
 * Las demás mediciones (línea base, bandas de la IA, Torre) siguen con `REFERENCE_LINES`: sus referencias (1.000.000 de combates incluidos) no cambian.
 */
export const ABILITY_REFERENCE_LINES: readonly (readonly number[])[] = [
  [1, 2, 3], // Planta/Veneno
  [77, 78], // Fuego (Ponyta; antes la línea de Charmander)
  [7, 8, 9], // Agua
  [16, 17, 18], // Normal/Volador
  [179, 180, 181], // Eléctrico
  [147, 148, 149], // Dragón
  [66, 67, 68], // Lucha
  [524, 525, 526], // Roca (Roggenrola; antes Geodude)
  [96, 97], // Psíquico (Drowzee; antes Abra)
  [92, 93, 94], // Fantasma/Veneno
  [280, 281, 282], // Psíquico/Hada
  [299, 476], // Roca/Acero (Nosepass; antes Aron)
  [220, 221, 473], // Hielo/Tierra (Swinub; antes Spheal)
  [551, 552, 553], // Tierra/Siniestro (Sandile; antes Gible)
];

/** Especie de una línea que corresponde al nivel T. */
export function stageFor(line: readonly number[], level: number): number {
  let id = line[0];
  for (const s of line) if (speciesPower(s) <= level) id = s;
  return id;
}

/**
 * Parte de las criaturas con una habilidad con efecto en la población real del juego: las 721 especies con el mismo peso y las ranuras al 50 % (docs/INFORME_HABILIDADES_OLEADA1.md §2.3:
 * 49,9 % con la oleada 1, 49,0 % en los salvajes). Se calcula con las habilidades que hacen algo HOY, así que sube sola con cada oleada. Las líneas del equipo de referencia
 * tienen más especies con efecto (≈ 70 % con la oleada 1 sin ajuste).
 */
export function realEffectShare(): number {
  const per = SPECIES_LIST.map((s) => s.abilities.filter((a) => abilityHasEffect(a)).length / s.abilities.length);
  return per.reduce((a, b) => a + b, 0) / per.length;
}

/**
 * Auditoría del equipo de referencia de las habilidades (2026-10-12, reducida el 2026-10-13; `docs/INFORME_HABILIDADES_OLEADA2AC.md`): el porcentaje de criaturas que cae en cada
 * habilidad con efecto frente a su parte en las 721 especies (ranuras al 50 %). Con solo 14 líneas TODAS las habilidades del equipo superan a la población (una ranura de una línea
 * ya es ≈ 3,5 % de las criaturas). Solo eligen su otra ranura (misma especie, mismo efecto) las dos con efecto medido ≥ 1 punto en el Alto Mando y el Campeón: Autoestima (≈ 4
 * puntos; 100 %: 5 especies de 721) y Chorro Arena (≈ 1,7; 70 %). Reelegir más (Sin Guardia, Imán, Tumbos, Armadura Frágil, Manto Níveo; efecto individual ≤ 1,7 y de signo mixto)
 * empujaba a otras habilidades vecinas y subía Robustez, Agallas y Ojo Agudo a favor del jugador, así que las demás quedan fuera y la tabla de frecuencias es solo un informe.
 * Se comprueba en `tests/reference-abilities.test.ts`. Con las habilidades apagadas el `uid` no cuenta: las celdas de «hoy» no se mueven.
 */
export const REFERENCE_OVERREPRESENTED: Readonly<Record<string, number>> = {
  moxie: 1,
  sand_stream: 0.7,
};

/** ¿Se ajustan las habilidades del equipo de referencia a la población real? Solo lo piden las mediciones de las habilidades. */
let matchAbilityShare = false;

/** Enciende o apaga el ajuste de `referenceTeam` (por defecto apagado: las demás mediciones y sus referencias no cambian). */
export function setMatchAbilityShare(on: boolean): void {
  matchAbilityShare = on;
}

/**
 * Cambia el `uid` de las criaturas de un equipo para que la parte con una habilidad con efecto sea la real (`REAL_EFFECT_SHARE`) en la medida que lo permitan sus
 * especies: las de una sola ranura (o de dos ranuras iguales de efecto) no pueden elegir; las de dos ranuras mixtas, sí, y se sortean cuáles reciben la que hace algo.
 * Usa un azar propio (de los `uid` del equipo): NO gasta el del simulador, así que sin habilidades el combate sale igual que sin el ajuste (el `uid` no cuenta en el motor).
 */
export function matchAbilities(team: Creature[]): void {
  const r = mulberry32([...team.map((c) => c.uid).join('')].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0, 7));
  const can = (c: Creature, effect: boolean): boolean => speciesAbilities(c.species).some((a) => abilityHasEffect(a) === effect);
  const must = (c: Creature): boolean | null => (can(c, true) && can(c, false) ? null : can(c, true));
  const free = team.filter((c) => must(c) === null);
  const sure = team.filter((c) => must(c) === true).length;
  // objetivo = real × tamaño del equipo, con el redondeo al azar (3,55 → 4 el 55 % de las veces y 3 el 45 %): el promedio es el real, no un salto de un escalón
  const goal = realEffectShare() * team.length;
  const target = Math.floor(goal) + (r() < goal - Math.floor(goal) ? 1 : 0);
  const extra = Math.max(0, Math.min(free.length, target - sure));
  free.sort(() => r() - 0.5);
  free.forEach((c, i) => reroll(c, i < extra, r));
  // Las habilidades que el equipo de referencia lleva MUY por encima de la población (`REFERENCE_OVERREPRESENTED`) eligen su otra ranura: misma especie, mismo efecto
  for (const c of team) {
    const frac = REFERENCE_OVERREPRESENTED[abilityOf(c) ?? ''];
    if (frac !== undefined && r() < frac) rerollTo(c, (id) => REFERENCE_OVERREPRESENTED[id] === undefined, r);
  }
}

/** Cambia el `uid` hasta que la habilidad cumpla `ok` sin cambiar si tiene efecto; si no hay ninguna (la otra ranura no lo tiene), lo deja como estaba. */
function rerollTo(c: Creature, ok: (id: string) => boolean, r: Rng): void {
  const keep = abilityHasEffect(abilityOf(c) ?? '');
  const before = c.uid;
  for (let i = 0; i < 200; i++) {
    c.uid = makeUid(r);
    const id = abilityOf(c) ?? '';
    if (ok(id) && abilityHasEffect(id) === keep) return;
  }
  c.uid = before;
}

/** Busca un `uid` (con el mismo formato que el juego) cuya habilidad tenga o no efecto, según se pida. */
function reroll(c: Creature, effect: boolean, r: Rng): void {
  for (let i = 0; i < 1000; i++) {
    if (abilityHasEffect(abilityOf(c) ?? '') === effect) return;
    c.uid = makeUid(r);
  }
  throw new Error(`no hay uid con efecto=${effect} para la especie ${c.species}`);
}

/** Equipo de referencia al nivel T: 6 líneas distintas al azar, cada una en la etapa de ese nivel. */
export function referenceTeam(level: number, rng: Rng): Creature[] {
  const pool = [...(matchAbilityShare ? ABILITY_REFERENCE_LINES : REFERENCE_LINES)];
  const lines: (readonly number[])[] = [];
  while (lines.length < 6) lines.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  const team = lines.map((line) => createCreature(stageFor(line, level), level, rng));
  if (matchAbilityShare) matchAbilities(team);
  return team;
}

/** Partida mínima para generar rivales y combatir en un bioma con un equipo dado. */
export function simState(biome: Biome, team: Creature[], rng: Rng): GameState {
  const s = newGame('Sim', 1, rng, 0);
  s.team = team;
  s.biome = biome.id;
  s.weather = { kind: 'clear', until: Number.MAX_SAFE_INTEGER };
  s.player.xp = trainerXpForLevel(MAX_TRAINER_LEVEL); // entrenadores con equipos completos (3)
  s.league = emptyLeague();
  return s;
}

/** Puntuación del bot: la misma que la IA rival para los ataques directos (sin el 25 % de azar). */
export function botMove(b: Battle): number {
  const p = activePlayer(b);
  const e = activeEnemy(b);
  const defTypes = getSpecies(e.species).types;
  const ownTypes = getSpecies(p.species).types;
  // con las habilidades encendidas, el bot sabe lo que sabría cualquier jugador (la habilidad del rival): no repite un ataque que le anulan
  const eAb = b.abilities ? fxAbilityOf(e) : undefined;
  let best = -1;
  let bestScore = -1;
  p.moves.forEach((id, i) => {
    if (ppOf(p, i) <= 0) return;
    const m = MOVES[id];
    let score: number;
    if (eAb && absorbOf(eAb, m.type)) score = 0;
    else if (m.category === 'status' || m.power <= 0) score = 0.5; // solo si no hay nada mejor
    else {
      score = m.power * (ownTypes.includes(m.type) ? 1.5 : 1) * effectiveness(m.type, defTypes) * (m.accuracy / 100);
      if (m.hits) score *= (m.hits[0] + m.hits[1]) / 2;
      if (m.firstTurn) score *= 0.3;
      if (m.needsSleep && e.status !== 'slp') score = 0;
    }
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best; // -1 = Forcejeo (sin PP)
}

/**
 * Funciones con las que se juegan los combates de los simuladores. Por defecto, las habilidades APAGADAS: las referencias (línea base, bandas de la IA, Torre) son las de
 * antes de las habilidades y siguen valiendo. Para medirlas, `withSimFeatures({}, …)` las enciende (docs/PLAN_HABILIDADES.md §6).
 */
let simFeatures: FeatureOverrides | undefined = { abilities: false };

/** Ejecuta `run` con otras funciones para todos los combates que no pasen las suyas (p. ej. `{}` = todo encendido, habilidades incluidas). */
export function withSimFeatures<T>(features: FeatureOverrides | undefined, run: () => T): T {
  const before = simFeatures;
  simFeatures = features;
  try {
    return run();
  } finally {
    simFeatures = before;
  }
}

/** Regla de IA con la que se juegan los combates mientras dura `withAi` (null = la del juego, `LIVE_AI`). */
let aiOverride: ((role: AiRole) => AiRule) | null = null;

/** Ejecuta `run` con una IA concreta para cada rol (el informe de la IA mide cada variante con ella). */
export function withAi<T>(rules: (role: AiRole) => AiRule, run: () => T): T {
  const before = aiOverride;
  aiOverride = rules;
  try {
    return run();
  } finally {
    aiOverride = before;
  }
}

/** Juega un combate hasta el final. Devuelve si gana el jugador y cuántos turnos duró. */
export function playBattle(state: GameState, enemies: Creature[], kind: 'wild' | 'trainer', rng: Rng, opts: Parameters<typeof startBattle>[5] = {}): { win: boolean; turns: number } {
  const withFeatures = opts.features === undefined ? { ...opts, features: simFeatures } : opts;
  const withRule = aiOverride && opts.ai === undefined ? { ...withFeatures, ai: aiOverride(aiRoleFor(kind, withFeatures)) } : withFeatures;
  const { battle: b } = startBattle(state, enemies, kind, rng, 'Sim', withRule);
  for (let guard = 0; guard < 600 && b.phase !== 'ended'; guard++) {
    if (b.phase === 'choose') chooseMove(b, botMove(b));
    else if (b.phase === 'forceSwitch') switchTo(b, state.team.findIndex((c) => !isFainted(c)));
    else if (b.phase === 'shift') answerShift(b, null);
  }
  return { win: b.result === 'win', turns: b.turns };
}

export type Role = 'salvaje' | 'entrenador' | 'lider' | 'liga' | 'legendario';

export interface Cell {
  role: Role;
  /** Bioma (o miembro de la Liga) del que sale el rival. */
  zone: string;
  /** Nivel del equipo de referencia. */
  T: number;
  n: number;
  wins: number;
  /** Tasa de victorias del jugador, en puntos (0–100). */
  rate: number;
  /** Nivel medio de los rivales generados (para ver cuánto suben). */
  rivalLevel: number;
  /** Turnos medios por combate (con una cifra decimal). */
  turns: number;
}

/** Semilla estable por celda: misma celda → mismos combates. */
function seedOf(...parts: (string | number)[]): number {
  let h = 2166136261;
  for (const ch of parts.join('|')) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h;
}

function cell(role: Role, zone: string, T: number, n: number, one: (rng: Rng) => { win: boolean; turns: number; levels: number[] }): Cell {
  const rng = mulberry32(seedOf(role, zone, T));
  let wins = 0;
  let lv = 0;
  let count = 0;
  let turns = 0;
  for (let i = 0; i < n; i++) {
    const r = one(rng);
    if (r.win) wins++;
    turns += r.turns;
    lv += r.levels.reduce((a, x) => a + x, 0);
    count += r.levels.length;
  }
  return { role, zone, T, n, wins, rate: Math.round((wins * 1000) / n) / 10, rivalLevel: Math.round((lv * 10) / Math.max(1, count)) / 10, turns: Math.round((turns * 10) / n) / 10 };
}

const levels = (cs: Creature[]): number[] => cs.map((c) => c.level);

export function wildCell(biome: Biome, T: number, n: number): Cell {
  return cell('salvaje', biome.id, T, n, (rng) => {
    const s = simState(biome, referenceTeam(T, rng), rng);
    const enemy = rollWildCreature(s, rng);
    return { ...playBattle(s, [enemy], 'wild', rng), levels: [enemy.level] };
  });
}

export function trainerCell(biome: Biome, T: number, n: number): Cell {
  return cell('entrenador', biome.id, T, n, (rng) => {
    const s = simState(biome, referenceTeam(T, rng), rng);
    const tr = rollTrainer(s, rng);
    return { ...playBattle(s, tr.enemies, 'trainer', rng), levels: levels(tr.enemies) };
  });
}

export function leaderCell(biome: Biome, T: number, n: number): Cell {
  return cell('lider', biome.id, T, n, (rng) => {
    const s = simState(biome, referenceTeam(T, rng), rng);
    const enemies = buildGymTeam(biome, rng, { teamLevel: teamLevel(s.team), rematch: 0 });
    return { ...playBattle(s, enemies, 'trainer', rng, { gymBiome: biome.id }), levels: levels(enemies) };
  });
}

const LEAGUE_HOME = BIOMES[BIOMES.length - 1];

export function leagueCell(stage: number, T: number, n: number): Cell {
  return cell('liga', LEAGUE[stage].id, T, n, (rng) => {
    const s = simState(LEAGUE_HOME, referenceTeam(T, rng), rng);
    const enemies = buildLeagueTeam(stage, 0, rng, teamLevel(s.team), simFeatures?.abilities !== false);
    return { ...playBattle(s, enemies, 'trainer', rng, { league: stage }), levels: levels(enemies) };
  });
}

/**
 * Un legendario con la regla real del juego (`rollLegendary`): el estado cumple justo sus requisitos (su objeto clave, su clima,
 * medallas, capturas y las especies que pide) y el azar de aparición se fuerza; el resto del combate usa la semilla.
 */
export function legendCell(l: LegendaryDef, T: number, n: number): Cell {
  return cell('legendario', String(l.id), T, n, (rng) => {
    const biome = ALL_BIOMES.find((b) => b.id === l.biome)!;
    const s = simState(biome, referenceTeam(T, rng), rng);
    s.bag[l.key] = 1;
    if (l.weather) s.weather = { kind: l.weather, until: Number.MAX_SAFE_INTEGER };
    s.player.badges = Array.from({ length: l.minBadges ?? 0 }, (_, i) => `medalla${i}`);
    const caught = new Set<number>(l.needs ?? []);
    for (let id = 1; caught.size < (l.minCaught ?? 0) + (l.needs?.length ?? 0) + 1 && id < 722; id++) if (id !== l.id) caught.add(id);
    s.dex.caught = [...caught];
    let first = true;
    const found = rollLegendary(s, () => (first ? ((first = false), 0) : rng()));
    if (!found) throw new Error(`el legendario ${l.id} no aparece con sus requisitos cumplidos`);
    return { ...playBattle(s, [found.enemy], 'wild', rng, { legendary: true }), levels: [found.enemy.level] };
  });
}

// ------------------------------------------------------------------ escenarios

/** Nivel del equipo «al nivel de la zona»: el techo de su rango de salvajes; ante un líder, la media de su equipo. */
export const zoneT = (b: Biome): number => zoneLevels(b)[1];
export const leaderT = (b: Biome): number => Math.round(b.gym!.team.reduce((n, t) => n + t.level, 0) / b.gym!.team.length);
/** Nivel del equipo ante un miembro de la Liga: la media de los niveles de diseño de su equipo (como con los líderes). */
export const leagueT = (stage: number): number => Math.round(leagueLevels(stage, 0).reduce((n, l) => n + l, 0) / 6);

/** Zonas con salvajes: las 27 del mapa y la Isla Eevee (que tiene su propia regla). */
export const ZONES: readonly Biome[] = [...BIOMES, island()];
/** Zonas con entrenadores sueltos. */
export const TRAINER_ZONES = ZONES.filter((b) => b.trainerClasses.length > 0);
/** Zonas con líder: los 14 gimnasios del mapa y el de la isla. */
export const GYM_ZONES: readonly Biome[] = [...GYM_BIOMES.filter((b) => b.id !== ISLAND_ID), island()];

/** Combates por celda: ≥ 500 donde se compara la tasa de victoria (con 200 el ruido típico es de unos 3,5 puntos). */
/** `SIM_SCALE` multiplica los combates por celda (el informe de la IA usa más para ver diferencias pequeñas); por defecto, ×1. */
const SCALE = Math.max(1, Number(process.env.SIM_SCALE ?? '1') || 1);
export const N_BIG = 500 * SCALE;
export const N_SMALL = 200 * SCALE;
/** Combates por celda en los barridos de T (solo se comprueban bandas absolutas). */
export const N_SWEEP = 100 * SCALE;
/** Cuántos niveles por delante de la zona se juega el escenario «por delante». */
export const AHEAD = 10;

/** Escenario «al nivel de la zona» (T de partida de cada rol), que se compara con la línea base. */
export function zoneScenario(): Cell[] {
  const out: Cell[] = [];
  for (const b of ZONES) out.push(wildCell(b, zoneT(b), N_SMALL));
  for (const b of TRAINER_ZONES) out.push(trainerCell(b, zoneT(b), N_SMALL));
  for (const b of GYM_ZONES) out.push(leaderCell(b, leaderT(b), N_BIG));
  for (let stage = 0; stage < LEAGUE.length; stage++) out.push(leagueCell(stage, leagueT(stage), N_BIG));
  for (const l of LEGENDS) out.push(legendCell(l, l.level, N_BIG));
  return out;
}

/** Escenario «por delante»: el mismo, con el equipo `AHEAD` niveles más alto. */
export function aheadScenario(): Cell[] {
  const out: Cell[] = [];
  for (const b of GYM_ZONES) out.push(leaderCell(b, leaderT(b) + AHEAD, N_BIG));
  for (let stage = 0; stage < LEAGUE.length; stage++) out.push(leagueCell(stage, leagueT(stage) + AHEAD, N_BIG));
  for (const l of LEGENDS) out.push(legendCell(l, l.level + AHEAD, N_BIG));
  return out;
}

/** Equipos más altos que la zona (T ≥ nivel de la zona) para las bandas absolutas de salvajes y entrenadores. */
export const SWEEP_AHEAD = [AHEAD, 25, 40, 60];
export function sweepScenario(): Cell[] {
  const out: Cell[] = [];
  const at = (b: Biome, d: number) => Math.min(98, zoneT(b) + d);
  for (const b of ZONES) for (const d of SWEEP_AHEAD) if (at(b, d) > zoneT(b)) out.push(wildCell(b, at(b, d), N_SWEEP));
  for (const b of TRAINER_ZONES) for (const d of SWEEP_AHEAD) if (at(b, d) > zoneT(b)) out.push(trainerCell(b, at(b, d), N_SWEEP));
  return out;
}

/** Equipos de nivel alto (solo informe): cómo se comportan los rivales por encima del 60, donde la línea base no llega. */
export const HIGH_T = [60, 80, 98];
export function highScenario(): Cell[] {
  const out: Cell[] = [];
  const pick = (ids: string[]) => ZONES.filter((b) => ids.includes(b.id));
  for (const b of pick(['pradera', 'bosque', 'volcan', 'desierto', 'cielo', 'abismo', 'isla']))
    for (const T of HIGH_T) out.push(wildCell(b, T, N_SWEEP));
  for (const b of pick(['pradera', 'volcan', 'abismo'])) for (const T of HIGH_T) out.push(trainerCell(b, T, N_SWEEP));
  for (const b of GYM_ZONES.filter((g) => ['pradera', 'cueva', 'central', 'abismo', 'isla'].includes(g.id))) for (const T of HIGH_T) out.push(leaderCell(b, T, N_BIG));
  for (let stage = 0; stage < LEAGUE.length; stage++) for (const T of HIGH_T) out.push(leagueCell(stage, T, N_BIG));
  for (const l of LEGENDS.filter((x) => [144, 150, 249, 384, 493].includes(x.id))) for (const T of HIGH_T) out.push(legendCell(l, T, N_BIG));
  return out;
}

/** Equipos de nivel alto del informe de la IA: 60 (el diseño), 75 y 95 (las partidas de equipo máximo de los fixtures). */
export const AI_HIGH_T = [60, 75, 95];

/** Combates por celda con los que se midió la IA (escala ×4 de la línea base): en ellos se fijan las bandas de `tests/ai-bands-*.test.ts`. */
export const AI_N_BIG = 2000;
export const AI_N_SMALL = 800;

/**
 * Escenarios de la IA de entrenadores: solo los roles que la IA nueva toca (entrenadores, líderes y Liga; los salvajes y los legendarios
 * no cambian). `zona`: equipo al nivel de la zona; `ahead`: `AHEAD` niveles por delante; `alto`: equipos de nivel 60, 75 y 95.
 */
export interface AiScenarios {
  zona: Cell[];
  ahead: Cell[];
  alto: Cell[];
}
export function aiZona(nBig = N_BIG, nSmall = N_SMALL): Cell[] {
  const out: Cell[] = [];
  for (const b of TRAINER_ZONES) out.push(trainerCell(b, zoneT(b), nSmall));
  for (const b of GYM_ZONES) out.push(leaderCell(b, leaderT(b), nBig));
  for (let stage = 0; stage < LEAGUE.length; stage++) out.push(leagueCell(stage, leagueT(stage), nBig));
  return out;
}
export function aiAhead(nBig = N_BIG): Cell[] {
  return [...GYM_ZONES.map((b) => leaderCell(b, leaderT(b) + AHEAD, nBig)), ...LEAGUE.map((_, s) => leagueCell(s, leagueT(s) + AHEAD, nBig))];
}
export function aiAlto(nBig = N_BIG): Cell[] {
  const out: Cell[] = [];
  for (const b of GYM_ZONES) for (const T of AI_HIGH_T) out.push(leaderCell(b, T, nBig));
  for (let stage = 0; stage < LEAGUE.length; stage++) for (const T of AI_HIGH_T) out.push(leagueCell(stage, T, nBig));
  return out;
}
export function aiScenarios(nBig = N_BIG, nSmall = N_SMALL): AiScenarios {
  return { zona: aiZona(nBig, nSmall), ahead: aiAhead(nBig), alto: aiAlto(nBig) };
}

/** Comprueba que la especie existe (las líneas de referencia no pueden quedarse sin datos). */
export const referenceSpeciesOk = (): boolean => REFERENCE_LINES.flat().every((id) => SPECIES.has(id));
