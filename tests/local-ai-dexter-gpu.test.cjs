'use strict';
// DEXTER ON OWEN'S DESK: the plan e-app makes for the machine that measured the choice.
//
// Measured 2026-12-10 on Dory at 4 loops: CUDA on the idle RTX 3060 alone generated 25.2 tok/s;
// both cards split 12.7; the RTX 4060 (which presents the desktop) 14.9; the CPU 5.4. So the best
// rung must be ONE GPU, the free one without a display, with every layer on it — never a split.
const test = require('node:test');
const assert = require('node:assert');
const base = require('../desktop/local-ai/src/config.cjs');
const { planAll, buildServerArgs, buildEnv, planTier, sharePlans, hostingCost, reserveHosting } = require('../desktop/local-ai/src/planner.cjs');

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

test('with no floor, a model beside another is the model it would be alone, or it does not share', () => {
  let shared = 0;
  for (const tier of [0, 1, 2, 3]) {
    const alone = planTier(tier, hw, cfg, inv);
    if (!alone.ok) continue;
    // With both cards free it starts exactly as it would alone.
    const free = sharePlans(tier, hw, hw, cfg, inv);
    assert.deepStrictEqual([free[0]?.plan.ctx, free[0]?.plan.gpus], [alone.ctx, alone.gpus], `tier ${tier}`);
    for (const other of [0, 1, 2, 3]) {
      const peer = planTier(other, hw, cfg, inv);
      const left = peer.ok && reserveHosting(hw, hostingCost(peer, cfg, inv), cfg);
      for (const { plan } of left ? sharePlans(tier, left, hw, cfg, inv) : []) {
        shared += 1;
        assert.ok(plan.ctx >= alone.ctx && plan.quant === alone.quant && plan.loops >= alone.loops, `tier ${tier} beside ${other}`);
        assert.ok(plan.backend !== 'cpu' || alone.backend === 'cpu');
      }
    }
  }
  assert.ok(shared > 0, 'two models can share this desk');
  // Room for the model at its smallest, but not for the conversation it holds alone.
  const full = planTier(2, hw, cfg, inv);
  const tight = { ...hw, gpus: hw.gpus.map(card => ({ ...card, freeBytes: 6 * GiB })) };
  assert.ok(planTier(2, tight, cfg, inv).ctx < full.ctx);
  assert.deepStrictEqual(sharePlans(2, tight, hw, cfg, inv), []);
  // With a floor it shares at what is left, unless the conversation needs more.
  const [trimmed] = sharePlans(2, tight, hw, cfg, inv, { floor: 8192 });
  assert.ok(trimmed.plan.ctx >= 8192 && trimmed.plan.ctx < full.ctx && trimmed.plan.quant === full.quant);
  assert.strictEqual(trimmed.alone, full.ctx);
  assert.deepStrictEqual(sharePlans(2, tight, hw, cfg, inv, { floor: 8192, need: full.ctx }), []);
  const [slim] = sharePlans(2, hw, hw, cfg, inv, { floor: 32768, slim: true });
  assert.ok(slim.plan.ctx >= 32768 && slim.plan.ctx < 34000, String(slim.plan.ctx));
});
