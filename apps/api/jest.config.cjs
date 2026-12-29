/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  rootDir: 'src',
  testRegex: '.*\\.spec\\.ts$',
  moduleFileExtensions: ['ts', 'js', 'json'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/../tsconfig.json' }],
  },
  // Live suites share a tenant. One temporarily changes its loyalty rate.
  // Isolate suites while preserving Promise.all races inside each test.
  ...(process.env.TEST_TENANT_DATABASE_URL ? { maxWorkers: 1 } : {}),
  clearMocks: true,
};
