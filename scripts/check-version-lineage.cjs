'use strict';
// ONE line of releases.
//
// The client shipped 1.0.70 while `main` still read 1.0.28, and the whole 1.0.29-1.0.69
// range existed only as tags on a branch nobody had merged: an installed app newer than
// the branch of record. That is not a versioning disagreement, it is a lost line of
// history, and it went unnoticed for weeks because nothing measured it.
//
// This gate measures it: every `client-v*` tag must be an ancestor of the branch of
// record, and that branch's package.json must never read a version below the newest tag.
// It is cheap, it runs in `npm test`, and it is capable of failing — the fixtures in
// tests/version-lineage.test.cjs build a cloned repo with a tag on a side branch and
// require this file to refuse it.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const TAG_PREFIX = 'client-v';

function git(repo, args) {
  return execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function gitStatus(repo, args) {
  try {
    return { ok: true, out: git(repo, args) };
  } catch (error) {
    return { ok: false, err: String((error.stderr || error.message || '')).trim() };
  }
}

// `1.0.70` -> [1, 0, 70]. A tag we cannot parse is reported, never ignored: an unreadable
// release is exactly the case this gate is for.
function parseVersion(text) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(text || '').trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareVersion(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

function isAncestor(repo, commit, ref) {
  const res = gitStatus(repo, ['merge-base', '--is-ancestor', commit, ref]);
  if (res.ok) return true;
  // exit 1 is "no"; anything else is a broken repository, which must not read as "no".
  if (/^1$/.test(String(res.err))) return false;
  const again = gitStatus(repo, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  if (!again.ok) return { unknownRef: again.err };
  return false;
}

// The branch of record: whatever the caller names, else `main` on the remote, else the
// local `main`, else HEAD (a checkout with no main is itself reported).
function branchOfRecord(repo, wanted) {
  const candidates = [wanted, 'origin/main', 'refs/heads/main', 'HEAD'].filter(Boolean);
  for (const candidate of candidates) {
    if (gitStatus(repo, ['rev-parse', '--verify', '--quiet', `${candidate}^{commit}`]).ok) return candidate;
  }
  return null;
}

function tags(repo) {
  const all = gitStatus(repo, ['tag', '--list', `${TAG_PREFIX}*`]);
  if (!all.ok) return { error: all.err, list: [] };
  return { list: all.out ? all.out.split('\n').filter(Boolean) : [] };
}

// Returns { ref, version, problems: [sentence], skipped?: sentence }.
// Nothing is thrown: a caller decides whether a problem is fatal.
function inspect(repo, wantedRef) {
  const ref = branchOfRecord(repo, wantedRef);
  if (!ref) return { ref: null, version: null, problems: ['no branch of record: this checkout has no main and no HEAD'], list: [] };

  const found = tags(repo);
  if (found.error) return { ref, version: null, problems: [`git could not list the release tags: ${found.error}`], list: [] };

  const shipped = gitStatus(repo, ['show', `${ref}:package.json`]);
  const versionText = shipped.ok ? JSON.parse(shipped.out).version : null;
  const version = parseVersion(versionText);

  // A shallow clone (CI's default) carries no tags and no history to judge them with.
  // Saying so is the only honest answer; a silent pass would be a gate that cannot fail.
  if (!found.list.length) {
    const shallow = gitStatus(repo, ['rev-parse', '--is-shallow-repository']);
    return {
      ref,
      version: versionText,
      problems: [],
      list: [],
      skipped: `no ${TAG_PREFIX}* tags in this clone${shallow.ok && shallow.out === 'true' ? ' (shallow checkout)' : ''}: lineage not measurable here`,
    };
  }

  const problems = [];
  const parsed = [];
  for (const tag of found.list) {
    const tagVersion = parseVersion(tag.slice(TAG_PREFIX.length));
    if (!tagVersion) {
      problems.push(`${tag} is not a version, so no branch can be proven to carry it`);
      continue;
    }
    parsed.push({ tag, version: tagVersion });
    const commit = gitStatus(repo, ['rev-list', '-n', '1', tag]);
    if (!commit.ok) {
      problems.push(`${tag} points at no commit: ${commit.err}`);
      continue;
    }
    const ancestry = isAncestor(repo, commit.out, ref);
    if (ancestry && ancestry.unknownRef) problems.push(`${tag} cannot be judged: ${ref} does not resolve (${ancestry.unknownRef})`);
    else if (!ancestry) problems.push(`${tag} (${commit.out.slice(0, 7)}) is not on ${ref}: a release this branch does not carry`);
  }

  if (!version) problems.push(`${ref} has no readable package.json version${shipped.ok ? '' : `: ${shipped.err}`}`);
  else if (parsed.length) {
    const newest = parsed.reduce((best, item) => (compareVersion(item.version, best.version) > 0 ? item : best));
    if (compareVersion(version, newest.version) < 0) {
      problems.push(`${ref} reads ${versionText} but ${newest.tag} is newer: the branch of record is behind its own releases`);
    }
  }

  return { ref, version: versionText, newest: parsed.length ? parsed.reduce((best, item) => (compareVersion(item.version, best.version) > 0 ? item : best)).tag : null, problems, list: found.list };
}

module.exports = { TAG_PREFIX, inspect, parseVersion, compareVersion, branchOfRecord };

if (require.main === module) {
  const repo = path.resolve(__dirname, '..');
  const result = inspect(repo, process.env.EASTER_VERSION_REF || '');
  if (result.skipped) {
    console.log(`version lineage: ${result.skipped}`);
    process.exit(0);
  }
  if (result.problems.length) {
    for (const sentence of result.problems) console.error(`version lineage: ${sentence}`);
    process.exit(1);
  }
  console.log(`version lineage: ${result.list.length} releases, all on ${result.ref} (reads ${result.version}, newest tag ${result.newest})`);
}
