/**
 * Salvajes alfa (punto 14, docs/DISENO_ALFAS_JEFES.md §1.1). Un encuentro salvaje raro, más fuerte que los de su zona: nivel de diseño +6, la OTRA ranura de habilidad de su
 * especie (se consigue volviendo a sortear el `uid`; no hay habilidad oculta porque los datos solo guardan las ranuras normales), el imán de su primer tipo equipado,
 * captura más difícil, más dinero y suelta su objeto al caer. NO se guarda nada: la marca «alfa» vive solo en el combate (`Battle.alpha`) y una criatura alfa capturada es una
 * criatura corriente (nivel, objeto y habilidad ya son campos suyos). Todos los valores están en `ALPHA` / `ALPHA_RULE` y se ajustan sin migrar nada.
 *
 * No hay alfas con el interruptor `alphas` apagado, dentro de una carrera Nuzlocke, en la Isla Eevee ni antes de la primera medalla; en esos casos no se gasta ni una tirada
 * de azar, así que los encuentros son los de siempre (`tests/explore-today.test.ts`).
 */
import { isFeatureOn, type FeatureOverrides } from '../config/features';
import { abilityOf, speciesAbilities } from './abilities';
import { ITEMS } from './data';
import { createCreature, getSpecies, rollGender } from './creature';
import { effectivePhase, type DayNightSetting } from './daynight';
import { ISLAND_ID } from './island';
import { makeUid, type Rng } from './rng';
import { RIVAL_RULES, WILD_KNEE, followLevel, type RivalRule } from './rivals';
import { shinyChance } from './shiny';
import { currentBiome } from './state';
import type { Biome, Creature, GameState } from './types';
import { NO_TRAINER_SPECIES, firstLevelEvolution, levelFor, rollWildSpecies, teamLevel, wildDesignLevel, zoneLevels, zoneRank } from './world';

/** ÚNICO sitio de los valores del alfa (ajustables sin migrar nada; tabla de ajuste en docs/PRUEBAS_EN_MOVIL.md §25.b2). `ALPHA_RULE` se deriva de `levelBonus`. */
export const ALPHA = {
  /** Probabilidad por casilla salvaje: de día (y con el ciclo apagado, la identidad) y de noche. */
  chance: { day: 0.02, night: 0.04 },
  /** Medallas necesarias para que aparezcan. */
  minBadges: 1,
  /** Niveles de diseño sobre el sorteo de la zona. */
  levelBonus: 6,
  /** Multiplicador de la probabilidad de captura (la Master Ball no lo sufre). */
  catchMult: 0.4,
  /** Multiplicador del dinero del combate. */
  moneyMult: 3,
  /** Intentos de sortear una especie válida y de sortear el `uid` hasta que la habilidad sea la otra. */
  speciesTries: 10,
  abilityTries: 32,
};

/** Nivel de un alfa: la regla de los salvajes con +6 de codo y un margen de +1 sobre tu equipo (en vez de −1). */
export const ALPHA_RULE: RivalRule = { ...RIVAL_RULES.wild, knee: WILD_KNEE + ALPHA.levelBonus, margin: 1 };

/** ¿Pueden aparecer alfas en esta partida y zona? */
export function alphaOpen(state: GameState, features?: FeatureOverrides): boolean {
  return isFeatureOn(features, 'alphas') && !state.nuzlocke && state.biome !== ISLAND_ID && state.player.badges.length >= ALPHA.minBadges;
}

/** Nivel de un alfa de la especie `species` con nivel de diseño `design` (ya con el bono) para un equipo de nivel `T`. Nunca pasa del techo de rivales (98). */
export function alphaLevel(biome: Biome, design: number, T: number, species: number): number {
  return levelFor(species, followLevel(design, T, ALPHA_RULE, zoneRank(biome), zoneLevels(biome)[1]));
}

/** Una especie vale como alfa si no es de las que no salen en equipos de entrenadores y NO está lista para evolucionar con ese nivel. */
export const alphaSpeciesOk = (species: number, level: number): boolean => !NO_TRAINER_SPECIES.has(species) && firstLevelEvolution(species) > level;

/** Construye el alfa de una especie y nivel: la otra ranura de habilidad (si tiene dos) y el imán de su primer tipo. */
export function buildAlpha(state: GameState, species: number, level: number, rng: Rng, features?: FeatureOverrides): Creature {
  const c = createCreature(species, level, rng, shinyChance(state, features));
  const sp = getSpecies(species);
  if (speciesAbilities(species).length >= 2) {
    const first = abilityOf(c);
    for (let i = 0; i < ALPHA.abilityTries && abilityOf(c) === first; i++) {
      c.uid = makeUid(rng);
      delete c.gender;
      const g = rollGender(c.uid, sp.genderRate);
      if (g) c.gender = g;
    }
  }
  const magnet = `iman_${sp.types[0]}`;
  if (ITEMS[magnet]) c.held = magnet;
  return c;
}

/**
 * Tirada del alfa tras un salvaje normal de la especie `rolled`. Devuelve el alfa que lo sustituye o null (lo normal). Si la tirada sale pero ninguna especie vale, no hay alfa.
 */
export function rollAlpha(state: GameState, rng: Rng, rolled: number, features?: FeatureOverrides, daynight: DayNightSetting = 'auto'): Creature | null {
  if (!alphaOpen(state, features)) return null;
  const phase = effectivePhase(state.clock, daynight, features);
  const p = phase === 'night' ? ALPHA.chance.night : ALPHA.chance.day;
  if (p <= 0 || rng() >= p) return null;
  const biome = currentBiome(state);
  const design = wildDesignLevel(biome, rng) + ALPHA.levelBonus;
  const T = teamLevel(state.team);
  for (let i = 0; i < ALPHA.speciesTries; i++) {
    const species = i === 0 ? rolled : rollWildSpecies(state, biome, rng, true, phase);
    const level = alphaLevel(biome, design, T, species);
    if (alphaSpeciesOk(species, level)) return buildAlpha(state, species, level, rng, features);
  }
  return null;
}
