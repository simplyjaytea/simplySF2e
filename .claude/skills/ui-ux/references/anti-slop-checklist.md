# Anti-slop checklist for simplySF2e windows

What "AI slop" looks like in a Foundry module, and the check that catches it. Run it on every UI diff and every harness PNG (720, 460, short). Long-form rules with rationale: `quick-reference.md` in this folder (MIT, Next Level Builder; stack-agnostic sections 1, 4, 5, 6, 8 apply; ignore its search-tool and mobile-only lines).

## 1. It must look like Foundry and sf2e, not like a SaaS landing page

- [ ] The module's look is the **Cyberdeck** system (JT, 2026-12-14: "give it a shadowrun/cyberpunk theme ... don't make it look sloppy"; it replaced the same day's flat Bridge, the 2026-11-08 Neon Drift HUD and the glow of the 2026-11-14 pop round). The sf2e navy surface scale in flat steps with teal-tinted hairlines. Two neons, one job each: cyan (`--spf-cyan`) is the interface (lines, panel titles, selection, focus, links, the lit lower edge of a selected tile); magenta (`--spf-magenta`) is the main action and a running job (the primary button, the progress fill, the active step, the mark under the title bar), and nothing else. Panels have one cut corner (top right), stroked in `--spf-card-edge`; a panel changes its edge colour only through that property. Labels are small tracked capitals (panel titles cyan after a silent `//`, section labels and column heads grey); buttons, tiles, names and content stay in sentence case, and only capitals are tracked. Three faces: Oxanium (interface, big readouts), Signika (content, AI text), Share Tech Mono (model ids, tokens, times, table figures; one weight, never bold). Light only on light sources: the primary under the pointer and the running bar glow (its lit fill ends in a white-hot tip), and the mode marker's edge flares once where it lands; nothing else has a `box-shadow` except the flat lit edge and its dim preview under the pointer. Amber caution stripes (`--spf-hazard`) mark what needs a look and nothing else. The rules are the header comment of `styles/simplysf2e.css`; `scripts/ui.layout.test.mjs` "Cyberdeck visual system" pins them (where magenta may appear, every glow, every gradient, every uppercase rule). Slop is anything that stacks decoration on top: a second cut corner, corner ticks, scan-line or grid textures, glowing panels or text, neon per mode, glitch or flicker effects, emoji, motion while idle, SaaS hero layout.
- [ ] Controls are Foundry's native elements styled by core CSS (`button`, `select`, `input`, `<details>`), not re-drawn pills and toggles. Customise only through `--spf-*` tokens in `styles/simplysf2e.css`.
- [ ] Radius, border and spacing come from tokens. No raw hex, no raw px in `styles/apps/*.css`. Cyan for the interface and magenta for the action; the rest is the sf2e dark surface scale.
- [ ] Compare the PNG against a published sf2e NPC sheet at the same width. If the window would look foreign dropped next to that sheet, it is wrong.

## 2. Hierarchy comes from size, weight and spacing, not from colour or decoration

- [ ] One primary action per window; secondary actions visually subordinate; destructive actions red and separated.
- [ ] No cards inside cards. One level of grouping (`<fieldset>` or a `<details>`), then rows.
- [ ] Dense by design: GM tools are worked in, not browsed. Spacing scale from the tokens (4/8 rhythm); no oversized padding, no hero whitespace, no centred marketing layout.
- [ ] Headings are short nouns ("Loadout", "Run cost"), written in sentence case in `lang/en.json` (the label style capitalises them on screen), no colons, no emoji, no exclamation marks.

## 3. Words a GM reads

- [ ] Every status or error names the cause and the next step. No "Oops", no "Something went wrong", no "Please try again later" without a reason.
- [ ] No filler: "simply", "just", "seamlessly", "powerful", "intelligent", "✨". No praise of the module in its own UI.
- [ ] Labels are visible, not placeholder-only; helper text sits under the field; validation errors sit next to the field and stay until fixed.
- [ ] Numbers the GM compares (DCs, prices, tokens, credits) are right-aligned with tabular figures (`font-variant-numeric: tabular-nums`); names wrap by word; shortened headers use `<abbr title>` or visually hidden text.

## 4. Nothing is hidden that the GM must see

- [ ] Active warnings, validation errors, unsaved edits, a kept-at-old-level re-level line and the run cost are always visible. A collapsed `<details>` never holds one of them.
- [ ] A section with an error or a required choice renders open.
- [ ] At 460 px and in the 360 px short render, every control can be reached by scrolling; the harness fails otherwise.

## 5. Accessible by default

- [ ] Text contrast at least 4.5:1 and control boundaries at least 3:1 on the dark surface. Check with a picker on the PNG, do not assume.
- [ ] Visible focus ring on every interactive element; tab order matches visual order; icon-only buttons carry `aria-label`; decorative icons beside text carry `aria-hidden="true"`.
- [ ] Colour is never the only signal: a warning has an icon or a word; a selected state has a non-colour cue.
- [ ] Motion only from the module's vocabulary (sheen = working, pulse = awaiting the GM, arrive = a new result card, reveal = its sections in turn, scan = one cyan line sweeping down the card, pop and ring = the created or review card's title icon, boot = a window's header as it opens (title slides in, the magenta mark strikes and settles), power on = an arriving card's name opening from a thin line, readout = a creature's six numbers coming in left to right, ready = one band of light across an arriving card's enabled primary, shake and alert = an error box's one shake and one red flash, land = the mode marker's edge flaring where it stops, unfold = the GM opened the form, flash = the one row a reroll replaced, slide = the mode marker moving to the tile the GM picked, press = a button under the pointer) and only while a run works, a GM action is awaited or something just changed; nothing animates idle and nothing waits for an animation. Hover changes colour only (the primary also lights up; an unselected tile shows its lit edge dimly): no glint, lift or growing icon. Nothing flickers, glitches or blinks. Respect `prefers-reduced-motion` and reserve space so nothing shifts.

## 6. Icons

- [ ] Font Awesome 6 Free, one style (solid) per hierarchy level, sized from one token. No mixing outline and solid in one row; no Pro-only glyph without a note in the report (it renders blank in the harness, fine in Foundry).

## How to run it

1. After the harness, open each changed fixture at `@720`, `@460` and `@460-short` and go down sections 1 to 6.
2. Read every new or changed `lang/en.json` string aloud; apply section 3.
3. In the report, list each checklist line you could not verify (for example contrast, when no picker was run) under "unverified". A reviewer treats an unlisted line as claimed.
