import { defineConfig } from 'vitest/config';

// Needs the Firestore emulator: run with `npm run test:rules`.
export default defineConfig({
  test: { include: ['tests/rules/**/*.test.ts'], fileParallelism: false, testTimeout: 90000 },
});
