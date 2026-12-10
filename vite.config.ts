import { defineConfig } from 'vitest/config';

// 30 s por prueba: los tests de simulación se enlentecen mucho cuando Vitest los reparte entre procesos.
export default defineConfig({
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 30_000 },
});
