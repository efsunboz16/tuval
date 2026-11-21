import { createConfig } from '@tuval/config/eslint';

export default createConfig({
  tsconfigRootDir: import.meta.dirname,
  ignores: ['.expo/**', 'android/**', 'ios/**'],
});
