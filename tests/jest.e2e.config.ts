import type { Config } from 'jest';
import { baseJestConfig } from './jest.base';

const config: Config = {
  ...baseJestConfig,
  testMatch: ['<rootDir>/tests/e2e/**/*.e2e-spec.ts'],
};

export default config;
