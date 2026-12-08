import assert from "node:assert/strict";
import { comparisonPair, highlightDifferences, rememberRun, selectComparison, snapshotPicks } from "./run-history.mjs";
import { buildRunHistoryContext } from "./generator-context/result-context.mjs";

const brief = { input: { prompt: "A clockwork courier" } };
const one = { name: "Battery", quantity: 1, rank: null };
const three = { ...one, quantity: 3 };
let history = {};
for (let i = 1; i <= 5; i++) {
  history = rememberRun(history, {
    id: `r${i}`, mode: "npc", name: "Courier", model: "Model A", elapsedMs: 1000,
    recipe: brief, picks: { Equipment: [one] }
  });
}
history = rememberRun(history, {
  id: "r6", mode: "npc", name: "New courier", model: "Model B", elapsedMs: 2300, cost: "Cost: $0.01",
  recipe: brief, picks: { Equipment: [three] }
}, "r1");
history = rememberRun(history, { id: "character", mode: "character" });
assert.deepEqual(history.npc.map((run) => run.id), ["r6", "r5", "r4", "r3", "r1"]);
assert.equal(history.character.length, 1);
assert.deepEqual(selectComparison(["r1", "r6"], "r5"), ["r6", "r5"]);
assert.deepEqual(selectComparison(["r1", "r6"], "r1"), ["r6"]);
assert.equal(comparisonPair(history.npc, ["r2", "r6"]).length, 1);
assert.deepEqual(highlightDifferences([one, one, three], [one]).map((item) => item.changed), [false, true, true]);

const equipment = [{ name: "Battery", quantity: 2, entry: { _id: "real" } }];
const picks = snapshotPicks({ concept: { name: "NPC" }, resolved: { equipment } }, "npc");
equipment[0].quantity = 9;
assert.equal(picks.Equipment[0].quantity, 2, "editable preview gear does not mutate the run snapshot");
assert.deepEqual(snapshotPicks({ reskinFlavor: { renames: [{ from: "Laser", name: "Searing Beam" }] } }, "reskin").Renames,
  [{ name: "Laser → Searing Beam", quantity: 1, rank: null }]);

globalThis.game = { i18n: { localize: (key) => key, format: (_key, args) => args.seconds } };
const { comparison } = buildRunHistoryContext(history.npc, ["r1", "r6"]);
assert.equal(comparison.samePrompt, true);
assert.equal(comparison.left.cost, undefined, "the UI can show unavailable pricing");
assert.equal(comparison.right.cost, "Cost: $0.01");
assert.equal(comparison.groups[0].left[0].changed, true);
assert.equal(comparison.groups[0].right[0].changed, true);
console.log("run snapshots, bounded history, replay pairs and changed picks passed");
