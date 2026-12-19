'use strict';

// Earlier pages offer a choice of modes. There is one now, and they are told it under this name.
const MODE = 'dynamic';

function settings(value, engines) {
  const selected = Array.isArray(value?.selected) ? [...new Set(value.selected.filter(id => engines.has(id)))] : null;
  // The cards this desktop may use, by id. null is every card; an empty list is the processor only.
  const gpus = Array.isArray(value?.gpus) ? [...new Set(value.gpus.filter(id => typeof id === 'string'))] : null;
  return { selected, gpus };
}

/**
 * Where a model can start beside the loaded ones, and which idle ones must leave first. Every plan
 * is as good as the model would get alone: one that would have to shrink to share is not offered.
 * `peers` are { id, local, cost, busy }, the most recently used first; those are kept the longest.
 * null when it cannot share, even with every idle model gone.
 */
async function arrange(local, tier, whole, peers) {
  const beside = async kept => {
    let room = whole;
    for (const peer of kept) {
      room = peer.cost && peer.local.reserveHosting(room, peer.cost);
      if (!room) return [];
    }
    return local.hostingPlans(room, { tier, whole });
  };
  let kept = peers.filter(peer => peer.busy);
  let plans = await beside(kept);
  if (!plans.length) return null;
  const evict = [];
  for (const peer of peers.filter(row => !row.busy)) {
    const fitting = await beside([...kept, peer]);
    if (fitting.length) { kept = [...kept, peer]; plans = fitting; }
    else evict.push(peer.id);
  }
  return { plans, evict };
}

async function measurements(engines, probe, { reclaim = false } = {}) {
  if (!probe) return null;
  const hw = await probe();
  const active = [...engines.values()].filter(local => local.endpoint());
  const pids = new Set(active.map(local => local.hostingPid?.()).filter(Boolean));
  const costs = reclaim ? (await Promise.all(active.map(local => local.hostingAllocation?.()))).filter(Boolean) : [];
  const ram = costs.reduce((sum, cost) => sum + cost.ram, 0);
  return {
    ...hw,
    ramFree: Math.min(hw.ramTotal, hw.ramFree + ram),
    gpus: hw.gpus.map(gpu => {
      const owners = String(gpu.busyOwner || '').split(', ');
      const ours = gpu.busy === 'compute' && owners.every(owner => pids.has(Number(/ \(pid (\d+)\)$/.exec(owner)?.[1])));
      const bytes = costs.reduce((sum, cost) => sum + (cost.devices.find(row =>
        row.index === gpu.index && row.backend === gpu.backend)?.bytes || 0), 0);
      return { ...gpu, ...(ours ? { busy: false, busyOwner: '' } : {}),
        ...(gpu.freeKnown ? { freeBytes: Math.min(gpu.unified ? hw.ramTotal : gpu.totalBytes,
          gpu.freeBytes + (gpu.unified ? Math.max(ram, bytes) : bytes)) } : {}) };
    }),
  };
}

module.exports = { MODE, settings, arrange, measurements };
