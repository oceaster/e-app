'use strict';

// Earlier pages offer a choice of modes. There is one now, and they are told it under this name.
const MODE = 'dynamic';

function settings(value, engines) {
  const selected = Array.isArray(value?.selected) ? [...new Set(value.selected.filter(id => engines.has(id)))] : null;
  // The cards this desktop may use, by id. null is every card; an empty list is the processor only.
  const gpus = Array.isArray(value?.gpus) ? [...new Set(value.gpus.filter(id => typeof id === 'string'))] : null;
  return { selected, gpus };
}

/** How short a conversation may get so that models can share: the second only when the first is not enough. */
const FLOORS = [65536, 32768];

/** `fitTogether` at the first floor where no loaded model is left without room to come back. */
async function arrange(...args) {
  let best = null;
  for (const floor of FLOORS) {
    const found = await fitTogether(floor, ...args);
    if (found && !found.lost) return found;
    best ||= found;
  }
  return best;
}

/**
 * Where a model can start beside the loaded ones, and which idle ones must leave first. Both it and
 * they may hold a shorter conversation than alone, down to `floor`. When one has to leave,
 * the new model is sized so that it can come back beside it.
 * `peers` are { id, local, cost, busy, tier, need }, the most recently used first; those are kept the
 * longest. null when it cannot share, even with every idle model gone.
 */
async function fitTogether(floor, local, { tier, need }, whole, peers) {
  const left = kept => {
    let room = whole;
    for (const peer of kept) {
      room = peer.cost && peer.local.reserveHosting(room, peer.cost);
      if (!room) return null;
    }
    return room;
  };
  const plansIn = room => room ? local.hostingPlans(room, { tier, whole, floor, need }) : [];
  let kept = peers.filter(peer => peer.busy);
  let plans = await plansIn(left(kept));
  if (!plans.length) return null;
  const evict = [];
  for (const peer of peers.filter(row => !row.busy)) {
    const fitting = await plansIn(left([...kept, peer]));
    if (fitting.length) { kept = [...kept, peer]; plans = fitting; }
    else evict.push(peer);
  }
  let returning = 0;
  if (evict.length) {
    const room = left(kept);
    const peer = evict[0];
    let best = [];
    for (const { cost } of await peer.local.hostingPlans(room, { tier: peer.tier, whole, floor, need: peer.need, slim: true })) {
      const fitting = await plansIn(peer.local.reserveHosting(room, cost));
      if ((fitting[0]?.plan.ctx || 0) > (best[0]?.plan.ctx || 0)) best = fitting;
    }
    if (best.length) { plans = best; returning = 1; }
  }
  return { plans, evict: evict.map(peer => peer.id), lost: evict.length - returning };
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

module.exports = { MODE, FLOORS, settings, arrange, measurements };
