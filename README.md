---
description: "Markdown-defined personas, enforced tool permissions, model routes, slash commands, and optional orchestration for DSH Agent Teams."
kind: "package-bundle"
---

# ![Agent Soul for DSH Agent Teams — Define teammates in Markdown](docs/images/agent-soul.svg)

**Agent Soul** is a plugin for DeepSeek Harness (DSH). It gives your Team Lead a catalog of specialists. Ask a researcher for a cited briefing, send an engineer a failing test, or have a verifier check a proposed fix.

Each **Soul** is a Markdown file. Its body becomes the teammate’s system instructions. Its YAML header controls which tools the teammate can use, which model it runs, and whether it starts fresh or inherits conversation history.

[Quick start](#quick-start) · [Meet the team](#bundled-specialists) · [Write a Soul](#writing-souls) · [Orchestrate](#orchestrator-mode) · [Troubleshooting](#troubleshooting) · [Full reference](docs/REFERENCE.md)

![A release research request goes to the Lead, who selects the researcher Soul. DSH applies its role, tools and model. The researcher reports findings and sources back to the Lead.](docs/images/delegation.svg)

## Quick start

You'll need **DSH `0.4.1-alpha.1`** or a newer `0.4.x` release (fully compatible with DSH `0.4.1-alpha.1`, including Agent Mode / `run_code` and Legacy native tools), **Node.js 24.22.3+ on 24.x or 26.13.1+**, and the `@deepseek-ai/dsh-base` profile composition. Keep the shipped `tool-agent-team` row enabled. It provides the shared task board.

### 1. Install the bundle

Clone the repository or unpack a [release](https://github.com/Sicaduj/dsh-agent-soul/releases) on the machine running DSH.

```sh
git clone https://github.com/Sicaduj/dsh-agent-soul.git
```

Use DSH’s `plugin_manager` tool with the absolute path to the directory containing [package.json](package.json).

```js
plugin_manager({
  action: "install_bundle",
  target: "/absolute/path/to/dsh-agent-soul",
})
```

The bundle includes six Souls and a default orchestration plan. You can use the Lead’s existing model without a separate service or build step.

### 2. Enable Agent Teams

In the **Session model menu**, turn on **Use Agent Teams**. In DSH Web, refresh the page and open **Settings → Agent Soul → Souls**. In a clean workspace you should see six bundled entries with **Generalist** selected as the default.

Using a headless profile? The editor requires DSH Web. With Teams enabled, ask the Lead to call `list_agent_souls` to check the catalog.

### 3. Try a first delegation

Open a session in the cloned repository and send this message to the Lead.

> Ask the generalist to read package.json and cordis.patch.yml. Report the package version and the profile row this bundle adds. Cite both files and make no changes.

For this checkout, expect **`0.7.0`** and **`agent-soul-team`**. The Lead uses `spawn_teammate` to start the specialist. If it omits `agent_type`, the configured default Soul takes the assignment.

> [!IMPORTANT]
> While Agent Teams or orchestrator mode is active, every new teammate needs a valid Soul. Generic `subagent` and `subagent_fork` calls are blocked. With both modes off, standard DSH delegation works as usual.

## Bundled specialists

All six inherit the Lead’s model by default. Select a name to read the exact instructions and tool list.

| Soul | Example assignment |
| --- | --- |
| [Generalist](agents/generalist.md) · default | Trace where a configuration value comes from. |
| [Researcher](agents/researcher.md) | Compare release notes and cite the changes that affect an upgrade. |
| [Software engineer](agents/software-engineer.md) | Reproduce a failing test, fix the bug, and rerun the test. |
| [UI/UX tester](agents/ui-ux-tester.md) | Walk through a running app and document keyboard or layout issues. |
| [Adversarial red-team verifier](agents/adversarial-red-team-verifier.md) | Independently check a candidate fix against the acceptance criteria. |
| [Scribe](agents/scribe.md) | Turn verified behavior into a migration guide. |

The Lead can select any Soul. **UI/UX tester** also ships with a direct slash command. With Agent Teams enabled, a running app, and computer-use tools available, try this in chat.

```text
/ui-ux-tester Check keyboard navigation in the open Settings page. Report any focus traps with reproduction steps. Do not save changes.
```

## Writing Souls

In **Settings → Agent Soul**, open a bundled Soul and choose **Duplicate**. Edit the copy, check **What the teammate will receive**, and save. The next teammate you start with that Soul gets the new instructions.

For a file-based example, save the following as `.dsh/agents/docs-checker.md` in your workspace.

```markdown
---
name: docs-checker
description: Checks local Markdown links and reports missing files.
tools: [read, glob, grep]
context: fresh
user-invocable: true
---

## Role Definition
Check relative file links in the Markdown files named in the task.

## Hard Rules
Resolve each path from the linking file's directory. Skip external URLs.
Leave all files unchanged.

## Output Format
List the source file, broken link, and expected path for each missing file.
If all targets exist, report how many links you checked.
```

Open a new Lead session with Teams enabled and try `/docs-checker Check README.md`. Saving through the editor also updates commands in the live Lead session.

- **Tools** restrict which inherited tools DSH exposes. Team collaboration tools remain available. A tool list alone cannot guarantee read-only access if it includes a shell.
- **Context** defaults to a fresh start. Choose `fork` to inherit completed turns.
- **Model** inherits the Lead’s route unless you specify another available model.
- **Commands** are optional. Omit `user-invocable` to leave selection to the Lead.

[All Soul options](docs/SOUL-OPTIONS.md) · [Frontmatter syntax](docs/REFERENCE.md#frontmatter-reference) · [Validation and fixes](docs/REFERENCE.md#validation-and-fixes)

## Orchestrator mode

The **Orchestrator** is a set of instructions for the Lead in your current session. You give it one goal. The Lead breaks the work into assignments, tracks dependencies on the Team task board, and decides whether the results meet your requirements. Each teammate still uses its own Soul.

**When is it worth using?** If you want a single research brief, ask the Lead for a researcher directly. If a bug fix needs a regression test, independent review, and updated docs, orchestration helps keep those steps in order. The verifier checks the exact patch the engineer produced, and the scribe can wait until the behavior is confirmed.

### Start the Orchestrator

After installing the bundle, enter this command in a **Lead session**. It turns on Agent Teams automatically and loads the [bundled instructions](defaults/orchestrator.md) unless your workspace supplies its own.

```text
/orchestrate
```

Look for **ORCHESTRATOR MODE ACTIVE**, then send your task. The activation message shows the definition path, model, review policy, and retry budget. This illustration shows an abbreviated response with the bundled defaults.

![The /orchestrate command activates Agent Teams, keeps the Lead’s model and selects strict review by default.](docs/images/orchestrator-start.svg)

You can also **start and assign work in one message**. Include the outcome, the evidence you want, and any limits on what the team may do.

```text
/orchestrate Fix the failing import test. Add a regression test for missing files and have a verifier check the patch independently. Keep changes local and report which tests passed.
```

Run **`/orchestrate off`** to turn off both orchestrator mode and Agent Teams in that session.

### How the team reviews a fix

![The Lead defines success, the engineer returns a tested patch, and the verifier checks it independently. The Lead can proceed to final checks, request a revision, or pause dependent work.](docs/images/orchestrator-review.svg)

Imagine the engineer fixes the import and the original test passes. The verifier discovers that the new test still passes when the fix is removed. That matters because the test would miss the same bug if it returned.

| Verifier’s verdict | What the Lead does under strict review |
| --- | --- |
| **REVISE** | Sends the finding back to the engineer. The engineer strengthens the test, demonstrates that it catches the bug, and returns the revised patch for another review. |
| **BLOCKED** | Pauses dependent work if a required check cannot run. Records what’s missing and asks for help if a decision or access is needed. |
| **PASS** | Checks the evidence against your requirements, runs final integration checks, and reports the outcome and any remaining gaps. |

The bundled instructions call for planning first, strict review, up to 20 corrective cycles per work item, and a pause on fatal errors. **These are instructions the Lead follows.** There’s no automatic retry service or guarantee that checks will pass.

To customize the workflow, open **Settings → Agent Soul → Orchestrator**. After saving changes, run `/orchestrate` again to apply them to the current Lead.

[Orchestrator settings](docs/REFERENCE.md#orchestrator-frontmatter) · [Coordination map](docs/orchestration/01-coordination-map.svg) · [Full lifecycle](docs/orchestration/02-orchestration-lifecycle.svg) · [Review and recovery](docs/orchestration/03-gate-and-recovery.svg)

## Configuration

| Default location | What belongs there |
| --- | --- |
| [`agents/`](agents/) | Packaged Souls shared across workspaces. |
| `.dsh/agents/` | Workspace Souls. A matching name overrides the packaged definition. |
| `.dsh/agent-soul/orchestrator.md` | Workspace instructions that override the bundled orchestration plan. |
| `.dsh/agent-soul/` | Plugin-managed bindings for resumed teammates and the default Soul preference. |

Packaged definitions are read-only by default. Edits made with `bundledEditable` affect every workspace using that installation and can disappear on update. Use a workspace copy for project-specific changes.

[Profile settings](docs/REFERENCE.md#configuration) · [Upgrading](docs/REFERENCE.md#upgrade-notes) · [Durability and recovery](docs/REFERENCE.md#durability-and-recovery)

## Troubleshooting

| Symptom | What to check first |
| --- | --- |
| The Lead cannot see `spawn_teammate` | Enable **Use Agent Teams** in the current session. Ask the Lead to run `manage_agent_souls({ action: "diagnose" })` to check the base row. |
| The Settings page is missing | Confirm you’re using DSH Web and refresh after installing or reloading the bundle. |
| A slash command is missing | Check **User-invocable** and the card’s command status. Only `/ui-ux-tester` ships enabled among the six Souls. |
| A spawn fails without `agent_type` | Choose a valid **Default Soul** in Settings or name a specialist explicitly. |

[More troubleshooting](docs/REFERENCE.md#troubleshooting) · [Known limitations](docs/REFERENCE.md#known-limitations)

## Development and testing

Run the focused tests from the repository root with a supported Node.js version. They require no provider key.

```sh
node --test smoke/*.test.mjs
```

See the [smoke guide](smoke/README.md) for end-to-end checks with a DSH source checkout, the [runtime guide](docs/INTERNALS.md) for plugin architecture, and the [GUI guide](docs/GUI-INTERNALS.md) for the editor and API.
