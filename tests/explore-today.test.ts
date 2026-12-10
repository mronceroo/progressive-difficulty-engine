/**
 * Los encuentros de hoy, congelados (docs/DISENO_ALFAS_JEFES.md §3.1, commit 1): `exploreTile` en todas las zonas, con tres semillas y ocho situaciones (equipo de
 * nivel 5 o 60, 0 o 6 medallas, de día o de noche), 1.000 casillas cada una; se guarda el hash de cada serie y las primeras casillas. La fixture
 * `tests/fixtures/difficulty/explore-today.json` se generó con el código de ANTES de los salvajes alfa (`GEN_FIXTURES=1 npx vitest run tests/explore-today.test.ts`);
 * si este test falla, los encuentros de hoy han cambiado. Con los alfas apagados (`{ alphas: false }`) deben ser idénticos palabra por palabra.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { computeAll, type Series } from './helpers/explore-series';

const FILE = 'tests/fixtures/difficulty/explore-today.json';

describe('los encuentros de hoy no han cambiado', () => {
  it.skipIf(!process.env.GEN_FIXTURES)('genera la fixture (solo con el código de antes de los alfas)', () => {
    writeFileSync(FILE, JSON.stringify(computeAll({ alphas: false } as never)) + '\n');
  });

  it.skipIf(!!process.env.GEN_FIXTURES)('exploreTile con los alfas apagados, idéntico a la fixture congelada', () => {
    const frozen = JSON.parse(readFileSync(FILE, 'utf8')) as Record<string, Series>;
    const now = computeAll({ alphas: false });
    expect(Object.keys(now)).toEqual(Object.keys(frozen));
    for (const k of Object.keys(frozen)) expect(now[k], k).toEqual(frozen[k]);
  }, 120_000); // 120 s: solos tardan ≈ 10 s, pero con la suite entera y 20 hilos pasan de 30 s (tiempo agotado, no fallo)
});
