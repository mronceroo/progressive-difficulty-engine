/**
 * Encargos diarios y semanales (punto 7, docs/PLAN_FASE_1.md §6). Se generan a partir de la FECHA LOCAL del dispositivo y del entrenador (determinista),
 * y se GUARDAN ya generados (tipo, objetivo, avance, si se reclamó): así no cambian durante el día aunque tu partida avance. Se llaman «Encargos» para no
 * confundirlos con las «misiones de ruta» de `core/missions.ts`.
 *
 *  - 3 diarias y 2 semanales (semana ISO, desde el lunes), filtradas por tu progreso: nunca piden algo imposible (un bioma bloqueado, un tipo que no sale
 *    en lo que tienes abierto, un líder si aún no hay gimnasio).
 *  - Premios pequeños y con tope por tipo; se reclaman a mano, una sola vez cada uno.
 *  - Contra el reloj del dispositivo: se recuerda el último día visto y la fecha no retrocede (`last`): volver atrás en el reloj no regenera ni repite nada.
 *    Adelantarlo sí adelanta el día (local, sin servidor): por eso los premios son pequeños y topados.
 *  - El reloj (`now`) entra siempre como parámetro; los eventos del juego llegan por `noteQuest` desde el motor de combate y la interfaz.
 */
import { BIOMES, ITEMS, SPECIES } from './data';
import { addItem } from './items';
import { mulberry32 } from './rng';
import { clampInt } from './limits';
import { gymStatus, isBiomeUnlocked } from './state';
import { ISLAND_ID } from './island';
import { TYPE_IDS, type GameState, type QuestsState, type QuestType, type StoredQuest, type TypeId } from './types';

export type { QuestType };
export const QUEST_TYPES: readonly QuestType[] = ['win', 'capture', 'captureType', 'useItems', 'winBiome', 'leader'];
export type QuestKind = 'daily' | 'weekly';

export const DAILY_COUNT = 3;
export const WEEKLY_COUNT = 2;

export type Quest = StoredQuest;

export interface QuestReward {
  money: number;
  items: Record<string, number>;
}

/** Hechos del juego que avanzan los encargos. */
export type QuestEvent = { t: 'win'; biome?: string; gym?: boolean } | { t: 'capture'; types: readonly TypeId[] } | { t: 'item' };

// ---------------------------------------------------------------- fechas (locales)

const pad = (n: number): string => String(n).padStart(2, '0');

/** Día local del dispositivo, `AAAA-MM-DD`. */
export function localDay(now: number): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** ¿Es un día `AAAA-MM-DD` que existe? */
export function isDay(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return y >= 2000 && y <= 2999 && t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** Semana ISO (empieza el lunes; la semana 1 es la que contiene el primer jueves del año) de un día `AAAA-MM-DD`, como `AAAA-Www`. Solo aritmética UTC: no depende de la zona. */
export function isoWeekOf(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const wd = (date.getUTCDay() + 6) % 7; // lunes = 0
  date.setUTCDate(date.getUTCDate() - wd + 3); // el jueves de esa semana decide el año ISO
  const year = date.getUTCFullYear();
  const dayOfYear = Math.floor((date.getTime() - Date.UTC(year, 0, 1)) / 86_400_000); // desde 0
  return `${year}-W${pad(1 + Math.floor(dayOfYear / 7))}`;
}

export const isWeek = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/.test(v);

// ---------------------------------------------------------------- generación

/** Semilla estable de un periodo para un entrenador (el código de entrenador, o la fecha de creación si aún no tiene). */
function seedOf(s: GameState, kind: QuestKind, period: string): number {
  let h = 2166136261;
  for (const ch of `${s.player.tid ?? s.createdAt}|${kind}|${period}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h;
}

/** Biomas con entrenadores que ya tienes abiertos (sin la isla secreta). */
function openTrainerBiomes(s: GameState): string[] {
  return BIOMES.filter((b) => b.id !== ISLAND_ID && b.trainerClasses.length > 0 && isBiomeUnlocked(s, b)).map((b) => b.id);
}

/** Tipos de criatura que salen en lo que tienes abierto (para no pedir un tipo que no puedes capturar). */
function openTypes(s: GameState): TypeId[] {
  const out = new Set<TypeId>();
  for (const b of BIOMES) if (b.id !== ISLAND_ID && isBiomeUnlocked(s, b)) for (const sp of b.spawns) for (const t of SPECIES.get(sp.id)?.types ?? []) out.add(t);
  return TYPE_IDS.filter((t) => out.has(t));
}

/** ¿Hay algún líder al que combatir (gimnasio abierto o ya vencido, para la revancha)? */
function hasLeader(s: GameState): boolean {
  return BIOMES.some((b) => {
    if (!b.gym || b.id === ISLAND_ID) return false;
    const g = gymStatus(s, b);
    return !!g && (g.open || g.hasBadge);
  });
}

const RANGE: Record<QuestKind, Record<QuestType, [number, number]>> = {
  daily: { win: [2, 4], capture: [3, 5], captureType: [1, 3], useItems: [2, 4], winBiome: [1, 2], leader: [1, 1] },
  weekly: { win: [10, 16], capture: [12, 20], captureType: [5, 8], useItems: [8, 12], winBiome: [5, 8], leader: [1, 2] },
};

/** Los encargos de un periodo, sorteados con la semilla del entrenador y filtrados por lo que ya tiene abierto. Determinista. */
export function generateQuests(s: GameState, kind: QuestKind, period: string): Quest[] {
  const rng = mulberry32(seedOf(s, kind, period));
  const biomes = openTrainerBiomes(s);
  const types = openTypes(s);
  const pool: QuestType[] = ['win', 'capture', 'useItems'];
  if (types.length > 0) pool.push('captureType');
  if (biomes.length > 0) pool.push('winBiome');
  if (hasLeader(s)) pool.push('leader');
  const want = kind === 'daily' ? DAILY_COUNT : WEEKLY_COUNT;
  const out: Quest[] = [];
  const left = [...pool];
  while (out.length < want && left.length > 0) {
    const t = left.splice(Math.floor(rng() * left.length), 1)[0];
    const [lo, hi] = RANGE[kind][t];
    const q: Quest = { t, n: lo + Math.floor(rng() * (hi - lo + 1)), p: 0, c: false };
    if (t === 'captureType') q.a = types[Math.floor(rng() * types.length)];
    if (t === 'winBiome') q.a = biomes[Math.floor(rng() * biomes.length)];
    out.push(q);
  }
  return out;
}

/**
 * Pone los encargos al día: crea el estado la primera vez y regenera los del día o la semana que cambió. La fecha NO retrocede: si el reloj del dispositivo
 * va por detrás del último día visto, se sigue con el último día visto. Devuelve true si cambió algo (hay que guardar).
 */
export function ensureQuests(s: GameState, now: number): boolean {
  const today = localDay(now);
  const q = s.quests;
  const day = q && q.last > today ? q.last : today;
  const week = isoWeekOf(day);
  if (!q) {
    s.quests = { day, week, last: day, daily: generateQuests(s, 'daily', day), weekly: generateQuests(s, 'weekly', week) };
    return true;
  }
  let changed = false;
  if (q.day !== day) {
    q.day = day;
    q.daily = generateQuests(s, 'daily', day);
    changed = true;
  }
  if (q.week !== week) {
    q.week = week;
    q.weekly = generateQuests(s, 'weekly', week);
    changed = true;
  }
  if (q.last !== day) {
    q.last = day;
    changed = true;
  }
  return changed;
}

// ---------------------------------------------------------------- avance y premios

/** Anota un hecho del juego en los encargos de hoy y de la semana. No hace nada si aún no hay encargos. */
export function noteQuest(s: GameState, ev: QuestEvent): void {
  const q = s.quests;
  if (!q) return;
  for (const quest of [...q.daily, ...q.weekly]) {
    if (quest.p >= quest.n) continue;
    const hit =
      (ev.t === 'win' && (quest.t === 'win' || (quest.t === 'winBiome' && ev.biome !== undefined && quest.a === ev.biome) || (quest.t === 'leader' && !!ev.gym))) ||
      (ev.t === 'capture' && (quest.t === 'capture' || (quest.t === 'captureType' && !!quest.a && ev.types.includes(quest.a as TypeId)))) ||
      (ev.t === 'item' && quest.t === 'useItems');
    if (hit) quest.p += 1;
  }
}

/** Premio de un encargo (pequeño y con tope por tipo; el semanal vale unas cinco veces el diario). */
export function questReward(quest: Quest, kind: QuestKind): QuestReward {
  const daily: Record<QuestType, QuestReward> = {
    win: { money: 400, items: { pocion: 2 } },
    capture: { money: 300, items: { pokeball: 4 } },
    captureType: { money: 400, items: { superball: 2 } },
    useItems: { money: 300, items: { pocion: 1 } },
    winBiome: { money: 500, items: { superball: 1 } },
    leader: { money: 800, items: { superpocion: 1 } },
  };
  const weekly: Record<QuestType, QuestReward> = {
    win: { money: 2000, items: { hiperpocion: 2 } },
    capture: { money: 1800, items: { superball: 6 } },
    captureType: { money: 2200, items: { ultraball: 2 } },
    useItems: { money: 1500, items: { eter: 2 } },
    winBiome: { money: 2500, items: { revivir: 2 } },
    leader: { money: 3500, items: { hiperpocion: 3 } },
  };
  const r = (kind === 'daily' ? daily : weekly)[quest.t];
  return { money: r.money, items: { ...r.items } };
}

/** Reclama un encargo cumplido: paga su premio UNA sola vez. Devuelve el premio, o null si no está cumplido o ya se reclamó. */
export function claimQuest(s: GameState, kind: QuestKind, index: number): QuestReward | null {
  const list = s.quests?.[kind];
  const quest = list?.[index];
  if (!quest || quest.c || quest.p < quest.n) return null;
  quest.c = true;
  const reward = questReward(quest, kind);
  s.player.money += reward.money;
  for (const [id, n] of Object.entries(reward.items)) if (ITEMS[id]) addItem(s, id, n);
  return reward;
}

// ---------------------------------------------------------------- saneado

function cleanQuest(raw: unknown): Quest | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.t !== 'string' || !(QUEST_TYPES as readonly string[]).includes(r.t)) return null;
  const t = r.t as QuestType;
  const n = clampInt(r.n, 1, 99, 1);
  const q: Quest = { t, n, p: clampInt(r.p, 0, n, 0), c: r.c === true };
  if (t === 'captureType') {
    if (typeof r.a !== 'string' || !(TYPE_IDS as readonly string[]).includes(r.a)) return null;
    q.a = r.a;
  } else if (t === 'winBiome') {
    if (typeof r.a !== 'string' || !BIOMES.some((b) => b.id === r.a)) return null;
    q.a = r.a;
  }
  if (q.c && q.p < q.n) q.c = false; // no se puede haber reclamado sin cumplirlo
  return q;
}

/** Saneado de lo guardado o importado: fechas en formato fijo, tipos y parámetros de listas cerradas, números acotados, como mucho 3 + 2 encargos. */
export function cleanQuests(raw: unknown): QuestsState | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  if (!isDay(r.day) || !isWeek(r.week) || !isDay(r.last)) return undefined;
  const list = (v: unknown, max: number): Quest[] => (Array.isArray(v) ? v.map(cleanQuest).filter((q): q is Quest => q !== null).slice(0, max) : []);
  const last = r.last >= r.day ? r.last : r.day;
  return { day: r.day, week: r.week, last, daily: list(r.daily, DAILY_COUNT), weekly: list(r.weekly, WEEKLY_COUNT) };
}
