# Launcher contracts and theme snapshots

Authentication, PKCE, provider brokerage and OS-keyring contracts are reused from
Easter Co. SMP's desktop launcher. The identity transport stays in the main process;
the renderer receives public account data through the isolated preload.

Shared account UI is authored in the launcher website's `site/` directory. The
active packaged components live in `../account-ui/`; see its README for the source
contract and synchronization command. `account/`, `theme/`, and `site/` here retain
the generated theme and header snapshots used by the desktop host and parity gates.

Do not hand-edit copies. `scripts/sync-account-ui.cjs` refreshes the explicit UI
manifest, rebases the corporate header's asset URL, and regenerates hashes.
`VENDORED.sha256` records these snapshots; the account gates compare them with the
canonical source when that checkout is available. Host adaptations belong in the
app's own files, and shared appearance belongs in the canonical account stylesheet.
