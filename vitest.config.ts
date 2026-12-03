import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['src/**/*.ts', 'public/lib/**/*.js'],
      // The entry point only wires a listener; the final serve() is a hard line
      // to cover from tests, so exclude it to keep reports honest and useful.
      exclude: ['src/server.ts'],
    },
  },
});
