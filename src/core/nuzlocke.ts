/**
 * Modo Nuzlocke, carrera paralela (docs/DISENO_NUZLOCKE.md). Una carrera es una partida completa e independiente (`GameState` con un bloque `nuzlocke`),
 * guardada en `salvaje:nz` y sellada con `PKNZ1.`; la partida real no la conoce. Este archivo tiene el formato del bloque, su saneado y las constantes
 * de las reglas; las reglas en sí (encuentro de cada zona, muertes, victoria y derrota) están más abajo.
 */
import { ALL_BIOMES, SPECIES } from './data';
import { NICK_MAX, clampInt, cleanText } from './limits';
import type { FeatureOverrides } from '../config/features';
import type { Fallen, GameState, NuzlockeBattleMark, NuzlockeState, NuzlockeStatus } from './types';

/** Curación completa gratuita en la carrera (la regla de curación): NO la hay. Es el único sitio que la decide y no se guarda en la partida, así que
 *  cambiarla no migra nada. La consulta `healTeam` (`core/state.ts`); con `true` curaría a las criaturas vivas, nunca resucitaría a una enterrada. */
export const NUZLOCKE_FREE_HEAL = false;

/** Funciones que rigen SIEMPRE dentro de la carrera (el juego final: habilidades, día y noche automático y encargos encendidos). Torre, rival y Desafío, apagados por las reglas. */
export const NUZLOCKE_FEATURES: Readonly<FeatureOverrides> = Object.freeze({ tower: false, rival: false, challenge: false, alphas: false, bosses: false });

/** Cuántas muertes guarda el cementerio (el contador `deaths` no tiene tope). */
export const GRAVEYARD_MAX = 200;

/** Trofeos de la carrera (ámbito «dispositivo»): lista cerrada. Solo se anotan en `salvaje:meta` y, con el botón, en la partida real. */
export const NZ_TROPHIES = ['nz-campeon', 'nz-pocas-bajas', 'nz-sin-bajas'] as const;
export type NzTrophy = (typeof NZ_TROPHIES)[number];
export const isTrophy = (id: unknown): id is NzTrophy => typeof id === 'string' && (NZ_TROPHIES as readonly string[]).includes(id);

/** Dos muertes o menos cuentan como «pocas bajas». */
export const FEW_DEATHS = 2;

const STATUSES: readonly NuzlockeStatus[] = ['active', 'won', 'lost', 'abandoned'];
const KINDS: readonly Fallen['kind'][] = ['wild', 'trainer', 'gym', 'league'];

export function newRun(now: number): NuzlockeState {
  return { status: 'active', startedAt: now, zones: {}, graveyard: [], deaths: 0, rules: 1 };
}

/** ¿Es una carrera en marcha? (Terminada, sus reglas ya no actúan: solo queda el resumen.) */
export const runActive = (s: GameState): s is GameState & { nuzlocke: NuzlockeState } => s.nuzlocke?.status === 'active';

function cleanFallen(raw: unknown): Fallen | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.species !== 'number' || !SPECIES.has(r.species)) return null;
  if (typeof r.zone !== 'string' || !ALL_BIOMES.some((b) => b.id === r.zone)) return null;
  if (!KINDS.includes(r.kind as Fallen['kind'])) return null;
  const out: Fallen = { species: r.species, level: clampInt(r.level, 1, 99, 1), zone: r.zone, kind: r.kind as Fallen['kind'] };
  if (r.shiny === true) out.shiny = true;
  if (r.gender === 'm' || r.gender === 'f') out.gender = r.gender;
  const nick = cleanText(r.nick, NICK_MAX);
  if (nick) out.nick = nick;
  return out;
}

function cleanMark(raw: unknown): NuzlockeBattleMark | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const r = raw as Record<string, unknown>;
  if (!KINDS.includes(r.kind as Fallen['kind']) || typeof r.zone !== 'string' || !ALL_BIOMES.some((b) => b.id === r.zone)) return undefined;
  return { kind: r.kind as Fallen['kind'], zone: r.zone, slot: r.slot === true };
}

/** Saneado del bloque: lista cerrada de estados y de zonas, límites en todo, campos desconocidos descartados. Devuelve undefined si no es una carrera. */
export function cleanNuzlocke(raw: unknown): NuzlockeState | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  if (!STATUSES.includes(r.status as NuzlockeStatus)) return undefined;
  const zones: NuzlockeState['zones'] = {};
  if (typeof r.zones === 'object' && r.zones !== null && !Array.isArray(r.zones)) {
    for (const b of ALL_BIOMES) {
      const v = (r.zones as Record<string, unknown>)[b.id];
      if (v === 'caught' || v === 'spent') zones[b.id] = v;
    }
  }
  const graveyard = (Array.isArray(r.graveyard) ? r.graveyard : [])
    .map(cleanFallen)
    .filter((f): f is Fallen => f !== null)
    .slice(-GRAVEYARD_MAX);
  const out: NuzlockeState = {
    status: r.status as NuzlockeStatus,
    startedAt: Number.isFinite(r.startedAt) ? Math.max(0, Number(r.startedAt)) : 0,
    zones,
    graveyard,
    deaths: clampInt(r.deaths, graveyard.length, 999_999, graveyard.length),
    rules: 1,
  };
  const mark = cleanMark(r.battle);
  if (mark) out.battle = mark;
  return out;
}

// ------------------------------------------------------------------ reglas

export type BattleResultNz = 'win' | 'lose' | 'flee' | 'caught';

/** Qué tipo de combate es, para la marca y el cementerio. */
export function fallenKind(kind: 'wild' | 'trainer', opts: { gymBiome?: string; league?: number }): Fallen['kind'] {
  if (kind === 'wild') return 'wild';
  if (opts.league !== undefined) return 'league';
  return opts.gymBiome ? 'gym' : 'trainer';
}

/**
 * Al EMPEZAR un combate de una carrera activa: decide si se puede capturar y deja la marca de combate (se guarda con la partida; si queda al reabrir, el combate
 * se abandonó, `recoverRun`). El encuentro de una zona es su primer combate salvaje, salvo legendarios (nunca gastan la ranura y se pueden capturar) y salvajes de
 * una especie ya capturada en la carrera (cláusula de duplicados: no gastan la ranura y no se capturan). No consume azar.
 */
export function beginRunBattle(
  state: GameState & { nuzlocke: NuzlockeState },
  kind: 'wild' | 'trainer',
  enemy: { species: number },
  opts: { gymBiome?: string; league?: number; legendary?: boolean } = {},
): { catchable: boolean } {
  const run = state.nuzlocke;
  const zone = state.biome;
  let slot = false;
  let catchable = false;
  if (kind === 'wild') {
    if (opts.legendary) catchable = true;
    else if (run.zones[zone] === undefined && !state.dex.caught.includes(enemy.species)) slot = catchable = true;
  }
  run.battle = { kind: fallenKind(kind, opts), zone, slot };
  return { catchable };
}

/** Entierra a las criaturas del equipo y de la caja con 0 PS: pasan al cementerio y su objeto vuelve a la mochila. Devuelve cuántas. Si cae todo el equipo, la carrera está perdida
 *  (el equipo se queda como está para poder enseñar el resumen). */
export function buryFallen(state: GameState & { nuzlocke: NuzlockeState }, kind: Fallen['kind'], zone: string): number {
  const run = state.nuzlocke;
  const down = [...state.team, ...state.box].filter((c) => c.hp <= 0);
  if (down.length === 0) return 0;
  for (const c of down) {
    const f: Fallen = { species: c.species, level: c.level, zone, kind };
    if (c.shiny) f.shiny = true;
    if (c.gender) f.gender = c.gender;
    if (c.nick) f.nick = c.nick;
    run.graveyard.push(f);
    run.deaths += 1;
  }
  run.graveyard = run.graveyard.slice(-GRAVEYARD_MAX);
  if (state.team.every((c) => c.hp <= 0)) {
    run.status = 'lost';
    return down.length;
  }
  for (const c of down) if (c.held) state.bag[c.held] = (state.bag[c.held] ?? 0) + 1;
  state.team = state.team.filter((c) => c.hp > 0);
  state.box = state.box.filter((c) => c.hp > 0);
  return down.length;
}

/**
 * Al CERRAR un combate de una carrera (la interfaz lo llama cuando ya se ha terminado de enseñar): resuelve el encuentro de la zona (capturado o gastado), quita la
 * marca, entierra a las caídas y decide si la carrera se ha ganado (Campeón vencido por primera vez) o perdido (equipo entero caído). Idempotente.
 */
export function settleBattle(state: GameState, result: BattleResultNz | undefined): void {
  if (!runActive(state)) return;
  const run = state.nuzlocke;
  const mark = run.battle;
  if (mark?.slot) run.zones[mark.zone] = result === 'caught' ? 'caught' : 'spent';
  delete run.battle;
  buryFallen(state, mark?.kind ?? 'wild', mark?.zone ?? state.biome);
  if (run.status === 'active' && mark?.kind === 'league' && result === 'win' && (state.league?.clears ?? 0) >= 1) run.status = 'won';
}

/** Qué pasó con un combate abandonado (se cerró la pestaña con la marca puesta). */
export type Abandoned = 'fled' | 'lost';

/**
 * Al cargar una carrera (invariante I2): si queda la marca de un combate, se abandonó. Un salvaje cuenta como huido (si era el encuentro de la zona, la ranura se
 * gasta); un entrenador, gimnasio, Liga o Campeón, como combate perdido (la carrera se da por perdida). Además se entierra cualquier criatura con 0 PS que hubiera.
 */
export function recoverRun(state: GameState): Abandoned | null {
  if (!runActive(state)) return null;
  const run = state.nuzlocke;
  const mark = run.battle;
  let out: Abandoned | null = null;
  if (mark) {
    delete run.battle;
    if (mark.kind === 'wild') {
      if (mark.slot) run.zones[mark.zone] = 'spent';
      out = 'fled';
    } else {
      run.status = 'lost';
      out = 'lost';
    }
  }
  if (run.status === 'active') buryFallen(state, mark?.kind ?? 'wild', mark?.zone ?? state.biome);
  return out;
}

/** Trofeos que da una carrera ganada. */
export function trophiesOf(run: NuzlockeState): NzTrophy[] {
  if (run.status !== 'won') return [];
  const out: NzTrophy[] = ['nz-campeon'];
  if (run.deaths <= FEW_DEATHS) out.push('nz-pocas-bajas');
  if (run.deaths === 0) out.push('nz-sin-bajas');
  return out;
}
