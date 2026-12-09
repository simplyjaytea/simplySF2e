# QA ids waiting on the next milestone PR

Appended by the coordinator when a batch lands on `next`; copied into the PR body and cleared after the merge to `main` (PLAYBOOK §6 step 6).

## December 9 beta candidate

GitHub `next` at `e4840f0` includes PRs #93–#95 since `main` at `7603d1d`. The release owner should copy the applicable QA IDs into the promotion PR. The [playbook](../PLAYBOOK.md#1-where-we-are-rewrite-each-session) records the fixes and offline evidence.

**Live pass pending.** Install the candidate in a licensed SF2e test world and record its revision, Foundry and SF2e versions, provider/model and tester in the [live log](live-log.md). The last inspected world, `sf-test`, had version 0.1.24 and read-only access.

| Workflow | Checks to run in Foundry |
| --- | --- |
| Monster, 28a.1–28a.2 | Swap an ability and use it from the placed token’s sheet. Check pins and other picks. Cancel a swap, then try it with the source disabled. |
| Armor, 28b.1–28b.4 | Compare the preview and created item. Test default Ultimate at level 18, a direct Commercial request, a conditional request and a prohibition. Record calls and timing for both models. |
| Merchant, 28c.1–28c.5 | Apply two concurrent GM restocks and buy from the existing token as a player. Check total quantity and prices across grades, stale price review, interrupted writes and sold stock on resume. |
| Item Forge and AI requests, 12l.5–12l.6 and 23t.11–23t.12 | Check per-item pack pricing and the Caramel Cannon price on its sheet. Generate a creature with spellcasting off and verify Forge selections with the configured provider. |
| Earlier integrated features, 24a–24g and 27m | Exercise saved drafts, pins, encounter edits and placement, run comparisons, Shop/Treasure edits, price loading and cancellation. |

Full steps and expected results are in the [GM checklist](qa-checklist.md#28a-swap-a-monster-ability).

| Batch | QA ids | What is new id |
| --- | --- | --- |
| BATCH-1 (2026-11-08) | 5.12 | 2026-11-08-reskin-trample |
| BATCH-2 (2026-11-08) | 13h.6, 2.14, 7.10 | 2026-11-08-one-credstick |
| BATCH-3 (2026-11-08) | 12ac.12, 12l.4, 2.15; reworded 6d.1, 6d.7, 6e.1, 13h.3 | none |
| BATCH-4 (2026-11-08) | 4.9, 12ad.1 | 2026-11-08-run-guards (BATCH-6) |
| BATCH-5 (2026-11-08) | 12ae.1, 12ae.2 | 2026-11-08-run-guards (lands with T-NOTES) |
| BATCH-6 (2026-11-08) | none | 2026-11-08-run-guards |
| BATCH-7 (2026-11-08) | 14a.1-14a.10, 14b.1-14b.7, 14c.1-14c.6 | 2026-11-08-shell-consistency |
| BATCH-8 (2026-11-08) | none | none (P2 short candidate ids; ABC id-or-name validation) |
| BATCH-9 (2026-11-08) | none | none (P5 harness page pool) |
| BATCH-10 (2026-11-08) | 14d.1-14d.7 | 2026-11-08-copy-sweep |
| BATCH-11 (2026-11-08) | 14f.1-14f.5, 14g.1 | 2026-11-08-setup-wiring |
| BATCH-12 (2026-11-08) | 14e.1-14e.14 | 2026-11-08-theme-system |
| BATCH-13 (2026-11-08) | 14h.1-14h.7 | 2026-11-08-progress-telemetry |
| BATCH-14 (2026-11-08) | none | none (P4 stage 1: generator context builders in scripts/generator-context/) |
| BATCH-15 (2026-11-09) | 12ae.3 | 2026-11-09-hunt-fixes (BATCH-16) |
| BATCH-16 (2026-11-09) | 2.16, 4.10, 5.13, 5.14, 7.11, 7.12, 12ae.4, 12ae.5, 12ae.6, 12z.7 | 2026-11-09-hunt-fixes |
| BATCH-17 (2026-11-09) | none new (12ae.6 reworded; Create/Delete refusal is checked with 12ae.5) | 2026-11-09-hunt-fixes |
| R3-BATCH (2026-11-10) | 15.1-15.31; reworded 14f.3; button names updated across the checklist (sentence case) | 2026-11-10-review-fixes, 2026-11-10-tidier-windows |
| R4-BATCH (2026-11-10) | 16.1-16.13; 14h.1 examples reworded | 2026-11-10-kept-work |
| UI revamp slice 1 (2026-11-14) | 17.1-17.6 | none (no GM-visible change) |
| UI revamp slice 2 (2026-11-14) | 18.1-18.12 | 2026-11-14-steadier-windows |
| UI revamp slice 3 (2026-11-14) | 19.1-19.22; button names updated across the checklist (Create monster, Preview first, Reskin and create) | 2026-11-14-console-layout |
| UI revamp slice 4 (2026-11-14) | 20.1-20.14; 12p.1 reworded (skipped gear is named on a line, not struck through) | 2026-11-14-result-cards |
| UI revamp slice 5 (2026-11-14) | 21.1-21.11; 12m.1 and 12m.4 reworded (mode tiles never wrap) | 2026-11-14-mode-tiles |
| UI revamp slice 6 (2026-11-14) | 22.1-22.15 (all listening checks) | 2026-11-14-interface-sounds |
| Rollable abilities and Recall Knowledge (2026-11-14) | 26.1-26.12 | 2026-11-14-targeted-actions |
| UI pop round (2026-11-14) | 23.1-23.18 (all live looks); 14e.1 reworded | 2026-11-14-pop |
| Generator prep and encounters (#94) | 24a.1–24a.2, 24b.1–24b.2, 24c.1–24c.2, 24d.1–24d.3, 24g.1–24g.3 | 2026-12-08-monster-prep-drafts, 2026-12-08-encounter-rebalancing, 2026-12-08-ai-run-comparison, 2026-12-08-create-and-place |
| Shop and Treasure edits (#94) | 24e.1–24e.3, 24f.1–24f.3 | 2026-12-08-shop-stock-editing |
| Item Forge pricing and shorter AI requests (#94) | 12l.5–12l.6, 23t.11–23t.12 | 2026-12-08-forge-pricing, 2026-12-08-ai-requests |
| Marketplace generation fixes (2026-12-08) | 27m.1-27m.3 | 2026-12-08-marketplace-fixes |
| Monster ability swap (2026-12-09) | 28a.1-28a.2 | 2026-12-09-monster-ability-swap |
| Armor grade guidance (2026-12-09) | 28b.1-28b.4 | 2026-12-09-armor-grade-guidance |
| Merchant restocking (2026-12-09) | 28c.1-28c.5 | 2026-12-09-merchant-restock |
