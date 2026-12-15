---
name: ui-ux
description: Design and build UI/UX changes for the simplySF2e Foundry VTT module windows (Generator, Item Forge, Shop, Treasure, Provider Setup, Sources, Manage Presets, Welcome, What's new). Use for any task that changes templates/*.hbs, styles/**/*.css, tools/ui-preview fixtures, GM-visible layout or wording. Loaded by the Opus UI designer subagent and by anyone reviewing a UI diff.
---

# simplySF2e UI/UX

The module's windows are Foundry ApplicationV2 apps rendered from Handlebars templates with plain CSS. There is no build step and no component framework. You change `templates/<app>.hbs`, `styles/simplysf2e.css` (shared tokens and controls), `styles/apps/<app>.css` (one window), `lang/en.json` (every string), and `tools/ui-preview/fixtures/*.mjs` (the harness states). You look at the result in the screenshot harness, never by guessing.

Read first: `references/anti-slop-checklist.md` in this folder (what generic AI-made UI looks like here and the check that catches it; `references/quick-reference.md` is the long form). Then `PLAYBOOK.md` §3, §4 "UI changes" and §8; `docs/ui-plan.md` "Rules for every item" (the items themselves shipped in v0.1.15); `tools/ui-preview/README.md`. When the task adds context fields the app JS does not yet supply, document them in `docs/ui-contract.md` using its table format so the wiring worker can implement exactly that.

## Hard rules

1. **Narrow layouts use `@container spf-window` on `.window-content`, never viewport `@media`.** The harness renders 720 px and 460 px; both must read cleanly, and a 360 px tall short window must keep every control reachable by scrolling.
2. **Tokens, not literals.** Colours, spacing and type sizes come from the `--spf-*` custom properties in `styles/simplysf2e.css`. Add a token there if one is missing; do not write a hex value or a px size in an app stylesheet.
3. **Never hide an active warning, a validation error, unsaved edits, a kept-at-old-level re-level line, or the run cost.** Collapsible sections are native `<details>/<summary>`; a section holding an error or a required choice renders open.
4. **Strings only through `lang/en.json`** under the window's existing prefix, rendered with `{{localize}}`. Delete keys you made unused and let `scripts/i18n-keys.test.mjs` prove it. Runtime-built key families (`PLAYBOOK.md` §4) look unused and are live: grep before deleting.
5. **AI text stays escaped.** Anything from the model reaches the template through `esc`/`toHtml`/`escAi` in `scripts/text.mjs`; never add a triple-stash `{{{ }}}` over AI text.
6. **No behaviour change beyond the task.** Template logic is display only; app behaviour lives in `scripts/*-app.mjs` and belongs to the wiring worker.
7. **Accessibility is part of done:** keyboard reachable controls, labels on inputs, a non-colour cue for selected state, `<abbr title>` or visually hidden text when a heading is shortened at narrow width.
8. **Icons:** Font Awesome 6 Free names. Foundry ships Pro, so a Pro-only icon renders blank in the harness but fine in a world; note it in the report.

## Workflow

1. `cd` into the worktree the coordinator gave you (`/root/sf2e-wt/<ID>`). Never touch `/root/simplySF2e`.
2. Baseline: `cd tools/ui-preview && npm install && npm install --no-save playwright@1.64.1 && node shoot.mjs` from the worktree. Exit 0 and PNGs in `tools/ui-preview/out/` before you change anything.
3. Read the template, its app CSS, the shared CSS and the fixture that covers the state you are changing. Fixture context shapes are copied from the real `_prepareContext()` in `scripts/<app>-app.mjs`; read the code, do not guess.
4. Make the change. One commit per item or nit so a reviewer can bisect and JT can drop one.
5. Fixtures: update or add a fixture for every state you changed and every new conditional branch. A fixture is `{ id, app, context, optionalKeys?, height?, open? }`; `open` lists `<details>` selectors to expand for a second screenshot.
6. Run the harness again: `node shoot.mjs <id-fragment>` while iterating, the full run before committing. It must exit 0 with no `note:` about sideways scroll. Open the PNGs at `@720`, `@460` and `@460-short` and look at them; the Read tool renders PNGs.
7. Verify: `node --check` on any touched `.mjs`; the all-tests loop in `PLAYBOOK.md` §4; `node scripts/i18n-keys.test.mjs`; `git diff --check`.
8. Run `references/anti-slop-checklist.md` sections 1 to 6 on every changed PNG and string. Report to `/root/sf2e-wt/reports/<ID>.md`: branch, SHA, files, each fixture id you looked at and what changed in it, the checklist lines you could not verify, new `lang/en.json` keys, any context field the app must now supply (also written to `docs/ui-contract.md`), anything you could not verify. Reply only `DONE <ID>`.

## Tool window parts

Generator, Item Forge, Shop and Treasure are three template parts each: `status` (the shared strip), `brief` (the form, root `<fieldset>`), `result` (progress, error, previews, empty state). `scripts/window-parts.mjs` lists them. Each part template has exactly one root element; the status and result roots are `.spf-part` wrappers that take no box (`display: contents`), so their children lay out as children of `.spf-window-body`. A new `<details>` in a brief or result needs a `data-fold="name"`, or it closes on every re-render. The body element and its classes (mode, busy) are created in JavaScript, not in a template.

## Console layout and motion

The tool windows open at a fixed height (`CONSOLE_HEIGHT`) and scroll inside the body. The form's run row and a result card's footer are pinned to the bottom edge (`position: sticky`), so keep the one primary action in those two places. The five small windows pin their last child `<footer class="spf-actions">` the same way (`.spf-window-body.spf-hud > .spf-actions`); nothing else may pin. `.window-content` carries two container names: query `spf-window` for "how wide is the space this layout has" (in a window 900 px or wider each pane is its own `spf-window`), and `spf-frame` only for rules about the whole window (the one-line status, the two panes). The Generator's form folds to one line once a result shows (`briefFoldContext` in `scripts/window-parts.mjs`); anything the GM must always see (a warning, a required choice) goes outside `.spf-brief-body` or in a mode that never folds.

Motion that plays once uses the tokens `--spf-motion-fast`, `--spf-motion`, `--spf-ease-out` and `--spf-rise`, animates only `transform` and `opacity`, is started by a class the app adds (never by a rule that matches on every render, or it replays on each click) and is switched off in the file's reduced-motion block. Nothing waits for an animation, and nothing moves while a window is idle (the only endless animations are the run's sheen, `spf-step-slide`, and the "waiting for you" pulse, `spf-await-pulse`; a test pins that list). **The revamp (JT, 2026-12-14; the Cyberdeck look since the same day's cyberpunk pass)** kept the pop round's event motion and dropped its decoration. An arriving card (`.spf-preview.spf-arrive`) staggers its sections (ten steps of `--spf-stagger`, then the rest together, never the action bar) and gets a scan line, one cyan line with a faint trail sweeping down the card once (`.spf-scan`, added and removed by `SpfApp._playResultArrival`; its `::before` is the card's size and moves from `translateY(-100%)` to `0`; green on a created or review card, whose status icon also lands with `spf-pop` and one ring); an error box shakes once; a button presses 1 px. Hover changes colour only; the primary also lights up (its glow is one of the two the layout test allows). Gone, and not to come back without JT: the streak under the name, stat tiles that pop or glow, the primary's hover glint, growing or lifting icons, the mode icon's pop, the progress step blink, and any flicker or glitch. **Flare round (JT, 2026-12-15: "add some flare and animations to it")** added event motion in the same idiom, nothing idle: a window's header boots as it opens (icon and title slide in, `spf-boot`; the magenta mark strikes past its length and settles, `spf-charge`; neither has a class, because Foundry draws the frame once per opening, so they never replay on a click); an arriving card's name powers on from a thin bright line (`spf-power-on`, `--spf-motion-ignite`), a creature's six numbers come in left to right (`spf-reveal`, 30 ms apart, settled within 0.6 s), and once the card settles one band of light crosses its enabled primary (`spf-ready`, an overlay; the button clips with `overflow: clip`, never `hidden`, so the label keeps its flex minimum and the focus ring and glow are never cut); an error box flashes red once with its shake (`spf-alert`); the mode marker's edge flares white with a cyan bloom where it lands (`spf-land`, a twin of the marker that only shows light). Under the pointer an unselected Item Forge kind, provider preset or Welcome provider tile shows its lit edge dimly (`inset 0 -2px 0 var(--spf-glow-cyan)`). The running bar's lit fill has a static 2 px white-hot tip (`.spf-progress-fill::before`; JT asked for it back on 2026-12-15), none while the model is thinking or the run cancels. Every keyframe in the module animates only `transform` and `opacity` (a test checks all of them), every animated selector is named in its file's reduced-motion block (also tested), and an effect inside a card keys off `.spf-preview.spf-arrive`, never off the window (`.spf-open` is the window's own rise). "Slide" (`.spf-slide`, `modeSlideFrom`) moves the mode tiles' one selection marker from the tile it left. "Flash" (`.spf-flash`, `--spf-motion-flash`) marks the one row a reroll replaced; it is an overlay that fades, so the row never changes size.

Result cards: a creature leads with the six-cell stat strip (`.spf-member-stats.spf-stat-strip`, the encounter member's grid); section headings are the shared `.spf-preview h3`; picks with no compendium match go on one `.spf-unmatched-line` under their list (`unmatchedRows`), never struck through.

## Harness caveats to remember

- No Foundry core CSS. The harness does load Signika, the world's font (`@fontsource/signika`, since 2026-12-14), so text widths and wrapping match a world; before that it fell back to a monospace font and wrapping was not to be trusted. The module's own faces (Oxanium, Share Tech Mono) load from `styles/fonts` exactly as in a world. Foundry's own `button`, `input` and `select` rules are still missing, so a specificity fight with core shows only live.
- No module JavaScript runs: tooltips, `_onRender` listeners and focus management are invisible; open the saved `.html` in a browser for hover and focus checks.
- The harness shows each window at its full content height so nothing is hidden; the `-short` render squeezes it to 360 px, which is where the pinned action bars show. It freezes animation and adds no app classes, so arrive and unfold are never in a PNG.
- A template key missing from a fixture fails the run on purpose: the real builders return every key, so a missing key means a silent blank in a world.
- Playwright must be pinned (`playwright@1.64.1`); `npm install` without `--no-save` drops it, and `tools/release-check.sh` does exactly that. Reinstall and run `node shoot.mjs` directly if release-check reports `Cannot find module 'playwright'`.

## Where things are

| Window | Template | CSS | Fixtures | App JS |
| --- | --- | --- | --- | --- |
| Generator (5 modes, previews, Reskin, re-level) | `templates/generator-status.hbs`, `-brief.hbs`, `-result.hbs` | `styles/apps/generator.css` | `fixtures/generator.mjs` | `scripts/generator-app.mjs` |
| Item Forge | `templates/itemforge-status.hbs`, `-brief.hbs`, `-result.hbs` | `styles/apps/itemforge.css` | `fixtures/itemforge.mjs` | `scripts/itemforge-app.mjs` |
| Shop / Treasure | `templates/shop-*.hbs`, `templates/treasure-*.hbs` (status, brief, result) | `styles/apps/shop.css`, `styles/apps/treasure.css` | `fixtures/shop.mjs`, `fixtures/treasure.mjs` | `scripts/shop-app.mjs`, `scripts/treasure-app.mjs` |
| Provider Setup, Sources, Manage Presets | `templates/provider-setup.hbs`, `templates/sources.hbs`, `templates/manage-presets.hbs` | `styles/apps/<same>.css` | `fixtures/dialogs.mjs` | `scripts/<same>-app.mjs` |
| Welcome, What's new | `templates/welcome.hbs`, `templates/whats-new.hbs` | `styles/apps/welcome.css`, `styles/apps/whats-new.css` | `fixtures/welcome.mjs`, `fixtures/whats-new.mjs` | `scripts/welcome-app.mjs`, `scripts/whats-new-app.mjs` |
| Shared shell (connection switch, token report, progress bar) | `templates/_statusbar.hbs`, `templates/_progress.hbs` | `styles/simplysf2e.css` | `fixtures/_shared.mjs` | `scripts/app-base.mjs` |

Fixture paths are under `tools/ui-preview/`.
