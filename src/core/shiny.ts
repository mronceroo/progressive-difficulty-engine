/**
 * Variocolores (punto 9): registro en la Pokédex, contador de capturas y Amuleto Iris.
 *
 * - `dex.shiny`: especies de las que se ha tenido alguna vez un ejemplar variocolor (capturado, evolucionado o recibido por intercambio).
 * - `player.shinies`: variocolores CAPTURADOS (no cuenta los recibidos por intercambio).
 * - Amuleto Iris: objeto clave que duplica la probabilidad. Se entrega una vez al llegar a 100 especies capturadas; como no se consume ni se vende,
 *   tenerlo en la mochila es la marca de «ya entregado» y no hace falta un campo más.
 *
 * Interruptor `shiny` (config/features.ts): apagado, el amuleto no tiene efecto y no avisa de su entrega; los registros se siguen anotando en silencio
 * (son datos aditivos, así que al volver a encenderlo están al día).
 */
import { SHINY_CHANCE } from './creature';
import { addItem, countOf } from './items';
import { msg, type Msg } from '../i18n';
import { isFeatureOn, type FeatureOverrides } from '../config/features';
import { COUNT_MAX } from './limits';
import type { Creature, GameState } from './types';

export const IRIS_CHARM = 'amuleto_iris';
/** Especies capturadas distintas con las que se entrega el Amuleto Iris (queda antes del primer legendario con requisito de Pokédex, que pide 120). */
export const IRIS_DEX_MILESTONE = 100;
/** Multiplicador de la probabilidad con el Amuleto Iris (1/200 → 1/100). */
export const IRIS_MULT = 2;

/** ¿Tiene efecto el Amuleto Iris? (lo lleva y la función está activada). */
export function irisActive(state: GameState, features?: FeatureOverrides): boolean {
  return isFeatureOn(features, 'shiny') && countOf(state, IRIS_CHARM) > 0;
}

/** Probabilidad de que una criatura salvaje o legendaria sea variocolor, con el amuleto si lo hay. */
export function shinyChance(state: GameState, features?: FeatureOverrides): number {
  return SHINY_CHANCE * (irisActive(state, features) ? IRIS_MULT : 1);
}

/** Apunta la especie de un ejemplar variocolor en la Pokédex. Devuelve true si es la primera vez. No toca el contador. */
export function registerShiny(state: GameState, c: Creature): boolean {
  if (!c.shiny) return false;
  if (!state.dex.caught.includes(c.species)) return false; // se llama justo después de `markCaught`
  if (state.dex.shiny.includes(c.species)) return false;
  state.dex.shiny.push(c.species);
  return true;
}

/** Captura de un variocolor: Pokédex y contador. */
export function recordShinyCapture(state: GameState, c: Creature): void {
  if (!c.shiny) return;
  state.player.shinies = Math.min(COUNT_MAX, state.player.shinies + 1);
  registerShiny(state, c);
}

/**
 * Entrega lo que se gana por la Pokédex (hoy, el Amuleto Iris al llegar a 100 especies). Idempotente: si ya lo tiene, no hace nada.
 * Devuelve los mensajes que hay que enseñar (ninguno si la función está apagada).
 */
export function grantMilestones(state: GameState, features?: FeatureOverrides): Msg[] {
  if (state.dex.caught.length < IRIS_DEX_MILESTONE || countOf(state, IRIS_CHARM) > 0) return [];
  addItem(state, IRIS_CHARM, 1);
  return isFeatureOn(features, 'shiny') ? [msg('item.irisGranted', { n: IRIS_DEX_MILESTONE })] : [];
}
