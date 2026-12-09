import assert from "node:assert/strict";
import { canRestockMerchant, planMerchantRestock, pendingRestock } from "./merchant-restock.mjs";

function item(id, name, quantity, price = 30, grade = "commercial") {
  return {
    id, name, type: "consumable",
    _stats: { compendiumSource: `Compendium.sf2e.equipment.Item.${name}` },
    system: { quantity, price, grade, variant: "standard" }
  };
}
const old = item("old", "Battery", 4, 75);
const unrelated = item("untouched", "Antibiotic", 6);
const actor = {
  type: "loot", system: { lootSheetType: "Merchant" },
  canUserModify: (user, action) => user.isGM && action === "update",
  items: new Map([[old.id, old], [unrelated.id, unrelated]])
};
const gm = { isGM: true };
assert.equal(canRestockMerchant(actor, gm), true);
assert.equal(canRestockMerchant(actor, { isGM: false }), false);
assert.equal(canRestockMerchant({ ...actor, isToken: true }, gm), false);
assert.equal(canRestockMerchant({ ...actor, system: { lootSheetType: "Loot" } }, gm), false);
assert.equal(canRestockMerchant({ ...actor, canUserModify: () => false }, gm), false);

const battery = item("sample", "Battery", 3);
const serum = item("sample2", "Serum", 4);
const stock = [battery, serum].map(({ id, ...data }) => ({ quantity: data.system.quantity, itemData: data }));
let nextId = 0;
const opts = {
  makeId: () => `new-${++nextId}`,
  canStack: (actual, draft) => actual.system.variant === draft.system.variant
};

const plan = planMerchantRestock(actor, stock, opts);
const concurrent = planMerchantRestock(actor, [stock[0]], opts);
assert.equal(actor.items.size, 2, "a preview does not touch the inventory");
const firstWrites = pendingRestock(actor, plan, opts);
const secondWrites = pendingRestock(actor, concurrent, opts);
assert.deepEqual(firstWrites.map((data) => [data.name, data.system.quantity, data.system.price]),
  [["Battery", 3, 75], ["Serum", 4, 30]]);
assert.equal(secondWrites[0].system.price, 75);
old.system.price = 90;
assert.equal(pendingRestock(actor, plan, opts), null, "a changed price invalidates the approval");
old.system.price = 75;

function apply(writes) {
  for (const data of writes) actor.items.set(data._id, { ...data, system: { ...data.system }, id: data._id });
}
apply(firstWrites);
apply(secondWrites);
const batteryTotal = [...actor.items.values()].filter((data) => data.name === "Battery")
  .reduce((total, data) => total + data.system.quantity, 0);
assert.equal(batteryTotal, 10, "two GMs' simultaneous approvals both add stock");
assert.equal(old.system.quantity, 4, "restocking never changes an existing stack");
assert.equal(old.system.price, 75);
assert.equal(actor.items.get(unrelated.id), unrelated);

const attempted = new Set(firstWrites.map((data) => data._id));
assert.deepEqual(pendingRestock(actor, plan, { ...opts, attempted }), [], "a lost reply does not add the same lots again");
const added = actor.items.get(firstWrites[0]._id);
added.system.quantity = 2;
assert.deepEqual(pendingRestock(actor, plan, { ...opts, attempted }), [], "a subsequent purchase is not rolled back");
actor.items.delete(added.id);
assert.equal(pendingRestock(actor, plan, { ...opts, attempted }), null, "a possibly sold-out lot is not recreated");

const backup = item("backup", "Battery", 1, 20);
actor.items.set(backup.id, backup);
assert.equal(planMerchantRestock(actor, [stock[0]], opts)[0].matchId, null,
  "two originals with different custom prices get a separate reviewed Compendium-priced lot");
actor.items.delete(backup.id);
actor.items.delete(secondWrites[0]._id);
old.system.grade = "elite";
assert.equal(planMerchantRestock(actor, [stock[0]], opts)[0].matchId, null, "different grades stay separate even with identical origins");
old.system.grade = "commercial";
old.system.variant = "modified";
assert.equal(planMerchantRestock(actor, [stock[0]], opts)[0].matchId, null, "incompatible variants stay separate");
old.system.variant = "standard";
old.system.containerId = "box";
assert.equal(planMerchantRestock(actor, [stock[0]], opts)[0].matchId, null, "container stock stays in its container");

console.log("merchant-restock: concurrent approvals, unchanged prices, distinct grades and safe retries passed");
