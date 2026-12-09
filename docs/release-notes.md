A consistent account experience across the website, e-app and e-server.

My Profile, Linked Accounts, User Settings, verified emails and sign-in/signup now share one modal frame, typography, fields, buttons, spacing and theme tokens. Headers and close controls stay visible while longer content scrolls, with shared footer treatment for actions and feedback. Narrow windows stack forms cleanly.

The sign-in page and modal use the same compact provider choices, direct sign-in form and password-recovery disclosure. Profile settings are grouped into clear sections, provider connections have explicit status labels, and the Vim switch retains its corrected geometry and animation.

The canonical components live in the launcher website. The corporate website imports them directly; packaged app/server copies are generated through an explicit sync manifest and recorded hashes. Host styles no longer repaint their own versions of the account controls.

Visually reviewed in dark/light desktop and mobile layouts. Automated tests skipped as requested; packaging, required-asset checks and checksums remain enabled. Authenticated external-provider and email writes were not exercised.
