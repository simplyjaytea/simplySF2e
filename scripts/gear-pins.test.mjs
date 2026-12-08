import assert from "node:assert/strict";
import { differentGear, editableGearIndices, gearDraft, gearPinKey, replaceGear } from "./gear-pins.mjs";

const ref = (id) => ({ packId: "sf2e.test", _id: id });
const rows = [
  { name: "Medkit", quantity: 3, entry: ref("medkit") },
  { name: "Spell Gem of Haste (Rank 3)", quantity: 1, entry: ref("haste"), scroll: { rank: 3 } },
  { name: "Credstick", quantity: 25, entry: ref("currency") },
  { name: "Battery", quantity: 1, entry: ref("battery") }
];
const pins = new Set([gearPinKey("loot", rows[0])]);
assert.notEqual(gearPinKey("equipment", rows[0]), gearPinKey("loot", rows[0]));
assert.notEqual(gearPinKey("loot", rows[1]), gearPinKey("loot", { ...rows[1], scroll: { rank: 4 } }));
assert.equal(gearPinKey("loot", rows[2]), null, "currency remains adjustable");
assert.deepEqual(editableGearIndices("loot", rows, pins), [1, 3]);
assert.equal(gearDraft(rows)[1].scrollCandidate, rows[1].entry);
const newItem = { name: "Tool Kit", ref: ref("tools") };
assert.deepEqual(differentGear([
  { name: "MEDKIT", ref: ref("different") },
  { name: "Other name", ref: rows[1].entry },
  newItem,
  { name: "Tool Kit", ref: ref("duplicate") }
], rows), [newItem]);
assert.deepEqual(replaceGear(rows, [1, 3], [newItem]), [rows[0], newItem, rows[2], rows[3]]);
assert.equal(rows[1].entry._id, "haste", "the old preview is unchanged until commit");
console.log("gear pin identity, eligibility and replacement staging passed");
