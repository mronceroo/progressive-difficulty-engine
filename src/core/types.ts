export const TYPE_IDS = [
  'normal', 'fire', 'water', 'grass', 'electric', 'bug', 'fairy', 'ghost',
  'rock', 'ground', 'poison', 'flying', 'dark', 'psychic', 'fighting',
  'ice', 'dragon', 'steel',
] as const;
export type TypeId = (typeof TYPE_IDS)[number];

export const STAT_KEYS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type Stats = Record<StatKey, number>;

export type MoveCategory = 'physical' | 'special' | 'status';

/** Estadísticas que suben o bajan en combate (etapas de -6 a +6). `acc` = precisión, `eva` = evasión. */
export const STAGE_KEYS = ['atk', 'def', 'spa', 'spd', 'spe', 'acc', 'eva'] as const;
export type StageKey = (typeof STAGE_KEYS)[number];
export type Stages = Partial<Record<StageKey, number>>;

/** Estados alterados. Desaparecen al terminar el combate. */
export const STATUS_IDS = ['psn', 'brn', 'par', 'slp', 'frz'] as const;
export type StatusId = (typeof STATUS_IDS)[number];

/** Sexo de una criatura (las que no tienen sexo no lo guardan). */
export type Gender = 'm' | 'f';

export interface Evolution {
  to: number;
  /** Evoluciona al alcanzar este nivel... */
  level?: number;
  /** ...o al usar este objeto (piedra). */
  item?: string;
  /** Solo evoluciona este sexo (Kirlia → Gallade, Snorunt → Froslass…). */
  gender?: Gender;
}

export interface Species {
  /** Número de Pokédex nacional; también se usa para localizar el sprite. */
  id: number;
  types: TypeId[];
  base: Stats;
  /** Octavos de hembra: 0 = solo macho, 8 = solo hembra, 4 = mitad y mitad; -1 = sin sexo. */
  genderRate: number;
  catchRate: number;
  baseExp: number;
  /** Habilidades normales (ranuras 1 y 2 de PokeAPI, por orden): ids de juego, p. ej. `swift_swim`. La de cada criatura se deriva de su `uid` (`core/abilities.ts`). */
  abilities: string[];
  /** [nivel, idMovimiento] */
  learnset: [number, string][];
  evolves?: Evolution[];
  legendary?: boolean;
  /** Cría (Pichu, Togepi…). */
  baby?: boolean;
}

/** Marcas de PokeAPI que usan las habilidades de la oleada 2a (`scripts/gen-move-flags.py`). */
export type MoveFlag = 'contact' | 'punch' | 'bite' | 'sound' | 'pulse' | 'powder';

export interface Move {
  id: string;
  type: TypeId;
  category: MoveCategory;
  power: number;
  accuracy: number;
  /** Usos máximos (puntos de poder). */
  pp: number;
  priority?: number;
  /** Estado que puede provocar (siempre, si es un movimiento de estado). */
  effect?: { status: StatusId; chance: number };
  /** Sube o baja estadísticas de quien lo usa (`self`) o del rival (`foe`), con esta probabilidad (%). */
  stages?: { who: 'self' | 'foe'; chance: number; changes: Stages };
  /** Probabilidad (%) de que el rival retroceda y pierda el turno. */
  flinch?: number;
  /** Probabilidad (%) de confundir al rival. */
  confuse?: number;
  /** Positivo: el usuario recupera ese % del daño que hace. Negativo: sufre ese % del daño como retroceso. */
  drain?: number;
  /** Ataque de estado que cura ese % de los PS máximos del usuario. */
  heal?: number;
  /** Etapas extra de probabilidad de golpe crítico (3 = siempre). */
  crit?: number;
  /** Golpea entre `min` y `max` veces; `power` es la de cada golpe. */
  hits?: [number, number];
  /** Solo funciona en el primer turno que la criatura pasa en combate (Sorpresa). */
  firstTurn?: boolean;
  /** Solo funciona si el rival está dormido (Comesueños). */
  needsSleep?: boolean;
  /** Marcas del movimiento (contacto, puñetazo, mordisco, sonido, pulso, polvo). */
  flags?: readonly MoveFlag[];
}

export interface Creature {
  uid: string;
  species: number;
  level: number;
  /** Experiencia total acumulada. */
  exp: number;
  hp: number;
  moves: string[];
  /** PP que le quedan a cada movimiento (mismo orden que `moves`); si falta, tiene todos. Se guarda. */
  pp?: number[];
  /** Variocolor (muy poco frecuente). Se guarda. */
  shiny?: boolean;
  /** Sexo; si falta en una criatura con sexo, se deduce de su identificador. Se guarda. */
  gender?: Gender;
  /** Ataques que quiere aprender pero para los que no tenía hueco: el jugador decide cuál olvidar. Se guarda. */
  pending?: string[];
  /** Ataques que conoció o rechazó y ya no tiene: son los únicos que el Recordador puede enseñar de nuevo. Se guarda. */
  forgotten?: string[];
  /** Objeto equipado (id de un objeto `held`). Sale de la mochila al equiparlo. Se guarda. */
  held?: string;
  /** Hasta cuándo está bloqueada por una oferta de intercambio abierta (ms). Se guarda. */
  lock?: { id: string; until: number };
  /** Recibida por intercambio: `pending` mientras espera la confirmación final (inerte), `done` ya activa. Se guarda. */
  trade?: { id: string; state: 'pending' | 'done' };
  /** Veneno, quemadura y parálisis duran hasta curarlos (se guardan); sueño y congelación solo durante el combate. */
  status?: StatusId;
  sleepTurns?: number;
  /** Mote puesto por el jugador (guardado v15). Ausente = se muestra la especie. No viaja en el intercambio. */
  nick?: string;
}

export const WEATHER_IDS = [
  'clear', 'sun', 'rain', 'storm', 'sandstorm', 'overcast', 'fog', 'snow', 'cyclone', 'aurora', 'eclipse',
] as const;
export type WeatherKind = (typeof WEATHER_IDS)[number];

export interface WeatherDef {
  /** Multiplicador del peso al sortear el clima, según el bioma actual. */
  affinity?: Record<string, number>;
  mult: Partial<Record<TypeId, number>>;
  boost: Partial<Record<TypeId, number>>;
  weight: number;
  minutes: [number, number];
}

export type ItemKind = 'ball' | 'heal' | 'revive' | 'cure' | 'pp' | 'lure' | 'stone' | 'candy' | 'key' | 'held' | 'disc';

/** Qué hace un objeto equipable (`kind: 'held'`) mientras lo lleva una criatura. */
export interface HeldDef {
  /** Multiplica el daño de sus ataques de una categoría (Cinta Fuerza, Gafas) o de un tipo (imanes). */
  boost?: { category?: 'physical' | 'special'; type?: TypeId; mult: number };
  /** Recupera 1/16 de los PS máximos al final de cada turno. */
  leftovers?: boolean;
  /** Baya: se consume sola una vez. `heal` cura ese % de los PS máximos al bajar del 50 %; `cure` quita un estado. */
  berry?: { kind: 'heal'; pct: number } | { kind: 'cure' };
  /** Impide evolucionar (Piedra Eterna). */
  noEvolve?: boolean;
}

export interface Item {
  id: string;
  kind: ItemKind;
  price: number;
  ballMult?: number;
  heal?: number;
  revive?: number;
  /** PP que devuelve a cada movimiento (`restorePp`), o todos si es 0. */
  restorePp?: number;
  /** Dibujo genérico de los objetos clave (forma y color). */
  art?: { shape: string; color: string };
  /** Cómo se vende: siempre, rotando cada pocas horas o una sola vez. */
  shop?: 'always' | 'rotating' | 'once' | 'magnet' | 'disc';
  /** Solo `kind: 'disc'`: el movimiento que enseña (id de `MOVES`). El id del objeto es siempre `disco_<movimiento>`. */
  teaches?: string;
  /** Solo `kind: 'disc'`: medallas necesarias para que entre en la tienda de discos (0 / 4 / 8 / 12). */
  tier?: number;
  /** Efecto al equiparlo (solo `kind: 'held'`). */
  held?: HeldDef;
}

export interface LevelReward {
  level: number;
  money: number;
  items: Record<string, number>;
}

export type TileKind = 'grass' | 'forest' | 'rocks' | 'mist' | 'waves' | 'lava' | 'snow' | 'sand' | 'swamp' | 'circuit' | 'garden' | 'arena' | 'clouds' | 'deep';

export interface GymDef {
  /** Nombre propio del líder (no se traduce). Título, medalla y presentación: claves gym.<bioma>.* */
  leader: string;
  /** Entrenadores que hay que vencer en este bioma. */
  requireWins: number;
  /** Especies distintas que hay que capturar en este bioma. */
  requireSpecies: number;
  /** En vez de entrenadores y especies: hay que llevar un equipo de 6 formas de Eevee distintas. */
  requireTeam?: 'eevee';
  team: { id: number; level: number }[];
  reward: { money: number; items: Record<string, number> };
}

export const LEGEND_ANIMS = ['storm', 'flame', 'frost', 'ocean', 'earth', 'sky', 'psychic', 'shadow', 'nature', 'cosmic'] as const;
export type LegendAnim = (typeof LEGEND_ANIMS)[number];

export interface LegendaryDef {
  id: number;
  /** Bioma donde aparece. */
  biome: string;
  level: number;
  /** Probabilidad por casilla cuando se cumplen las condiciones. */
  chance: number;
  /** Objeto clave necesario (se consume al aparecer). */
  key: string;
  /** Clima necesario; si falta, vale cualquiera. */
  weather?: WeatherKind;
  /** Medallas mínimas. */
  minBadges?: number;
  /** Criaturas capturadas mínimas (Pokédex). */
  minCaught?: number;
  /** Otras especies que hay que haber capturado antes. */
  needs?: number[];
  /** Plantilla de animación de su aparición. */
  anim: LegendAnim;
}

export interface DropDef {
  item: string;
  chance: number;
  types?: TypeId[];
  biome?: string;
  minBadges?: number;
  minCaught?: number;
}

/** Bioma. Su nombre y su descripción son las claves biome.<id>.name / .desc de los diccionarios. */
export interface Biome {
  id: string;
  unlockLevel: number;
  level: [number, number];
  tile: TileKind;
  theme: { top: string; bottom: string; accent: string };
  trainerClasses: string[];
  spawns: { id: number; w: number }[];
  /** Solo los biomas «grandes» tienen gimnasio; las rutas intermedias no. */
  gym?: GymDef;
  /** Tema y ambiente sonoro prestados de otro bioma (las rutas suenan como su vecino). */
  sound?: string;
}

export interface BiomeProgress {
  /** Entrenadores vencidos en este bioma. */
  wins: number;
  /** Especies distintas capturadas en este bioma. */
  caught: number[];
  /** Revanchas ya ganadas al líder del bioma. */
  rematches?: number;
  /** Recompensa de la misión de la ruta ya cobrada. */
  claimed?: boolean;
  /** Guardián de la ruta ya vencido (`core/boss.ts`, guardado v14). Solo `true`, solo en rutas y nunca en una carrera Nuzlocke. */
  boss?: true;
}

/** Una entrada del Salón de la Fama: el equipo con el que te coronaste. */
export interface HallEntry {
  n: number;
  at: number;
  team: { species: number; level: number; shiny?: boolean; nick?: string }[];
}

export interface LeagueState {
  /** Miembros vencidos en la racha actual (0..4); vuelve a 0 al perder o al coronarte. */
  stage: number;
  /** Veces que te has coronado Campeón. */
  clears: number;
  /** Miembros cuyo premio de primera vez ya se cobró. */
  paid: number;
  hall: HallEntry[];
}

/** Tipos de encargo (`core/quests.ts`). */
export type QuestType = 'win' | 'capture' | 'captureType' | 'useItems' | 'winBiome' | 'leader';

/** Un encargo guardado: tipo, objetivo, parámetro (tipo de criatura o bioma), avance y si ya se reclamó. */
export interface StoredQuest {
  t: QuestType;
  n: number;
  a?: string;
  p: number;
  c: boolean;
}

/** Encargos diarios y semanales ya generados (`core/quests.ts`): día y semana locales, el último día visto (la fecha no retrocede) y los encargos. */
export interface QuestsState {
  day: string;
  week: string;
  last: string;
  daily: StoredQuest[];
  weekly: StoredQuest[];
}

export interface GameState {
  version: number;
  player: {
    name: string;
    /** Puntos de experiencia de entrenador (determinan el nivel y los biomas). */
    xp: number;
    money: number;
    wins: number;
    captures: number;
    /** Título elegido (el id de un logro ya conseguido). Solo cosmético: no viaja en el intercambio. */
    title?: string;
    /** Criaturas variocolor capturadas (no cuenta las recibidas por intercambio). Se guarda: no se puede deducir del equipo y la caja, porque se pueden liberar. */
    shinies: number;
    /** Ids de los biomas cuyo gimnasio se ha superado. */
    badges: string[];
    /** Biomas abiertos de forma permanente (por nivel o por partidas antiguas). */
    unlocked: string[];
    /** Último nivel de entrenador cuya recompensa ya se cobró. */
    claimedLevel: number;
    /** Repartir Experiencia activado. */
    expShare: boolean;
    /** Código propio de entrenador para los intercambios (se crea la primera vez que hace falta). */
    tid?: string;
  };
  /** Tienda rotativa: ventana de tiempo actual y unidades compradas en ella. */
  shop: { window: number; bought: Record<string, number> };
  /** Progreso por bioma (para abrir los gimnasios). */
  progress: Record<string, BiomeProgress>;
  team: Creature[];
  box: Creature[];
  bag: Record<string, number>;
  /** `shiny`: especies de las que se ha tenido alguna vez un ejemplar variocolor (capturado, evolucionado o recibido por intercambio). Siempre dentro de `caught`. */
  dex: { seen: number[]; caught: number[]; shiny: number[] };
  /** Encargos diarios y semanales (`core/quests.ts`). Sin él, aún no se han generado. */
  quests?: QuestsState;
  /** El rival, parte A (`core/rival.ts`): etapa en la que está y lo ya hecho en cada una (regalos, curas, duelos). Sin él, aún no te ha conocido. */
  rival?: RivalState;
  /** Solo en una carrera Nuzlocke (`core/nuzlocke.ts`, guardado v12): sus reglas y su cementerio. Sin él, es una partida real. */
  nuzlocke?: NuzlockeState;
  /** Modo Desafío (`core/challenge.ts`, guardado v13): rango más alto superado y el intento en curso. Sin él, aún no se ha empezado. Nunca existe en una carrera Nuzlocke. */
  challenge?: ChallengeState;
  /** Torre infinita (`core/tower.ts`): mejor piso, piso actual, último punto de control e hitos reclamados. Sin él, no se ha empezado. */
  tower?: { best: number; floor: number; checkpoint: number; claimed: number[] };
  /** Espera de la Enfermera Joy (guardado v15): segundos de juego activo que faltan para que pueda volver. Ausente = disponible. */
  joy?: { left: number };
  /** Segundos de juego ACTIVO acumulados (la fase del día y la noche es `clock % DAY_CYCLE`, `core/daynight.ts`). Una partida nueva empieza al amanecer (0). */
  clock: number;
  /** Logros conseguidos: id (lista cerrada, `core/achievements.ts`) → instante en ms. 0 = ya cumplido al migrar a la v7. */
  achv: Record<string, number>;
  biome: string;
  /** Bioma «normal» en el que estabas antes de entrar a la isla secreta (para volver cuando se desvanece). */
  lastBiome?: string;
  weather: { kind: WeatherKind; until: number };
  /** Señuelo activo: favorece a un tipo en los próximos `left` encuentros salvajes. */
  lure?: { type: TypeId; left: number };
  /** Intercambios: ofertas propias, aceptadas y códigos ya usados. */
  trade?: TradeState;
  league?: LeagueState;
  createdAt: number;
}

/** Estado del rival (Demo Traka): etapa más alta presentada y las etapas en las que ya dio su regalo, ya curó al salir de un gimnasio y ya hubo duelo amistoso. */
export interface RivalState {
  stage: number;
  gift: number[];
  cure: number[];
  duel: number[];
}

/** Progreso del Modo Desafío: `best` = rango más alto superado (0 = ninguno); `attempt` = el intento en curso (rango y miembro de la Liga al que toca, 0–4). */
export interface ChallengeState {
  best: number;
  attempt?: { rank: number; stage: number };
}

/** Cómo acaba una carrera: en marcha, ganada (Campeón), perdida (equipo entero caído o combate abandonado) o abandonada por el jugador. */
export type NuzlockeStatus = 'active' | 'won' | 'lost' | 'abandoned';

/** Una criatura muerta en la carrera (el cementerio). `kind` = dónde cayó. */
export interface Fallen {
  species: number;
  level: number;
  shiny?: boolean;
  gender?: 'm' | 'f';
  /** Mote que llevaba al caer (guardado v15, opcional). Ausente = se muestra la especie. */
  nick?: string;
  zone: string;
  kind: 'wild' | 'trainer' | 'gym' | 'league';
}

/** Marca del combate en curso (se guarda al empezar y se quita al cerrarlo: si queda al reabrir, el combate se abandonó). `slot` = era el encuentro de la zona. */
export interface NuzlockeBattleMark {
  kind: Fallen['kind'];
  zone: string;
  slot: boolean;
}

export interface NuzlockeState {
  status: NuzlockeStatus;
  startedAt: number;
  /** Zonas (ids de bioma) cuyo encuentro ya se resolvió: capturado o gastado. */
  zones: Record<string, 'caught' | 'spent'>;
  graveyard: Fallen[];
  /** Muertes totales (el cementerio guarda solo las últimas). */
  deaths: number;
  battle?: NuzlockeBattleMark;
  /** Versión de las reglas (un tope de nivel por líder, opcional, sería la 2). */
  rules: 1;
}

/** Una oferta que he emitido: mi criatura queda reservada hasta que `expires` o hasta que la confirmo. */
export interface TradeOut {
  id: string;
  uid: string;
  species: number;
  /** Código de la oferta, para volver a verlo o compartirlo mientras sigue abierta. */
  code: string;
  expires: number;
  status: 'open' | 'released' | 'cancelled';
  /** Quién la aceptó y el código final que le di (solo si `released`). */
  to?: string;
  toName?: string;
  release?: string;
}

/** Una oferta que he aceptado: la criatura espera, inerte, en mi caja. */
export interface TradeIn {
  id: string;
  from: string;
  fromName: string;
  uid: string;
  species: number;
  expires: number;
  /** Mi código de aceptación (para volver a enviarlo). */
  accept: string;
  status: 'accepted' | 'done' | 'discarded';
}

export interface TradeState {
  out: TradeOut[];
  inn: TradeIn[];
  /** Ofertas recibidas ya vistas (aceptadas o rechazadas): cada código vale una sola vez. */
  seen: string[];
}
