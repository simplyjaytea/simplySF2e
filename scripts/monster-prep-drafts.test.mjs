import assert from "node:assert/strict";
import { normalizeConcept, resolveConcept } from "./builder.mjs";
import { isIssuedCandidate, reissueDraftCandidate } from "./compendium.mjs";
import { captureEncounterDraft, encounterDraftStoreKey, restoreEncounterDraft } from "./encounter-prep-drafts.mjs";
import { gearPinKey } from "./gear-pins.mjs";
import { captureMonsterDraft, monsterDraftStoreKey, readMonsterDrafts, restoreMonsterDraft, writeMonsterDrafts } from "./monster-prep-drafts.mjs";

const doc = { _id: "tool", name: "Medkit", type: "equipment", system: { level: { value: 1 }, price: { value: { sp: 15 } } } };
let activeSource = true;
let installedDocument = doc;
globalThis.game = {
  settings: { get: () => ({ equipment: [activeSource ? "local.equipment" : "other.equipment"] }) },
  packs: new Map([
    ["local.equipment", { getIndex: async () => [doc], getDocument: async () => installedDocument }],
    ["other.equipment", { getIndex: async () => [], getDocument: async () => null }]
  ])
};

const candidate = await reissueDraftCandidate({ packId: "local.equipment", _id: "tool" }, "equipment");
assert.ok(isIssuedCandidate(candidate, ["local.equipment"]));
const concept = normalizeConcept({ name: "Medbay Warden" }, { level: 3, rarity: "common" });
concept.equipment = [{ name: doc.name, candidate, quantity: 3, value: 0 }];
concept.loot = [{ name: "Credstick", quantity: 10, value: 0 }];
const resolved = await resolveConcept(concept, { exactContent: true });
resolved.loot[0].quantity = 88; // The actual preview kept more currency after a reroll.
const pin = gearPinKey("equipment", resolved.equipment[0]);
const draft = captureMonsterDraft({
  id: "kept", name: "Medbay", concept, resolved, gearPins: [pin],
  rerollRejected: new Map([["spell:0", new Set(["Previous spell"])]])
});
const memory = new Map();
const storage = { getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) };
const key = monsterDraftStoreKey("world-a", "gm-a");
writeMonsterDrafts(storage, key, [draft]);
const [loaded] = readMonsterDrafts(storage, key);
assert.deepEqual(readMonsterDrafts(storage, monsterDraftStoreKey("world-a", "gm-b")), []);
assert.deepEqual(readMonsterDrafts(storage, monsterDraftStoreKey("world-b", "gm-a")), []);
assert.throws(() => writeMonsterDrafts(storage, key, Array(21).fill(draft)), /limit/);
assert.equal(readMonsterDrafts(storage, key).length, 1);
assert.equal(isIssuedCandidate(loaded.concept.equipment[0].candidate), false, "browser JSON is not an issued reference");
const result = await restoreMonsterDraft(loaded);
assert.equal(result.resolved.equipment[0].quantity, 3);
assert.equal(result.resolved.equipment[0].entry._id, "tool");
assert.ok(isIssuedCandidate(result.resolved.equipment[0].entry));
assert.equal(result.resolved.loot[0].quantity, 88);
assert.deepEqual(result.gearPins, [pin]);
assert.deepEqual(result.rerollRejected, [["spell:0", ["Previous spell"]]]);
assert.equal(result.manifest.complete, true);
activeSource = false;
await assert.rejects(restoreMonsterDraft(loaded), /saved compendium picks changed/);
activeSource = true;
installedDocument = null;
await assert.rejects(restoreMonsterDraft(loaded), /saved compendium picks changed/);
assert.equal(readMonsterDrafts(storage, key).length, 1, "opening errors never alter saved drafts");
// A missing pack on a later roster member leaves both stored drafts intact.
installedDocument = doc;
const guard = normalizeConcept({ name: "Guard" }, { level: 1, rarity: "common" });
const guards = await resolveConcept(guard, { exactContent: true });
const patrol = captureEncounterDraft("watch", "Dock Patrol", { partyLevel: 3, partySize: 4, budget: 80, members: [
  { role: "minion", count: 2, treasureGroupBudget: 0, concept: guard, resolved: guards },
  { role: "boss", count: 1, treasureGroupBudget: 30, concept, resolved }
] });
const patrolKey = encounterDraftStoreKey("world-a", "gm-a");
writeMonsterDrafts(storage, patrolKey, [patrol]);
const openPatrol = () => restoreEncounterDraft(readMonsterDrafts(storage, patrolKey)[0]);
const roster = await openPatrol();
assert.equal(roster.members[1].resolved.loot[0].quantity, 88);
assert.ok(isIssuedCandidate(roster.members[1].resolved.equipment[0].entry));
assert.deepEqual(readMonsterDrafts(storage, encounterDraftStoreKey("world-a", "gm-b")), []);
activeSource = false;
await assert.rejects(openPatrol, (error) => error.memberName === "Medbay Warden");
assert.equal(readMonsterDrafts(storage, patrolKey).length, 1);
assert.equal(readMonsterDrafts(storage, key).length, 1);
activeSource = true;
assert.equal((await openPatrol()).members.length, 2);
console.log("monster-prep-drafts: exact picks, credits, pins, storage isolation and stale source guards passed");
