/**
 * `<media-player>`: the one player for sound, video and live pictures.
 *
 * It wraps the media element it is given (`<audio>`, `<video>`, or the `<img>` of an MJPEG
 * stream) and draws the controls. The React client uses it through `MediaPlayer.tsx`; the
 * server's own pages load this same compiled file from `/player/assets/media-player.js`
 * (`api/player_assets`). It therefore imports nothing and takes every color from either
 * page's tokens. A page that writes `controls` on the media keeps the browser's player if
 * this file does not load.
 *
 * Attribute: `live` marks a stream with no timeline. A video whose length is unknown is
 * treated the same way. Controls that cannot act are disabled, never removed.
 * Attribute: `music` gives audio a track transport layout with previous and next slots.
 * Attribute: `cinema` lets a video fill its place, with the same transport over the picture and a
 * `top` slot for its title. The play button spins while the picture is being prepared.
 *
 * Attribute: `subtitles` gives a video a button that turns subtitles on and off. A press is told as a `subtitles` event on the video,
 * whose detail is whether they were asked for; a page that knows which language to show cancels it and shows that one.
 */
const VOLUME_KEY = 'playback-volume';
const SPEEDS = [1, 1.25, 1.5, 2, 0.75];
const STEP = 5;
const HIDE_AFTER = 2500;
const WORDS = {
    en: {
        play: 'Play', pause: 'Pause', seek: 'Position', mute: 'Mute', unmute: 'Unmute', volume: 'Volume',
        speed: 'Playback speed', full: 'Full screen', leave: 'Leave full screen', live: 'Live', paused: 'Paused',
        failed: 'This could not be played.', of: 'of', subtitles: 'Subtitles', none: 'No subtitles',
    },
    zh: {
        play: '播放', pause: '暂停', seek: '进度', mute: '静音', unmute: '取消静音', volume: '音量',
        speed: '播放速度', full: '全屏', leave: '退出全屏', live: '直播', paused: '已暂停',
        failed: '无法播放。', of: '/', subtitles: '字幕', none: '无字幕',
    },
};
const icon = (path) => `<svg viewBox="0 0 16 16" aria-hidden="true">${path}</svg>`;
const stroke = (path) => icon(`<path d="${path}" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`);
const SPEAKER = 'M2.5 6.2v3.6h2.2L8 12.6V3.4L4.7 6.2z';
const ICONS = {
    play: icon('<path d="M5 3.1v9.8a.6.6 0 0 0 .9.5l7.8-4.9a.6.6 0 0 0 0-1L5.9 2.6a.6.6 0 0 0-.9.5z" fill="currentColor"/>'),
    pause: icon('<rect x="4" y="3" width="2.8" height="10" rx=".9" fill="currentColor"/><rect x="9.2" y="3" width="2.8" height="10" rx=".9" fill="currentColor"/>'),
    sound: stroke(`${SPEAKER}M10.5 6a3 3 0 0 1 0 4M12.3 4.2a5.5 5.5 0 0 1 0 7.6`),
    muted: stroke(`${SPEAKER}M11 6.3l3.2 3.4M14.2 6.3L11 9.7`),
    subtitles: stroke('M3.5 3.5h9a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1zM5 7.6h2.4M9.4 7.6H11M5 10h1.4M8.4 10H11'),
    full: stroke('M2.8 6V2.8H6M10 2.8h3.2V6M13.2 10v3.2H10M6 13.2H2.8V10'),
    leave: stroke('M6 2.8V6H2.8M13.2 6H10V2.8M10 13.2V10h3.2M2.8 10H6v3.2'),
};
const STYLE = `
:host { --accent: var(--dsw-alias-state-business-primary, var(--storage-accent, var(--purple, currentColor)));
  position: relative; display: block; box-sizing: border-box; min-width: 0; max-width: 100%; outline: none;
  font: 500 12px/1.4 var(--ds-font-family, Inter), system-ui, sans-serif; text-align: start; }
:host([hidden]) { display: none; }
* { box-sizing: border-box; }
.stage { position: relative; display: block; }
.bar { display: flex; align-items: center; gap: 4px; min-width: 0; container-type: inline-size; }
button { display: inline-grid; place-items: center; flex: none; width: 30px; height: 30px; margin: 0; padding: 0;
  border: 0; border-radius: 50%; background: transparent; color: inherit; font: inherit; cursor: pointer; }
button:hover:not(:disabled) { background: color-mix(in srgb, currentColor 14%, transparent); }
button:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
button:disabled, input:disabled { opacity: .4; cursor: default; }
svg { width: 16px; height: 16px; }
.speed { width: auto; min-width: 34px; padding: 0 5px; border-radius: 15px; }
.words { position: relative; }
.words[aria-pressed='true']::after { content: ''; position: absolute; bottom: 3px; width: 12px; height: 2px; border-radius: 1px; background: var(--accent); }
.time { flex: none; padding: 0 4px; font-variant-numeric: tabular-nums; white-space: nowrap; opacity: .8; }
input { --at: 0%; --loaded: 0%; -webkit-appearance: none; appearance: none; height: 18px; margin: 0; border-radius: 9px;
  background: transparent; cursor: pointer; }
.seek { flex: 1 1 40px; width: 40px; min-width: 40px; }
.volume { flex: none; width: 60px; }
input::-webkit-slider-runnable-track { height: 4px; border-radius: 2px; background: linear-gradient(to right,
  var(--accent) var(--at), color-mix(in srgb, currentColor 38%, transparent) var(--at) var(--loaded),
  color-mix(in srgb, currentColor 20%, transparent) max(var(--at), var(--loaded))); }
input::-moz-range-track { height: 4px; border-radius: 2px; background: linear-gradient(to right,
  var(--accent) var(--at), color-mix(in srgb, currentColor 38%, transparent) var(--at) var(--loaded),
  color-mix(in srgb, currentColor 20%, transparent) max(var(--at), var(--loaded))); }
input::-webkit-slider-thumb { -webkit-appearance: none; width: 12px; height: 12px; margin-top: -4px; border-radius: 50%;
  background: var(--accent); }
input::-moz-range-thumb { width: 12px; height: 12px; border: 0; border-radius: 50%; background: var(--accent); }
.live { display: inline-flex; align-items: center; gap: 6px; flex: none; padding: 0 6px; white-space: nowrap; }
.live::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: #f04438; }
.live[data-paused]::before { background: currentColor; opacity: .5; }
.error { margin: 0; padding: 2px 12px 8px; }
[hidden] { display: none !important; }

:host([data-kind='audio']) { width: 19rem; border-radius: 21px; background: color-mix(in srgb, currentColor 8%, transparent); }
:host([data-kind='audio']) .stage { display: none; }
:host([data-kind='audio']) .bar { padding: 6px; }
:host([data-kind='audio']) .play { background: var(--accent); color: var(--dsw-alias-bg-base, var(--bg, #fff)); }
:host([data-kind='audio']) .play:hover:not(:disabled) { background: color-mix(in srgb, var(--accent) 85%, currentColor); }
.transport, .audio-options, .video-options { display: contents; }
.top { display: none; }
:host([music][data-kind='audio']) { width: 100%; background: transparent; --accent: var(--music-accent, currentColor); }
:host([music][data-kind='audio']) .bar {
  display: grid; grid-template-columns: 4ch minmax(0,1fr) 4ch; gap: 2px 8px; align-items: center; padding: 0;
}
:host([music][data-kind='audio']) .transport {
  grid-area: 1 / 1 / 2 / -1; display: flex; justify-content: center; align-items: center; gap: 10px;
  justify-self: center;
}
:host([music][data-kind='audio']) .play {
  width: 44px; height: 44px; color: var(--music-on-accent, #151525);
}
:host([music][data-kind='audio']) .play svg { width: 20px; height: 20px; }
:host([music][data-kind='audio']) .seek { grid-area: 2 / 2; width: 100%; min-width: 0; }
:host([music][data-kind='audio']) .time:not([hidden]) { display: contents; }
:host([music][data-kind='audio']) .at { grid-area: 2 / 1; justify-self: end; }
:host([music][data-kind='audio']) .length { grid-area: 2 / 3; display: inline; }
:host([music][data-kind='audio']) .audio-options {
  grid-area: 1 / 1 / 2 / -1; justify-self: end; display: flex; align-items: center; gap: 2px;
}
@container (max-width: 375px) {
  :host([music][data-kind='audio']) .audio-options { display: contents; }
  :host([music][data-kind='audio']) .speed { grid-area: 1 / 1; justify-self: start; }
  :host([music][data-kind='audio']) .mute { grid-area: 1 / 3; justify-self: end; }
  :host([music][data-kind='audio']) .volume { display: none; }
}

:host(:not([data-kind='audio'])) { overflow: hidden; border-radius: 10px; background: #000; color: #fff; --accent: #fff; }
:host(:not([data-kind='audio'])) .bar { position: absolute; inset: auto 0 0; padding: 26px 8px 8px;
  background: linear-gradient(transparent, rgb(0 0 0 / .78)); transition: opacity .2s; }
:host(:not([data-kind='audio'])) .error { position: absolute; inset: 0; display: grid; place-items: center; padding: 12px; }
:host([data-idle]) { cursor: none; }
:host([data-idle]) .bar { opacity: 0; pointer-events: none; }
::slotted(video), ::slotted(img), canvas { display: block; width: 100%; object-fit: contain; }
::slotted(video) { min-height: 96px; }
:host([data-frozen]) ::slotted(img) { display: none !important; }
:host([data-waiting]) .stage::after { content: ''; position: absolute; inset: 0; width: 30px; height: 30px; margin: auto;
  border: 3px solid rgb(255 255 255 / .3); border-top-color: #fff; border-radius: 50%; animation: spin .8s linear infinite; }
:host(:fullscreen) { display: grid; align-items: center; width: 100vw; height: 100vh; border-radius: 0; }
:host(:fullscreen) ::slotted(video), :host(:fullscreen) ::slotted(img), :host(:fullscreen) canvas { width: 100vw !important; height: 100vh !important;
  max-width: none !important; max-height: none !important; }

:host([cinema][data-kind='video']) { width: 100%; height: 100%; border-radius: 0; font-size: 13px;
  --accent: var(--music-accent, #fff); }
:host([cinema][data-kind='video']) .stage { height: 100%; }
:host([cinema][data-kind='video']) ::slotted(video) { height: 100%; min-height: 0; max-height: none; }
:host([cinema][data-kind='video']) .stage::after { display: none; }
:host([cinema][data-kind='video']) .error { pointer-events: none; }
:host([cinema][data-kind='video']) .top { display: block; position: absolute; z-index: 1; inset: 0 0 auto;
  padding: max(14px, env(safe-area-inset-top)) clamp(12px, 2.4vw, 32px) 44px;
  background: linear-gradient(rgb(0 0 0 / .72), transparent); transition: opacity .2s; pointer-events: none; }
:host([cinema][data-kind='video']) .top ::slotted(*) { pointer-events: auto; }
:host([cinema][data-idle]) .top { opacity: 0; }
:host([cinema][data-idle]) .top ::slotted(*) { pointer-events: none; }
:host([cinema][data-kind='video']) .bar { display: grid; grid-template-columns: auto minmax(0,1fr) auto; align-items: center;
  gap: 4px 10px; padding: 64px clamp(12px, 2.4vw, 32px) max(14px, env(safe-area-inset-bottom));
  background: linear-gradient(transparent, rgb(0 0 0 / .5) 40%, rgb(0 0 0 / .86)); }
:host([cinema][data-kind='video']) .time:not([hidden]) { display: contents; }
:host([cinema][data-kind='video']) .at { grid-area: 1 / 1; }
:host([cinema][data-kind='video']) .seek { grid-area: 1 / 2; width: 100%; min-width: 0; }
:host([cinema][data-kind='video']) .length { grid-area: 1 / 3; display: inline; }
:host([cinema][data-kind='video']) .transport { grid-area: 2 / 1 / 3 / -1; justify-self: center; display: flex;
  align-items: center; gap: clamp(2px, 1.6vw, 14px); }
:host([cinema][data-kind='video']) .audio-options { grid-area: 2 / 1 / 3 / -1; justify-self: start; display: flex;
  align-items: center; gap: 2px; }
:host([cinema][data-kind='video']) .video-options { grid-area: 2 / 1 / 3 / -1; justify-self: end; display: flex;
  align-items: center; gap: 2px; }
:host([cinema][data-kind='video']) :is(.mute, .full, .words) { width: 38px; height: 38px; }
:host([cinema][data-kind='video']) :is(.mute, .full, .words) svg { width: 20px; height: 20px; }
:host([cinema][data-kind='video']) .play { position: relative; width: 56px; height: 56px; background: var(--accent);
  color: var(--music-on-accent, #151525); }
:host([cinema][data-kind='video']) .play:hover:not(:disabled) { background: color-mix(in srgb, var(--accent) 85%, #fff); }
:host([cinema][data-kind='video']) .play svg { width: 24px; height: 24px; }
:host([cinema][data-waiting]) .play svg { visibility: hidden; }
:host([cinema][data-waiting]) .play::after { content: ''; position: absolute; inset: 15px; border-radius: 50%;
  border: 3px solid color-mix(in srgb, currentColor 28%, transparent); border-top-color: currentColor;
  animation: spin .8s linear infinite; }
@container (max-width: 560px) { :host([cinema][data-kind='video']) .volume { display: none; } }
@container (max-width: 360px) { :host([cinema][data-kind='video']) .speed { min-width: 28px; padding: 0; }
  :host([cinema][data-kind='video']) :is(.mute, .full, .words) { width: 34px; height: 34px; } }
@keyframes spin { to { transform: rotate(1turn); } }
@container (max-width: 330px) { .volume { display: none; } }
@container (max-width: 400px) { :host([subtitles]) .volume { display: none; } }
@container (max-width: 235px) { .length { display: none; } }
@media (prefers-reduced-motion: reduce) { .bar { transition: none; } .stage::after, .play::after { animation-duration: 3s !important; } .top { transition: none; } }
`;
const MARKUP = `<div class="stage" part="stage"><slot></slot><canvas class="still" hidden></canvas></div>
<div class="top"><slot name="top"></slot></div>
<div class="bar" part="bar">
<div class="transport"><slot name="previous" hidden></slot><button type="button" class="play"></button><slot name="next" hidden></slot></div>
<span class="live" hidden></span>
<input type="range" class="seek" min="0" max="0" step="any" value="0">
<span class="time"><span class="at"></span><span class="length"></span></span>
<div class="audio-options"><button type="button" class="speed"></button>
<button type="button" class="mute"></button>
<input type="range" class="volume" min="0" max="1" step="0.05" value="1"></div>
<div class="video-options"><button type="button" class="words"></button>
<button type="button" class="full"></button></div>
</div><p class="error" role="alert" hidden></p>`;
/** A playing time a person reads.
 * @param seconds - position or length in seconds.
 * @returns minutes and seconds, with hours when there are any.
 */
export function clock(seconds) {
    const whole = Math.max(0, Math.floor(seconds));
    const tail = String(whole % 60).padStart(2, '0');
    const minutes = Math.floor(whole / 60);
    return minutes < 60 ? `${minutes}:${tail}`
        : `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${tail}`;
}
/** A browser without storage access still plays. */
function savedVolume() {
    try {
        const saved = Number.parseFloat(localStorage.getItem(VOLUME_KEY) ?? '');
        return saved >= 0 && saved <= 1 ? saved : null;
    }
    catch {
        return null;
    }
}
/** The recording that is playing on this page; starting another pauses it. Music stays out of
    this: it is turned down under other sound rather than stopped (Owen, 2026-12-23). */
let sounding = null;
/** SOUND THAT INTERRUPTS MUSIC SAYS SO. A player that is not music or a film, playing aloud, tells
    the app's pages on this channel, and keeps telling them while it plays; the Media page turns its
    music down until it stops, or until it has not heard for a while, so a closed page cannot keep
    it down. */
const FOCUS_CHANNEL = 'easter-audio-focus';
const FOCUS_BEAT_MS = 3000;
let focusChannel;
const focusHeld = new Set();
function announceFocus(id, playing) {
    if (playing)
        focusHeld.add(id);
    else
        focusHeld.delete(id);
    try {
        focusChannel ??= new BroadcastChannel(FOCUS_CHANNEL);
        focusChannel.postMessage({ id, playing });
    }
    catch {
        focusChannel = null;
    }
}
if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => { for (const id of [...focusHeld])
        announceFocus(id, false); });
}
// Node imports the package index in tests and tools; there is no HTMLElement there.
// oxlint-disable-next-line typescript/no-extraneous-class -- a stand-in that is never constructed
const Base = typeof HTMLElement === 'undefined' ? class {
} : HTMLElement;
/** The `<media-player>` element. */
export class MediaPlayerElement extends Base {
    /** The element's name. */
    static tag = 'media-player';
    static observedAttributes = ['live', 'music', 'cinema'];
    #root;
    #media = null;
    #stream = null;
    #streamSource = '';
    #measuring = false;
    #listening = null;
    #children = null;
    #hide;
    constructor() {
        super();
        this.#root = this.attachShadow({ mode: 'open' });
        this.#root.innerHTML = MARKUP;
        // A constructed sheet also works on pages whose policy refuses inline styles.
        if (typeof CSSStyleSheet.prototype.replaceSync === 'function') {
            const sheet = new CSSStyleSheet();
            sheet.replaceSync(STYLE);
            this.#root.adoptedStyleSheets = [sheet];
        }
        else {
            const style = document.createElement('style');
            style.textContent = STYLE;
            this.#root.prepend(style);
        }
    }
    connectedCallback() {
        if (!this.hasAttribute('tabindex'))
            this.tabIndex = -1;
        this.#children = new MutationObserver(() => { this.#adopt(); });
        this.#children.observe(this, { childList: true });
        this.#adopt();
    }
    disconnectedCallback() {
        this.#children?.disconnect();
        this.#release();
    }
    attributeChangedCallback() {
        if (this.#listening !== null)
            this.#paint();
    }
    /** Whether nothing is moving: a paused recording, or a stream held on one frame. */
    get paused() {
        return this.#stream === null ? this.#media?.paused !== false : this.hasAttribute('data-frozen');
    }
    /** Start, or carry on after a pause. */
    play() {
        if (this.#stream !== null) {
            this.#thaw();
            return;
        }
        // A refusal (autoplay rules, a removed source) leaves it paused, which the button shows.
        this.#media?.play().catch(() => { });
    }
    /** Pause; a stream keeps showing its last frame and stops downloading. */
    pause() {
        if (this.#stream !== null)
            this.#freeze();
        else
            this.#media?.pause();
    }
    /** The shadow part with this class. The markup above is fixed, so it is always there. */
    #part(name, _tag) {
        return this.#root.querySelector(`.${name}`);
    }
    get #words() {
        return document.documentElement.lang.startsWith('zh') ? WORDS.zh : WORDS.en;
    }
    get #live() {
        return this.#stream !== null || this.hasAttribute('live')
            || (this.#media?.duration === Infinity && !this.#recorded);
    }
    /** A fresh microphone recording: the browser writes no length into it. */
    get #recorded() {
        return this.#media?.currentSrc.startsWith('blob:') === true;
    }
    #focusId = Math.random().toString(36).slice(2);
    #focusBeat;
    #tellFocus(media) {
        const aloud = !this.hasAttribute('music') && !this.hasAttribute('cinema') && !this.#live &&
            !media.paused && !media.ended && !media.muted && media.volume > 0;
        if (aloud) {
            announceFocus(this.#focusId, true);
            this.#focusBeat ??= setInterval(() => { announceFocus(this.#focusId, true); }, FOCUS_BEAT_MS);
        }
        else
            this.#dropFocus();
    }
    #dropFocus() {
        if (this.#focusBeat === undefined)
            return;
        clearInterval(this.#focusBeat);
        this.#focusBeat = undefined;
        announceFocus(this.#focusId, false);
    }
    #release() {
        this.#dropFocus();
        this.#listening?.abort();
        this.#listening = null;
        clearTimeout(this.#hide);
        if (sounding === this.#media)
            sounding = null;
        this.#media = null;
        this.#stream = null;
    }
    /** Take the wrapped media, and again when a page swaps it. */
    #adopt() {
        const found = this.querySelector(':scope > audio, :scope > video, :scope > img');
        if (this.#listening !== null && found === (this.#media ?? this.#stream))
            return;
        this.#release();
        this.#listening = new AbortController();
        const { signal } = this.#listening;
        if (found instanceof HTMLImageElement)
            this.#stream = found;
        else
            this.#media = found;
        this.dataset['kind'] = this.#stream !== null ? 'stream' : found?.localName === 'video' ? 'video' : 'audio';
        this.toggleAttribute('data-frozen', false);
        this.toggleAttribute('data-waiting', false);
        this.#part('error').hidden = true;
        const media = this.#media;
        if (media !== null) {
            media.controls = false;
            const saved = savedVolume();
            if (saved !== null)
                media.volume = saved;
            this.#listenTo(media, signal);
        }
        this.#stream?.addEventListener('load', () => { this.#paint(); }, { signal });
        this.#bindControls(signal);
        this.#paint();
    }
    #listenTo(media, signal) {
        const on = (names, act) => {
            for (const name of names)
                media.addEventListener(name, act, { signal });
        };
        on(['loadedmetadata'], () => { this.#measure(media); });
        on(['durationchange'], () => { this.#measured(media); });
        on(['play'], () => {
            if (!this.hasAttribute('music')) {
                if (sounding !== null && sounding !== media && sounding.closest('media-player[music]') === null)
                    sounding.pause();
                sounding = media.muted || this.#live ? null : media;
            }
            // Asked to play before there is a picture: say so until there is one.
            if (media.readyState < 3)
                this.toggleAttribute('data-waiting', true);
            this.#wake();
        });
        on(['pause', 'ended'], () => { this.#wake(); });
        on(['play', 'playing', 'pause', 'ended', 'emptied', 'volumechange'], () => { this.#tellFocus(media); });
        on(['waiting'], () => { this.toggleAttribute('data-waiting', true); if (this.hasAttribute('cinema'))
            this.#wake(); });
        on(['playing'], () => { if (this.hasAttribute('cinema'))
            this.#wake(); });
        on(['playing', 'pause', 'ended', 'canplay', 'emptied', 'error'], () => { this.toggleAttribute('data-waiting', false); });
        on(['loadstart', 'loadedmetadata'], () => { this.#part('error').hidden = true; });
        on(['error'], () => {
            const error = this.#part('error');
            error.textContent = this.#words.failed;
            // Closing a viewer clears the source, which is not a failure.
            error.hidden = !media.hasAttribute('src');
        });
        on(['play', 'pause', 'ended', 'timeupdate', 'progress', 'durationchange', 'volumechange', 'ratechange',
            'loadedmetadata', 'emptied', 'error'], () => { this.#paint(); });
    }
    /** The video's subtitle tracks; jsdom has no list of them. */
    get #tracks() {
        const list = this.dataset['kind'] === 'video' ? this.#media?.textTracks : undefined;
        return Array.from(list ?? []).filter(({ kind }) => kind === 'subtitles' || kind === 'captions');
    }
    /** Find the length of a fresh recording by seeking past its end once. */
    #measure(media) {
        if (media.duration !== Infinity || !this.#recorded)
            return;
        this.#measuring = true;
        media.currentTime = Number.MAX_SAFE_INTEGER;
    }
    #measured(media) {
        if (!this.#measuring || !Number.isFinite(media.duration))
            return;
        this.#measuring = false;
        media.currentTime = 0;
    }
    #bindControls(signal) {
        const list = this.#media?.textTracks;
        for (const name of ['addtrack', 'removetrack', 'change']) {
            // oxlint-disable-next-line typescript/no-unnecessary-condition -- jsdom's list takes no listeners
            list?.addEventListener?.(name, () => { this.#paint(); }, { signal });
        }
        const on = (target, name, act) => {
            target.addEventListener(name, act, { signal });
        };
        const toggle = () => { if (this.paused)
            this.play();
        else
            this.pause(); };
        on(this.#part('play'), 'click', toggle);
        on(this.#part('mute'), 'click', () => { this.#mute(); });
        on(this.#part('full'), 'click', () => { this.#fullscreen(); });
        on(this.#part('words'), 'click', () => {
            const tracks = this.#tracks;
            const wanted = !tracks.some(({ mode }) => mode === 'showing');
            if (this.#media?.dispatchEvent(new CustomEvent('subtitles', { detail: wanted, cancelable: true })) === true) {
                for (const [index, track] of tracks.entries())
                    track.mode = wanted && index === 0 ? 'showing' : 'disabled';
            }
            this.#paint();
        });
        on(this.#part('speed'), 'click', () => {
            const media = this.#media;
            if (media !== null)
                media.playbackRate = SPEEDS[(SPEEDS.indexOf(media.playbackRate) + 1) % SPEEDS.length] ?? 1;
        });
        on(this.#part('seek'), 'input', (event) => {
            if (this.#media !== null)
                this.#media.currentTime = event.target.valueAsNumber;
        });
        on(this.#part('volume'), 'input', (event) => {
            if (this.#media === null)
                return;
            this.#media.volume = event.target.valueAsNumber;
            this.#media.muted = false;
            try {
                localStorage.setItem(VOLUME_KEY, String(this.#media.volume));
            }
            catch { /* not saved, still applied */ }
        });
        // Read before the touch moves the focus here, which already shows the controls.
        let hidden = false;
        this.addEventListener('pointerdown', () => { hidden = this.hasAttribute('data-idle'); }, { signal, capture: true });
        on(this.#part('stage'), 'click', (event) => {
            // A finger brings hidden controls back first; a mouse has already done so by moving.
            const touch = event.pointerType === 'touch';
            this.#wake();
            if (!(touch && hidden))
                toggle();
        });
        on(this.#part('stage'), 'dblclick', () => { this.#fullscreen(); });
        on(this, 'pointermove', (event) => { if (event.pointerType !== 'touch')
            this.#wake(); });
        on(this, 'focusin', () => { this.#wake(); });
        on(this, 'keydown', (event) => { this.#key(event, toggle); });
        on(document, 'fullscreenchange', () => { this.#paint(); });
    }
    /** Keys act only while this player has the focus, so a page of players stays quiet. */
    #key(event, toggle) {
        if (event.ctrlKey || event.metaKey || event.altKey)
            return;
        const inner = event.composedPath()[0];
        const name = event.key.toLowerCase();
        if (inner instanceof HTMLSelectElement || (name === ' ' && inner instanceof HTMLButtonElement))
            return;
        const arrow = name === 'arrowleft' ? -STEP : name === 'arrowright' ? STEP : 0;
        if (arrow !== 0) {
            if (this.#live || this.#media === null || inner === this.#part('volume'))
                return;
            const end = Number.isFinite(this.#media.duration) ? this.#media.duration : 0;
            this.#media.currentTime = Math.min(end, Math.max(0, this.#media.currentTime + arrow));
        }
        else if (name === ' ' || name === 'k')
            toggle();
        else if (name === 'm')
            this.#mute();
        else if (name === 'f')
            this.#fullscreen();
        else
            return;
        event.preventDefault();
        event.stopPropagation();
    }
    #mute() {
        if (this.#media !== null)
            this.#media.muted = !this.#media.muted;
    }
    #fullscreen() {
        if (this.#part('full', 'button').disabled)
            return;
        void (document.fullscreenElement === this ? document.exitFullscreen() : this.requestFullscreen()).catch(() => { });
    }
    /** Show the controls, and put them away again once a moving picture is left alone. */
    #wake() {
        clearTimeout(this.#hide);
        this.toggleAttribute('data-idle', false);
        if (this.dataset['kind'] === 'audio')
            return;
        this.#hide = setTimeout(() => {
            const held = this.#root.querySelector(':focus-visible') ?? this.querySelector(':focus-visible, details[open]')
                ?? (this.hasAttribute('cinema') && this.hasAttribute('data-waiting') ? this : null);
            if (!this.paused && held === null)
                this.toggleAttribute('data-idle', true);
        }, HIDE_AFTER);
    }
    /** Hold a stream on its last frame and end its request. */
    #freeze() {
        const image = this.#stream;
        const source = image?.getAttribute('src') ?? '';
        if (image === null || source === '' || image.naturalWidth === 0)
            return;
        const canvas = this.#part('still', 'canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        canvas.getContext('2d')?.drawImage(image, 0, 0);
        canvas.hidden = false;
        canvas.style.maxHeight = getComputedStyle(image).maxHeight;
        this.#streamSource = source;
        this.toggleAttribute('data-frozen', true);
        image.removeAttribute('src');
        this.#wake();
        this.#paint();
    }
    #thaw() {
        if (!this.paused)
            return;
        this.#part('still', 'canvas').hidden = true;
        this.toggleAttribute('data-frozen', false);
        this.#stream?.setAttribute('src', this.#streamSource);
        this.#wake();
        this.#paint();
    }
    #paint() {
        const words = this.#words;
        const media = this.#media;
        const live = this.#live;
        const music = (this.hasAttribute('music') && this.dataset['kind'] === 'audio')
            || (this.hasAttribute('cinema') && this.dataset['kind'] === 'video');
        this.#root.querySelectorAll('.transport slot').forEach(slot => { slot.hidden = !music; });
        const { paused } = this;
        const name = (button, label, face) => {
            button.title = label;
            button.setAttribute('aria-label', label);
            // Only a changed picture is rewritten: this runs several times a second.
            if (face !== undefined && button.dataset['face'] !== face) {
                button.dataset['face'] = face;
                button.innerHTML = ICONS[face];
            }
        };
        const play = this.#part('play', 'button');
        name(play, paused ? words.play : words.pause, paused ? 'play' : 'pause');
        play.disabled = media === null && !(this.#stream !== null && (paused || this.#stream.naturalWidth > 0));
        const badge = this.#part('live');
        badge.hidden = !live;
        badge.textContent = paused ? words.paused : words.live;
        badge.toggleAttribute('data-paused', paused);
        const length = media !== null && !live && Number.isFinite(media.duration) ? media.duration : 0;
        const at = media === null || this.#measuring ? 0 : media.currentTime;
        const seek = this.#part('seek', 'input');
        seek.max = String(length);
        seek.value = String(at);
        seek.disabled = length === 0;
        name(seek, words.seek);
        seek.setAttribute('aria-valuetext', length > 0 ? `${clock(at)} ${words.of} ${clock(length)}` : clock(at));
        seek.style.setProperty('--at', `${length > 0 ? at / length * 100 : 0}%`);
        const ranges = media?.buffered;
        const loaded = ranges !== undefined && ranges.length > 0 ? ranges.end(ranges.length - 1) : 0;
        seek.style.setProperty('--loaded', `${length > 0 ? loaded / length * 100 : 0}%`);
        this.#part('at').textContent = clock(at);
        this.#part('length').textContent = length > 0 ? (music ? clock(length) : ` / ${clock(length)}`) : '';
        this.#part('time').hidden = live;
        const rate = media?.playbackRate ?? 1;
        const speed = this.#part('speed', 'button');
        speed.textContent = `${rate}×`;
        speed.disabled = media === null || live;
        name(speed, `${words.speed}, ${rate}×`);
        const silent = media === null || media.muted || media.volume === 0;
        const mute = this.#part('mute', 'button');
        mute.disabled = media === null;
        name(mute, silent && media !== null ? words.unmute : words.mute, silent ? 'muted' : 'sound');
        const volume = this.#part('volume', 'input');
        volume.disabled = media === null;
        volume.value = String(silent ? 0 : media.volume);
        volume.style.setProperty('--at', `${Number(volume.value) * 100}%`);
        name(volume, words.volume);
        const tracks = this.#tracks;
        const lines = this.#part('words', 'button');
        lines.hidden = this.dataset['kind'] !== 'video' || !this.hasAttribute('subtitles');
        lines.disabled = tracks.length === 0;
        name(lines, tracks.length === 0 ? words.none : words.subtitles, 'subtitles');
        lines.setAttribute('aria-pressed', String(tracks.some(({ mode }) => mode === 'showing')));
        const full = this.#part('full', 'button');
        const isFull = document.fullscreenElement === this;
        full.hidden = this.dataset['kind'] === 'audio';
        full.disabled = !document.fullscreenEnabled;
        name(full, isFull ? words.leave : words.full, isFull ? 'leave' : 'full');
    }
}
if (typeof customElements !== 'undefined' && customElements.get(MediaPlayerElement.tag) === undefined) {
    customElements.define(MediaPlayerElement.tag, MediaPlayerElement);
}
//# sourceMappingURL=media-player.js.map