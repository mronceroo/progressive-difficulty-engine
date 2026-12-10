/**
 * IA de los rivales (punto 4, segunda mitad). Reglas por rol, como `RIVAL_RULES` hace con los niveles: todo son campos,
 * para que el Modo Desafío o los jefes pasen su propia regla (`BattleOpts.ai`).
 *
 * Qué sabe el rival y qué no (regla de diseño, la vigila `tests/ai.test.ts`): decide al montar el turno, ANTES de ejecutar
 * nada, así que no conoce tu acción. Puede usar su equipo completo, de tu criatura activa lo que se ve en pantalla (especie y
 * tipos, nivel, PS y estado) y los ataques tuyos que ya hayas usado en este combate. No usa tus ataques sin revelar, tu mochila
 * ni las criaturas de tu equipo que no han salido.
 * Habilidades (docs/PLAN_HABILIDADES.md §5): conoce las suyas y SOLO las tuyas que ya se han enseñado en este combate (un aviso con su nombre: Intimidación al
 * salir, una absorción que anuló un ataque…), igual que tus ataques usados. No sabe las que no han salido ni las posibles de tu especie.
 *
 * Este archivo solo tiene datos y tipos; las decisiones viven en `battle.ts`, junto al motor.
 */
import type { StatusId } from './types';

/** Quién es el rival, para elegir su regla. */
export type AiRole = 'wild' | 'trainer' | 'leaderEarly' | 'leaderLate' | 'league' | 'champion';

/** Cambiar de criatura al estar en desventaja de tipo. */
export interface SwitchRule {
  /** Probabilidad (0–1) de hacerlo cuando se cumplen las condiciones. */
  chance: number;
  /** Máximo de cambios voluntarios por combate. */
  max: number;
  /** Turnos que han de pasar entre un cambio y el siguiente. */
  cooldown: number;
  /** Turnos que no puede volver a sacar a la criatura que acaba de retirar. */
  recallLock: number;
  /** Amenaza mínima (eficacia del mejor golpe que puedes darle) para plantearse el cambio. */
  threat: number;
  /** A la criatura actual le debe quedar más de esta fracción de PS (con menos, cambiar no compensa). */
  minHp: number;
  // Refinamientos del disparador (D4, aplicado el 2026-10-07: ver docs/PROPUESTA_IA.md §10 y §12). Sin definir, no cambian nada.
  /** La amenaza debe estar confirmada: un ataque tuyo ya visto con esa eficacia (no basta con tus tipos). */
  confirmed?: boolean;
  /** Tu mejor golpe esperado debe quitarle al menos esta fracción de los PS que le quedan (cambia cuando va a caer, no por una desventaja cualquiera). */
  koFraction?: number;
  /** La criatura que entra debe tener un mejor ataque al menos este múltiplo del mejor ataque de la que sale (entra para ganar el duelo). */
  betterBy?: number;
  /** Amenaza máxima que puede tener la que entra (por defecto 1; 0,5 = solo si resiste o es inmune a tu criatura). */
  maxInThreat?: number;
}

export interface AiRule {
  /** Probabilidad (0–1) de elegir un ataque al azar en vez del mejor. Hoy, 0,25 en todos. */
  randomMove: number;
  /**
   * No repite un movimiento de estado que ya resultó inútil contra esa misma criatura. APAGADA en la propuesta: medida dentro de G (con y sin ella)
   * no cambia ninguna cifra (los filtros previos ya evitan casi todos esos movimientos), así que no se queda. Queda como interruptor para los modos futuros.
   */
  memory: boolean;
  /** Valor de los ataques de estado como fracción del daño de su mejor ataque (multiplicador del rol); null = los valores fijos de siempre. */
  relativeStatus: number | null;
  /** Cambio por desventaja de tipo; null = nunca (solo saca a la siguiente cuando cae una). */
  switchOut: SwitchRule | null;
  /** Probabilidad (0–1) de que, al caerle una criatura, saque la que mejor encaja contra la tuya en vez de la siguiente por orden. */
  bestOnFaint: number;
  /** Objetos con los que empieza cada combate (id → unidades). No salen de ningún sitio ni se guardan. */
  bag: Readonly<Record<string, number>>;
  /** Cura cuando le queda menos de esta fracción de PS. */
  healBelow: number;
  /** Cura un estado (quemadura, veneno, parálisis) si le quedan más de esta fracción de PS. */
  cureAbove: number;
  /** Tiene en cuenta los ataques tuyos que ya has usado en este combate (para la amenaza del cambio y el golpe esperado de los objetos). */
  useRevealed: boolean;
  /** Probabilidad (0–1) de usar un objeto cuando se cumplen las condiciones. */
  itemChance: number;
}

/** Sin ninguna mejora: el comportamiento de antes de la IA nueva. */
export const AI_TODAY_RULE: AiRule = {
  randomMove: 0.25,
  memory: false,
  relativeStatus: null,
  switchOut: null,
  bestOnFaint: 0,
  bag: {},
  healBelow: 0.3,
  cureAbove: 0.5,
  itemChance: 1,
  useRevealed: true,
};

/**
 * Cambio de criatura con el disparador D4 (`docs/PROPUESTA_IA.md` §10.2): solo con amenaza confirmada (un ataque tuyo ya visto con eficacia ≥ 2), si tu
 * golpe esperado le quita la mitad de los PS que le quedan, y si la que entra resiste o es inmune a tu criatura y ataca ≥ 1,3 veces mejor que la que sale.
 * Con el disparador anterior el cambio regalaba un turno (cambiaba criaturas sanas por amenazas supuestas); con D4 deja de regalarlo y no endurece por sí solo.
 */
const SWITCH = (chance: number, max: number): SwitchRule => ({
  chance, max, cooldown: 2, recallLock: 2, threat: 2, minHp: 0.25,
  confirmed: true, koFraction: 0.5, maxInThreat: 0.5, betterBy: 1.3,
});

/**
 * Propuesta por rol. Salvajes igual que hoy; entrenadores y los cuatro primeros líderes, solo algo menos de azar (y estados con valor
 * relativo en los líderes); del quinto líder (Mar) en adelante, escalonado hasta el Campeón.
 *
 * Las dosis salen de la medición (`npm run sim:ia`, `docs/INFORME_IA.md`) con la condición del autor de que Liga y líderes altos no
 * bajen más de 10 puntos de victorias respecto a la línea base y de que los turnos por combate no suban más de un 20 %. Con las
 * dosis del plan original («menos azar» al 5–10 % y «sacar la mejor al caer» siempre) la IA completa bajaba la Liga 24 puntos, así que
 * esas dos palancas se aplican **parcialmente** (azar al 18 % y mejor criatura al caer solo una de cada cinco veces); el cambio de
 * criatura (más suave en los líderes altos: en el Coliseo bajaba 12 puntos él solo), los objetos y el valor relativo de los estados,
 * que son lo que se ve, van como se planeó.
 *
 * Con D4 (cambio solo con amenaza confirmada…) el Alto Mando se endurece ≈ 3 puntos más, así que su dosis de objetos bajó de 0,4 a 0,2 (medido: con 0,3 seguía en
 * −10,1 en la zona; con 0,25, −10,5 con el equipo de nivel 75; con 0,2, −9,4 como máximo). Líderes altos y Campeón no cambian (docs/PROPUESTA_IA.md §12).
 */
export const AI_PROPOSAL: Readonly<Record<AiRole, AiRule>> = {
  wild: AI_TODAY_RULE,
  trainer: { ...AI_TODAY_RULE, randomMove: 0.2 },
  leaderEarly: { ...AI_TODAY_RULE, randomMove: 0.2, memory: false, relativeStatus: 1 },
  leaderLate: { ...AI_TODAY_RULE, randomMove: 0.18, memory: false, relativeStatus: 1, switchOut: SWITCH(0.3, 1), bestOnFaint: 0.2, bag: { superpocion: 1 }, itemChance: 0.6 },
  league: { ...AI_TODAY_RULE, randomMove: 0.18, memory: false, relativeStatus: 1, switchOut: SWITCH(0.75, 2), bestOnFaint: 0.2, bag: { hiperpocion: 2 }, itemChance: 0.2 },
  champion: { ...AI_TODAY_RULE, randomMove: 0.18, memory: false, relativeStatus: 1, switchOut: SWITCH(1, 3), bestOnFaint: 0.2, bag: { hiperpocion: 2, cura_total: 1 }, itemChance: 0.6 },
};

/** Los líderes de las primeras zonas (Pradera, Bosque y Cueva, rango de zona hasta este valor) solo ganan memoria y algo menos de azar. */
export const EARLY_LEADER_RANK = 0.3;

/** Todas las reglas apagadas (el comportamiento anterior). */
export const AI_TODAY: Readonly<Record<AiRole, AiRule>> = {
  wild: AI_TODAY_RULE,
  trainer: AI_TODAY_RULE,
  leaderEarly: AI_TODAY_RULE,
  leaderLate: AI_TODAY_RULE,
  league: AI_TODAY_RULE,
  champion: AI_TODAY_RULE,
};

/**
 * Las reglas que usa el juego: la IA nueva, encendida el 2026-10-07 tras el OK del autor a las bandas medidas (`docs/INFORME_IA.md`,
 * `tests/ai-bands-*.test.ts`). Para apagarla basta con `LIVE_AI = AI_TODAY` (el commit que la encendió se revierte de una vez).
 */
export const LIVE_AI: Readonly<Record<AiRole, AiRule>> = AI_PROPOSAL;

/** Lo que la IA recuerda del combate en curso. Vive solo en el `Battle`: no se guarda ni viaja en ningún código. */
export interface AiState {
  role: AiRole;
  rule: AiRule;
  /** Cambios voluntarios hechos y turno del último. */
  switches: number;
  lastSwitchTurn: number;
  /** Criaturas retiradas (uid → turno en que se retiraron). */
  recalled: Record<string, number>;
  /** Objetos que le quedan (id → unidades), criaturas ya curadas con uno y turno del último objeto usado. */
  bag: Record<string, number>;
  itemUsedOn: string[];
  lastItemTurn: number;
  /** Ataques que el jugador ha usado en este combate (uid de su criatura → ids de movimiento). */
  revealed: Record<string, string[]>;
  /** Habilidades tuyas ya enseñadas en este combate (uid de tu criatura → id de la habilidad): un aviso con su nombre, como Intimidación al salir o una absorción que anuló un ataque. Las que no han salido, no se conocen. */
  abilities: Record<string, string>;
  /** Movimientos de estado que no sirvieron contra esa criatura (`uid:movimiento`). */
  useless: string[];
  /** Última decisión (para los tests y el informe). */
  last?: EnemyAction;
}

/** Lo que decide hacer el rival en un turno. */
export type EnemyAction = { kind: 'move'; id: string } | { kind: 'switch'; idx: number } | { kind: 'item'; item: string };

export function newAiState(role: AiRole, rule: AiRule): AiState {
  return { role, rule, switches: 0, lastSwitchTurn: -99, recalled: {}, bag: { ...rule.bag }, itemUsedOn: [], lastItemTurn: -99, revealed: {}, abilities: {}, useless: [] };
}

/** Estados que cura un objeto «Cura Total» (los que persisten fuera de combate). */
export const CURABLE: readonly StatusId[] = ['brn', 'psn', 'par'];
