# Shared corporate account UI

These files are copied verbatim from `/root/easter-co-smp.github.io/site/`.
`easter.company/site/account-corporate.mjs` imports these same launcher components.
`profile.cjs` is copied from the same checkout’s `desktop/profile.cjs`; it resolves
provider picture URLs to bounded PNG data in the main process before publication.
The existing launcher account client remains unchanged for the sign-in transport;
this snapshot includes the newer client needed by the shared settings panel.

Keep upstream files unchanged. Desktop adaptation belongs in `setup-account.mjs`
and `account-actions.cjs`. `SHA256SUMS` and the account UI test guard the snapshot.
Regenerate this snapshot, its legacy consumers and hashes from the canonical source:

```sh
node scripts/sync-account-ui.cjs --source /path/to/launcher --corporate /path/to/corporate
```

Add `--server /path/to/e-server` to synchronize the server's packaged account assets
in the same operation. The script copies an explicit manifest; adapters and secrets
are never copied. The web corporate header imports the canonical modules directly.

`account-control.css` owns all shared frames and controls. `createAccountFrame` in
`company-auth.mjs` builds the header, close control, scrolling body and optional footer
used by authentication, profile and settings. `account/account.css` imports that sheet
and owns only the standalone page layout. Host styles supply tokens and header layout.

The corporate host's pill styles remain in `../launcher/site/account-control.css`.
