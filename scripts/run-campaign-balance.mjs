import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BALANCE_SEEDS, runCampaignSimulation } from './campaign-balance.mjs';
const require = createRequire(import.meta.url);
const platformPackage = process.platform === 'win32'
  ? `@esbuild/win32-${process.arch}/esbuild.exe`
  : `@esbuild/${process.platform}-${process.arch}/bin/esbuild`;
const output = resolve('.checks/campaign-balance-modules.mjs');
mkdirSync(resolve('.checks'), { recursive: true });
const result = spawnSync(require.resolve(platformPackage), ['scripts/test-entry.ts', '--bundle', '--platform=node', '--format=esm', `--outfile=${output}`], { stdio: 'inherit' });
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
if (process.argv.includes('--test')) {
  const tests = spawnSync(process.execPath, ['--test', '--test-isolation=none', 'scripts/advanced-campaign.test.mjs', 'scripts/campaign-regressions.test.mjs'],
    { stdio: 'inherit', env: { ...process.env, ENGINE_TEST_BUNDLE: output } });
  if (tests.error) throw tests.error;
  process.exit(tests.status ?? 1);
}
const api = await import(pathToFileURL(output).href);
const results = [];
for (const index of [4, 6, 7, 8, 9]) {
  const { level } = api.campaignLevelAt(index);
  for (const seed of BALANCE_SEEDS) {
    for (const policy of ['idle', 'steady', 'balanced']) results.push(runCampaignSimulation(api, level, seed, policy));
  }
}
writeFileSync(resolve('.checks/campaign-balance-results.json'), `${JSON.stringify(results, null, 2)}\n`);
const avg = (rows, key) => Number((rows.reduce((n, r) => n + r[key], 0) / rows.length).toFixed(1));
console.table([4, 6, 7, 8, 9].flatMap(index => ['idle', 'steady', 'balanced'].map(policy => {
  const rows = results.filter(r => r.level === `campaign-0${index}` && r.policy === policy);
  return { level: index, policy, closes: rows.filter(r => r.endReason === 'closing').length + '/' + rows.length,
    scoreMin: Math.min(...rows.map(r => r.score)), scoreAvg: avg(rows, 'score'), stars: [...new Set(rows.map(r => r.stars))].join(','),
    rides: avg(rows, 'rides'), abandoned: avg(rows, 'abandoned'), meanComplaint: avg(rows, 'meanComplaint'),
    finalComplaintMax: Math.max(...rows.map(r => r.complaint)), relocatedMin: Math.min(...rows.map(r => r.relocated)),
    dispatches: avg(rows, 'dispatches'), blockedMinutes: avg(rows, 'blockedMinutes') };
})));
console.log('Raw seeded runs: .checks/campaign-balance-results.json');
