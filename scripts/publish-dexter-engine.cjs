'use strict';
// Gathers the engine packs a dexter-engine.yml run built into one release's assets:
//   node scripts/publish-dexter-engine.cjs <packs-dir> <release> <assets-dir>
// Each file becomes `<variant>__<name>`, and `engine-packs.json` records every pack's files with
// size, sha256 and URL. scripts/build-dexter-runtime.cjs pins that file's hash, so an app release
// names exactly the packs this run published.
const fs = require('node:fs');
const path = require('node:path');

const [packsDir, release, assetsDir] = process.argv.slice(2);
if (!packsDir || !release || !assetsDir) throw Error('usage: publish-dexter-engine.cjs <packs> <release> <assets>');
const base = `https://github.com/oceaster/e-app/releases/download/${release}/`;
fs.mkdirSync(assetsDir, { recursive: true });
const packs = {};
let engine = null;
let cuda = null;
for (const file of fs.readdirSync(packsDir).filter(name => name.endsWith('.pack.json')).sort()) {
  const pack = JSON.parse(fs.readFileSync(path.join(packsDir, file), 'utf8'));
  if (engine && pack.engine !== engine) throw Error(`packs were built from different engines: ${engine} and ${pack.engine}`);
  engine = pack.engine;
  cuda = pack.cuda || cuda;
  packs[pack.variant] = {
    backend: pack.backend,
    files: pack.files.map(entry => {
      const asset = `${pack.variant}__${entry.name}`;
      fs.copyFileSync(path.join(packsDir, pack.variant, entry.name), path.join(assetsDir, asset));
      return { ...entry, url: base + asset };
    }),
  };
}
const variants = Object.keys(packs);
for (const need of ['linux-x64-b0', 'linux-x64-b1', 'win32-x64-b0', 'win32-x64-b1']) {
  if (!variants.includes(need)) throw Error(`the run did not produce ${need}`);
}
fs.writeFileSync(path.join(assetsDir, 'engine-packs.json'), JSON.stringify({ release, engine, cuda, packs }, null, 2) + '\n');
fs.writeFileSync(path.join(assetsDir, 'NOTES.md'), `Dexter's engine packs: Dory fork ${engine.slice(0, 10)}, CUDA ${cuda}.\n\n`
  + `Built by .github/workflows/dexter-engine.yml from pinned sources (scripts/build-dexter-engine.cjs). `
  + `Not an app release: e-app installers are on the client-v* releases.\n\n`
  + variants.map(v => `- ${v}: ${packs[v].files.map(f => `${f.name} (${(f.size / 1048576).toFixed(1)} MB)`).join(', ')}`).join('\n') + '\n');
console.log(`gathered ${variants.length} packs for ${release}`);
