// Writes .expo/types/router.d.ts from src/app, as `expo start` does, so typecheck (CI
// included) checks every href against the real routes even without Metro running.
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Read when the module loads, so it is set first. Forward slashes: the route scanner
// does not understand Windows separators.
process.env.EXPO_ROUTER_APP_ROOT = path.join(root, 'src', 'app').split(path.sep).join('/');

const require = createRequire(import.meta.url);
const typedRoutes = require(
  require.resolve('@expo/router-server/build/typed-routes', {
    paths: [path.dirname(require.resolve('expo/package.json'))],
  }),
);

const typesDir = path.join(root, '.expo', 'types');
mkdirSync(typesDir, { recursive: true });
typedRoutes.regenerateDeclarations(typesDir, {});
