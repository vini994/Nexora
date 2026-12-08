import type { Config } from 'jest';
import path from 'node:path';

const rootDir = path.resolve(__dirname, '..');

export const baseJestConfig: Config = {
  rootDir,
  testEnvironment: 'node',
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        tsconfig: path.join(rootDir, 'tsconfig.json'),
      },
    ],
  },
  moduleFileExtensions: ['ts', 'js', 'json'],
  testTimeout: 60000,
  moduleNameMapper: {
    '^\\./operations\\.generated\\.js$': path.join(
      rootDir,
      'packages/api-client/src/operations.generated.ts',
    ),
    '^@nexora/contracts$': path.join(rootDir, 'packages/contracts/src/index.ts'),
    '^@nexora/config$': path.join(rootDir, 'packages/config/src/index.ts'),
    '^@nexora/common$': path.join(rootDir, 'packages/common/src/index.ts'),
    '^@nexora/observability$': path.join(rootDir, 'packages/observability/src/index.ts'),
    '^@nexora/database$': path.join(rootDir, 'packages/database/src/index.ts'),
    '^@nexora/events$': path.join(rootDir, 'packages/events/src/index.ts'),
    '^@nexora/auth$': path.join(rootDir, 'packages/auth/src/index.ts'),
    '^@nexora/redis$': path.join(rootDir, 'packages/redis/src/index.ts'),
    '^@nexora/search$': path.join(rootDir, 'packages/search/src/index.ts'),
    '^@nexora/storage$': path.join(rootDir, 'packages/storage/src/index.ts'),
    '^@nexora/intelligence$': path.join(rootDir, 'packages/intelligence/src/index.ts'),
    '^@nexora/integrations$': path.join(rootDir, 'packages/integrations/src/index.ts'),
  },
  clearMocks: true,
};
