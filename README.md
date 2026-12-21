![RepoStride — Your agent found the right test. Remember it.](docs/media/cover.png)

# RepoStride

Local workflow memory for Claude Code and Codex. After two successful sessions, RepoStride can remind your agent which file to edit and which test to run. If the file changes, it withholds the old reminder.

**Node.js 20+** · **MIT** · **No required dependencies** · **No model download for indexing**

[Try it](#quick-start) · [Connect your agent](docs/GUIDE.md) · [Read the benchmarks](BENCHMARKS.md)

![Animated offline tour with simulated edits. Two passing sessions lead to a shipping test hint. A later file change suppresses it.](docs/media/tour.gif)

## Quick start

With Node.js 20+ and npm, try the demo without installing a global command. npm downloads the pinned GitHub release and runs the tour in a temporary project. It leaves your chats alone.

```sh
npx https://github.com/parth271216/RepoStride/releases/download/v10.2.0-beta.2/repostride-10.2.0-beta.2.tgz tour
```

Prefer to inspect the code first? [Download the source](https://github.com/parth271216/RepoStride/archive/refs/heads/main.zip), extract it and run the offline tour from the extracted folder.

```sh
npm start
```

To use the CLI from any folder, run `npm install -g .` once from this source directory. Then open a trusted project and run one command.

```sh
repostride start
```

Open the printed local link to see your workflows, past tests and recorded token counts. Press Ctrl+C to stop. Use `repostride start --no-history` to skip local chat discovery, or add `--no-git` to skip Git history.

**Privacy** — By default, start reads recent local Claude Code and Codex logs for this project and stores an index under `.repostride/`. Keep that folder private. Starting the dashboard does not activate agent hooks. The new name uses a separate data folder. Old Reflex settings and memory are not migrated automatically.

## Agent compatibility

| Client | What works |
|---|---|
| Claude Code and Codex | Built-in project hooks and local session history discovery. [Set up hooks](docs/GUIDE.md). |
| Other clients with local stdio MCP support | Request a workflow or plan from an initialized project. MCP alone does not record new workflows or import the client's history. |

We haven't verified Cursor, Windsurf, Gemini CLI, GitHub Copilot, Cline or Antigravity individually. If your client can launch a local MCP server, try the configuration below.

<details>
<summary>Connect a local MCP client</summary>

After installing the CLI, run `repostride init` in your trusted project. Use `repostride init --no-history` to skip local chat discovery.

In the client's MCP settings, choose **stdio**, set the command to `repostride`, and supply two separate arguments, `mcp` and the absolute project path. For example, a client that accepts an `mcpServers` object might use this configuration:

```json
{
  "mcpServers": {
    "repostride": {
      "command": "repostride",
      "args": ["mcp", "/absolute/path/to/project"]
    }
  }
}
```

Replace the example path. Check that the client lists `repostride_recall` and `repostride_plan`. A lookup can return an empty result when evidence is weak. Your client may send returned paths or commands to its model provider.

</details>

## Use it in a project

Preview a suggestion for a file in your project. The second command starts Codex with permission to edit the workspace and uses your ordinary provider account.

```sh
repostride decide "Fix login.js"
repostride codex --write "Fix login.js"
```

For automatic agent integration, review the [hook setup](docs/GUIDE.md). For a sample map without your data, run `repostride ui --demo`.

## What happens on day one

Suppose two prior sessions edited `login.js` and passed `node --test behavior.test.js`. The test filename gives little away. When you ask to fix login, RepoStride can suggest the test before you teach it a phrase.

```text
Past checks (unverified): login.js / behavior.test.js
```

- **Discover.** RepoStride builds a file and Git index and scans supported local JSONL logs. It checks the recorded working directory against the real project path. A matching folder name alone is insufficient.
- **Reconstruct.** RepoStride pairs supported read, edit and test actions with their results. A routine needs an edit, a successful test result, a recognizable passing summary and a session ID. Copied logs with the same ID count once. A partial link can appear for review without qualifying as a routine.
- **Suggest.** A history hint requires the same routine in two distinct sessions, one unambiguous target and unchanged tracked files. A recognized failed result blocks that test while present in the scan. A hint contains test paths and optionally the source name, capped at 24 estimated tokens or your lower limit. RepoStride never runs historical commands automatically.
- **Verify.** Past results describe an earlier checkout. They stay separate from live verified workflows. Live evidence and current direct test imports take priority. If the evidence is weak, you may see no suggestion.

## Control your history

| Command | Effect |
|---|---|
| `repostride history` | Preview a scan without writing the results |
| `repostride history --show` | Inspect saved routines without rescanning logs |
| `repostride history --save` | Refresh the index once |
| `repostride ui --history` | Show the local map and refresh history every minute |
| `repostride history --watch` | Refresh every minute without a dashboard |
| `repostride history --clear` | Remove this project's history index |

Press Ctrl+C to stop a watcher before clearing. Watchers run only while the command is active. They reuse unchanged records and reparse changed files. No service starts at login. An older `repostride setup` invocation still skips chat discovery unless you add `--history`.

## Limits and privacy

Discovery checks up to 100 recent files per client, 8 MiB per file and 32 MiB per client, within a bounded directory search. It may read logs for other projects locally to check metadata. The default roots are `~/.codex/sessions` and `~/.claude/projects`. The corresponding environment overrides are `CODEX_HOME` and `CLAUDE_CONFIG_DIR`. Missing metadata, unusual formats, subdirectory sessions, unsupported tools, shell chains and parallel operations can leave gaps. This beta focuses on JS, TS and Python sources with recognized Node or pytest checks.

The history index stores relative file paths, supported commands, hashed identifiers, fingerprints and scan metadata in `.repostride/history.json`. It excludes prompt text, raw transcripts, source contents and command output. Keep `.repostride/` private. Storage is local and unencrypted. The index expires after seven days without refresh. Clearing it leaves original chats, live workflow memory and the Git index intact.

## Evidence

![Early Reflex trials. Total tokens fell 36.45% on three seeded exercises and 0.17% on three unfamiliar fixes.](docs/media/results.png)

On the unfamiliar fixes, uncached input rose 23.42%. These small trials used different builds of Reflex, the project’s previous name. They cannot predict your bill. Compare the [repeat-task logs](bench/repeat102b.json) and [cold-start logs](bench/cold102.json).

[Read the benchmark report](BENCHMARKS.md) for real repository scans, controlled repair trials and limitations. A reminder can use more tokens than it saves. No billing reduction is promised.

[User guide](docs/GUIDE.md) · [License](LICENSE) · Run `repostride help all` for advanced commands.

## Help improve recall

Found a missed hint or a wrong test? [Share a minimal example](CONTRIBUTING.md) with fictional paths. Please leave out your chat history and local memory files.
