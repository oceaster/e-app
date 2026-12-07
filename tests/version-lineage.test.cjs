'use strict';
// The gate that would have caught the lost line of history: 1.0.70 was installed while
// `main` still read 1.0.28, and 1.0.29-1.0.69 existed only as tags on an unmerged branch.
// scripts/check-version-lineage.cjs refuses that shape; these fixtures build it on purpose
// so the gate is proven capable of failing, not just capable of passing.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const { inspect, parseVersion } = require('../scripts/check-version-lineage.cjs');

function run(repo, args) {
  return execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lineage-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  run(dir, ['init', '-q', '-b', 'main']);
  run(dir, ['config', 'user.email', 'gate@example.invalid']);
  run(dir, ['config', 'user.name', 'gate']);
  run(dir, ['config', 'commit.gpgsign', 'false']);
  return dir;
}

// A commit whose only change is the version in package.json.
function versionCommit(repo, version, message) {
  fs.writeFileSync(path.join(repo, 'package.json'), `${JSON.stringify({ name: 'fixture', version }, null, 2)}\n`);
  run(repo, ['add', 'package.json']);
  run(repo, ['commit', '-q', '-m', message || version]);
  return run(repo, ['rev-parse', 'HEAD']);
}

test('a release tagged on main, with main reading that version, passes', (t) => {
  const repo = scratch(t);
  versionCommit(repo, '1.0.70');
  run(repo, ['tag', 'client-v1.0.70']);
  const result = inspect(repo, 'main');
  assert.deepEqual(result.problems, []);
  assert.equal(result.ref, 'main', 'a fixture names its own branch of record');
});

test('a tag on a branch main never merged is refused, naming the tag', (t) => {
  const repo = scratch(t);
  versionCommit(repo, '1.0.28', 'the branch of record');
  run(repo, ['checkout', '-q', '-b', 'ticket/releases']);
  versionCommit(repo, '1.0.70', 'the real line');
  run(repo, ['tag', 'client-v1.0.70']);
  run(repo, ['checkout', '-q', 'main']);
  const result = inspect(repo, 'main');
  assert.equal(result.problems.length, 2, 'the orphan tag AND the stale version are both reported');
  assert.match(result.problems[0], /client-v1\.0\.70 \([0-9a-f]{7}\) is not on main/);
  assert.match(result.problems[1], /main reads 1\.0\.28 but client-v1\.0\.70 is newer/);
});

test('main ahead of the newest tag is not a problem: an unreleased next version is normal', (t) => {
  const repo = scratch(t);
  versionCommit(repo, '1.0.70');
  run(repo, ['tag', 'client-v1.0.70']);
  versionCommit(repo, '1.0.71', 'work in progress');
  assert.deepEqual(inspect(repo, 'main').problems, []);
});

test('a tag whose version is unreadable is reported, never ignored', (t) => {
  const repo = scratch(t);
  versionCommit(repo, '1.0.70');
  run(repo, ['tag', 'client-v1.0.70']);
  run(repo, ['tag', 'client-vnext']);
  const result = inspect(repo, 'main');
  assert.equal(result.problems.length, 1);
  assert.match(result.problems[0], /client-vnext is not a version/);
});

test('a clone with no release tags says it cannot measure, instead of passing silently', (t) => {
  const repo = scratch(t);
  versionCommit(repo, '1.0.70');
  const result = inspect(repo, 'main');
  assert.deepEqual(result.problems, []);
  assert.match(result.skipped, /no client-v\* tags in this clone: lineage not measurable here/);
});

test('a shallow clone is named as the reason it cannot measure', (t) => {
  const origin = scratch(t);
  versionCommit(origin, '1.0.69');
  run(origin, ['tag', 'client-v1.0.69']);
  // The tip is untagged, so a depth-1 fetch brings no tag and no history to judge one with:
  // exactly what a CI checkout looks like, and the reason the message must say so.
  versionCommit(origin, '1.0.70');
  const clone = fs.mkdtempSync(path.join(os.tmpdir(), 'lineage-shallow-'));
  t.after(() => fs.rmSync(clone, { recursive: true, force: true }));
  run(path.dirname(clone), ['clone', '-q', '--depth', '1', `file://${origin}`, clone]);
  const result = inspect(clone, '');
  assert.match(result.skipped, /shallow checkout/);
});

test('a checkout with no main and no HEAD is refused by name', (t) => {
  const repo = scratch(t);
  const result = inspect(repo, '');
  assert.equal(result.ref, null);
  assert.match(result.problems[0], /no branch of record/);
});

test('MEASURED: this repository keeps every release on the branch of record', () => {
  const result = inspect(ROOT, '');
  if (result.skipped) {
    // A clone that carries no tags cannot judge lineage; the message above says which.
    assert.ok(result.skipped.length > 20);
    return;
  }
  assert.deepEqual(result.problems, [], `version lineage:\n${result.problems.join('\n')}`);
  assert.match(result.version, /^\d+\.\d+\.\d+$/);
});

test('the versions compare as numbers, not strings', () => {
  assert.equal(parseVersion('1.0.70')[2], 70);
  assert.equal(parseVersion('1.0.9')[2], 9);
  assert.equal(parseVersion('1.0'), null);
  assert.equal(parseVersion('v1.0.70'), null);
});
