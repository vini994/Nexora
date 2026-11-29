import type { Config } from 'jest';
import { baseJestConfig } from './jest.base';

const config: Config = {
  ...baseJestConfig,
  testMatch: ['<rootDir>/tests/integration/**/*.spec.ts'],
};

export default config;
