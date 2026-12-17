# Studio Board 0.4.0 for Windows x64

Open **Studio Board.exe** to see local Codex activity. Windows needs the .NET 10 Desktop Runtime, Microsoft Edge WebView2, Node.js 24 or newer and a signed-in Codex CLI. Use Git for Windows for connected projects. This is an unsigned local build. No separate MCP registration is required.

## Try a team in two minutes

1. Select **QA Playground → New goal**. Leave **Delegate a goal** selected. The playground works from a written brief.
2. Paste the example below. Set **Max specialists** to 2. To review the team first, expand **Model and autonomy** and choose **Approve team plan**.
3. Press **Start**. The Director writes the brief, then the project manager chooses roles and dependencies. Watch **Network**. Open **Inbox** for any plan awaiting approval. Select a card to see the model, effort, activity, response and linked assignments. Use **MCP** to check handoffs and receipts.
4. The manager collects the results. The Director returns for a final review. Check the answer before choosing **Accept goal** in **Inbox**. Accepting stores the result in project memory. Rejecting preserves the history.

> Use two specialists. The first calculates when an effect starting at second 11 and lasting 4 seconds expires. The second must use the first specialist’s result to calculate when the effect is available again after an 8-second cooldown. Report both seconds.

Expected answers are **15** and **23**. A successful two-specialist goal uses six Codex turns in four saved chats. **Tests → Test MCP handoff** runs a separate two-turn exercise that checks four timing boundaries automatically.

## Talk to the team

- In the Director panel, check the selected project. **Ask** uses one turn with recent project work and approved notes. It resumes the latest successful Director question when available. **Delegate** opens the goal form. To ask for one role directly, use **New goal → Single specialist**.
- **Open in ChatGPT** requests the local Codex thread in the desktop app. A compatible desktop handler and access to that saved chat are required. Use **Continue chat** to resume a finished Studio Board thread from its task. Finish a turn in one app before sending another in the same chat.
- Studio Board shows recent visible text for observed local chats. It does not import their complete transcripts or turn outside chats into managed assignments. Older ephemeral work may lack a chat link or model information.
- The manager plans independent tasks in parallel and numbers dependencies in order. Agents exchange project-scoped MCP messages through the local database. A required handoff needs a receipt before the receiving task can complete. The project bridge is software, with no extra model turn. **Hand off** routes finished work within the project. **Share excerpt** lets you edit and approve text for another project's memory.

## Control work

- Use **Settings → Scope** for studio or project defaults. Initial limits are two concurrent turns, three specialists per goal, ten minutes per turn and a high reasoning ceiling. The manager estimates task complexity. The runner selects from the installed Codex catalogue. You can override model and reasoning when starting work or through **Overrides** on a paused or pending task. Check the displayed turn limit before starting. Each turn uses your Codex allowance.
- **Approve team plan** waits before launching specialists. **Semi-autonomous** is the default. It and **Autonomous** currently dispatch validated plans automatically. Both require final goal approval. Autonomous file integration is pending.
- **Pause** interrupts the current turn. **Resume** starts another attempt and can consume more allowance. A changed Git commit pauses affected work. **Cancel** stops unfinished children. Queued assignments can resume on relaunch. Use the tray and sign-in toggles under studio settings for background operation. From the tray, choose **Exit** to quit.
- **Kanban** follows execution until you drag a card. Use **Reset column** to restore automatic placement. Edit column names in studio settings. **History** retains managed jobs. **Search** matches words in local tasks, notes, messages and recent sessions.

## Connect a project and run tests

Choose **Add project** and select a local Git root with at least one commit. Earlier projects with no folder still accept briefs. To attach a repository, select the project and open **Settings → Repository and tests → Connect Git repository**.

1. In project settings, enter a trusted executable and arguments as a JSON array, for example `["node","--test"]` for a Node project. Use an executable on PATH or a full path to an EXE. Shell commands and batch files are unsupported.
2. Choose **reserved** to hold queued checks, **request** to require **Run once**, **available** to start when free, or **scheduled** to allow starts on selected local days and hours. An overnight window belongs to its starting day. Leave the app running. A window controls start times. Running tests can finish later.
3. Save, open **Tests** and choose **Queue test**. One local test runs at a time across the studio. The launcher checks the clean working tree, commit and executable selection. It leaves branches in place. Ordinary failures can retry once by default. One-off approvals cover a single attempt. **Ask a tester** opens an editable draft for a specialist. Redact logs before sending.

**Trust boundary.** Codex turns request the read-only sandbox. A configured test program runs with your Windows permissions and can modify files or contact services. Use trusted repositories and commands, keep other writers out during a test and review any changes. The queue checks Git state before and after execution. It cannot lock out external tools or detect every change to ignored files. The app does not create sparse worktrees, merge code or roll back edits.

## Protect project knowledge

**Memory → New note** saves an approved rule. **Backups** can restore missing records, create snapshots and export a plain JSON copy for safekeeping. To recover on a fresh device, create a project with the same name and use **Import JSON**. Only import trusted notes. Future prompts can include the latest ten notes within a shared 7,000-character budget and the last successful response from the same role. Note exports exclude chat history and settings.

Local records are in `%LOCALAPPDATA%\StudioBoard\desktop\studio.db` and snapshots in the adjoining `knowledge` folder. The default is 12 snapshots per project. Job history has no automatic expiry. Keep secrets out of titles, test logs, messages and briefs. Codex can process prompts and relevant project files through your signed-in account. Local storage is separate from Codex session storage. The board's project checks do not provide operating-system isolation. Do not sync a live database.

## Find and organise work

1. Select **All projects → Live tasks → Active** to see work in progress. **All** includes activity from the past 24 hours. **Unassigned** collects tasks waiting for a project.
2. Choose **Add project**. Name it and select its Git root. The board assigns local sessions by their working folder, favouring the closest matching project. A matching Studio Board chat title can also suggest a project when the folder does not match.
3. Click **Unassigned** or the project button on a task, choose its destination and select **Save**. You can also choose **Create a new project** right there. A manual assignment sticks to the session on this PC, including future turns in the same chat.
4. Choose **Group by → Project** or **Device**, or sort by **Latest activity**. Click a project in the sidebar to filter the list.

Moving a task only changes where it appears on this PC. It keeps its existing working folder, project files and MCP access. Handoffs and the MCP messages view stay with the project that started the task. To give a team a different folder, start a new task in the intended project.

## Connect another Windows PC

Sharing is off until you set it up. If you have no private folder that already syncs between your computers, use the local board for now.

1. On each PC, check for Windows x64, .NET 10 Desktop Runtime, Microsoft Edge WebView2, Node.js 24 or newer and the signed-in Codex CLI. The same Codex account alone does not pair computers. Copy the Windows ZIP to the other PC, extract it locally and run **Studio Board.exe**. Keep your databases and app data separate.
2. Create a dedicated, private folder in a service you already use to sync files, such as OneDrive. Check that the folder is available locally on both PCs. The drive letters and parent folders can differ.
3. On the first PC choose **Devices → Set up first PC**, enter a nickname, select the synced folder and click **Create code and share**.
4. On the second PC choose **Devices → Join with a code**, give it a different name, select the same synced folder, enter the full code and click **Join and share**. Keep the code private and outside the synced folder. Use **Devices → Show pairing code** to retrieve it again.
5. Leave both apps open. Choose **Live tasks → Group by → Device**. Start a regular Codex task on the second PC. Check that its title appears under that device on the first PC. Allow at least two update cycles plus the time your provider takes to sync files.

**What travels between PCs** — Encrypted reports contain a device nickname, pseudonymous IDs, task titles, team or client, status, activity category and times. Titles can be sensitive. Progress text, command contents, file paths, briefs, results, project assignments and MCP messages are excluded as separate fields. Everyone with both the code and the folder can read and publish reports. Only pair trusted PCs. Each PC stores its settings and key under Windows account protection in `%LOCALAPPDATA%\StudioBoard\desktop\pairing.bin`.

**Timing and privacy** — A paired app writes an AES-256-GCM encrypted snapshot roughly every 15 seconds. It includes tasks observed active since pairing or opening the app, and can retain their final status for an hour after last observed active. An offline PC's last snapshot may still be on disk. Devices with reports older than seven days disappear from the list. **Devices → Disconnect this PC** stops sharing here and attempts to remove this PC’s report. Old versions can remain in sync history. If a code is compromised, disconnect the group on each PC and set up a new code and folder.

**Troubleshooting** — Check both clocks, the folder, write permissions, pairing code and sync status. Look for encrypted `.sbd` files in the selected folder. If the local monitor reports a problem, check `node --version`, `codex --version` and `codex login status` in PowerShell. Restart Studio Board after installing missing dependencies.

## Understand activity

- Local monitoring checks the Codex CLI app-server about every five seconds. The app uses saved session events to estimate whether an outside turn is running. It can show the latest visible assistant progress message on the originating PC. Each row represents a session or Studio Board task. A process with no visible task may have no row.
- **Stale** means a session has gone quiet for about three minutes or monitoring failed. A long operation may still be running. **Offline** means the last report from another PC is over 90 seconds old. **Unknown** means the available events do not establish the state.
- The monitor sees up to 1,000 recent saved sessions per PC in the current Codex profile. Unpaired devices, cloud-only work, another Windows account, external ephemeral sessions and activity absent from saved events may be missing. A very short turn can fall between checks. The app can observe outside sessions but cannot control them.

## Verification and source

The 17 December 2026 test used four real Codex chats in an isolated board database. The two specialists passed a dependency through MCP and calculated 15 and 23. The manager and Director resumed their respective threads. The test harness accepted the result after checking the approval state. These chats may appear under QA Playground in Live tasks.

The packaged app detected an active desktop chat, model, effort and current update and retained existing projects. All 32 Node checks and six Windows checks passed. Two simulated devices exchanged encrypted reports locally. Pairing across physical PCs, a real game test suite and round-trip editing in the ChatGPT desktop UI remain unverified.

Rebuild from the separate **Source** folder with the .NET 10 SDK. In PowerShell run `npm ci`, `npm run build`, `npm test` and `dotnet run --project Verification/Verify.csproj -c Release`. Output is under **publish**. The release was built with Node.js 26 and tested with Codex CLI 0.166.0.
