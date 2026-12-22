<p align="center"><img src="docs/media/logo.png" width="340" alt="RepoStride"></p>

# Stop paying for your AI to rediscover the same code.

**Give your coding agent memory. Reduce repeated work. Save tokens.**

RepoStride remembers which files and tests worked together in Claude Code, Codex and [DeepSeek Harness](#deepseek-harness-experimental). After two successful sessions, a short local reminder can help your agent skip the same search next time.

**36.45% fewer total tokens** across [three small repeat tasks](#how-many-tokens-can-i-save) in an earlier Codex trial with matching history preloaded. Each task ran once per side. Savings vary, and unfamiliar tasks can use more tokens.

[12-second demo](https://github.com/parth271216/RepoStride/releases/download/v10.2.0-beta.4/RepoStride-wide.mp4) · [Vertical video](https://github.com/parth271216/RepoStride/releases/download/v10.2.0-beta.4/RepoStride-vertical.mp4)](https://github.com/parth271216/RepoStride/releases/download/v10.2.0-beta.2/RepoStride-demo-13s.mp4) · [Try it locally](#quick-start) · [See token measurements](#how-many-tokens-can-i-save) · [Connect your agent](#use-it-in-your-project) · [MIT license](LICENSE)

## What does it save?

Say you ask Codex to **“Update postage.”** Last time, it searched the repository to find the shipping module and its tests. This time, RepoStride can give it one line.

```text
Prior: edit shipping.js → node --test shipping.test.cjs
```

That line costs about **15 tokens** in the offline demo. If the agent follows it, it can skip a broad search and keep the results out of its context. It still needs to inspect the code and test the fix. If it searches anyway, the hint can cost extra.

![RepoStride recalls the shipping test after two successful sessions. Try npx repostride tour.](docs/media/tour.gif)

## Quick start

Run this with **Node.js 20+ and npm**. It downloads the [current beta from npm](https://www.npmjs.com/package/repostride), simulates two edits and runs real tests in a temporary folder. No API key, model download or chat access required.

```sh
npx repostride tour
```

Prefer to inspect the code? [Download the source](https://github.com/parth271216/RepoStride/archive/refs/heads/main.zip), extract it and run `npm start` from the source folder.

### Connect your agent

| Agent | Install and connect | Recall |
|---|---|---|
| Claude Code | Run `npm install -g repostride`, then `repostride init --agent claude` in your project. | Automatic with hooks enabled |
| Codex | Run `npm install -g repostride`, then `repostride init --agent codex` in your project. | Automatic with hooks enabled |
| [DeepSeek Harness](#deepseek-harness-experimental) (experimental) | Select **Add plugin → Official npm registry**, enter `repostride`, click **Install**, then restart Harness. | Ask for `repostride_recall` |

All three learn from supported local workflows. Review any hook prompts before enabling them in a trusted project.

## How many tokens can I save?

**Token savings vary depending on the task and what your agent searches.** The biggest difference we saw was on tasks the agent had done before. In three small exercises with matching workflows already in memory, Codex ran six shell commands instead of nine.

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

## What stays local?

Indexing runs locally without a paid AI call. RepoStride may read metadata from other local logs to identify the project. Keep the unencrypted `.repostride/` folder private. Your agent may send suggested paths and commands to its model provider. [History controls](docs/GUIDE.md#control-your-history) · [Privacy and limits](docs/GUIDE.md#limits-and-privacy)

## Help us find where it wastes tokens

Did your agent search again after getting the right hint? [Report a missed or unnecessary reminder](https://github.com/parth271216/RepoStride/issues/new?template=recall.md) with a small fictional example. Please leave out private code and chat logs.

[Contribute](CONTRIBUTING.md) · [User guide](docs/GUIDE.md) · [Release notes](https://github.com/parth271216/RepoStride/releases/tag/v10.2.0-beta.2)
