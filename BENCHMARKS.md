# When did workflow memory save tokens?

**A useful hint can replace a search.** In three small exercises, Codex ran one fewer shell command per task with a matching workflow in memory. The same pattern did not hold across unfamiliar repository bugs.

![Two earlier trials. Total tokens fell 36.45% across three seeded exercises and 0.17% across three unfamiliar fixes.](docs/media/results.png)

## What counted as savings?

These are **sums across three tasks per trial**, with one Codex run per side. Both sides passed the targeted checks in all six pairs. Reflex was the earlier name of RepoStride. These trials used different versions, repositories and prompts. They do not isolate the effect of upgrading.

| Trial | Input including cache + output | Uncached input only | Output only |
|---|---:|---:|---:|
| Repeated tasks, plain Codex | 215,255 | 15,130 | 847 |
| Repeated tasks, Reflex 10.2 Beta 2 | 136,792 | 10,216 | 557 |
| Unfamiliar fixes, plain Codex | 230,520 | 16,286 | 1,886 |
| Unfamiliar fixes, Reflex 10.2 Beta 1 | 230,132 | 20,100 | 1,957 |

Total tokens include cached input. Subtract cached input from input to get uncached input. Compare each column separately. The trials recorded no billing amounts. A smaller total can coincide with more uncached input, as it did on the unfamiliar fixes.

## Three unfamiliar fixes

The earlier [cold-start comparison](bench/cold102.json) used separate copies of each starting revision without learned workflows. Two prompts were chosen because an offline replay produced hints, and one because it did not. These prompts were already known to the developers.

| Repository and task | Plain tokens | With memory | Change | Hint sent |
|---|---:|---:|---:|---|
| node-semver · wildcard validation | 86,575 | 102,901 | 18.86% more | No |
| Day.js · nested locale updates | 80,878 | 63,250 | 21.80% fewer | Yes |
| Day.js · minimum and maximum dates | 63,067 | 63,981 | 1.45% more | Yes |

Even the pair with no hint differed by 16,326 tokens. Run-to-run variation matters. On the last pair, the agent received a relevant path and still used more tokens.

## Check your own runs

1. Start from identical project copies. Use the same prompt, model, reasoning settings and checks. Record which prior sessions were available.
2. Run plain Codex and the RepoStride launcher separately. Disable any extra hooks for both arms. Alternate which arm runs first and repeat each task.
3. Verify both fixes independently. Report failures and silent runs. Check whether the agent actually used a hint or skipped a search.
4. Compare completed Codex JSONL traces locally with `repostride compare base.jsonl with.jsonl`. Compare uncached input, cached input and output separately before estimating cost. Keep raw logs private.

## Current RepoStride release

210 tests passed locally on Windows. The previously missed node-semver tilde-range prompt now returns a prior test in an offline replay. That prompt informed development. This checks retrieval only. No new live savings measurement was made for the renamed release.

## Three seeded repeat tasks

209/209 automated tests passed. One live Codex pair per task, with each arm starting from identical JavaScript sources in separate folders. Each task changed a single default and preserved overrides. The RepoStride arm received two simulated prior edits with real passing Node tests. Prompts were preselected to match the verified route. Both arms passed the target test and separate default and override checks in all three pairs.

| Task | Plain total | RepoStride total | Reduction |
|---|---:|---:|---:|
| Shipping | 61,005 | 46,559 | 23.68% |
| Discount | 78,379 | 45,112 | 42.44% |
| Expiry | 75,871 | 45,121 | 40.53% |
| Combined | 215,255 | 136,792 | 36.45% |

Uncached input plus output fell from 15,977 to 10,773. Shell commands fell from nine to six, including three versus zero detected searches or listings. See [paired usage](bench/repeat102b.json) in table order. These are deliberately simple variations of one task type, with one trial each. They compare against plain Codex, not Beta 1. Cache reuse and run variability affect results. No billing data was measured.

In the earlier Beta 1 cold-start trial on three different real-repository tasks, total tokens fell only 0.17% and uncached input increased 23.42%. The two experiments cannot establish a version improvement.

## Reflex 10.2 beta 1 · Evaluation

## 10.2 offline checks

All 206 tests passed (203 existing and 3 new). The skills suite passed 36/36 and history passed 42/42.

On the same 20 previously used prompts with clean project copies, no Git history and no saved workflows, 10.1 emitted zero hints and 10.2 emitted four. The four pointed to Day.js updateLocale, duration (twice) and minMax source/test pairs. The other 16 received no hint. These prompts informed development, so this measures coverage on known examples. It does not establish general accuracy, completed fixes, speed or billing savings. No new live agent runs were performed.

## Historical results for Reflex 10.1 beta 1

## Local regression checks

| Check | 10 beta 1 | 10.1 beta 1 |
|---|---:|---:|
| Automated tests on Windows, Node 26 | 195/195 | 203/203 |
| Existing workflow prompts | 36/36 | 36/36 |
| Estimated hint tokens for those prompts | 356 | 356 |
| Synthetic first-session prompts | 42/42 | 42/42 |
| Estimated first-session hint tokens | 280 | 280 |
| Output folding examples matching reference | 6/6 | 6/6 |

The eight new tests also passed on Node 20.19.5. Run `npm test`, `npm run benchmark:skills`, `npm run benchmark:history` and `npm run benchmark:output` from the developer source folder. The existing prompt sets do not exercise every optional addition. An Avoid line or a graph suggestion can add input up to the current budget.

## Offline Git benchmarks

| Measure | [Express](https://github.com/expressjs/express/tree/43fca52d28a422c8be48fd489cbd4f2d6152bab6) | [Ky](https://github.com/sindresorhus/ky/tree/1feef4d0774c3704a5bf1e36f3c9f4e10367b72a) |
|---|---:|---:|
| Commits examined | 60 | 60 |
| Skipped, including noise | 55 | 30 |
| Of those, filtered by subject | 29 | 2 |
| Usable source/test co-edits | 5 | 30 |
| File nodes / edges / hubs | 142 / 64 / 21 | 99 / 70 / 29 |
| Sources with a relevant indexed test | 21/22 | 8/16 |
| Automatic exact path recall | 1/22 | 0/16 |
| Automatic shortened name recall | 1/22 | 0/16 |
| Silent on unrelated prompts | 6/6 | 6/6 |
| Within 65 estimated tokens | 50/50 | 38/38 |
| Peak estimated hint | 14 | 0 |
| Median / p95 lookup, ms | 62.09 / 478.43 | 68.15 / 395.47 |

Run `repostride bench --repo PATH` in the installed CLI. These were clean 60-commit shallow clones. The command reads the working tree and up to 60 first-parent subjects and file lists. It copies only supported code files into a temporary directory. The targets stayed clean and both clones were removed after scanning.

A graph edge connects a direct local import or small source/test co-edit. A hub has at least two distinct neighbors. A skipped commit matched a noise filter or lacked a qualifying co-edit of at most three sources, five tests and fifteen total paths. The reference set includes sources linked to tests by direct imports or a qualifying co-edit. These are proxy labels, not expert judgments. The actual index requires repeat co-edits for Git evidence. A correct hint must identify both the source and one of its reference tests. Exact prompts name the path and short prompts use the stem. A silent response on a positive prompt counts as a miss. Empty hints count toward budget compliance. The six unrelated prompts are fixed controls. Timing covers one pass of local lookups under concurrent load, excluding indexing.

The file map contained many more links than automatic recall exposed. This is a real cold-start limitation. These scores cannot establish performance after learning or a billing reduction. Earlier builds lacked this command. Per-prompt results are in `bench/express-101.json` and `bench/ky-101.json` in the source ZIP.

## Live controlled repairs

**RepoStride sent zero hints in 20 scored runs. This experiment does not show savings from memory.** The shared prompt contained “no installs”, which triggered the conservative instruction filter. Replaying all 20 on the final build without that phrase locally also produced zero hints. In that replay 13 requests were held for scope review, six had no verified match and one still triggered the intent filter.

| Measured across 20 tasks | Plain Codex | RepoStride enabled |
|---|---:|---:|
| Passed | 20/20 | 19/20 |
| Total tokens | 1,948,769 | 1,981,646 |
| Cached input | 1,792,573 | 1,841,860 |
| Uncached input | 142,862 | 126,008 |
| Output | 13,334 | 13,778 |
| Sum of wall seconds | 1,931.053 | 1,460.780 |

The enabled runs used 1.69% more total tokens, 11.80% less uncached input and 3.33% more output. Total tokens were lower in 11 pairs. On the 19 tasks both arms passed, totals were 1,867,281 plain and 1,900,515 enabled. No charges appeared in the usage records. Cache variation, model decisions, overlapping runs and two unusually slow plain runs limit interpretation. Summed times are independent run durations and do not measure a user speedup.

### Protocol and exceptions

- One run per arm on each of nine [node-semver](https://github.com/npm/node-semver) and eleven [Day.js](https://github.com/iamkun/dayjs) bug fixes. We used historical pre-fix source trees including original tests and package metadata, without Git history or planted agent sessions. The enabled arm indexed the fresh project and ran the normal Codex launcher. These results compare cold launch behavior, not 10.0 against 10.1 or the value of repeated workflow recall.
- Both arms used GPT-6.3 Astra at low effort, ephemeral sessions and workspace-write. Order alternated by task number. Several tasks ran concurrently. The measured time includes local indexing in the enabled arm. Each scored pair had identical user prompts and starting file hashes.
- Each task had an independently run behavioral probe that failed on the parent and passed on the upstream revision. The agent had to change implementation files only and match the upstream result. These are targeted checks, not the full upstream test suites. The enabled arm missed the dotted prerelease increment case (task 3). With no hint supplied we cannot attribute that miss to RepoStride.
- 42 runs completed. We excluded both runs for task 2 because our prompt reversed the upstream expected behavior, and replaced it with task 20. The source archive includes the excluded measurements, prompts, commit IDs, probe expressions and per-run counts in `bench/live101.json`. The scored table is `bench/live101.csv`. Duplicate starts were prevented by run markers. The duration-number matcher was corrected during the study. Final offline replay confirmed the same silent decisions for all scored prompts.
- The synthetic and Git benchmarks above cover different questions. A fresh checkout with no history may receive no reminders. There is no measured live billing saving for this release.

