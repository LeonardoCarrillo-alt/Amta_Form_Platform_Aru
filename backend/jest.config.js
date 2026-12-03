/**
 * Configuración de Jest del backend de Aru.
 *
 * Se usa un archivo `.js` en CommonJS a propósito: evita depender de ts-node
 * solo para leer la configuración. Los archivos `.ts` se transforman con ts-jest
 * usando el tsconfig de `src/`.
 *
 * @type {import('jest').Config}
 */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  testMatch: ['**/__tests__/**/*.test.ts', '**/*.test.ts'],
  clearMocks: true,
  collectCoverageFrom: ['src/lib/**/*.ts', '!src/lib/**/__tests__/**'],
  coverageDirectory: 'coverage',
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/src/tsconfig.json' }],
  },
};
