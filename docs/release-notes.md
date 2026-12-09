The account button now uses the same shared menu and dialogs as easter.company. The dropdown stays within the window, including narrow layouts. My Profile, Linked Accounts and Settings open inside the app, with account changes handled by the authenticated desktop bridge.

Profile pictures use an uploaded image first, then the linked Minecraft skin head with its hat overlay, then the fallback tile. The connected account control also resolves its avatar on its first paint.

The account flow has been refactored into focused UI and account-action adapters, with upstream component parity checks to prevent drift.

This production release skips CI tests at the operator’s explicit request. Packaging, required-asset checks and checksums remain enabled.

e-server desktop client for Windows 10+ (x64), Ubuntu, Arch Linux and Linux AppImage (x86_64). Windows installers are unsigned; verify the source repository and SHA256SUMS before running. Linux AppImage may require FUSE 2.
