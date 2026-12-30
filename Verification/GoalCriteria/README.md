# Goal checks

Open **Delegate** and expand **Goal checks** to review the [draft](draft.png). In Autonomous mode, select **Review goal checks** before sending. After delegation, choose **Goal checks** on the original Director request to inspect the [saved outcomes](saved.png).

## What the fixture verified

The Edge fixture runs the production view and engine with a scripted local app-server and disposable SQLite profile. It submits a goal with an attachment, records two passes and one inconclusive result, then restarts the engine. Changing the movement requirement leaves connectivity and graphics passed and resets movement to unknown. The revised report receives the current requirements. Ordinary Ask uses a single turn. Redrafting preserves the full prohibition in “do not add files and remove permissions.”

The [turn log](turns.jsonl) contains scripted requests. The four-client scenario tests record handling only. No game clients, live agents or hosted searches ran. The owner assesses each check manually. Saving an outcome does not trigger work or change completion policy.

## Reproduce locally

Use Windows, Node.js 24 or later, the installed project dependencies and Edge. Make `playwright-core` available to Node for browser tests. The full test suite also needs PowerShell 7.

```powershell
npm run bundle
npm test
node Verification/GoalCriteria/interface.cjs
node ui-smoke.cjs
node verify-source.mjs
```

On 30 December 2026 the integrated test run passed 195 tests, including eight goal tests, four [benchmark](../OutcomeBenchmark/README.md) scoring tests and twelve [permission](../ScopedResearch/evidence.md) checks. Both Edge workflows passed. The isolated source verifier reran the 179 application tests, built the Windows application with no warnings or errors and passed 22 desktop checks. These counts overlap. The [earlier focused run](results.txt) predates the additional drafting regression.
