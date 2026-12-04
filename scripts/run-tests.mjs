import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

// Inherit stdio: some Windows workspaces deny the named pipes used by Node/esbuild.
// Compile test modules only; this never runs Vite or creates release assets.
const require = createRequire(import.meta.url);
const platformPackage = process.platform === 'win32'
  ? `@esbuild/win32-${process.arch}/esbuild.exe`
  : `@esbuild/${process.platform}-${process.arch}/bin/esbuild`;
const esbuild = require.resolve(platformPackage);
const output = resolve('.checks/test-modules.mjs');
mkdirSync(resolve('.checks'), { recursive: true });
function run(executable, args, options = {}) {
  const result = spawnSync(executable, args, { stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
run(esbuild, ['scripts/test-entry.ts', '--bundle', '--platform=node', '--format=esm', `--outfile=${output}`]);
const components = resolve('.checks/editor-components.mjs');
run(esbuild, ['scripts/editor-test-entry.ts', '--bundle', '--platform=node', '--format=esm', '--jsx=automatic',
  '--alias:react=./scripts/editor-test-hooks.mjs', '--alias:react/jsx-runtime=./scripts/editor-test-hooks.mjs',
  '--loader:.css=empty', `--outfile=${components}`]);
const workshop = resolve('.checks/workshop-components.mjs');
run(esbuild, ['scripts/workshop-test-entry.ts', '--bundle', '--platform=node', '--format=esm', '--jsx=automatic',
  '--alias:react=./scripts/editor-test-hooks.mjs', '--alias:react/jsx-runtime=./scripts/editor-test-hooks.mjs',
  '--loader:.css=empty', `--outfile=${workshop}`]);
const nodeMajor = Number(process.versions.node.split('.')[0]);
const testArgs = ['--test'];
if (nodeMajor >= 23) testArgs.push('--test-isolation=none');
run(process.execPath, [...testArgs,
  'scripts/routes.test.mjs', 'scripts/audio.test.mjs',
  'scripts/engine-regressions.test.mjs', 'scripts/editor-regressions.test.mjs',
  'scripts/campaign-regressions.test.mjs', 'scripts/workshop-regressions.test.mjs',
  'scripts/advanced-campaign.test.mjs', 'scripts/workshop-components.test.mjs',
  'scripts/native-bridge.test.mjs', 'scripts/workshop-server.test.mjs'], { env: { ...process.env,
    ROUTES_TEST_BUNDLE: output, ENGINE_TEST_BUNDLE: output, EDITOR_TEST_BUNDLE: output,
    NATIVE_BRIDGE_TEST_BUNDLE: output,
    EDITOR_COMPONENT_TEST_BUNDLE: components,
    WORKSHOP_COMPONENT_TEST_BUNDLE: workshop,
  } });
