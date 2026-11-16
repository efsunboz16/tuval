import { createConfig } from '@tuval/config/eslint';
import nextVitals from 'eslint-config-next/core-web-vitals';

const config = [
  // Next's rules first: the shared config must come last so its type-aware parser wins.
  ...nextVitals,
  ...createConfig({
    tsconfigRootDir: import.meta.dirname,
    ignores: ['next-env.d.ts'],
  }),
];

export default config;
