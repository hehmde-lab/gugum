import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Only these exact legacy contents are exempt. A first edit opts the file into Prettier.
const baseline = {
  'src/api.ts': '7f6c288521e90c436e2867b1b9d9701228415f56693e426196e065ea48d0d403',
  'src/styles.css': '98b5762987d50c9558b0883630507004b39edfc62f691cb347340243d53d7c9c',
};
const unchanged = Object.entries(baseline)
  .filter(
    ([path, hash]) =>
      existsSync(path) && createHash('sha256').update(readFileSync(path)).digest('hex') === hash,
  )
  .map(([path]) => '!' + path);
const cli = fileURLToPath(import.meta.resolve('prettier/bin/prettier.cjs'));
const { status, error } = spawnSync(
  process.execPath,
  [cli, process.argv[2], 'src', 'eslint.config.js', 'vite.config.ts', 'format.mjs', ...unchanged],
  { stdio: 'inherit' },
);
if (error) throw error;
process.exitCode = status ?? 1;
