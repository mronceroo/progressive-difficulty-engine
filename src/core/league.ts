import { GYM_BIOMES, ITEMS, SPECIES } from './data';
import { createCreature } from './creature';
import { DESIGN_CEILING, RIVAL_RULES, leagueBoost, rivalCeiling, type RivalRule } from './rivals';
import type { Rng } from './rng';
import type { Creature, GameState, LeagueState, Species, TypeId } from './types';

export interface LeagueMember {
  id: string;
  name: string;
  /** Tipos de los que sale su equipo. */
  types: TypeId[];
  /** Nivel central de su equipo. */
  level: number;
  /** Colores de su arena. */
  theme: { top: string; bottom: string; accent: string };
  /** Premio de la primera vez que se le vence. */
  reward: { money: number; items: Record<string, number> };
}

/** Cuatro del Alto Mando y, al final, el Campeón. */
export const LEAGUE: readonly LeagueMember[] = [
  {
    id: 'selene', name: 'Selene', types: ['ghost', 'dark'], level: 54,
    theme: { top: '#2a1a4a', bottom: '#120a24', accent: '#9a6ae8' },
    reward: { money: 4000, items: { ultraball: 5, elixir: 2 } },
  },
  {
    id: 'brunilda', name: 'Brunilda', types: ['fighting', 'rock', 'ground'], level: 55,
    theme: { top: '#4a2a1a', bottom: '#22120a', accent: '#d8803a' },
    reward: { money: 4000, items: { ultraball: 5, caramelo_raro: 1 } },
  },
  {
    id: 'ambar', name: 'Ámbar', types: ['fire', 'steel', 'electric'], level: 56,
    theme: { top: '#4a1a10', bottom: '#220a06', accent: '#f0602a' },
    reward: { money: 4000, items: { ultraball: 5, eter: 2 } },
  },
  {
    id: 'eolo', name: 'Eolo', types: ['flying', 'ice', 'psychic'], level: 57,
    theme: { top: '#1a3a5a', bottom: '#0a1626', accent: '#6ac8f8' },
    reward: { money: 4000, items: { ultraball: 5, caramelo_raro: 1 } },
  },
  {
    id: 'zenit', name: 'Zenit', types: ['dragon'], level: 58,
    theme: { top: '#4a3a10', bottom: '#201808', accent: '#ffcb3d' },
    reward: { money: 15000, items: { masterball: 1, caramelo_raro: 3 } },
  },
];

export const LEAGUE_SIZE = LEAGUE.length;
/** Premio por cada victoria cuando ya eres Campeón (solo una fracción del dinero). */
export const LEAGUE_REPEAT_MONEY = 0.3;
/** Historial del Salón de la Fama que se guarda. */
export const HALL_MAX = 10;

const TEAM_SIZE = 6;
const OFFSETS = [-3, -2, -1, 0, 1, 3];

const bst = (s: Species): number => Object.values(s.base).reduce((n, v) => n + v, 0);

/** Formas finales no legendarias, de mejor a peor por estadísticas base. */
const POOL: readonly Species[] = [...SPECIES.values()]
  .filter((s) => !s.legendary && !s.baby && !(s.evolves?.length) && Object.keys(s.base).length > 0)
  .sort((a, b) => bst(b) - bst(a) || a.id - b.id);

const typeKey = (s: Species): string => [...s.types].sort().join('/');

/** Equipos de cada miembro, fijos (se calculan una vez): las 6 formas finales más fuertes de sus tipos sin repetir entre miembros. */
const TEAMS: readonly (readonly number[])[] = (() => {
  const used = new Set<number>();
  const out: number[][] = [];
  for (const m of LEAGUE) {
    const mine = POOL.filter((s) => !used.has(s.id) && s.types.some((t) => m.types.includes(t)));
    const chosen: Species[] = [];
    if (m.id === 'zenit') {
      // el Campeón: dos dragones y el resto de los mejores con tipo principal distinto
      for (const s of mine.filter((x) => x.types.includes('dragon')).slice(0, 2)) chosen.push(s);
      const prim = new Set(chosen.map((s) => s.types[0]));
      for (const s of POOL) {
        if (chosen.length >= TEAM_SIZE) break;
        if (used.has(s.id) || chosen.includes(s) || prim.has(s.types[0])) continue;
        chosen.push(s);
        prim.add(s.types[0]);
      }
    } else {
      const keys = new Set<string>();
      for (const s of mine) {
        if (chosen.length >= TEAM_SIZE) break;
        if (keys.has(typeKey(s))) continue;
        chosen.push(s);
        keys.add(typeKey(s));
      }
      for (const s of mine) if (chosen.length < TEAM_SIZE && !chosen.includes(s)) chosen.push(s);
    }
    const rank = (x: Species): number => (m.id === 'zenit' && x.types.includes('dragon') ? 10000 : 0) + bst(x);
    chosen.sort((a, b) => rank(a) - rank(b) || a.id - b.id); // la más fuerte (en el Campeón, un dragón), la última
    for (const s of chosen) used.add(s.id);
    out.push(chosen.map((s) => s.id));
  }
  return out;
})();

/** Especies del equipo de un miembro (para mostrarlas sin crearlas). */
export function leagueSpecies(stage: number): readonly number[] {
  return TEAMS[stage] ?? [];
}

/** Niveles de diseño del equipo de un miembro: ya Campeón (`clears` > 0) suben 2, con el tope del diseño. */
export function leagueDesignLevels(stage: number, clears: number): number[] {
  const m = LEAGUE[stage];
  const bonus = clears > 0 ? 2 : 0;
  return OFFSETS.map((o) => Math.min(DESIGN_CEILING, m.level + o + bonus));
}

/**
 * Niveles del equipo de un miembro. Con el nivel de tu equipo (`teamLvl`) sigue por encima del diseño: todo el equipo sube lo
 * mismo (reglas de `rivals.ts`, con una escalera pequeña hacia el Campeón); sin él, son los de diseño. Nunca pasan del techo.
 */
export function leagueLevels(stage: number, clears: number, teamLvl?: number, rule: RivalRule = RIVAL_RULES.league): number[] {
  const design = leagueDesignLevels(stage, clears);
  if (teamLvl === undefined) return design;
  const avg = design.reduce((n, l) => n + l, 0) / design.length;
  const boost = leagueBoost(avg, teamLvl, stage, rule);
  return design.map((l) => Math.min(Math.max(l, rivalCeiling(teamLvl, rule.ceiling)), l + boost));
}

/**
 * Compensación de las habilidades en el equipo del Campeón (docs/INFORME_HABILIDADES_OLEADA2AC.md): su Slaking (289) conserva Pereza, que con las habilidades
 * encendidas lo hace perder un turno de cada dos y facilita el combate unos 4–5 puntos. Solo se aplica con `abilities` encendidas (apagadas, el equipo es el de siempre).
 */
const CHAMPION_SLAKING = 289;
const SLAKING_LEVELS = 2;

/** Nivel de una criatura con la compensación (+2, sin pasar del techo de los rivales: el del diseño o, con el nivel de tu equipo, el que le toca). */
const slakingLevel = (level: number, teamLvl: number | undefined, comp: boolean, rule: RivalRule): number =>
  comp ? Math.max(level, Math.min(level + SLAKING_LEVELS, teamLvl === undefined ? DESIGN_CEILING : rivalCeiling(teamLvl, rule.ceiling))) : level;

/** Variante de la Liga para un modo propio (el Desafío, `core/challenge.ts`): regla de niveles y objetos. Sin variante, la Liga es la de siempre. */
export interface LeagueVariant {
  rule?: RivalRule;
  /** Imán de su tipo en las seis criaturas de cada miembro (como el Campeón con habilidades). */
  allMagnets?: boolean;
}

/** Equipo de un miembro. El último lleva un imán de su tipo; el Campeón, además Restos y Baya Zidra; ya Campeón, más objetos. Con `abilitiesOn`, el Campeón lleva un imán de su tipo en las seis (sin Restos ni Baya Zidra) y su Slaking, además, +2 niveles. */
export function buildLeagueTeam(stage: number, clears: number, rng: Rng, teamLvl?: number, abilitiesOn = false, variant?: LeagueVariant): Creature[] {
  const rule = variant?.rule ?? RIVAL_RULES.league;
  const levels = leagueLevels(stage, clears, teamLvl, rule);
  const ids = TEAMS[stage] ?? [];
  const champion = LEAGUE[stage]?.id === 'zenit';
  return ids.map((id, i) => {
    const comp = abilitiesOn && champion && id === CHAMPION_SLAKING;
    const c = createCreature(id, slakingLevel(levels[i] ?? DESIGN_CEILING, teamLvl, comp, rule), rng);
    const last = i === ids.length - 1;
    const sp = SPECIES.get(id)!;
    const magnet = `iman_${sp.types[0]}`;
    // con habilidades encendidas el Campeón no lleva objetos defensivos (Restos, Baya Zidra): imán de su tipo en las seis
    if ((last || (abilitiesOn && champion) || variant?.allMagnets) && ITEMS[magnet]) c.held = magnet;
    else if (i === ids.length - 2 && (champion || clears > 0)) c.held = 'restos';
    else if (i === ids.length - 3 && (champion || clears > 0)) c.held = 'baya_zidra';
    return c;
  });
}

export const emptyLeague = (): LeagueState => ({ stage: 0, clears: 0, paid: 0, hall: [] });

export interface LeagueStatus {
  /** ¿Tienes las medallas de todos los gimnasios? */
  open: boolean;
  badges: number;
  total: number;
  /** Miembro al que toca vencer ahora (0..LEAGUE_SIZE-1). */
  stage: number;
  clears: number;
  hall: LeagueState['hall'];
}

export function leagueStatus(state: GameState): LeagueStatus {
  const l = state.league ?? emptyLeague();
  const badges = GYM_BIOMES.filter((b) => state.player.badges.includes(b.id)).length;
  return { open: badges >= GYM_BIOMES.length, badges, total: GYM_BIOMES.length, stage: Math.min(l.stage, LEAGUE_SIZE - 1), clears: l.clears, hall: l.hall };
}
