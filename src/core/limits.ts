/**
 * Límites y saneado de todo lo que entra desde fuera (partidas importadas o guardadas, códigos de intercambio,
 * QR). Son topes muy por encima de lo que puede alcanzar una partida legítima: solo recortan valores imposibles.
 */

/** Nombres de entrenador (el alta admite 14 caracteres; se deja margen). */
export const NAME_MAX = 20;
/** Motes de criatura (guardado v15): caben en la barra de combate a 400 px. */
export const NICK_MAX = 12;
/** Precio de poner o cambiar un mote (monedas); quitarlo es gratis, y la captura y el inicial lo ponen gratis. Única fuente: nada más escribe este número. */
export const NICK_PRICE = 1500;
/** Espera de Joy en segundos (guardado v15, `joy.left`): el tope de lo que se acepta al cargar. */
export const JOY_WAIT = 180;
/** Tope de dinero, experiencia de entrenador y contadores (victorias, capturas…). */
export const COUNT_MAX = 999_999_999;
/** Unidades de un mismo objeto en la mochila o compradas en la tienda. */
export const BAG_MAX = 99_999;
/**
 * Tamaño máximo de un texto de partida (sellado o JSON): el almacenamiento del navegador no guarda mucho más
 * de 5 MB por sitio, así que ninguna partida real lo supera.
 */
export const MAX_SAVE_CHARS = 5 * 1024 * 1024;
/** Tamaño máximo de un archivo de copia de seguridad (bytes; el JSON antiguo con acentos ocupa algo más). */
export const MAX_SAVE_FILE_BYTES = 2 * MAX_SAVE_CHARS;
/** Tamaño máximo de un código de intercambio (los reales rondan 1 KB; un QR no pasa de ~3 KB). */
export const MAX_CODE_CHARS = 8 * 1024;

/** Identificadores (criaturas, ofertas, entrenadores): letras, números, «_» y «-». */
export const ID_RE = /^[A-Za-z0-9_-]+$/;

// Caracteres de control (C0, DEL, C1), de ancho cero y de dirección del texto (bidi), que permiten
// esconder o dar la vuelta a un nombre.
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f­؜ᅟᅠ᠎​-‏‪-‮⁠-⁯﻿￹-￻]/g;

/**
 * Texto que viene de fuera, listo para mostrarse (siempre con `textContent`): sin caracteres de control ni
 * invisibles, sin espacios de sobra y como mucho `max` caracteres (sin partir emojis).
 * Si no es un texto, devuelve ''.
 */
export function cleanText(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  const s = v.slice(0, max * 4).replace(/\s+/g, ' ').replace(INVISIBLE, '').replace(/ {2,}/g, ' ').trim();
  return Array.from(s).slice(0, max).join('').trim();
}

/** Entero dentro de [min, max]; si no es un número finito, `fallback`. */
export function clampInt(v: unknown, min: number, max: number, fallback = min): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}
