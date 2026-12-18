'use strict';
// DEXTER'S ENGINE PACKS, BUILT FROM PINNED SOURCES ONLY.
//
//   node scripts/build-dexter-engine.cjs --backend cpu|cuda [--engine dory|upstream] --out <dir>
//
// Writes <out>/<variant>/ (the pack's files) and <out>/<variant>.pack.json ({variant, files:[{name,
// size, sha256}]}). `.github/workflows/dexter-engine.yml` runs it once per engine pin and publishes
// the packs; the app's build (scripts/build-dexter-runtime.cjs) bundles the CPU pack and lists the
// GPU packs by URL and hash, so an NVIDIA machine downloads CUDA and nobody else does.
//
// WHY THESE DEPENDENCIES (Owen, 2026-12-10: "chose your dependencies based on the long term"):
//  * The engine is NVIDIA's Dory fork of llama.cpp at one commit. Upstream has no Dory yet: its
//    support is ggml-org/llama.cpp#30306, by the fork's author, open and awaiting review. When it
//    merges, ENGINE moves to an upstream commit and nothing else here changes.
//  * Ultra Max runs on upstream llama.cpp at its own commit: his file uses the merged qwen4exp
//    tensors and the qwen4 tokenizer, which are newer than the Dory fork. Once upstream has Dory,
//    one pin serves every model again.
//  * CUDA is the toolkit's 12.9.1 redistributable archives, each checked against NVIDIA's own
//    manifest, whose hash is pinned here. 12.9 is the final 12.x: it reaches the widest range of
//    drivers and GPUs (13.x needs driver 580+ and drops pre-Turing cards). Measured on Owen's RTX
//    3060, Dory generates 25.2 tok/s on CUDA, 14 on Vulkan, 5.4 on the CPU.
//  * Vulkan is deliberately absent: at this commit Dory's graph splits ~1,155 times on Vulkan, so
//    every layer round-trips through the CPU and a weak GPU could lose to the CPU. The LunarG SDK
//    (pinned, 1.4.363.1) is the dependency to add when the upstream Dory port lands.
//  * The CUDA runtime, cuBLAS and cuBLASLt ship beside the engine (rpath $ORIGIN on Linux, the
//    executable's folder on Windows); they are redistributable under the CUDA EULA's Attachment A,
//    whose notice travels with the pack. The driver (libcuda / nvcuda.dll) is the machine's own.
const { execFileSync, spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ENGINES = {
  dory: { repo: 'https://github.com/brianchmielNV/llama.cpp.git', build: '98a74c97ea09ac72f6ceda1559808fc0a2f447ce' },
  upstream: { repo: 'https://github.com/ggml-org/llama.cpp.git', build: '77e37107f83fe5f03ec103d2b0dbb3e29a101185' },
  deepseek41: { repo: 'https://github.com/ggml-org/llama.cpp.git', build: '3ea58b123c87a5a9f414fd9cd7476092655e6b8f' },
};
const CUDA = {
  version: '12.9.1',
  manifestSha256: '8335301010b0023ee1ff61eb11e2600ca62002d76780de4089011ad77e0c7630',
  base: 'https://developer.download.nvidia.com/compute/cuda/redist/',
  build: ['cuda_nvcc', 'cuda_cudart', 'cuda_cccl', 'cuda_nvrtc', 'libcublas',
    'cuda_nvml_dev'], // nvml.h only: the engine loads the driver's own NVML when it runs
};
const BACKEND_ID = { cpu: 'b0', cuda: 'b1' };
const win = process.platform === 'win32';
const exe = win ? 'en.exe' : 'en';

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, value, i, all) =>
  value.startsWith('--') ? [...pairs, [value.slice(2), all[i + 1]]] : pairs, []));
const backend = args.backend;
if (!BACKEND_ID[backend]) throw Error('--backend must be cpu or cuda');
const ENGINE = ENGINES[args.engine || 'dory'];
if (!ENGINE) throw Error('--engine must be one of ' + Object.keys(ENGINES).join(', '));
const out = path.resolve(args.out || 'engine-packs');
const variant = `${process.platform}-${process.arch}-${BACKEND_ID[backend]}`;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'dexter-engine-'));
// Resolved to an absolute path BEFORE the CUDA toolkit changes the environment: on Windows a child
// given its own environment did not find a bare `cmake` (spawnSync cmake ENOENT in CI).
const cmake = process.env.E_APP_DEXTER_CMAKE
  || execFileSync(win ? 'where' : 'which', ['cmake'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
const run = (command, argv, options = {}) => execFileSync(command, argv, { stdio: 'inherit', ...options });
const sha256 = data => createHash('sha256').update(data).digest('hex');

async function download(url, dest, expected) {
  const response = await fetch(url, { signal: AbortSignal.timeout(20 * 60_000) });
  if (!response.ok) throw Error(`HTTP ${response.status} for ${url}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (expected && sha256(data) !== expected) throw Error(`hash mismatch for ${url}`);
  fs.writeFileSync(dest, data);
  return data;
}

/** The pinned CUDA toolkit, assembled from NVIDIA's redistributable archives. */
async function cudaToolkit() {
  const manifest = JSON.parse(await download(`${CUDA.base}redistrib_${CUDA.version}.json`,
    path.join(work, 'redistrib.json'), CUDA.manifestSha256));
  const platform = win ? 'windows-x86_64' : 'linux-x86_64';
  const root = path.join(work, 'cuda');
  fs.mkdirSync(root, { recursive: true });
  for (const name of CUDA.build) {
    const entry = manifest[name]?.[platform];
    if (!entry) throw Error(`CUDA ${CUDA.version} has no ${name} for ${platform}`);
    const archive = path.join(work, path.basename(entry.relative_path));
    await download(CUDA.base + entry.relative_path, archive, entry.sha256);
    run('tar', ['-xf', archive, '-C', root, '--strip-components=1']);
  }
  // The archives unpack their libraries into lib/; nvcc's own link line looks in lib64/.
  if (!win && !fs.existsSync(path.join(root, 'lib64'))) fs.symlinkSync('lib', path.join(root, 'lib64'));
  return root;
}

async function main() {
  const source = path.join(work, 'src');
  fs.mkdirSync(source);
  run('git', ['init', '-q'], { cwd: source });
  run('git', ['fetch', '-q', '--depth', '1', ENGINE.repo, ENGINE.build], { cwd: source });
  run('git', ['checkout', '-q', '--detach', 'FETCH_HEAD'], { cwd: source });
  if (execFileSync('git', ['rev-parse', 'HEAD'], { cwd: source, encoding: 'utf8' }).trim() !== ENGINE.build) {
    throw Error('the engine source is not the pinned commit');
  }
  const flags = [
    ...(win ? ['-G', 'Ninja', '-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded'] : []),
    '-DCMAKE_BUILD_TYPE=Release', '-DBUILD_SHARED_LIBS=OFF', '-DGGML_NATIVE=OFF',
    '-DGGML_OPENMP=OFF', '-DGGML_BACKEND_DL=OFF', '-DLLAMA_OPENSSL=OFF',
    '-DLLAMA_BUILD_SERVER=ON', '-DLLAMA_BUILD_UI=OFF', '-DLLAMA_USE_PREBUILT_UI=OFF',
    '-DLLAMA_BUILD_TESTS=OFF', '-DLLAMA_BUILD_EXAMPLES=OFF',
  ];
  const env = { ...process.env };
  let toolkit = null;
  if (backend === 'cuda') {
    toolkit = await cudaToolkit();
    const nvcc = path.join(toolkit, 'bin', win ? 'nvcc.exe' : 'nvcc');
    flags.push('-DGGML_CUDA=ON', `-DCUDAToolkit_ROOT=${toolkit}`, `-DCMAKE_CUDA_COMPILER=${nvcc}`,
      // llama.cpp's own default architecture list: real code for current cards, PTX for the rest.
      ...(win ? [] : ['-DCMAKE_BUILD_WITH_INSTALL_RPATH=ON', '-DCMAKE_INSTALL_RPATH=$ORIGIN']));
    // Windows spells it `Path`; a second `PATH` key would hide every other tool from the child.
    const pathKey = Object.keys(env).find(key => key.toUpperCase() === 'PATH') || 'PATH';
    env[pathKey] = path.join(toolkit, 'bin') + path.delimiter + (env[pathKey] || '');
    if (!win) env.LIBRARY_PATH = path.join(toolkit, 'lib', 'stubs') + path.delimiter + (env.LIBRARY_PATH || '');
  }
  const build = path.join(work, 'build');
  run(cmake, ['-S', source, '-B', build, ...flags], { env });
  run(cmake, ['--build', build, '--config', 'Release', '--parallel', String(Math.min(os.availableParallelism(), 8)), '--target', 'llama-server'], { env });

  const destination = path.join(out, variant);
  fs.rmSync(destination, { recursive: true, force: true });
  fs.mkdirSync(destination, { recursive: true });
  fs.copyFileSync(path.join(build, 'bin', win ? 'llama-server.exe' : 'llama-server'), path.join(destination, exe));
  fs.copyFileSync(path.join(source, 'LICENSE'), path.join(destination, 'LICENSE'));
  if (toolkit) {
    const libs = win
      ? ['cudart64_12.dll', 'cublas64_12.dll', 'cublasLt64_12.dll'].map(name => path.join(toolkit, 'bin', name))
      : ['libcudart.so.12', 'libcublas.so.12', 'libcublasLt.so.12'].map(name => path.join(toolkit, 'lib', name));
    for (const lib of libs) fs.copyFileSync(fs.realpathSync(lib), path.join(destination, path.basename(lib)));
    const eula = ['EULA.txt', 'LICENSE'].map(name => path.join(toolkit, name)).find(file => fs.existsSync(file));
    if (!eula) throw Error('the CUDA licence was not found in the toolkit archives');
    fs.copyFileSync(eula, path.join(destination, 'NOTICE-CUDA.txt'));
  }

  // The pack must start on its own: the pinned revision, and (CUDA) only its own libraries.
  const probe = spawnSync(path.join(destination, exe), ['--version'], {
    encoding: 'utf8', timeout: 30_000, cwd: destination,
    env: { ...process.env, LD_LIBRARY_PATH: '', PATH: win ? `${destination};${process.env.SystemRoot}\\System32` : process.env.PATH },
  });
  const said = `${probe.stdout || ''}${probe.stderr || ''}`;
  // A builder has no NVIDIA driver, so a CUDA pack cannot start here; the driver (libcuda.so.1 /
  // nvcuda.dll) is the one library the pack may not carry. On Linux, ldd then proves that every
  // OTHER library resolves from the pack itself or the base system; the machine's own run is proved
  // by the app (desktop/local-ai verifies the pack before it starts it).
  // Windows says nothing when a DLL is missing: the process ends with STATUS_DLL_NOT_FOUND.
  const dllMissing = win && (probe.status === 0xC0000135 || probe.status === -1073741515);
  const noDriver = toolkit && (/libcuda\.so\.1|nvcuda\.dll/i.test(said) || dllMissing);
  if (noDriver) {
    if (!win) {
      const linked = execFileSync('ldd', [path.join(destination, exe)], { encoding: 'utf8', env: { ...process.env, LD_LIBRARY_PATH: '' } });
      const missing = linked.split('\n').filter(line => /not found/.test(line) && !/libcuda\.so\.1/.test(line));
      if (missing.length) throw Error(`the CUDA pack is not self-contained: ${missing.join('; ')}`);
      const fromPack = ['libcudart.so.12', 'libcublas.so.12', 'libcublasLt.so.12'].every(lib =>
        linked.includes(`${lib} => ${path.join(destination, lib)}`));
      if (!fromPack) throw Error(`the CUDA pack does not load its own libraries:\n${linked}`);
    }
    if (win) {
      // dumpbin comes with the MSVC environment the build already runs in. Every DLL the engine
      // imports must be in the pack, be Windows' own, or be the driver (nvcuda.dll).
      const imports = execFileSync('dumpbin', ['/dependents', path.join(destination, exe)], { encoding: 'utf8' })
        .split(/\r?\n/).map(line => line.trim()).filter(line => /\.dll$/i.test(line));
      const packed = new Set(fs.readdirSync(destination).map(name => name.toLowerCase()));
      const foreign = imports.filter(dll => !packed.has(dll.toLowerCase()) && !/^nvcuda\.dll$/i.test(dll)
        && !fs.existsSync(path.join(process.env.SystemRoot, 'System32', dll)));
      if (foreign.length) throw Error(`the CUDA pack imports DLLs it does not carry: ${foreign.join(', ')}`);
      if (!imports.some(dll => /^cudart64_12\.dll$/i.test(dll)) && !imports.some(dll => /^cublas64_12\.dll$/i.test(dll))) {
        throw Error(`the CUDA engine imports no CUDA runtime: ${imports.join(', ')}`);
      }
    }
    console.log('no NVIDIA driver on this builder: the pack links everything but the driver itself');
  } else if (!said.includes(ENGINE.build.slice(0, 7))) {
    throw Error(`the packed engine did not report the pinned revision: ${said.slice(0, 400)}`);
  }

  const files = fs.readdirSync(destination).sort().map(name => {
    const data = fs.readFileSync(path.join(destination, name));
    return { name, size: data.length, sha256: sha256(data) };
  });
  fs.writeFileSync(path.join(out, `${variant}.pack.json`), JSON.stringify({ variant, backend, engine: ENGINE.build,
    ...(toolkit ? { cuda: CUDA.version } : {}), files }, null, 2) + '\n');
  console.log(`built ${variant}: ${files.map(f => `${f.name} ${(f.size / 1048576).toFixed(1)} MB`).join(', ')}`);
}

main().finally(() => fs.rmSync(work, { recursive: true, force: true })).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
