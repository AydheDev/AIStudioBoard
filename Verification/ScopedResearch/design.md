# SB-05 · Scoped research permissions

**Milestone 1 · Ready for design review. Future live lookup validation is pending design review.**

An owner should be able to authorize a hosted lookup for one local request while keeping shell networking off, project files read-only, and goal acceptance with the owner. Today Studio requests live search only with its broadest host grant. The installed protocol describes a separate search setting, but Studio cannot currently verify this narrower combination end to end. The proposed mode must stay unavailable until it can.

## Permission matrix

**Observed** describes the local Studio code path. Search and shell network columns describe the requested configuration. The current verifier proves only part of it. **Proposed** describes a separate opt-in path. **Unsupported** means that the scoped guarantee cannot currently be offered. [Source trace and runtime evidence](evidence.md)

| Path | Hosted search | Shell network | Reads | Writes | Approvals | Initiative | Goal completion |
|---|---|---|---|---|---|---|---|
| Observed · Chat only | Disabled | Off, shell features disabled | Conversation and explicit attachments, scratch cwd | No project edits | CLI never prompts | Project setting | Owner review |
| Observed · Read files | Disabled | Off | Studio project reader when linked, read-only shell subject to runtime/OS read access | No project edits | CLI never prompts | Project setting | Owner review |
| Observed · Edit with approval / milestone | Disabled | Off in agent shell | Project or sparse worktree | Eligible role edits through Studio in approved scope. Board handles Git and tests | CLI never prompts. Owner gate on explicit edit or milestone, exact candidate check required | Project setting | Owner review |
| Observed · Review risky changes | Disabled | Off in agent shell | Project or sparse worktree | Same scoped edit path | CLI never prompts. Eligible routine candidates can merge after checks. Risky candidates require review | Project setting affects merge gate | Owner review |
| Observed · Full project grant, no runtime ID | Disabled | Off in agent shell | Local reads under runtime/OS, cwd set from grant | Direct workspace write for Ask, custom and worker roles. Other phases use read-only shell | CLI never prompts. Separate grants govern hosted privileged operations such as Git push | Project setting | Owner review |
| Observed · Autonomous grant pinned by runtime ID | Live | Host networking | Files available to the OS account | Host writes across roles, including outside project | CLI never prompts. Owner confirms project automation | Forced to Blockers only | Eligible verified and collected goal report completes automatically |
| Proposed · Scoped research, one owner request | Explicit disabled or live | Off, no general shell tool | Allowlisted Studio project reader and explicit attachments | No project, worktree, Git, or delegated writes | Owner confirms search once before dispatch, CLI never prompts | Preserve existing project initiative | Existing read workflow, owner review for goals |
| Unsupported · Scoped mode on the inspected Studio path | Effective hosted mode unverified | No verified inventory excluding alternate egress | Shell read-only alone supplies no project-only read boundary | Write-root attestation incomplete for workspace modes | Hard query/domain caps unproven | No implicit promotion | No submit or auto-complete |

The completion column concerns accepting a **goal**. A successful ordinary Ask or specialist reply can already finish its own job. Plan approval, candidate approval, per-command prompts and final goal acceptance are different events. The read-only promise applies to project files. Studio still records conversation, status and evidence. A model connection and hosted search can use the service even with shell networking disabled. Board-run tests, separately granted VM/Git tools and a Desktop-owned thread have their own authority.

## Proposed request and project ceiling

First release assumption for review: offer scoped research on an explicitly selected, local, linked-project request. Treat search permission as single-use for one logical turn. Project consent sets a ceiling. A full or autonomous project grant, previous request, prompt text, agent assignment, downloaded page, or project note cannot select this mode or authorize search. Preserve legacy handling for saved jobs with no scoped-request discriminator. New requests still use today's defaults until the owner explicitly chooses scoped research.

| Input | Trusted source and effect |
|---|---|
| Request | A new versioned request variant, e.g. `scopedResearchV1`, with owner-selected `hostedSearch = disabled / live` and a unique request ID. Absent search choice on this variant resolves to disabled. Reject unknown variants, extra authority-bearing fields and mixed delivery modes. No `full`, `runtimeId`, edit delivery, sharing, fallback, child assignment or publishing. |
| Project ceiling | Bind project ID, canonical linked folder and a revision of its permission decision. Proposed default allows disabled only. Owner may permit requests to select live. Keep current project/global concurrency, cap and scheduling gates. A project cap cannot confer a search entitlement. Check archive state and project identity again at dispatch. |
| Administrative ceiling | Read resolved managed requirements, including permitted search modes, sandbox, approval policy, profiles, Windows implementation and relevant feature/network restrictions. Distinguish a successful response with no additional requirements from a failed, incomplete or unsupported read. Every applicable requirement must be satisfied. Never infer permission from the absence of a local file. |
| Scope and data | Broker file reads through the project's checked reader and explicit attachment IDs. Bind paths to the canonical root and reject protected names, traversal and linked escapes. Disable general file/shell/image-path tools, edit/worktree APIs, agent creation, alternate MCP servers, browser, VM, Git and relay operations. Inspect the actual tool surface, including native tools. Expose only approved reads, hosted search if selected, and minimal local status tools. |
| Query limits | Live enables a hosted service to receive queries. The preview must disclose that a model with project context could include that context in a query. If a project requires exact query text, domain enforcement, an operation count or an egress restriction the adapter cannot guarantee before use, return unsupported. Do not present a prompt, observed query counter, or schema field as an enforceable limit. |
| Binding | Owner confirmation produces a request-specific receipt containing request/project IDs, canonical root, project/grant revisions, exact approved vector, binary identity, expiry and thread binding. For a fresh request reserve an unbound thread slot and bind the returned ID once before submission. Keep the receipt in job state in a future implementation. Do not write user/global Codex configuration or update remembered chat access. |

Only disabled and live are proposed for this milestone's product contract. `cached` and `indexed` are visible runtime enum values. They require their own reviewed semantics before Studio offers them. A live request narrowed to disabled, cached or indexed no longer matches the owner's request.

## Proposed effective-access preview

Show the same permission vector before consent, at dispatch and in the resulting receipt. Label each value **requested**, **allowed by project/admin**, and **verified for this attempt**. Unknown, denied, unsupported and revoked each need an explicit status. Display the policy source and reason for a blocked field. Never label the requested vector “effective” until the comparison succeeds.

Example for one local request using the inspected Studio path:

| Request R1 · Example project | Owner's selection | Pre-dispatch result |
|---|---|---|
| Hosted lookup | Live for this request. Queries may use project context | Project would permit live in this example. Effective search remains unverified |
| Project files | Read through Studio, no edits | Canonical project root and read-only inventory required |
| Shell, shell network and alternate tools | Disabled | Exact sandbox, tools and egress restrictions required |
| Approval and initiative | Owner confirms this lookup. Command approvals never. Project initiative Balanced | No request to change initiative |
| Completion and delegation | Owner accepts a goal. No child dispatch or Desktop fallback | No automatic goal completion |
| Duration | One logical turn, bound to R1 and the project decision revision | **Unsupported on current path. Submission disabled.** |

## Proposed enforcement and lifecycle

1. **Resolve before queueing.** Add the opt-in variant at the owner request boundary in `engine.mjs` and the validated policy path in `policy.mjs`. Derive the complete desired vector from trusted project state plus the explicit choice. Reject project/admin denial. Disable shared-chat handoff and replay for this variant in both engine and `shared.mjs`. Bind the dedicated tool allowlist server-side. Do not base access on UI visibility or instructions.
2. **Match before sending any brief.** The same immutable projection must supply CLI overrides, thread/start or thread/resume options, and turn sandbox policy. Use read-only, network off, CLI approvals never, and the exact hosted setting. Inspect resolved config and requirements in the actual process/cwd and verify the opened thread ID, cwd, policy, read and write scopes, and complete tool surface. Require trustworthy evidence that the selected search mode applies to this thread and cannot change before use. The installed schema's cwd-level config read and Studio MCP health check do not by themselves establish this. An adapter lacking evidence stops as unsupported.
3. **Commit once.** Immediately before `turn/start`, compare request, active grant revision, project root/revision, binary identity, attempt, thread and effective vector again. Serialize revocation and dispatch against the same receipt. If revoked first, hold without submitting. If submission wins, record it once with the request/client-message ID and handle subsequent revocation as in-flight. Reject server-initiated permission upgrades. No fallback to unrestricted shell, alternative binary/provider, Desktop, browser, curl, or a quieter search mode. A different owner selection creates a new request.
4. **Revoke.** Allow cancellation of the request or withdrawal of the project ceiling. Invalidate queued, opening and resumable receipts for the affected revision. Stop the active turn, close its tools and deny further operations. Track cancellation acknowledgement. If service acceptance raced with cancellation, mark the result uncertain and reconcile by stable ID. Revocation cannot retract a query already sent. Re-enabling the project creates a new revision and requires fresh consent.
5. **Restart, resume and follow-up.** Preserve logical request ID, whether dispatch was attempted, thread identity and expiry. Re-read project/admin limits and capabilities on each attempt. Discard prior runtime proof. A restart before submission can reverify and continue within the same unexpired consent. After uncertain submission reconcile the original thread by client-message ID before retry. Missing/locked thread, runtime change, lost binding, moved root, expired consent or absent proof holds the job. A completed turn consumes consent. A follow-up, fork, or child cannot inherit it. A steer that changes permissions needs a new request.
6. **Report.** Record sanitized policy values, provenance, attempt and stable IDs, decision and reason. Keep raw queries, project contents, secrets and credentials out of permission diagnostics. Provide the blocked field and an explicit owner action such as “Start a read-only request with hosted search disabled.” Ordinary search failures or missing results never justify widening scope or accepting a goal.

## Review gate

Review the opt-in scope, project ceiling, disclosure, proposed single-turn consent and evidence required for both fresh and resumed threads. The isolated positive receipt in the checks illustrates the contract. It supplies no runtime attestation.

**Future live lookup validation · Pending design review.** A separate authorized run would need a reviewed adapter, a disposable project and a benign approved query. It must verify fresh and resumed effective settings, observe a hosted lookup result, confirm the disabled control, preserve project bytes and observe denied writes/alternate egress. Record the exact binary, policy and limitations at that time. This milestone provides no live lookup result.
