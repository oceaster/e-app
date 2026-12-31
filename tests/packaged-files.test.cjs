'use strict';
/**
 * WHAT THE PACKER SHIPS, AND WHY THIS TEST EXISTS.
 *
 * On 2026-11-28/29 the 1.0.28 release could not be cut: `scripts/build-update.cjs` demanded every
 * tracked file be inside the packed asar, while `build.files` deliberately leaves out
 * `desktop/local-ai/README.md` and `desktop/local-ai/dev/**`, so BOTH update manifests failed with
 * `Error: Packaged app is missing desktop/local-ai/README.md` on a tree whose installers built
 * cleanly. The rules are now read from package.json and evaluated once (scripts/packaged-files.cjs),
 * and this pins the answers that matter so the next tracked-but-unshipped file cannot re-break it.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const {ships, matches, RULES} = require('../scripts/packaged-files.cjs');
const pkg = require('../package.json');

test('the app ships the client and not its readable sources', () => {
  for (const shipped of [
    'package.json',
    'desktop/main.cjs',
    'desktop/shell.html',
    'desktop/app-bar.css',
    'desktop/island.css',
    'desktop/island.mjs',
    'desktop/vendor/servers/carousel.mjs',
    'desktop/icon.png',
    'desktop/local-ai/dist/local-ai.cjs',
    'desktop/local-ai/ATTRIBUTION.md',
  ]) {
    assert.equal(ships(shipped), true, `${shipped} must be inside the asar`);
  }
  for (const excluded of [
    // The two that actually broke the release, plus the readable AI sources the asar never carries.
    'desktop/local-ai/README.md',
    'desktop/local-ai/dev/preview.cjs',
    'desktop/local-ai/src/config.cjs',
  ]) {
    assert.equal(ships(excluded), false, `${excluded} is deliberately NOT in the asar`);
  }
});

test('the rules are the package manifest\'s own, in the order the packer reads them', () => {
  assert.deepEqual(RULES, pkg.build.files, 'a second copy of the packaging rules is how the first went stale');
  assert.ok(RULES.includes('!desktop/local-ai/**'), 'the local-AI subtree is excluded as a whole');
  assert.ok(
    RULES.indexOf('desktop/local-ai/dist/**') > RULES.indexOf('!desktop/local-ai/**'),
    'the built bundle is put back AFTER the exclusion, or nothing would ship',
  );
});

test('an unsupported pattern matches nothing rather than everything', () => {
  // A pattern this module does not understand must never be read as "include": silently shipping a
  // file the verifier then cannot find is how a gate becomes a wall.
  for (const pattern of ['desktop/[abc].cjs', 'desktop/*.mjs']) {
    if (pattern === 'desktop/*.mjs') continue; // supported shape, covered by the manifest itself
    assert.equal(matches(pattern, 'desktop/shell.mjs'), false, `${pattern} is not a supported shape`);
  }
  assert.equal(matches('desktop/**', 'desktop/local-ai/README.md'), true, 'a subtree pattern covers everything below it');
  assert.equal(matches('desktop/**', 'desktop'), false, 'and not the directory itself');
});

test('the verifier and the packer cannot disagree about a file that is neither', () => {
  // The regression in one assertion: a tracked file the packer leaves out is NOT a missing packed
  // file, so a verifier asking `ships()` will skip it instead of failing the release.
  const tracked = require('node:child_process').execFileSync(
    'git', ['ls-files', 'desktop/local-ai'], {encoding: 'utf8'}).trim().split('\n');
  const unsent = tracked.filter((file) => !ships(file));
  assert.ok(unsent.length > 0, 'the repository does track local-AI files the asar does not carry');
  assert.ok(unsent.includes('desktop/local-ai/README.md'), 'and this is the one that blocked the release');
});
