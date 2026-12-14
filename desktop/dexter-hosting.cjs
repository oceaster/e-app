'use strict';

const ON_DEMAND = 'on-demand';

function settings(value, engines) {
  const mode = ['parallel', 'dynamic'].includes(value?.mode) ? value.mode : ON_DEMAND;
  const selected = Array.isArray(value?.selected) ? [...new Set(value.selected.filter(id => engines.has(id)))] : null;
  // The cards this desktop may use, by id. null is every card; an empty list is the processor only.
  const gpus = Array.isArray(value?.gpus) ? [...new Set(value.gpus.filter(id => typeof id === 'string'))] : null;
  return { mode, selected, gpus };
}

// Search the four-model catalog across installed CPU/GPU placements. Each step spends from the
// remaining system and device memory, so two individually valid models cannot double-count it.
function fit(rows, hardware) {
  const ordered = [...rows].sort((a, b) => a.plans.length - b.plans.length);
  function place(i, free) {
    if (i === ordered.length) return new Map();
    const { id, local, plans } = ordered[i];
    for (const plan of plans) {
      const remaining = local.reserveHosting(free, plan.cost);
      if (!remaining) continue;
      const rest = place(i + 1, remaining);
      if (rest) return rest.set(id, plan);
    }
    return null;
  }
  return place(0, hardware);
}

async function assess(engines, selected, hardware) {
  const empty = { mode: ON_DEMAND, cohort: null };
  if (!hardware || selected.length < 2) return empty;
  const rows = await Promise.all(selected.map(async id => {
    const local = engines.get(id);
    return { id, local, plans: await local.hostingPlans(hardware) };
  }));
  const cohort = fit(rows, hardware);
  if (cohort) return { mode: 'parallel', cohort };
  for (const [i, first] of rows.entries()) {
    if (rows.slice(i + 1).some(other => fit([first, other], hardware))) return { mode: 'dynamic', cohort: null };
  }
  return empty;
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

module.exports = { ON_DEMAND, settings, assess, measurements };
