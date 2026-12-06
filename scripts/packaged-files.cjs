'use strict';
/**
 * WHAT ACTUALLY SHIPS: electron-builder's `build.files` rules, evaluated the way it evaluates them.
 *
 * WHY THIS EXISTS. `scripts/build-update.cjs` proves the packed `app.asar` matches the source tree,
 * and it used to walk `desktop/` and demand EVERY tracked file be inside the asar. But the asar is
 * built from `package.json`'s `build.files`, which deliberately leaves some tracked files out —
 * `desktop/local-ai/README.md` and `desktop/local-ai/dev/**` were added after that verifier was
 * written, so the check demanded files the packer is right to omit and NEITHER update manifest could
 * be built. Measured 2026-11-28/29 while cutting 1.0.28: `Error: Packaged app is missing
 * desktop/local-ai/README.md`, for both linux and win32, on a tree whose installers built cleanly.
 *
 * The rules are read from package.json rather than restated here, because a second copy of the
 * packaging rules is exactly how the first copy went stale. Electron-builder's semantics, as far as
 * this repository uses them: later rules override earlier ones, a leading `!` negates, `dir/**`
 * covers a subtree and `**​/*` covers every depth.
 */

const pkg = require('../package.json');

/** The default rule list: the same array the packer reads. */
const RULES = pkg.build.files;

/**
 * Does one pattern cover one repo-relative, POSIX-spelled path?
 *
 * Only the shapes this repository's `build.files` uses are supported — `**​/*`, `dir/**`, an exact
 * path and a bare `*` — and anything else is NOT silently treated as a match: an unsupported pattern
 * must not be able to hide a file from the verifier.
 */
function matches(pattern, file) {
  if (pattern === file) return true;
  if (pattern === '*') return !file.includes('/');
  if (pattern.endsWith('/**/*')) return file.startsWith(pattern.slice(0, -5));
  if (pattern.endsWith('/**')) return file.startsWith(pattern.slice(0, -2));
  if (pattern.startsWith('**/*')) {
    const suffix = pattern.slice(3);
    return file.endsWith(suffix);
  }
  return false;
}

/**
 * Whether `file` is inside the packaged application, given the ordered rule list.
 *
 * @param {string} file repo-relative POSIX path, e.g. `desktop/shell.mjs`
 * @param {string[]} [rules] defaults to `package.json`'s `build.files`
 * @returns {boolean} true when the packer ships it
 */
function ships(file, rules = RULES) {
  let include = false;
  for (const rule of rules) {
    const negated = rule.startsWith('!');
    const pattern = negated ? rule.slice(1) : rule;
    if (!matches(pattern, file)) continue;
    include = !negated;
  }
  return include;
}

module.exports = { ships, matches, RULES };
