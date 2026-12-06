'use strict';
// ONE DOCUMENT LOAD PER CONNECTION: the client's half of the persistent bar.
//
// Owen, 2026-11-08: "the top nav bar should always be present while logged in via e-app ... that top
// nav bar reload on each nav is so ugly and annoying".
//
// WHAT THIS DECIDES, and it is the whole of the client's new state — which instance it is attached
// to, and whether it has already loaded that instance's shell:
//
//   * the FIRST document of a connection is the instance's OWN CHROME, `${origin}/desktop/chrome/`,
//     when this window already holds the server's PIN session cookie (a reopen, a reload after an
//     idle lock that kept the session, a return from the permission screen): ONE top-level load, and
//     every navigation after it happens inside that document's `#shell-frame`;
//   * when there is no session yet the first document is the server's own gate (`/`), the person
//     answers the PIN, and the shell load happens ONCE, the moment the `sec_session` cookie lands —
//     still no further top-level document for any navigation;
//   * a window that is already showing the shell is never loaded again: the attach is one-shot per
//     window and per origin, so a server that answers `/shell` with its sign-in page (an expired
//     PIN session) cannot make this file load in a loop;
//   * and after the attach, a TOP-LEVEL navigation away from the shell is refused here rather than
//     followed (`topLevelAllowed`), which is the client's existing navigation policy narrowed to the
//     document it now hosts. Foreign origins were already refused and opened in the OS browser; this
//     adds the same-origin case, because a same-origin top-level load is exactly the reload Owen
//     complained about. Before the attach nothing changes, or the server's own PIN gate could not
//     hand over to the app.
//
// WHAT IT DOES NOT DO: no polling, no status, no copy of the bar. The bar inside `/desktop/chrome/`
// is the server document's own; this file knows one URL and one boolean.
//
// NOT IN SCOPE: the shell's routes, its ready/error protocol, its mark states — all the server's.

/** The connected document. The bar is in `#shell-bar` and the content in `<iframe id="shell-frame">`,
 *  same-origin, `?route=<registry key>` optional as a deep link — that part of ticket f1bdcd46 still
 *  holds, but the ADDRESS moved and this file did not follow it.
 *
 * `/shell` WAS THAT ADDRESS AND IS NOW A 404. e-server ticket 1b924f2f removed the route when the bar
 * became this app's chrome, and `api/desktop_client.py` serves the same document at `/desktop/chrome/`
 * out of `api/profile_assets/desktop_chrome.zip` (its chrome.html holds both `#shell-bar` and
 * `#shell-frame`). Measured 2026-12-06: `GET /shell` on the live instance answers 404, and the real
 * window asked for it, fell back to the app page, completed the account handoff — and then had its
 * own `location.replace('/')` REFUSED by `topLevelAllowed` below, because `/` is neither a shell nor
 * `about:blank` and this window was already recorded as having tried one. The window sat on the
 * instance's "Signing you in…" page for as long as anything watched. One stale constant, one dead
 * end, every journey.
 */
const SHELL_PATH = '/desktop/chrome/';

/** The one-shot record, keyed by Electron's webContents: a WeakSet so a closed window leaves nothing. */
const tried = new WeakSet();

/**
 * The chrome document's address FOR ONE INSTANCE: `${origin}/desktop/chrome/?origin=<origin>`.
 *
 * THE QUERY IS NOT DECORATION. The document's own first script reads `?origin=` to learn which
 * instance it is attached to (`chrome-boot.js`: "the e-app opens this file as the connected window's
 * top-level document and tells it which instance it is attached to"), and with it missing it sets
 * `data-chrome-error="no-origin"` and never loads its `#shell-frame`. Measured 2026-12-06: the rail
 * journey reached the chrome, and the frame it then waited for never appeared — the app had loaded
 * the document with no query at all.
 */
function shellURL(origin) {
  let url;
  try {
    url = new URL(String(origin));
  } catch {
    throw Error('The e-server address is not valid.');
  }
  if (!/^https?:$/.test(url.protocol)) throw Error('The e-server address must be https.');
  return url.origin + SHELL_PATH + '?origin=' + encodeURIComponent(url.origin);
}

/** Is this document the shell for that origin? (The only top-level document a connected window keeps.) */
function isShell(value, origin) {
  let url;
  try {
    url = new URL(String(value));
  } catch {
    return false;
  }
  let at;
  try {
    at = new URL(String(origin)).origin;
  } catch {
    return false;
  }
  return url.origin === at && url.pathname.replace(/\/+$/, '') === SHELL_PATH.replace(/\/+$/, '');
}

/**
 * Load the shell ONCE for this window, when a session exists to load it with.
 *
 * @returns {Promise<'loading'|'already'|'waiting'>} `waiting` means there is no PIN session yet: the
 *   server's own gate is the document in front of the person, and `attach` will be called again when
 *   the cookie lands.
 */
async function attach({ window, origin, cookie, load, bound }) {
  if (!window || window.isDestroyed()) return 'waiting';
  const contents = window.webContents;
  if (!contents || contents.isDestroyed()) return 'waiting';
  // ALREADY ON THE SHELL IS ATTACHED — and it must be RECORDED, because a window that opened
  // straight onto the shell (the remembered-session path) is exactly the window whose top-level
  // navigation policy has to be narrowed. Without this line that window stayed permissive and a
  // same-origin `location.href` reloaded it: measured 2026-11-09 by the journey's policy case.
  if (isShell(safeURL(contents), origin)) {
    tried.add(contents);
    return 'already';
  }
  if (tried.has(contents)) return 'already';
  const session = await cookie();
  if (!session) return 'waiting';
  // A PIN SESSION IS NOT AN ACCOUNT, AND THE CHROME CANNOT ANSWER A HANDOFF ITSELF. Measured
  // 2026-12-06: the window opened the chrome the moment the PIN cookie landed, the chrome's content
  // frame asked for a page this host will not serve an unbound session, the host sent that FRAME to
  // the desktop handoff, and the handoff needs `window.eServerClient` — which Electron injects into
  // the MAIN frame only. So the frame had no bridge, fell back to the account form, and the person
  // (and the gate) saw a sign-in page inside the app's own content pane forever.
  //
  // While the session is unbound the window stays on the server's own page, which is where the
  // handoff runs top-level and can be answered. `bound` is optional so the module's own tests and
  // any caller without the question keep their behaviour; main.cjs always passes it.
  if (bound && !(await bound())) return 'waiting';
  tried.add(contents);
  await load(window, shellURL(origin));
  return 'loading';
}

/**
 * The URL a connected window should load first: the shell when there is a session, else the gate.
 * A window that is GIVEN the shell here is recorded as having tried it — because it has: the load is
 * about to happen. Without this, a server that answers `/shell` with its own sign-in page would have
 * the client load `/shell` a second time from `did-finish-load` (measured 2026-11-09 by the
 * journey's expired-session case), which is a second top-level load for one connection.
 */
async function startURL({ origin, cookie, window, bound }) {
  const session = await cookie();
  // THE SAME RULE AS `attach`: a session that is not yet bound to an account must not open the
  // chrome, because the chrome's frame cannot answer a handoff and the server will not serve it the
  // page. An unbound session starts on the server's own page, which is the one document that can.
  if (!session || (bound && !(await bound()))) return String(origin).replace(/\/+$/, '') + '/';
  try {
    const contents = window && !window.isDestroyed() && window.webContents;
    if (contents) tried.add(contents);
  } catch {}
  return shellURL(origin);
}

/**
 * May the CONNECTED window's main frame navigate to `url`? Before the attach the answer is the
 * existing policy's (same origin, yes). After it, only the shell itself and `about:blank`.
 */
function topLevelAllowed({ window, origin, url }) {
  if (url === 'about:blank') return true;
  let target;
  try {
    target = new URL(String(url));
  } catch {
    return false;
  }
  let at;
  try {
    at = new URL(String(origin)).origin;
  } catch {
    return false;
  }
  if (target.origin !== at) return false;
  if (isShell(target.href, origin)) return true;
  const contents = window && !window.isDestroyed() ? window.webContents : null;
  // THE SERVER'S OWN SIGN-IN FLOW MAY HAND OFF TO ITSELF, attached or not. `/desktop/auth/company`
  // is the page the instance lands a connected window on while it binds the PIN session to an
  // account, and its two possible next steps are this app's answer (the chrome document) and
  // `/account` (the form for a client that cannot answer). Both are same-origin and neither is the
  // shell, so before this rule a REFUSED handoff left the window on "Signing you in…" exactly like
  // the successful one did — the dead end measured on 2026-12-06 had two doors.
  if (inSignInFlow(target) && inSignInFlow(currentURL(contents))) return true;
  // BEFORE THE ATTACH: the server's own PIN gate has to be able to hand over to its app.
  return !(contents && tried.has(contents));
}

/** A path inside the instance's own desktop sign-in flow (`/desktop/auth/…` or the account form). */
function inSignInFlow(value) {
  try {
    const path = new URL(String(value)).pathname;
    return path === '/account' || path === '/account/' || path.startsWith('/desktop/auth/');
  } catch {
    return false;
  }
}

/** The current top-level document of a window, or '' when there is no readable one. */
function currentURL(contents) {
  try {
    return contents ? String(contents.getURL()) : '';
  } catch {
    return '';
  }
}

function safeURL(contents) {
  try {
    return contents.getURL();
  } catch {
    return '';
  }
}

/** Test seam: forget the one-shot record (a fresh window in a journey, nothing in production). */
function reset(window) {
  try {
    if (window && !window.isDestroyed() && window.webContents) tried.delete(window.webContents);
  } catch {}
}

module.exports = { SHELL_PATH, shellURL, isShell, attach, startURL, topLevelAllowed, reset };
