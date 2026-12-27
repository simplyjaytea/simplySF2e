# QA ids waiting on the next milestone PR

Appended by the coordinator when a batch lands on `next`, and copied into the milestone PR body. It stays as the promotion checklist until JT's live pass logs its checks in `live-log.md` (PLAYBOOK §6 step 8).

## December 9 beta live QA

GitHub `next` at `e4840f0` includes PRs #93–#95 since `main` at `7603d1d`. The promotion PR records the QA IDs for this batch. The [playbook](../PLAYBOOK.md#1-where-we-are-rewrite-each-session) records the fixes and offline evidence.

**Live pass pending.** Install the candidate in a licensed SF2e test world and record its revision, Foundry and SF2e versions, provider/model and tester in the [live log](live-log.md). The last inspected world, `sf-test`, had version 0.1.24 and read-only access.

| Workflow | Checks to run in Foundry |
| --- | --- |
| Monster, 28a.1–28a.2 | Swap an ability and use it from the placed token’s sheet. Check pins and other picks. Cancel a swap, then try it with the source disabled. |
| Armor, 28b.1–28b.4 | Compare the preview and created item. Test default Ultimate at level 18, a direct Commercial request, a conditional request and a prohibition. Record calls and timing for both models. |
| Merchant, 28c.1–28c.5 | Apply two concurrent GM restocks and buy from the existing token as a player. Check total quantity and prices across grades, stale price review, interrupted writes and sold stock on resume. |
| Item Forge and AI requests, 12l.5–12l.6 and 23t.11–23t.12 | Check per-item pack pricing and the Caramel Cannon price on its sheet. Generate a creature with spellcasting off and verify Forge selections with the configured provider. |
| Earlier integrated features, 24a–24g and 27m | Exercise saved drafts, pins, encounter edits and placement, run comparisons, Shop/Treasure edits, price loading and cancellation. |

Full steps and expected results are in the [GM checklist](qa-checklist.md#28a-swap-a-monster-ability).

## December 13 beta live QA (v0.1.27, PRs #97–#98)

Also pending on the same licensed test world:

| Workflow | Checks to run in Foundry |
| --- | --- |
| Saved encounters and occupied scenes, 29.1–29.4 | Reopen a named encounter draft offline; place beside party tokens and on a crowded map (Large follower takes the 2×2 pocket). |
| Spell repair, 29a.1–29a.3 | Repair missing spells with the provider offline, including one-click Create and NPC mode; cancel and stale-source cases. |
| Keyboard and Sources, 29k.1–29k.2 | Tab through a ~460×360 window and Provider Setup; Selected-only filtering in Compendium Sources. |
| Mode switch, Reskin drops, handout art, 29x.1–29x.3 | Monster↔NPC switch keeps the blocked preview; rapid Reskin drops keep the latest selection; still-image token art becomes the handout portrait. |

## Deferred-fix batch (2026-12-13, `work/dec13-deferred-fixes`)

Queued for the milestone PR that carries this batch:

| Workflow | Checks to run in Foundry |
| --- | --- |
| Loopback provider on HTTPS, 30.1 | `http://localhost` Ollama generates with no mixed-content warning; LAN http still warns. |
| Save while generating, 30.2 | Provider Setup Save / Save & Test / Load models and Welcome Connect refuse during a run. |
| Exact PC wealth, 30.3 | Level 1 Stingy totals 75 credits; level 3 Stingy totals 375. |
| Shop price header, 30.4 | “Credits each” wide, “Cr. each” narrow; row price × quantity sums to the total. |

## Fix-everything batch (2026-12-13, `work/dec13-fix-everything`)

Queued for the milestone PR that carries this batch:

| Workflow | Checks to run in Foundry |
| --- | --- |
| Player Activate, 31.1 and 31.7 | A player executes their forged item's macro (Localized messages); only the GM can edit it. |
| Cost unavailable, 31.2 | Total-only usage with manual prices reads "Cost: unavailable"; no prices, no line. |
| Inline prompt validation, 31.3 | Empty description marks the field inline in Generator/Shop/Forge; typing clears it. |
| Class path preview, 31.4 | The character preview names the chosen fighting style / specialization / exocortex / language. |
| Saved-URL warning, 31.5 | Every tool window's status strip shows the credential warning until the URL is fixed. |
| Campaign lore, 31.6 | The Manage-presets lore sheet persists, shapes fiction, and costs about its length once per concept. |

No other QA IDs were queued before the cost-profile batch.

## Cost profiles (2026-12-14)

Queued for the milestone PR that carries this batch:

| Workflow | Checks to run in Foundry |
| --- | --- |
| Status-bar switch, 32.1 | Cheap, Standard and Quality change the model and the run token budget. A running generation refuses the switch. |
| Profile editor, 32.2 | Provider Setup stores a model and budget on each profile. A Cheap run uses that model and stops at its budget. |
| Large encounter, 32.3 | More than four creatures asks first, names the profile and a rough token estimate, and cancel spends nothing. |
| Local width, 32.4 | A local connection still builds one creature at a time when the profile asks for more. |
| Encounter estimate, 32.5 | The encounter form shows the profile's token estimate and updates it when party size, threat, or the profile changes. Manual prices add an approximate dollar figure. |
| Limited spit, 32.6 | An occasional single-target ability recharges for 1d4 rounds and deals the lower damage. The creature's own description on the sheet stays complete. |

## Run estimates (2026-12-14)

| Workflow | Checks to run in Foundry |
| --- | --- |
| Other windows, 33.1 | Monster, character, Shop, Treasure and Item Forge show a token estimate before Create. A caster monster estimates higher and the line says "with spellcasting". A character's line covers only the opening requests. |
| Technomancer cantrips, 33.2 | A level 20 Technomancer's spell list includes cantrips. |
| Anthropic cache, 33.3 | An Anthropic model on OpenRouter may cache the standing prompt. A rejection retries once as a plain system message. Other providers are unchanged. |
| Next run label, 33.4 | With a result on screen, the estimate begins with "Next run." An empty window does not. |

## Local model on the GM's computer (2026-12-15, `t3/revamp-unslop-ui`)

JT runs Foundry on a VPS and plays from a desktop browser, and asked whether the desktop can do the AI work. It already could (the module calls the provider from the browser, and `localhost` over http is allowed from an HTTPS page); the Provider Setup hint said the opposite and is fixed. JT also runs Qwen 4 on an RTX 5090 with Basalt, so Provider Setup gains a Basalt tile.

| Workflow | Checks to run in Foundry |
| --- | --- |
| Hosted Foundry, local Ollama, 12j.4 | Step 2 says Copy takes the site only. One browser prompt, then Save & test passes and a monster comes from the local model. A blocked prompt or missing `OLLAMA_ORIGINS` gives the error that lists the server, the Foundry address, and the browser permission. |
| Basalt preset, 12j.2 and 12j.5 | The tile grid at both widths, with Custom a full row; each local tile's own checklist step; Basalt from Load models to a generated monster; the Basalt tile still lit after reopening; the error without `--cors-origin`. |

## Cyberdeck look (2026-12-14, `t3/revamp-unslop-ui`)

Queued for the milestone PR that carries the UI revamp:

| Workflow | Checks to run in Foundry |
| --- | --- |
| Look and wording, 34.1, 34.2, 34.13 and 34.14 | Every window: flat navy panels with one cut corner, cyan titles after a silent "//", one magenta main action, the magenta mark under the title bar, which shoots out and settles once per opening; it sits well next to an sf2e NPC sheet. |
| Fonts, 34.4 | Oxanium, Signika and Share Tech Mono each where they belong; aligned digits; no 404 for the shipped fonts. |
| Foundry core CSS, 34.3 | Module controls win over Foundry's own buttons, fields and selects in both interface themes. |
| Tiles, progress card, result card, 34.5–34.7 | Lit cyan lower edge on every selected tile, a dim one under the pointer, and a white flare where the mode marker lands; magenta bar with a white-hot tip that glows only once the model writes; stat strip and spaced-capital labels. |
| Motion and caution tape, 34.8–34.10, 34.12 and 34.16 | Arrival sweep down the card, the name powering on, the numbers coming in left to right, one band of light across the main button, created sweep, shake with one red flash, and the pulsing caution tape; each over within about a second, none in the way of a click; reduced motion turns it all off. |
| Two panes, narrow, selection and focus, 34.11 and 34.15 | 900 px and up: two panes with pinned bars; about 460 px: 3 + 3 stats, cut corners intact, no sideways scroll; magenta selection; focus never hidden. |

## Local setup and per-browser connections (2026-12-27)

| Workflow | Checks to run in Foundry |
| --- | --- |
| Local checklist, 35.1 and 12j.2 | Hosted tiles hide the checklist. Ollama, LM Studio, Basalt and Custom show four steps, the live Foundry address, and Copy. Step 2 says Copy takes the site only, with no page path. Welcome shows the same local group and steps. |
| Welcome groups, 12t.6 and 12t.8 | Hosted and This computer are separate groups. LM Studio and Basalt are on the first screen. Advanced no longer lists LM Studio. |
| Copy origin, 35.2 | Copy puts that address on the clipboard. A blocked clipboard names the address to copy by hand. |
| Per-browser URL, 35.3 | GM A saves `http://localhost:11434/v1`. GM B, in another browser, still has their own URL and model. |
| Local miss, 35.4 | Stop the local server and press Save & test. The error lists the server, the Foundry address, and the browser permission, and does not claim which check failed. |

## Setup and recovery copy (2026-12-27)

| Workflow | Checks to run in Foundry |
| --- | --- |
| Provider Setup groups, 36.1 and 12j.2 | Hosted and This computer are separate groups. Custom is a full row and still shows the four local steps. |
| Credential warning, 36.2 and 16.8 | A saved URL with a secret says it is stored with this browser's connection, and asks the GM to put the secret in the API key field. |
| Recovery copy, 36.3, 36.4 and 36.9 | A missing model names Provider Setup and Welcome. Load models on a stopped local server lists the same three checks as Save & test. A run budget stop names the cost profile and Module Settings. |
| Empty states, 36.5, 36.6, 36.7 and 12.4 | Shop no-stock names Generate shop and offers no bug report. An empty Sources category does not use the world-empty sentence. A long preset name wraps. Empty prompts name their field. |
| What's new, 36.8 | The three 2026-12-27 local-setup notes are one note. This pass has its own note. |

## Progress feedback (2026-12-27)

| Workflow | Checks to run in Foundry |
| --- | --- |
| Active step time, 37.1 and 14h.1 | The active step shows a live elapsed time, not "running", and no ETA. Reduced motion still updates the time. |
| Local step label, 37.2 | A local step names itself on the status line. |
| Welcome Connect, 37.3 and 14h.6 | The three checks advance. The bar stays native and indeterminate. |
| Create steps, 37.4 | Create uses the progress card with real write steps and no Cancel. |
| Encounter counts, 37.5 | Done and building counts. A member is done only after its pipeline returns. |
| Draft name, 37.6 | Name and blurb after the concept. No AC/HP yet. |
| Setup sentences, 37.7 | Load models, Save & test, and Test connection show a sentence in the window. |
