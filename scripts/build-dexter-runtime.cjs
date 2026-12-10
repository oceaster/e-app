'use strict';
// THE APP'S DEXTER RUNTIME: the engine packs one dexter-engine.yml run published, and the model.
//
// Nothing is compiled here. `ENGINE_PACKS` names that run's `engine-packs.json` by URL and sha256;
// this platform's CPU pack is downloaded, verified and BUNDLED (every machine can run it), and the
// GPU packs are listed by URL and hash so the store downloads one only on a machine that can use it
// (desktop/local-ai/src/store.cjs). scripts/build-dexter-engine.cjs says why the engine, CUDA and
// their versions are the ones they are.
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Store } = require('../desktop/local-ai/src/store.cjs');

const ENGINE_PACKS = {
  url: 'https://github.com/oceaster/e-app/releases/download/dexter-engine-98a74c97ea-cu1291-1/engine-packs.json',
  sha256: 'eb872039974f29018b6d83f27f0cd49939b8a7482a92037f48576fb9abb869d4',
};
const modelRevision = 'df53755cb8741843af8e019e088819fbef17e29b';
const modelSource = 'https://huggingface.co/nvidia/NVIDIA-Nemotron-Labs-Dory1.0-4B-GGUF/resolve/' + modelRevision + '/';
const output = path.join(__dirname, '..', 'desktop', 'local-ai', 'dist', 'runtime');
const prefix = process.platform + '-' + process.arch + '-';
const sha256 = data => createHash('sha256').update(data).digest('hex');

async function fetchBytes(url, expected) {
  const response = await fetch(url, { signal: AbortSignal.timeout(10 * 60_000) });
  if (!response.ok) throw Error('HTTP ' + response.status + ' for ' + url);
  const data = Buffer.from(await response.arrayBuffer());
  if (expected && sha256(data) !== expected) throw Error('hash mismatch for ' + url);
  return data;
}

async function fetchFile(url, dest) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw Error('Unable to download runtime notice: HTTP ' + response.status);
  fs.writeFileSync(dest, Buffer.from(await response.arrayBuffer()));
}

async function main() {
  const published = JSON.parse(await fetchBytes(ENGINE_PACKS.url, ENGINE_PACKS.sha256));
  const mine = Object.entries(published.packs).filter(([variant]) => variant.startsWith(prefix));
  const cpu = mine.find(([, pack]) => pack.backend === 'cpu');
  if (!cpu) throw Error('the engine release has no CPU pack for ' + prefix.slice(0, -1));
  fs.rmSync(output, { recursive: true, force: true });
  const platforms = {};
  for (const [variant, pack] of mine) {
    const bundled = pack.backend === 'cpu';
    if (bundled) {
      fs.mkdirSync(path.join(output, variant), { recursive: true });
      for (const file of pack.files) fs.writeFileSync(path.join(output, variant, file.name), await fetchBytes(file.url, file.sha256));
    }
    platforms[variant] = { files: pack.files.map(({ name, size, sha256: hash, url }) =>
      bundled ? { name, size, sha256: hash, bundled: true } : { name, size, sha256: hash, url }) };
  }
  const notices = path.join(output, 'notices');
  fs.mkdirSync(notices, { recursive: true });
  await Promise.all([
    fetchFile(modelSource + 'README.md', path.join(notices, 'NOTICE-MODEL.md')),
    fetchFile('https://raw.githubusercontent.com/OpenMDW/OpenMDW/refs/heads/main/1.1/LICENSE.OpenMDW-1.1', path.join(notices, 'NOTICE-LICENSE.txt')),
  ]);
  const manifest = {
    engine: {
      version: published.release.replace(/^dexter-engine-/, ''), build: published.engine, family: 'dory',
      overrides: { loops: 'dory.num_loops', cache: 'dory.recurrent_kv_cache_mode' },
      platforms,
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
  const store = new Store({ dir: output, manifest, bundledRoot: output });
  if (!store.inventory().q3 || store.engineInfo('cpu').variant !== cpu[0]) {
    throw Error('The runtime package is missing its model or CPU pack.');
  }
  fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log('Dexter runtime: bundled ' + cpu[0] + '; offered ' + mine.filter(([, p]) => p.backend !== 'cpu').map(([v]) => v).join(', '));
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
