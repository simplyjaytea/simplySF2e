# simplySF2e playbook

The one file every agent (Claude, Codex, anything else) reads first. It holds where the project stands, the rules, how to run things, how work is delegated and reviewed, and the traps already found. CLAUDE.md and AGENTS.md only point here. The user-facing guide is README.md. Older material lives in `docs/archive/` and is not needed for normal work.

**Update this file at the end of every session:** rewrite §1 "Where we are", and add durable lessons to §8. Keep it short; move anything finished or historical to `docs/archive/`.

## 0. Start here

1. **Coordinator:** read §1 to §3 and §6, then other sections as the task needs. **Worker or reviewer:** follow your prompt and read §3, §4 and §8.
2. `git log --oneline -10` and `git status`. Git is authoritative for branch state, not any file.
3. Baseline: run the all-tests command in §4.
4. If §1 lists a review in flight, check whether its PR merged mid-review. If it did, ship fixes as a **new** PR.
5. End every session with the tree clean or committed on a named branch, never with uncommitted work on `main` or `next`.
6. **Release policy (JT, 2026-11-08):** nothing merges to `main` per batch. Reviewed batches land on the local integration branch **`next`**; `main` gets one PR when a build is worth live-testing, or when JT asks. See §3.6 and §6.

## 1. Where we are (rewrite each session)

*Updated 2026-12-27.* Status **Beta**. Stable (`releases/latest`) is still **v0.1.24**; promotion waits on JT's live pass. `next` has #105 (local checklist, per-browser URL, Welcome groups), #106 (Welcome reopens on the saved local connection; setup copy says what Copy copies and what each local server must allow) and #107. A setup and recovery pass is on `cursor/ui-refinement-pass-673a`, aimed at `next`, not yet merged. The README section **Set up a model on this computer** is the GM guide. Nothing from this batch is on `main` yet. Live checks 12j.4, 12j.5 and 12t.6 are still open.

**JT decisions (2026-12-27).** The connection URL and model move to this browser so each GM keeps their own localhost. Later the same day JT asked to revamp Welcome with the earlier recommendation: Hosted and This computer as two groups, Ollama, LM Studio and Basalt on the first screen, and the local checklist on Welcome as well as Provider Setup. After the UI survey, JT decided Provider Setup uses the same Hosted and This computer groups, Custom stays a full row and always shows the four local steps, Item Forge kinds at about 460 px stay three then two, the three 2026-12-27 What's new notes fold into one, and the Google tile stays marked Not yet tested.

**New in v0.1.30 (over v0.1.29).**
- **Cost profiles and run estimates** (2026-12-14, branch `t3/review-project-roadmap`). Cheap, Standard and Quality live on each connection: a model, a run token budget and an encounter build width, switched from the status bar and edited in Provider Setup. Every tool window shows a token estimate before Create. QA 32.x and 33.x.
- **The Cyberdeck look** (PR #103: `08b1b40` Bridge, `872abdd` Cyberdeck). Every stylesheet is one flat system with a cyberpunk pass: cyan is the interface, magenta the main action and a running job, and panels are flat navy with one cut corner. Oxanium and Share Tech Mono ship in `styles/fonts` (OFL); content stays in Signika, the world's font. The rules are the header comment of `styles/simplysf2e.css`, pinned by `ui.layout.test.mjs` ("Cyberdeck visual system"). The theme is original: no Shadowrun name, logo or art, and no GM-facing string names it. QA 34.x.
- **Flare** (`7b4b9c0`, `17e684e`). Motion only on events: the window boots, a result's name powers on, a creature's numbers come in left to right, one band of light crosses the main button, an error flashes red with its shake, the mode marker flares where it lands, and an unselected tile shows a dim edge under the pointer. The progress bar's white-hot tip is back at JT's word. Transform and opacity only, off under reduced motion, pinned by `window-parts.test.mjs`. QA 34.16 checks the set at a GM's pace.
- **Local AI** (`5d74a4b`). The module calls the provider from the GM's browser, so a model on the GM's own computer works with a Foundry hosted elsewhere (§8). The Provider Setup hint, the network error and the README say so. QA 12j.4.
- **Basalt preset** (`0b36689`). JT runs Qwen 4 on an RTX 5090 with Basalt, an OpenAI-compatible server for NVIDIA Blackwell cards. Provider Setup gains a Basalt tile (`http://localhost:8080/v1`), and Custom becomes a full row under the six named tiles. The local-server hint names only the chosen server's CORS step (`LOCAL_SERVER_STEPS`). `presetForEndpoint()` lights a saved connection's tile by its exact address, because port 8080 is shared (§8). QA 12j.2 and 12j.5.

**Reversed JT decisions (JT may want any part back).** The Cyberdeck look replaces Neon Drift (kept on 2026-11-08) and the pop round's decoration (2026-11-14). Gone: glowing panels and text, gradient buttons, scan-line textures, corner ticks, per-mode tints, the step blink, the streak under the name, the hover glint, icons that grow and stat tiles that pop.

**Waiting on JT.**
- **The live pass.** `docs/next-qa.md` lists every live check since v0.1.24 and is the promotion checklist; results go to `docs/live-log.md`. Promoting to stable is a separate Release dispatch (§3.6).
- **Unverified offline:** the look against Foundry core CSS and the fonts loading in a world (34.3, 34.4); a hosted Foundry with Ollama or Basalt on the GM's computer (12j.4, 12j.5); whether Basalt's `--cors-origin` answers the browser's preflight; whether a context of 8,192 tokens covers the longest request (the token bench needs the class-bench pack cache, which T3 worktrees do not have).

**Working in T3 Code.** The main checkout is `/home/t3code/simplySF2e`. Each thread gets a worktree under `/home/t3code/.t3/worktrees/simplySF2e/` on a `t3/*` branch, and work lands on `next`. §6 was written on an earlier machine: read `/root/simplySF2e` as the main checkout and `/root/sf2e-wt/<ID>` as a worktree. Open, merge and read PRs with the T3 pull-request tools.

Older §1 entries (2026-11-08 to 2026-12-15) are in `docs/archive/where-we-were.md`, moved unchanged on 2026-12-15. The JT decisions they record still stand unless an entry above reverses them.

## 2. The project

Foundry VTT module `simplysf2e`. An AI generates Starfinder 2e NPCs/monsters, encounters, player characters, magic items, shops and treasure from a text prompt. Every named pick is grounded against the real installed `sf2e` compendium. Repo `simplyjaytea/simplySF2e`. Targets system **`sf2e` 1.6.0+** (cited against tag `sf2e-1.6.1` of the pf2e repo, Foundry 14.361 min / 14.369 verified). The 1.5.1→1.6.1 diff changed no pack ids; it added the Tech Core classes Mechanic and Technomancer.

**Glossary.**
- **sf2e system**: built from the PF2e monorepo branch **v14-dev**. Pack ids are `sf2e.<packs[].name>`. "Real source" = that repo's TS/JSON fetched live: `https://raw.githubusercontent.com/foundryvtt/pf2e/v14-dev/<path>`.
- **Actor / Item**: a character or creature sheet, and anything embedded on one.
- **Compendium / pack**: a library of real game content. A pick either matches a real document or is marked custom.
- **GM Core**: *Starfinder GM Core* Building Creatures / Treasure by Level tables, cited in `tables.mjs` (Chapter 2, pp. 116–128). Never invent a table number.
- **ABC item**: the Ancestry, Background and Class items a PC embeds; a **Heritage** comes from its own pack. A **Grant** is an item that bundles others via `system.items`.
- **Rule Element (RE)**: a JSON rule in `system.rules`. A wrong key fails **silently**.
- **Spellcasting entry**: the item holding a caster's spells and slots (`system.prepared.value` = `prepared|spontaneous|innate|focus`). **Focus pool**: 1–3 points for class spells, separate from slots.
- **Slug**: `ghost-touch`. PF2e sometimes needs **camelCase** (`ghostTouch`) instead; they are not interchangeable.

## 3. Invariants (never break)

1. **Clone a real Rule Element from a published item; never hand-author one.** No hand-written fallback exists, by design.
2. **Use real v14-dev sf2e source when a field name or shape matters.** Never recall PF2e shapes. The coordinator fetches it and pastes the quoted lines into worker prompts; workers use only those; reviewers spot-check the citation. This has bitten the project repeatedly.
3. **The in-module AI never emits a number or writes code.** It picks scale words and enum slugs; the module supplies values from tables, real documents or pre-written macro bodies.
4. **Escape AI text before HTML** with `text.mjs` `esc`/`toHtml` (descriptions, actor notes, macro chat).
5. **Fail closed.** Drop an unresolved pick with `console.warn`; never guess. Exceptions: a PC feat slot or a PC caster's spell list, where empty is worse than approximate. The exception never widens legality (JT, 2026-11-10): an ancestry or class feat slot with no feat of its own trait stays empty and is listed in the review panel, and a Mystic or Witchwarper with no tradition proven from its connection or paradox gets no class spell entry. Skill completion may use labeled key-ability defaults; budgets, schedules and unsupported mechanics are never guessed.
6. **Never push or merge to `main` directly.** Branch + PR (GitHub enforces it since 2026-11-10: `main` requires a pull request with a passing `verify`). A merge to `main` auto-publishes a public **beta** release (beta-manifest installs update), so batches do **not** go to `main` one by one: they merge into the integration branch **`next`** (local, mirrored to `origin/next` as a backup; pushing a branch triggers no workflow). One PR `next` → `main` only when the coordinator judges the accumulated work worth a live test, or JT asks. Promoting to **stable** (every install) is a separate, deliberate Release dispatch.
7. **Design choices go to JT first:** UX, scope, balance numbers, and anything this file does not already decide.

## 4. Commands

No build step: Foundry loads `scripts/simplysf2e.mjs` and the plain ES modules it imports. Node 22+. Run from the repo root in bash.

| Task | Command |
| --- | --- |
| One test | `node scripts/<name>.test.mjs` (standalone `node:assert` script; non-zero exit = fail) |
| All tests | `for f in scripts/*.test.mjs; do node "$f" >/dev/null 2>&1 \|\| echo FAIL $f; done` |
| Syntax | `node --check scripts/<file>.mjs` |
| Pre-release gate | `git fetch origin main && bash tools/release-check.sh` (`--no-ui` skips screenshots; bash 4.4+) |
| Token bench | `node tools/token-bench/measure.mjs` (needs the pack cache from `tools/class-bench/fetch.mjs`; `TOKENIZER=<path to gpt-tokenizer/esm/main.js>` for real counts, `--scripts <dir>` to measure another checkout). Tokens per AI call for six scenarios; see `tools/token-bench/README.md` |
| UI screenshots | `cd tools/ui-preview && npm install && npm install --no-save playwright@1.64.1 && node shoot.mjs` → PNGs in `tools/ui-preview/out/` at 720 px and 460 px (pin Playwright: the latest wants a browser build that is not downloaded). Renders 4 pages at a time (about 1 minute for 100 fixtures); `SPF_SHOOT_CONC=<n>` sets the page count (`1` = serial, whole number >= 1), `SPF_SHOOT_FREEZE=1` stops CSS animations before each screenshot so repeated PNGs match |

- **`tools/release-check.sh`** reruns every self-checkable check: syntax, all tests, duplicate keys in `module.json`/`lang/en.json`, missing manifest/template paths, merge-conflict markers, duplicate QA row ids, `git diff --check` against `origin/main`, and the UI harness. `tools/` never ships in the release zip.
- **Versioning and channels (from 2026-10-25):** each merge to `main` auto-publishes the next patch tag as a **beta** pre-release. It also refreshes the rolling `beta` release, whose `module.json` is the beta manifest. Stable installs follow `releases/latest`, which GitHub never points at a pre-release, so a merge no longer reaches them. To promote, run Actions > Release > Run workflow with a `version` and channel `stable`. Pick the tested beta's tag (for example `v0.1.4`) as the ref, so exactly that commit ships; `main` may already hold newer merges. A minor bump (as for v0.1.0) works the same way; later merges count up from it.
- **CI** (`.github/workflows/pull-request.yml`, job `verify`): `node --check` on every `scripts/**/*.mjs`, the golden replay suite, the AI fuzz suite, every `*.test.mjs`, `jq empty module.json lang/en.json`, `git diff --check` base..head. `.github/workflows/benches.yml` runs the class bench and the three pipeline benches against a **pinned** sf2e source (`BENCH_SHA`) and fails on FAIL only. `.github/workflows/sf2e-drift.yml` runs weekly. **`main` is protected since 2026-11-10: changes land only through a pull request whose `verify` job passed; force-push and deletion are blocked, admins included; no reviewer approval is required. `Benches` is not a required check, so the coordinator still reads that run before merging.** Merging to `main` runs `auto-release.yml`.
- **Licensing.** Code is MIT (`LICENSE`). `LICENSES.md` carries the ORC Notice, the attribution for every Paizo book whose rules the module ships (today *Starfinder Player Core*, *GM Core*, *Tech Core*), and Paizo's Community Use Policy notice; it ships in the release zip. When a task transcribes rules from another book, add that book's exact credit line to `LICENSES.md` in the same PR.
- **Tests are pure logic only.** Anything that needs a live world goes into `docs/qa-checklist.md` and the PR body.
- **Runtime-built translation keys.** `i18n-keys.test.mjs` sees only literal keys. These families are built at runtime, so a key that looks unused may be live: `Treasure.Amount*` (`treasure-app.mjs`), `TreasureAmount.*` (`generator-app.mjs`, `manage-presets-app.mjs`), `Mode.*`, `Role.*`, `Threat.*`, `StatCheck.*`, `Skills.*`, `Loadout.*`, `Rarity.*`, `Shop.Size*`/`Category*`, `Preview.*`. Grep for the prefix before deleting a key.
- **Every PR with a GM-visible change** adds one `RELEASE_NOTES` entry (new unique `id`, i18n title/body in `lang/en.json`) at the top of `scripts/whats-new.mjs`.
- **UI changes:** run the screenshot harness and look at both widths. It has no Foundry core CSS and exits non-zero when a fixture is out of step with its template (`tools/ui-preview/README.md`). It renders a 4-page pool by default; `SPF_SHOOT_CONC=<n>` changes it (`1` = serial) and `SPF_SHOOT_FREEZE=1` freezes animations for pixel comparisons; a fixture whose render throws prints `FAIL  <id>` and the run exits 1. Narrow-window CSS uses `@container spf-window` on `.window-content`, never viewport `@media`. Shared styles are in `styles/simplysf2e.css`; single-window rules are in `styles/apps/<app>.css`.

## 5. Architecture and file map

Three actor/item pipelines over shared compendium and table code, plus the Shop, Treasure and setup windows. Reskin is a Generator mode, not a separate window.

**NPC / creature** (`builder.mjs`, the most tested path): `generateConcept()` in `ai.mjs` (one call on `systemPrompt()`, scales not numbers) → `normalizeConcept()` → spells (`chooseSpellFocus` → `getSpellCandidates` → `selectSpells`) → equipment (`getEquipmentCandidates` → `selectEquipment`) → feats/abilities/loot grounded to bounded real catalogs → `resolveConcept(..., { exactContent: true })` builds a completion manifest; an unresolved required pick blocks Create → `createActor()` clones real items and verifies persisted sources. Published picks keep their exact issued source references; a bespoke ability is either an Area Blast/Aura template (module-built from a published scaffold, numbers from tables; `ability-templates.mjs`) or narrative-only; the 7 blank glossary abilities are filled per level (`ability-fill.mjs`). After Create, `stat-check.mjs` compares the sheet with GM Core bands and only reports (it whispers the GM when something is off). Loot reroll is one small `generateLoot()` call. The art and token structure come from the closest bestiary creature (`art.mjs` `findBestiaryScaffold`). Encounter mode: `designEncounter()` sets a theme and per-role briefs, then runs the creature pipeline per member (N× the prompt cost), 3 at a time, or 1 at a time on a local provider (`pool.mjs`). Elite/Weak (Alien Core pp. 204/207) is applied once through the system's `adjustment`. **Reskin** mode: the GM drops an NPC; the AI writes new fiction and may rename strikes/abilities by id; stats, rules, traits and items are unchanged unless the GM re-levels the copy (`relevel.mjs`; it also rebuilds module-built abilities from their `flags.simplysf2e.built` provenance), and renamed items keep their original slug (`pf2eSluggify`).

**Player character** (`pc-builder.mjs`): no math layer. It embeds real ABC/heritage/feat items with correct `system.build` data and the system derives AC/HP/saves itself. `normalizePCConcept()` → `resolvePCConcept()` → `createCharacterActor()`. Single class; no pre-create edit screen.

**Item Forge** (`item-builder.mjs`, `rule-templates.mjs`, `itemforge-app.mjs`): passive items reuse unchanged rules from published `sf2e.equipment` (`getForgeEffectCatalog`); 1/day activations use pre-written macros (`macro-templates.mjs`). Weapons and armor clone a real base, set a native `system.grade` and install real upgrades in `system.subitems`. The system derives price and level.

| File | Role |
| --- | --- |
| `simplysf2e.mjs` | Entry: settings, launchers, `/sf2e` chat command, welcome auto-open, Actors right-click Reskin. |
| `ai.mjs` + `ai-response-validation.mjs`, `ai-task-profiles.mjs`, `ai-candidate-format.mjs` | All AI calls and prompts (`systemPrompt()`, `pcSystemPrompt()`, `lootGuide()`); streaming, retry-once, fail-closed JSON; per-task shape checks, token caps, candidate encoding. Token-cost rules live here too: `COMPACT_JSON_NOTE`, `itemCatalog`, `heritagesForDraftAncestry` (measure a change with `tools/token-bench/`). The campaign lore sheet (`SETTINGS.loreSheet`, edited in Manage presets) is appended by `requestJSON` via `lorePromptSection` on concept/flavor tasks only, never selectors. |
| `jev.mjs` / `jev-picks.mjs` | Jev fast picks (TypeSafe System One via OpenRouter or a TypeSafe endpoint): picks only, any doubt returns null so the chat model runs. |
| `settings.mjs` / `provider-connect.mjs` | Settings, exact-endpoint API-key binding (no key over plain http to the internet), provider readiness, the named connection bank (with optional manual prices), settings schema + `migrateSettings()`; the shared save/snapshot/restore used by Provider Setup and Welcome. |
| `builder.mjs` | NPC pipeline + shared resolve/build helpers; `reskinActorData()`. |
| `ability-fill.mjs` / `ability-templates.mjs` | Placeholder detection and the R1-R7 fills for the 7 blank glossary abilities; Area Blast and Aura templates (`normalize*`/`build*`, `buildModuleTemplate`). |
| `compendium.mjs` | `findEntry`, pack indexes, candidate lists (`getShopCandidates` too), `DEFAULT_PACKS`, `priceToGp`, `RARITY_RANK`. |
| `tables.mjs` / `pc-tables.mjs` | Cited GM Core numbers / PC cadence, casting profiles, slot counts. |
| `pc-builder.mjs` + `pc-skills.mjs`, `pc-prerequisites.mjs`, `pc-loadout.mjs`, `pc-support.mjs`, `class-paths.mjs`, `choice-set.mjs` | PC pipeline; skill allocation; fail-closed feat prerequisites; equipment readying; multiclass and dedication support; L1 `item:tag:` class paths; pre-answered `ChoiceSet`s. |
| `completion.mjs` / `post-create.mjs` | Required-content manifests, persisted-source checks, create rollback. |
| `art.mjs` | Bestiary scaffold choice (prefers mapped art) and `scaffoldArt()`. |
| `reskin.mjs` / `relevel.mjs` / `reroll.mjs` / `stat-check.mjs` | Reskin copy, re-level by GM Core scale steps, reroll one pick, post-create stat report. |
| `item-builder.mjs` / `rule-templates.mjs` / `runes.mjs` / `macro-templates.mjs` | Forge assembly and pricing; passive-effect catalog; grades + upgrade candidates (+ legacy rune zeroing); activation macros. |
| `currency.mjs` + `currency/credstick.mjs`, `currency/upb.mjs` | Credits/UPB from verbatim v14-dev templates (as `.mjs`, because Firefox ESR 128 can't parse JSON import attributes; `import-attributes.test.mjs` blocks new JSON imports); 1 gp = 10 credits. |
| `shop.mjs`, `treasure.mjs` (+ `-app.mjs`) | Shop (`loot` actor, `lootSheetType: "Merchant"`) and Treasure hoard (`"Loot"`) windows. |
| `welcome.mjs`, `whats-new.mjs` (+ `-app.mjs`) | One-screen Welcome (provider, key, Connect, model pick, sample monster); opens for a GM until the AI connection works or "Don't show again". What's new opens once per GM browser after an update with unseen notes, and silently seeds on a fresh install. |
| `generator-app.mjs`, `itemforge-app.mjs`, `manage-presets-app.mjs`, `sources-app.mjs`, `provider-setup-app.mjs`, `app-base.mjs` | UI windows over the shared shell (connection switch, token report, progress bar). |
| `window-parts.mjs` | The tool windows' parts (status, brief, result), their template paths and body classes, and the fold carry. Pure; shared with `tools/ui-preview/render.mjs`. |
| `generator-context/` (`rows.mjs`, `creature-preview.mjs`, `encounter-preview.mjs`, `reskin-context.mjs`, `pc-preview.mjs`, `result-context.mjs`) | The Generator's pure context builders (what the templates render), moved out of `generator-app.mjs` unchanged; snapshot-tested by `generator-context.snapshot.test.mjs`. Stat check (it whispers to chat) and `_prepareContext` stay in the app. |
| `scripts/__snapshots__/` | JSON snapshots the tests compare against (`generator-context.json`); test data, not shipped in the release zip. |
| `presets.mjs`, `encounter.mjs`, `pool.mjs`, `party.mjs`, `folders.mjs`, `handout.mjs`, `generator-memory.mjs`, `recent-generations.mjs`, `progress.mjs`, `tokens.mjs`, `cost.mjs`, `bug-report.mjs`, `text.mjs` | Presets; XP budgets; bounded concurrency; party summary; flagged folders (Creatures, NPCs, Characters, Shops, Treasure); NPC handouts (portrait, blurb, read-aloud only); remembered settings (never the prompt); recent previews; progress math; token counts (+ `cost.mjs` run cost); redacted bug report; slugify/escaping and `inertProse`/`escAi` (AI text in enriched fields). |
| `styles/simplysf2e.css`, `styles/apps/<window>.css`, `styles/fonts/` | Shared tokens, controls and motion (the header comment holds the visual rules), one stylesheet per window, and the shipped OFL fonts. |
| `*.test.mjs` | Standalone regression checks; CI runs all of them. |

## 6. How work runs

JT's standing rules (2026-11-08, procedure revised 2026-11-10). Claude Code only. One coordinator session; the workers are **subagents the coordinator starts with the Agent tool**, each in its own git worktree, each on the model that fits the task. The herdr terminals (below) are the alternative when JT wants long-lived worker sessions. This section is the workflow as actually run on 2026-11-10 (two batches, 22 worker branches, landed the same day); the prompt templates are the exact shape used.

| Role | Model | Does |
| --- | --- | --- |
| Coordinator | the Claude Code session JT talks to, Fable 5.2 | Plans; verifies every finding against the code before it becomes a task; looks up sf2e/Foundry source and pastes the quoted lines into prompts; creates worktrees; writes every prompt; dispatches; **reads every diff**; integrates the batch branch itself (merges, conflict resolution, wording fixes, QA rows, What's new, docs); runs the release check and the UI harness; lands on `next`. Writes code only for one-line fixes and table corrections it has verified itself. |
| Hard pieces, UI design-build | Opus 5.5 subagent | Concurrency and state (connection queue, form-state plumbing, the AI request layer), cross-file PC logic, and every visual change (it runs the harness and views its own PNGs against the anti-slop checklist). |
| Logic fixes | Sonnet 5.5 subagent | A fix that needs a pack-data check and a new test: game math, resolve/build decisions, caches, localisation moves, release notes. |
| Mechanical fixes | Haiku 5.5 subagent | A change the prompt can pin to an exact line: a guard, an attribute, a string table, a format. Never anything with more than one code path. |
| Read-only reviewers | Fable/Sonnet subagents (`general-purpose`), one per area | Whole-area reviews and bug hunts. Final message only; findings marked CONFIRMED or PLAUSIBLE with a quoted line. |
| Page lookups | `web-fetch` subagent | One cited value from a public rules page (https://2e.aonsrd.com). |

**Rules of the procedure.**
- **Verify before dispatch.** A reviewer's finding is a lead. The coordinator opens the cited lines and, where pack data decides it, checks the pinned cache (`tools/class-bench/cache`) before writing a task. One R3 finding (upgrade slots) was a false alarm that only the worker's data check exposed: tell workers to investigate first when the data shape is unproven.
- **JT's calls go to JT as cards.** Anything under invariant 7 (UX, scope, balance numbers, wording style, a GitHub setting) is asked with the AskUserQuestion tool: one self-contained question per card, two to four options, the recommended one first, a preview when layouts are compared. Dispatch everything that does not depend on the answer first, then ask. Record each decision in the worker prompt as "Owner decision (JT, date)".
- **One worktree per task, disjoint files.** `git -C /root/simplySF2e worktree add /root/sf2e-wt/<ID> -b work/<ID> <base>`, then set identity `jt` / `jt_f@ymail.com`. Ids: `R<n>-<TOPIC>` for a review round, `T-<TOPIC>` otherwise. When two tasks must touch one file, name in both prompts which methods each owns and say "change only these lines, no reformatting"; the coordinator resolves what still collides.
- **Waves.** Wave 1 off `next`. The coordinator merges finished branches into `work/<ROUND>-BATCH` as they arrive and cuts later waves off that batch branch, so a later task builds on earlier fixes (shared files: `lang/en.json`, `generator-app.mjs`, `provider-setup-app.mjs`, `pc-builder.mjs`).
- **At most six subagents at a time** (one or two Opus, two or three Sonnet, up to three Haiku). Send every dispatch of a wave in one message; they run in the background and report on completion. Never poll.
- **The worker proves its own fix.** Every prompt requires: a failing test before the fix where practical, `node --check`, the all-tests loop with no FAIL, `git diff --check`, and a mutation run in a scratch copy (`cp -r` under the session scratchpad, never the worktree, never a symlink to `/root/simplySF2e`) showing the new test fails without the fix. UI tasks run the harness and view their PNGs at 720, 460 and 460-short.
- **Review.** The coordinator reads every production diff before merging (tier 3 for all; a full read for `tables.mjs`, `relevel.mjs`, stat math, pack ids, enums, REs, PC grants/slots, connection and key handling). It views the PNGs of every UI branch. A defect goes back to the builder as a new commit, or the coordinator fixes a one-liner on the batch branch and says so in the commit. Spawn an independent Sonnet reviewer only for a diff the coordinator cannot fully judge. (The Haiku → Sonnet → coordinator ladder below still applies when herdr terminals build.)
- **Reports.** Each worker writes `/root/sf2e-wt/reports/<ID>.md` (branch, SHAs, files, evidence with quoted lines, tests, mutation result, live checks for the GM, unverified items) and ends with a ten-line summary. `ls /root/sf2e-wt/reports/<ID>*` before reusing an id.

**Lifecycle.**
1. **Review or plan:** goal, stop condition, files each task may touch. For a review round: four read-only reviewers by area plus the coordinator on manifest, workflows, entry point and the UI harness; then verify the top findings in the code.
2. **Decide:** cards to JT for every design call; dispatch the independent tasks meanwhile.
3. **Split and dispatch:** worktrees, prompts from the template, one message per wave.
4. **Merge as they land:** read the diff, `git merge --no-ff work/<ID>` into `work/<ROUND>-BATCH`, run the all-tests loop after each merge (a test in one branch can pin source text another branch changed: fix the pin on the batch branch).
5. **Integrate (coordinator):** QA rows in `docs/qa-checklist.md` (one new section per round), one What's new entry per GM-visible theme at the top of `RELEASE_NOTES` (2 to 5 bullets each, ids never renamed), button names and quoted strings updated in README and docs, PLAYBOOK §1/§8/§9, `docs/next-qa.md`.
6. **Gate:** `git fetch origin main && bash tools/release-check.sh --no-ui`, then the harness directly (`cd tools/ui-preview && npm install && npm install --no-save playwright@1.64.1 && SPF_SHOOT_FREEZE=1 node shoot.mjs`); view a few merged PNGs.
7. **Land:** `git merge --no-ff work/<ROUND>-BATCH` into `next` in `/root/simplySF2e`, rerun the all-tests loop, `git push origin next` (backup only; no workflow fires), remove the worktrees and `work/*` branches.
8. **Milestone PR to `main`:** only when JT asks or the coordinator judges a live test worth it (§3.6). `main` is protected: the PR needs a passing `verify`; read `Benches` too. Body lists every id in `docs/next-qa.md`; merging publishes one beta. `docs/next-qa.md` stays as the promotion checklist until JT's live pass logs its checks in `docs/live-log.md`; then clear the logged sections.
9. **Hand off:** rewrite §1, add lessons to §8.

**Worker prompt template.**
```
You are a worker on simplySF2e (Foundry VTT v14 module for Starfinder 2e; plain ES modules in scripts/*.mjs, no build step; tests: node scripts/<name>.test.mjs). Read /root/simplySF2e/PLAYBOOK.md §3, §4, §7 and §8 first. Task <ID> — <title>.
Work only in: /root/sf2e-wt/<ID> (git worktree, branch work/<ID>, already created). cd there first. Never edit /root/simplySF2e or any other worktree. <Who else is editing which methods of a shared file, if anyone.>
Context (verified by the coordinator): <facts with file:line and quoted code; the failure scenario>
Owner decision (JT, <date>): <the card's answer, verbatim> | none
Do exactly this: 1. <step with file + line anchor> 2. ... <for an unproven data shape: "investigate first" with the paths to the pinned cache and the installed bundle, and what to do for each outcome>
Out of scope: <neighbouring issues the worker must leave alone>
Rules: only change <files>. No hand-authored REs, no invented schema, no AI-chosen numbers, no PF2e shapes from memory; esc/toHtml for AI text; fail closed. No lang/template/CSS change unless listed. Keep each file's line endings and style.
Git: commit in the worktree only (identity is set); new commits only; do NOT push, open PRs, amend, or touch other branches.
Verify: node --check touched .mjs; the all-tests loop prints no FAIL; git diff --check; mutate the fix out in a scratch copy (cp -r to <scratchpad>/<ID>-mut, never the worktree) and confirm the new test fails. UI: harness exit 0, view the PNGs.
Report: write /root/sf2e-wt/reports/<ID>.md with branch, SHA(s), files, evidence (quote a line for every "verified"), tests, mutation result, live-Foundry checks for the GM, anything unverified. Final message: a 10-line summary.
```

**Reviewer prompt template (read-only area review or independent diff review).**
```
Read-only review of <area | work/<ID>> in simplySF2e. Repo /root/simplySF2e, branch next. Do NOT edit, commit, or create files in the repo. No network.
Scope: <files to read in full | git -C /root/sf2e-wt/<ID> diff <base> HEAD>. Context: PLAYBOOK §3, §7, §8; earlier findings to skip: <reports>.
Look for, in priority order: 1. <security> 2. <correctness / data integrity> 3. <Foundry v14 misuse> 4. <structural hazards>.
Verify each finding end to end, including callers. Mark it CONFIRMED (traced) or PLAUSIBLE (say what you could not verify). Small node experiments go under <scratchpad>.
Output (final message only): at most 15 findings, most severe first: `path:line — severity — CONFIRMED|PLAUSIBLE — defect. Failure scenario: input/state → wrong result. Evidence: quoted line(s).` Then 3-6 lines on the area's structure. No praise, no patches.
```

### Alternative: herdr terminals

Use this when JT says "spin up the crew". The same worktrees, prompts and reports apply; the lead engineer (Sonnet terminal) may then do tier-2 reviews and the batch merge, and the coordinator still reads every diff and lands.

**Spawning the crew (JT says "spin up the crew" and the coordinator runs this; nothing else to set up).** `hc` = `herdr-core`. The coordinator is the Claude Code session JT is talking to (Fable 5.2); the four workers are herdr terminals the coordinator starts by name, so their addresses never need looking up:
```
cd /root/sf2e-wt && for spec in lead:sonnet w1:haiku w2:haiku w3:haiku; do
  n=${spec%%:*}; m=${spec##*:}
  hc run --name "$n" --bg --outlive-parent --no-notify --no-parent --cwd /root/sf2e-wt \
    bash -lc "claude --model $m --permission-mode auto -n $n"
done
```
- Names: `lead` (Sonnet 5.5, lead engineer), `w1` `w2` `w3` (Haiku 5.5 workers). Every `hc send`/`hc read`/`hc kill` takes the name in place of `t9`-style addresses. `hc ls` shows `"name":"w1"` with the live address.
- First launch in a folder shows Claude Code's "Quick safety check" trust dialog with **"No, exit" selected by default**: `hc keys <name> down` then `hc keys <name> enter` (verified 2026-11-08). `/root/sf2e-wt` is trusted now, so the dialog does not return there; it does return for any other `--cwd`. Never `hc send` text while the dialog is up (the text lands in the dialog).
- Ready check (about 10 s after launch): `hc ls` lists each name with `"agent":"claude-code"`; `hc read <name>` ends with `⏵⏵ auto mode on`. Then `hc send w1 "Reply with only the word pong."` once if in doubt.
- Workers' cwd is `/root/sf2e-wt` (prompts, reports and worktrees live under it); every prompt still says `cd /root/sf2e-wt/<ID>` so a worker never edits `/root/simplySF2e`.
- Stop the crew ("close the sessions"): `for n in lead w1 w2 w3; do hc kill $n; done; sleep 3; hc ls --all` and `hc rm <address>` for each finished entry. Kill only after `hc ls` shows every name `done` and no report watcher is pending; a killed worker loses only its chat context (all work is in commits and `/root/sf2e-wt/reports/`).
- One coordinator only: the coordinator never spawns a second Fable terminal; subagents (Agent tool) cover extra reviewers, Opus visuals and bursts.
- Addresses in the older notes (`t1p`, `t1t`, `t9`, `t1q`, `t1s`) belong to the terminals JT started by hand on 2026-11-08; the named recipe above replaces them.

**Terminals, day to day.**
- Dispatch: `hc send <t> "/clear"` (wait 3-4 s), then `hc send <t> "Read /root/sf2e-wt/prompts/<ID>.md and do the task."`. Never send to a `working` terminal. `/clear` before every new task so old context does not leak.
- Wait: a background `until [ -f /root/sf2e-wt/reports/<ID>.md ]; do sleep 10; done` per expected report, never `sleep` in the foreground and not `hc wait` (it returns at once while a Claude Code Monitor is pending). A terminal that ends its turn with monitors running may never resume: nudge it with the fact it waits for.
- Result: every worker, reviewer and the lead engineer writes `/root/sf2e-wt/reports/<ID>.md` (follow-ups append `## Fix`, `## Fix 2`) and replies `DONE <ID>`. `hc read` shows only the visible pane; never rely on it for content.
- Report names: `<ID>.md` build, `<ID>-T1.md` / `-T1b.md` / `-T1c.md` tier 1 and re-checks, `<ID>-T2.md` lead engineer's tier 2, `<ID>-T2i.md` independent tier 2 by a subagent, `BATCH-n.md` integration. Ids are reused across sessions: `ls /root/sf2e-wt/reports/<ID>*` before dispatch; move old sets to `reports/archive-<date>/`.
- Subagents report in their final message; the coordinator asks them to also write the report file so the ladder has the same artefacts.

**Terminals, day to day.**
- Dispatch: `hc send <t> "/clear"` (wait 3-4 s), then `hc send <t> "Read /root/sf2e-wt/prompts/<ID>.md and do the task."`. Never send to a `working` terminal. `/clear` before every new task so old context does not leak.
- Wait: a background `until [ -f /root/sf2e-wt/reports/<ID>.md ]; do sleep 10; done` per expected report, never `sleep` in the foreground and not `hc wait` (it returns at once while a Claude Code Monitor is pending). A terminal that ends its turn with monitors running may never resume: nudge it with the fact it waits for.
- Result: every worker writes `/root/sf2e-wt/reports/<ID>.md` (follow-ups append `## Fix`, `## Fix 2`) and replies `DONE <ID>`. `hc read` shows only the visible pane; never rely on it for content.
- Report names: `<ID>.md` build, `<ID>-T1.md` / `-T1b.md` tier 1 and re-checks, `<ID>-T2.md` lead engineer's tier 2, `<ID>-T2i.md` independent tier 2 by a subagent, `BATCH-n.md` integration.

**Review ladder (terminals).** Tier 1 fresh Haiku (a terminal that did not build it) → tier 2 Sonnet (lead engineer, or a fresh Sonnet subagent when the lead engineer built it) → tier 3 coordinator reads every diff. A finding goes back to the builder as a **new** commit (never amend), and the fix climbs again from the tier that found it. Reviewers run the tests and mutate the fix out in a scratch copy; a "verified" claim without a quoted line is unverified. On 2026-11-08 this ladder found real defects in 6 of 10 code branches before merge.

## 7. Verified against real source — do not re-litigate

The first four bullets are PF2e-era checks inherited with the builders (re-verify if the schema area is reworked); the rest were checked against v14-dev sf2e between 2026-10-01 and 2026-10-25.

- Setting all five `build.attributes.boosts` tiers regardless of level is safe (`character/document.ts` slices by `allowedBoosts`).
- A PC spellcasting entry's `proficiency.value` is a floor, not a cap (`spellcasting-entry/document.ts` takes `Math.max` with `base-spellcasting`).
- `details.languages.value` is not truncated; the system adds Int mod to `build.languages.max`.
- Never write grade-derived values (grade credits, grade level) into a graded/runed item's `system.price`/`system.level`. `physical/document.ts` `computeLevelRarityPrice()` derives both on every prep from the stored base price and level (`physical/helpers.ts:38-39,61`, sf2e-1.6.1), so keeping the cloned base's own values is correct, and adding grade values would double-count (re-verified 2026-10-25, `tools/pipeline-bench/FORGE-REPORT.md`).
- A PC's focus pool needs no rule: `resources.focus.max` resets to 0 each prep and each embedded non-cantrip focus spell adds 1, capped at 3 (`item/spell/document.ts`, `creature/document.ts`; re-verified 2026-10-02). An NPC pool is plain actor data. Mystic, Witchwarper and Technomancer have focus spells. A Technomancer's initial magic hack is not GrantItem'd by the data; `pc-support.mjs` maps each programming language `_id` to its hack (cited from each language's description, tag `sf2e-1.6.1`).
- Credits/UPB: `ActorInventory.addCurrency` clones bundled `credstick.json`/`upb.json`; the credit amount is `system.price.value`. No sf2e gold-piece UUIDs exist.
- G1 skills: sf2e adds `computers` (int) and `piloting` (dex) (`src/scripts/config/index.ts`). NPC core skills are written to `system.skills.<slug>.base`, never as lore items (`item/lore.ts` appends `-lore`).
- Spell consumables are spell **gems**, not scrolls (`config/spell-consumables.ts`).
- The rest hook is still `pf2e.restForTheNight` in v14-dev; no `sf2e.` variant exists.
- Module art: the system's own `moduleArt` map (`system/module-art.ts`) only registers `pf2e.*` packs, so sf2e creatures get art-module art through Foundry core `CompendiumArt`. Core `CompendiumArt` injects that art into compendium documents, so a scaffold's `img`/`prototypeToken.texture` already carry it. This is inferred from core's type docs (core JS isn't public); if it ever fails, the creature falls back to the sf2e default art. The system default actor art is `systems/sf2e/icons/default-icons/<type>.svg` (`actor/base.ts` `getDefaultArtwork`), which is also what every sf2e NPC ships.
- Creature data snaps to published values: speeds and sense ranges to the 452 NPCs of the seven creature packs; generated casters get 3 slots per rank (`NPC_SLOTS_PER_RANK`); Recall Knowledge follows GM Core pg. 54; narrative abilities with dice/DC/HP text are dropped; a strike named after a carried weapon takes that weapon's damage, traits and range.

- sf2e glossary (`sf2e.bestiary-ability-glossary-srd`) ships 7 abilities with blank values (`@Damage[(0)`, `dc:` empty, `dc=0`, `Rupture [0]`, `<p>0 feet.`, `[Size]`/`[Listed …]`, Aura radius 0); published NPCs always fill them per creature (`/root/sf2e-wt/reports/I-ZERO.md`). GM Core has no rule for Rupture, aura distance or size limits; the Alien Core ability glossary entries are not on AoN. GM Core pg. 128: creature ability DCs use the Spell DC table; pg. 129: aura DC usually moderate; pg. 128 Area Damage table (unlimited/limited), checked against two independent AoN fetches.

- Aura rule: v14-dev `src/module/rules/rule-element/aura.ts` accepts `{key:"Aura", radius}` alone (radius clamped 5-240, rounded to 5; `traits`, `effects` default empty; slug defaults from the item); it only draws the aura and registers `actor.auras` — saves/conditions are not automated without `effects`. Same-slug auras on one actor merge (names are made unique per creature).
- Currency has no system cap (v14-dev, fetched 2026-11-08): `item/physical/coins.ts` constructor floors and abs each denomination with no maximum; sf2e `toString` prints `Math.ceil(copperValue / 10)` plus "credits" as plain digits (no gp normalisation, no thousands separator); `item/treasure/document.ts` reads a Credstick's stored `sp: N` back as N credits; `actor/inventory/index.ts` `addCurrency` merges credits unbounded; `actor/sheet/base.ts:343-344` wealth totals use the same path. `CURRENCY_ITEM_MAX` (5,000,000 since 2026-11-08) is the only ceiling. Equipment grade labels: `static/lang/en.json` `PF2E.Item.Physical.Grade.<slug>` = Commercial, Tactical, Advanced, Superior, Elite, Ultimate, Paragon (the module's `ItemForge.Grade*` keys mirror them).
- Foundry 14 `Notifications` (pf2e v14-dev `types/foundry/client/applications/ui/notifications.d.mts`, fetched 2026-11-08): `NotificationOptions` has `localize`, `format` (values passed to `Localization#format`), `escape` ("whether to escape the values of `format`") and `clean` ("clean the provided message string as untrusted user input; no cleaning is applied if `format` is passed and `escape` is true..."). Defaults are not in the types. The module's standard since BATCH-4: any AI name or provider error text goes `ui.notifications.X(KEY, { localize: true, format: { name }, escape: true })`, never a pre-formatted string; `generator-app.races.test.mjs` scans the source for it.
- Enricher patterns (v14-dev `src/scripts/hooks/init.ts`): `@(Check|Localize|Template)[...]`, `@(Damage)[...]` with nested brackets, `[[/act ...]]`; Foundry core adds `@UUID`/`@Embed`/`@Compendium` and `[[/r]]`. A U+200B after `@` / `&` and between `[[`/`]]` (`inertProse`) stops all of them.

## 8. Traps and lessons

Each line is a bug class that already cost a fix. The full story is in `docs/archive/history-pf2e.md`.

**Foundry / system data (silent failures)**
- A wrong pack id (`pf2e.*` instead of `sf2e.<name>`), RE key, or slug vs camelCase matches nothing and fails quietly. Check the real source.
- Runtime-built translation keys look unused to `i18n-keys.test.mjs` (§4). The 2026-10-25 cleanup nearly deleted two live ones; the tier-1 review caught it.
- PC feat placement: slot feats set `system.location` to `<group>-<level>` (Free Archetype: `archetype-<level>`, category still `class`); ABC-granted feats use the granting item's `_id` (`pc-builder.mjs`).
- Attribute boosts live on each ABC item (`boosts[*].selected`, `keyAbility.selected`), applied by `assignItemBoosts`/`resolveKeyAbility`; skill increases follow the class's own `skillIncreaseLevels`.
- Background Lore is an embedded `type: "lore"` item at rank 1. NPC core skills are `system.skills.<slug>.base`.
- Item pre-create hooks shift current HP, so set PC HP to the derived max after embedding. Awaiting embedded creation does not settle detached `_onCreate` rule updates.
- `GrantItem.preselectChoices` skips option predicates: keep predicate exclusions, and leave predicated or dynamic choices to native prompts (`choice-set.mjs`). A finished create does not mean every choice is answered; report unresolved hints.
- Graded property-rune keys put the grade first (`greaterFlaming`; use `propertyRuneKey`). Exclude fundamental runes from property candidates or they are priced twice (`runes.mjs`, legacy path).
- A scaffold token's `name` and `texture` are copied onto the new actor; set the name and keep mapped token art (`createActor`, `reskin.mjs`).

**Pipeline safety**
- Exact-reference resolvers check the issued candidate identity plus pack. Pack membership alone lets a forged `{packId, _id}` through.
- A run-level limit is not a step failure. `AIRequestError.runLimit` must be rethrown by every catch that otherwise degrades gracefully (`refineSpells`, `refineCreatureAbilities`, `refineCreatureFeats`, `refineEquipment`, `refineLoot`, `choice-set`'s callback, the generator's choice rounds), or a budget/deadline hit continues the run and commits a half-built actor with a generic message. Same for `cancelled`.
- A deadline armed inside a timer that every stream chunk resets is not a deadline. Arm one absolute timer per request; a keep-alive stream otherwise outlives it forever. Test it with a chunked SSE stub, not a silent socket, and race the assertion against a watchdog so a regression fails fast instead of hanging CI.
- A continuation step inside one run (`_beginProgress(..., { reuseRunSignal: true })`) must not open a second budget window, or spent tokens reset every choice round.
- Offline AI tests pass vacuously when the production selector early-returns (no wishlist → no request). Every fixture must assert result content, the request count, and a prompt/catalog fragment in the request body, or it is decoration.
- Mutate each production check the suite claims to protect and confirm the suite goes red. A negative fixture built by removing several keys at once hides which check it covers; compose it from a known-good payload and change exactly one leaf.

**Tools and CI**
- `provider-setup-app.test.mjs` runs the app in a VM context, so its arrays and objects carry another realm's prototypes: `assert.deepEqual` against a literal fails on identical-looking values. Compare `join()` or `JSON.stringify()` output.
- A manual tool's fixed arguments must be validated offline. Call every task entry against a stubbed provider and fail on a `TypeError`; otherwise a signature drift shows up as "this model is bad" in the matrix.
- A benchmark gate fails on **FAIL**, never on WARN: WARN is the documented steady state (class-bench alone is 31 WARN). `class-bench/run.mjs` needed an explicit `process.exitCode` before CI could gate on it.
- Never add a blind retry to a POST on a network error: the request may already have been received and billed. Retrying a rejected GET is safe; that is the only place `retryNetworkErrors` is used.
- A cost report must price prompt and completion separately from their own counts. Averaging the two prices and multiplying by the total is silently wrong.
- Clear a draft only after writes verify; roll back only documents this run created; a retry must not duplicate actors.
- Match model picks against the offered catalog once. Keep an issued pick's identity through document loading and price checks so an unavailable pick is counted once.
- Each run owns an AbortSignal. `Cancelled` is never retried or reported as a timeout. Parse AI JSON with string-aware brace matching; a `length` truncation fails closed; reasoning-channel text is never the answer; the final SSE record can arrive at EOF.
- An explicit empty AI selection is a valid answer, not a failure. Candidate lists have fixed ceilings and are never expanded to fit.
- API keys never live in world settings and are bound to their exact endpoint; no key goes over plain http to the internet (`settings.mjs`).
- Macro bodies cannot import helpers: they embed a fixed `escHtml` and receive pre-escaped names (`macro-templates.mjs`).

- Build test inputs with the production normalizer (`normalizeConcept`, the stat builder), never hand-written post-normalize objects. FIX-B's resolve check required a strike `damage` field that concept strikes never have, so every Trample would have been dropped; the tests passed because their fixtures carried `damage`. Assert the shape the check really sees.
- When a pick is checked early (resolve) and built later, both must run the same decision. Two hand-kept checks drift; dry-run the build function at resolve instead.
- A "longer, clearer" copy change can break layout: T-ERR's `Party.None` text widened the Generator by 172 px through a `min-width: max-content` row. Run the UI harness on any batch that changes GM-visible strings, not only on template/CSS changes.
- `ai.creatureFidelity.test.mjs` forbids naming published abilities in the creature prompt. Describe behaviour, not names.

- A TUI agent may sit on a dialog (idle-session, permission, compact) after long idle; `hc send` then reports `started:false`. The coordinator must not answer another agent's prompt (auto-mode blocks it, rightly); route the task to a subagent instead and tell JT.
- Reviewers repeatedly caught bugs whose tests used fixture shapes production never produces (Trample damage, selector `{name, candidate}` refs, cost total-only usage). Every new feature gets one end-to-end test through the real normalizer, the real candidate list and a selector stub with the production return shape.
- QA row ids are global: pick a free prefix (`grep -n "^| <id>\." docs/qa-checklist.md`) and run `release-check.sh` — it catches duplicates.
- One Claude Max account feeds all five terminals and every subagent. Keep Haiku tasks small, spawn Opus only for UI/UX or planning, and stagger heavy runs (benches, harness) so one burst does not stall the others.

- Task ids get reused across sessions: `/root/sf2e-wt/reports/` still held a 2026-11-06 `T-COST*` set when a new T-COST ran on 2026-11-08. Before dispatch, `ls /root/sf2e-wt/reports/<ID>*`; pick a fresh id or move the old files to `reports/archive-<date>/`.
- `hc wait <t>` returns at once when a terminal ended its turn with Claude Code Monitors still running (status `done`, turn unchanged); the agent resumes only when its monitor fires, which it may never do. Watch for the report file instead (`until [ -f /root/sf2e-wt/reports/<ID>.md ]; do sleep 5; done` in the background) and nudge the terminal with the fact it is waiting for when the condition is already met.
- Two reviewers writing `<ID>-T2.md` collide: a fresh tier-2 subagent for a Sonnet-built branch writes `<ID>-T2i.md`. Name the fresh reviewer in the batch prompt for every branch Sonnet built; on 2026-11-08 the coordinator forgot and the lead engineer caught it itself.
- A literal that looks like a copy of a constant may be a separate silent clamp on another path: tying builder.mjs's `100000` to `CURRENCY_ITEM_MAX` also lifted the ceiling on NPC/PC coin padding from level 13 up. Tier 2 caught it (2026-11-08). When a task says "align literals to the constant", first list what each literal bounds and whether raising it changes any outcome; disclose any change in What's new and a QA row.
- Parallel branches collide on QA row ids (two branches both added 7.10 on 2026-11-08). The coordinator reserves the id in each prompt (check `docs/qa-checklist.md` on `next` and every open `work/*` branch), or asks for a block-suffixed id, before dispatch.
- A child branch cut from a parent that then receives fix commits is stale: on 2026-11-08 T-BUG-PROV and T-BUG-SHOPS had to be deleted and recreated after their parents' tier-1 fixes. Cut a stacked branch only after the parent has passed tier 1, and merge parent before child.
- Fresh reviewers caught defects in the lead engineer's own branches twice today (T-CAP: a literal that was a silent clamp elsewhere; T-BUG-GEN: epoch not bumped on every busy start, Create All racing a queued loot fit). Never let the builder's terminal review its own branch, even for a small follow-up.
- A multi-file edit script must write each file right after its own checks pass, or assert everything first and write last; on 2026-11-08 one stale assertion left PLAYBOOK unwritten while the other files were already committed under a message that named it.

- **A cloud session cannot reach `api.github.com`, so `tools/class-bench/fetch.mjs` stops at its tree listing (401).** `git` and `raw.githubusercontent.com` do work (2026-11-14). Fetch the pinned commit without blobs (`git init`, `git fetch --depth 1 --filter=blob:none https://github.com/foundryvtt/pf2e <BENCH_SHA>`, `git ls-tree -r --name-only FETCH_HEAD > tree.txt`), then run `fetch.mjs --sha <BENCH_SHA>` under a `node --import` shim that answers the `/git/trees/` request from `tree.txt`. Keep the clone and the shim in the scratchpad.
- **A prompt change is a contract change for every test that pins prompt text.** The token pass changed the catalog line format and four golden fixtures, three `ai.*` tests and `whats-new.test.mjs` (it pins the newest note id) had to follow. Grep the tests and `tools/golden-replay/fixtures/` for the old text before changing a prompt, and keep `explicit concept constraints override` on every grounding step (`ai.creatureFidelity.test.mjs`).
- **A cleared browser cache takes the harness with it.** On 2026-11-09 `/root/.cache/ms-playwright` was gone and `shoot.mjs` failed with "Executable doesn't exist ... chromium_headless_shell-1248". From `tools/ui-preview` after the two `npm install` lines: `npx playwright install chromium-headless-shell` restores the build pinned by 1.64.1.
- **A usage limit kills reviews mid-report.** One Haiku wrote "INCOMPLETE (not PASS)" when the account ran out; another terminal's half-done merge branch was left behind. After a limit: respawn the crew, `grep VERDICT` every report dated near the cut, rerun any that is partial, and verify a half-built `work/BATCH-n` yourself (release-check plus the harness) or rebuild it. A handoff file in `/root/sf2e-wt/reports/HANDOFF-<date>.md` written before stopping made the restart a five-minute job.
- **Old-vs-new comparisons need a frozen base.** Tier-1 prompts that import "the base" from `/root/simplySF2e` break when a batch lands on `next` mid-review. Export it once (`git archive <sha> | tar -x -C /root/sf2e-wt/base-<sha>`) and point reviewers there.
- **A guard added for one entry point hides the others.** The first hunt guarded Provider Setup's own connection select against a run in another window; the header selects of the four tool windows, and Provider Setup's Create and Delete, changed the active connection with no such check (found 2026-11-09). When a fix adds a guard, grep for every caller of the function it protects (`selectProviderConnection`, `createProviderConnection`, `deleteProviderConnection`) before closing the finding.
- **A lock set for a whole run blocks the run's own last step.** `#createPending` was set by `#runGeneration` and checked by `#createEncounterActors`, so one-click Generate in Encounter mode built the preview and silently created nothing. No test called `runGeneration` with `create: true`. Every mode's one-click path needs one test through the real app.
- **"A preview exists" is not "this call made a preview".** Generate created the previous Character preview when the new call returned early on an empty prompt. Gate a follow-on step on the return value of the step before it, never on leftover state.

**Release and process**
- A tag pushed with the default `GITHUB_TOKEN` does not fire `push: tags`; releases chain through `workflow_call`. In a reusable workflow, `github.event_name` is the caller's event, so use `inputs.version`. `node --check` never catches these; a `.yml` change needs a real test merge.
- Fresh-context review has caught real bugs many times; a builder's self-report is not verification.
- `hc read` loses a TUI agent's scrollback (the first T1 report on 2026-11-05 was unreadable). Always have agents write reports to files.
- Parallel workers need one worktree each and disjoint files; shared worktrees collided before. Set identity with `git config` in each new worktree.
- `hc read` shows only the visible pane of a TUI agent; `hc send --if idle` refuses a `done` terminal (send without `--if` after checking `hc ls`). If a worker terminal stops on a permission prompt, the coordinator must not answer it; tell JT.
- JT sometimes merges while a review is still running. Say when one is in flight; fixes for a merged PR go in a new PR.
- Keep each file's existing line endings (LF on this VPS clone); `git diff --check` must stay clean.
- `tools/release-check.sh` UI step runs `npm install`, which drops a `--no-save` Playwright; run `node tools/ui-preview/shoot.mjs` directly after `npm install --no-save playwright` if it reports `Cannot find module 'playwright'`.
- The offline class bench (`tools/class-bench/`, fetch then run) builds every class x level against real pack JSON; use it before claiming a PC-pipeline fix works.
- Promoting an existing beta pre-release to stable does not make GitHub recompute Latest (v0.1.4 stayed behind v0.1.3 until `gh release edit v0.1.4 --latest`). `release.yml` now sets Latest on a stable publish when the tag is the highest stable version. Always check `releases/latest/download/module.json` after a stable dispatch.
- Squash merges hide merged branches from `git branch --merged`; match branch tips to merged PR heads through the GitHub API.
- A stacked branch carries its parent's commits: land the parent PR first, or the child PR re-includes the whole parent diff. Rebuild the child branch on the new `main` afterwards so its diff is only the batch.
- Two implementations of the same concern merge **textually clean** and still be wrong. `scripts/ai-transport.mjs` here had a landed Retry-After/jitter path and a branch's network-retry path; the ort merge succeeded, and only reading the merged function showed they composed correctly. Read the merged file, then test it.
- Stray 0-byte untracked files (a killed run's leftovers) block `git merge` with "untracked working tree files would be overwritten" when the branch tracks those paths. Check `git status` before a merge, not after it fails.

- **Watchers on report files, not headings.** A `grep -q "## Fix"` watcher fired on an older heading in the same report; wait on a new commit SHA plus a clean tree (`git status --short` empty), or on the exact heading at line start (`^## Fix$`).
- **A fix commit can land after the integrator merged.** Three times today (U3, U5-SETUP twice) a fix arrived while Sonnet was already integrating; the fix is a second `git merge --no-ff work/<ID>` into the batch branch plus a re-check, never a reset. Prompt integrators to check `git -C /root/sf2e-wt/<ID> log` right before merging.
- **Copy sweeps need a state check per string.** "Press Generate another shop" was false in the state that shows the message (the button reads "Generate shop" there); "Waiting for the AI provider" showed only on Create flows with no AI request. Tier 2 must trace where each reworded string renders before a sweep lands.
- **Visual branches hide behaviour changes.** U4B's "Welcome as a boot sequence" gated Connect behind a tile click (a GM with a saved key lost a step); the coordinator reverted it. Any designer task gets "no behaviour change" spelled out and a tier that diffs the app files against base.
- **New hints need every update path.** U5's visible saved-key hint was correct on render and stale after Load models because `#refreshAfterSave` patched the DOM in place (BATCH-5). When a template gains state-driven markup, grep the app for every in-place DOM update of that region.
- **CSS "no-op" fixes.** `min-width` under a rule that fixes `width` does nothing; a local `--spf-icon-btn: var(--spf-icon-btn-sm)` is invalid until the token exists. Use `width: var(--spf-icon-btn-sm, var(--spf-icon-btn))` so the fallback holds before the shared branch merges.
- **Harness identity.** `SPF_SHOOT_FREEZE=1` makes PNGs stable except a native indeterminate `<progress>` (shadow DOM, not CSS) and occasional `-short` flakes; for "no visual change" proofs compare the rendered `out/*.html` byte for byte and the PNGs only by eye.
- **Stopping a stale subagent.** A finished subagent can be resumed from its transcript view and start burning tokens again; `TaskStop` by its id ends it. Its report lives in the repo docs by then, so nothing is lost.
- **An issued candidate ref is not an index entry.** `candidateRecord` issues `{packId, _id}` only; `entry.system`, `.type` and `.name` are undefined on it. Resolve it with `getIndexEntry(ref)` (compendium.mjs) before reading data, and keep the ref itself for identity. Production always takes the issued path, so a test that builds entries by hand misses this (R3-SPELL, 2026-11-10).
- **A name is not a trait or a slug.** `slugify(name)` gives `ysoki` and `g-folian`; the pack says `ratfolk` and `gfolian`. Read traits from the document and test against every document in the pinned pack (R3-PC).
- **Parallel workers on one file.** Two subagents edited `provider-setup-app.mjs` (save path vs open helper) and two edited `generator-app.mjs` (handlers vs character methods) at once. Naming each worker's methods in both prompts kept the code merges clean; what still broke was a conflict where both changed the same call and a source-scan test in one branch that pinned text the other replaced. Merge one branch at a time and run the all-tests loop after each merge (R4, 2026-11-10).
- **A test that only appends keeps both sides.** When two branches append blocks to the end of one test file, git reports a conflict; keep both blocks and re-add the closing brace that sat outside the conflict (R4 `provider-setup-app.test.mjs`).
- **Ask the data before fixing.** The upgrade-slot "bug" (description never indexed) was real code but changed nothing: sf2e 1.7.0 has no capacity data. A prompt that says "investigate first, then choose (a), (b) or (c)" let the worker report the false alarm and remove the dead code instead of building a parser (R3-SLOTS).
- **A cited table can still be wrong.** `STRIKE_ATTACK.high` at 23/24 was off by one for months under a "CITED" comment. A row whose step pattern breaks is worth one page fetch; pin the corrected cells in `tables.test.mjs` with the URL.
- **Subagent reports are leads.** A worker's "verified" needs a quoted line; the coordinator reads the diff and, for UI, the PNGs. In R3/R4 the read found one stale warning string, one bullet over the word cap after a coordinator edit, and one fixture-only inconsistency.
- **Never symlink the bench cache into a worktree.** A bench run wrote `results.json` through a symlink into `/root/simplySF2e` (gitignored, harmless, but outside the worktree). Copy it.
- **A vm-module test harness must mock every new import.** Adding one shared helper to `app-base.mjs` and importing it in four apps broke five `*.test.mjs` vm harnesses with `Unexpected dependency:` (2026-12-13). After adding an import to an app file, grep the test files that `SourceTextModule` it and extend their `mocks` maps in the same commit.
- **`assert.deepEqual` across a vm realm fails on identical arrays.** Objects created inside `vm.createContext` have their own Array prototype; compare elements (`parts?.[0]`) or use the harness's `plain()` helper instead.
- **The i18n-keys scan only sees `localize`/`format` call shapes.** Macro bodies resolve strings through their own `loc`/`locf` helpers; `macro-templates.conditionSafety.test.mjs` now asserts every referenced `ItemForge.Macro*` key exists in `lang/en.json`. A new string-resolution helper needs its own key-existence guard.
- **Foundry macros need explicit ownership for players.** Default ownership is NONE for everyone but the creator; v14 `Macro#canUserExecute` requires ≥ LIMITED. Companion macros (and their folder) must set `ownership: { default: 1 }` or the item's player owner cannot press Activate.
- **The UI harness drew a monospace font until 2026-12-14.** With no Foundry core CSS, text fell back to Liberation Mono, so every older PNG wraps wider than a world does. `render.mjs` now loads `@fontsource/signika` (300 to 700) and `shoot.mjs` waits for `document.fonts.ready`. A layout that fit only because of the old fallback now wraps differently.
- **Button rule specificity.** The base `.simplysf2e .window-content button` is (0,2,1), so a variant written `.simplysf2e .spf-icon-btn` (0,2,0) loses to it. Write variants as `.simplysf2e button.spf-x` after the base, and app button rules as `.simplysf2e .window-content .spf-x` (0,3,0). The pressed rule `.window-content button[aria-pressed="true"]` is (0,3,1), so a selected tile needs (0,4,0), for example `.window-content .spf-kind-choice.spf-kind-selected`.
- **A floated legend at `width: 100%` needs `box-sizing: border-box`.** Sources' category legends were 4 px wider than the 460 px window because their padding added to the width. The harness failed on sideways scroll.
- **A filtered `shoot.mjs <fragment>` run empties `out/` first.** Shoot the full set again before you read or report PNGs of other fixtures.
- **Try a display font on real button labels at UI size before adopting it.** Chakra Petch looked right in a large specimen, but at 13 px its lowercase t and f leave visible gaps ("Aut horize", "generat ion"); kerning was on and did not help. Oxanium replaced it. Render the actual strings (`Authorize for this endpoint`, `Cancel generation`) in a button at the harness size.
- **Letter spacing turns ligatures off in Chrome.** A tracked "Preview first" rendered as "Preview f irst" because the face's fi ligature stopped applying. Track capitals only; `ui.layout.test.mjs` fails any rule that sets `letter-spacing` without `text-transform: uppercase`.
- **A cut corner needs its own stroke.** `clip-path: polygon(...)` cuts the border too, so the edge stops at the cut. The `.spf-card` background's first layer is a `linear-gradient(to top right, ...)` in `--spf-card-edge`, sized `var(--spf-cut)` and painted on `border-box`, which draws the diagonal. Recolour a panel's edge by setting `--spf-card-edge`, or the cut keeps the old colour. The clip also cuts anything that reaches past the panel: shadows, and a focus ring at the very corner.
- **Decorative pseudo-content needs empty alternative text.** The panel titles' `//` is `content: "//" / ""`, so screen readers skip it.
- **A one-weight font fakes bold.** Share Tech Mono ships only 400; a rule that sets it with `font-weight: 600` gets a synthetic bold. Mono rules set `font-weight: 400`, and the layout test fails any mono rule with a heavier weight.
- **A selected tile loses its look under the pointer.** The shared hover `.simplysf2e .window-content button:not(:disabled):hover` is (0,4,1) and beats a (0,4,0) selected rule, which dropped the lit lower edge on hover. List the selected rule's own `:not(:disabled):hover` form beside it.
- **`localhost` in a provider URL is the GM's computer, not the Foundry host.** The module runs in the browser, so a Foundry on a VPS can use a model on the GM's desktop. Both gates are on the GM's side: the server's CORS allow-list (`OLLAMA_ORIGINS` with the exact Foundry origin) and the browser's local network permission (Chrome 142+ asks once). Keep the UI wording in step with `getProviderAuthWarningKey`: the setup hint kept saying an HTTPS page could never call an http provider long after loopback was exempted.
- **The live URL and model are this browser's connection bank.** World `apiBaseUrl` and `model` are only the seed for a browser with no bank yet. `getSetting` reads the active profile once the bank exists. Saving must write the bank before key binding, or the bind still sees the old route. A browser reports a local miss as Failed to fetch for a stopped server, CORS and a blocked local-network prompt alike: name the three checks, do not claim which one failed.
- **A port names a server only when no other server uses it.** `describeProvider` names Ollama by 11434 and LM Studio by 1234, but 8080 is Basalt's, llama.cpp's and LocalAI's default, so naming Basalt by port would call every llama.cpp server Basalt in toasts and bug reports. A preset tile lights by its exact address instead (`presetForEndpoint`).
- **Class-less animation is safe only on the window frame.** ApplicationV2 draws `.window-header` once per opening and swaps only parts inside `.window-content`, so an animation on the header, its icon, title or `::after` plays once per opening with no class. Anything inside the content is re-created on a part render and would replay on every click: card effects key off `.spf-preview.spf-arrive`, and nothing may be styled as a descendant of `.spf-open` (a test fails it).
- **Clip an overlay in a flex-item button with `overflow: clip`, not `hidden`.** `hidden` makes the button a scroll container, which drops its automatic minimum width to 0, so a nowrap label can be squeezed and cut. `clip` keeps the content-based minimum, and neither cuts the button's own outline or box-shadow. The 2026-11 hover glint used `hidden` on every primary.
- **Review one-time motion by seeking, not by watching.** Add the app's classes in the page (clone `.window-header` to restart its boot), then for each time t run `document.getAnimations().forEach((a) => { a.pause(); a.currentTime = t; })` and screenshot. Finished animations without `forwards` leave `getAnimations()`, so seek forward only. An `animation-play-state: paused` style from an init script did not hold the header's animations; seeking does.
- **A T3 worktree may start from `main`, not `next`.** The 2026-12-14 revamp began at `main` (`7ee5a62`) while `next` already had the cost-profile batch in the same stylesheets. The rebase onto `origin/next` hit five conflicts: release notes, QA section numbers and `provider-setup.css`. At the start of a session, run `git log --oneline HEAD..origin/next`.

## 9. Known gaps (by design or deferred)

- **Focus:** a focus-only NPC (no tradition, so no DC) is unsupported. The NPC pool size (spell count, max 3) is a module default.
- **Item Forge passives** exist only for kinds with a published `sf2e.equipment` exemplar: item bonus, resistance, sense. Weakness, immunity and speed are hidden. No sf2e item uses an `etched-onto-*` usage.
- **Upgrades:** only `installed-in-a-weapon` / `installed-in-armor` usages are offered (`runes.mjs`, cited to `usage.ts`). Upgrade slot counts are **uncited and on hiatus** (`defaultUpgradeSlots` in `runes.mjs`: weapon 1 / armor 0; sf2e 1.7.0 declares no upgrade capacity in data, and only two armors state a slot in prose, checked 2026-11-10). Prerequisites and exclusivity are not validated; shields and ammo are out of scope.
- **PC skills/feats:** unknown grant timing and missing class data are warned, not inferred. A feat slot never takes a feat the ancestry, heritage, background or class path already grants (R4-PC, 2026-11-10; a multi-take feat needs a second copy added by hand); new Lore replacements stay manual; not live-tested. Class-path details (Operative specialization, Sniper; Solarian has no `item:tag` path) are in `class-paths.mjs`; Mystic/Witchwarper casting (spontaneous, 3 slots per rank, 5 cantrips, 10th rank at 19) and Technomancer (prepared arcane, base 2 slots) in `pc-tables.mjs`. Mechanic's Drone exocortex needs a companion the module does not create; the GM gets a whisper after Create. Exocortex and Programming Language are ordinary `item:tag` class paths. Free Archetype slot placement and ordinary prerequisites are checked (`pc-prerequisites.mjs`); a full prerequisite graph is unbuilt.
- **Technomancer spell database:** a high-level database fills only as far as the fixed spell candidate cap allows (12 per rank, 96 total; PLAYBOOK §8 says ceilings are never raised to fit). A shortfall warns at Create.
- **Rarity cap** covers ancestry/background/heritage only, by design.
- **Multiclass:** the GM picker and AI choice require Free Archetype; dedications and caster spell lists shipped in #70. A full prerequisite graph remains deferred. Live verification is still needed.

- **Ability fills/templates:** filled glossary values, Area Blast and Aura use the creature's base level; Elite/Weak leaves ability text unchanged (re-level rebuilds module-built abilities; older actors without the provenance flag are not rebuilt). Damage from the Area Damage table is approximate (published creatures tune per creature; 41% exact). Rupture is the Area Damage average (weakest fit). Area Blast has no burst shape (no clean published scaffold) and no riders; auras apply nothing automatically (the GM applies the save result). A targeted action (2026-11-14) is one creature, one save, damage from the Area Damage table (lower than a Strike on purpose), no limited use and no critical-failure rider; the GM applies the result. Single-ability reroll skips the resolve-time dry run (build backstop still guards). Two drafts with one glossary name merge into the first.
- **Cost:** manual prices are per browser (the connection bank is client-scoped). A run whose only usage is total-only with manual prices shows "Cost: unavailable (some usage could not be priced)" (`runCost` returns `{amount: null, partial: true, source: "manual"}`, pinned by `cost.test.mjs`; built 2026-12-13); `cost.mixedUsage.test.mjs` covers the mixed split + total-only shapes.

## 10. Archive (read only when needed)

- `docs/archive/where-we-were.md`: the §1 entries from 2026-11-08 to 2026-12-15 (milestones, sessions, JT decisions), moved when §1 was rewritten short.
- `docs/archive/history-pf2e.md`: the full session narrative and bug log, mostly inherited from the simplyPF2e parent. Search it before re-investigating an old question; §8 holds the lessons that still apply.
- `docs/archive/gm-ready-checklist.md`: G1–G14, how the module reached Beta.
- `docs/archive/next-steps.md`, `docs/archive/ui-audit.md`: the finished UI polish and Jev plans, and the 2026-10-02 UI audit.
- `docs/archive/pf2e/`: the PF2e-era audit.
- `docs/archive/multiclass-plan.md` (phase 1 shipped in #70), `docs/archive/openai-oauth-investigation.md` (2026-10-31 research, not built).
- Live docs outside the archive: `README.md` (GM guide), `docs/qa-checklist.md` (live QA script), `tools/ui-preview/README.md`.
