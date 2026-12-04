# Release history

> 2026-12-01 documentation consolidation: freeze runtime changes, installation and additional unchanged-model trials while reviewing historical issues. Current ownership and calibrated conclusions live in docs/ISSUE-REVIEW.md. This is not a new package release; historical entries describe their own build/install stages.

## Version bump to 1.4.8 / 1.2.2 / 1.4.3 — 2026-12-04 (local release preparation; not published)

- Stop reusing the old bytes under the old versions: preset `1.4.8`, shield/admission/panel/sidebar-adapter/goal-adapter `1.2.2`, manager `1.4.3`.
- `guide-manager`'s `dshGuide.components` pins now match this set instead of the persona-only preset `1.2.1` baseline, and `dshGuide.release` is `1.2.2`. This closes the long-standing baseline mismatch (IR-16) at the manifest level; the actual GitHub Release is still separate.
- Repack from the committed tree (`dist/1.1.0-8849c9a5d5bf`) and generate the manager artifacts: `release-catalog.json` (schema 1, six components, hash `93b95c73…`), `manager-catalog.json` (schema 3), `manager-config.json` and a manifest. No Release was created and no profile was changed.
- Validate the catalogs with `scripts/validation/validate-release-catalog.mjs` (`readCatalog` + `readManagerCatalog`), then rerun the isolated execution rehearsal against the new snapshot: live manager state now reports `expected == installed` for every component (panel 1.2.2, preset 1.4.8, …), the execution plan has no blockers, and the new host verifies `verified-running` / `completed`.
- Documentation consolidation after the release: README / INSTALLATION / MAINTENANCE / ROADMAP / LIMITS / ISSUE-REVIEW / DEVELOPMENT / INTEGRATION-TEST / USER-GUIDE now record the published guide-v1.7.0, the local upgrade, the separately deployed guide skill, and the remaining unverified paths (old-combination page upgrade, better-sidebar upgrade, interrupt_agent exposure, byte parity).
- Upgrade the live desktop profile to the released versions (preset 1.4.8, the other components 1.2.2, manager 1.4.3): `dsh plugin ls` reports zero incompatible and manager `dshGuide.components` matches the installed set. The first reinstall used the `65d3ecd` snapshot, so preset (probe fix) and sidebar-adapter (regenerated client) hash-differ from the published assets; a fresh `pack:local` from HEAD (`dist/1.1.0-aea5354cb21b`) matches all seven published hashes exactly.
- Publish **guide-v1.7.0** (2026-12-04): tag `guide-v1.7.0` at `87a8c6c`; the tag-triggered `private-guide-release` workflow built the history-merged bundle (32 artifacts, 5 combinations, recommended manager 1.4.3) and drafted it, then an explicit `operation=publish` dispatch flipped `make_latest` and published the 11 assets. `releases/latest` now returns `guide-v1.7.0` (draft=false, prerelease=false). A first `workflow_dispatch` draft attempt failed with `release-tag-not-found` because drafts do not create the tag; the tag-push path was used instead.
- Fix the Windows CI-only probe failure: `guide-probe` compared `realpath(show-toplevel)` with the raw cwd, so a runner that reports its temp directory in 8.3 short form (`RUNNER~1`) failed `GUIDE_PROBE_ROOT`. Compare both sides through realpath. This was the single failing suite in the first `private-repository-checks` run on `feat/dsh-0.2.2-rc.5` (the push itself succeeded).
- Prepare the publishable GitHub release bundle (`guide-v1.2.2` at commit `65d3ecd`): `manager:remote-release` produced `guide-release.json` (schema 4, seven artifacts, one combination, recommended manager 1.4.3), `release-notes.md`, `source-config.example.json`, `SHA256SUMS.txt` and `publish-plan.json` with `publishable: true` and 11 assets; `manager:github-release verify` passes offline. The first attempt failed with `missing-compatible-peer:admission->shield` because admission/panel still pinned sibling peers at 1.2.1; those pins were moved to 1.2.2 and the pack/release was rebuilt. Publishing still needs `DSH_GUIDE_RELEASE_TOKEN`.

## DSH 0.2.2-rc.5 route B — 2026-12-02 (unpublished; local checks and isolated install pass, GUI acceptance pending)

- Stop pinning one host build: every installable package now declares `engines.dsh: ">=0.2.2-rc.5 <0.3.0"` and wide `@deepseek-ai/dsh-*` peer ranges (Cordis `>=4.1.0 <5.0.0`). The compatibility gate reads only `engines.dsh`, so a patch release no longer disqualifies a package by itself.
- Retire runtime source-byte hashing in guide-admission, guide-shield, guide-panel, guide-goal-adapter and guide-sidebar-adapter. Each package probes the public API it needs once at startup and degrades to `unsupported` with a named reason instead of an opaque source mismatch.
- Rebuild the model-facing projection on `tools.guard`, `tools.get(name)` and `subagents.listDescendants/namesOf/resolveName`. `list_agents` rows are filtered from public catalog data, and `send_message`/`interrupt_agent` refuse a known guidance target with a model-visible reason; the removed `@deepseek-ai/dsh-tool-subagent-control/list-agents` subpath is no longer imported. A thin async execute wrapper remains because the guard is synchronous.
- Bind admission to `subagents.startActivation` with `reserve=2`/`maxGuides=4` and `ACTIVATION_LIMIT_REACHED`, the goal facade to `subagents.waitForTreeWork`, and keep the settlement shield's `followup/steer/inject` wrappers plus a startup probe. No private manager fields (`materialize`, `resident`, `rootPools`, `waitForChildren`) remain.
- Register the panel as its own page-type `sidebarRightTabs` tab (`kind: guide-panel`, `priority: extension`) and open it through `sidebarRight.openTab`. `guide-sidebar-adapter` becomes a read-only capability probe that stays `unsupported` and never affects the panel.
- `guide-manager` drops the exact host/build pin and the per-file artifact hashes; host ranges are advisory and only a proven mismatch blocks install, upgrade or migration.
- Fix a route-B regression found by an isolated 0.2.2-rc.5 host boot: the goal driver injects only `agents`/`goals`/`sessions`, so `subagents` could be undefined when the adapter applied and the facade froze `native` (`reason: missing-wait-for-tree-work`), leaving guidance conversations in the goal join. The adapter now decides from the live service, watches for a late injection, and re-checks capability on every join (commit `d11f976`).
- Stop treating the 0.2.2 service proxy as a hard write target. Cordis exposes `subagents` through an accessor proxy that silently ignores `startActivation` assignment, so admission reported `unsupported`/`subagent-service-readonly` and the panel refused every new guidance conversation. Admission now falls back to `advisory-panel-assert`: exact `capacity/used/guides/available` from `listDescendants` + live agents, and the panel's `assertAvailable` gate refuses the fifth guide. `enforcement` states the difference instead of claiming a hard wrapper.
- Flatten the panel's `subagents.startActivation` spec. 0.2.2 moved `parent`/`prompt`/`agentPreset` onto the activation spec; the old nested `request` object left `spec.parent` undefined and every "start guidance" click failed with `Cannot read properties of undefined (reading 'id')`. Verified in an isolated real Host: the panel now returns a `childId`.
- Bind admission to the service once per Host. Every `ctx.get('subagents')` returns a fresh Cordis proxy, so the old proxy-identity check re-wrapped `startActivation` on each snapshot; the nested wrappers each counted themselves as in-flight guidance and pushed the real count past `maxGuides`. The binding now keys on the frozen Typert remote binding.
- Wrap model-facing tools per Agent scope. 0.2.2 registers tools inside each Agent's preset layer, so the global `tools.get(name)` view is empty and the projection stayed `idle/no-target-tools` while the model kept seeing guidance rows. The projection now reads `agents.list()` + `tools.view(agent)`, wraps each definition object once, and rescans on `agent/created` and `tools/change`. Verified in an isolated real Host: `list_agents` hides guidance rows and `send_message`/`interrupt_agent` to a guide are refused with `CONTROL_DENY_REASON`.
- Verify the remaining acceptance behaviours in one isolated real Host: the fifth guidance conversation is refused by the panel gate; goal rounds advance while a guidance child runs (the public `waitForTreeWork` blocks under the same conditions, so the goal facade is doing the filtering); and a cold-resumed guidance settlement never enters the parent conversation while an ordinary `delivery: 'parent'` child still delivers its notice. Harness: `scripts/validation/behavior-host.mjs` + `behavior-fixture.mjs`.
- Mark the retired better-sidebar facade as historical instead of deleting it. `guide-sidebar-adapter/core.js`, `client.js`, `client.entry.js`, `scripts/build.mjs` and its three suites carry header notes and are excluded from `npm test`; the same applies to the legacy host fixtures (`host-fixture.mjs`, `pty/residual-fixture.mjs`, `host-lifecycle-matrix.mjs`, `run-host.mjs`, `test-guide-integration-host.mjs`). The run is now 50 paths (49 suites plus 1 generated-artifact check). Docs now mark the 0.2.1-era sidebar/task-page/admission-hash statements as historical and state the 0.2.2 behaviour beside them.
- Finish the retired host pin in the cold-install executor. `guide-manager/helper/apply-install.mjs` still compared the installed DSH/Cordis versions with `!==` against the now-range expectations, checked deleted `dshGuide.artifacts` hashes and required better-sidebar `0.28.2` exactly — a manager-driven first install on 0.2.2 would have failed with `cold-install-host-version-mismatch` before doing anything. `checkHost` now uses the shared range evaluator, only blocks a readable out-of-range host, and treats the optional sidebar component as absent (`cold-install-sidebar-unavailable`) or out of range without an exact pin. The adapter's stale `peerDependencies` on better-sidebar is removed (it imports nothing); its `scripts.build/test` stay as manual historical commands. New `guide-manager/test/host-version.test.mjs` covers exact/range/unknown cases (run is 51 paths).
- Rehearse the manager cold-install chain in an isolated profile (`scripts/validation/rehearse-manager-install.mjs`): install manager, build a release catalog from the dist snapshot, plan/stage `install-pending.json`, run the real `apply-install.mjs` with official pnpm, then boot a fresh Host and read `/guide-manager/api/state` + `/guide/api/state`. Result: `installed-awaiting-restart`, pending consumed, five components `ready` (preset `ready-unverified`, sidebar not requested), panel compat `ready`.
- Rehearse the manager execution orchestration in the same isolated profile (`scripts/validation/rehearse-manager-execution.mjs`): the headless Host is started on a fixed port so `start-execution.ps1` records a web launcher; the script calls `execution/plan`, `start`, `ack`, the worker stops the Host, runs the real `apply-install.mjs`, restarts the same profile and the new Host reports `installation.verification = verified-running` / `execution.task.status = completed`. This rehearsal found and fixed a real defect: after 1.4 retired host artifacts, the install/package health check still required `host.artifacts.items` to match `ARTIFACT_REQUIREMENTS`, so a successful install was reported as `restart-health-check-failed`. `artifactHealthPasses()` now gates only an explicitly checked artifact set; `host-state.test.mjs` covers it.
- Add a tgz-install mode to the behavior host (`GUIDE_BEHAVIOR_SOURCE=tgz`) so the regression runs in the same shape as desktop instead of symlinked sources. Verified on the packaged snapshot: panel start, all nine `guide_*` tools visible to the guide child, `guide_control(status)`, `guide_brief(read)`, `/guide-mode discuss` success, fifth-guide refusal, two goal rounds while a guide runs, zero guide settlements after six cold-resume rounds (one notice for the ordinary control child), and no `interrupt_agent` on the default tool surface. Link mode cannot resolve the preset's dynamic `@deepseek-ai/dsh-session` import; packaged installs can.
- Live GUI check with a real model (2026-12-04): the main session created a 3-round goal (`create_goal`, max 3), ran rounds 1–3 while a panel-created guide child was active, and completed the goal in round 3 at 00:44:11; the guide answered at 00:44:31. The main log has zero `subagent-settled` user messages and no "Background subagent" text, so the settlement shield holds with a real model as well.
- Verified at the build stage: 53 test paths (51 suites plus 2 generated-artifact checks), `npm run repo:check`, compatibility matrix C-1…C-8, and an isolated profile install of the seven packaged plugins with zero compatibility warnings. The GUI/model behaviours still open at that moment (panel open, control refusal inside a real subagent tree, fifth-guide refusal, goal continuation, cold-resume settlement) were verified later on 2026-12-03; see the entries above.

## preset 1.4.7 readonly facts and context budget — 2026-11-30 (unpublished, four live functional cases passed; expression review partial)

- Make read and the compatible refresh alias reread the brief and compute freshness without persisting timestamps, observation coverage, authority or receipts. Remove the unused internal writing refresh method.
- Add ephemeral readReport facts to full/overview/handoff responses, separating current calculation time from the saved evidence-check time and exposing unavailable file comparisons. Scope empty indexes consistently across brief, views, status and cached context; absence is not proof of historical non-execution.
- Reduce persona from 4199 to 1785 characters and shorten dynamic state text while retaining the authority head and guidance/understanding requirements. Keep detailed facts at relevant tool responses and reuse skills on demand; guide skill source is 5.5. Keep nine tools, contract 2/schema 2 and the existing guard, budget and receipt-verification implementations.
- At the build stage, pass 50 test suites plus 2 generated-artifact checks and native source integration; pack 48 files and verify installation, native integration and root feedback loading in an isolated profile. Prepare an independent four-step fixture. At that stage desktop 1.4.6 and global guide 5.4 remain unchanged; the subsequent authorized installation is recorded below.
- Run the real 0.2.1-rc.3 Windows file sandbox in isolated fixtures: outside writes are blocked for ordinary commands in temp, outputs/cache work, but node/npm test subprocess startup fails with EPERM; the D-drive fixture fails ACL initialization. Reads and in-workspace guide records are not protected by this policy, network was not tested, and standing sample ACL mutations are recorded. Keep shell isolation experimental with no default policy change or unconfined fallback; environment-failure classification needs separate investigation.
- After the user authorizes installation and exits DSH, cold-install preset 1.4.7 and synchronize guide skill 5.5 with backups. Match all 48 live files and the global skill to the artifact/source; pass native integration and actual root feedback loading through the desktop installation. Preserve other dependencies and profile overlays, keep experimental isolation disabled, and leave the fresh four-step fixture ready for the user restart test.
- Review session session-cf36d747-9e75-4e60-8d1d-948b603cf2eb: all four core functional cases pass with 13 tool calls, one human grant, one passing check, project v2/doing/none and zero failures; four fixture files and the Git index remain unchanged. The alias/non-persistence and timestamp distinction are correctly explained, and empty-index history claims improve. Expanded explanations still misstate freshness causes, check versus observation write effects, and a prose review note as a formal manual criterion; mark expression acceptance partial. Preserve logs and project state without running verification or reopening W5.
- Later audit twelve independent A–D text probes and the native E1 session session-ef517dd9-a8df-482a-9a74-ed3891f72173. Explicit program facts improve the targeted rules; E1 execution passes, while hidden check bindings and further causal claims keep explanation acceptance partial. Calibrate fixture ambiguity, distinguish low/max settings and seeded duplicates, and consolidate recurring causes without revoking scoped historical passes. No runtime code or package installation changes accompany the documentation review.

## preset 1.4.6 bounded diagnostics and project views — 2026-11-29 (unpublished, six live functional cases passed; wording followups remain)

- Add a ninth guide tool, guide_probe, for bounded manifest facts and hardened current-root Git status/single-file diff queries. Keep arbitrary commands, compilers, package execution and environment mutation out of the diagnostic surface; distinguish host runtime from project requirements and diagnostics from acceptance evidence.
- Disable inherited Git routing/config/trace variables, optional index writes, lazy remote fetch, fsmonitor, external diff/textconv and clean/process filters. Reject unsupported filter configuration, links, escaping paths and incomplete root checks; bound each subprocess and report partial output.
- Add readonly guide_brief overview and guide_prepare handoff messages from the existing state. Do not create another task list, handoff document, session or authorization path.
- Report selected/indexed acceptance scope and separately verified evidence outside the selection; missing does not mean never executed, and explanatory evidence cannot satisfy the selected verdict.
- Keep project schema 2, tool contract 2 and existing authorization, failure budget and test execution rules. Reuse installed skills on demand; leave present and batch patches deferred. Guide skill source is 5.4.
- After explicit authorization and application exit, cold-install preset 1.4.6 and guide skill 5.4 with configuration/package/skill backups. Match all 47 installed files to the artifact and source; pass native integration through the installed path and actual root feedback loading. Preserve other dependencies and prepare the fresh six-step fixture for the subsequent user restart test.
- Review session session-c1aa22b9-02ed-408d-908e-697be83f144f: all six functional cases pass, with readonly diagnostics/overview/handoff, three exact checks under one grant, retained failure count, and selected C1 acceptance correctly distinguished from the separately verified C2 failure. Six fixture files and the Git index remain unchanged. Record two wording followups in the first two turns: absent evidence does not establish historical non-execution; read and refresh currently both compute freshness without persisting it. Preserve native logs and project state; do not claim all model wording or all plugin capabilities have passed.

## preset 1.4.5 current state feedback — 2026-11-29 (unpublished, five core live cases passed)

- Return fresh project/runtime facts and explicit write effects after checks and verification; make status reads refresh the cache and clear unavailable or missing cached projects.
- Put current version, acceptance state, failure budget and cleanup/recovery facts before compact recent receipt summaries; retain the structured runtime without presenting a full history to the model.
- Clarify that human plan/execute reauthorization resets the budget, checks/verification can persist records, and confirmed cleanup permits recovery in the same session. Align persona, tool descriptions, state context and guide skill 5.3.
- Keep the eight tools and their inputs, project schema 2, runtime schema and authorization/evidence enforcement unchanged. Additive response views do not grant permissions or create new persisted state.
- After explicit installation authorization, cold-install preset 1.4.5 and guide skill 5.3 with backups; verify all 45 package files, native service integration through the installed package and actual root feedback loading. Prepare a separate short-test fixture without resetting previous sessions.
- Review session session-60524be4-c0d8-42ae-b615-9b0377d2365a: all five core live cases pass, with correct version/write/budget explanations and unchanged probes. Record candidate-scope ambiguity around optional C2 missing versus its earlier intentional failure; optional timeout UI steps were not run. Preserve native session logs and project state.

## preset 1.4.4 bounded checks — 2026-11-29 (unpublished, locally exercised)

- Allow read_image in discussion without granting writes or shell execution.
- Add trusted testTimeoutMs configuration (default 300000, range 60000–1800000); report requested/effective deadlines and elapsed time while preserving other command defaults.
- Distinguish functional failures from timeout, cancellation, execution errors and incomplete output. Inconclusive attempts invalidate old acceptance evidence, pause retries and preserve the functional-failure budget.
- Prevent overlapping tests and block execution after unconfirmed process cleanup; retain output and pending-review state, including cancellation during a check.
- Validate actual timeout/cancellation with the installed DSH executor and managed subprocess service, including parent/child termination.
- After the user's later installation authorization, cold-install preset 1.4.4 and guide skill 5.2 with backups; verify all 44 package files and the real feedback loader. Prepare an independent read-image / pass / fail / timeout restart fixture.
- Review real session session-5d0dae0f-63cb-4d7d-944d-371bd5016eff: image read, functional failure counting, 300000ms timeout with output retention/pause/revocation, and human regrant recovery pass. Five of six manual cases have direct records; an explicit execution request while paused without regrant was absent. Record separate explanation errors without changing native logs or claiming full GUI coverage.

## preset 1.4.3 guidance and experience flow — 2026-11-29 (unpublished)

- Align persona, per-request state guidance and guide skill v5.1 around sufficient explanation, concrete next actions and focused follow-ups, without fixed answer-length limits or repeated internal tutorials.
- Evaluate understanding from specific user explanations, reasoned choices and corrections. Keep the four W5 criteria and native human confirmation/verification chain; missing confirmation is not evidence of misunderstanding.
- Preserve needs-coverage while returning provisional, read-only candidates for a new session. Keep stale-evidence handling and all write/execution guards; observation persistence is not a prerequisite for answering a question.
- Clarify the schema 2 null-next display so unsaved recommendations cannot be mistaken for project completion.

## preset 1.4.2 feedback loading — 2026-11-28 (unpublished)

- Correct the 1.4.1 deployment gap: DSH's retained PresetTree is outside the root Loader inventory scanned for browser modules, so declaring a client export under the preset alone did not load it.
- Add a service-free root feedback entry and mount the agent engine through the `/engine` subpath. Keep authorization, tools and prompts restricted to guidance sessions.
- Verify the real root Loader, client graph, served bundle and feedback registration; retain the native command-log replay regression. A live ordinary-text probe confirms new-chat model delivery already works.

## preset 1.4.1 command feedback — 2026-11-28 (unpublished)

- Add a guide-owned Chat heading through the native client extension API so a fresh session containing only `/guide-mode` commands displays its original input and durable result rows, including errors. Replay also reveals the previously hidden records; no model call or host file patch is needed.
- Include the actual workspace and available work items in missing-item errors. Reject unknown items before schema migration, authorization or task forwarding.
- Reproduce the reported blank view with the installed DSH client assembler and verify live/replayed visibility after the fix; keep unrelated commands unchanged.

## preset 1.4.0 contract consolidation — 2026-11-28 (unpublished)

- Keep eight guide tools, reduce public updates to business edits, remove model-supplied authorization/proof/verdict fields, and make brief/next operations read-only.
- Add backed-up schema 1 → 2 migration; preserve historical conclusions without reviving authorization. Keep the manager component handshake separate from project/tool contract versions.
- Bind required acceptance criteria to actual checks or human review, compute the verdict, persist OpenSpec bindings, and trace receipt indexes to original host-session records.
- Invalidate evidence across sessions on later failure; use monotonic scope revisions so restoring old wording does not restore an old grant.
- Remove unsupported orchestration/todo/planning tools from the guide preset; keep ordinary presets unchanged. Prepare an independent W5 experience acceptance.

## preset 1.3.1 local feedback fix — 2026-11-27 (unpublished)

- Fix the real-session `shellEnv` dependency injection failure in OpenSpec and test execution; reproduce it with a native Cordis Service regression check.
- Preserve tasks appended to plan/execute commands by submitting them to the same session after authorization. Standalone commands explain that a separate task message is needed; unsupported trailing arguments are rejected explicitly.
- Clarify the distinct command, skill-reference and model-tool entry points. No host UI files are patched.

## preset 1.3.0 local integration pilot — 2026-11-27 (unpublished)

- Reuse pinned OpenSpec 2.2.0 and six attributed skills; consume selected professional skills from dsh-bmad-method 0.2.6.
- Add human-origin discuss/plan/execute commands, replayable host runtime projection and a finite supported tool guard.
- Add real file/test receipts, content-bound verification, protected archive and a three-failure retry limit.
- Add controlled project/task revision; project JSON and model-supplied approval flags no longer grant execution authority.
- Provide isolated/live installation through the official profile lock and pnpm runner, with backups and explicit restart verification. This pilot is not a published release.

## manager 1.4.2 / guide-v1.6.1 — 2026-11-25

- Manager: show the installed manager package version as "管理器版本" and label the existing `dshGuide.release` value as "组件基线"; no runtime behavior change.
- Validation: `npm test`, direct `node scripts/test.mjs`, `build:check`, `repo:check`. Published `guide-v1.6.1`; deployed live manager 1.4.2.

## manager 1.4.1 / guide-v1.6.0 — 2026-11-23

- Panel: retry the Host `state` request after a transient failure instead of leaving Start disabled; dispose the `guideSidebarAdapter` injection on unmount; add zh/en retry copy.
- Unify the six-component baseline at 1.2.1. The packaged component READMEs changed after `guide-v1.5.0`, so repacking them at 1.1.0 would violate the same-version/different-bytes release gate; a new baseline is the only way to ship the current docs without reverting them.
- Manager: declare all six 1.2.1 components in the component BOM and publish manager 1.4.1.
- Tooling: `node scripts/test.mjs` falls back to the Node-bundled npm CLI when `npm_execpath` is absent.
- Docs: record why the 1.1.1/1.2.0 acceptance-branch versions exist and that the next component change needs a fresh version.
- Validation: `npm test` and direct `node scripts/test.mjs` (34 processes, 155 manager cases), `build:check`, `repo:check`. Published `guide-v1.6.0` (commit `886a3bf`) with eleven verified assets and marked latest; deployed live manager 1.4.1 and components 1.2.1.

## manager 1.4.0 / guide-v1.5.0 — 2026-11-17

- Add hard-interrupt recovery: read-only diagnosis of interrupted install/package/maintenance/migration transactions, explicit restore helpers, and a manager page recovery entry.
- Add package-cache rebuild: inspect the seven pinned cache files, rebuild missing/corrupt entries from a published catalog or local release directory, and verify SHA-256 before replacing files.
- Validation: 4 cache cases, 5 recovery cases, 1 remote cache-rebuild case; isolated cache rebuild and install-recovery acceptance passed. Published `guide-v1.5.0` (commit `47fc5f4`) and deployed live manager `1.4.0`.
- Known gap: real process-kill/power-loss injection for recovery is not yet run.

## manager 1.3.0 / guide-v1.4.0 — 2026-11-16

- Add link-source migration: inventory seven `link:` packages, compare source and release files, build an exact plan, cold-migrate to pinned tgz, snapshot the source, and restore on failure.
- Add `/migration` API and MigrationCard.
- Validation: 8 migration cases; isolated real-pnpm migration; independent Electron desktop end-to-end acceptance. Published `guide-v1.4.0` (commit `bf9e51e`) and deployed live manager `1.3.0`.
- Known gap: real Edge browser UI for the migration card.

## 2026-11-10 — local source switch

- Switch the maintainer desktop profile from workspace links to pinned release tgz packages (manager 1.2.0, six components 1.1.0).
- Keep source directories and unrelated plugins/configuration.
- This was a one-off maintenance operation, not a general migration feature.

## manager 1.2.0 / guide-v1.3.0 — 2026-11-09

- Add panel-managed installation and restart: preview the plan, confirm, detached executor stops the target DSH, applies the package transaction, restarts, returns to the Guide page and verifies health.
- Cover first install, independent/coupled upgrades, version restore, repair, uninstall and same-protocol manager upgrade.
- Manual helpers remain as recovery entries.

## manager 1.1.3 / guide-v1.2.2 — 2026-11-09

- Fix authorized draft discovery through the release listing.
- Add an independent public manager update candidate for remote upgrade acceptance.

## manager 1.1.2 / guide-v1.2.1 — 2026-11-09

- Add the default anonymous public GitHub Release source.
- Add source check, download, cancellation/retry, refresh recovery and exact-plan confirmation.
- Keep authenticated private sources; browsers never receive tokens or arbitrary download paths.

## manager 1.1.1 / guide-v1.2.0 — 2026-11-09

- Publish the peer-coupled acceptance series for the first real remote upgrade.
- Keep finite compatibility combinations and historical package references for cold upgrade/restore.

## guide-v1.1.0 — 2026-11-09

- First public release baseline: six components and manager 1.1.0, schema 1 catalogs and the fixed-version combination contract.
- Includes package installation/upgrade/maintenance and the public release/consumer tooling.

## 1.1.0 — 2026-11-03

- Add native admission, settlement shield, goal/sidebar adapters and the option to run without the sidebar fork.
- Add the official Plugins page Guide tab, component inventory, compatibility gates, hot/cold switches, link reload and patch rollback.
- Add guide-skill fallback, generated-client checks and reversible profile tooling.

## 1.0.0

- Initial local baseline: guidance sessions, goal/sidebar adapters, independent shield and native admission.
