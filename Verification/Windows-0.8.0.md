# Studio Board 0.8.0 on Windows x64

Local acceptance on 21 December 2026. This build uses the existing Projects, Director, Network, Tests, and Settings views.

## What changed and why

| Observed behavior in 0.7.0 | Change in 0.8.0 |
| --- | --- |
| All direct writers in one checkout blocked one another, even for independent work. | A manager can reserve separate files and directories for sibling tasks. The scheduler tests overlap, dependency order, role ownership and the existing turn limits. Unspecified writes stay exclusive. |
| A fixed timer stopped healthy commands. | The timer checks recent events and polls the turn owner when quiet. Two failed health checks trigger recovery. |
| The engine paused all interrupted work. A busy writer could hold an assignment indefinitely. | A saved dispatch boundary, turn ID, runner process and assignment history distinguish resumable work from uncertain delivery. The worker can recover its chat or continue in a linked one. The Windows host restarts a failed engine with bounded delays. |
| A manager could mark a goal complete after collecting replies without stating what passed. | The manager must record a verification result. Failed work requires a recovery explanation. Incomplete evidence triggers bounded follow-ups. |
| The deployed plugin used an earlier assignment API. The four-client shortcut forced read-only work. | The plugin now understands project grants. The test shortcut uses the existing autonomous grant if enabled. Git tool setup recognizes that grant. External requests that specify read access retain their restriction. |
| A missing relay looked like a guest sign-in problem. | Worker and server tools return separate evidence. Authorized PublicOrder teams can request a checked relay reconnection through the existing test tool. |

Design references included [Friday's task reviews](https://github.com/splashxmoon/friday-code/blob/v0.4.21/src/agent-mesh.ts), [Kandev's launch recovery](https://github.com/kdlbs/kandev/blob/main/apps/backend/internal/orchestrator/launch_retry.go), [Kandev's delivery recovery](https://github.com/kdlbs/kandev/blob/main/apps/backend/internal/orchestrator/session_delivery_recovery.go), and [Codex Monitor's thread queue](https://github.com/Dimillian/CodexMonitor/blob/main/src/features/threads/hooks/useQueuedSend.ts). Studio Board continues to use its own queue, Codex app-server sessions and Guesthouse bridge.

## Verification

- The staged source check passed 164 tests and the .NET build returned zero errors and warnings. The release verifier exercised update integrity and offline behavior.
- The isolated permission probe passed for all five configured project folders and the bundled fallback CLI.
- The plugin passed six tests. The installed server also passed the separate `plugin-integration.mjs` fixture, including autonomous grant recognition and lab isolation.
- `restart-live.mjs` interrupted the isolated engine and its process tree immediately after a checkpoint. A new engine resumed the same assignment and thread. The first marker appeared once and the completion marker appeared after recovery.
- The Guesthouse adapter captured two observations on each VM, moved each guest pointer without clicking, then obtained fresh frames. No credentials or host input were used.
- Both workers were signed in. The existing game server was loaded but its private relay was offline. The checked helper started the link. A second call reused it. Both workers reported fresh service reachability. A separate Network dispatch through the packaged engine returned positive results for both guests and released both leases. No live players were connected during the check.
- A first timing audit correctly stopped for review because the manager could not see worker intervals. The final executable now reports acknowledged start and completion times in collect_work. The 210-second rerun passed. Physics and Config overlapped for 17,932 ms. QA consumed both handoffs, exceeded a one-minute window with a 67.4-second silent operation, executed Node and obtained 42. The manager independently checked all three files and recomputed the result. The heartbeat, VM status calls, releases, recorded verification and automatic goal closure all passed. The tested executable, published build and installed executable had the same SHA-256.
- Installation registered version 0.8.0 under the current Windows account. Both shortcuts resolve to the installed application. The installed executable and guide matched the build byte for byte.

## Limits

The output list coordinates cooperating agents. It cannot contain an unrestricted shell. Autonomous persists per project and can be revoked under Agent access. A host grant does not supply an administrator token, override machine policy, sign in to a game, or grant access to an unpaired guest. Owner questions, unclear submissions and intentional pauses remain visible. Applications already holding an older plugin process load the replacement when they restart.

The scoring fixture exercises executable code and a simulated build delay. No multiplayer game launch, four-client spawn, movement, frame-rate measurement, or game-specific release acceptance is claimed.

## SHA-256

| File | Digest |
| --- | --- |
| Studio Board.exe | `A61E9789F44A601B8F0B5DF2C741075D6E453A5FE7B6F65BA283F4E1276DA869` |
| StudioBoard-Setup.exe | `4F9C5F688EF3E663C466DCCD25E5F9BB4E704790DB7AFDB7BA2E4DD188692910` |
| Plugin server.cjs | `B2B080C8719C45AC348C0F4F84F369095D9C75C60EEFDCD0265F96B7A0FC1001` |
