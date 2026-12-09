Fix custom profile pictures in the e-server selection view. Account pictures stored as provider URLs are now resolved to bounded PNG images in the main process before the public account document is sent to the interface. This applies to restored sessions, new sign-ins and profile changes, keeping the custom picture ahead of the Minecraft skin fallback without loosening the window’s content security policy.

Tests skipped as requested. Packaging, required-asset checks and checksums remain enabled.

e-server desktop client for Windows 10+ (x64), Ubuntu, Arch Linux and Linux AppImage (x86_64).
