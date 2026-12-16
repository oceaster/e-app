# e-server desktop client

The desktop frontend for an e-server you own or have permission to access. Windows
10+ (x64), Ubuntu, Arch Linux and Linux AppImage (x86_64). macOS and mobile are not
offered. Sign in to your global Easter Company account first: the client then always opens
the account's e-server instance menu, where every instance carries a display name and a
domain. An owner renames or deletes an instance there - deleting cancels the plan at the
end of the paid period, so the instance stays active until then - and a member leaves it,
which removes that account's records on it and its row from that person's menu. A new
instance is created on a full page that offers the service's plans and opens Stripe
Checkout in the operating system browser; the service sells from its test catalogue until
it is switched to production. An e-server whose address you hold can still be added by its
HTTPS origin and removed again. The server you open asks for its PIN. Private network/VPN
access, the PIN and your Easter Company account are still required. No server address, PIN,
Company token or backend source is bundled into releases.

`npm ci` installs dependencies, `npm test` runs the Node suite, and `npm start` opens the app.
The Electron journeys use local fixtures and need a display:

| Command | Coverage |
| --- | --- |
| `npm run test:instances` | Responsive workspace, server management, and plan and delete confirmations |
| `npm run test:servers` | Server list recovery, connect and leave flows, and build notices |
| `npm run test:account-ui` | Account menu bounds, dialogs, profile, settings, and avatar precedence |
| `npm run test:navigation` | Startup redirects in Electron |

Prefix Electron commands with `xvfb-run -a` on headless Linux. CI requires the Node suite and navigation journey on Linux and Windows. It runs the remaining journeys on Linux. Set `EASTER_E_SERVER` to a specific server checkout to also compare its
chrome archive. Tests for local packaged builds report a skip when those builds are absent.

`npm run dist:linux` builds AppImage, DEB and
pacman; `npm run dist:windows` builds an NSIS installer on Windows. `npm run pack:debug` builds a support-only
debug pack in `release-debug/` (readable engine sources beside the asar, boots in debug mode
with no flag); it is never a release input. The release
workflow builds both operating systems and refuses to publish without every
installer, both verified ASAR update payloads and SHA256SUMS. Windows binaries are
unsigned; the download instructions explain SmartScreen accurately.

**`npm ci` does not install the Electron runtime, and `npm start` needs it.** Since
electron 40 the ~228 MB binary is fetched by the package's own bin rather than by a
package install script (npm blocks those here anyway), so a clean checkout is:

```
npm ci && npx install-electron
```

Skipping the second command leaves `node_modules/electron/dist/electron` absent and every
launch failing with "the client's Electron binary is missing" (or `Cannot find module`).
Measured 2026-12-06 in a clean clone: `npm ci` reported "added 284 packages in 1s" and wrote
no binary; `npx install-electron` then wrote the 228 MB executable.

The entry/updater follows the Easter Co. Launcher's model: an immutable packaged
bootstrap selects a versioned, SHA-256-verified ASAR from user-owned storage. The
runtime, platform, architecture, application identity, size and checksum must all
match before activation. New Electron runtimes require a new installer. Update
checks run at startup and every 15 minutes with jitter and bounded backoff. An
unavailable update service does not claim the client is current or stop access to
an otherwise reachable private server. Updates stage while open and apply only
when unfocused and idle, outside sign-in, transfers, media and unsaved-work guards;
the menu also offers an explicit restart. Active agent work stays on the server.
Patch updates preserve state, minor updates clear HTTP cache, and major updates
clear that server's local sign-in state when it next connects. A deploy under an
open window is a different thing from an update to this client: the window keeps
the page it loaded, so it compares the build its own document carries against the
build the server serves now (every two minutes, read through the same PIN session)
and, when they differ, offers a quiet line - "This window is running an older build
of <server>." with Reload and a dismiss - instead of a restart. It says nothing
when the server does not answer, and nothing when the two agree. The line is drawn
above the page's own composer, measured before it is shown, and it is withdrawn
rather than drawn over the prompt editor while that editor has the whole window.

The remote renderer has Node integration disabled, a sandbox and context
isolation. Native IPC is limited to the configured main-frame origin. Other HTTPS
links and account providers open in the operating system browser. Microsoft uses
a one-use, short-lived server handoff bound to the existing PIN session; the
browser never receives the desktop PIN cookie or a Company session token. Camera,
microphone, display sharing and notifications require permission. While a window is
connected to an e-server, the client also publishes its own camera to that server as a
live user feed: it asks once per connection in its own dialog, reports the answer to the
server (`pending` before the question is put, then granted / denied / granted-no-device per
channel), and sends JPEG frames over the server's documented publish socket for as long as
the window stays connected - recording stops when it leaves. There is no on-screen
indicator and no stop control: the camera's own LED is the awareness. Each installation
identifies itself with a device id generated once and kept under its own config directory,
so two machines of one person are two devices on the dashboard. The camera is opened by
this client and never by the server, and the permission surface stays the app's own
(`client:media-ask`), never a page's. Files use native
save dialogs and normal web uploads/drag-and-drop. Window state, single-instance
handling, tray entry, installer shortcuts and `e-server://connect?server=...` links
are supported. Deep links ask before changing an existing connection.

Client state is per OS user and per server origin. Sign-in persistence requires an
OS-backed secure keyring; when it is unavailable, the session stays in memory.
This protects credentials without borrowing an existing browser's login data.

The public installer control in `site/downloads.js` and `site/downloads.css` is
vendored into e-server and easter.company. Keep the four installer filenames and
both update-manifest names synchronized with the release workflow. Publish a
normal `client-v<package version>` tag, never a prerelease, so `/releases/latest`
and the download buttons resolve to the same version.

Company-first sign-in, account isolation, tray controls and the HTTPS address correction
are described in [docs/COMPANY_LOGIN.md](docs/COMPANY_LOGIN.md).

After 30 minutes without interaction, e-server locks the connected window. Its PIN pad
opens over the current view. Advancing video keeps the session active, including muted
video. Music playback alone allows the window to lock, and the lock screen offers play and
pause for the current Music track. Unlocking keeps the current server and account.
