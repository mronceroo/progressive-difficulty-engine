import { ALL_BIOMES, BIOMES, GYM_BIOMES, ITEMS, LEVEL_REWARDS } from './data';
import { eeveeTeamStatus } from './island';
import { createCreature, fullHeal, isFainted } from './creature';
import { NUZLOCKE_FREE_HEAL, runActive } from './nuzlocke';
import { rollWeather } from './weather';
import type { Biome, BiomeProgress, Creature, GameState } from './types';
import type { Rng } from './rng';
import { BAG_MAX, NAME_MAX, cleanText } from './limits';
import { msg, type Msg, type Param } from '../i18n';

export const SAVE_VERSION = 15;
export const STARTER_LEVEL = 5;

export function newGame(name: string, starterId: number, rng: Rng, now = Date.now()): GameState {
  const starter = createCreature(starterId, STARTER_LEVEL, rng);
  return {
    version: SAVE_VERSION,
    player: {
      name: cleanText(name, NAME_MAX) || 'Entrenador',
      xp: 0,
      money: 1500,
      wins: 0,
      captures: 0,
      shinies: 0,
      badges: [],
      unlocked: [],
      claimedLevel: 1,
      expShare: true,
    },
    shop: { window: 0, bought: {} },
    progress: {},
    team: [starter],
    box: [],
    bag: { pokeball: 5, pocion: 3 },
    dex: { seen: [starterId], caught: [starterId], shiny: [] },
    achv: {},
    clock: 0,
    biome: BIOMES[0].id,
    weather: rollWeather(rng, now, BIOMES[0].id),
    createdAt: now,
  };
}

/** Experiencia de entrenador necesaria para alcanzar un nivel. */
export function trainerXpForLevel(level: number): number {
  return TRAINER_XP_FACTOR * (level - 1) ** 2;
}

/** Cuánto cuesta cada nivel de entrenador (v3 duplicó el valor anterior, que era 15). */
export const TRAINER_XP_FACTOR = 30;
export const MAX_TRAINER_LEVEL = 40;

export function trainerLevel(xp: number): number {
  return Math.min(MAX_TRAINER_LEVEL, 1 + Math.floor(Math.sqrt(Math.max(0, xp) / TRAINER_XP_FACTOR)));
}

export function trainerProgress(xp: number): { level: number; pct: number } {
  const level = trainerLevel(xp);
  if (level >= MAX_TRAINER_LEVEL) return { level, pct: 1 };
  const lo = trainerXpForLevel(level);
  const hi = trainerXpForLevel(level + 1);
  return { level, pct: (xp - lo) / (hi - lo) };
}

export function getBiome(id: string): Biome {
  return ALL_BIOMES.find((b) => b.id === id) ?? BIOMES[0];
}

export function currentBiome(state: GameState): Biome {
  return getBiome(state.biome);
}

/**
 * El gimnasio anterior que hay que haber vencido para abrir un bioma o una ruta (la medalla del bioma con
 * gimnasio inmediatamente anterior). Solo el primer bioma no pide medalla.
 */
export function requiredGymBefore(biome: Biome): Biome | undefined {
  const i = BIOMES.findIndex((b) => b.id === biome.id);
  if (i < 0) return undefined;
  for (let j = i - 1; j >= 0; j--) if (BIOMES[j].gym) return BIOMES[j];
  return undefined;
}

export interface UnlockStatus {
  open: boolean;
  levelOk: boolean;
  /** Bioma con gimnasio cuya medalla falta (si es lo único que impide entrar). */
  needsBadgeFrom?: Biome;
}

export function unlockStatus(state: GameState, biome: Biome): UnlockStatus {
  const levelOk = trainerLevel(state.player.xp) >= biome.unlockLevel;
  const need = requiredGymBefore(biome);
  const missing = need && !state.player.badges.includes(need.id) ? need : undefined;
  const granted = state.player.unlocked.includes(biome.id);
  return { open: granted || (levelOk && !missing), levelOk, needsBadgeFrom: missing };
}

export function isBiomeUnlocked(state: GameState, biome: Biome): boolean {
  return unlockStatus(state, biome).open;
}

/**
 * Cobra las recompensas de todos los niveles de entrenador alcanzados que aún no se han cobrado.
 * Devuelve los mensajes de lo recibido (vacío si no había nada pendiente).
 */
export function claimLevelRewards(state: GameState): Msg[] {
  const level = trainerLevel(state.player.xp);
  const lines: Msg[] = [];
  for (const r of LEVEL_REWARDS) {
    if (r.level <= state.player.claimedLevel || r.level > level) continue;
    state.player.money += r.money;
    const parts: Param[] = [{ pl: 'common.coins', n: r.money }];
    for (const [id, qty] of Object.entries(r.items)) {
      const item = ITEMS[id];
      if (!item) continue;
      state.bag[id] = (state.bag[id] ?? 0) + qty;
      parts.push({ k: 'common.qtyItem', p: { qty, item: { it: id } } });
    }
    lines.push(msg('state.levelReward', { level: r.level, items: { list: parts } }));
  }
  state.player.claimedLevel = Math.max(state.player.claimedLevel, level);
  return lines;
}

export function hasAlive(team: readonly Creature[]): boolean {
  return team.some((c) => c.hp > 0);
}

export function healTeam(state: GameState): void {
  // carrera Nuzlocke: sin curación completa gratuita (`NUZLOCKE_FREE_HEAL`); si algún día la hubiera, solo curaría a las vivas
  if (state.nuzlocke && !NUZLOCKE_FREE_HEAL) return;
  for (const c of state.team) if (!state.nuzlocke || !isFainted(c)) fullHeal(c);
}

export function markSeen(state: GameState, speciesId: number): void {
  if (!state.dex.seen.includes(speciesId)) state.dex.seen.push(speciesId);
}

export function markCaught(state: GameState, speciesId: number): boolean {
  markSeen(state, speciesId);
  if (state.dex.caught.includes(speciesId)) return false;
  state.dex.caught.push(speciesId);
  return true;
}

/** Quita del inventario cualquier objeto desconocido (útil tras cambios de datos). */
export function sanitizeBag(bag: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, n] of Object.entries(bag)) {
    if (ITEMS[id] && Number.isFinite(n) && n > 0) out[id] = Math.min(BAG_MAX, Math.floor(n));
  }
  return out;
}

/** Progreso del jugador en un bioma (se crea vacío si aún no existe). */
export function progressOf(state: GameState, biomeId: string): BiomeProgress {
  return (state.progress[biomeId] ??= { wins: 0, caught: [] });
}

/** Revanchas al líder tras vencerlo sin tener todas las medallas; con todas, otras tantas más. */
export const FREE_REMATCHES = 2;
export const MAX_REMATCHES = FREE_REMATCHES * 2;

export interface RematchStatus {
  /** Revanchas ya ganadas. */
  done: number;
  /** Se puede desafiar ahora (hay medalla y quedan revanchas permitidas). */
  available: boolean;
  /** Si no está disponible: faltan medallas o ya se hicieron todas. */
  blocked?: 'medals' | 'max' | 'badge';
  /** Número de la próxima revancha (1..MAX_REMATCHES). */
  next: number;
}

/** Revanchas de un líder: 2 tras la medalla y otras 2 cuando tienes las medallas de todos los gimnasios. */
export function rematchStatus(state: GameState, biome: Biome): RematchStatus {
  const done = state.progress[biome.id]?.rematches ?? 0;
  const next = done + 1;
  if (!biome.gym || !state.player.badges.includes(biome.id)) return { done, available: false, blocked: 'badge', next };
  if (done >= MAX_REMATCHES) return { done, available: false, blocked: 'max', next };
  const all = GYM_BIOMES.every((b) => state.player.badges.includes(b.id));
  if (done >= FREE_REMATCHES && !all) return { done, available: false, blocked: 'medals', next };
  return { done, available: true, next };
}

export interface GymStatus {
  hasBadge: boolean;
  wins: number;
  species: number;
  needWins: number;
  needSpecies: number;
  open: boolean;
}

/** Estado del gimnasio de un bioma; null si es una ruta (sin gimnasio). */
export function gymStatus(state: GameState, biome: Biome): GymStatus | null {
  const g = biome.gym;
  if (!g) return null;
  const p = state.progress[biome.id] ?? { wins: 0, caught: [] };
  const hasBadge = state.player.badges.includes(biome.id);
  // En una carrera Nuzlocke solo se puede capturar el primer salvaje de cada zona: la condición de especies capturadas no se exige (`needSpecies` 0)
  const needSpecies = runActive(state) ? 0 : g.requireSpecies;
  const open = g.requireTeam === 'eevee' ? eeveeTeamStatus(state.team).ok : p.wins >= g.requireWins && p.caught.length >= needSpecies;
  return { hasBadge, wins: p.wins, species: p.caught.length, needWins: g.requireWins, needSpecies, open };
}
