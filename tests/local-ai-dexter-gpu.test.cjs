'use strict';
// DEXTER ON OWEN'S DESK: the plan e-app makes for the machine that measured the choice.
//
// Measured 2026-12-10 on Dory at 4 loops: CUDA on the idle RTX 3060 alone generated 25.2 tok/s;
// both cards split 12.7; the RTX 4060 (which presents the desktop) 14.9; the CPU 5.4. So the best
// rung must be ONE GPU, the free one without a display, with every layer on it — never a split.
const test = require('node:test');
const assert = require('node:assert');
const base = require('../desktop/local-ai/src/config.cjs');
const { planAll, buildServerArgs, buildEnv } = require('../desktop/local-ai/src/planner.cjs');

const GiB = 1024 ** 3;
// The app's own overrides (desktop/main.cjs): one quant, Dory's loops.
const cfg = { ...base, quant: { cpu: ['q3'], t1: ['q3'], t2: ['q3'], t3: ['q3'] } };
const inv = { q3: { bytes: 3673288864, installed: true } };
const gpu = (index, name, total, free, display) => ({ index, uuid: null, name, vendor: 'nvidia', backend: 'cuda',
  integrated: false, unified: false, totalBytes: total * GiB, freeBytes: free * GiB, freeKnown: true, display, sources: ['nvidia-smi'] });
const hw = {
  platform: 'linux', arch: 'x64', ramTotal: 64 * GiB, ramFree: 40 * GiB, unifiedMemory: false,
  cpu: { logical: 16, physical: 8, model: 'CPU' },
  gpus: [gpu(0, 'NVIDIA GeForce RTX 4060', 8, 7.6, true), gpu(1, 'NVIDIA GeForce RTX 3060', 12, 11.9, false)],
};

test('the best rung on two NVIDIA cards is CUDA on the free 3060 alone, every layer on it', () => {
  const plans = planAll(hw, cfg, inv).filter(plan => plan.ok);
  const best = plans.sort((a, b) => b.tier - a.tier)[0];
  assert.strictEqual(best.backend, 'cuda', JSON.stringify(best));
  assert.deepStrictEqual(best.gpus, [1], 'the 3060: no display, most room');
  assert.strictEqual(best.tensorSplit, null, 'one card beats a split for Dory');
  assert.deepStrictEqual(buildEnv(best), { CUDA_DEVICE_ORDER: 'PCI_BUS_ID', CUDA_VISIBLE_DEVICES: '1' });
  const argv = buildServerArgs(best, { cfg, overrides: { loops: 'dory.num_loops', cache: 'dory.recurrent_kv_cache_mode' }, family: 'dory', modelArgs: ['-m', 'model'] });
  assert.strictEqual(argv[argv.indexOf('-ngl') + 1], '999');
});
