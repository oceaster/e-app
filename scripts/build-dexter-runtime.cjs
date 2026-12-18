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
const deepseekCatalog = require('../desktop/local-ai/deepseek41-models.json');

const ENGINE_PACKS = {
  url: 'https://github.com/oceaster/e-app/releases/download/dexter-engine-98a74c97ea-cu1291-1/engine-packs.json',
  sha256: 'eb872039974f29018b6d83f27f0cd49939b8a7482a92037f48576fb9abb869d4',
};
// Pro's own engine: upstream llama.cpp, newer than the Dory fork (scripts/build-dexter-engine.cjs).
// Its packs are all downloaded, the CPU one included, so the installer carries one engine.
const PRO_PACKS = {
  url: 'https://github.com/oceaster/e-app/releases/download/dexter-engine-77e37107f8-cu1291-1/engine-packs.json',
  sha256: 'c2755cca7955b3e0588cc6ac5151b4907e594160332626b1f6bb82ab24fbb0b1',
};
const DEEPSEEK_PACKS = {
  url: 'https://github.com/oceaster/e-app/releases/download/dexter-engine-3ea58b123c-cu1291-1/engine-packs.json',
  sha256: process.env.E_APP_DEEPSEEK_ENGINE_PACKS_SHA256,
};
const modelRevision = 'df53755cb8741843af8e019e088819fbef17e29b';
const modelSource = 'https://huggingface.co/nvidia/NVIDIA-Nemotron-Labs-Dory1.0-4B-GGUF/resolve/' + modelRevision + '/';
const proSource = 'https://huggingface.co/OS-Software/Qwen4-35B-A3B-Uncensored-Heretic-v3-GGUF/resolve/a31d2884817f3a887bf3df014d9ac4106a287b18/';
const qwenModels = {
  'm2-q4': {
    name: 'm2-q4.bin',
    url: 'https://huggingface.co/bartowski/Qwen_Qwen3.5-9B-GGUF/resolve/182be2fd6c7bc44887d88a91cb03ff009cc9f549/Qwen_Qwen3.5-9B-Q4_K_M.gguf',
    sha256: 'd784ce9eda1a5a7b51e8f705a9e6310844bf4f173654d115823c775fdea56d43',
    size: 6169341984,
    // What lets a model see pictures (desktop/local-ai/src/store.cjs, `ensureVision`).
    vision: {
      name: 'm2-v.bin',
      url: 'https://huggingface.co/bartowski/Qwen_Qwen3.5-9B-GGUF/resolve/182be2fd6c7bc44887d88a91cb03ff009cc9f549/mmproj-Qwen_Qwen3.5-9B-f16.gguf',
      sha256: '97f420245a85ce129bb764e86a5e21e27d782fe6d6056c6839b9c5fdb8f38289',
      size: 918165952,
    },
  },
  'm3-q4': {
    name: 'm3-q4.bin',
    url: 'https://huggingface.co/bartowski/Qwen_Qwen3.5-27B-GGUF/resolve/d7b113c40283f4d99f4eb0ec20d126ad653cc736/Qwen_Qwen3.5-27B-Q4_K_M.gguf',
    sha256: '81657841d62f1821c748d0fea6c260b7d3508844fe4e9250253ef81c4e4d9edf',
    size: 17984872928,
    vision: {
      name: 'm3-v.bin',
      url: 'https://huggingface.co/bartowski/Qwen_Qwen3.5-27B-GGUF/resolve/d7b113c40283f4d99f4eb0ec20d126ad653cc736/mmproj-Qwen_Qwen3.5-27B-f16.gguf',
      sha256: 'd59ae1044af4290e8bfa5e65cd96c39f0acc04e269d5fbfeacf55bf93bb0ae62',
      size: 927607104,
    },
  },
  'm4-q4': {
    name: 'm4-q4-00001-of-00002.gguf',
    url: proSource + 'Qwen4-35B-A3B-Uncensored-Heretic-v3-UD-Q4_K_XL-00001-of-00002.gguf',
    sha256: '527d0266c8b935641a1b0980345493968fd27f6e965b02260b4616108912f702',
    size: 24719106144,
    companions: [{
      name: 'm4-q4-00002-of-00002.gguf',
      url: proSource + 'Qwen4-35B-A3B-Uncensored-Heretic-v3-UD-Q4_K_XL-00002-of-00002.gguf',
      sha256: '419b93856e79a6f2338160d98d3b6b75042c57786af92c3010405b7b808dc4b4',
      size: 11520258240,
    }],
    vision: {
      name: 'm4-v.bin',
      url: proSource + 'mmproj-Qwen4-35B-A3B-BF16.gguf',
      sha256: 'db3ccef727493272bd338ca87a3e186caaf5fe442118de1c561f7e07ac15a70e',
      size: 902822144,
    },
  },
};
const output = path.join(__dirname, '..', 'desktop', 'local-ai', 'dist', 'runtime');
const prefix = process.platform + '-' + process.arch + '-';
const sha256 = data => createHash('sha256').update(data).digest('hex');

// A tier can change checkpoint while the previous files are still installed. Use a single
// content-derived basename across its split files, and let the Store adopt verified legacy names.
function versionModel(key, model) {
  const weights = [model, ...(model.companions || [])];
  const revision = sha256(weights.map(file => file.sha256).join('\n')).slice(0, 16);
  const basename = `${key}-${revision}`;
  const shards = weights.map((file, i) => ({ ...file, legacyName: file.name,
    name: weights.length > 1 ? `${basename}-${String(i + 1).padStart(5, '0')}-of-${String(weights.length).padStart(5, '0')}.gguf` : `${basename}.gguf`,
  }));
  const result = { ...shards[0] };
  if (weights.length > 1) result.companions = shards.slice(1);
  if (model.vision) result.vision = { ...model.vision, legacyName: model.vision.name,
    name: `${key}-vision-${model.vision.sha256.slice(0, 16)}.gguf` };
  return result;
}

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
  if (!/^[a-f0-9]{64}$/.test(DEEPSEEK_PACKS.sha256 || '')) throw Error('DeepSeek engine packs require the published manifest SHA256');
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
  const pro = JSON.parse(await fetchBytes(PRO_PACKS.url, PRO_PACKS.sha256));
  const proPlatforms = Object.fromEntries(Object.entries(pro.packs).filter(([variant]) => variant.startsWith(prefix))
    .map(([variant, pack]) => [variant, { files: pack.files.map(({ name, size, sha256: hash, url }) => ({ name, size, sha256: hash, url })) }]));
  const deepseek = JSON.parse(await fetchBytes(DEEPSEEK_PACKS.url, DEEPSEEK_PACKS.sha256));
  if (deepseek.engine !== '3ea58b123c87a5a9f414fd9cd7476092655e6b8f') throw Error('Unexpected DeepSeek engine revision');
  const deepseekPlatforms = Object.fromEntries(Object.entries(deepseek.packs).filter(([variant]) => variant.startsWith(prefix))
    .map(([variant, pack]) => [variant, { files: pack.files.map(({ name, size, sha256: hash, url }) => ({ name, size, sha256: hash, url })) }]));
  if (!deepseekPlatforms[prefix + 'b0']) throw Error('DeepSeek has no CPU pack for this platform');
  const deepseekModels = {};
  const deepseekTiers = {};
  for (const [index, [tier, model]] of Object.entries(deepseekCatalog.models).entries()) {
    const id = 'm' + (index + 5);
    const key = id + '-q4';
    const shards = model.shards.map((shard, i) => ({ ...shard,
      name: `${id}-${deepseekCatalog.revision.slice(0, 12)}-${String(i + 1).padStart(5, '0')}-of-${String(model.shards.length).padStart(5, '0')}.gguf`,
    }));
    deepseekModels[key] = { ...shards[0], companions: shards.slice(1), vision: deepseekCatalog.vision };
    deepseekTiers[tier] = { id, key, minimumBytes: model.minimumCombinedMemoryGiB * 1e9 };
  }
  const notices = path.join(output, 'notices');
  fs.mkdirSync(notices, { recursive: true });
  await Promise.all([
    fetchFile(modelSource + 'README.md', path.join(notices, 'NOTICE-MODEL.md')),
    fetchFile('https://raw.githubusercontent.com/OpenMDW/OpenMDW/refs/heads/main/1.1/LICENSE.OpenMDW-1.1', path.join(notices, 'NOTICE-LICENSE.txt')),
    fetchFile('https://www.apache.org/licenses/LICENSE-2.0.txt', path.join(notices, 'NOTICE-QWEN-LICENSE.txt')),
    fetchFile(proSource + 'NOTICE.txt', path.join(notices, 'NOTICE-PRO.txt')),
    fetchFile(`https://huggingface.co/${deepseekCatalog.repository}/resolve/${deepseekCatalog.revision}/README.md`, path.join(notices, 'NOTICE-DEEPSEEK.txt')),
    fetchFile('https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1214/resolve/1589ebaad349c28fa53ee02584ff0b48c1728522/LICENSE', path.join(notices, 'NOTICE-DEEPSEEK-LICENSE.txt')),
  ]);
  const manifest = {
    engine: {
      version: published.release.replace(/^dexter-engine-/, ''), build: published.engine, family: 'dory',
      overrides: { loops: 'dory.num_loops', cache: 'dory.recurrent_kv_cache_mode' },
      platforms,
    },
    // A model named here runs on its own engine instead of the one above.
    modelEngines: {
      'm4-q4': { version: pro.release.replace(/^dexter-engine-/, ''), build: pro.engine, platforms: proPlatforms },
      ...Object.fromEntries(Object.keys(deepseekModels).map(key => [key, { version: deepseek.release.replace(/^dexter-engine-/, ''), build: deepseek.engine, family: 'deepseek41', overrides: null, platforms: deepseekPlatforms }])),
    },
    deepseekTiers,
    models: {
      ...qwenModels,
      ...deepseekModels,
      'm1-q3': {
        name: 'm1-q3.bin',
        url: modelSource + 'NVIDIA-Nemotron-Labs-Dory1.0-4B-Q5_K_M.gguf?download=true',
        sha256: '96080be49ffd67b916018b7bdef8c484762576fb52780e10ab98ac4978a660e0',
        size: 3673288864,
      },
    },
  };
  for (const key of ['m1-q3', 'm2-q4', 'm3-q4', 'm4-q4']) manifest.models[key] = versionModel(key, manifest.models[key]);
  const store = new Store({ dir: output, manifest, bundledRoot: output });
  if (!store.inventory().q3 || store.engineInfo('cpu').variant !== cpu[0]) {
    throw Error('The runtime package is missing its model or CPU pack.');
  }
  const proStore = new Store({ dir: output, bundledRoot: output, ids: { ...require('../desktop/local-ai/src/config.cjs').ids, model: 'm4' },
    manifest: { engine: { ...manifest.modelEngines['m4-q4'], family: 'qwen4exp', overrides: null }, models: { 'm4-q4': manifest.models['m4-q4'] } } });
  if (!proStore.inventory().q4 || proStore.engineInfo('cpu').variant !== cpu[0]) throw Error('Pro is missing its model or CPU pack.');
  fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log('Dexter runtime: bundled ' + cpu[0] + '; offered ' + mine.filter(([, p]) => p.backend !== 'cpu').map(([v]) => v).join(', '));
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
