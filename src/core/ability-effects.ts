/**
 * Efectos de las habilidades en combate (docs/PLAN_HABILIDADES.md §4): funciones puras por gancho, sin estado ni azar. El motor (`battle.ts`) las llama
 * solo con la función «Habilidades» encendida; apagada, no se llama a ninguna y los combates son los de antes, uno a uno.
 *
 * OLEADA 1 (35 habilidades, las más repartidas entre las 721 especies que el motor ya puede representar, 462 especies con al menos una):
 *   Entrada ........ intimidate
 *   Inmunidad ...... levitate, water_absorb, flash_fire, lightning_rod, sap_sipper
 *   Ataque ......... overgrow, blaze, torrent, swarm, guts, hustle, technician, sniper
 *   Defensa ........ sturdy, thick_fat, shell_armor
 *   Estados ........ shed_skin, own_tempo, synchronize, natural_cure, hydration, early_bird, insomnia, limber, inner_focus
 *   Velocidad ...... chlorophyll, swift_swim
 *   Precisión ...... keen_eye, compound_eyes, sand_veil, snow_cloak
 *   Bajadas ........ clear_body, hyper_cutter
 *   Fin de turno ... ice_body
 *
 * OLEADA 1b (31 más, con ganchos que ya existían; cada grupo es un commit aparte):
 *   Defensa ........ battle_armor, solid_rock, filter, heatproof, fur_coat, wonder_guard, marvel_scale, white_smoke
 *   Ataque ......... huge_power, pure_power, adaptability, reckless, sheer_force, tinted_lens, skill_link, no_guard
 *   Absorción ...... volt_absorb, motor_drive, storm_drain, dry_skin
 *   Estados ........ immunity, vital_spirit, water_veil, magma_armor, poison_heal, magic_guard
 *   Velocidad y fin de turno ... speed_boost, sand_rush, slush_rush, rain_dish, regenerator
 *   Retroceso ...... rock_head (se omitió de la lista de 31 por descuido; commit propio)
 *
 * OLEADA 2a (contacto y marcas de movimiento; datos `flags` de `moves.json`):
 *   Contacto ....... static, flame_body, poison_point, effect_spore, rough_skin, iron_barbs, aftermath, poison_touch, stench
 *   Marcas ......... tough_claws, iron_fist, strong_jaw, mega_launcher (potencia), soundproof, overcoat (inmunidad), liquid_ooze (drenaje)
 *   Efectos y tipo . shield_dust, serene_grace, super_luck, scrappy, normalize, refrigerate
 *
 * OLEADA 2c (estadísticas, KO, velocidad, objetos, huida y entrada; cada grupo es un commit aparte):
 *   Estadísticas I . moxie, justified, competitive, defiant, steadfast, weak_armor, anger_point, download, simple, contrary, unaware, big_pecks
 *   Velocidad y turno  tangled_feet, quick_feet, truant, defeatist, slow_start, stall, unburden
 *   Objetos ........ klutz, gluttony, cheek_pouch, unnerve
 *   Huida y captura  arena_trap, shadow_tag, magnet_pull, run_away
 *   Entrada ........ pressure (PP), anticipation, forewarn, frisk (avisos al entrar)
 *
 * OLEADA 2b (clima de combate, docs/PLAN_HABILIDADES.md §15; el clima del combate vive en `Battle.fieldWeather` y nunca toca el del mundo):
 *   Fijan el clima .. drizzle, drought, sand_stream, snow_warning (5 turnos) · lo anulan: cloud_nine, air_lock
 *   Dependen de él .. solar_power, sand_force, leaf_guard, flower_gift, forecast, wind_rider
 *
 * OLEADA 3 (docs/PLAN_HABILIDADES.md §19; efectos que viven en el estado del COMBATE, nunca en la criatura ni en la partida; cada grupo es un commit aparte):
 *   Ataque ......... rivalry, sharpness, fairy_aura, dark_aura, aura_break
 *   Tras el golpe .. mummy, color_change, cursed_body, magician (roba el objeto), sticky_hold (lo impide); todo solo durante el combate
 *   Turnos y estados prankster (prioridad de los movimientos de estado), bad_dreams (el rival dormido pierde PS), wonder_skin (los movimientos de estado le aciertan menos)
 *   Copiar ......... trace (adaptada: solo al empezar el combate)
 *   Humedad ........ damp (adaptada: nada explota mientras esté en juego)
 *   Anular ......... neutralizing_gas (anula las demás habilidades mientras está en juego)
 *   Ignorar ........ mold_breaker, turboblaze, teravolt (la marca `breaker` del combate: las habilidades del que defiende no cuentan mientras dura el movimiento)
 * Reglas simplificadas al motor del juego (sin dobles, sin objetos del rival, sin contacto): ver cada función.
 */
import type { Gender, StageKey, Stages, StatusId, TypeId, WeatherKind } from './types';

/** Las 35 habilidades de la oleada 1. */
export const WAVE_1: readonly string[] = [
  'intimidate',
  'levitate', 'water_absorb', 'flash_fire', 'lightning_rod', 'sap_sipper',
  'overgrow', 'blaze', 'torrent', 'swarm', 'guts', 'hustle', 'technician', 'sniper',
  'sturdy', 'thick_fat', 'shell_armor',
  'shed_skin', 'own_tempo', 'synchronize', 'natural_cure', 'hydration', 'early_bird', 'insomnia', 'limber', 'inner_focus',
  'chlorophyll', 'swift_swim',
  'keen_eye', 'compound_eyes', 'sand_veil', 'snow_cloak',
  'clear_body', 'hyper_cutter',
  'ice_body',
];

/** Las habilidades de la oleada 1b que ya están en el motor (se van añadiendo por grupos). */
export const WAVE_1B: readonly string[] = [
  'battle_armor', 'solid_rock', 'filter', 'heatproof', 'fur_coat', 'wonder_guard', 'marvel_scale', 'white_smoke',
  'huge_power', 'pure_power', 'adaptability', 'reckless', 'sheer_force', 'tinted_lens', 'skill_link', 'no_guard',
  'volt_absorb', 'motor_drive', 'storm_drain', 'dry_skin',
  'immunity', 'vital_spirit', 'water_veil', 'magma_armor', 'poison_heal', 'magic_guard',
  'speed_boost', 'sand_rush', 'slush_rush', 'rain_dish', 'regenerator',
  'rock_head',
];

/** Las habilidades de la oleada 2a que ya están en el motor (se van añadiendo por grupos). */
export const WAVE_2A: readonly string[] = [
  'static', 'flame_body', 'poison_point', 'effect_spore', 'rough_skin', 'iron_barbs', 'aftermath', 'poison_touch', 'stench',
  'tough_claws', 'iron_fist', 'strong_jaw', 'mega_launcher', 'soundproof', 'overcoat', 'liquid_ooze',
  'shield_dust', 'serene_grace', 'super_luck', 'scrappy', 'normalize', 'refrigerate',
];

/** ¿Lleva el movimiento esa marca (contacto, puñetazo…)? */
export const hasFlag = (move: { flags?: readonly string[] }, flag: string): boolean => !!move.flags?.includes(flag);

/** Estados que puede provocar al atacante un golpe de contacto (30 %): Electricidad Estática, Cuerpo Llama, Punto Tóxico y Efecto Espora (uno de tres al azar). */
export function contactStatus(ab: string | undefined): { statuses: readonly StatusId[]; chance: number } | null {
  switch (ab) {
    case 'static':
      return { statuses: ['par'], chance: 30 };
    case 'flame_body':
      return { statuses: ['brn'], chance: 30 };
    case 'poison_point':
      return { statuses: ['psn'], chance: 30 };
    case 'effect_spore':
      return { statuses: ['slp', 'psn', 'par'], chance: 30 };
    default:
      return null;
  }
}

/** Piel Tosca y Punta Acero: quien le golpea con un movimiento de contacto pierde 1/8 de sus PS máximos. */
export const contactChip = (ab: string | undefined): number => (ab === 'rough_skin' || ab === 'iron_barbs' ? 1 / 8 : 0);

/** Detonación: si lo debilita un movimiento de contacto, el agresor pierde 1/4 de sus PS máximos (sin llegar a debilitarlo: queda con 1 PS como mínimo). */
export const aftermathChip = (ab: string | undefined): number => (ab === 'aftermath' ? 1 / 4 : 0);

/** Toque Tóxico: sus movimientos de contacto envenenan un 30 %. */
export const touchStatus = (ab: string | undefined): { status: StatusId; chance: number } | null => (ab === 'poison_touch' ? { status: 'psn', chance: 30 } : null);

/** Hedor: un 10 % de amedrentar al rival con sus ataques que no tengan ya retroceso. */
export const stenchFlinch = (ab: string | undefined): number => (ab === 'stench' ? 10 : 0);

/** Potencia extra por la marca del movimiento: Garra Dura (contacto ×1,3), Puño Férreo (puñetazos ×1,2), Mandíbula Fuerte (mordiscos ×1,5), Megadisparador (pulsos ×1,5). */
export function flagPowerMult(ab: string | undefined, move: { flags?: readonly string[] }): number {
  switch (ab) {
    case 'tough_claws':
      return hasFlag(move, 'contact') ? 1.3 : 1;
    case 'iron_fist':
      return hasFlag(move, 'punch') ? 1.2 : 1;
    case 'strong_jaw':
      return hasFlag(move, 'bite') ? 1.5 : 1;
    case 'mega_launcher':
      return hasFlag(move, 'pulse') ? 1.5 : 1;
    default:
      return 1;
  }
}

/** Insonorizar no le afecta ningún movimiento de sonido y Funda ninguno de polvo (ni daño ni estados). */
export const blocksMoveFlag = (ab: string | undefined, move: { flags?: readonly string[] }): boolean =>
  (ab === 'soundproof' && hasFlag(move, 'sound')) || (ab === 'overcoat' && hasFlag(move, 'powder'));

/** Las habilidades de la oleada 2c que ya están en el motor (se van añadiendo por grupos). */
export const WAVE_2C: readonly string[] = [
  'moxie', 'justified', 'competitive', 'defiant', 'steadfast', 'weak_armor', 'anger_point', 'download', 'simple', 'contrary', 'unaware', 'big_pecks',
  'tangled_feet', 'quick_feet', 'truant', 'defeatist', 'slow_start', 'stall', 'unburden',
  'klutz', 'gluttony', 'cheek_pouch', 'unnerve',
  'arena_trap', 'shadow_tag', 'magnet_pull', 'run_away',
  'pressure', 'anticipation', 'forewarn', 'frisk',
];

/** Las habilidades de la oleada 2b (clima de combate). */
export const WAVE_2B: readonly string[] = ['drizzle', 'drought', 'sand_stream', 'snow_warning', 'cloud_nine', 'air_lock', 'solar_power', 'sand_force', 'leaf_guard', 'flower_gift', 'forecast', 'wind_rider'];

/** Las habilidades de la oleada 3 que ya están en el motor (se van añadiendo por grupos). */
export const WAVE_3A: readonly string[] = ['rivalry', 'sharpness', 'fairy_aura', 'dark_aura', 'aura_break'];

/** Grupo b: habilidades que ignoran las del rival al atacar. */
export const WAVE_3B: readonly string[] = ['mold_breaker', 'turboblaze', 'teravolt'];

/** Grupo c: lo que pasa tras un golpe (todo vive en el estado del combate, nunca en la criatura): Momia, Cambio Color, Cuerpo Maldito, Prestidigitador y Viscosidad. */
export const WAVE_3C: readonly string[] = ['mummy', 'color_change', 'cursed_body', 'magician', 'sticky_hold'];

/** Cuerpo Maldito (ADAPTADA: PokeAPI dice 30 % y 4 turnos; con eso el Campeón pasaba de +3): un 15 % de las veces que le golpean, anula ese movimiento de quien lo ha usado durante `CURSED_BODY_TURNS` turnos (contando el actual). */
export const CURSED_BODY_CHANCE = 15;
export const CURSED_BODY_TURNS = 3;
/** Momia: quien le golpea con un movimiento de contacto pasa a tener Momia (solo en este combate). */
export const spreadsOnContact = (ab: string | undefined): boolean => ab === 'mummy';
/** Cambio Color: al recibir un golpe cambia a un tipo igual que el del movimiento (solo en este combate). */
export const changesTypeOnHit = (ab: string | undefined): boolean => ab === 'color_change';
export const disablesOnHit = (ab: string | undefined): boolean => ab === 'cursed_body';
/** Prestidigitador roba el objeto del rival tras un golpe si no lleva ninguno; Viscosidad impide que se lo roben. */
export const stealsItem = (ab: string | undefined): boolean => ab === 'magician';
export const holdsItem = (ab: string | undefined): boolean => ab === 'sticky_hold';

/** Grupo d: turnos y estados (Bromista, Mal Sueño, Piel Milagro). */
export const WAVE_3D: readonly string[] = ['prankster', 'bad_dreams', 'wonder_skin'];

/** Bromista: sus movimientos de estado van con +1 de prioridad (la inmunidad de los Siniestro no existe en este motor). */
export const priorityBonus = (ab: string | undefined, move: { category: string }): number => (ab === 'prankster' && move.category === 'status' ? 1 : 0);
/** Mal Sueño: al acabar el turno, el rival dormido pierde 1/8 de sus PS máximos. */
export const badDreamsChip = (ab: string | undefined, foeStatus: StatusId | undefined): number => (ab === 'bad_dreams' && foeStatus === 'slp' ? 1 / 8 : 0);
/** Piel Milagro: los movimientos de estado dirigidos a quien la lleva aciertan como mucho el 50 %. */
export const statusAccuracyCap = (ab: string | undefined, accuracy: number): number => (ab === 'wonder_skin' ? Math.min(accuracy, 50) : accuracy);

/** Grupo e-1: Gas Reactivo anula las demás habilidades mientras esté en juego (`abOf`). */
export const WAVE_3E: readonly string[] = ['neutralizing_gas'];

/**
 * Grupo e-2: Calco (ADAPTADA). Copia la habilidad del rival SOLO al empezar el combate (no al volver a entrar tras un cambio: con eso el Campeón subía de la banda), solo en este combate
 * (`Vol.ab`; la criatura y la partida no cambian), y lo copiado se dice en un mensaje y la IA lo conoce desde entonces.
 */
export const WAVE_3F: readonly string[] = ['trace'];
export const copiesFoe = (ab: string | undefined): boolean => ab === 'trace';
/** Calco no copia a Calco ni a Gas Reactivo. */
export const canBeTraced = (ab: string | undefined): ab is string => !!ab && ab !== 'trace' && ab !== 'neutralizing_gas';

/**
 * Grupo g: Humedad (ADAPTADA). Este juego no tiene Autodestrucción ni Explosión: mientras haya una criatura con Humedad en el combate (de cualquier lado) la habilidad Detonación no se
 * activa en ninguna criatura y, si algún día existen movimientos explosivos (`EXPLOSIVE_MOVES`), ninguna criatura puede usarlos (el botón queda bloqueado como un movimiento anulado).
 */
export const WAVE_3G: readonly string[] = ['damp'];
export const EXPLOSIVE_MOVES: ReadonlySet<string> = new Set(['explosion', 'autodestruccion']);
export const dampensExplosions = (ab: string | undefined): boolean => ab === 'damp';

/** Rompemoldes, Turbollama y Terravoltaje: mientras ataca, las habilidades de quien defiende no cuentan (un único punto en el motor: `Battle.breaker`, leído por `abOf`). */
export const breaksMold = (ab: string | undefined): boolean => ab === 'mold_breaker' || ab === 'turboblaze' || ab === 'teravolt';

/** Todas las de la oleada 3 (la unión de sus grupos). */
export const WAVE_3: readonly string[] = [...WAVE_3A, ...WAVE_3B, ...WAVE_3C, ...WAVE_3D, ...WAVE_3E, ...WAVE_3F, ...WAVE_3G];

/**
 * LAS 17 ADAPTADAS (aprobadas por el autor, docs/PLAN_HABILIDADES.md §16): versiones a los combates individuales, cada una con descripción propia es/en/zh y la marca
 * «adaptada» (`ADAPTED_ABILITIES`), en tres subgrupos. Subgrupo 1 (estados y bajadas): oblivious, cute_charm, healer, flower_veil, telepathy, sweet_veil.
 */
/**
 * Subgrupo 3 (propias del combate y fuera de combate): multitype, illusion, stance_change; pickup y honey_gather (solo el jugador, solo tras ganar un combate salvaje o contra un entrenador,
 * no en la Torre, la Liga ni los duelos amistosos; solo una Poción —el juego no tiene Antídoto—; como mucho un objeto por combate; sin campos nuevos de guardado; `PICKUP_ENABLED` las apaga sin migrar).
 */
export const ADAPTED_3: readonly string[] = ['multitype', 'illusion', 'stance_change', 'pickup', 'honey_gather'];
/** Multitipo (adaptada): sus movimientos de su propio tipo hacen un 10 % más. */
export const multitypeMult = (ab: string | undefined, sameType: boolean): number => (ab === 'multitype' && sameType ? 1.1 : 1);
/** Ilusión (adaptada): el primer ataque que recibe hace un 25 % menos de daño; el engaño se rompe con ese golpe. */
export const ILLUSION_CUT = 0.75;
export const hasIllusion = (ab: string | undefined): boolean => ab === 'illusion';
/** Cambio Táctico (adaptada): la primera vez que ataca en el combate, +1 de Ataque y −1 de Defensa. */
export const changesStance = (ab: string | undefined): boolean => ab === 'stance_change';
export const PICKUP_ENABLED = true;
export const PICKUP_ITEM = 'pocion';
export const PICKUP_CHANCE: Readonly<Record<string, number>> = { pickup: 0.1, honey_gather: 0.05 };

/** Subgrupo 2 (ataque, precisión y bajadas): suction_cups, plus, minus, victory_star, illuminate, infiltrator. */
export const ADAPTED_2: readonly string[] = ['suction_cups', 'plus', 'minus', 'victory_star', 'illuminate', 'infiltrator'];
/** Más y Menos (adaptadas): su Ataque Especial sube un tercio si otra criatura viva del equipo (en el banquillo) lleva Más o Menos. Necesita un compañero. */
export const isPlusMinus = (ab: string | undefined): boolean => ab === 'plus' || ab === 'minus';
/** Allanamiento (adaptada): ignora las subidas de Defensa y Defensa Especial del rival. */
export const ignoresDefBoosts = (ab: string | undefined): boolean => ab === 'infiltrator';

export const ADAPTED_1: readonly string[] = ['oblivious', 'cute_charm', 'healer', 'flower_veil', 'telepathy', 'sweet_veil'];

/** Despiste: inmune a Encanto, Camelo y Beso Dulce (no a Beso Amoroso, que duerme). */
export const OBLIVIOUS_BLOCKS: ReadonlySet<string> = new Set(['encanto', 'camelo', 'beso_dulce']);
export const blocksMoveId = (ab: string | undefined, moveId: string): boolean => ab === 'oblivious' && OBLIVIOUS_BLOCKS.has(moveId);
/** Gran Encanto: un golpe de contacto baja 1 etapa el Ataque de quien lo da, un 30 % de las veces. */
export const CUTE_CHARM_CHANCE = 30;
export const cuteCharms = (ab: string | undefined): boolean => ab === 'cute_charm';
/** Alma Cura: al final de cada turno, un 30 % de curarse su propio estado. */
export const HEALER_CHANCE = 0.3;
/** Telepatía: no se hace daño a sí misma por confusión (el turno se pierde igual). */
export const ignoresConfusionHurt = (ab: string | undefined): boolean => ab === 'telepathy';

/** Las 17 adaptadas (la unión de sus subgrupos). */
export const WAVE_4: readonly string[] = [...ADAPTED_3, ...ADAPTED_2, ...ADAPTED_1];

/** Movimientos «cortantes» del juego (Cortante ×1,5): la lista de Pokémon de la 9.ª generación que existe en este juego. */
export const SLICING_MOVES: ReadonlySet<string> = new Set(['aire_afilado', 'concha_filo', 'corte', 'corte_furia', 'cuchillada', 'espada_santa', 'golpe_aereo', 'hoja_afilada', 'hoja_aguda', 'psicocorte', 'tajo_aereo', 'tajo_umbrio', 'tijera_x', 'veneno_x']);

/** Potencia de Aura Oscura: ADAPTADA (PokeAPI dice ×4/3; con eso Yveltal dejaba la celda zona|legendario|717|55 en −20 puntos): +15 %. */
export const DARK_AURA_MULT = 1.15;

/**
 * Auras de campo (Aura Feérica ×4/3, Aura Oscura ×1,15 adaptada): quien las lleve (cualquiera de los dos lados) potencia TODOS los movimientos de ese tipo, también los del rival.
 * Rompeaura en juego las invierte: ×3/4. Recibe las habilidades en juego (las que no son auras no cuentan).
 */
export function auraMult(inPlay: readonly (string | undefined)[], type: TypeId): number {
  const boost = type === 'fairy' && inPlay.includes('fairy_aura') ? 4 / 3 : type === 'dark' && inPlay.includes('dark_aura') ? DARK_AURA_MULT : 1;
  if (boost === 1) return 1;
  return inPlay.includes('aura_break') ? 0.75 : boost;
}

/** Turnos que dura el clima que fija una habilidad al entrar (cuentan los turnos que se juegan). */
export const FIELD_WEATHER_TURNS = 5;

/** Clima que fija la habilidad al entrar en combate: Llovizna (lluvia), Sequía (sol), Chorro Arena (tormenta de arena) y Nevada (nieve). */
export function weatherSetBy(ab: string | undefined): WeatherKind | null {
  switch (ab) {
    case 'drizzle':
      return 'rain';
    case 'drought':
      return 'sun';
    case 'sand_stream':
      return 'sandstorm';
    case 'snow_warning':
      return 'snow';
    default:
      return null;
  }
}

/** Aclimatación y Bucle Aire: mientras esté en combate (cualquiera de los dos lados) el clima no cuenta. */
export const cancelsWeather = (ab: string | undefined): boolean => ab === 'cloud_nine' || ab === 'air_lock';

/** Poder Solar: con sol pierde 1/8 de sus PS máximos al final de cada turno (el Muro Mágico lo evita, como cualquier daño indirecto). */
export const solarPowerChip = (ab: string | undefined, weather: WeatherKind): number => (ab === 'solar_power' && weather === 'sun' ? 1 / 8 : 0);

/** Predicción: su tipo sigue al clima (sol: Fuego, lluvia o tormenta: Agua, nieve: Hielo); con otro clima, el de su especie. Vale para el daño que recibe y para su bonificación. */
export function forecastTypes(ab: string | undefined, types: readonly TypeId[], weather: WeatherKind): readonly TypeId[] {
  if (ab !== 'forecast') return types;
  if (weather === 'sun') return ['fire'];
  if (weather === 'rain' || weather === 'storm') return ['water'];
  return weather === 'snow' ? ['ice'] : types;
}

/** Surcavientos (adaptada: el juego no tiene Viento Afín ni movimientos de viento): +1 de Ataque al entrar con un clima de viento (ciclón o tormenta). */
export const ridesWind = (ab: string | undefined, weather: WeatherKind): boolean => ab === 'wind_rider' && (weather === 'cyclone' || weather === 'storm');

/**
 * Velocidad efectiva según la habilidad (además del clima de `speedMultOf`): Pies Rápidos (×1,5 con un estado, sin la mitad de la parálisis), Liviano (×2 si ya ha usado o perdido su
 * objeto), Inicio Lento (a la mitad los 5 primeros turnos) y Rezagado (siempre el último de su prioridad: velocidad 0).
 */
export function turnSpeedMult(ab: string | undefined, o: { status: boolean; paralyzed: boolean; itemGone: boolean; turnsIn: number }): number {
  if (ab === 'stall') return 0;
  let m = o.paralyzed && ab !== 'quick_feet' ? 0.5 : 1;
  if (ab === 'quick_feet' && o.status) m *= 1.5;
  if (ab === 'unburden' && o.itemGone) m *= 2;
  if (ab === 'slow_start' && o.turnsIn < 5) m *= 0.5;
  return m;
}

/**
 * ¿Atrapa la habilidad `trap` (Trampa Arena, Sombra Trampa, Imán) a una criatura con esos tipos y esa habilidad? Atrapada, no puede huir de un combate salvaje ni ser
 * cambiada a voluntad. Trampa Arena no atrapa a los Voladores ni a quien tiene Levitación; Imán, solo a los de tipo Acero; Sombra Trampa, a todos menos a otra Sombra Trampa;
 * Fuga escapa de todo menos de Sombra Trampa.
 */
export function trapsFoe(trap: string | undefined, foeTypes: readonly TypeId[], foeAb: string | undefined): boolean {
  if (foeAb === 'run_away' && trap !== 'shadow_tag') return false;
  switch (trap) {
    case 'shadow_tag':
      return foeAb !== 'shadow_tag';
    case 'arena_trap':
      return !foeTypes.includes('flying') && foeAb !== 'levitate';
    case 'magnet_pull':
      return foeTypes.includes('steel');
    default:
      return false;
  }
}

/** Presión: los movimientos que usa el rival gastan 2 PP en vez de 1. */
export const pressuresPp = (ab: string | undefined): boolean => ab === 'pressure';

/** Fuga: siempre consigue huir de un combate salvaje (mientras nada lo atrape). */
export const alwaysFlees = (ab: string | undefined): boolean => ab === 'run_away';

/** Zoquete: no puede usar el objeto que lleva equipado (ni el de potencia, ni los Restos, ni las bayas). */
export const cannotUseItems = (ab: string | undefined): boolean => ab === 'klutz';

/** Gula: se come la baya de curación con los PS por debajo de las tres cuartas partes (y no de la mitad). */
export const berryThreshold = (ab: string | undefined): number => (ab === 'gluttony' ? 0.75 : 0.5);

/** Carrillo: al comerse una baya recupera además un tercio de sus PS máximos. */
export const cheekPouchHeal = (ab: string | undefined): number => (ab === 'cheek_pouch' ? 1 / 3 : 0);

/** Nerviosismo: el rival no puede comerse sus bayas mientras esté en combate. */
export const unnervesFoe = (ab: string | undefined): boolean => ab === 'unnerve';

/** Ausente: actúa un turno sí y otro no (el primero actúa). */
export const loafsThisTurn = (ab: string | undefined, actions: number): boolean => ab === 'truant' && actions % 2 === 0;

/** Autoestima: al debilitar a un rival sube el Ataque una etapa. */
export const boostsOnKo = (ab: string | undefined): boolean => ab === 'moxie';

/**
 * Cambios de etapas de quien RECIBE un golpe, según su habilidad: Justiciero (movimiento Siniestro: +1 Ataque), Armadura Frágil (golpe físico: −1 Defensa y +1 Velocidad) e
 * Irascible (si es un golpe crítico: Ataque al máximo). Null si no hay.
 */
export function hitStages(ab: string | undefined, move: { type: TypeId; category: string }, crit: boolean): Stages | null {
  if (ab === 'justified' && move.type === 'dark') return { atk: 1 };
  if (ab === 'weak_armor' && move.category === 'physical') return { def: -1, spe: 1 };
  if (ab === 'anger_point' && crit) return { atk: 12 };
  return null;
}

/** Tenacidad (+2 Ataque Especial) y Competitivo (+2 Ataque) cuando el rival le baja alguna estadística. */
export function raiseOnDrop(ab: string | undefined): Stages | null {
  if (ab === 'competitive') return { spa: 2 };
  if (ab === 'defiant') return { atk: 2 };
  return null;
}

/** Impasible: cada vez que se amedrenta sube su Velocidad. */
export const boostsOnFlinch = (ab: string | undefined): boolean => ab === 'steadfast';

/** Simple duplica los cambios de etapas que recibe y Respondón los invierte. */
export function transformStage(ab: string | undefined, n: number): number {
  if (ab === 'simple') return n * 2;
  if (ab === 'contrary') return -n;
  return n;
}

/** Ignorante: ni cuentan las mejoras del rival al atacarlo o al ser atacado, ni su evasión ni su precisión. */
export const ignoresStages = (ab: string | undefined): boolean => ab === 'unaware';

/** Descarga: sube el Ataque si la Defensa del rival es menor que su Defensa Especial, y el Ataque Especial si no. */
export const downloadStat = (foeDef: number, foeSpd: number): 'atk' | 'spa' => (foeDef < foeSpd ? 'atk' : 'spa');

/** Polvo Escudo: los efectos secundarios de los ataques que recibe no le afectan. */
export const blocksSecondary = (ab: string | undefined): boolean => ab === 'shield_dust';

/** Dicha: duplica la probabilidad de los efectos secundarios de sus ataques (con tope del 100 %). */
export const secondaryMult = (ab: string | undefined): number => (ab === 'serene_grace' ? 2 : 1);

/** Afortunado: una etapa más de probabilidad de golpe crítico. */
export const critStageBonus = (ab: string | undefined): number => (ab === 'super_luck' ? 1 : 0);

/** Intrépido: sus movimientos Normal y Lucha alcanzan a los de tipo Fantasma (los tipos del defensor, sin Fantasma). */
export function typesHit(ab: string | undefined, moveType: TypeId, defTypes: readonly TypeId[]): readonly TypeId[] {
  return ab === 'scrappy' && (moveType === 'normal' || moveType === 'fighting') ? defTypes.filter((t) => t !== 'ghost') : defTypes;
}

/** Normalidad (todos sus movimientos pasan a Normal) y Piel Helada (los Normal pasan a Hielo): el movimiento con su tipo nuevo y ×1,2 de potencia (`retyped`). */
export function retype<M extends { type: TypeId }>(ab: string | undefined, move: M): M & { retyped?: boolean } {
  if (ab === 'normalize') return { ...move, type: 'normal', retyped: true };
  if (ab === 'refrigerate' && move.type === 'normal') return { ...move, type: 'ice', retyped: true };
  return move;
}

/** Lodo Líquido: el drenaje que le hacen no cura al agresor, le hiere lo mismo. */
export const oozesDrain = (ab: string | undefined): boolean => ab === 'liquid_ooze';

/** Lo que pasa cuando un ataque de ese tipo da en una criatura con una habilidad de inmunidad. */
export type Absorb =
  | { kind: 'immune' } // no le afecta (Levitación)
  | { kind: 'heal' } // no le afecta y recupera una cuarta parte de sus PS (Absorbe Agua)
  | { kind: 'flash' } // no le afecta y sus ataques de Fuego suben ×1,5 hasta que salga del combate (Absorbe Fuego)
  | { kind: 'stage'; stat: 'atk' | 'spa' | 'spe' }; // no le afecta y sube una etapa (Herbívoro: Ataque; Pararrayos y Colector: At. Esp.; Electromotor: Velocidad)

/** ¿Anula la habilidad un ataque o movimiento de estado de este tipo? */
export function absorbOf(ab: string | undefined, type: TypeId): Absorb | null {
  switch (ab) {
    case 'levitate':
      return type === 'ground' ? { kind: 'immune' } : null;
    case 'water_absorb':
    case 'dry_skin':
      return type === 'water' ? { kind: 'heal' } : null;
    case 'volt_absorb':
      return type === 'electric' ? { kind: 'heal' } : null;
    case 'motor_drive':
      return type === 'electric' ? { kind: 'stage', stat: 'spe' } : null;
    case 'storm_drain':
      return type === 'water' ? { kind: 'stage', stat: 'spa' } : null;
    case 'flash_fire':
      return type === 'fire' ? { kind: 'flash' } : null;
    case 'lightning_rod':
      return type === 'electric' ? { kind: 'stage', stat: 'spa' } : null;
    case 'sap_sipper':
      return type === 'grass' ? { kind: 'stage', stat: 'atk' } : null;
    default:
      return null;
  }
}

/** Tipo que potencia cada habilidad de «al límite» (con un tercio de los PS o menos). */
const PINCH_TYPE: Readonly<Record<string, TypeId>> = { overgrow: 'grass', blaze: 'fire', torrent: 'water', swarm: 'bug' };

export interface AbilityCtx {
  /** Habilidad de quien ataca y de quien defiende (sin función encendida, no hay contexto). */
  a?: string;
  d?: string;
  /** Quien ataca tiene activa Absorbe Fuego (ha absorbido un ataque de Fuego en este combate). */
  flash?: boolean;
  /** A quien ataca le queda un tercio de sus PS o menos. */
  pinch?: boolean;
  /** Quien defiende está confuso (Tumbos), a quien ataca le quedan la mitad de sus PS o menos (Flaqueza) o lleva 5 turnos o menos en combate (Inicio Lento). */
  confusedD?: boolean;
  weakA?: boolean;
  earlyA?: boolean;
  /** Quien defiende tiene un estado alterado (Escama Especial). */
  statusD?: boolean;
  /** Clima efectivo del combate (Poder Arena). */
  weather?: WeatherKind;
  /** Sexo de quien ataca y de quien defiende (Rivalidad). */
  ga?: Gender;
  gd?: Gender;
  /** Tipos de quien ataca y de quien defiende cuando no son los de su especie (Cambio Color; solo en este combate). */
  aTypes?: readonly TypeId[];
  dTypes?: readonly TypeId[];
  /** Quien ataca tiene un compañero vivo con Más o Menos en su equipo. */
  partnerA?: boolean;
  /** Habilidades en juego de los dos lados (auras de campo). */
  inPlay?: readonly (string | undefined)[];
}

/** Movimientos con efecto secundario (los que Potencia Bruta potencia y a los que quita el efecto): estado, retroceso, confusión, bajadas al rival o cambios propios no seguros. */
export const hasSecondary = (move: { category: string; effect?: unknown; flinch?: number; confuse?: number; stages?: { who: string; chance: number } }): boolean =>
  move.category !== 'status' && !!(move.effect || move.flinch || move.confuse || (move.stages && (move.stages.who === 'foe' || move.stages.chance < 100)));

/** Potencia Bruta: sus movimientos con efecto secundario pierden ese efecto (y ganan potencia, ver `powerMult`). */
export const removesSecondary = (ab: string | undefined, move: Parameters<typeof hasSecondary>[0]): boolean => ab === 'sheer_force' && hasSecondary(move);

/** Multiplicador de la potencia del movimiento: Técnico (potencia ≤ 60), «al límite», Absorbe Fuego activa, Audaz (retroceso) y Potencia Bruta (efecto secundario). */
export function powerMult(ctx: AbilityCtx, move: { id?: string; type: TypeId; power: number; category: string; drain?: number; effect?: unknown; flinch?: number; confuse?: number; stages?: { who: string; chance: number }; flags?: readonly string[]; retyped?: boolean }): number {
  let m = flagPowerMult(ctx.a, move);
  if (move.retyped) m *= 1.2;
  if (ctx.a === 'reckless' && move.drain && move.drain < 0) m *= 1.2;
  if (ctx.a === 'sheer_force' && hasSecondary(move)) m *= 1.3;
  if (ctx.a === 'technician' && move.power <= 60) m *= 1.5;
  if (ctx.pinch && ctx.a && PINCH_TYPE[ctx.a] === move.type) m *= 1.5;
  if (ctx.a === 'flash_fire' && ctx.flash && move.type === 'fire') m *= 1.5;
  if (ctx.a === 'rivalry' && ctx.ga && ctx.gd) m *= ctx.ga === ctx.gd ? 1.25 : 0.75; // Rivalidad: mismo sexo +25 %, sexo contrario −25 %, sin sexo no cuenta
  if (ctx.a === 'sharpness' && move.id && SLICING_MOVES.has(move.id)) m *= 1.5;
  if (ctx.inPlay) m *= auraMult(ctx.inPlay, move.type);
  if (ctx.a === 'sand_force' && ctx.weather === 'sandstorm' && (move.type === 'ground' || move.type === 'rock' || move.type === 'steel')) m *= 1.2; // adaptada: PokeAPI dice +30 %, aquí +20 % (celda zona|legendario|645|55)
  return m;
}

/** Multiplicador de la estadística de ataque usada: Agallas (con un estado), Entusiasmo (físicos) y Potencia / Energía Pura (físicos, ×2). */
export function attackStatMult(ab: string | undefined, physical: boolean, statused: boolean, weak = false, early = false, weather: WeatherKind = 'clear', partner = false): number {
  if (isPlusMinus(ab) && !physical && partner) return 4 / 3; // Más / Menos (adaptadas): con un compañero con Más o Menos, su Ataque Especial ×4/3
  if (ab === 'solar_power' && !physical && weather === 'sun') return 1.5; // Poder Solar: con sol, su Ataque Especial ×1,5
  if (ab === 'flower_gift' && physical && weather === 'sun') return 1.5; // Don Floral: con sol, su Ataque ×1,5
  if (ab === 'defeatist' && weak) return 0.5; // Flaqueza: con la mitad de PS o menos, su Ataque y su Ataque Especial a la mitad
  if (ab === 'slow_start' && early && physical) return 0.5; // Inicio Lento: los 5 primeros turnos, Ataque a la mitad
  if ((ab === 'huge_power' || ab === 'pure_power') && physical) return 2;
  if (ab === 'guts' && physical && statused) return 1.5;
  if (ab === 'hustle' && physical) return 1.5;
  return 1;
}

/** Agallas ignora la mitad de daño de la quemadura. */
export const ignoresBurnPenalty = (ab: string | undefined): boolean => ab === 'guts';

/**
 * Daño recibido según la habilidad de quien defiende: Sebo (la mitad de Fuego y Hielo), Ignífugo (la mitad de Fuego), Piel Seca (×1,25 de Fuego), Filtro y Roca Sólida
 * (×0,75 si es supereficaz) y Pelaje Recio (la mitad de los ataques físicos).
 */
export function incomingMult(ab: string | undefined, move: { type: TypeId; category: string }, eff: number): number {
  switch (ab) {
    case 'thick_fat':
      return move.type === 'fire' || move.type === 'ice' ? 0.5 : 1;
    case 'heatproof':
      return move.type === 'fire' ? 0.5 : 1;
    case 'dry_skin':
      return move.type === 'fire' ? 1.25 : 1;
    case 'filter':
    case 'solid_rock':
      return eff > 1 ? 0.75 : 1;
    case 'fur_coat':
      return move.category === 'physical' ? 0.5 : 1;
    default:
      return 1;
  }
}

/** Escama Especial: la Defensa sube un 50 % mientras tiene un estado alterado (solo contra ataques físicos). */
export const defenseStatMult = (ab: string | undefined, physical: boolean, statused: boolean, weather: WeatherKind = 'clear'): number =>
  (ab === 'marvel_scale' && physical && statused) || (ab === 'flower_gift' && !physical && weather === 'sun') ? 1.5 : 1;

/** Superguarda: solo le hacen daño los movimientos supereficaces. */
export const onlySuperEffective = (ab: string | undefined): boolean => ab === 'wonder_guard';

/** Adaptable: la bonificación por tipo propio es ×2 en vez de ×1,5. */
export const stabMult = (ab: string | undefined): number => (ab === 'adaptability' ? 2 : 1.5);

/** Cromolente: lo que no es muy eficaz hace daño normal (×2 sobre el ×0,5 o ×0,25). */
export const resistedMult = (ab: string | undefined, eff: number): number => (ab === 'tinted_lens' && eff > 0 && eff < 1 ? 2 : 1);

/** Indefenso: los movimientos de quien lo tiene y los que recibe aciertan siempre. */
export const sureHit = (a: string | undefined, d: string | undefined): boolean => a === 'no_guard' || d === 'no_guard';

/** Encadenado: los movimientos de varios golpes dan siempre el máximo. */
export const maxHits = (ab: string | undefined): boolean => ab === 'skill_link';

/** Francotirador: el crítico hace aún más daño (×1,5 sobre el ×1,5 de siempre). */
export const critDamageMult = (ab: string | undefined): number => (ab === 'sniper' ? 1.5 : 1);

/** Caparazón y Armadura Batalla: no recibe golpes críticos. */
export const blocksCrit = (ab: string | undefined): boolean => ab === 'shell_armor' || ab === 'battle_armor';

/** Multiplicador de la precisión de quien ataca: Ojo Compuesto ×1,3; Entusiasmo ×0,8 en los ataques físicos. */
export function accuracyMultOf(ab: string | undefined, physical: boolean): number {
  if (ab === 'compound_eyes') return 1.3;
  if (ab === 'victory_star') return 1.1; // Tinovictoria (adaptada): solo la propia
  if (ab === 'hustle' && physical) return 0.8;
  return 1;
}

/** Evasión de quien defiende: Velo Arena con tormenta de arena y Manto Níveo con nieve (×0,8 la precisión del rival). */
export function evasionMultOf(ab: string | undefined, weather: WeatherKind, confused = false): number {
  if (ab === 'tangled_feet' && confused) return 0.8; // Tumbos: confuso, esquiva más (la precisión del rival ×0,8)
  if (ab === 'sand_veil' && weather === 'sandstorm') return 0.8;
  if (ab === 'snow_cloak' && weather === 'snow') return 0.8;
  return 1;
}

/** Vista Lince: ignora las subidas de evasión del rival (y no deja que le bajen la precisión, ver `blocksStageDrop`). */
export const ignoresEvasion = (ab: string | undefined): boolean => ab === 'keen_eye' || ab === 'unaware' || ab === 'illuminate'; // Iluminación (adaptada): ignora las subidas de evasión del rival

/** Clima que activa la velocidad doble: Clorofila con sol, Nado Rápido con lluvia (o tormenta), Ímpetu Arena con tormenta de arena y Quitanieves con nieve. */
export function speedMultOf(ab: string | undefined, weather: WeatherKind): number {
  if (ab === 'chlorophyll' && weather === 'sun') return 2;
  if (ab === 'swift_swim' && (weather === 'rain' || weather === 'storm')) return 2;
  if (ab === 'sand_rush' && weather === 'sandstorm') return 2;
  if (ab === 'slush_rush' && weather === 'snow') return 2;
  return 1;
}

/**
 * Estados a los que es inmune por la habilidad (Defensa Hoja, con sol, a todos): Insomnio y Espíritu Vital (dormir), Flexibilidad (parálisis), Inmunidad (veneno), Velo Agua (quemadura) y
 * Escudo Magma (congelación).
 */
export function blocksStatus(ab: string | undefined, status: StatusId, weather: WeatherKind = 'clear'): boolean {
  if (ab === 'leaf_guard') return weather === 'sun'; // Defensa Hoja: con sol, ningún estado alterado
  switch (ab) {
    case 'insomnia':
    case 'vital_spirit':
    case 'sweet_veil': // Velo Dulce (adaptada): no se duerme
      return status === 'slp';
    case 'limber':
      return status === 'par';
    case 'immunity':
      return status === 'psn';
    case 'water_veil':
      return status === 'brn';
    case 'magma_armor':
      return status === 'frz';
    default:
      return false;
  }
}

/** Antídoto: envenenado, recupera 1/8 de los PS en vez de perderlos. */
export const healsWhenPoisoned = (ab: string | undefined): boolean => ab === 'poison_heal';

/** Cabeza Roca: los movimientos con retroceso no le hacen daño a quien los usa (Forcejeo sí, como en los juegos). */
export const noRecoil = (ab: string | undefined): boolean => ab === 'rock_head';

/** Muro Mágico: solo recibe daño de ataques (ni veneno, ni quemadura, ni retroceso). */
export const noIndirectDamage = (ab: string | undefined): boolean => ab === 'magic_guard';

export const blocksConfusion = (ab: string | undefined): boolean => ab === 'own_tempo';
export const blocksFlinch = (ab: string | undefined): boolean => ab === 'inner_focus';

/** Bajadas de estadísticas que provoca el rival y que la habilidad impide: Cuerpo Puro y Humo Blanco (todas), Corte Fuerte (Ataque) y Vista Lince (Precisión). */
export function blocksStageDrop(ab: string | undefined, stat: StageKey): boolean {
  if (ab === 'clear_body' || ab === 'white_smoke' || ab === 'flower_veil') return true; // Velo Flor (adaptada): ninguna bajada del rival
  if (ab === 'suction_cups') return stat === 'spe'; // Ventosas (adaptada): no le bajan la Velocidad
  if (ab === 'hyper_cutter') return stat === 'atk';
  if (ab === 'keen_eye') return stat === 'acc';
  if (ab === 'big_pecks') return stat === 'def';
  return false;
}

/** Madrugar: duerme la mitad de turnos (redondeando hacia arriba, para que siempre pierda al menos uno). */
export const sleepTurnsWith = (ab: string | undefined, turns: number): number => (ab === 'early_bird' ? Math.ceil(turns / 2) : turns);

/** Robustez: con los PS al máximo, un golpe que lo debilitaría lo deja con 1 PS. */
export const survivesAtFull = (ab: string | undefined): boolean => ab === 'sturdy';

/** Habilidades que se curan el estado por sí solas al acabar el turno: Mudar (un tercio de las veces) e Hidratación (con lluvia). */
export const SHED_SKIN_CHANCE = 1 / 3;
export const curesWithRain = (ab: string | undefined, weather: WeatherKind): boolean => ab === 'hydration' && (weather === 'rain' || weather === 'storm');
/** Piel Seca: al acabar el turno recupera 1/8 de los PS con lluvia (o tormenta) y pierde 1/8 con sol (+1 cura, −1 daño; 0 si no actúa). */
export function drySkinTick(ab: string | undefined, weather: WeatherKind): number {
  if (ab !== 'dry_skin') return 0;
  if (weather === 'rain' || weather === 'storm') return 1;
  return weather === 'sun' ? -1 : 0;
}

/** Cura Lluvia: recupera 1/16 de los PS con lluvia (o tormenta). */
export const healsInRain = (ab: string | undefined, weather: WeatherKind): boolean => ab === 'rain_dish' && (weather === 'rain' || weather === 'storm');

/** Impulso: sube la Velocidad una etapa al acabar cada turno. */
export const boostsSpeedEachTurn = (ab: string | undefined): boolean => ab === 'speed_boost';

/** Regeneración: al ser retirada recupera un tercio de sus PS máximos. */
export const regeneratesOnExit = (ab: string | undefined): boolean => ab === 'regenerator';

/** Gélido: recupera 1/16 de los PS con nieve. */
export const healsInSnow = (ab: string | undefined, weather: WeatherKind): boolean => ab === 'ice_body' && weather === 'snow';
