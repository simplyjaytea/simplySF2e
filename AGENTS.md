# AGENTS.md

**Read [PLAYBOOK.md](PLAYBOOK.md) before doing anything else.** It is the single source for every agent (Codex, Claude or otherwise): where the project stands (§1), the invariants (§3), commands (§4), architecture (§5), how work is planned, delegated and reviewed (§6), the verified-source facts (§7) and the traps already found (§8). Rewrite its §1 "Where we are" at the end of every session.

Quick orientation (details and exceptions live in the Playbook, which wins on any conflict):

- **What this is:** a Foundry VTT v14 module that AI-generates Starfinder 2e content, grounding every named pick against the real installed `sf2e` compendium. Plain ES modules in `scripts/*.mjs`, no build step, Node 22+.
- **Never break:** clone real Rule Elements (never hand-author); check real v14-dev sf2e source for field shapes; the AI never emits numbers or code; escape AI text (`text.mjs`); fail closed; never push or merge to `main` directly — batches land on `next`, one PR `next` → `main` publishes a beta; design choices go to JT first.
- **Run the tests:** `for f in scripts/*.test.mjs; do node "$f" >/dev/null 2>&1 || echo FAIL $f; done` — no FAIL lines means pass. Pre-release gate: `bash tools/release-check.sh --no-ui`. UI changes also run the screenshot harness (`tools/ui-preview/README.md`) at both widths.
- **Every GM-visible change** adds a What's new entry (`scripts/whats-new.mjs` + `lang/en.json`) and live QA rows (`docs/qa-checklist.md`); nothing counts as live-verified without a row in `docs/live-log.md`.
- **Repo skill:** UI work loads `.claude/skills/ui-ux/` (templates, tokens, fixtures, anti-slop checklist).
