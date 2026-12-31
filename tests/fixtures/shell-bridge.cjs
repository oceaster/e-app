'use strict';
// A DISPOSABLE SEAM FOR THE BAR'S JOURNEY — the client's own bridge, scripted.
//
// The journey (tests/shell-bar-journey.cjs) must show the REAL document (desktop/shell.html + its
// vendored sheets + desktop/shell.mjs) in a REAL Electron window, in every state a signed-in person
// can be in before an instance is connected. Signing in for real would need the accounts service and
// a credential, so this preload answers with the same shape desktop/preload.cjs answers with and the
// journey pushes one state at a time through `window.__barTest.push`.
//
// It is a TEST FIXTURE and it ships nowhere: the app's build.files carries desktop/** and
// package.json only, so tests/ is not in the archive.
const { contextBridge } = require('electron');

let current = { phase: 'auth', version: '0.0.0-test', account: null, accountReady: false, accountBusy: false, servers: { state: 'idle', rows: [] }, view: 'servers', theme: 'dark' };
const listeners = []; // desktop/shell.mjs's bridge.onState(render)
let pushes = 0;
const calls = [];
const node = (origin, state, more = {}) => ({ origin, state, connectedAt: 0, answering: 0, answers: 0, answeredAt: 0, models: ['nano', 'ultra-plus'], ...more });
let nodes = [
  node('https://cy.instance.easter.company', 'connected', { connectedAt: Date.now() - 3 * 3600_000, answering: 1, answers: 42, answeredAt: Date.now() - 5 * 60_000 }),
  node('https://a-server-left-long-ago-with-a-long-name.instance.easter.company', 'away', { models: [] }),
];
let planAnswer = { ok: true };

contextBridge.exposeInMainWorld('eServerSetup', {
  // The whole published state, exactly the channel the main process uses (`client:state`).
  state: async () => current,
  onState: (listener) => { listeners.push(listener); return () => {}; },
  providers: async () => ({ providers: [] }),
  theme: 'dark',
  themeRefresh: async () => ({ ok: true }),
  // Every other call is a no-op that resolves, so a view can be drawn without a main process.
  login: async (identifier, password) => { calls.push(['login', identifier, password]); return { ok: true }; },
  provider: async () => {}, finish: async () => {}, cancelAccount: async () => {},
  signOut: async () => {}, view: async (value) => { calls.push(['view', value]); current = { ...current, view: value }; for (const listener of listeners) listener(current); return current; },
  refresh: async () => {}, connect: async (origin) => { calls.push(['connect', origin]); return { ok: true }; },
  addServer: async () => ({ ok: false, error: 'fixture' }), removeServer: async () => {}, retry: async () => {},
  download: async () => {},
  accountRequest: async (method,...args) => {
    calls.push(['accountRequest',method,...args]);
    if(method==='providers')return {providers:['microsoft','google','discord','steam']};
    if(method==='emails')return {emails:[],loginEmail:null};
    if(method==='languages')return {automatic:'Automatic',languages:[{code:'en',native:'English',english:'English'}]};
    if(method==='settings')return {ok:true,value:{settings:{version:1,language:'auto',theme:'dark',chat:{enter:'submit',shiftEnter:'newline',ctrlEnter:'interrupt'},editor:{vim:false}},revision:0}};
    if(method==='saveSettings')return {ok:true,value:{settings:args[0],revision:1,conflict:false}};
    return {ok:true};
  },
  // THE INSTANCE MENU. Each call is recorded so a journey can assert WHAT the page asked the
  // main process to do, then answers the shape desktop/instances.cjs would answer.
  // The rack's own questions, answered in the service's shapes. Cy is awake, the others sleep.
  instanceRead: async (id, what) => {
    calls.push(['instanceRead', id, what]);
    if (what === 'runtime') return { ok: true, value: { runtime: { client_connections: 2, active_turns: 1 }, derived: { status: id === 'cy' ? 'serving' : 'sleeping' } } };
    return { ok: false, status: 404, error: 'fixture' };
  },
  instanceZone: async (id, zone) => { calls.push(['instanceZone', id, zone]); return { ok: true, value: { zone } }; },
  openBill: async (url) => { calls.push(['openBill', url]); return { ok: true }; },
  setLayout: async (layout) => { calls.push(['setLayout', layout]); current = { ...current, layout }; for (const listener of listeners) listener(current); return { ok: true }; },
  setAutoJoin: async (autoJoin) => { calls.push(['setAutoJoin', autoJoin]); if (current.refuseStartup) return { ok: false, error: 'That could not be saved.' }; current = { ...current, autoJoin }; for (const listener of listeners) listener(current); return { ok: true }; },
  instances: async () => { calls.push(['instances']); return { ok: true }; },
  plans: async () => { calls.push(['plans']); return { ok: true }; },
  coupon: async (code) => { calls.push(['coupon', code]); return code.trim().toUpperCase() === 'SPRING'
    ? { ok: true, coupon: { code: 'SPRING', words: '20% off the first month', percentOff: 20, amountOffCents: 0, months: 1 } }
    : { ok: false, error: 'That discount code is not valid.' }; },
  createInstance: async (payload) => {
    calls.push(['createInstance', payload]);
    return { ok: true, payment: 'done', instance: { id: 'new', displayName: payload.displayName, domain: payload.domain } };
  },
  renameInstance: async (id, name) => { calls.push(['renameInstance', id, name]); return { ok: true, instance: { id, displayName: name } }; },
  changePlan: async (id, plan) => {
    calls.push(['changePlan', id, plan]);
    return planAnswer;
  },
  closePayment: async () => { calls.push(['closePayment']); return true; },
  paymentMethod: async (id) => { calls.push(['paymentMethod', id]); return { ok: true, payment: 'done' }; },
  undoDeleteInstance: async (id) => { calls.push(['undoDeleteInstance', id]); return { ok: true, payment: 'done' }; },
  deleteInstance: async (id) => { calls.push(['deleteInstance', id]); return { ok: true, deleted: false, deletion: { scheduledFor: '2026-12-15T12:00:00Z' } }; },
  leaveInstance: async (id) => { calls.push(['leaveInstance', id]); return { ok: true }; },
  nodes: async () => ({ ok: true, device: 'Workshop PC', nodes }),
  leaveNode: async (origin) => {
    calls.push(['leaveNode', origin]);
    const told = nodes.find(node => node.origin === origin).state === 'connected';
    nodes = told ? nodes.filter(node => node.origin !== origin) : nodes.map(node => node.origin === origin ? { ...node, state: 'leaving' } : node);
    return { ok: true, told };
  },
  invitation: async (id, inviteId, action) => { calls.push(['invitation', id, inviteId, action]); return { ok: true }; },
});

// THE JOURNEY'S HANDLE. `executeJavaScript` runs in the main world and this object was bridged into
// it, so a push crosses the context-isolation boundary the same way a real publish does.
contextBridge.exposeInMainWorld('__barTest', {
  push: (next) => {
    current = { ...current, ...next };
    pushes += 1;
    for (const listener of listeners) listener(current);
    return pushes;
  },
  setPlanAnswer: (answer) => { planAnswer = answer; },
  pushes: () => pushes,
  calls: () => calls.slice(),
});
