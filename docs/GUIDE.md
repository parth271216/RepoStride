# RepoStride user guide

**Start here** · [Try the demo](../README.md#quick-start) · [Connect your agent](#learn-from-work) · [Measure token use](#measure-token-use) · [Control your history](#control-your-history)

RepoStride can save tokens when a short hint lets an agent skip a larger search result. A hint that the agent ignores adds input. Check what the agent actually did before drawing conclusions from a token count.

## Pick a starting point

| I want to… | Start with |
|---|---|
| See the idea without sharing my chats | Run `npm start` from the downloaded source |
| Find useful tests from past sessions | Run `repostride start` in the project and open the printed URL |
| Skip chat discovery | Run `repostride start --no-history` in a fresh project |
| Preview a reminder without calling an AI | Run `repostride decide "Fix login.js"` with a real project path |
| See recorded token use | Run `repostride usage` after metered Codex turns |
| Compare two completed runs | Run `repostride compare base.jsonl with.jsonl` |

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

## Agent compatibility

| Client | What works |
|---|---|
| Claude Code and Codex | Built-in project hooks and local session history discovery. [Set up hooks](#learn-from-work). |
| Other clients with local stdio MCP support | Request a workflow or plan from an initialized project. MCP alone does not record new workflows or import the client's history. |

We haven't verified Cursor, Windsurf, Gemini CLI, GitHub Copilot, Cline or Antigravity individually. If your client can launch a local MCP server, try the configuration below.

<details>
<summary>Connect a local MCP client</summary>

After installing the CLI, run `repostride init` in your trusted project. Use `repostride init --no-history` to skip local chat discovery.

In the client's MCP settings, choose **stdio**, set the command to `repostride`, and supply two separate arguments, `mcp` and the absolute project path. For example, a client that accepts an `mcpServers` object might use the following format.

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

## Ordering multiple checks

When checks passed together in past sessions, RepoStride lists them with commas. An arrow marks a dependency or a requested sequence. In mixed lists, `[1→3]` means check 1 precedes check 3. A comma leaves scheduling to the agent. It gives no assurance that running tests in parallel is safe.

RepoStride checks the full request for test paths you already supplied. Conflicts between an explicit sequence and a dependency suppress automatic suggestions. See the [repeated live comparison](../BENCHMARKS.md) before drawing conclusions about token savings.

## Decisions and patterns

**Project decisions.** RepoStride proposes a package manager from unambiguous package metadata or lockfiles, and selected libraries from package.json. Inspect proposals before using `repostride decisions approve packages`. An approved proposal stops appearing in hints if the evidence disappears or conflicts. You can also save your own trusted statement.

```sh
repostride decisions set auth "Use the shared session provider."
repostride decide "Fix login"
repostride decisions delete auth
```

Use a short lowercase topic, such as auth, payments, database, packages or tests. A custom topic matches its literal name. At most one relevant note can join a standard hint, within the same budget. Ambiguous topics, multi-workflow hints and restrictions can suppress it. The preview shows what would be suggested. Always review decisions when changing branches. Custom notes remain until you replace or delete them.

Decisions are plain text under `~/.repostride-decisions`, keyed by the real project path. Moving a project changes the key. Reusing a directory can reuse old decisions. Deleting the checkout does not delete them. Notes can reach your coding agent. Never store credentials or sensitive information. The dashboard shows approved topic names. Keep its URL private.

**Procedures and patterns.** Run `repostride skills` for observed inputs, changed files, verification commands, recovery evidence and steps that vary across routes. These are observations about prior runs. They cannot prove the fix or determine whether a step is safe to skip. Run `repostride patterns` to find matching steps and test paths across two or more distinct ready modules. Use `repostride patterns ID shipping` to preview a new module. All paths must already exist. No command runs and no workflow is promoted. Only supported direct tests and paths sharing a module placeholder qualify.

**Local dashboard.** Run `repostride ui` to inspect confidence scores, recent check outcomes, related modules and discovered patterns. Preview a request without calling an agent. Mute or enable individual workflows. Scores are heuristics. The demo uses fictional data and disables project previews.

## Shorter command output

Use `repostride run -- git ls-files` or `repostride run -- rg login` to group repeated directory prefixes. Selected pnpm progress lines fold in supported package commands. For a human-readable diff overview, use `repostride run --save original.diff -- git diff` with a new private output path. The raw copy is required before unchanged diff context can be folded. Never pipe the overview to a patch tool. Failed commands preserve stdout. Only selected successful commands in opt-in Claude hooks are automatically rewritten. The Codex launcher does not intercept arbitrary command output.

See [benchmarks and limitations](../BENCHMARKS.md). Run `npm test`, `npm run benchmark:skills` and `npm run benchmark:output` from source. The live comparison covers only two tasks.

## Short reminders and feedback

Short identifiers like `eq` and `gt` can participate in combined requests when a matching file and check support them. A shared test runner appears once in the hint. The default launcher appends the hint after your full prompt with no timestamps or session IDs. This keeps the prompt prefix stable. Provider caching is outside RepoStride's control.

Repeatedly ignored suggestions receive smaller budgets. After three consecutive unused suggestions or a failed check, automatic recall pauses for that workflow. Review it with `repostride memory ID` and use `repostride memory ID helpful` to reset feedback. A successful direct grouped test invocation can show that checks were used. Only a supported, individually verified test can supply new passing evidence.

For a single workflow, the launcher can compare recent metered write turns for the same prompt. It uses normal activity, including observation-only turns. It never starts extra tasks to create a baseline. A comparison requires two distinct turns with a hint and two without, all with the same learned route. RepoStride withholds that hint if both hinted runs exceed both controls by at least 20% and 512 uncached input tokens and 10% total tokens, with no reduction in commands. Different models, caching and changing project state can still affect comparisons. These thresholds are heuristics. Without enough evidence, normal matching rules apply.

Each workflow can retain up to 16 usage observations, including hashed session and prompt identifiers, timestamps, token counts, command counts and whether a reminder was sent. Only observations less than a week old influence decisions. Older entries can remain on disk. Use `helpful` to clear these observations or delete the workflow. Short or predictable prompt hashes may be guessable.

## Longer requests

Put the task in the first sentence or line, then describe the bug. For example, try `repostride decide "Fix billing and cart. Totals differ at checkout. Edit only the two implementation files. Run relevant tests."` in a project where RepoStride has learned both checks.

RepoStride can use that opening sentence to find a pair of workflows. The launcher passes your whole request to the agent. An instruction limiting edits to source files can still allow a test suggestion. A conflicting file count, a request to skip tests or an additional repair can prevent one. This is a conservative text filter. Preview the result with `repostride decide`.

## Combining checks

Suppose you usually test the cart before billing. After seeing that pair pass in the same order in two separate sessions, RepoStride can answer “Fix billing and cart” with a short suggestion.

```text
Checks (node --test): cart.test.js, billing.test.js
```

The agent decides whether to run them. RepoStride can also combine separately learned checks when project dependencies connect them. It can match a shared verb, adjacent topics or supported wording from project documentation. A shared starting sequence alone never authorizes a combination.

- Run `repostride skills` to inspect repeated steps and check order. In `repostride ui`, solid lines show dependencies. Dashed lines show repeated sequences. Select a workflow to see session counts.
- Run `repostride plan "Fix billing and cart"` to inspect the evidence or `repostride decide "Fix billing and cart"` to preview the actual reminder. Both work locally without a paid model. Existing workflows can supply dependency evidence. Ordered pairs need new observations recorded with version 8.
- Inferred combinations cover two to four targets. A conflicting order, disconnected targets, recent failures or negative feedback can suppress a hint. The Codex launcher tracks each suggested check separately after a completed turn.
- New combined reminders contain checks only. The adaptive limit is at most 65 **estimated** tokens, or your lower budget. An oversized combination is withheld. Every injected hint adds input. See the [live pilot and offline results](../BENCHMARKS.md).

## Switch agents in one project

Run `repostride setup` in a trusted project. Use the Codex launcher or connect supported hooks as described below. Reconnect older installed hooks to use version 10. After editing in one client, run these commands in that same project.

```sh
repostride handoff save "Next verify checkout totals"
repostride handoff show
```

Review the preview. In another connected client enter exactly **Continue RepoStride handoff**. Alternatively run `repostride codex "Continue RepoStride handoff"` to start a paid read-only Codex task. For other clients, paste the preview manually. Use `repostride handoff clear` to delete the saved snapshot.

The latest active session supplies up to five recent supported file paths and its last recognized check, including failures. Only the last session is selected. Check the preview if using parallel sessions. This is a continuity note, not a transcript or proof of a successful task. A changed tracked file or check invalidates the snapshot. Notes are stored locally in plain text. Keep secrets out. The snapshot is usable for 24 hours. Expiry does not delete local files. Activity records contain file paths, hashes and supported check metadata. No agent receives a handoff automatically.

## Repeated failures and usage

Three consecutive failures of the same normalized command in a session, less than ten minutes apart, trigger one warning. A successful command or edit resets the count. Supported hooks can send context to a client. The Codex launcher prints the warning locally and cannot interrupt an agent. Warnings and handoffs each obey the estimated reminder ceiling (bytes divided by four). Use `repostride budget 0` to silence both. Ordinary commands still run.

Use `repostride stats` or `repostride ui` for recorded project activity. Measured token counts require metered turns. Net byte reduction is an output estimate and does not establish billing savings. Total usage includes cached input. A shorter run can still have more uncached input.

## Try it offline

From the unzipped folder, run one command and open the local URL it prints.

```sh
node bin/repostride.mjs ui --demo
```

Click a workflow to highlight its neighbors, search by file, or delete a sample. The demo uses temporary data and never opens your project or chat history. Press Ctrl+C to stop it. For a terminal walkthrough, run `node bin/repostride.mjs tour`.

## Use it on a project

From this source folder, run `npm link` once to put the `repostride` command on your path. You can also use `node /path/to/repostride-10/bin/repostride.mjs` in place of `repostride`. In a trusted project root, replace the example filename with one of your own.

```sh
repostride setup
repostride decide "Fix sign in"
repostride related src/login.js
repostride decide "Fix src/login.js"
repostride ui
```

- **Setup** creates a private `.repostride/` directory and indexes local JS, TS and Python imports, hashed documentation terms and local Git history where available. Use `repostride setup --no-git` to skip Git. Setup and preview use zero paid model tokens. They do not run tests, install hooks, change trust or start an agent.
- **Related** lists candidate tests. **Decide** previews the next hint. On a first visit, a clear module name or matching description can identify a test with a current direct import and a matching filename. RepoStride labels it unverified. This adds a short hint to the agent's input only when you use an integration.
- **UI** starts with searchable test links when no workflows have been recorded. Switch between the last indexed snapshot and learned workflows. The display refreshes every three seconds. Keep the local URL private. Deleting a workflow removes its record and taught phrases. It doesn't erase other logs or prevent future learning.

## Symbols and usage

- Run `repostride setup` again to index top-level JavaScript, TypeScript and Python function declarations. Try `repostride decide "Fix totalCost"`. A unique function with a matching current test can produce a hint like `Inspect first (unverified): cart.js:14 + cart.test.js`. Neither command starts an agent.
- The index stores hashed names and line numbers locally. This lightweight scanner can miss methods, complex syntax or nested definitions and can misread multiline strings. It skips symbol indexing above 64 names per file or 16,000 per project. Check the source before editing.
- `repostride usage` reports cached input percentage, uncached input, total tokens and available follow-up signals. The Codex launcher watches for supported reads, edits, test commands and broad searches. These are approximate signals. After three completed write sessions with commands and no observed use of the suggested pair, inferred first-session hints for that pair pause for up to seven days or until the files change. Explicit file lookups still work.
- Output compression now folds repeated passing Node TAP blocks with timing details when using supported wrappers. It does not intercept arbitrary Codex output. Hint text uses stable paths and line numbers. Actual cache reuse depends on the provider.

## Local setup

- **First session.** Run `repostride init` for automatic history discovery, or `repostride init --no-history` to skip chats. The older `repostride setup` command scans only with `--history`.
- **Learning.** The Codex launcher holds positive evidence until a completed turn and successful process exit. It requires an edit and a recognized passing check, then rechecks source, test configuration and tracked dependencies. A later edit or failed command discards pending evidence. Hooks see individual tools and do not give this same completion guarantee.
- **Output size.** With RepoStride on PATH, try `repostride codex --compact --write "Fix login"`. For a single learned check that fits the hint budget, RepoStride can suggest a session-scoped `repostride run` command. The agent may choose a different command. Compression only applies to wrapped output. Failed commands retain stdout, and repeated warning output is excluded from reference reuse. For Claude Bash, enable supported hook rewrites with `repostride optimize on` after connecting the integration.
- **Evaluation.** Read [the measurements](../BENCHMARKS.md). Offline tests cover matching and failed turns. See the interim pilot above.

## How memory works

- **More careful matching.** RepoStride compares a request with workflow names, test names, project terminology and documentation. A shared word needs supporting evidence. A UI component or conflicting version-control request can rule out an unrelated match.
- **Shorter reminders.** A suggestion may contain just the check, a fuller route, or nothing. A tight budget can reduce a composed plan to its distinct checks in order. Use `repostride inspect ID` to view the stored workflow, upstream steps and downstream tests on demand. Those tests are for review. The downstream search follows up to three links and returns at most twelve checks.
- **Feedback.** For a wrong match, run `repostride reject ID "Fix checkout session timeout"` with the original request. It needs at least two topic words. RepoStride stores a hash of normalized terms, so similar wording can also be blocked. Use `repostride memory ID helpful` to reset that workflow's feedback. Muting and deletion are separate operations.
- **Learning from outcomes.** The launcher tracks the last eight outcomes. Two consecutive matching failures can suppress a topic. An unrecognized equivalent command may count as unused. A passing command doesn't establish that a fix was correct. The estimated benefit and token ceiling are heuristics.
- **Freshness.** A change confined to final line breaks in supported small JS, TS and Python source files can preserve a newly learned route. Internal edits, changes to test commands or files, and changed imported dependencies still invalidate it. The check is deliberately narrow. There is no full semantic diff.

### Upgrading from 7 or 7.1

Keep the previous installation and back up local memory before testing. Run `repostride setup` to rebuild the project index. Existing records can be read. Review or mute any old workflows you distrust because earlier versions did not preserve final Codex turn status. Previously installed hooks run their bundled copy until you reconnect them from the new installation. Run `repostride status` to check. The default setup never changes project trust.

## Learn from work

If you already have a working Codex CLI, run `repostride codex --write "Fix the login timeout"` from a trusted repository. This starts an actual Codex task with workspace edits and normal account usage. Omit `--write` for read-only mode or add `--observe` before `--write` to record without hints. Ordinary chats outside connected integrations don't train RepoStride.

Two distinct sessions with an observed edit and the same supported passing check can make a workflow ready. RepoStride rechecks fingerprints, including supported imports up to two levels deep. Missing tools, changed inputs, failures, ambiguous matches and low expected value can suppress hints. A remembered check is a suggestion. Verify it before relying on it.

- `repostride memory` lists workflow IDs. `repostride memory ID teach "expired login session"` adds a phrase. Use `mute`, `enable`, `miss` or `delete` to manage it.
- `repostride plan "Fix login then update checkout"` previews a sequence. `repostride links` shows dependencies between ready workflows.
- `repostride budget 0` disables automatic reminders. Use an integer up to 65 to restore an estimated token budget. Estimates use bytes divided by four.
- `repostride init --agent claude` or `repostride init --agent codex` installs project hooks. Review the settings before enabling them in the client. Use `repostride verify` to check for events and `repostride disconnect --agent claude` or `codex` to remove the integration. Avoid running the wrapper and hooks together during measurements.
- `repostride mcp` starts an optional stdio tool server. Run `repostride help all` for advanced commands.

## Optional local intelligence

`repostride setup --ai` downloads the BGE-small-en-v1.5 Q8_0 model (36.8 MB) and a separate native runtime using npm and Hugging Face. Supported binaries vary by platform. This is one edition with an optional search feature. The model runs locally and compares meanings of short prompts. It works with taught phrases and qualifying new Codex sessions. With AI enabled, qualifying workflows can also use derived vectors from source and test filenames and a short source documentation summary. Run `repostride semantic index` to build these profiles locally for existing ready single-source workflows. Profiles are sensitive local data. `repostride memory ID unlearn` clears a workflow's vectors and taught phrases. A later indexing pass can recreate its profile. It cannot write code or recover old prompt vectors. Use `repostride semantic status` to check it and `repostride semantic off` to disable it. Model files stay in the user cache.

## Project indexing and historical evidence

| Command | What it does |
| --- | --- |
| `repostride setup` | Examines up to 300 recent first-parent commits in a Git root. Repeated source/test changes and fix-related subject words provide clues. Raw subjects aren't saved. Use `--git` to require Git history or `--no-git` to skip it. |
| `repostride history` | Preview test links and complete supported past routines for this exact working directory without saving. |
| `repostride history --save` | Refresh the local history index. Removed or ineligible logs lose their support. |
| `repostride share export repostride-links.json` | Write a new, reviewable Git file of supported source/test pairs from ready workflows. Inspect filenames before committing it. |
| `repostride share import repostride-links.json` | Preview team links against current file fingerprints. Add `--save` to store them. |

Individual imported links are review-only in `repostride related`. They never add verified sessions, execute commands, or authorize hints. Sharing excludes prompts, vectors, test commands, and output. It does disclose filenames and content hashes. Git commit and push are manual.

History discovery reads files in `$CODEX_HOME/sessions` and `$CLAUDE_CONFIG_DIR/projects` (defaulting to `~/.codex` and `~/.claude`). It may read other projects' files locally to check their directory metadata. Missing or conflicting project identity, unsupported formats, large files and subfolder sessions can be skipped. Each client is limited to 100 recent files, 8 MiB per file and 32 MiB total. Only recognized tool events are matched. Test paths from chats remain unverified. Imported maps expire after seven days.

The local file map refreshes on lookup after a source or linked test changes and rechecks for new files after five minutes. The first automatic lookup after a change stays quiet. Use `repostride scan --git` to refresh Git evidence. Static analysis can miss dynamic imports, aliases and larger projects. Scanning stops at 3,000 paths, 20,000 entries, 16 MiB of source text or 6,000 links. Partial maps disable automatic test hints.

Keep `.repostride/` out of Git. It can contain paths, labels, supported commands, fingerprints, derived prompt information, optional vectors and usage statistics. Local storage isn't encrypted by RepoStride. Your agent still receives the task, any hint, and its normal context under its own data policy.

## Measure token use

`repostride run --session demo1 -- node --test` folds repeated successful output within a session. Use a fresh ID per conversation. For more aggressive reuse, put `--dense` after the ID. Omit the session to avoid references. Use plain commands when you need exact machine-readable output. These wrappers are separate from the Codex prompt hints.

`repostride usage` displays local measurements. `repostride compare base.jsonl with.jsonl` uses actual Codex usage fields. Hints can cost more than they save, especially on new tasks. [See the tests, limitations and cost measurement protocol](../BENCHMARKS.md).

## Development

Run `npm test` for the offline suite or `npm run benchmark` for the sample project. Run `npm run benchmark:contrast` and `npm run benchmark:stress` for additional offline checks. The core has no npm dependencies. Older release artifacts are excluded from this source tree. See [LICENSE](../LICENSE).
[Return to the quick start](../README.md)

## What's new in 10.2

Beta 2 directs Codex to try verified steps first when the reminder fits the existing budget. A route lists each edit target without an extra read of the same file. Other prerequisite reads stay in order. Two recent independent hinted runs must each fare worse than both controls for the same task and workflow before the new cost rule suppresses a reminder. It requires no reduction in total tokens, uncached input or commands, plus an extra command or at least 128 more uncached input tokens.

Use `repostride compare off.jsonl on.jsonl` for paired Codex runs. It counts completed shell commands and estimates how many contain common searches or directory listings. A compound command counts once. These counts exclude other tools and cannot establish why runs differed.

On a first visit, name the module you want to change. RepoStride can suggest a source file and its test from current imports without a saved workflow. These suggestions are marked unverified. Ambiguous requests can still return no hint.

## What's new in 10.1

- Git discovery skips common dependency bot, merge and release subjects. Matching distinguishes versions and IDs such as `4.3.0`, `4.3.1`, `004` and `22`.
- If the same safe, non-test command failed and was abandoned in two sessions, a matching reminder can include up to three short `Avoid:` lines. A successful retry before the recorded check cancels that warning. Arbitrary shell arguments are excluded.
- For a build, lint or type check without a trailing test, RepoStride can suggest a test from another active workflow touching the same file. It sums support per command and skips ties. These additions compete for space inside the existing reminder budget. The maximum is 65 estimated tokens. The history fallback still has its own 24-token limit.
- Run `repostride bench --repo PATH` for an offline scan of a Git checkout. The command indexes a temporary copy of supported files and never starts an agent.

### Share workflows through Git

Run `repostride export` on the source checkout. This regenerates `.repostride/workflows.jsonl` from eligible, locally verified test routes. Review it before committing. It contains paths, actions, supported checks and file hashes. It omits raw traces, prompts, failure text, session IDs, labels and vectors. Export can replace a previous team file, so review changes in Git.

```sh
git add -f -- .repostride/workflows.jsonl
git diff --cached -- .repostride/workflows.jsonl
```

Keep all other files in `.repostride/` private. After pulling the reviewed file into another checkout, run `repostride import`. This rechecks local files, tests, detected imports and package metadata. Outdated, malformed and duplicate records are skipped. Imported paths are available in `repostride related FILE` for review. They cannot run a command, manufacture successful sessions or grant automatic trust. Rerun import after updating the team file.
