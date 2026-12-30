# SB-01 local outcome benchmark

The 30 December 2026 validation passed **36 of 36 automated attempts**. All 12 cases passed on their first attempt and on both independent repetitions. The suite matched 126 output and state checks, rejected all 36 synthetic scoring controls, and passed all four scoring tests. [Per-attempt results](results.json)

The code under test is frozen at `3bc8ccc2582b059f579607bb18c01857ab4e6df2`. The runner copies that commit’s root Studio modules byte for byte from Git blobs into a disposable directory and records their hashes. Each attempt uses a fresh process, an empty CLI lookup path, separate home and temporary directories, and a private Studio database. Node restricts filesystem writes to the attempt profile and denies networking. Frozen engine and MCP processes also run with subprocess creation disabled. The runner cleans up the private sources and profiles after use.

## Rerun

From the repository root, use Node.js 26 or newer with `git` on the shell path and the repository dependencies already installed. The recorded run used Node.js 26.13.0 on Windows x64 and the dependency versions pinned by the baseline.

```powershell
node --test Verification/OutcomeBenchmark/scoring.test.mjs
node Verification/OutcomeBenchmark/run.mjs
```

The default run writes `.runs/latest.json` in this directory. Use `node Verification/OutcomeBenchmark/run.mjs --output=results.json` to refresh the recorded results deliberately. The runner exits nonzero on a failed check or scoring control. The fixture manifest supplies fixed inputs, access, expected outputs and state, and a counterfactual for each case. [Fixture manifest](fixtures.json)

## Per-case results

| Case | Scenario and coverage | Passes | First pass | Median wall ms | Median worker CPU ms |
| --- | --- | ---: | --- | ---: | ---: |
| D01 | Diagnose a dependency wait after an approval condition changes | 3/3 | Pass | 235 | 187 |
| D02 | Refuse a changed network permission before sending a turn | 3/3 | Pass | 239 | 203 |
| D03 | Distinguish scoped project context from a denied read through MCP | 3/3 | Pass | 881 | 280 |
| L01 | Deliver one collected manager report through the engine and reopen it | 3/3 | Pass | 2,593 | 249 |
| L02 | Transfer a completed dependency’s handoff through MCP with one receipt | 3/3 | Pass | 1,407 | 280 |
| L03 | Suppress a duplicate request while accepting changed attachment content | 3/3 | Pass | 323 | 281 |
| R01 | Recover an unsent task and hold an unacknowledged submission at startup | 3/3 | Pass | 950 | 281 |
| R02 | Restore an unsent legacy goal draft with its guidance and attachment | 3/3 | Pass | 978 | 281 |
| R03 | Forward one valid owner answer to the same saved worker | 3/3 | Pass | 891 | 281 |
| J01 | Accept only the current approval and persist one local approval record | 3/3 | Pass | 618 | 219 |
| J02 | Record a blocked verdict against a success claim contradicted by a file | 3/3 | Pass | 555 | 266 |
| J03 | Decide whether reserved outputs permit workers to share a checkout | 3/3 | Pass | 230 | 219 |

The JSON records each attempt’s expected and observed values, failure causes, timings, corrections, scripted owner actions, approvals, usage, and case limitations. Wall time covers the worker process. Worker CPU excludes engine and MCP subprocess CPU. The final run required zero corrections or retries. R03 sent one current scripted answer per repeat and J01 sent one current scripted approval per repeat. Both also sent two stale or repeated requests per repeat.

During benchmark bring-up, J01 initially expected an acknowledgement for a repeated approval. All three repetitions exposed the mismatch. The baseline rejects that action after completion and persists one approval record. The fixture now checks both the rejection and the persisted effect. A provenance audit also detected Windows line-ending conversion in Git archive output. The final run reads raw Git blobs to preserve the commit’s exact bytes.

## Evidence and scope

- **Automated.** Frozen Studio behavior ran through local engine messages, local Studio MCP, SQLite and application functions. J02 independently read the fixture artifact before recording a blocked verdict. Baseline Studio applied its collection and recovery-evidence gates.
- **Synthetic.** Requests, seeded database histories, handoffs, owner answers and approvals were scripted. D02 used an inert app-server peer and the model identifier `sb01-inert` to check Studio’s permission handshake and outgoing request. Counterfactuals tested whether the scorer would detect false success, duplicate effects and stale conditions.
- **Live.** Live agent, owner, guest and outside-service runs were all zero. Agent outcome quality, live first-pass success, correction count, owner effort, approval burden, active agent time and provider usage or cost for a live run are **unknown** and still outstanding.

The assignment supplied the accepted SB-01 scope. Studio had no separate research handoff attached to this assignment.
