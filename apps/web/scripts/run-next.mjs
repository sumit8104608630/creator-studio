import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const nextBin = require.resolve('next/dist/bin/next');
const args = process.argv.slice(2);

const env = { ...process.env };

// Windows Application Control / Smart App Control may block unsigned native .node addons.
// If native SWC cannot load, automatically point Next.js to the installed WASM fallback.
if (process.platform === 'win32' && !env.NEXT_TEST_WASM_DIR) {
  try {
    require('@next/swc-win32-x64-msvc');
  } catch {
    try {
      const wasmPkgPath = require.resolve('@next/swc-wasm-nodejs/package.json');
      env.NEXT_TEST_WASM = '1';
      env.NEXT_TEST_WASM_DIR = path.dirname(wasmPkgPath);
    } catch {
      // Fallback to Next.js default behavior if WASM package is absent.
    }
  }
}

const child = spawn(process.execPath, [nextBin, ...args], {
  stdio: 'inherit',
  env,
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});
