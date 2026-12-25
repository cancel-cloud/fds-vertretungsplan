import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Existing effect-driven state updates need a separate component refactor.
      'react-hooks/set-state-in-effect': 'off',
    },
  },
  globalIgnores(['src/generated/prisma/**', '.next/**', 'out/**', 'build/**', 'next-env.d.ts']),
]);
