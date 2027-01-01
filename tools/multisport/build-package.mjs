import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const compiler = fileURLToPath(new URL('./node_modules/typescript/bin/tsc', import.meta.url));
const run = (args) => execFileSync(process.execPath, [compiler, '-p', 'tsconfig.json', ...args], { stdio: 'inherit' });
run(['--outDir', 'dist/esm']);
run(['--module', 'CommonJS', '--moduleResolution', 'Node', '--declaration', 'false', '--outDir', 'dist/cjs']);
mkdirSync(resolve('dist/cjs'), { recursive: true });
writeFileSync(resolve('dist/cjs/package.json'), '{"type":"commonjs"}\n');
