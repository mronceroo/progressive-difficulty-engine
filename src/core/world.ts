import { BIOMES, ITEMS, LEGENDS, SPECIES, speciesPower } from './data';
import { createCreature } from './creature';
import { shinyChance } from './shiny';
import { effectivePhase, timeSpawnMult, type DayNightSetting, type DayPhase } from './daynight';
import type { FeatureOverrides } from '../config/features';
import { consumeItem, countOf } from './items';
import { ISLAND_ID } from './island';
import { currentBiome, trainerLevel } from './state';
import { weatherSpawnMult } from './weather';
import { rollAlpha } from './alpha';
import { chance, pick, pickWeighted, randInt, type Rng } from './rng';
import { RIVAL_CAP, RIVAL_RULES, aceExtra, followLevel, leaderBoost, rivalCeiling } from './rivals';
import type { Biome, Creature, GameState, LegendAnim, LegendaryDef } from './types';
import type { Key, Ref } from '../i18n';

// ----------------------------------------------------------- dificultad adaptativa

/** Los datos guardan el rango base de cada zona; en juego se sube hasta un 35 % en las zonas finales. */
export function zoneLevels(biome: Biome): [number, number] {
  const k = 1 + (0.35 * (Math.max(1, biome.unlockLevel) - 1)) / 39;
  return [Math.max(2, Math.floor(biome.level[0] * k)), Math.min(RIVAL_CAP, Math.round(biome.level[1] * k))];
}

/** Nivel del equipo: la media de sus tres criaturas más fuertes (las que de verdad pelean). */
export function teamLevel(team: readonly Creature[]): number {
  const top = team.map((c) => c.level).sort((a, b) => b - a).slice(0, 3);
  return top.length ? top.reduce((n, l) => n + l, 0) / top.length : 1;
}

/** La Isla Eevee no tiene nivel de desbloqueo: se trata como una zona de rango 0,75 (el nivel de su líder es el de Central o el Jardín). */
export const ISLAND_RANK = 0.75;

/** Rango de la zona (0 en la Pradera, 1 en el Abismo): decide cuánto siguen a tu equipo sus rivales. */
export function zoneRank(biome: Biome): number {
  if (biome.id === ISLAND_ID) return ISLAND_RANK;
  return Math.min(1, Math.max(0, (biome.unlockLevel - 1) / 39));
}

/** Nivel de diseño de un salvaje: sortea dentro del rango de la zona. */
export function wildDesignLevel(biome: Biome, rng: Rng): number {
  const [lo, hi] = zoneLevels(biome);
  return randInt(rng, lo, hi);
}

/**
 * Nivel de un salvaje o de un entrenador: el sorteo de la zona y, si tu equipo va por delante, sube hacia él según las reglas
 * de `rivals.ts` (más en las zonas altas), sin topes de zona.
 */
export function wildLevel(biome: Biome, teamLvl: number, rng: Rng, role: 'wild' | 'trainer' = 'wild'): number {
  const base = wildDesignLevel(biome, rng);
  const hi = zoneLevels(biome)[1];
  return followLevel(base, teamLvl, RIVAL_RULES[role], zoneRank(biome), hi);
}

/** Experiencia que se conserva según lo por encima que esté tu criatura del rival (mínimo 25 %). */
export function expFactor(ownLevel: number, enemyLevel: number): number {
  return Math.max(0.25, Math.min(1, 1 - 0.08 * (ownLevel - (enemyLevel + 2))));
}

/**
 * Niveles que se suman a todo el equipo del líder: se adapta al tuyo (sin tope); cada revancha lo sube más (suelo de diseño
 * de +3 por revancha hasta +12, y un margen que crece con tu nivel).
 */
export function gymBoost(baseLevels: readonly number[], teamLvl: number, rematch: number, rank = 1): number {
  const avg = baseLevels.reduce((n, l) => n + l, 0) / Math.max(1, baseLevels.length);
  return leaderBoost(avg, teamLvl, rematch, rank);
}

/** Niveles del equipo de un líder para un equipo de nivel `T` (y `rematch` revanchas ya hechas + 1; 0 = primera vez). */
export function gymLevels(biome: Biome, teamLvl: number, rematch: number): number[] {
  if (!biome.gym) return [];
  const base = biome.gym.team.map((t) => t.level);
  const boost = gymBoost(base, teamLvl, rematch, zoneRank(biome));
  return base.map((l, i) => Math.min(rivalCeiling(teamLvl), l + boost + (i === base.length - 1 ? aceExtra(boost) : 0)));
}

/** Las formas base que aún no tienes salen el doble (ayuda a completar la Pokédex). */
export const NEW_SPECIES_BOOST = 2;
/** Un Señuelo multiplica por esto el peso de las criaturas de su tipo. */
export const LURE_BOOST = 4;
/** Encuentros salvajes que dura un Señuelo. */
export const LURE_ENCOUNTERS = 15;

/** Especies que son la evolución de otra (las formas base son el resto). */
const EVOLVED_FORMS: ReadonlySet<number> = new Set([...SPECIES.values()].flatMap((s) => (s.evolves ?? []).map((e) => e.to)));

/**
 * Sortea una especie del bioma. `hunt` (solo en encuentros salvajes del jugador, no en los equipos de
 * entrenadores) activa los favores: el Señuelo y el empujón a las formas base todavía sin capturar.
 */
export function rollWildSpecies(state: GameState, biome: Biome, rng: Rng, hunt = false, phase: DayPhase = 'day'): number {
  const kind = state.weather.kind;
  const lure = hunt && state.lure && state.lure.left > 0 ? state.lure.type : undefined;
  return pickWeighted(rng, biome.spawns, (s) => {
    const sp = SPECIES.get(s.id);
    let w = s.w * (sp ? weatherSpawnMult(kind, sp.types) : 1);
    if (hunt && sp) {
      if (lure && sp.types.includes(lure)) w *= LURE_BOOST;
      if (!EVOLVED_FORMS.has(s.id) && !state.dex.caught.includes(s.id)) w *= NEW_SPECIES_BOOST;
      w *= timeSpawnMult(phase, sp.types); // día y noche: el día es la identidad (×1)
    }
    return w;
  }).id;
}

/** Una criatura evolucionada nunca sale por debajo del nivel al que se alcanza su forma. */
export function levelFor(species: number, level: number): number {
  return Math.min(RIVAL_CAP, Math.max(level, speciesPower(species)));
}

/** Nivel más bajo al que evoluciona por nivel una especie (Infinity si no lo hace). */
export function firstLevelEvolution(species: number): number {
  const levels = (SPECIES.get(species)?.evolves ?? []).filter((e) => e.level !== undefined).map((e) => e.level!);
  return levels.length ? Math.min(...levels) : Infinity;
}

/**
 * El incremento dinámico de nivel nunca deja a un salvaje listo para evolucionar si con su nivel de diseño no lo estaba (si
 * se capturase con hueco en el equipo, evolucionaría al acabar ese mismo combate). Los niveles de diseño no se tocan.
 */
export function clipEvolution(species: number, design: number, dynamic: number): number {
  if (dynamic <= design) return dynamic;
  return Math.min(dynamic, Math.max(design, firstLevelEvolution(species) - 1));
}

export function rollWildCreature(state: GameState, rng: Rng, features?: FeatureOverrides, daynight: DayNightSetting = 'auto'): Creature {
  const biome = currentBiome(state);
  const species = rollWildSpecies(state, biome, rng, true, effectivePhase(state.clock, daynight, features));
  if (state.lure && --state.lure.left <= 0) delete state.lure;
  const design = wildDesignLevel(biome, rng);
  const level = clipEvolution(species, levelFor(species, design), levelFor(species, followLevel(design, teamLevel(state.team), RIVAL_RULES.wild, zoneRank(biome), zoneLevels(biome)[1])));
  return createCreature(species, level, rng, shinyChance(state, features));
}

const TRAINER_NAMES = [
  'Pablo', 'Lucía', 'Marcos', 'Irene', 'Hugo', 'Carmen', 'Iván', 'Noa',
  'Álvaro', 'Elena', 'Tomás', 'Sara', 'Dani', 'Marta', 'Raúl', 'Lola',
];

export interface TrainerEncounter {
  /** Identificador del entrenador (clase + nombre, en español): es también la semilla de su dibujo. */
  name: string;
  /** Cómo se nombra en los textos, en el idioma activo. */
  label: Ref;
  enemies: Creature[];
}

/** Clave de idioma de una clase de entrenador (los datos guardan la clase en español, que sirve de identificador). */
export const trainerClassKey = (cls: string): Key =>
  `trainerClass.${cls.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')}` as Key;

/**
 * Especies que NO salen en equipos de entrenadores (solo salvajes, donde se puede huir): Shedinja, cuya Superguarda es un muro para quien no lleva movimientos
 * supereficaces contra Bicho/Fantasma y a un entrenador no se le huye (docs/PLAN_HABILIDADES.md, decisión del 2026-10-12).
 */
export const NO_TRAINER_SPECIES: ReadonlySet<number> = new Set([292]);

export function rollTrainer(state: GameState, rng: Rng): TrainerEncounter {
  const biome = currentBiome(state);
  const plevel = trainerLevel(state.player.xp);
  const maxSize = plevel >= 6 ? 3 : plevel >= 3 ? 2 : 1;
  const size = randInt(rng, 1, maxSize);
  const enemies: Creature[] = [];
  for (let i = 0; i < size; i++) {
    let species = rollWildSpecies(state, biome, rng);
    while (NO_TRAINER_SPECIES.has(species)) species = rollWildSpecies(state, biome, rng); // sale otra (la zona tiene muchas)
    const level = levelFor(species, Math.max(2, Math.min(rivalCeiling(teamLevel(state.team)), wildLevel(biome, teamLevel(state.team), rng, 'trainer') + randInt(rng, 0, 1))));
    enemies.push(createCreature(species, level, rng));
  }
  const cls = pick(rng, biome.trainerClasses);
  const person = pick(rng, TRAINER_NAMES);
  return { name: `${cls} ${person}`, label: { k: 'battle.trainer.class', p: { cls: { k: trainerClassKey(cls) }, name: person } }, enemies };
}

export type TileResult =
  | { kind: 'wild'; enemy: Creature; legendary?: boolean; anim?: LegendAnim; alpha?: true }
  | { kind: 'item'; itemId: string; qty: number }
  | { kind: 'money'; amount: number }
  | { kind: 'nothing' };

/** ¿Cumple el jugador las condiciones del legendario (sin contar objeto, clima ni suerte)? */
export function legendReady(state: GameState, l: LegendaryDef): boolean {
  if (state.dex.caught.includes(l.id)) return false;
  if (l.minBadges && state.player.badges.length < l.minBadges) return false;
  if (l.minCaught && state.dex.caught.length < l.minCaught) return false;
  if (l.needs && !l.needs.every((n) => state.dex.caught.includes(n))) return false;
  return true;
}

/**
 * ¿Aparece un legendario? Hace falta su objeto clave, el clima adecuado, haber cumplido sus requisitos
 * y algo de suerte. El objeto clave se consume al aparecer. Un legendario ya capturado no vuelve a salir.
 */
export function rollLegendary(state: GameState, rng: Rng, features?: FeatureOverrides): { enemy: Creature; anim: LegendAnim } | null {
  const biome = currentBiome(state);
  for (const l of LEGENDS) {
    if (l.biome !== biome.id) continue;
    if (!legendReady(state, l)) continue;
    if (countOf(state, l.key) <= 0) continue;
    if (l.weather && state.weather.kind !== l.weather) continue;
    if (rng() >= l.chance) continue;
    consumeItem(state, l.key);
    return { enemy: createCreature(l.id, followLevel(l.level, teamLevel(state.team), RIVAL_RULES.legend, 1, l.level), rng, shinyChance(state, features)), anim: l.anim };
  }
  return null;
}

/**
 * Equipo del líder de gimnasio de un bioma. Con `opts` se adapta al nivel del equipo del jugador (con tope) y,
 * en una revancha (`rematch` = nº de revanchas ya hechas + 1), sube más y su as lleva un imán de su tipo.
 */
export function buildGymTeam(biome: Biome, rng: Rng, opts?: { teamLevel: number; rematch?: number }): Creature[] {
  if (!biome.gym) return [];
  const base = biome.gym.team;
  const levels = opts ? gymLevels(biome, opts.teamLevel, opts.rematch ?? 0) : base.map((t) => t.level);
  const rematch = opts?.rematch ?? 0;
  return base.map((t, i) => {
    const ace = i === base.length - 1;
    const c = createCreature(t.id, levels[i], rng);
    if (ace && rematch >= 2) {
      const type = SPECIES.get(t.id)?.types[0];
      if (type && ITEMS[`iman_${type}`]) c.held = `iman_${type}`;
    }
    return c;
  });
}

/** Resultado de pisar/explorar una casilla del biome actual. */
export function exploreTile(state: GameState, rng: Rng, features?: FeatureOverrides, daynight: DayNightSetting = 'auto'): TileResult {
  const legend = rollLegendary(state, rng, features);
  if (legend) return { kind: 'wild', enemy: legend.enemy, legendary: true, anim: legend.anim };
  const r = rng();
  // en la isla secreta solo hay un minuto: casi todas las casillas son un Eevee
  const wildShare = state.biome === ISLAND_ID ? 0.85 : 0.6;
  if (r < wildShare) {
    const enemy = rollWildCreature(state, rng, features, daynight);
    const alpha = rollAlpha(state, rng, enemy.species, features, daynight); // sin alfas (apagado, carrera, isla…) no gasta azar
    return alpha ? { kind: 'wild', enemy: alpha, alpha: true } : { kind: 'wild', enemy };
  }
  if (r < wildShare + 0.12) {
    if (chance(rng, 0.6)) return { kind: 'money', amount: randInt(rng, 20, 80) };
    const itemId = pickWeighted(
      rng,
      [
        { id: 'pokeball', w: 50 },
        { id: 'pocion', w: 40 },
        { id: 'superball', w: 10 },
      ],
      (x) => x.w,
    ).id;
    return { kind: 'item', itemId, qty: 1 };
  }
  return { kind: 'nothing' };
}

export function biomeIndex(id: string): number {
  return BIOMES.findIndex((b) => b.id === id);
}
