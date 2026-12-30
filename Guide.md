# Studio Board 0.8.3 for Windows x64

## Message context

Your message goes first, in full. Studio sends short, turn-specific rules separately for local work. Recent reports and notes are available through project_context on demand. Chat-only work has no access to those records. A direct Desktop message uses the existing chat's permissions. Existing chat history stays intact.

For guest work, explicitly mention Guesthouse, VMs or virtual machines in the assignment. The project must also have the required grants. Ordinary assignments omit guest controls even on linked projects.

## Goal checks

When delegating a goal, expand **Goal checks** in the assignment form to review the draft requirements, constraints and expected evidence. In Autonomous mode, choose **Review goal checks** beside the composer before sending. You can send directly to use the draft as written. Ordinary **Ask** messages skip this step.

In the Director conversation, open **Goal checks** on the original request to record each outcome manually. For example, you can mark connectivity and graphics as passed while movement remains inconclusive. Editing the movement requirement or its expected evidence resets just that outcome to unknown. Saved changes apply to future turns. They do not restart work, change permissions or approve a result.

## Archive and restore projects

Choose **Manage projects** below **Add project** in the sidebar. Select **Archive** to hide an old project, or **Restore** to bring it back. You can also select **Archive** on its Project settings card. The sidebar count shows how many projects are archived on this PC.

Archiving hides the project from the sidebar, project menus, search, and combined views. It preserves its files, history, assignments, settings and permissions. Ongoing work continues. Pause or cancel work separately if needed. Restore the project to see its updates and start new assignments. Archiving a project does not change which individual chats you archived.

## Sustained work

Choose **Autonomous** in **Project settings → Agent access** on a trusted project. Use **Delegate** to run a managed team. The manager names each specialist's output files or directories. Independent workers with disjoint paths can run together up to the existing project and global limits. An empty output list reserves no writes. Missing or conflicting paths reserve the whole checkout. Output reservations coordinate the team, and the shell remains unrestricted. Shared builds, asset imports, Git operations and global changes should run exclusively. Keep VM input with one specialist per guest.

The minutes setting controls how often Studio checks a quiet autonomous turn. Active operations can exceed that duration. Other modes and the test queue retain their time limits. An unexpected engine exit triggers up to three restarts in five minutes. Reconnection before dispatch retries up to four times per phase. A missing handoff, unavailable context or interrupted turn can use up to two continuation turns per phase, billed like other Codex turns. A persistently busy chat can move to a linked conversation. The original stays in history. A deliberate pause or exit, an unanswered owner question, a still-running previous process or an uncertain submission stays held for review. Check for partial writes and outstanding external actions before resuming.

The manager collects results and records verification evidence. Unresolved checks stay in Review. A failed specialist requires documented fixes and fresh verification before the manager can close the goal. The evidence is agent-reported. Check the actual build, tests and VM observations before shipping.

The **PublicOrder** profile supports **run_test Relay** on an existing local game server with the worker, private server, and automation grants. It checks the pinned local helper, the two assigned guests and existing network rules. It reuses an active relay. Allow time for both workers to report. Network reachability, process counts and actual game spawns are separate observations. No game launches are needed for a network check. Guest input now includes arrow keys, right-click, sprint, crouch, reload, map, inventory, pause, tab and number keys 1–4.

### Developer verification

Run `npm run build` and `node verify-source.mjs` from the checkout. Live tests use Codex allowance and isolated profiles. `node Verification/workflow-live.mjs` tests a temporary scoring module, two simultaneous workers, a dependent long-running QA step, both configured Guesthouse test VMs and a verified report. Pass the path to a separate isolated test installation to exercise the embedded engine. `node Verification/restart-live.mjs` interrupts only its own test process tree after a checkpoint and verifies the same assignment and chat resume without repeating the write.

## Agent access

Open **Project settings → Agent access** or use the shield beside Send. **Autonomous** runs new local Director, manager and specialist turns under your Windows account. Codex uses `danger-full-access` and `never` approval for the CLI, thread and turn. Agents can write outside the project, run commands and use the network. Use this only for trusted work. The working folder sets the starting directory, not a security boundary. Studio's Git tool settings do not restrict an unrestricted shell.

Agents keep the existing roster, chat IDs and handoffs. Successful plans proceed automatically. A successful manager report closes the goal. Missing evidence, failed dependencies and blocking questions remain visible. Desktop delivery still uses the other app's permissions. The external assignment API defaults to read-only unless implementation is requested. QA Playground keeps its isolated test rules.

Use **Check runtime** to test the selected CLI in an isolated profile without sending a model turn. The last session line reports the actual sandbox accepted for a previous turn. Each new or resumed local session verifies its permissions before sending a prompt. A machine policy can still reject access. Agents can check their own mode with `agent_access`.

If the folder changed or the saved authorization became invalid, review the folder and enable the mode again. Disabling it stops unfinished autonomous work and restores prior access settings. It does not undo file changes. Send a new message in the existing chat to use changed permissions. Earlier tasks retain their original scope. The local automation files live beside the profile database. Keep them private.

## Recover a Director message

Choose **Delegate** for new team work. **Desktop** queues a message for another app and can leave it pending until that app picks it up.

If a Director message is queued, select **Recover & delegate** beside the composer or on the message. Select **Check and recover** to check for an existing turn and withdraw only the matching queued entry. If Studio Board is still retrying a local chat lock, choose **Save and review** instead. A previously withdrawn message can also be recovered from its original chat. If a delivery check times out, look under **Needs your attention**. A lost connection does not authorize another submission.

Review the brief, guidance, attachments, project permissions and specialist limit, then select **Delegate to team**. Closing the review leaves the original available under **Review saved goal**. If Desktop already started the request, Studio Board leaves that turn alone.

## Project Git permissions

Open **Settings → Git permissions** on a Full access project. Grant branch creation and switching, commits of selected files and pushes independently. These options work on any linked local Git project with a first commit. A commit includes only the named files and preserves unrelated staged work. If a new file fails to commit, check git status for an intent-to-add entry. Confirm the current HTTPS GitHub origin before enabling push. Start a fresh Full access Director or specialist turn and explicitly request the Git operation. The host checks the project, assignment, saved grant, local branch and expected HEAD again before running Git.

Push uses the Windows account’s existing noninteractive Git credential helper. The username defaults to the repository owner. Choose the saved GitHub username with write access for an organisation or another owner, or clear it to use Git's default. Never enter a password or token. Repo write access on GitHub and branch protection still apply. An embedded password, a second push URL, a changed origin, a different checkout, a stale commit, a force push or a branch deletion cannot be authorized through these tools. A permission to push does not grant general shell networking or permission to publish releases.

## Guesthouse in 0.6.19

The desktop engine uses the local Guesthouse **ruxn-mcp.exe** client. The agent sends fixed operations through Studio MCP. It has no direct Guesthouse pipe, arbitrary command, clipboard, host input, or remote desktop interface. Normal repository and shell permissions continue to apply. A linked project can have one dedicated pair. Chat-only turns have no guest tools.

1. In Guesthouse, enable local MCP separately on the two Windows test VMs. Keep personal information off their desktops and close viewer windows. A viewer reserves control for you, even when minimised.
2. Open **Tests → Connect Guesthouse VMs** in the project. Choose the machines, approved procedure and client limit. **Observation only** grants no application launch or guest input. **Guest controls** permits fixed guest gestures for any linked project. Optionally pin the same approved app in the same position on both dedicated guest taskbars and select Windows + 1 through 9. Ask an agent to use the pinned procedure to open or focus it and inspect the result. Keep the pinned order fixed. PublicOrder worker jobs, game counts and its relay checks apply only to its own profile. **PublicOrder** also supports the reviewed local worker kit and its launchers. Check only the permissions you want. Existing 0.6.18 bindings keep their machine choices and require a fresh opt-in for new automation.
3. For GTAV_PublicOrder select the existing pair in numerical order and a four-client limit. Enable agent tools, observation, automated input, worker integration and private relay access. The optional enrolled sign-in helper requires a matching local binary and a recognizable Rockstar login. It is never given a password by Studio. Leave the saved session enabled. Power control is independent and allows only start and graceful stop. Save and start a **new assignment**.
4. Click **Run four-client test** under Tests. This uses the project's current autonomous mode when enabled, otherwise a read-only goal. The request goes through the Director, manager and a single QA specialist. It consumes Codex turns and honours the project's assignment approval settings. Alternatively, ask the Director to verify both guest workers, use Join PublicOrder on both guests, wait for two server spawns, then launch one additional Enhanced client per guest serially through F8 → Debug. Require current server slots, separate window observations, a movement comparison and release of both controls. Preserve existing graphics. An optional Cfx link is unnecessary. At a private verification challenge, stop that guest. Never provide credentials in a prompt.
5. **Stop control** immediately revokes the project grant and cancels pending requests. Reopen settings and save to resume. Closing the application or ending the assignment releases its leases. Disconnect removes the binding. Already dispatched guest input or worker jobs cannot be recalled. Automatic recovery may recheck discovery once. It never repeats a launch or an input.

### Boundaries and evidence

Use Windows 10/11 with local Windows OCR language support and Guesthouse installed under Program Files. The adapter needs the trusted PublicOrder AgentPair kit and PowerShell 7.5 or newer. The kit locator lives under the current user's LocalAppData. Studio checks the reviewed scripts and guest helper hashes before use. Changed components require a new review. The private server must already be running. The reviewed Relay action can reconnect the private link. No firewall rule, network configuration, Windows access policy or sandbox is changed. Guest applications retain their own existing network permissions. General internet use and publishing from coding agents are separate from guest grants.

Open **Tests → Recent guest evidence** to inspect each operation. A recorded operation means the host received a result. It does not establish gameplay. Report implemented, simulated, live verified, inconclusive, blocked and failed outcomes separately. Check server and guest observations together. Worker activity cannot establish Rockstar login, process counts cannot identify game windows, and a simulation cannot show live players. Inspect each client's own graphics menu before claiming minimum settings.

The local evidence directory stores approved guest frames and metadata for the configured period. Guest frames are sent to the requesting assignment. The kit receives only the recent game frames selected for paired observation. Copies in chats and the private kit have separate lifetimes. Local OCR is a precaution and can miss private text. Use dedicated test accounts only. Never use these controls to work with secrets or elevation dialogs.

The assignment tools are **guesthouse_list_vms**, **guesthouse_get_status**, **guesthouse_start_vm**, **guesthouse_stop_vm**, **guesthouse_get_view**, **guesthouse_action**, **guesthouse_launch_client**, **guesthouse_client_status**, **guesthouse_agent_status**, **guesthouse_run_test**, **guesthouse_test_results** and **guesthouse_release_control**. Each request is checked against its project, session, grant, assignment and guest lease. Results and frame references are scoped to the requesting job.

### Verification and recovery

After building, use Build-Installer.ps1 with **-IsolatedTest** and a fresh temporary install directory. Run **node Verification/guest-live.mjs INSTALL PROJECT discovery** and repeat with **recheck** and the printed profile ID to verify restart. Only **live** enables interaction with the designated test pair. The live run requires human review of the current slot count, observations, worker replies and desktop counters. The verification entry point is for isolated setup only. It starts the packaged engine without opening a dashboard or loading the normal profile.

To disable guest automation, stop control and disconnect the project. To roll back the app, exit Studio Board, back up the local StudioBoard desktop profile, uninstall the application and install the previous verified version. Setup refuses an in-place downgrade. Skip the newer update on launch while investigating. Do not remove the profile.

## VM testing on Windows

In **Tests → Set up tests & VMs → Repository and tests → VM testing**, enter the full path to a trusted local PowerShell 7 host script. Studio looks for stable PowerShell 7 installations, including **7.7**, under Program Files and the per-user Programs folder, then checks PATH for pwsh.exe. The script supplies your guest connection and test logic. This optional script runner is separate from the native Guesthouse controls above.

Configure arguments to match your script. These lists are examples for an adapter with positional arguments. No switch names are assumed.

| Field | Example | Behaviour |
| --- | --- | --- |
| Worker check | `[["check","guest A"],["check","guest B"]]` | Each invocation must succeed. Use a single list if the script checks both guests at once. |
| Simulation | `["simulate"]` | Optional. The script must implement a dry run. Studio calls this action only when you select Simulate dispatch. |
| Live test | `["run"]` | Optional. The script must run the test, wait for completion and return a nonzero exit code on blocked or failed tests. |

Studio passes each list as literal arguments after **pwsh -NoLogo -NoProfile -NonInteractive -File**. The current directory and STUDIO_TEST_ROOT point at the checkout or candidate worktree. STUDIO_TEST_REVISION is the exact Git commit and STUDIO_TEST_ID identifies the queue entry. The adapter must ensure each guest actually tests that revision. Arguments and test output can be saved in local history. Keep credentials outside the configuration and logs.

Start with **Check workers**, then **Simulate dispatch**. A successful check or simulation says nothing about live game availability. If the VM reports a desktop access denial, investigate the guest session before trying a live launch. Studio does not change guest permissions or start FiveM on its own.

**Queue live VM test** runs the checks and then the live action. With automatic VM testing enabled, regular project and candidate tests must pass first, followed by all worker checks and the live action. Use this option only with a runner that reports final results. Test scheduling, approval and workspace checks still apply. VM jobs are never retried automatically. Inspect remote state before repeating a cancelled, interrupted or failed dispatch.

## 0.6.17 • Agent controls

Open an agent in Network, Inbox or the Director’s attention list. **Model & reasoning** under the project name lets you choose a model and a supported effort. Select **Automatic** and **Default** to return to automatic allocation. These choices apply to this assignment. During a run the current turn finishes unchanged and the selection applies to the next Studio turn or reply from that panel. ChatGPT manages its own settings for shared turns.

For supervised delegation, open **Review plan** and change each specialist independently before **Approve plan**. An agent waiting for individual permission has **Approve & start**. If a candidate needs tests, **Approve & run tests** authorizes the configured test on this PC. **Review & approve merge** opens the patch before you confirm the exact commit. **Accept goal** accepts the final report.

On a completed specialist assignment, **Accept result** records the result as usable. Use **Rate result** to change feedback or add corrections. The team can continue automatically. This feedback never approves file changes, skips tests or clears a failed assignment.

## 0.6.16 • Learning from specialist work

Open **Project settings → Model learning** to compare model and effort combinations by task focus, complexity, access and shared dependencies. Older plans without a focus use the specialist role. Each project keeps its own observations locally. Studio looks at the most recent 1,000 finished specialist jobs, using up to 20 measured assignments per combination. It sums active turn time and separates uncached input, cached input and output. Queueing, approval and test waits do not count toward model time. Missing, interrupted and mixed-model measurements are skipped. Older single-turn jobs use the turn and test or completion timestamps.

Completed work is presumed usable. A failed candidate test counts against the assignment. Unrelated failures, cancelled jobs and unresolved reviews without a failed test are left out by default. Open **Task details & settings → Rate result** to mark the outcome, exclude unrelated blockers or add correction rounds performed elsewhere. Revision turns already contribute to reported usage and corrections. A correction requested from a manager is not automatically attributed to every specialist. Time and tokens spent outside Studio are unknown.

**Economical** compares compatible current Sol and Astra choices. It keeps the normal allocation until both choices have at least three samples and the alternative has three usable results. A switch requires a lower median and at least 15% lower total cost per usable result, including unusable runs, with no worse success or correction rate and no more than 25% extra time per usable result. A baseline with zero usable results can be replaced by a proven option. Explicit choices, coordinators, Ask and other budgets keep their existing rules. Switching off learning leaves measurements available for review.

By default, input, cached input and output receive relative weights of 1, 0.1 and 4. These estimates are not billed prices. In **Configure**, enter model rates per million tokens in consistent units to revalue past work. Studio never compares priced estimates to weighted counts. Optional model comparisons use an alternative at the same effort for occasional routine or standard implementation assignments. They start after three baseline runs and stop after three trials or a correction or unusable result. Each assignment runs once. No synthetic model calls are made.

## 0.6.15 • Reasoning by assignment

Economical (2/5) reserves High on the current Astra for the Director and project manager when available. The manager describes the work and dependencies. Studio checks those recommendations against the budget and available models on each new assignment.

| Work | Preferred setting on Economical |
| --- | --- |
| Routine checks or mechanical edits | Sol Low |
| Scoped implementation or standard verification | Sol Medium |
| Difficult work within one component | Sol High |
| Difficult work combining several handoffs or supporting several other tasks | Astra Medium |
| Complex design or diagnosis with a specific risk | Astra Medium |

The manager can suggest a lower effort within the task’s range. Studio respects explicit overrides and uses supported alternatives when a model or effort is unavailable. Review the allocation before starting a supervised plan or open **Task details & settings** to see the reason for an assignment. The token breakdown separates uncached input, cached input and output. Routing estimates the work involved. It does not predict billing or guarantee savings. Existing assignments keep their saved settings.

## 0.6.14 • Pasted messages and attachment context

Oversized pastes in a draft append to one Markdown document in order, separated by a blank line. Short pastes still go in the message box. Studio also combines compatible pasted sections from the same assignment for history, downloads and subsequent agent reads. Original records and ongoing reads stay intact. Different notes, different assignments and the 20 MB file limit keep documents separate. Markdown files you select yourself always remain independent.

Choose **Add context** beside any attachment to explain how the team should use it. Choose **Edit context** to change the note or clear it and save. Each note can contain up to 2,000 characters. Notes travel with their files through review, retries and delegation and appear in the conversation. Downloading a file leaves its contents unchanged.

## 0.6.13 • Goal routing and guidance

Type **/goal** at the start of a Director message or task reply to open team review. Check access, brief, attachments and team budget before selecting **Delegate to team**. Review uses your current Director settings. A text instruction alone cannot grant edit access.

For a saved command from 0.6.12, select **Review saved goal** in the Director panel. The review includes the unsent brief, notes and files. Closing review leaves it saved. Only unstarted, local requests in the same Director chat are eligible. Previously sent or uncertain turns stay in history.

**Save note** keeps guidance locally while another app holds a chat. **Send via Desktop** on eligible read-only requests sends the original message and notes together using Desktop permissions. Follow delivery status in the conversation. Project edits remain under Studio Board control.

## 0.6.12 • The Director and your team

- **Ask** continues the Director thread. A confirmed writer lock before sending waits and retries automatically, up to once a minute. Retry now or cancel from the conversation. If delivery is uncertain, inspect the chat before resending. Old stopped requests stay in history and are never replayed automatically.
- **Delegate** sends the approved brief to your persistent project manager. Once the main Director is established, the manager can work even if Desktop has that chat open. The board delivers the report for your approval and includes recent team status on the Director's next project turn. Internal plans, decisions and reports live on the board. They don't generate extra user messages in Desktop.
- **Desktop** queues a message in the saved conversation using Desktop's own model, tools and permissions. The owning client must process the queue. Open that chat in Desktop if a reply stays queued. This does not change your Studio Board permissions. Use Ask or Delegate to enforce local project settings. Chat only stays local.
- Open **Needs your attention** under the Director to see the requesting agent and the blocker. Answer & resume returns your response to that agent on the original assignment. A stopped task accepts a read-only follow-up on the same thread. It keeps the previous worktree separate. Use Review decision for approvals.
- Switching windows leaves work running. Keep Studio Board running in the tray for background work. Exiting the process pauses active work.

## 0.6.11 • Message attachments

Select the paperclip, paste a screenshot or drop files onto the message box. UTF-8 text, source code, logs, Markdown, CSV, JSON and PNG, JPEG, GIF and WebP images are supported. Attach up to 20 files totalling 20 MB per message. Select a file chip to save a copy or use × to remove it before sending.

The message box holds 5,000 characters. Pasting more than the remaining space automatically attaches the entire paste as a Markdown file. Your existing draft stays intact. A file can be sent by itself. This also works in agent replies, steering, goal briefs and revision requests.

Attachments are saved in the local Studio Board database with the assignment. They are sent to the selected model or made available through the read_attachment tool, including to the delegated team for that assignment. Chat only can use the files you attach. Attaching a file does not grant access to its folder. Large documents may require multiple reads. If a locked desktop chat cannot accept a large attachment, retry in Studio Board when the chat is available.


## 0.6.10 • Persistent project team

**Ask** and **Delegate** share one Director conversation per project. On upgrade the latest saved, unarchived Ask chat is preferred, followed by the most recent saved Director goal. Existing separate chats stay in History. **New chat** explicitly replaces the main Director. The manager and returning specialists resume their own project conversations. A manager adding a new role to an existing team must state the missing capability. Each goal still has separate assignments, dependencies, permissions, model choices and reviews.

A confirmed context limit starts a successor with a short recap of recent completed work. If a tool might have run, check the assignment before continuing. A lock, timeout or high cumulative token usage does not replace the conversation. A chat preserves what it has already seen when you narrow access. Use New chat if you need a clean Director context.

### Director permissions and review

Use the permissions button opposite Send. Ask and Delegate use the Director chat’s saved selection, including after a restart or automatic context rollover. You can select **Use as main Director** on an older saved Director conversation. The team inherits the current request’s access. Changing the slider alone never grants editing rights.

**Review risky changes** uses the configured Git worktree and tests. Routine changes merge after checks. Review is required for sensitive files, deletes, binaries, common configuration or data changes, flagged commands, revisions, more than 8 files, more than 250 changed lines, more than 60 removed lines or patches over 30,000 characters. These are heuristics. Small changes can still have significant effects. Only use trusted test commands, as tests run before merge review. **Full access** edits the working folder directly and asks the model to stop for dangerous actions, without an enforced review gate. The underlying grant remains bound to this project folder. A different saved Director with limited access keeps its own selection.

**Needs your attention** indicates a stopped assignment. **Awaiting your approval** requires a decision. When Git reports whitespace or conflict markers, inspect the reported lines in the saved worktree, correct the issue and choose **Retry Git check**. This retries validation without rerunning the agent and holds the merge for review.

### Project autonomy

Open **Project settings** after **Tests**. The autonomy slider saves immediately and applies to new Ask and Delegate requests for that project. Active assignments keep the settings they started with. This is independent of the reasoning budget and file permissions.

| Level | When the team asks |
| --- | --- |
| 1 · Supervised | Review the team plan before specialists start and clarify uncertain requirements. |
| 2 · Consultative | Confirm major design decisions. |
| 3 · Balanced | Ask about ambiguity that materially changes the result. |
| 4 · Independent | Choose reversible defaults and ask about high-impact decisions that cannot wait. |
| 5 · Blockers only | Finish available work and ask only when there is no safe way forward. |

Levels 4 and 5 hide suggested questions. All levels respect required approvals and final goal review.

## 0.6.9 • Full access for one project

Choose **Full access** from the permissions button opposite Send. It stays enabled for this project on this PC across chats and restarts until you select another access level. The amber button indicates that Ask and delegated specialists can change files directly and run local commands in the project. No sparse checkout, test configuration or merge confirmation is needed. Network access stays off. Studio Board does not relay these requests to ChatGPT.

Use this only in a trusted project. Direct edits can overwrite work, and stopping a task does not undo earlier edits. Changing access stops unfinished Full access tasks. Team plan supervision and final report review are separate from write permissions.

## 0.6.8 • Composer and guided setup

Use the permissions button at the lower left of the Director composer to choose Chat only, Read files or Edit with approval. If editing is unavailable, select Edit with approval to open setup. Choose a local Git repository with a commit and a checked-out branch. Review the detected branch and specify editable folders. Use @root for top-level files and add folders such as scripts and scenes as needed. Save to select editing for this request. The draft remains in the composer.

The basic Git check looks for whitespace errors and conflict markers on a candidate commit. It does not run a build, a game or any project tests. Keep a configured project test command when available. The board still requires approval before merging.

Open the model button next to Send to choose an Ask model and move its reasoning slider. Delegate uses the same button for the five-step team budget.

## 0.6.7 • Request controls

**Ask** and **New chat** let you choose a Codex model, a supported reasoning level and access. **Chat only** keeps the conversation history, omits project notes and assignments, disables shell and project tools, and turns off ChatGPT fallback. Start a new chat for an empty history. **Read files** allows project inspection and read-only assignments. **Edit with approval** lets the Director propose edits in a separate Git worktree. Tests run as your Windows user. The main checkout only changes once you approve the tested diff. Chat only and Edit with approval keep the request local. If you allow ChatGPT fallback, a relayed turn uses ChatGPT’s own permissions, model and reasoning.

**Delegate** has its own five-step slider. The manager chooses models and reasoning for specialists within the request preference. Choose **Chat only** for a team working just from the brief and its own handoffs, **Read files** for analysis, or **Edit with approval** for code changes. To permit implementation, connect a Git repository, configure the branch, folders and tests in project Settings, then choose worktree edits for a goal or milestone. Review access again before starting. Every change made in this mode requires approval, including intermediate work. A new project can name folders that have yet to be created. Use @root for top-level files.

Set separate Ask and Delegate defaults under Settings. Steering an active turn keeps its existing settings.

## 0.6.6 • Conversations and approvals

Drag the Director divider to resize the board. Expand chat with the arrows and use Escape to restore your split. Ask continues the saved Director thread. New chat starts a new main conversation. On a confirmed lock, eligible Read files replies can use ChatGPT’s settings and permissions. Clear **Use ChatGPT if locked** to keep the next message local. Recent ChatGPT replies refresh on focus and about every five seconds. Only one writer can run at a time. Check an uncertain delivery in the original conversation before retrying.

The five reasoning settings range from Save tokens through Balanced to Max reasoning. Choose a project default or change a single request. Automatic lets the manager propose a model and effort. Studio applies the selected budget and task dependencies. The endpoints prioritize the lightest available option or the default model’s highest supported effort. These preferences do not enforce a token quota or change ChatGPT’s settings on relayed turns.

Network shows one card per team member. Open History to inspect previous assignments. Teams flow down from Director to manager and specialists. Dashed arrows show dependencies. Select a waiting card to see what must happen next.

**Request changes** returns a plan, report or tested candidate for revision. A report revision leaves specialist work and project permissions unchanged. Code revisions stay on the isolated branch, require a new passing test and return for approval.

On each Windows x64 PC, exit Studio Board from the system tray and run [StudioBoard-Online-Setup.exe](https://github.com/AydheDev/AIStudioBoard/releases/latest/download/StudioBoard-Online-Setup.exe). This reusable file checks the latest stable GitHub release, verifies the signed setup metadata, downloads the matching installer and checks its hash and file version before starting it. For offline installation, download [StudioBoard-Setup.exe](https://github.com/AydheDev/AIStudioBoard/releases/latest/download/StudioBoard-Setup.exe) in advance.

Setup installs the app under `%LOCALAPPDATA%\Programs\Studio Board`, adds Start menu and desktop shortcuts, and includes .NET 10 and Node.js. It keeps your existing projects, sessions and preferences. Use the new shortcut going forward. The installer has no Windows Authenticode certificate, so Windows may show an unknown publisher warning.

Setup installs a private copy of Codex CLI under `runtime\codex` on each installation. Existing CLI installations remain available. If a new PC needs sign-in, run `& "$env:LOCALAPPDATA\Programs\Studio Board\runtime\codex\bin\codex.exe" login` in PowerShell. Microsoft Edge WebView2 is required. Use Git for Windows for connected projects. No separate MCP registration is required. To uninstall, exit Studio Board and use Windows **Settings → Apps → Installed apps**. Local project data remains on this PC.

## Create agents from ChatGPT or the Director

Ask “List the existing Studio Board specialists for AC Evo Career. Create only the missing roles from our plan using the Studio Board API.” Check the project and specify whether new agents should implement changes. Default assignments are read-only.

The Studio Board plugin exposes `studio_board_list_projects`, `studio_board_list_agents` and `studio_board_create_agents` to ChatGPT. A Director in Ask mode has the same tools for its own project. A specialist has no creation tool. If the integration is missing, restart ChatGPT to reload its tools. Never automate the desktop to create agents.

The API returns real assignment IDs. Use a stable key for each task. An identical retry returns the existing ID. A different request cannot reuse that key. Each batch must fit the project cap. The live Board scheduler runs eligible assignments under its existing concurrency limit. Supervised assignments wait in **Inbox** until you select **Approve and start**. Project Git restrictions, test settings and approval gates also apply to API-created work.

## Continue a conversation

Director and task chats display Markdown in **Latest in ChatGPT** replies, including tables, headings, lists and code blocks. Wide tables scroll horizontally within the reply. Live task cards still show short previews. Links and images remain inert.

- Choose **Ask** for a Director question. When a Director turn is running in Studio Board, **Steer** adds guidance to that turn. **New chat** replaces the main Director conversation. To direct a specific agent, open its task. For a waiting team, **Queue** saves guidance until its next turn. A pending approval still needs a decision.
- Select a suggested reply or type its first words and press Tab. Edit the draft before sending. Suggestions never send messages or approve changes. Open **Task details & settings** for reasoning, token counts, related tasks and Git information.
- For a failed Director question, select **Edit and retry**. Review the draft. For replies to an existing saved chat, check **Use ChatGPT if locked** before sending. If the chat is available, Studio Board resumes it. If another app holds it open, the reply is queued in that exact Codex thread. Without the check mark the message stays on the board if locked. A failed resume never starts a separate conversation.
- Queued messages use the receiving app’s model, tools and permissions. Director messages include a short routing note with the project ID and instructions to manage agents only through the Studio Board tools. Direct assignment requests can use the plugin. Testing, merges and approvals remain under Studio Board control. If you already sent the same request in ChatGPT, do not resend it. Use **Recover & delegate** in Studio Board to check a stalled Director request before delegating. **Withdraw from queue** removes a message only while it remains queued. Steer active ChatGPT turns in ChatGPT.
- Studio Board matches the reply by message ID and continues checking after a restart. It preserves the saved thread with its usual context limits. The board itself shows recent activity and the replies it tracks. It does not mirror every message from the other app.
- **Archive** hides a finished or failed assignment locally. **Hide** is available on finished external sessions. Use **History → Archived → Restore** to bring one back. Chat history, Git branches and worktrees are preserved.

## Ask an agent to implement something

1. Choose a Git-connected project and open **Settings → Repository and tests**. Enable implementation. Enter the currently checked-out local branch and comma-separated tracked folders such as `src, Tests`. Use `@root` for files at the root. Enter a trusted test command and choose availability. Use **request** for manual starts or **available** for automatic starts.
2. Select **New goal → Single specialist**. Name a role and choose **Implement task** for a change that does not finish a goal or milestone. Describe the required behaviour. Use **Complete goal** or **Complete milestone** for finishing work. Each of these waits for approval to merge.
3. For a team, choose **Delegate a goal**. The manager labels each step as analysis, intermediate work or completion. The board always holds the last implementation step of a delegated goal or milestone for review. Open **Network** to follow progress, **Tests** to inspect the exact commit being tested and **Inbox** to review a diff and approve a merge. Accepting the Director's final report is a separate action.
4. The board serialises writers in a checkout. Changes land only on the configured local branch. No push or remote repository is required. A rejected or unsuccessful candidate stays on its task branch for inspection. The inspector shows the folder and branch. Review retained worktrees with `git worktree list`. Keep any wanted edits before removing one.

**How changes are isolated.** Agents use Studio MCP to list and read project files. Only an implementation specialist gets the editor. It creates or replaces UTF-8 text in the allowed scope in a Git sparse worktree under `%USERPROFILE%\\.codex\\worktrees`. Git includes parent files in cone mode. The editor still enforces scope, rejects links, hidden paths and selected sensitive files, and limits files to 2 MB. No binary asset editing or file deletion through MCP. An empty diff goes to review.

**Merge conditions.** The board creates one local commit, checks scope and whitespace, and queues tests on that commit. Fast-forward requires the same target branch and starting commit, a clean checkout and candidate, unchanged permissions and a matching passed check. Supervised work and sensitive changes such as release scripts or package metadata also need approval. Successful integration releases clean worktrees with no ignored output. A scheduled agent may wait for its test window. If another task moved the target, review or restart on the new base. The board does not force-merge, reset or stash user work.

**Test coverage.** Default tests use the sparse checkout. Include the required test and source directories or enable **Expand to a full checkout for tests**. Expansion materialises the remaining tracked files in the candidate and can require considerable disk space. It does not copy ignored build products. Project test commands run with the Windows user's privileges, including any code they load from the candidate. Only enable this for projects and commands you trust. The Studio Board project uses its primary checkout's verification script, which stages its small desktop sources under the ignored obj folder, reuses installed dependencies, runs the Node tests, builds .NET and runs Windows checks.

## Try a team in two minutes

1. Select **QA Playground → New goal**. Leave **Delegate a goal** selected. The playground works from a written brief.
2. Paste the example below. Set **Max specialists** to 2. To review the team first, select **Supervised** on the project autonomy slider.
3. Press **Start**. The Director writes the brief, then the project manager chooses roles and dependencies. Watch **Network**. Open **Inbox** for any plan awaiting approval. Select a card to see the model, effort, activity, response and linked assignments. Use **MCP** to check handoffs and receipts.
4. The manager collects the results. The Director returns for a final review. Check the answer before choosing **Accept goal** in **Inbox**. Accepting stores the result in project memory. Rejecting preserves the history.

> Use two specialists. The first calculates when an effect starting at second 11 and lasting 4 seconds expires. The second must use the first specialist’s result to calculate when the effect is available again after an 8-second cooldown. Report both seconds.

Expected answers are **15** and **23**. A successful two-specialist goal uses six Codex turns in four saved chats. **Tests → Test MCP handoff** runs a separate two-turn exercise that checks four timing boundaries automatically.

## Explore the Network

**Fit** keeps each team in reporting order as the window changes size. Hover over a card or reach it with Tab to see its full title and highlight its connections. Select it to inspect the work. Use **Expand** for the whole window and **Esc** to return. **+**, **−** and **Ctrl + mouse wheel** adjust card size. When a project is too large to fit legibly, scroll vertically or drag the background. Open **Other sessions** below the project to see activity outside the team.

## Talk to the team

- In the Director panel, check the selected project. **Ask** uses one turn with recent project work and approved notes. It resumes the latest saved Director conversation when available. **Delegate** opens the goal form. To ask for one role directly, use **New goal → Single specialist**.
- **Open in ChatGPT** requests the local Codex thread in the desktop app. A compatible desktop handler and access to that saved chat are required. Use the reply field on a finished task for a follow-up. Board-run replies are read-only. Checking the ChatGPT option allows the other app to handle the message under its own settings.
- Studio Board shows recent visible text for observed local chats. It does not import their complete transcripts or turn outside chats into managed assignments. Older ephemeral work may lack a chat link or model information.
- The manager plans independent tasks in parallel and numbers dependencies in order. Agents exchange project-scoped MCP messages through the local database. A required handoff needs a receipt before the receiving task can complete. The project bridge is software, with no extra model turn. **Hand off** routes finished work within the project. **Share excerpt** lets you edit and approve text for another project's memory.

## Control work

- Use **Settings → Scope** for studio or project defaults. Initial limits are two concurrent turns, three specialists per goal, ten minutes per turn and Balanced reasoning. The manager estimates task complexity. The runner selects from the installed Codex catalogue. You can override model and reasoning when starting work or through **Overrides** on a paused or pending task. Check the displayed turn limit before starting. Each turn uses your Codex allowance.
- **Supervised** waits before launching specialists. **Balanced** is the default. Levels 2–5 dispatch validated plans automatically. All levels require final goal approval. Eligible intermediate changes integrate after tests.
- **Reasoning** applies to one submission. In-progress steering keeps the active turn’s model. Task details report input, cached input and output. A parent totals its team. Older records can lack this breakdown. Token counts are not a bill.
- **Pause** interrupts the current turn. **Resume** starts another attempt and can consume more allowance. A changed Git commit pauses affected work. **Cancel** stops unfinished children. Queued assignments can resume on relaunch. Use the tray and sign-in toggles under studio settings for background operation. From the tray, choose **Exit** to quit.
- **Kanban** follows execution until you drag a card. Use **Reset column** to restore automatic placement. Edit column names in studio settings. **History** retains managed jobs. **Search** matches words in local tasks, notes, messages and recent sessions.

## Connect a project and run tests

Choose **Add project** and select a local Git root with at least one commit. Earlier projects with no folder still accept briefs. To attach a repository, select the project and open **Settings → Repository and tests → Connect Git repository**.

1. In project settings, enter a trusted executable and arguments as a JSON array, for example `["node","--test"]` for a Node project. Use an executable on PATH or a full path to an EXE. Shell commands and batch files are unsupported.
2. Choose **reserved** to hold queued checks, **request** to require **Run once**, **available** to start when free, or **scheduled** to allow starts on selected local days and hours. An overnight window belongs to its starting day. Leave the app running. A window controls start times. Running tests can finish later.
3. Save, open **Tests** and choose **Queue test**. One local test runs at a time across the studio. The launcher checks the clean working tree, commit and executable selection. It leaves branches in place. Ordinary failures can retry once by default. One-off approvals cover a single attempt. **Ask a tester** opens an editable draft for a specialist. Redact logs before sending.

**Trust boundary.** Shell commands stay read-only. The Studio MCP editor writes to the approved worktree. A configured test program runs with your Windows permissions and can modify files or contact services. Use trusted repositories and commands, keep other writers out during a test and review any changes. The queue checks Git state before and after execution. It cannot lock out external tools or detect every change to ignored files. Manual queue entries target the current project checkout. Candidate tests target their isolated branch.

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

1. Run the installer and sign in to Codex on each PC. Device pairing is optional and independent of updates. Keep your databases and app data separate.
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

## Startup updates

Starting with 0.6.5, each fresh launch checks the [latest stable GitHub release](https://github.com/AydheDev/AIStudioBoard/releases/latest). No GitHub login, pairing or shared folder is necessary. Opening a window while the app is running in the tray brings back that instance. To check again, choose **Exit** in the tray and reopen the app. **Settings** shows the startup result.

Only a newer release signed by the Studio Board release key can install. The app checks the manifest signature, download hash and Windows file version. Updates replace **Studio Board.exe** in place, retain **Studio Board.exe.previous** and restart. The updater leaves projects and settings alone. Offline, a previously verified newer local release can still install. Otherwise, the current copy opens. **Skip this time** cancels a slow check. Use `--skip-update` to bypass one startup check. Rerun the latest installer when you need to refresh the included Node.js runtime, shortcuts or guide.

### Publishing an update

A push to main alone does not distribute an update. Use the signing PC, PowerShell 7 and a clean checkout. Increment the three-part version, verify the build and push the release commit. The private key stays in Windows CNG under `StudioBoard.Release.v1`. Keep it off GitHub.

1. Run `npm ci`, `node verify-source.mjs` and `npm run build`.
2. Run `./Build-Installer.ps1 -MakeNSIS 'C:\path\to\makensis.exe'` with NSIS 3, the Windows x64 .NET 10 SDK and a signed Node.js x64 installation. This retrieves the matching Node license and builds **publish/StudioBoard-Setup.exe**.
3. Run `./Publish-Release.ps1 -Executable './publish/Studio Board.exe' -StageOnly './publish/assets'` to sign the app and prepare **stable.json** and **StudioBoard-win-x64.exe**. Verify against the previous build with `dotnet run --project Verification/Verify.csproj -c Release -- --upgrade ./publish/assets/stable.json ./publish/assets/StudioBoard-win-x64.exe 'path/to/previous/Studio Board.exe'`.
4. Use `./Publish-GitHub.ps1` with an authenticated GitHub CLI. It runs `./Build-OnlineSetup.ps1` to compile the online installer and sign the offline installer metadata, then publishes both installers, **setup.sig**, the signed app manifest and the update executable. Keep the asset names stable so older installers continue to work. The tag must match the app version, for example `v0.6.5`. Run `dotnet run --project Verification/Verify.csproj -c Release -- --published './publish/Studio Board.exe'` to check the public app download. Running the online installer with `--verify-only` checks the public setup download without installing anything and returns exit code 0 on success.
5. To also update older copies on the signing PC, run `./Publish-Release.ps1 -Executable './publish/Studio Board.exe'`. Other PCs on 0.6.4 or earlier need the installer once.

## Verification and source

An isolated live Codex specialist used MCP to edit a source file while a separate folder stayed outside the sparse checkout. The target retained its old contents before testing. The board rejected missing and mismatched checks and a dirty destination, then passed a real test, fast-forwarded the target and released the worktree. Earlier testing confirmed two specialists, a manager and a Director exchanged results over six Codex turns.

Rebuild from the separate **Source** folder with the .NET 10 SDK. In PowerShell run `npm ci`, `npm run build`, `npm test` and `dotnet run --project Verification/Verify.csproj -c Release`. Output is under **publish**. To verify the app's own checkout run `node verify-source.mjs` after installing dependencies. Testing used Node.js 26 and Codex CLI 0.166.0 on Windows x64. Physical cross-PC operation and game-specific test suites were not tested.
