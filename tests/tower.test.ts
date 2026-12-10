/**
 * Torre infinita (núcleo, docs/PLAN_FASE_1.md §5): equipos por piso, niveles, premios y la máquina de estados (primera vez, punto de control, derrota,
 * hitos de una sola vez) y el saneado de lo guardado.
 */
import { describe, expect, it } from 'vitest';
import { createCreature, maxHpOf } from '../src/core/creature';
import { ITEMS, SPECIES } from '../src/core/data';
import { newGame } from '../src/core/state';
import { mulberry32 } from '../src/core/rng';
import {
  CHECKPOINT_EVERY,
  MAX_FLOOR,
  MILESTONE_FLOORS,
  MILESTONE_MONEY,
  TOWER_RULES,
  TOWER_TIERS,
  TRAMO_TYPES,
  buildTowerTeam,
  cleanTower,
  floorMoney,
  floorReward,
  isBossFloor,
  loseFloor,
  milestoneReward,
  towerAdaptiveLevel,
  towerLevel,
  towerMargin,
  towerMinLevel,
  towerOf,
  towerOpen,
  towerPool,
  towerRole,
  towerTeamSize,
  towerTheme,
  towerTier,
  winFloor,
} from '../src/core/tower';
import { TYPE_IDS, type GameState } from '../src/core/types';

/** Partida de Campeón con todas las medallas (el tramo de premios más alto). */
const game = (): GameState => {
  const s = newGame('Prueba', 1, mulberry32(5), 0);
  s.league = { stage: 0, clears: 1, paid: 5, hall: [] };
  s.player.badges = Array.from({ length: 14 }, (_, i) => `medalla${i}`);
  return s;
};
/** Partida con `n` medallas y sin ser Campeón. */
const withBadges = (n: number): GameState => {
  const s = newGame('Prueba', 1, mulberry32(5), 0);
  s.player.badges = Array.from({ length: n }, (_, i) => `medalla${i}`);
  return s;
};

describe('apertura', () => {
  it('se abre al conseguir la primera medalla (ya no hace falta ser Campeón)', () => {
    const s = newGame('Prueba', 1, mulberry32(5), 0);
    expect(towerOpen(s)).toBe(false);
    s.player.badges = ['pradera'];
    expect(towerOpen(s)).toBe(true);
    expect(s.league?.clears ?? 0).toBe(0);
    s.player.badges = [];
    s.league = { stage: 4, clears: 1, paid: 5, hall: [] };
    expect(towerOpen(s), 'sin medallas no se abre').toBe(false);
  });

  it('una partida que no la ha empezado no tiene estado y towerOf da el inicio', () => {
    const s = game();
    expect(s.tower).toBeUndefined();
    expect(towerOf(s)).toEqual({ best: 0, floor: 1, checkpoint: 0, claimed: [] });
  });
});

describe('equipos y reglas por piso', () => {
  it('3 criaturas al principio, subiendo a 6 hacia el piso 20', () => {
    const sizes = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => towerTeamSize(from + i));
    expect(new Set(sizes(1, 6))).toEqual(new Set([3]));
    expect(new Set(sizes(7, 12))).toEqual(new Set([4]));
    expect(new Set(sizes(13, 19))).toEqual(new Set([5]));
    expect(new Set(sizes(20, 400))).toEqual(new Set([6]));
  });

  it('un jefe cada 10 pisos, con la IA del Campeón; la IA sube con los pisos', () => {
    expect([10, 20, 30, 100].every(isBossFloor)).toBe(true);
    expect([1, 9, 11, 25].some(isBossFloor)).toBe(false);
    expect(CHECKPOINT_EVERY).toBe(10);
    expect(towerRole(1)).toBe('trainer');
    expect(towerRole(9)).toBe('trainer');
    expect(towerRole(10)).toBe('champion');
    expect(towerRole(11)).toBe('leaderLate');
    expect(towerRole(19)).toBe('leaderLate');
    expect(towerRole(20)).toBe('champion');
    expect(towerRole(21)).toBe('league');
    expect(towerRole(55)).toBe('league');
    expect(towerRole(60)).toBe('champion');
  });

  it('cada tramo de 5 pisos tiene su tipo y los 18 tipos se recorren', () => {
    expect(towerTheme(1)).toBe(towerTheme(5));
    expect(towerTheme(6)).not.toBe(towerTheme(5));
    expect(new Set(Array.from({ length: 18 }, (_, i) => towerTheme(i * 5 + 1))).size).toBe(18);
    expect(towerTheme(91)).toBe(towerTheme(1)); // vuelve a empezar
    expect(new Set(TRAMO_TYPES)).toEqual(new Set(TYPE_IDS));
  });

  it('el nivel mínimo del piso sube poco a poco, con un escalón en cada punto de control, y no pasa de 98', () => {
    let prev = 0;
    for (let f = 1; f <= 400; f++) {
      const m = towerMinLevel(f);
      expect(m, `piso ${f}`).toBeGreaterThanOrEqual(prev);
      expect(m, `piso ${f}`).toBeLessThanOrEqual(98);
      // entre pisos corrientes sube como mucho 1 nivel; el escalón (el piso del jefe) suma el de la regla
      if (f > 1 && m < 98) expect(m - prev, `piso ${f}`).toBeLessThanOrEqual(isBossFloor(f) ? 1 + TOWER_RULES.minStep : 1);
      prev = m;
    }
    // valores de la curva elegida (base 4, +0,6 por piso, escalón 2 en cada punto de control)
    expect([1, 5, 9, 10, 20, 30, 50, 75, 100].map((f) => towerMinLevel(f))).toEqual([4, 6, 9, 11, 19, 27, 43, 62, 83]);
    expect(towerMinLevel(10) - towerMinLevel(9)).toBeGreaterThanOrEqual(TOWER_RULES.minStep);
    expect(towerMinLevel(500)).toBe(98);
  });

  it('el nivel es el mayor entre el mínimo del piso y el que sigue a tu equipo, sube con el piso (sin bajar nunca fuera de los jefes), no pasa de 98 y los jefes llevan algo más', () => {
    for (const T of [15, 30, 60, 75, 95, 99]) {
      let prev = 0;
      for (let f = 1; f <= 200; f++) {
        const lv = towerLevel(f, T);
        expect(lv, `T=${T} piso ${f}`).toBe(Math.min(98, Math.max(towerMinLevel(f), towerAdaptiveLevel(f, T))));
        expect(lv, `T=${T} piso ${f}`).toBeLessThanOrEqual(98);
        expect(lv, `T=${T} piso ${f}`).toBeGreaterThanOrEqual(towerMinLevel(f));
        if (!isBossFloor(f) && !isBossFloor(f - 1)) expect(lv, `T=${T} piso ${f}`).toBeGreaterThanOrEqual(prev);
        if (!isBossFloor(f)) prev = lv;
      }
    }
    expect(towerMargin(1)).toBe(TOWER_RULES.marginStart + Math.floor(1 * TOWER_RULES.marginPerFloor));
    expect(towerMargin(500)).toBe(TOWER_RULES.marginMax);
    // un jefe de un equipo fuerte lleva el extra de la regla sobre el piso anterior (más lo que sube el margen)
    expect(towerAdaptiveLevel(10, 60)).toBe(towerAdaptiveLevel(9, 60) + TOWER_RULES.boss + (towerMargin(10) - towerMargin(9)));
  });

  it('con un equipo flojo manda el mínimo (empieza por debajo de tu equipo y acaba muy por encima); con uno fuerte, el nivel que sigue a tu equipo', () => {
    expect(towerLevel(1, 15)).toBe(4);
    expect(towerLevel(1, 15)).toBeLessThan(15);
    expect(towerLevel(100, 15)).toBe(towerMinLevel(100));
    expect(towerLevel(100, 15)).toBeGreaterThan(60); // más allá del techo de diseño de 60: el mínimo no está limitado por él
    expect(towerLevel(1, 75)).toBeLessThan(75 - 15);
    expect(towerLevel(100, 75)).toBe(towerMinLevel(100)); // 83: el mínimo del piso ya supera a tu equipo
    expect(towerLevel(50, 75)).toBe(77); // el techo de siempre: tu equipo + 2
    expect(towerLevel(100, 95)).toBe(97);
    expect(towerLevel(100, 99)).toBe(98); // y nunca más de 98
  });

  it('hay especies candidatas para cada tipo y cada piso (nunca un grupo vacío), solo formas finales, sin legendarios ni crías', () => {
    for (const type of TYPE_IDS) {
      for (const f of [1, 10, 25, 50, 100, 400]) {
        const pool = towerPool(type, f);
        expect(pool.length, `${type} piso ${f}`).toBeGreaterThan(0);
        for (const id of pool) {
          const sp = SPECIES.get(id)!;
          expect(sp.legendary, String(id)).toBeFalsy();
          expect(sp.baby, String(id)).toBeFalsy();
          expect(sp.evolves ?? [], String(id)).toEqual([]);
        }
      }
    }
    expect(towerPool(null, 1).length).toBeGreaterThan(20);
  });
});

describe('buildTowerTeam', () => {
  it('es determinista con la misma semilla y respeta el tamaño y el nivel del piso', () => {
    for (const f of [1, 7, 13, 20, 55]) {
      const a = buildTowerTeam(f, mulberry32(9), 75);
      const b = buildTowerTeam(f, mulberry32(9), 75);
      expect(a.map((c) => [c.species, c.level, c.moves])).toEqual(b.map((c) => [c.species, c.level, c.moves]));
      expect(a).toHaveLength(towerTeamSize(f));
      expect(a.every((c) => c.level === towerLevel(f, 75)), `piso ${f}`).toBe(true);
      expect(a.every((c) => c.hp === maxHpOf(c))).toBe(true);
    }
  });

  it('sin especies repetidas en un equipo (con la reserva de especies que hay)', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const ids = buildTowerTeam(25, mulberry32(seed), 75).map((c) => c.species);
      expect(new Set(ids).size, `semilla ${seed}`).toBe(ids.length);
    }
  });

  it('la mayoría es del tipo del tramo, con algo de variedad', () => {
    let themed = 0;
    let all = 0;
    for (let seed = 1; seed <= 80; seed++) {
      for (const c of buildTowerTeam(31, mulberry32(seed), 75)) {
        all++;
        if (SPECIES.get(c.species)!.types.includes(towerTheme(31))) themed++;
      }
    }
    expect(themed / all).toBeGreaterThan(0.6);
    expect(themed / all).toBeLessThan(0.97);
  });

  it('los jefes llevan un imán del tipo de su última criatura y, desde el 20, Restos en la penúltima', () => {
    const boss = buildTowerTeam(10, mulberry32(3), 75);
    expect(boss[boss.length - 1].held).toBe(`iman_${SPECIES.get(boss[boss.length - 1].species)!.types[0]}`);
    const boss20 = buildTowerTeam(20, mulberry32(3), 75);
    expect(boss20[boss20.length - 2].held).toBe('restos');
    expect(buildTowerTeam(11, mulberry32(3), 75).every((c) => !c.held)).toBe(true);
    expect(buildTowerTeam(10, mulberry32(3), 75).slice(0, -1).every((c) => !c.held)).toBe(true);
  });
});

describe('premios', () => {
  it('el tramo de premios sigue a las medallas y, el último, a ser Campeón', () => {
    expect(towerTier(withBadges(1))).toBe(TOWER_TIERS[0]);
    expect(towerTier(withBadges(3))).toBe(TOWER_TIERS[0]);
    expect(towerTier(withBadges(4))).toBe(TOWER_TIERS[1]);
    expect(towerTier(withBadges(8))).toBe(TOWER_TIERS[2]);
    expect(towerTier(withBadges(12))).toBe(TOWER_TIERS[3]);
    expect(towerTier(withBadges(14))).toBe(TOWER_TIERS[3]); // todas las medallas, sin ser Campeón
    const champ = withBadges(14);
    champ.league = { stage: 0, clears: 1, paid: 5, hall: [] };
    expect(towerTier(champ)).toBe(TOWER_TIERS[4]);
    expect(towerTier(newGame('Prueba', 1, mulberry32(5), 0))).toBe(TOWER_TIERS[0]);
  });

  it('los tramos son crecientes (medallas, tope de dinero, porcentaje de los hitos) y solo el Campeón tiene los mejores objetos', () => {
    for (let i = 1; i < TOWER_TIERS.length; i++) {
      expect(TOWER_TIERS[i].medals).toBeGreaterThanOrEqual(TOWER_TIERS[i - 1].medals);
      expect(TOWER_TIERS[i].moneyCap).toBeGreaterThan(TOWER_TIERS[i - 1].moneyCap);
      expect(TOWER_TIERS[i].milestonePct).toBeGreaterThan(TOWER_TIERS[i - 1].milestonePct);
    }
    expect(TOWER_TIERS.filter((t) => t.champion)).toEqual([TOWER_TIERS[TOWER_TIERS.length - 1]]);
    expect(TOWER_TIERS[TOWER_TIERS.length - 1].milestonePct).toBe(100);
    const itemsOf = (t: (typeof TOWER_TIERS)[number]): string[] => [...t.pool, ...Object.values(t.milestoneItems).flatMap((o) => Object.keys(o))];
    for (const t of TOWER_TIERS) for (const id of itemsOf(t)) expect(ITEMS[id], id).toBeDefined();
    const nonChampion = TOWER_TIERS.filter((t) => !t.champion).flatMap(itemsOf);
    expect(nonChampion).not.toContain('caramelo_raro');
    expect(nonChampion).not.toContain('masterball');
    expect(itemsOf(TOWER_TIERS[TOWER_TIERS.length - 1])).toEqual(expect.arrayContaining(['caramelo_raro', 'masterball']));
  });

  it('el premio ordinario tiene tope por piso y por tramo, objetos cada 5 pisos (el doble en los jefes) y todos los objetos existen', () => {
    for (const tier of TOWER_TIERS) {
      for (let f = 1; f <= 300; f++) {
        const r = floorReward(f, tier);
        expect(r.money, `piso ${f}`).toBeLessThanOrEqual(tier.moneyCap);
        expect(r.money).toBeGreaterThan(0);
        expect(r.money).toBe(Math.min(tier.moneyCap, floorMoney(f)));
        for (const id of Object.keys(r.items)) expect(ITEMS[id], `${id} piso ${f}`).toBeDefined();
        if (f % 5 !== 0) expect(r.items).toEqual({});
        else expect(Object.values(r.items)[0]).toBe(isBossFloor(f) ? 2 : 1);
      }
    }
    const top = TOWER_TIERS[TOWER_TIERS.length - 1];
    expect(floorReward(1, top).money).toBeLessThan(floorReward(30, top).money);
    expect(floorReward(200, top).money).toBe(2500);
    expect(floorReward(40, TOWER_TIERS[0]).money).toBe(200);
  });

  it('con menos medallas el mismo piso paga menos (o igual), nunca más', () => {
    for (let f = 1; f <= 120; f++) for (let i = 1; i < TOWER_TIERS.length; i++) expect(floorReward(f, TOWER_TIERS[i]).money).toBeGreaterThanOrEqual(floorReward(f, TOWER_TIERS[i - 1]).money);
  });

  it('lo máximo que puede dar la Torre del piso 1 al 100 (solo la primera vez) está acotado: 130.750 monedas con todo (antes, 385.800)', () => {
    const total = (tier: (typeof TOWER_TIERS)[number]): number => {
      let sum = 0;
      for (let f = 1; f <= 100; f++) sum += floorReward(f, tier).money;
      for (const m of MILESTONE_FLOORS) sum += milestoneReward(m, tier).money;
      return sum;
    };
    expect(total(TOWER_TIERS[TOWER_TIERS.length - 1])).toBe(85750 + 45000);
    for (let i = 1; i < TOWER_TIERS.length; i++) expect(total(TOWER_TIERS[i])).toBeGreaterThan(total(TOWER_TIERS[i - 1]));
    expect(total(TOWER_TIERS[0])).toBeLessThan(30000); // el tramo 1 (sin alcanzar jamás el piso 100): 26.550
  });

  it('los hitos son los pisos 10, 25, 50 y 100, con dinero proporcional al tramo y objetos que existen', () => {
    expect(MILESTONE_FLOORS).toEqual([10, 25, 50, 100]);
    for (const m of MILESTONE_FLOORS) {
      const top = milestoneReward(m);
      expect(top.money).toBe(MILESTONE_MONEY[m]);
      expect(milestoneReward(m, TOWER_TIERS[0]).money).toBe(Math.round((MILESTONE_MONEY[m] * TOWER_TIERS[0].milestonePct) / 100));
      for (const tier of TOWER_TIERS) for (const id of Object.keys(milestoneReward(m, tier).items)) expect(ITEMS[id], `${id} hito ${m}`).toBeDefined();
    }
    expect(milestoneReward(100).items).toEqual({ masterball: 1 });
    expect(milestoneReward(100, TOWER_TIERS[3]).items).not.toHaveProperty('masterball');
  });
});

describe('máquina de estados', () => {
  it('primera vez que se supera un piso: cobra el premio, sube el mejor y pasa al siguiente', () => {
    const s = game();
    const money = s.player.money;
    const r = winFloor(s);
    expect(r).toMatchObject({ first: true, checkpoint: false, cleared: 1, next: 2 });
    expect(r.reward).toEqual(floorReward(1));
    expect(s.player.money).toBe(money + floorReward(1).money);
    expect(s.tower).toEqual({ best: 1, floor: 2, checkpoint: 0, claimed: [] });
  });

  it('repetir un piso ya superado (floor ≤ best) NO da dinero ni objetos', () => {
    const s = game();
    s.tower = { best: 5, floor: 3, checkpoint: 0, claimed: [] };
    const money = s.player.money;
    const bag = { ...s.bag };
    const r = winFloor(s);
    expect(r.first).toBe(false);
    expect(r.reward).toEqual({ money: 0, items: {} });
    expect(s.player.money).toBe(money);
    expect(s.bag).toEqual(bag);
    expect(s.tower).toMatchObject({ best: 5, floor: 4 });
  });

  it('un piso con objeto lo da la primera vez y no la segunda', () => {
    const s = game();
    s.tower = { best: 4, floor: 5, checkpoint: 0, claimed: [] };
    const [id] = Object.keys(floorReward(5).items);
    const before = s.bag[id] ?? 0;
    winFloor(s);
    expect(s.bag[id]).toBe(before + 1);
    s.tower.floor = 5;
    winFloor(s);
    expect(s.bag[id]).toBe(before + 1);
  });

  it('el piso 10: descanso completo (equipo y caja), punto de control y hito de una sola vez', () => {
    const s = game();
    s.tower = { best: 9, floor: 10, checkpoint: 0, claimed: [] };
    for (const c of [...s.team, ...s.box]) c.hp = 1;
    s.team[0].status = 'psn';
    s.box.push(createCreature(25, 20, mulberry32(1)));
    s.box[0].hp = 1;
    const money = s.player.money;
    const r = winFloor(s);
    expect(r.checkpoint).toBe(true);
    expect(r.milestone?.floor).toBe(10);
    expect(s.tower).toMatchObject({ best: 10, floor: 11, checkpoint: 10, claimed: [10] });
    expect([...s.team, ...s.box].every((c) => c.hp === maxHpOf(c) && !c.status)).toBe(true);
    expect(s.player.money).toBe(money + floorReward(10).money + milestoneReward(10).money);
    expect(s.bag.caramelo_raro).toBe(1);
    // volver a pasar por el piso 10 (tras perder más arriba): descanso sí, hito y premio no
    s.tower.floor = 10;
    const again = winFloor(s);
    expect(again).toMatchObject({ first: false, checkpoint: true });
    expect(again.milestone).toBeUndefined();
    expect(s.bag.caramelo_raro).toBe(1);
    expect(s.tower.claimed).toEqual([10]);
  });

  it('el premio y el hito dependen de tus medallas: con 1 medalla (sin ser Campeón) el piso paga el tope de ese tramo y el hito 10 es el pequeño, una sola vez', () => {
    const s = withBadges(1);
    s.tower = { best: 39, floor: 40, checkpoint: 30, claimed: [10, 25] };
    const m0 = s.player.money;
    expect(winFloor(s)).toMatchObject({ first: true, checkpoint: true });
    expect(s.player.money - m0).toBe(200); // tope del tramo 1; los hitos 10 y 25 ya estaban y el 50 aún no se alcanza
    expect(s.bag.caramelo_raro).toBeUndefined();
    const s2 = withBadges(1);
    s2.tower = { best: 9, floor: 10, checkpoint: 0, claimed: [] };
    const m1 = s2.player.money;
    const r = winFloor(s2);
    expect(r.milestone?.floor).toBe(10);
    expect(r.milestone?.reward).toEqual(milestoneReward(10, TOWER_TIERS[0]));
    expect(s2.player.money - m1).toBe(floorReward(10, TOWER_TIERS[0]).money + milestoneReward(10, TOWER_TIERS[0]).money);
    expect(s2.bag.caramelo_raro).toBeUndefined();
    expect(s2.bag.superpocion).toBeGreaterThanOrEqual(3);
  });

  it('perder vuelve al último punto de control (no al piso 1) y no cambia el mejor piso', () => {
    const s = game();
    s.tower = { best: 17, floor: 18, checkpoint: 10, claimed: [10] };
    expect(loseFloor(s)).toBe(11);
    expect(s.tower).toMatchObject({ best: 17, floor: 11, checkpoint: 10 });
    s.tower.checkpoint = 0;
    s.tower.floor = 4;
    expect(loseFloor(s)).toBe(1);
  });

  it('recorrido completo: perder, volver al punto de control y repetir tramo no da premios dos veces', () => {
    const s = game();
    const m0 = s.player.money;
    for (let i = 0; i < 12; i++) winFloor(s); // pisos 1–12 (punto de control en el 10)
    const m1 = s.player.money;
    expect(s.tower).toMatchObject({ best: 12, floor: 13, checkpoint: 10 });
    loseFloor(s); // pierde en el 13
    expect(s.tower!.floor).toBe(11);
    winFloor(s); // 11 otra vez
    winFloor(s); // 12 otra vez
    expect(s.player.money).toBe(m1); // nada nuevo
    winFloor(s); // 13 por primera vez
    expect(s.player.money).toBe(m1 + floorReward(13).money);
    expect(m1).toBeGreaterThan(m0);
  });

  it('los hitos 25, 50 y 100 se reclaman al llegar y una sola vez', () => {
    const s = game();
    s.tower = { best: 24, floor: 25, checkpoint: 20, claimed: [10] };
    expect(winFloor(s).milestone?.floor).toBe(25);
    expect(s.bag.revivir).toBeGreaterThanOrEqual(3);
    expect(s.bag.elixir).toBeGreaterThanOrEqual(2);
    s.tower = { ...s.tower!, best: 99, floor: 100, claimed: [10, 25, 50] };
    expect(winFloor(s).milestone?.floor).toBe(100);
    expect(s.bag.masterball).toBe(1);
    s.tower.floor = 100;
    expect(winFloor(s).milestone).toBeUndefined();
    expect(s.bag.masterball).toBe(1);
  });

  it('tope del último piso: no pasa de MAX_FLOOR + 1', () => {
    const s = game();
    s.tower = { best: MAX_FLOOR - 1, floor: MAX_FLOOR, checkpoint: 990, claimed: [10, 25, 50, 100] };
    winFloor(s);
    winFloor(s);
    expect(s.tower!.floor).toBe(MAX_FLOOR + 1);
  });
});

describe('saneado de lo guardado', () => {
  it('acepta un estado válido tal cual y descarta el vacío', () => {
    expect(cleanTower({ best: 12, floor: 13, checkpoint: 10, claimed: [10] })).toEqual({ best: 12, floor: 13, checkpoint: 10, claimed: [10] });
    expect(cleanTower({ best: 0, floor: 1, checkpoint: 0, claimed: [] })).toBeUndefined();
  });

  it('acota y repara: enteros, punto de control múltiplo de 10 y no mayor que el mejor, piso entre el control y el mejor + 1, hitos de la lista y ya alcanzados', () => {
    expect(cleanTower({ best: 1e12, floor: 1e12, checkpoint: 1e12, claimed: [10, 25, 50, 100, 7] })).toEqual({ best: 999, floor: 1000, checkpoint: 990, claimed: [10, 25, 50, 100] });
    expect(cleanTower({ best: 14, floor: 99, checkpoint: 17, claimed: [10, 25, 10] })).toEqual({ best: 14, floor: 15, checkpoint: 10, claimed: [10] });
    expect(cleanTower({ best: 14, floor: 2, checkpoint: 10, claimed: [] })).toEqual({ best: 14, floor: 11, checkpoint: 10, claimed: [] });
    expect(cleanTower({ best: 5, floor: 3, checkpoint: 40, claimed: [] })).toEqual({ best: 5, floor: 3, checkpoint: 0, claimed: [] });
    expect(cleanTower({ best: -4, floor: -9, checkpoint: -1, claimed: [50] })).toBeUndefined();
    expect(cleanTower({ best: 12.9, floor: 13.2, checkpoint: 10.7, claimed: [10] })).toEqual({ best: 12, floor: 13, checkpoint: 10, claimed: [10] });
  });

  it('lo que no es un objeto, o trae basura, no rompe', () => {
    for (const bad of [undefined, null, 'x', 7, [], [1], true]) expect(cleanTower(bad), String(bad)).toBeUndefined();
    expect(cleanTower({ best: 'x', floor: NaN, checkpoint: {}, claimed: 'no' })).toBeUndefined();
    expect(cleanTower({ best: 20, floor: 21, checkpoint: 20, claimed: [null, 'a', {}, 10] })).toEqual({ best: 20, floor: 21, checkpoint: 20, claimed: [10] });
  });
});
