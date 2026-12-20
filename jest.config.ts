import type { Config } from 'jest';

const swc = {
  jsc: {
    target: 'es2022',
    parser: { syntax: 'typescript', decorators: true, dynamicImport: true },
    transform: { decoratorMetadata: true, legacyDecorator: true },
    keepClassNames: true,
    externalHelpers: true,
    loose: true,
  },
  module: { type: 'commonjs' },
  sourceMaps: true,
  swcrc: false,
};

export default {
  testEnvironment: 'node',
  testTimeout: 30_000,
  roots: ['<rootDir>/src/spec'],
  testMatch: ['**/*.spec.ts'],
  setupFiles: ['@angular/compiler', '@angular/localize/init'],
  transform: { '^.+\\.(ts|js|mjs)$': ['@swc/jest', swc] },
  transformIgnorePatterns: [
    'node_modules/(?!.*(@angular|@fortawesome|@microsoft|@openng|earcut|mediabunny|rejiggie-client|rxjs|tslib|uqr))',
  ],
  moduleFileExtensions: ['ts', 'js', 'mjs', 'json'],
} satisfies Config;
