# Agent Soul smoke harness

Keyless end-to-end and focused verification for the plugin from its own project directory. The
end-to-end harness boots a real `dsh --profile headless` process from the DSH source checkout with a
temporary `DSH_HOME`, the DSH 0.4.1 base bundle (which owns the Team task board), and this
workspace's plugin, then drives it with a scripted LLM adapter (`soul-llm.ts`). The fixtures
require no credentials or network access by design; the harness does not monitor network syscalls.

> **Safety — the direct package tree is supported.** The document write-refusal probes run against a
> run-owned copy of the package imported through its own file URL. The real
> `agents/generalist.md` is read only to snapshot its digest before and after the probes; the
> harness never passes it to a write API and never restores captured bytes. A concurrent legitimate
> edit is therefore preserved and reported as a concurrent external edit, not overwritten.

Prerequisites:

- Start in the plugin project root (the directory containing `package.json` and `smoke/`).
- Use Node **>=24.9.0**, inherited from the DSH checkout's engine requirement.
- Have an existing DSH source checkout with its workspace dependencies installed, including `tsx`.
  `DSH_CHECKOUT` defaults to `/Users/zosyn/LLM/deepseek-harness`; set it to the actual checkout (for example `$env:DSH_CHECKOUT='Z:\DeepSeek-Data\deepseek-harness'` in PowerShell on Windows).
- The plugin has no build step, package scripts, or plugin dependencies to install. The fixtures
  need no credentials.

Run it directly from the project root:

```sh
node smoke/run-smoke.mjs
# Or select another existing DSH source checkout:
DSH_CHECKOUT=/path/to/deepseek-harness node smoke/run-smoke.mjs
```

A disposable copy remains optional for extra isolation. If you want one, copy the first-party package
files (excluding Git metadata, dependencies, and runtime state), run there, and remove only that
created copy afterwards (POSIX shell):

```sh
SMOKE_COPY="$(mktemp -d)"
mkdir -p "$SMOKE_COPY/plugin"
cp -R agents defaults docs lib locale smoke "$SMOKE_COPY/plugin/"
cp README.md client.js cordis.patch.yml icon.svg index.js package.json .gitignore "$SMOKE_COPY/plugin/"
cd "$SMOKE_COPY/plugin"
node smoke/run-smoke.mjs
```

The harness runs **112 checks**: 20 shared checks (canary seeding, bundled catalog/doctrine in an
empty workspace, and isolated-package write fences) plus 46 checks in each of two headless runs —
DSH 0.4.1's default PTC root (`run_code` program tool, with the scripted adapter calling SDK bindings
inside `run_code`) and the native root selected through `apps/cli/config/examples/native.patch.yml`.
Both roots assert the Lead's Soul surface, the `agent_type` schema (from direct schema or generated
SDK signature), the soul-only guard denial, exact teammate tool matrices, model routing, the real
`glob` probe, slash-command execution, and durable bindings. It passed **112/112** directly from
this working tree on 2026-12-29 (Windows 11 Pro, Node 26.13.1) against DSH `0.4.1-alpha.1`; the
earlier 65-check single-root harness passed 65/65 on 2026-12-15 against DSH `0.3.0-rc.2`, on
2026-12-11 (macOS arm64) against `0.3.0-alpha.1`, and on 2026-11-16 against `0.2.2` — dated
point-in-time results, not a platform matrix. It asserts,
against the real Cordis runtime and real temporary directories rather than mocks:

- the plugin's bundled defaults are workspace-independent: a brand-new workspace with no plugin
  files at all still sees the shipped soul catalog and the shipped orchestrator doctrine as the
  effective definition, and `bundled: false` restores the strict workspace-only behavior;
- the document layer's filesystem fence against a run-owned package copy: a workspace whose `.dsh`
  is a symlink to an outside directory cannot auto-create or duplicate a soul outside the workspace,
  a configured absolute/workspace-relative/symlink alias of the packaged `agents/` directory is
  classified `bundled` and refuses save/delete while the isolated packaged content stays unchanged,
  and duplicating a bundled soul into a fresh workspace still lands under
  `<workspace>/.dsh/agents`. The real packaged file is only snapshotted around the probes: an
  unchanged digest and a preserved concurrent external edit are both honest outcomes;
- the composed fresh profile (`--dump-config`) exits cleanly, keeps the shipped
  `tool-agent-team` row enabled through this bundle's own patch, mounts `agent-soul-team`, starts with
  `defaultEnabled: false`, and lists exactly one `tool-agent-team` row — the base row owns the task
  board and Team policy;
- the plugin installs its soul surface for the Lead: the Team tools with an `agent_type` field,
  `list_agent_souls`, and one slash command per user-invocable soul. A test-only bootstrap invokes
  the real `/orchestrate` command during Lead creation; the runner asserts the command succeeded,
  the Team selection became true, the first model step may need one wait step for the tool set to settle,
  and the Lead prompt/catalog then carry the Soul-only surface. A stock `subagent` call is attempted
  and must be denied, proving the guard end to end;
- the Lead prompt carries the soul catalog, `spawn_teammate` exposes `agent_type`, and
  `list_agent_souls` is registered;
- a `spawn_teammate({ agent_type })` teammate gets the soul persona (deployment persona shadowed)
  and the soul body in its system prompt;
- its inherited tool set is exactly the soul's `tools` list, with the Team tools still available;
- its model is routed (`deepseek-v4-pro` recorded as the child Session's `model/selection`);
- the probe teammate invokes the real `glob` tool once against a directory the runner created and
  lists the seeded file. This is the runtime proof that Soul discovery works on the host running the
  suite; a missing or broken discovery tool fails the run instead of being misreported as a platform
  gap later;
- the live Lead prompt carries the active doctrine's `### Workspace preparation` and
  `### Expected absence` rules, so guidance that is written but never applied fails the harness;
- a `user-invocable` soul registers a slash command that executes and spawns a second
  correctly-configured teammate. That soul declares the shell spelling this host does not
  register (`tools: ["pwsh", "read"]`): the child inherits the live `bash` tool, never advertises
  `pwsh`, and its durable binding keeps the declared `["pwsh", "read"]` list;
- the durable binding document is written at the portable
  `<workspace>/.dsh/agent-soul/bindings.json` location; the first recorded binding's soul name,
  tool matrix, and routed model are validated, and a binding exists under each teammate's soul name;
- the child environment is allowlisted by construction and the harness deterministically seeds
  removable credential, proxy, and loader canaries into its own environment first. The adapter then
  asserts that `SMOKE_CANARY_CREDENTIAL`/`SMOKE_CANARY_SECRET`, `HTTP_PROXY`/`HTTPS_PROXY`,
  `DYLD_INSERT_LIBRARIES`, and the loader canary in `NODE_OPTIONS` are absent while
  `DEEPSEEK_API_KEY` is the empty override. This proves those variables are scrubbed; it is not a
  claim about every possible inherited secret.

The fixture adapter is a test double: it scripts three roles — the Lead, the probe teammate, and
the command-spawned teammate — emits the model chunks a real adapter would emit for them, and
records observations to a JSON Lines file. The DSH checkout requirement comes from launching the
CLI from TypeScript source with `tsx`.

## Focused module suites

The keyless `node:test` suites use temporary directories, real module imports, and fake service
objects; they never write the real package or workspace state. Run all of them with:

```sh
node --test smoke/*.test.mjs
```

On 2026-11-16 that command ran **129 tests** across eleven `node:test` modules (the remediation pair
shares one table row). **120 passed**; this Windows host again reported only the pre-existing
symlink-privilege/GUI-poll environment failures in unrelated modules (9 on this run: the `EPERM`
`symlink` fixtures and the three GUI-poll contracts), none in the changed or new suites:

| Suite | Cases | Coverage |
|---|---:|---|
| `smoke/remediation-bindings.test.mjs` + `smoke/remediation-admin.test.mjs` | 15 | real binding store with temporary files, independent roots/store instances, primed processes, canonical symlink aliases, same-root mutation journaling, deletion without resurrection, read/write failure recovery, equal-timestamp/newest-500 retention, bounded lock contention, detached snapshots, and all three orchestrator-read variants against the registered closed output schema |
| `smoke/bundled-editable.test.mjs` | 16 (222 assertions) | packaged-editable authoring: config normalization, read-only vs in-place save/delete/restore, bundled-soul shadowing and duplication, symlink confinement, the inert `bundled: false` combination, and the packaged-orchestrator target (in-place save, workspace precedence, mid-edit conflict, flag-off behavior) |
| `smoke/config-toggle.test.mjs` | 8 (129 assertions) | the fifteen-endpoint/eleven-path route pair, the config GET/POST contract and refusal codes, config-editor persistence with every other row key preserved, the connection trust fence, and static client-artifact registration/locale/source assertions |
| `smoke/gui-fixes.test.mjs` | 10 (176 assertions) | client contracts for search wording (all eight dictionaries), raw draft persistence/restore, shared toggle state and clean-view invalidation, poll terminal states (never false Applied), Session-root/dirty-Orchestrator guard, overview shape validation, and live-empty catalog tool rejection through the real Host routes |
| `smoke/storage-fixes.test.mjs` | 18 | transactional refusal of corrupt/unsupported/malformed binding documents with bytes preserved; typed missing/unreadable/corrupt/unsupported/unsafe diagnostics; revalidation after an earlier healthy read (including `get` fail-closed on a partial malformed document); the unpersisted-pending-mutation exception; invalid-snapshot refusal (`E_BINDING_INVALID_RECORD`); repair visibility; trash-failure source preservation; packaged rename collision vs local shadowing; the relative/absolute `bindingsFile` rule including symlinked `.dsh`/`.dsh/agent-soul`, dangling/document symlinks, and trash/restore containment; and the live-catalog missing-default warning |
| `smoke/orchestrator-fixes.test.mjs` | 19 | handler-seam fault injection for first-enable and already-active queue rollback (exact/partial/fallback/inactive/unknown reports), automatic Agent Teams enable/disable with rollback and reapply, unconditional Soul-only doctrine, Team-enable failure aborting activation, and the `spawn_teammate` context resolution contract |
| `smoke/smoke-fixes.test.mjs` | 7 (72 assertions) | isolated packaged-write probes and concurrent-edit preservation, seeded environment canaries and explicit `/orchestrate` command assertion, canonicalized symlink run roots, atomic/tolerant readiness barriers, and honest incomplete/unexecuted-suite reporting |
| `smoke/windows-discovery-discipline.test.mjs` | 5 | the bundled doctrine keeps the new workspace-preparation and expected-absence rules inside their canonical sections with no diagnostics, a fields/sections save round-trip keeps them there instead of demoting them to extra markdown, every discovery-capable soul carries the same safety block in Hard Rules, and no shipped guidance teaches a POSIX-only shell idiom as portable |
| `smoke/windows-shell-alias.test.mjs` | 14 | the portable `bash` ↔ `pwsh` shell name through the real modules: exact-match preference and counterpart resolution in `lib/tool-names.js`, request order and dedupe in `resolveRestrictableNames`, spawn validation accepting a counterpart, the apply matrix restricting to the live spelling, the orchestrator enable path resolving instead of skipping, and the GUI catalog/validator advertising `portableAliasOf` and saving either spelling |
| `smoke/team-runtime.test.mjs` | 18 | DSH 0.3.0 adapter contracts: root/teammate mapping and parent-chain fallback, descendant listing/counts/direct names, name collision and live fallback, Team-mode persistence helpers, soul-policy shadow, `installSoulSurface` sections/guard plus the per-Agent soul tool registry (`spawn_teammate`/`list_agent_souls`) in Team and orchestrator modes, reserved child-id activation/model routing/pending release, Team-off and activation-failure refusals, active-orchestrator spawn with Team off, strict/optional soul application with always-kept Team tools, the creation fence, and base-row inspect/restore |

These suites are static/source-contract and route-level evidence where noted; none renders the
browser or executes real UI interactions. Assertion tallies can be printed with
`AGENT_SOUL_ASSERTION_TALLY=1`.

## Optional Windows parity probe

`smoke/run-windows-parity.mjs` covers the mirror image of the harness shell check without a Windows
machine. It boots a real `dsh --profile headless` run whose composed profile disables the
`tool-bash` row and mounts a tiny test-only plugin that registers a stand-in `pwsh` tool, then
publishes a soul declaring `bash`. The real spawn validation and apply path must resolve the
counterpart and hand the child the live `pwsh` tool, and the durable binding must keep the
declared `bash` spelling.

```sh
node smoke/run-windows-parity.mjs
# when the checkout is elsewhere:
DSH_CHECKOUT=/path/to/deepseek-harness node smoke/run-windows-parity.mjs
```

It passed **14/14** checks on **2026-11-09** (macOS arm64, Node 26.13.0). The run asserts the
inverted profile dump (the `tool-bash` row disabled, the real `tool-pwsh` row still gated to
Windows, the stand-in plugin mounted), a clean `dsh run` exit, a spawned teammate with its persona
and body, and the child's inherited tools: `pwsh` is present and `bash` is absent while the binding
still records `["bash", "read", "grep", "glob"]`. This is the repeatable **simulated Windows
evidence on a POSIX host** — the probe itself does not run Windows, PowerShell, or DSH's real Windows
shell registration, and it is a development verification harness rather than shipped plugin code.
(A maintainer-run Windows 11 Pro session on 2026-11-09 independently confirmed the spawn/apply half
in the real environment; see [`../docs/REFERENCE.md`](../docs/REFERENCE.md#development-and-testing).) Prerequisites are the same as the
main harness (a DSH checkout with `tsx`; no credentials), and it must not run while another headless
DSH boot is active.

## Windows discovery coverage

The Windows failure that motivated the discovery guidance was reported as "`glob` is unavailable on
Windows", while the tool was present the whole time. Two path conditions produce the same
`glob search failed (exit 2)` text on a healthy tool: `os error 2` (the target path does not exist)
and `os error 5` (an entry inside the target is unreadable). Coverage is split deliberately:

- `smoke/windows-discovery-discipline.test.mjs` is the keyless contract check for the shipped
  guidance and its placement inside the doctrine's canonical sections.
- `node smoke/run-smoke.mjs` proves at runtime that a spawned Soul teammate can invoke the real
  `glob` tool on the host running the suite, including Windows.
- The DSH-side classification of ripgrep's I/O exit codes is outside this package and is tracked in
  the harness repository; this package does not patch it.

## Remediation runtime

`smoke/remediation-runtime.mjs` is the focused real-runtime harness. It boots fresh headless CLI
processes with scripted models, and never installs or repairs the real profile. The direct
`tools.execute` probes resolve a step tool set first, because `spawn_teammate` and
`list_agent_souls` are per-Agent registry entries in DSH 0.3.0. It primes two real plugin stores in separate processes before concurrently spawning through
a shared absolute bindings file, then uses actual process recreation to check cold resume and
fail-closed missing-binding behavior. It also invokes `get_orchestrator` through the registered
tools/results pipeline for bundled, valid-workspace, and invalid-workspace definitions, checks exact
source/path results and unchanged digests, and observes writes during the read. The model adapter is
a fixture: this is runtime evidence, not model-quality, paid-provider, or rendered-browser evidence.

By default it creates a fresh random `mkdtemp` run root under the OS temporary directory and retains
it. When `QAS_RUN_ROOT` is set, use a new disposable directory outside both checkouts; it is created
when absent and canonicalized with `realpath` before any expected workspace path is derived. Both a
canonical root and a symlink-prefixed root (for example a `/tmp/...` path on macOS) are supported and
produce the same exact-path assertions. Each invocation creates a fresh random `mkdtemp` work
directory under `runtime-focused/` and a matching retained `evidence/runtime-focused/` tree rather
than rewriting an earlier attempt.

```sh
QAS_RUN_ROOT="$(mktemp -d)" \
DSH_CHECKOUT=/path/to/deepseek-harness \
node smoke/remediation-runtime.mjs --target candidate --only all
```

The candidate run on **2026-11-13** passed **179/179** checks with **2/2 suites** on a fresh
disposable root. Each run writes `summary.json` with `status`
(`PASS`/`FAIL`), `complete`, `incompleteSuites`, `unexecutedSuites`, `runnerChecks`,
`adapterAssertions`, suite counts, per-check rows, child-process evidence, and input digests. A run
that stops at the first failure therefore reports the incomplete and unexecuted suites and cannot
read as a full pass. The readiness barriers are published atomically (temporary file plus rename),
and the runner retries an empty or partially written readiness document instead of failing with a
JSON syntax error.

The **2026-11-07 historical observation** is preserved for context: with a symlinked `/tmp/...` root
the run stopped at `F001.bundled.workspace-file-path` with **131 pass / 1 fail and 37 checks not
executed**. That historical path comparison has been fixed by canonicalizing the run root; the
current run above covers both root styles.

The historical `--target baseline` mode is obsolete: it was written against the removed roster API.
The runner now rejects any target other than `candidate` with a clear message. Use an archived
pre-0.2.2 checkout only with its matching DSH version, outside this port's verification scope.

## Current aggregate results

On 2026-12-29 against DSH `0.4.1-alpha.1` on Windows 11 Pro (Node 26.13.1), the focused suites ran
**130 tests** with **121 passed** (the same 9 pre-existing symlink-privilege/GUI-poll environment
failures below), the dual-mode smoke harness passed **112/112** (46/46 PTC + 46/46 native + 20 shared),
and `node smoke/run-windows-parity.mjs` passed **14/14**. An isolated Web profile boot on the same
checkout mounted the plugin and `connection:authentication` child cleanly, served the combined
browser bundle containing the `settings.agentSoul` page, and answered `GET /agent-soul/overview`
with HTTP 200 under cookie authentication (only the unrelated `deepseek-account-notifications`
entry stayed pending because the harness intentionally disables `deepseek-account`).

On 2026-12-15 against DSH `0.3.0-rc.2` on Windows 11 Pro (Node 26.13.1), the focused suites ran
**130 tests** with **121 passed** (the 9 failures are the pre-existing symlink-privilege/GUI-poll
environment failures above), and the direct-tree smoke harness passed **65/65**.

On 2026-11-16 the focused suites ran **129 tests**: **120 passed**, and this Windows host again
reported only the pre-existing symlink-privilege/GUI-poll environment failures in unrelated suites
(9 on this run). The new `smoke/windows-discovery-discipline.test.mjs` (5 cases) and the existing
`smoke/windows-shell-alias.test.mjs` (14 cases) are green:

```sh
node --test smoke/*.test.mjs
```

The direct-tree smoke harness passed **65/65** on 2026-11-16 (Windows 11 Pro, Node 24.22.1) from
Team mode off, with the real `/orchestrate` command enabling Team mode before the first Lead step,
the probe teammate listing a seeded directory with the real `glob` tool, and the Lead prompt carrying
the new workspace-preparation and expected-absence rules. The optional
`node smoke/run-windows-parity.mjs` probe passed **14/14**, and the candidate remediation runtime
passed **179/179** with **2/2 suites** on a fresh disposable root. These are point-in-time results
for the named hosts and Node versions, not claims for other platforms or versions.

## Web GUI harness (Computer Use)

`smoke/run-web-gui.mjs` boots an isolated `dsh web` process with a temporary `DSH_HOME`, the
`dsh-base`/`dsh-web-app` bundles, the scripted adapter, and this package. It prints the
authenticated `/ui/?token=...` URL and keeps running until SIGINT/SIGTERM; it never touches the
live profile.

```sh
node smoke/run-web-gui.mjs
# then open the printed URL with Computer Use
```

The scripted session is driven from the browser: open a new Session, send a prompt, and the fixture
spawns `probe-1`; Settings → Agent Soul then shows the live Team and member count. The CUA pass
verifies the overview, soul list/editor save, orchestrator tab, default-souls toggle, and the
base-row/health status. Screenshots and the captured URL live under `smoke/evidence/gui-022/`
(gitignored).

Computer Use needs Accessibility and Screen Recording permission for the DSH helper. Check
`cua.getCapabilities()`; if either permission is false, grant it in the DSH Computer Use
permission page or macOS System Settings before testing. Without the grant the GUI pass is blocked,
not passed.

## Explicitly unrun or outside this evidence

- **Baseline remediation:** unsupported on DSH 0.3.0; the runner rejects it.
- **Rendered browser behavior:** covered separately by `smoke/run-web-gui.mjs` and Computer Use;
  the focused `node:test` suites remain source/route-contract tests.
- **Real providers and model quality:** not exercised; scripted fixtures establish no paid-provider,
  credential, network-syscall, or model-quality evidence.
- **Full orchestration lifecycle:** Orchestrator mode is not activated end to end; its command
  registration is asserted, and rollback/doctrine behavior is covered at the handler seam with an
  in-memory Agent double.
- **Live Windows or PowerShell:** maintainer-run Windows 11 Pro sessions on 2026-11-09 exercised
  installation, the full-matrix `software-engineer` path, and the spawn/apply shell-alias path for
  the three reduced-matrix souls (each child bound `pwsh` for its declared `bash`, with no warnings).
  The GUI alias path and orchestrator tools matrix were not exercised there; the repeatable
  `smoke/run-windows-parity.mjs` probe still simulates the inverted composition on macOS with a
  test-only stand-in `pwsh` tool and does not itself run Windows or PowerShell.
- **Other operating systems or Node versions:** not run.
- **Full DSH repository suite:** outside this plugin package's scope.
