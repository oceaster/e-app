'use strict';
// The main process's half of the server list, run as shipped: what it publishes, in order, and what
// it leaves on the disk. Owen, 2026-12-15: an owner was told they had no server while it still asked.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const shared = require('../desktop/instances.cjs');

const MAIN = fs.readFileSync(path.join(__dirname, '..', 'desktop', 'main.cjs'), 'utf8');
const SOURCE = MAIN.slice(MAIN.indexOf('const LIST_FILE='), MAIN.indexOf('// THE PLANS ARE READ WHEN'));
const ROW = shared.instance({ id: 'a', displayName: 'Home', domain: 'home.test', role: 'owner' });

function world(HOME) {
  const seen = [];
  const context = {
    ...shared, HOME, path, fs: fs.promises, crypto: require('node:crypto'), SERVER_LIST_WATCHDOG_MS: 1000,
    state: { instances: shared.NO_LIST }, instancePoller: { observe() {} }, bounded: (promise) => promise,
    who: 1, company: { authorized: () => !!context.who, key: () => context.who },
    list: async () => ({ instances: [ROW] }), instancesClient: () => ({ list: () => context.list() }),
  };
  context.serveInstances = (next) => {
    context.state = { ...context.state, instances: { ...context.state.instances, ...next } };
    const { state, rows, saved } = context.state.instances;
    seen.push([state, rows.length, saved]);
  };
  vm.createContext(context);
  vm.runInContext(SOURCE + '\nthis.refresh=refreshInstances;this.keep=keepList;', context);
  return { context, seen };
}

test('the list is fetched, kept for the next launch, and removed on request', async () => {
  const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'saved-list-'));
  const file = path.join(HOME, 'e-servers.json');
  const first = world(HOME);
  await first.context.refresh();
  assert.deepEqual(first.seen, [['loading', 0, false], ['loading', 0, false], ['ready', 1, false]]);
  await first.context.keep('nobody', null);
  assert.equal(fs.statSync(file).mode & 0o777, process.platform === 'win32' ? fs.statSync(file).mode & 0o777 : 0o600);

  const offline = world(HOME);
  offline.context.list = async () => { throw Object.assign(Error('No.'), { code: 'unreachable' }); };
  await offline.context.refresh();
  assert.deepEqual(offline.seen, [['loading', 0, false], ['loading', 1, true], ['error', 1, true]]);

  const other = world(HOME);
  other.context.who = 2;
  other.context.list = async () => ({ instances: [] });
  await other.context.refresh();
  assert.deepEqual(other.seen.at(-1), ['empty', 0, false], 'another account never sees these rows');
  await other.context.keep('1', null);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(file, 'utf8'))), ['2']);
});

test('an answer that arrives after signing out is dropped', async () => {
  const { context, seen } = world(fs.mkdtempSync(path.join(os.tmpdir(), 'saved-list-')));
  context.list = async () => { context.who = null; return { instances: [ROW] }; };
  await context.refresh();
  assert.equal(seen.some(([state]) => state === 'ready'), false);
});
