<p align="center"><img src="docs/media/logo.png" width="340" alt="RepoStride"></p>

# Save tokens. Save time. Give your coding agent memory.

Ask your agent to change shipping rates today. Open a fresh chat next week and it may spend tokens finding the same files and tests all over again.

**RepoStride remembers what worked in this project.** When a familiar task comes back, it can give your agent a short reminder so it can get to the fix sooner.

**Claude Code · Codex · [DeepSeek Harness (experimental)](#deepseek-harness-experimental)**

Open source · Local memory · No required AI model or RepoStride subscription

![Two successful sessions teach RepoStride which test to run when postage changes.](docs/media/tour.gif)

[12-second demo](https://github.com/parth271216/RepoStride/releases/download/v10.2.0-beta.4/RepoStride-wide.mp4) · [Vertical video](https://github.com/parth271216/RepoStride/releases/download/v10.2.0-beta.4/RepoStride-vertical.mp4) · [Connect your agent](#connect-your-agent) · [Token measurements](#how-many-tokens-can-i-save) · [MIT license](LICENSE)

## Quick start

Try the demo with Node.js 20+ and npm.

```sh
npx repostride@latest tour
```

This downloads the [current beta](https://www.npmjs.com/package/repostride), simulates two edits and runs real tests in a temporary folder. No API key, model download or chat access required.

Prefer to inspect the code? [Download the source](https://github.com/parth271216/RepoStride/archive/refs/heads/main.zip), extract it and run `npm start` from the source folder.

## What happens when you come back a week later?

> **The more recurring work you do within the same project, the more useful RepoStride can become.**

![Day 1, learn from a passing test. Day 3, confirm in a second session. Day 7, recall a matching workflow. Day 30, reuse more verified workflows.](docs/media/memory.svg)

Imagine you’ve connected your agent to an online store. The dates are examples. What matters is how often you repeat the work.

| When | You ask | What RepoStride can do |
|---|---|---|
| Day 1 | “Change shipping rates.” | Record that the agent edited `shipping.js` and passed `shipping.test.cjs`. |
| Day 3 | “Adjust postage again.” | Confirm the same file and passing test in a second independent session. |
| Day 7 | “Update postage.” | Point a fresh chat to the file and test if the match is clear and the files are still current. |
| Day 30 | “Fix the returns fee.” | Recall a separate returns workflow if you’ve repeated that work too. Otherwise it can stay quiet. |

### What does it save?

**Without a reminder**, your agent may search the repo, read several files and look up the test command. **With a match**, it can start with one line from the demo.

```text
Prior: edit shipping.js → node --test shipping.test.cjs
```

That hint costs about **15 tokens** by a rough estimate. Skipping a search can save time and keep long results out of the conversation. The agent still needs to inspect the code and test the change. If it searches anyway, the hint adds overhead.

You don’t have to say “remember this.” Claude Code and Codex can learn and recall automatically with active hooks. DeepSeek Harness learns supported workflows automatically and recalls them on request.

## Connect your agent

| Agent | Install and connect | Recall |
|---|---|---|
| Claude Code | Run `npm install -g repostride`, then `repostride init --agent claude` in your project. | Automatic with hooks enabled |
| Codex | Run `npm install -g repostride`, then `repostride init --agent codex` in your project. | Automatic with hooks enabled |
| [DeepSeek Harness](#deepseek-harness-experimental) (experimental) | Select **Add plugin → Official npm registry**, enter `repostride`, click **Install**, then restart Harness. | Ask for `repostride_recall` |

All three learn from supported local workflows. Review any hook prompts before enabling them in a trusted project.

## How many tokens can I save?

**78,463 fewer total tokens across three small repeat tasks** in an earlier Codex trial. We preloaded matching workflows. Codex ran six shell commands with memory and nine without it. This small trial cannot predict your savings or how much faster a task will finish.

| Earlier Codex trial | Plain Codex | With memory | Total token change | Uncached input change |
|---|---:|---:|---:|---:|
| [3 seeded repeat tasks](bench/repeat102b.json) | 215,255 | 136,792 | **36.45% fewer** | 32.48% fewer |

Both sides passed the targeted checks. Each task ran once per side using an earlier build called Reflex. Unfamiliar work may see little benefit or extra overhead. These figures include cached input in the totals and **do not measure money saved**. [See every result, including unfamiliar bug fixes, and the limits of the comparison](BENCHMARKS.md).

## Use it in your project

Install the beta once, then run `repostride start` inside a trusted project.

```sh
npm install -g repostride
repostride start
```

Open the printed local link to see workflows and usage. By default, RepoStride scans Git and recent local Claude Code and Codex logs for this project. Use `repostride start --no-history --no-git` to skip both scans. Press Ctrl+C to stop the dashboard.

**Starting the dashboard leaves agent settings unchanged.** Pick how you want to use memory.

| Goal | Command |
|---|---|
| Preview a hint locally | `repostride decide "Fix login.js"` |
| Run a Codex task with edits enabled | `repostride codex --write "Fix login.js"` |
| Set up Claude Code hooks | `repostride init --agent claude` |
| Set up Codex hooks | `repostride init --agent codex` |
| Inspect recorded token counts | `repostride usage` |

Replace `login.js` with a real file. Review hook permissions before enabling them. Your usual provider charges apply when you invoke an agent. [Setup and removal](docs/GUIDE.md#learn-from-work) · [Other agents via MCP](#agent-compatibility)

### Upgrading from Beta 2 or Beta 4

After installing Beta 5, run `repostride init --agent codex` or `repostride init --agent claude` again in each connected project. Restart the agent and review the updated hooks. RepoStride preserves the previous runtime and your workflow memory.

Run `repostride verify` after a prompt and a tool call. It distinguishes missing events from a prompt that produced no hint. A returned hint does not prove the agent displayed or used it. If hooks are unavailable, run `repostride decide "Update postage"` with your own task for a manual preview.

## When does RepoStride help?

- **Repeated fixes.** Two independent successful sessions can establish a workflow. A short reminder points to the file and test. Changed files or conflicting evidence can suppress it.
- **First session in a familiar repo.** Local chat history may reveal previous checks. Git and current imports can suggest a test to inspect. These hints are marked unverified.
- **Noisy commands.** Try `repostride run -- git ls-files` to group repeated directory prefixes. Only supported, wrapped output gets shortened. [Output settings](docs/GUIDE.md#shorter-command-output)
- **Brand-new work.** A missing hint is normal. If the agent already knows where to look, there may be little to save.

## Agent compatibility

Claude Code and Codex have built-in integrations. Other local stdio MCP clients can request workflows and plans. MCP alone does not import their history or teach RepoStride new workflows. [MCP setup and untested clients](docs/GUIDE.md#agent-compatibility)

### DeepSeek Harness (experimental)

Select **Add plugin → Official npm registry**, enter `repostride` and click **Install**. Restart Harness and open a trusted project. We verified that Harness installed [10.2.0-beta.4](https://www.npmjs.com/package/repostride/v/10.2.0-beta.4) by name in a clean profile. Alternatively, extract the [plugin ZIP](https://github.com/parth271216/RepoStride/releases/download/v10.2.0-beta.4/RepoStride-Harness-beta4.zip) and select its `package` folder in **Add plugin**. Keep the folder in place.

Ask “Use repostride_recall to find the test for updating postage.” Substitute a recurring task from your own project. The tool uses the session workspace and returns a short hint or a no-match message. While enabled, the plugin automatically records local workflow evidence in the project’s private .repostride folder. It learns from successful str_replace_editor edits followed by supported foreground bash tests in the same completed turn. Two independent sessions must agree. It skips remote workspaces, does not import old Harness chats and never runs suggested commands itself. Recall is on demand. We tested simulated sessions with real test commands in Harness 0.3.0-rc.4. Live DeepSeek conversations and savings remain unverified. Tool calls and results can consume tokens. Review suggestions before use.

## Frequently asked questions

### Does learning cost tokens?

Local indexing and matching use no model tokens. Hints, tool results and any follow-up work your agent sends to a model can cost tokens. Your usual agent fees still apply.

### Can I switch agents?

Supported integrations can use the same local workflow memory in the same checkout. Each agent needs its own setup. A new clone does not automatically inherit your private memory.

### Why did I get no reminder?

A weak match, conflicting evidence or changed files can make RepoStride stay quiet. Run `repostride verify` to check whether Claude Code or Codex hooks are firing.

### What stays local?

Indexing runs locally without a paid AI call. RepoStride may read metadata from other local logs to identify the project. Keep the unencrypted `.repostride/` folder private. Your agent may send suggested paths and commands to its model provider. [History controls](docs/GUIDE.md#control-your-history) · [Privacy and limits](docs/GUIDE.md#limits-and-privacy)

## Help us find where it wastes tokens

Did your agent search again after getting the right hint? [Report a missed or unnecessary reminder](https://github.com/parth271216/RepoStride/issues/new?template=recall.md) with a small fictional example. Please leave out private code and chat logs.

[Contribute](CONTRIBUTING.md) · [User guide](docs/GUIDE.md) · [Release notes](https://github.com/parth271216/RepoStride/releases)
