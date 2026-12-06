'use strict';
// THE FACE THE APP'S OWN PILL WEARS COMES FROM THE INSTANCE THE WINDOW IS BOUND TO, NOT FROM THE
// ACCOUNTS DOCUMENT — and this file is the ONE place that address is built.
//
// THE MEASUREMENT (Owen, 2026-11-29): his uploaded photo is correct everywhere the e-server instance
// draws him — the chat, the People list — and in e-app the account pill shows no photo at all. Two
// different stores were being read: the picture he uploaded lives in the instance's own face store,
// served only at `/profiles/avatar/<account_id>` on the instance origin, while the pill decided from
// the accounts-service DOCUMENT, which cannot know about that upload (desktop/shell.mjs keeps the
// document's own `data:image/png;base64,` picture as the pre-connection case, unchanged).
//
// WHERE THE ID COMES FROM: never a username and never the document. The instance answers
// `GET /profiles/me` for the window's OWN PIN session cookie with the profile that session is bound
// to (`api/profile_routes.py`: "a session is the Easter Company account that signed in ... the
// identity key IS that account id"), and that id is what this module turns into the face address.
//
// WHY THE PICTURE ARRIVES AS BYTES AND NOT AS A `src` URL. The app's own document (desktop/shell.html)
// is a `file://` page whose CSP is `img-src 'self' data:` — deliberate, and it is not widened — and
// it lives in its own session partition that holds no PIN cookie, so it could not fetch a same-origin
// face even if the CSP allowed one. The main process holds the connection's session, so it reads the
// address and hands the renderer a `data:` URI: the address is built once (here), the renderer paints
// bytes, and no renderer ever makes a request — a provider CDN is not fetchable from that document at
// all.
//
// THE DRIFT, NAMED: e-server builds the same address from its own store's answer
// (`core/browser_profiles.py` `view()` → `avatar_url = "/profiles/avatar/<key>?v=<version>"`, and the
// route itself at `api/profile_routes.py`). This module does NOT copy that answer's query string: the
// `v` there is a browser cache-buster, and this read is one fetch per connection held as bytes, so a
// cache-buster would say nothing. The path is the contract; the version is e-server's own business.
//
// PURE ON PURPOSE: no Electron, no fetch, no filesystem — so the decisions (which address, whose id,
// is that really an image) are testable in `node --test` without a window (tests/instance-face.test.cjs).

/** The instance's face route. The contract this file builds on, and the only copy of it in e-app. */
const FACE_PATH = '/profiles/avatar/';

/** An account id, as `core/browser_profiles.py`'s IDENTITY_KEY spells one (the face route answers a
 *  404 for anything else). Checked here so an id read off the wire can never become a path. */
const ACCOUNT_ID = /^[0-9A-Za-z][0-9A-Za-z_-]{0,63}$/;

/** The bound on ONE face read: the instance's own upload limit (`api/profile_routes.py`, "Image must
 *  be at most 2 MB") plus the envelope a `data:` URI adds, so a picture the instance accepted is
 *  never refused for being the size the instance itself allows. A read larger than this is dropped
 *  rather than held: the pill then paints the instance's own letter tile or this app's tile. */
const FACE_MAX_BYTES = 2_200_000;

/** The image types the face route answers: a stored photo or the account's picture (PNG), its
 *  Minecraft head (PNG) and the letter tile (SVG). Anything else is not a face. */
const IMAGE_TYPE = /^image\/(?:png|jpeg|webp|svg\+xml)$/;

/**
 * The face address for one account on one instance: `${origin}/profiles/avatar/<account_id>`.
 *
 * Throws for an address this app cannot ask (the same validation `shellURL` applies to a connection)
 * and for an id that is not an account id — a caller that has no bound account must draw the letter
 * tile, never a guess.
 */
function faceURL(origin, accountId) {
  let url;
  try {
    url = new URL(String(origin));
  } catch {
    throw Error('The e-server address is not valid.');
  }
  if (!/^https?:$/.test(url.protocol)) throw Error('The e-server address must be https.');
  const id = String(accountId == null ? '' : accountId).trim();
  if (!ACCOUNT_ID.test(id)) throw Error('The e-server bound no account id for this window.');
  return url.origin + FACE_PATH + id;
}

/**
 * The account id the instance bound this window to, read out of its own `GET /profiles/me` answer
 * (`{"profile": {"id": ..., "name": ..., "avatar_url": ...}}`, or `{"profile": null}` for a session
 * with no binding). Anything unrecognisable is '' — no id, no face, the letter tile.
 */
function boundAccountId(answer) {
  const profile = answer && typeof answer === 'object' ? answer.profile : null;
  if (!profile || typeof profile !== 'object') return '';
  const id = profile.id == null ? '' : String(profile.id).trim();
  return ACCOUNT_ID.test(id) ? id : '';
}

/** One `content-type` header value, reduced to the bare media type, or '' when it is not a face. */
function faceType(contentType) {
  const type = String(contentType == null ? '' : contentType).split(';')[0].trim().toLowerCase();
  return IMAGE_TYPE.test(type) ? type : '';
}

/**
 * The face as a `data:` URI the app's own document may paint, or '' when the answer was not one.
 *
 * A 401, a 404, an HTML error page and a body over FACE_MAX_BYTES all end in '': the caller publishes
 * no picture and the pill paints the letter, exactly as a portrait that cannot be painted must
 * (desktop/shell.mjs). The media type is carried through rather than assumed, because the route
 * answers PNG for a picture and SVG for the letter tile.
 */
function faceDataURI(contentType, bytes) {
  const type = faceType(contentType);
  if (!type) return '';
  const data = bytes instanceof Uint8Array ? bytes : ArrayBuffer.isView(bytes) ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : null;
  if (!data || !data.length || data.length > FACE_MAX_BYTES) return '';
  return 'data:' + type + ';base64,' + Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('base64');
}

/** Is this a face this app painted itself (`data:` image), i.e. the only kind a portrait may be?
 *  desktop/shell.mjs's own rule, kept here so the client and its tests read one regex. */
function isDataImage(value) {
  return typeof value === 'string' && /^data:image\/(?:png|jpeg|webp|svg\+xml);base64,/.test(value);
}

// ── ONE READ OF ONE CONNECTION'S FACE ─────────────────────────────────────────────────────────
/** The PIN cookie's own name, as e-server's gate sets it (`api/profile_routes.py`
 *  `session_token`: `request.cookies.get("sec_session", "")`). */
const SESSION_COOKIE = 'sec_session';

/** The bound on EACH of the two requests a face costs (one binding read, one image). A face is not
 *  worth holding the app's own screen for: a slow instance costs the letter tile, which is already
 *  on screen. Named once, here, so there is one number rather than two guesses. */
const FACE_TIMEOUT_MS = 8000;

/** The binding route, beside FACE_PATH: the second (and last) address this module builds. */
function faceMeURL(origin) {
  let url;
  try {
    url = new URL(String(origin));
  } catch {
    throw Error('The e-server address is not valid.');
  }
  if (!/^https?:$/.test(url.protocol)) throw Error('The e-server address must be https.');
  return url.origin + '/profiles/me';
}

/** The PIN cookie this jar holds for that origin, or '' — "is this connection signed in at all",
 *  asked of the cookie jar and never of the instance. */
async function sessionHeld(jar, origin) {
  try {
    const rows = await jar.cookies.get({ name: SESSION_COOKIE, url: String(origin) });
    return rows && rows[0] ? String(rows[0].value || '') : '';
  } catch {
    return '';
  }
}

/**
 * The face of the account `origin` bound the session to — ONE read, through whichever session holds
 * that connection's PIN cookie:
 *
 *   * a live connection's session (`activeSession`) once the window is attached, and
 *   * the REMEMBERED connection's persistent partition on the app's own screens at cold start, where
 *     there is no window and no in-memory connection yet — the same jar `shellAttach.startURL`
 *     consults when it decides a first document.
 *
 * NO COOKIE, NO REQUEST: without the instance's own `sec_session` this returns null without asking
 * anything, because a 401 round trip would only tell this app what it already knows — the letter
 * tile stands. The same holds for a refusal, a 404, an HTML body, an empty or oversized body and a
 * transport failure: the caller publishes no picture and paints the letter.
 *
 * `send` is the session's own fetch, supplied by the caller, so this module never reaches the
 * network itself (it is testable) and the transport's headers stay the main process's business.
 *
 * @param {object} options
 * @param {string} options.origin the instance origin this face belongs to
 * @param {object} options.jar    the Electron session whose cookie jar holds the connection
 * @param {Function} options.send `(url, init) => Promise<Response>` from that session
 * @returns {Promise<null|{origin:string,accountId:string,address:string,picture:string}>}
 */
async function readFace({ origin, jar, send } = {}) {
  if (!origin || !jar || typeof send !== 'function') return null;
  if (!(await sessionHeld(jar, origin))) return null;         // no PIN session: no request at all
  const signal = () => AbortSignal.timeout(FACE_TIMEOUT_MS);
  const who = await sendJSON(send, faceMeURL(origin), signal);
  const accountId = boundAccountId(who);
  if (!accountId) return null;
  const address = faceURL(origin, accountId);
  const response = await send(address, { credentials: 'include', signal: signal() });
  if (!response || !response.ok) return { origin, accountId, address, picture: '' };
  const bytes = Buffer.from(await response.arrayBuffer());
  return { origin, accountId, address, picture: faceDataURI(response.headers.get('content-type'), bytes) };
}

/** One JSON GET through the connection's own session, or null: a refusal is not an exception here,
 *  because "the instance would not answer" and "the instance answered nothing usable" have the same
 *  one consequence — no picture, and the letter tile already on screen. */
async function sendJSON(send, url, signal) {
  // A TRANSPORT FAILURE IS AN ANSWER HERE TOO: the instance did not say who this is, which is the
  // same outcome as a refusal. It used to propagate, so one dropped connection turned "no face" and
  // "not bound yet" into thrown promises at their call sites (measured 2026-12-06 in the bound
  // question's own test).
  let response;
  try {
    response = await send(url, { credentials: 'include', signal: signal() });
  } catch {
    return null;
  }
  if (!response || !response.ok) return null;
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/**
 * Whether this connection's PIN session is BOUND to an Easter Company account yet — the question the
 * shell attach has to ask before it may open the chrome document.
 *
 * A PIN session exists the moment the PIN is accepted, and the ACCOUNT arrives later: the instance
 * binds it at the desktop handoff (`POST /desktop/auth/company`), which the app answers from the
 * handoff page's own top-level document. `/profiles/me` is the instance's own answer to "who is this
 * session", so `profile: null` is the honest "not yet", and nothing here invents a second opinion.
 *
 * No cookie, no request, exactly like `readFace`: without the instance's own session there is
 * nothing to ask about, and the answer is false.
 *
 * @param {object} options
 * @param {string} options.origin the instance origin this connection is on
 * @param {object} options.jar    the Electron session whose cookie jar holds the connection
 * @param {Function} options.send `(url, init) => Promise<Response>` from that session
 * @returns {Promise<boolean>} true only when the instance named an account for this session
 */
async function sessionBound({ origin, jar, send } = {}) {
  if (!origin || !jar || typeof send !== 'function') return false;
  if (!(await sessionHeld(jar, origin))) return false;
  const who = await sendJSON(send, faceMeURL(origin), () => AbortSignal.timeout(FACE_TIMEOUT_MS));
  return Boolean(boundAccountId(who));
}

module.exports = { sessionBound, FACE_PATH, FACE_MAX_BYTES, FACE_TIMEOUT_MS, SESSION_COOKIE, faceURL, faceMeURL, boundAccountId, faceType, faceDataURI, isDataImage, sessionHeld, readFace };
