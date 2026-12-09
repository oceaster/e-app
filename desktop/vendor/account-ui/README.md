# Shared corporate account UI

These files are copied verbatim from `/root/easter-co-smp.github.io/site/`.
`easter.company/site/account-corporate.mjs` imports these same launcher components.
The existing launcher account client remains unchanged for the sign-in transport;
this snapshot includes the newer client needed by the shared settings panel.

Keep upstream files unchanged. Desktop adaptation belongs in `setup-account.mjs`
and `account-actions.cjs`. `SHA256SUMS` and the account UI test guard the snapshot.
Update the snapshot and its checksums together when syncing upstream.

The corporate host's pill styles remain in `../launcher/site/account-control.css`.
