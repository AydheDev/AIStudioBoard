# Studio Board

Studio Board is a Windows desktop dashboard for Codex projects, agent assignments, chats and tests.

[Download the Windows x64 installer](https://github.com/AydheDev/AIStudioBoard/releases/latest/download/StudioBoard-Setup.exe) · [Releases](https://github.com/AydheDev/AIStudioBoard/releases) · [Guide](Guide.md)

## Install

1. If Studio Board is running, finish active work and choose **Exit** from its system tray menu.
2. Run **StudioBoard-Setup.exe** once on each PC. It installs for the current Windows user and includes .NET, Node.js and its own fallback Codex CLI. Windows may show an unknown publisher warning. You can compare the setup SHA-256 with the release notes.
3. Open Studio Board from the Start menu or desktop. Make sure WebView2 is installed and sign in to the Codex CLI on each machine. Install Git for Windows to connect repositories.

## Updates

From 0.6.5 onward each fresh launch checks GitHub for a newer stable release, verifies the signed manifest and executable, then updates and restarts. An offline PC can keep using the installed copy. Check **Settings** for the result. Project files, chat history and device pairing stay on each PC.

See the [guide](Guide.md#startup-updates) for recovery, building from source and publishing updates.
