'use strict';

const { execFileSync, spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store } = require('../desktop/local-ai/src/store.cjs');

const build = '98a74c97ea09ac72f6ceda1559808fc0a2f447ce';
const modelRevision = 'df53755cb8741843af8e019e088819fbef17e29b';
const modelSource = 'https://huggingface.co/nvidia/NVIDIA-Nemotron-Labs-Dory1.0-4B-GGUF/resolve/' + modelRevision + '/';
const output = path.join(__dirname, '..', 'desktop', 'local-ai', 'dist', 'runtime');
const win = process.platform === 'win32';
const exe = win ? 'en.exe' : 'en';
const variant = process.platform + '-' + process.arch + '-b0';
const suppliedSource = process.env.E_APP_DEXTER_BUILD_DIR;
const source = suppliedSource || fs.mkdtempSync(path.join(os.tmpdir(), 'e-app-dexter-'));
const buildDir = path.join(source, 'build');
const run = (command, args, options = {}) => execFileSync(command, args, { stdio: 'inherit', ...options });

async function fetchFile(url, dest) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw Error('Unable to download runtime notice: HTTP ' + response.status);
  fs.writeFileSync(dest, Buffer.from(await response.arrayBuffer()));
}

async function main() {
  if (!suppliedSource) {
    run('git', ['init', '-q'], { cwd: source });
    run('git', ['fetch', '--depth', '1', 'https://github.com/brianchmielNV/llama.cpp.git', build], { cwd: source });
    run('git', ['checkout', '--detach', 'FETCH_HEAD'], { cwd: source });
  }
  const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: source, encoding: 'utf8' }).trim();
  if (revision !== build) throw Error('Dexter runtime source has the wrong revision.');
  const cmake = process.env.E_APP_DEXTER_CMAKE || 'cmake';
  run(cmake, ['-S', source, '-B', buildDir,
    ...(win ? ['-A', 'x64', '-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded'] : []),
    '-DCMAKE_BUILD_TYPE=Release', '-DBUILD_SHARED_LIBS=OFF', '-DGGML_NATIVE=OFF',
    '-DGGML_OPENMP=OFF', '-DGGML_BACKEND_DL=OFF', '-DLLAMA_OPENSSL=OFF',
    '-DLLAMA_BUILD_SERVER=ON', '-DLLAMA_BUILD_UI=OFF', '-DLLAMA_USE_PREBUILT_UI=OFF',
    '-DLLAMA_BUILD_TESTS=OFF', '-DLLAMA_BUILD_EXAMPLES=OFF']);
  run(cmake, ['--build', buildDir, '--config', 'Release', '--parallel', String(Math.min(os.availableParallelism(), 6)), '--target', 'llama-server']);
  const runtime = path.join(buildDir, 'bin', ...(win ? ['Release', 'llama-server.exe'] : ['llama-server']));
  const version = spawnSync(runtime, ['--version'], { encoding: 'utf8', timeout: 15000 });
  if (version.status !== 0 || !((version.stdout ?? '') + (version.stderr ?? '')).includes(build.slice(0, 7))) {
    throw Error('The compiled runtime did not report the pinned revision.');
  }
  const destination = path.join(output, variant);
  fs.mkdirSync(destination, { recursive: true });
  fs.copyFileSync(runtime, path.join(destination, exe));
  fs.copyFileSync(path.join(source, 'LICENSE'), path.join(destination, 'LICENSE'));
  const notices = path.join(output, 'notices');
  fs.mkdirSync(notices, { recursive: true });
  await Promise.all([
    fetchFile(modelSource + 'README.md', path.join(notices, 'NOTICE-MODEL.md')),
    fetchFile('https://raw.githubusercontent.com/OpenMDW/OpenMDW/refs/heads/main/1.1/LICENSE.OpenMDW-1.1', path.join(notices, 'NOTICE-LICENSE.txt')),
  ]);
  const files = [exe, 'LICENSE'].map(name => {
    const data = fs.readFileSync(path.join(destination, name));
    return { name, bundled: true, sha256: createHash('sha256').update(data).digest('hex'), size: data.length };
  });
  const manifest = {
    engine: {
      version: build.slice(0, 10), build, family: 'dory',
      overrides: { loops: 'dory.num_loops', cache: 'dory.recurrent_kv_cache_mode' },
      platforms: { [variant]: { files } },
    },
    models: {
      'm1-q3': {
        name: 'm1-q3.bin',
        url: modelSource + 'NVIDIA-Nemotron-Labs-Dory1.0-4B-Q5_K_M.gguf?download=true',
        sha256: '96080be49ffd67b916018b7bdef8c484762576fb52780e10ab98ac4978a660e0',
        size: 3673288864,
      },
    },
  };
  const store = new Store({ dir: source, manifest, bundledRoot: output });
  if (!store.inventory().q3 || store.engineInfo('cpu').variant !== variant) {
    throw Error('The runtime package is missing its model or CPU pack.');
  }
  fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
}

main().finally(() => {
  if (!suppliedSource) fs.rmSync(source, { recursive: true, force: true });
}).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
