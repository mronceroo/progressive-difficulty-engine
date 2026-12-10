/**
 * Variantes de la IA para medirlas por separado (docs/PROPUESTA_IA.md §4): cada una enciende UNA acción de la propuesta
 * (`AI_PROPOSAL`) y deja el resto como hoy, salvo `G` (todo junto) y `hoy` (nada). Además:
 *  - `G-X`: G quitando un solo componente (A azar, C estado relativo, D cambio, E mejor al caer, F objetos, R ataques revelados) y `G+B`: G con la memoria
 *    (que la propuesta lleva apagada: no aporta nada medible);
 *  - `D1`, `D2`, `D3` y `G·D1`: disparadores del cambio de criatura (docs/PROPUESTA_IA.md §10). `D4` (D2 + D3) es el que usa el juego desde el 2026-10-07, así que
 *    `D` y `G` ya lo llevan; `D1` es el disparador anterior (sin refinamientos) y `G·D1`, G con él.
 */
import { readFileSync } from 'node:fs';
import { AI_PROPOSAL, AI_TODAY_RULE, type AiRole, type AiRule, type SwitchRule } from '../../src/core/ai';

export const MAIN = ['hoy', 'A', 'B', 'C', 'D', 'E', 'F', 'G'] as const;
export const ABLATION = ['G-A', 'G+B', 'G-C', 'G-D', 'G-E', 'G-F', 'G-R'] as const;
export const TRIGGERS = ['D1', 'D2', 'D3', 'G·D1', 'G·mixto'] as const;
export const VARIANTS = [...MAIN, ...ABLATION, ...TRIGGERS] as const;
export type Variant = (typeof VARIANTS)[number];

export const VARIANT_NAMES: Record<Variant, string> = {
  hoy: 'IA de hoy (línea base)',
  A: 'A · menos azar',
  B: 'B · memoria (movimientos de estado inútiles; apagada en la propuesta)',
  C: 'C · estado con valor relativo',
  D: 'D · cambio por desventaja (disparador D4, el del juego)',
  E: 'E · sacar la mejor al caer',
  F: 'F · objetos',
  G: 'G · todo junto',
  'G-A': 'G sin A (azar como hoy)',
  'G+B': 'G con B (la propuesta lleva la memoria apagada: esto la enciende)',
  'G-C': 'G sin C (estados con valores fijos)',
  'G-D': 'G sin D (sin cambio de criatura)',
  'G-E': 'G sin E (siguiente por orden)',
  'G-F': 'G sin F (sin objetos)',
  'G-R': 'G sin ataques revelados (la amenaza y el golpe esperado solo usan tus tipos)',
  D1: 'D1 · disparador anterior (amenaza ≥ 2 supuesta con tus tipos, la que entra no sufre más de ×1; sin refinamientos)',
  D2: 'D2 · como D1 pero solo con amenaza confirmada (ataque ya visto) y si tu golpe le quita ≥ 50 % de los PS que le quedan',
  D3: 'D3 · como D1 pero solo si la que entra resiste o es inmune (amenaza ≤ 0,5) y ataca ≥ 1,3 veces mejor que la que sale',
  'G·D1': 'G con el disparador anterior (D1) en lugar de D4',
  'G·mixto': 'G con D4 solo en el Alto Mando y el Campeón (los líderes altos, con el disparador anterior D1)',
};

/** Para probar tablas de parámetros sin tocar el código: SIM_AI_TABLE=<archivo.json> con `{ rol: { campo: valor } }` sobre `AI_PROPOSAL`. */
const OVERRIDES: Partial<Record<AiRole, Partial<AiRule>>> = process.env.SIM_AI_TABLE ? JSON.parse(readFileSync(process.env.SIM_AI_TABLE, 'utf8')) : {};
export const proposalFor = (role: AiRole): AiRule => ({ ...AI_PROPOSAL[role], ...OVERRIDES[role] });

/** El cambio de criatura de un rol con otro disparador (o `null` si el rol no cambia de criatura). Parte de la regla del rol sin los refinamientos de D4. */
function trigger(sw: SwitchRule | null, v: 'D1' | 'D2' | 'D3'): SwitchRule | null {
  if (!sw) return null;
  const { chance, max, cooldown, recallLock, threat, minHp } = sw;
  const base: SwitchRule = { chance, max, cooldown, recallLock, threat, minHp };
  const confirmed = { confirmed: true, koFraction: 0.5 };
  const duel = { maxInThreat: 0.5, betterBy: 1.3 };
  return v === 'D1' ? base : { ...base, ...(v === 'D2' ? confirmed : duel) };
}

/** La regla de un rol en una variante. */
export function ruleFor(role: AiRole, v: Variant): AiRule {
  const p = proposalFor(role);
  switch (v) {
    case 'hoy':
      return AI_TODAY_RULE;
    case 'A':
      return { ...AI_TODAY_RULE, randomMove: p.randomMove };
    case 'B':
      return { ...AI_TODAY_RULE, memory: true }; // la propuesta la lleva apagada: aquí se mide encendida
    case 'C':
      return { ...AI_TODAY_RULE, relativeStatus: p.relativeStatus };
    case 'D':
      return { ...AI_TODAY_RULE, switchOut: p.switchOut };
    case 'E':
      return { ...AI_TODAY_RULE, bestOnFaint: p.bestOnFaint };
    case 'F':
      return { ...AI_TODAY_RULE, bag: p.bag, healBelow: p.healBelow, cureAbove: p.cureAbove, itemChance: p.itemChance };
    case 'G':
      return p;
    case 'G-A':
      return { ...p, randomMove: AI_TODAY_RULE.randomMove };
    case 'G+B':
      return { ...p, memory: true };
    case 'G-C':
      return { ...p, relativeStatus: null };
    case 'G-D':
      return { ...p, switchOut: null };
    case 'G-E':
      return { ...p, bestOnFaint: 0 };
    case 'G-F':
      return { ...p, bag: {} };
    case 'G-R':
      return { ...p, useRevealed: false };
    case 'D1':
    case 'D2':
    case 'D3':
      return { ...AI_TODAY_RULE, switchOut: trigger(p.switchOut, v) };
    case 'G·D1':
      return { ...p, switchOut: trigger(p.switchOut, 'D1') };
    case 'G·mixto':
      return role === 'leaderLate' ? { ...p, switchOut: trigger(p.switchOut, 'D1') } : p;
  }
}
