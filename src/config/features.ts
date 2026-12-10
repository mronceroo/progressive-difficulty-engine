/**
 * Funciones nuevas con interruptor (docs/PLAN_SUBIDAS.md §3). Un modo que falle en producción se apaga desde Ajustes → Funciones nuevas sin subir nada
 * y sin tocar la partida: los datos de la función se conservan, el juego los ignora y la interfaz la oculta.
 *
 * Se guarda en `salvaje:meta` (por dispositivo, no en la partida) y SOLO las apagadas: lo que falta vale «activada», así que una función nueva
 * sale activada sin migrar nada. Reglas de diseño para que una función admita el interruptor sin migrar partidas:
 *  - R1: sus datos son aditivos y viven aparte de equipo, caja, mochila, Pokédex y dinero; el núcleo no depende de ellos.
 *  - R2: apagada, rige la regla de antes (la de la fase 0), que sigue en el código.
 *  - R3: apagarla no deja atrapado nada ya ganado (objetos, criaturas, premios); solo se detienen los efectos futuros.
 * El núcleo no lee `meta`: recibe las funciones como parámetro (`FeatureOverrides`), como `now` o `rng`.
 */

/** Una por ítem con efecto visible; se añade al construir cada ítem. Los textos son `feature.<id>.name` y `feature.<id>.desc`. */
export const FEATURES = ['shiny', 'achievements', 'daynight', 'tower', 'quests', 'abilities', 'rival', 'nuzlocke', 'challenge', 'alphas', 'bosses', 'nicknames', 'discs', 'joy', 'online', 'graphics'] as const;
export type FeatureId = (typeof FEATURES)[number];

/**
 * Funciones que vienen APAGADAS (pruebas con efecto en el rendimiento): de ellas se guarda el valor contrario, `true` (solo cuando están encendidas).
 * Como el resto, viven en `salvaje:meta` (por dispositivo) y nunca en la partida.
 */
export const DEFAULT_OFF = ['graphics'] as const;
export type DefaultOffId = (typeof DEFAULT_OFF)[number];
export const isDefaultOff = (id: FeatureId): id is DefaultOffId => (DEFAULT_OFF as readonly string[]).includes(id);

/** Lo que se guarda: las funciones apagadas (`false`) y, de las que vienen apagadas, solo las encendidas (`true`). Vacío = valores por defecto. */
export type FeatureOverrides = Partial<Record<Exclude<FeatureId, DefaultOffId>, false>> & Partial<Record<DefaultOffId, true>>;

/** ¿Está activada la función? (Una función que no aparece en los ajustes está activada, salvo las que vienen apagadas.) */
export function isFeatureOn(features: FeatureOverrides | undefined, id: FeatureId): boolean {
  const v = (features as Record<string, unknown> | undefined)?.[id];
  return isDefaultOff(id) ? v === true : v !== false;
}

/** Saneado de lo que viene de `salvaje:meta`: lista cerrada de ids y solo `false` (o `true` en las que vienen apagadas); cualquier otra cosa se ignora. */
export function sanitizeFeatures(raw: unknown): FeatureOverrides {
  const out: Record<string, boolean> = {};
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return out;
  for (const id of FEATURES) if ((raw as Record<string, unknown>)[id] === isDefaultOff(id)) out[id] = isDefaultOff(id);
  return out as FeatureOverrides;
}

/** Copia con la función encendida o apagada (el valor por defecto se quita del registro). */
export function withFeature(features: FeatureOverrides, id: FeatureId, on: boolean): FeatureOverrides {
  const next: Record<string, boolean> = { ...features };
  if (on === !isDefaultOff(id)) delete next[id]; // encendida (o apagada en las que vienen apagadas) = el valor por defecto
  else next[id] = isDefaultOff(id);
  return next as FeatureOverrides;
}
