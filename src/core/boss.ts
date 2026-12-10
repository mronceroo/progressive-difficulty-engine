/**
 * Guardianes de las rutas (punto 14, docs/DISENO_ALFAS_JEFES.md §1.2 y §10). Un combate de entrenador al final de cada una de las 13 rutas (las zonas sin gimnasio), en dos fases:
 * dos escoltas de la ruta y, al final, el guardián. Se abre al cobrar la misión de la ruta; solo el guardián se puede capturar (con menos probabilidad) y capturarlo cuenta como vencerlo.
 * La primera vez paga una parte del dinero de la misión y un objeto de su grupo (y marca `progress[ruta].boss`, guardado v14); repetir paga menos y ningún objeto.
 *
 * NO se guarda nada más que esa marca: el combate vive en `Battle.boss` y el guardián capturado es una criatura corriente. Todos los valores están en `BOSS` y `BOSS_SPECIES`
 * y se ajustan sin migrar nada (tabla de ajuste en docs/PRUEBAS_EN_MOVIL.md §26). No hay rol de IA nuevo: usa la regla del líder de la zona con gimnasio que viene después de la ruta.
 *
 * No hay guardianes con el interruptor `bosses` apagado, dentro de una carrera Nuzlocke ni antes de cobrar la misión; no se gasta ninguna tirada de azar de los combates normales.
 */
import { isFeatureOn, type FeatureOverrides } from '../config/features';
import { LIVE_AI, EARLY_LEADER_RANK, type AiRule } from './ai';
import { buildAlpha } from './alpha';
import { ALL_BIOMES, BIOMES, ITEMS, ROUTE_BIOMES, speciesPower } from './data';
import { createCreature, getSpecies } from './creature';
import { addItem } from './items';
import { missionOf } from './missions';
import { RIVAL_RULES, TRAINER_KNEE, followLevel, rivalCeiling, type RivalRule } from './rivals';
import type { Rng } from './rng';
import { shinyChance } from './shiny';
import { progressOf } from './state';
import type { Biome, Creature, GameState } from './types';
import { NO_TRAINER_SPECIES, clipEvolution, firstLevelEvolution, levelFor, rollWildSpecies, teamLevel, wildLevel, zoneLevels, zoneRank } from './world';

/** ÚNICO sitio de los valores de los guardianes (ajustables sin migrar nada). */
export const BOSS = {
  /** Niveles de diseño sobre el tope de la zona para el guardián (4 → 3 el 2026-10-16: con 4 el guardián de trigal y ribera quedaba fuera de B1, docs/INFORME_JEFES.md). */
  levelBonus: 3,
  /** Niveles propios de una ruta en vez de `levelBonus`: ahí el bot gana ≈ 99 % con +3 y la especie ya está en su nivel mínimo (2026-10-16, tras medir). */
  levelBonusZone: { luciernagas: 9, orilla: 9, oasis: 8 } as Readonly<Record<string, number>>,
  /** Niveles de codo extra sobre los de un entrenador, y margen sobre tu equipo (en vez de −1). */
  kneeBonus: 3,
  margin: 1,
  /** Escoltas de la primera fase y niveles sobre un entrenador de la zona. */
  escorts: 2,
  escortBonus: 1,
  /** Multiplicador de la probabilidad de captura del guardián (la Master Ball no lo sufre). */
  catchMult: 0.35,
  /** Parte del dinero de la misión: la primera vez y al repetir. */
  money: { first: 0.6, repeat: 0.15 },
  /** El guardián se abre al cobrar la misión de la ruta (la compilación de depuración lo apaga con `?boss=1` para probarlos sin cobrar las 13 misiones). */
  requireMission: true,
  /** Unidades del objeto de la primera vez si es una Super Ball (las cuatro primeras rutas); en el resto, una. */
  ballsReward: 3,
};

/** Excepciones de una línea a la regla de la especie (la regla elegía Spewpa, Clamperl y Archen; en luciérnagas Eelektross: el bot le ganaba el 99 %, Tangrowth el 80 % con `levelBonusZone`; en cementerio, costa, estepa y vía, Liepard, Octillery, Mamoswine y Metagross dejaban al bot en 35–54 %: el autor eligió Misdreavus, Basculin, Hippowdon y Durant, 2026-10-16). */
export const BOSS_SPECIES: Readonly<Record<string, number>> = { trigal: 667, ribera: 120, tunel: 95, cementerio: 200, costa: 550, estepa: 450, via: 632, luciernagas: 465 };

/** Nivel de un guardián: la regla de los entrenadores con +3 de codo y un margen de +1 sobre tu equipo, sin pasar del techo de rivales (98). */
export const BOSS_RULE: RivalRule = { ...RIVAL_RULES.trainer, knee: TRAINER_KNEE + BOSS.kneeBonus, margin: BOSS.margin };

/** Niveles de diseño sobre el tope de la ruta `zone`. */
export const levelBonusOf = (zone: string): number => BOSS.levelBonusZone[zone] ?? BOSS.levelBonus;

export const isRoute = (zone: string): boolean => ROUTE_BIOMES.some((b) => b.id === zone);

const biomeOf = (zone: string): Biome => {
  const b = ALL_BIOMES.find((x) => x.id === zone);
  if (!b || !isRoute(zone)) throw new Error(`«${zone}» no es una ruta con guardián.`);
  return b;
};

/** Nivel del guardián de `species` en la ruta `biome` con un equipo de nivel `T`. */
export function bossLevel(biome: Biome, species: number, T: number): number {
  const hi = zoneLevels(biome)[1];
  const bonus = levelBonusOf(biome.id);
  const design = levelFor(species, hi + bonus);
  // como un salvaje: el nivel que sigue a tu equipo nunca lo deja listo para evolucionar si con su nivel de diseño no lo estaba (Litleo, Onix, Lairon…)
  return clipEvolution(species, design, levelFor(species, followLevel(hi + bonus, T, BOSS_RULE, zoneRank(biome), hi)));
}

/**
 * Especie del guardián: la excepción de `BOSS_SPECIES` o, de las especies de la ruta que no estén a punto de evolucionar con su nivel (con el equipo en la zona) ni sean de
 * `NO_TRAINER_SPECIES`, la de mayor `speciesPower`, y a igualdad la de mayores estadísticas base y, después, el menor id.
 */
export function bossSpecies(biome: Biome): number {
  const fixed = BOSS_SPECIES[biome.id];
  if (fixed !== undefined) return fixed;
  const hi = zoneLevels(biome)[1];
  const total = (id: number): number => Object.values(getSpecies(id).base).reduce((a: number, v) => a + (v as number), 0);
  const ok = biome.spawns.map((s) => s.id).filter((id) => !NO_TRAINER_SPECIES.has(id) && firstLevelEvolution(id) > bossLevel(biome, id, hi));
  ok.sort((a, b) => speciesPower(b) - speciesPower(a) || total(b) - total(a) || a - b);
  return ok[0];
}

/** El líder «vecino» de una ruta: el de la primera zona con gimnasio que viene después (el siguiente obstáculo del camino). */
export function neighborGym(biome: Biome): Biome | undefined {
  const i = BIOMES.findIndex((b) => b.id === biome.id);
  return BIOMES.slice(i + 1).find((b) => b.gym);
}

/** Regla de IA del guardián: la del líder vecino (temprano o tardío), sin cambio voluntario ni elección del mejor al caer una (el orden de las fases es fijo). */
export function bossAi(biome: Biome): AiRule {
  const gym = neighborGym(biome);
  const rule = LIVE_AI[gym && zoneRank(gym) <= EARLY_LEADER_RANK ? 'leaderEarly' : 'leaderLate'];
  return { ...rule, switchOut: null, bestOnFaint: 0 };
}

/** ¿Está abierto el guardián de esta ruta? Interruptor encendido, sin carrera Nuzlocke y con la misión de la ruta cobrada (`BOSS.requireMission`). */
export function bossOpen(state: GameState, zone: string, features?: FeatureOverrides): boolean {
  return isFeatureOn(features, 'bosses') && !state.nuzlocke && isRoute(zone) && (!BOSS.requireMission || !!state.progress[zone]?.claimed);
}

/** El equipo del combate: las escoltas y, al final, el guardián (con el imán de su tipo y la otra ranura de habilidad, como un alfa). */
export function buildBossTeam(state: GameState, zone: string, rng: Rng, features?: FeatureOverrides): Creature[] {
  const biome = biomeOf(zone);
  const T = teamLevel(state.team);
  const out: Creature[] = [];
  for (let i = 0; i < BOSS.escorts; i++) {
    let species = rollWildSpecies(state, biome, rng);
    while (NO_TRAINER_SPECIES.has(species)) species = rollWildSpecies(state, biome, rng);
    const level = levelFor(species, Math.max(2, Math.min(rivalCeiling(T), wildLevel(biome, T, rng, 'trainer') + BOSS.escortBonus)));
    out.push(createCreature(species, level, rng, shinyChance(state, features)));
  }
  const species = bossSpecies(biome);
  out.push(buildAlpha(state, species, bossLevel(biome, species, T), rng, features));
  return out;
}

export interface BossReward {
  first: boolean;
  money: number;
  item?: { id: string; qty: number };
}

/** Objeto de la primera vez: el último de la misión de la ruta (imán o piedra) o, en las primeras rutas, Super Balls. */
export function bossItem(biome: Biome): { id: string; qty: number } | undefined {
  const items = Object.entries(missionOf(biome)?.items ?? {});
  const last = items[items.length - 1];
  return last && ITEMS[last[0]] ? { id: last[0], qty: last[0] === 'superball' ? BOSS.ballsReward : 1 } : undefined;
}

/**
 * Cobra el premio de vencer (o capturar) al guardián y lo marca como vencido: la primera vez, el 60 % del dinero de la misión y un objeto; después, el 15 % y nada más. Idempotente
 * por construcción: la marca se pone en el mismo paso que el premio, así que vencer y capturar al mismo jefe paga una vez.
 */
/** Dinero que paga el guardián de la ruta: la parte de la misión de la primera vez o de las repeticiones. */
export const bossPay = (biome: Biome, first: boolean): number => Math.floor((missionOf(biome)?.money ?? 0) * (first ? BOSS.money.first : BOSS.money.repeat));

export function claimBossReward(state: GameState, zone: string): BossReward {
  const biome = biomeOf(zone);
  const p = progressOf(state, zone);
  const first = !p.boss;
  const money = bossPay(biome, first);
  state.player.money += money;
  const out: BossReward = { first, money };
  if (first) {
    p.boss = true;
    const item = bossItem(biome);
    if (item) {
      addItem(state, item.id, item.qty);
      out.item = item;
    }
  }
  return out;
}
