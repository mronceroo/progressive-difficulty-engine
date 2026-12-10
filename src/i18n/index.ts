/**
 * SUSTITUTO MÍNIMO del i18n del juego. El original carga diccionarios (es/en/zh) y nombres de datos; aquí no se incluyen.
 * El motor no conoce el idioma: devuelve `Msg` ({ key, params }) y referencias a datos, igual que en el juego. `t()` devuelve la propia
 * clave, con los `{parámetros}` que contuviera sustituidos.
 */
import type { TypeId } from '../core/types';

export type Key = string;
export type PluralBase = string;

/** Referencias a nombres de datos o a otros mensajes. */
export type Ref =
  | { sp: number }
  | { mv: string }
  | { it: string }
  | { ab: string }
  | { ty: TypeId }
  | { k: Key; p?: Params }
  | { list: readonly Param[] }
  | { seq: readonly Param[] }
  | { pl: PluralBase; n: number; p?: Params };
export type Param = string | number | Ref;
export type Params = Readonly<Record<string, Param>>;

/** Un mensaje por traducir: lo que devuelven el núcleo y el motor de combate. */
export interface Msg {
  key: Key;
  params?: Params;
}
export const msg = (key: Key, params?: Params): Msg => (params ? { key, params } : { key });
/** Referencia a otro mensaje, para usarlo como parámetro. */
export const ref = (m: Msg): Ref => (m.params ? { k: m.key, p: m.params } : { k: m.key });
/** Un mensaje hecho de varias frases completas, una tras otra. */
export const seqMsg = (...parts: Msg[]): Msg => (parts.length === 1 ? parts[0] : msg('common.seq', { all: { seq: parts.map(ref) } }));

function render(p: Param): string {
  if (typeof p !== 'object') return String(p);
  if ('k' in p) return t(p.k, p.p);
  return JSON.stringify(p);
}

export function t(key: Key, params?: Params): string {
  if (!params) return key;
  return key.replace(/\{(\w+)\}/g, (whole, name: string) => (name in params ? render(params[name]) : whole));
}

export const tm = (m: Msg): string => t(m.key, m.params);
