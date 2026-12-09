# QA ids waiting on the next milestone PR

Appended by the coordinator when a batch lands on `next`; copied into the PR body and cleared after the merge to `main` (PLAYBOOK §6 step 6).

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

No additional QA IDs are queued for the next milestone.
