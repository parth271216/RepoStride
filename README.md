<p align="center"><img src="docs/media/logo.png" width="340" alt="RepoStride"></p>

# Spend fewer tokens rediscovering the same tests

**RepoStride gives Claude Code and Codex local memory for recurring coding tasks.** When your agent has already found the right file and passed the same test twice, it can start the next fix with a short reminder.

[Try the demo](#quick-start) · [See token measurements](#how-many-tokens-can-i-save) · [Connect your agent](#use-it-in-your-project) · [MIT license](LICENSE)

## What does it save?

Say you ask Codex to **“Update postage.”** Last time, it searched the repository to find the shipping module and its tests. This time, RepoStride can give it one line.

```text
Prior: edit shipping.js → node --test shipping.test.cjs
```

That line costs about **15 tokens** in the offline demo. If the agent follows it, it can skip a broad search and keep the results out of its context. It still needs to inspect the code and test the fix. If it searches anyway, the hint can cost extra.

![Offline demo with simulated edits. After two passing sessions, RepoStride suggests the shipping check. Changing the file suppresses the hint.](docs/media/tour.gif)

## Quick start

Run this with **Node.js 20+ and npm**. It downloads the pinned beta from GitHub, simulates two edits and runs real tests in a temporary folder. No API key, model download or chat access required.

```sh
npx https://github.com/parth271216/RepoStride/releases/download/v10.2.0-beta.2/repostride-10.2.0-beta.2.tgz tour
```

Prefer to inspect the code? [Download the source](https://github.com/parth271216/RepoStride/archive/refs/heads/main.zip), extract it and run `npm start` from the source folder.

## How many tokens can I save?

**The biggest difference we saw was on tasks the agent had done before.** In three small exercises with matching workflows already in memory, Codex ran six shell commands instead of nine. On three unfamiliar bugs, total usage barely changed and uncached input increased.

| Earlier Codex trials | Plain Codex | With memory | Total token change | Uncached input change |
|---|---:|---:|---:|---:|
| [3 seeded repeat tasks](bench/repeat102b.json) | 215,255 | 136,792 | **36.45% fewer** | 32.48% fewer |
| [3 unfamiliar bug fixes](bench/cold102.json) | 230,520 | 230,132 | **0.17% fewer** | 23.42% more |

Both sides passed the targeted checks. Each task ran once per side using earlier versions called Reflex. The trials used different builds and tasks. These figures include cached input in the totals and **do not measure money saved**. [See every result and the limits of the comparison](BENCHMARKS.md).

## Use it in your project

Install the beta once, then run `repostride start` inside a trusted project.

```sh
npm install -g https://github.com/parth271216/RepoStride/releases/download/v10.2.0-beta.2/repostride-10.2.0-beta.2.tgz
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

## When does RepoStride help?

- **Repeated fixes.** Two independent successful sessions can establish a workflow. A short reminder points to the file and test. Changed files or conflicting evidence can suppress it.
- **First session in a familiar repo.** Local chat history may reveal previous checks. Git and current imports can suggest a test to inspect. These hints are marked unverified.
- **Noisy commands.** Try `repostride run -- git ls-files` to group repeated directory prefixes. Only supported, wrapped output gets shortened. [Output settings](docs/GUIDE.md#shorter-command-output)
- **Brand-new work.** A missing hint is normal. If the agent already knows where to look, there may be little to save.

## Agent compatibility

Claude Code and Codex have built-in integrations. Other local stdio MCP clients can request workflows and plans. MCP alone does not import their history or teach RepoStride new workflows. [MCP setup and untested clients](docs/GUIDE.md#agent-compatibility)

## What stays local?

Indexing runs locally without a paid AI call. RepoStride may read metadata from other local logs to identify the project. Keep the unencrypted `.repostride/` folder private. Your agent may send suggested paths and commands to its model provider. [History controls](docs/GUIDE.md#control-your-history) · [Privacy and limits](docs/GUIDE.md#limits-and-privacy)

## Help us find where it wastes tokens

Did your agent search again after getting the right hint? [Report a missed or unnecessary reminder](https://github.com/parth271216/RepoStride/issues/new?template=recall.md) with a small fictional example. Please leave out private code and chat logs.

[Contribute](CONTRIBUTING.md) · [User guide](docs/GUIDE.md) · [Release notes](https://github.com/parth271216/RepoStride/releases/tag/v10.2.0-beta.2)
