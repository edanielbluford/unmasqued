import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.spec.ts', 'test/**/*.spec.ts'],
    // Builds the migrated template database the tests copy. Needs Postgres:
    // `npm run infra:up` locally, a service container in CI.
    globalSetup: ['test/database/global-setup.ts'],
  },
});
