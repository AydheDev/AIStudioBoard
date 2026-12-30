# Studio Board

Studio Board is a Windows desktop dashboard for Codex projects, agent assignments, chats and tests.

[Download the Windows x64 online installer](https://github.com/AydheDev/AIStudioBoard/releases/latest/download/StudioBoard-Online-Setup.exe) · [Offline installer](https://github.com/AydheDev/AIStudioBoard/releases/latest/download/StudioBoard-Setup.exe) · [Guide](Guide.md)

## 0.8.3

Use [Goal checks](Guide.md#goal-checks) to review requirements and expected evidence before delegating. Record each outcome on the original Director request. Changing one check resets its outcome while preserving the others. These manual records leave approvals and permissions unchanged.

## 0.8.2

Studio Board sends your full message separately from its local instructions. It retrieves project notes and team reports on demand. Mention Guesthouse or VMs when you need guest controls. See [Message context](Guide.md#message-context).

## 0.8.1

Use **Manage projects** in the sidebar to [archive and restore projects](Guide.md#archive-and-restore-projects). Archiving hides a project on this PC and keeps its files, conversations and settings.

## 0.8.0

Autonomous teams can share a checkout for independent outputs, recover interrupted sessions and verify delegated goals. The Guesthouse adapter distinguishes worker sign-in, relay availability and game state. See [Sustained work](Guide.md#sustained-work) for limits and acceptance tests.

## 0.7.0

Use **Project settings → Agent access** to give the whole project team autonomous Codex sessions. This grants unrestricted Windows account file and network access. **Check runtime** verifies the local CLI without sending a model turn. See [Agent access](Guide.md#agent-access) for scope, revocation and troubleshooting. The installer links above point to the published release.

## 0.6.20

- Select **Recover & delegate** to bring a stalled Director message into team review. Studio Board checks whether Desktop started the request and preserves your brief, guidance and files. Review permissions and select **Delegate to team** when ready.
- Reopen a closed review with **Review saved goal**. A queued message in another chat no longer blocks the composer. See [Recover a Director message](Guide.md#recover-a-director-message) for details.

## 0.6.19

- In **Settings**, each Full access project can separately allow branch creation, selected-file commits and normal pushes to a confirmed GitHub origin. A saved username avoids interactive account selection.
- In **Tests**, bind a dedicated Guesthouse pair for observations or approved input. The PublicOrder procedure adds guest worker and private server checks and a four-client assignment. Review live results separately from the automated checks.
- Existing projects keep their permissions. See the [setup guide](Guide.md) before enabling new capabilities. The download links above follow the stable channel.

**Live test status** — Four FiveM Enhanced clients connected across two VMs, and all four graphics menus showed Minimum. The movement check was inconclusive because the route was obstructed and the observer lacked a clear view. The four-client setup required multiple assignments.

## Install

1. If Studio Board is running, finish active work and choose **Exit** from its system tray menu.
2. Run **StudioBoard-Online-Setup.exe** on each PC. You can reuse the same small file. It downloads the latest stable installer from GitHub and verifies it before opening setup. For offline installation, use **StudioBoard-Setup.exe**. Setup includes .NET and Node.js. Starting with 0.6.6, setup also includes a fallback Codex CLI. Windows may show an unknown publisher warning. You can compare the setup SHA-256 with the [release notes](https://github.com/AydheDev/AIStudioBoard/releases).
3. Open Studio Board from the Start menu or desktop. Make sure WebView2 is installed and sign in to the Codex CLI on each machine. Install Git for Windows to connect repositories.

## Updates

From 0.6.5 onward each fresh launch checks GitHub for a newer stable release, verifies the signed manifest and executable, then updates and restarts. An offline PC can keep using the installed copy. Check **Settings** for the result. Project files, chat history and device pairing stay on each PC.

See the [guide](Guide.md#startup-updates) for recovery, building from source and publishing updates.
