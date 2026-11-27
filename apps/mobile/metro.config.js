// Expo's monorepo defaults, minus folders Metro never bundles but would otherwise crawl and
// watch: native build output (a local Android build writes thousands of files under
// node_modules/**/android), the digitizer's Python environment and the web's Next build.
// Watching those hung Metro during a native build (ROADMAP 9.5).
// eslint-disable-next-line @typescript-eslint/no-require-imports -- Metro loads its config as CommonJS.
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

const sep = String.raw`[\\/]`;
const ignored = [
  new RegExp(`${sep}android${sep}(?:build|app${sep}build|\\.cxx|\\.gradle)${sep}.*`),
  new RegExp(`${sep}apps${sep}digitizer${sep}.*`),
  new RegExp(`${sep}apps${sep}web${sep}\\.next${sep}.*`),
];

const existing = config.resolver.blockList;
config.resolver.blockList = [
  ...(Array.isArray(existing) ? existing : existing ? [existing] : []),
  ...ignored,
];

module.exports = config;
