'use strict';
// HEALTH AND DIAGNOSTICS: this app's problems, sent to the Easter Company cloud.
//
// Owen, 2026-12-15: track "bugs, errors, failures, whatever issues, globally across all surfaces,
// even a windows e-app desktop build". The cloud half is e-cloud api/diagnostics.py
// (POST /v2/accounts/diagnostics, under the Company session this app already sends to that same
// service); the servers have their own half (e-server core/diagnostics.py).
//
// What a report is: the problem's type, a short message, the top frames of its stack, and where it
// happened (this app's version, the operating system, the processor architecture, the graphics).
// It is scrubbed HERE before it is kept, and the cloud scrubs again. Electron's minidump uploader is
// deliberately not used: a minidump is process memory, and memory can hold anything a person typed.
//
// Reports are kept in a small file until they are sent, so a crash before sign-in is sent after
// the next one, and are sent only while the person's "Send error reports" setting is on (on by
// default; e-cloud's shared settings document, `errorReports`). While it cannot be read, they wait.

const fs = require('node:fs');
const crypto = require('node:crypto');

const MAX_PENDING = 100;
const MAX_FRAMES = 20;
const BATCH = 20;
const SURFACES = new Set(['e-app', 'dexter-engine']);

const SCRUBS = [
  [/([a-z][a-z0-9+.-]*:\/\/)[^/\s@]+@/gi, '$1~@'],
  [/(\b[a-z][a-z0-9+.-]*:\/\/[^\s?#]*)\?[^\s#]*/gi, '$1?~'],
  [/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '<email>'],
  [/\b(?:Bearer|Basic)\s+[^\s,;]+/gi, '<credential>'],
  [/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '<ip>'],
  [/\b(?:[0-9a-f]{1,4}:){3,7}[0-9a-f]{1,4}\b/gi, '<ip>'],
  [/(\/home\/|\/Users\/)[^/\s]+/gi, '$1~'],
  [/([A-Z]:\\+Users\\+)[^\\\s]+/gi, '$1~'],
  [/\b[A-Za-z0-9_-]{32,}={0,2}/g, '<token>'],
  [/\b[0-9a-f]{24,}\b/gi, '<token>'],
];

/** The same rules as the cloud's: personal and secret-shaped details replaced, then cut. */
function scrub(text, limit) {
  let value = String(text ?? '');
  for (const [pattern, replacement] of SCRUBS) value = value.replace(pattern, replacement);
  return value.slice(0, limit);
}

/** A stack as frames, innermost first, without the message line. */
function framesOf(stack) {
  return String(stack || '').split('\n').map(line => line.trim()).filter(line => line.startsWith('at '))
    .slice(0, MAX_FRAMES).map(line => scrub(line.replace(/^at\s+/, ''), 240));
}

function keyOf(report) {
  const shape = report.frames.slice(0, 5).map(frame => frame.replace(/\d+/g, '#'));
  const basis = [report.surface, report.kind, report.type, ...shape];
  if (!report.frames.length) basis.push(report.message.replace(/\d+/g, '#'));
  return crypto.createHash('sha256').update(basis.join('\n')).digest('hex');
}

class Diagnostics {
  /**
   * @param {object} options
   * @param {string} options.file - where unsent reports are kept between runs.
   * @param {(reports: object[]) => Promise<boolean>} options.send - true once the cloud took them.
   * @param {() => Promise<boolean|null>} options.allowed - the person's setting; null while unknown.
   * @param {object} options.facts - {version, os, arch, gpu}.
   */
  constructor({ file, send, allowed, facts }) {
    Object.assign(this, { file, send, allowed, facts });
    this.pending = new Map();
    this.sending = null;
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const entry of Array.isArray(saved) ? saved.slice(0, MAX_PENDING) : []) {
        if (entry && entry.report && Number.isInteger(entry.count)) this.pending.set(keyOf(entry.report), entry);
      }
    } catch { /* nothing kept yet */ }
  }

  /** Queue one problem. Never throws: a reporter that can fail is a second problem. */
  capture(kind, type, message = '', frames = [], { surface = 'e-app', context = {} } = {}) {
    try {
      const report = {
        surface: SURFACES.has(surface) ? surface : 'e-app', kind, type: scrub(type, 120) || 'Error',
        message: scrub(message, 500), frames: frames.slice(0, MAX_FRAMES).map(frame => scrub(frame, 240)),
        version: scrub(this.facts.version, 40), os: scrub(this.facts.os, 60), arch: scrub(this.facts.arch, 20),
        gpu: scrub(this.facts.gpu ?? '', 80),
        context: Object.fromEntries(Object.entries(context).slice(0, 11).map(([k, v]) => [scrub(k, 40), scrub(v, 160)])),
      };
      const key = keyOf(report);
      const held = this.pending.get(key);
      if (held) held.count += 1;
      else if (this.pending.size < MAX_PENDING) this.pending.set(key, { report, count: 1 });
      else return;
      this.save();
    } catch { /* see above */ }
  }

  captureError(error, kind = 'exception', options = {}) {
    this.capture(kind, error?.name || 'Error', error?.message ?? String(error), framesOf(error?.stack), options);
  }

  save() {
    try { fs.writeFileSync(this.file, JSON.stringify([...this.pending.values()]), { mode: 0o600 }); } catch { /* best effort */ }
  }

  /** Send what is pending. Returns {sent} or {held} or {discarded}. */
  async flush() {
    if (this.sending) return this.sending;
    this.sending = (async () => {
      if (!this.pending.size) return { sent: 0 };
      const allowed = await this.allowed().catch(() => null);
      if (allowed === false) {
        const discarded = this.pending.size;
        this.pending.clear();
        this.save();
        return { discarded };
      }
      if (allowed !== true) return { held: this.pending.size };
      const entries = [...this.pending.entries()];
      let sent = 0;
      for (let start = 0; start < entries.length; start += BATCH) {
        const batch = entries.slice(start, start + BATCH);
        const reports = batch.map(([, { report, count }]) => ({ ...report, context: { ...report.context, occurrences: String(count) } }));
        const ok = await this.send(reports).catch(() => false);
        if (!ok) break;
        for (const [key] of batch) this.pending.delete(key);
        sent += batch.length;
      }
      this.save();
      return { sent };
    })().finally(() => { this.sending = null; });
    return this.sending;
  }
}

module.exports = { Diagnostics, scrub, framesOf };
