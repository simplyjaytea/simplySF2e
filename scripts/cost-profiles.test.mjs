// Cost profile defaults, form parsing and the encounter estimate.
import assert from "node:assert/strict";
import {
  COST_PROFILE_IDS, activeCostProfile, costProfilesKey, defaultCostProfiles,
  encounterConfirmNeeded, encounterRunQuote, encounterSize, encounterTokenEstimate, normalizeBudget,
  normalizeConcurrency, normalizeCostProfiles, profilesFromForm, runTokenEstimate
} from "./cost-profiles.mjs";

assert.deepEqual(normalizeBudget(60000, 1), 60000);
assert.equal(normalizeBudget(0, 1), 0, "0 keeps the limit off");
assert.equal(normalizeBudget("20000", 1), 20000);
assert.equal(normalizeBudget(20000.9, 1), 20000);
assert.equal(normalizeBudget(-1, 7), 7);
assert.equal(normalizeBudget("nope", 7), 7);
assert.equal(normalizeBudget("", 7), 7);
assert.equal(normalizeConcurrency(2, 3), 2);
assert.equal(normalizeConcurrency(0, 3), 3);
assert.equal(normalizeConcurrency(4, 1), 1);
assert.equal(normalizeConcurrency("3", 1), 3);

const remote = defaultCostProfiles("deepseek-v4-flash");
assert.equal(remote.active, "standard");
assert.equal(remote.cheap.tokenBudget, 20000);
assert.equal(remote.cheap.concurrency, 1);
assert.equal(remote.standard.tokenBudget, 60000);
assert.equal(remote.standard.concurrency, 3);
assert.equal(remote.quality.tokenBudget, 120000);
assert.equal(remote.quality.concurrency, 3);
assert.equal(remote.cheap.model, "deepseek-v4-flash");

const kept = defaultCostProfiles("m", { standardBudget: 80000 });
assert.equal(kept.standard.tokenBudget, 80000);
assert.equal(kept.quality.tokenBudget, 120000, "quality stays at least 120,000");
const high = defaultCostProfiles("m", { standardBudget: 200000 });
assert.equal(high.quality.tokenBudget, 200000, "quality is not lower than the current budget");
const off = defaultCostProfiles("m", { standardBudget: 0 });
assert.equal(off.standard.tokenBudget, 0);
assert.equal(off.quality.tokenBudget, 0, "a disabled limit stays off for Quality");
assert.equal(off.cheap.tokenBudget, 20000);

const local = defaultCostProfiles("llama", { local: true });
assert.equal(local.standard.concurrency, 1);
assert.equal(local.quality.concurrency, 1);
assert.equal(local.cheap.concurrency, 1);

const stored = normalizeCostProfiles({
  active: "cheap",
  cheap: { model: "flash", tokenBudget: 10000, concurrency: 1 },
  standard: { model: "", tokenBudget: 0, concurrency: 2 },
  quality: { model: "opus", tokenBudget: 50000, concurrency: 9 }
}, "fallback");
assert.equal(stored.active, "cheap");
assert.equal(stored.cheap.tokenBudget, 10000);
assert.equal(stored.standard.model, "", "an explicit empty model stays empty");
assert.equal(stored.standard.tokenBudget, 0);
assert.equal(stored.standard.concurrency, 2);
assert.equal(stored.quality.concurrency, 3, "a width above 3 falls back to the default");
assert.equal(normalizeCostProfiles(null, "m").active, "standard");
assert.equal(normalizeCostProfiles({ active: "nope" }, "m").active, "standard");

assert.equal(activeCostProfile(stored).id, "cheap");
assert.equal(activeCostProfile(stored).model, "flash");
assert.equal(
  costProfilesKey(stored),
  costProfilesKey(normalizeCostProfiles(stored, "")),
  "a normalized profile compares equal to itself"
);
assert.notEqual(costProfilesKey(stored), costProfilesKey({ ...stored, active: "quality" }));

assert.deepEqual(profilesFromForm({
  active: "quality",
  cheap: { model: "a", tokenBudget: "20000", concurrency: "1" },
  standard: { model: "b", tokenBudget: "0", concurrency: "3" },
  quality: { model: "c", tokenBudget: "120000", concurrency: "2" }
}).profiles.quality, { model: "c", tokenBudget: 120000, concurrency: 2 });
assert.equal(profilesFromForm({ active: "nope" }).error, "active");
assert.equal(profilesFromForm({
  active: "cheap",
  cheap: { model: "", tokenBudget: "-1", concurrency: "1" },
  standard: { model: "", tokenBudget: "1", concurrency: "1" },
  quality: { model: "", tokenBudget: "1", concurrency: "1" }
}).error, "budget");
assert.equal(profilesFromForm({
  active: "cheap",
  cheap: { model: "", tokenBudget: "1", concurrency: "4" },
  standard: { model: "", tokenBudget: "1", concurrency: "1" },
  quality: { model: "", tokenBudget: "1", concurrency: "1" }
}).id, "cheap");

const composition = { members: [{ count: 1 }, { count: 5 }] };
assert.deepEqual(encounterSize(composition), { groups: 2, creatures: 6 });
assert.equal(encounterTokenEstimate(3), 1500 + 4660 * 3);
assert.equal(encounterTokenEstimate(3), 15480);
assert.equal(encounterConfirmNeeded(4), false, "four creatures do not ask");
assert.equal(encounterConfirmNeeded(5), true);
assert.equal(encounterConfirmNeeded(encounterSize(composition).creatures), true);
assert.deepEqual(COST_PROFILE_IDS, ["cheap", "standard", "quality"]);

const quote = encounterRunQuote({ creatures: 3, groups: 2, tokenBudget: 60000, concurrency: 3 });
assert.equal(quote.tokens, 1500 + 4660 * 2);
assert.equal(quote.over, false);
assert.equal(quote.width, 3);
assert.equal(quote.amount, null);
const tight = encounterRunQuote({
  creatures: 6, groups: 4, tokenBudget: 20000, concurrency: 3, local: true,
  prices: { inputPerM: 1, outputPerM: 3 }
});
assert.equal(tight.over, true);
assert.equal(tight.width, 1, "a local server quotes one build at a time");
assert.equal(tight.amount, (tight.tokens / 1e6) * 3, "the dollar figure uses the higher manual price");
assert.equal(runTokenEstimate("monster", { spellcasting: false }), 3900);
assert.equal(runTokenEstimate("npc", { spellcasting: true }), 8900);
assert.equal(runTokenEstimate("reskin", { spellcasting: true }), 3900, "reskin is one flavor request");
assert.equal(runTokenEstimate("character"), 4800);
assert.equal(runTokenEstimate("shop"), 1400);
assert.equal(runTokenEstimate("treasure"), 1300);
assert.equal(runTokenEstimate("forge"), 1400);
assert.equal(runTokenEstimate("nope"), null);

console.log("cost-profiles.test.mjs: ok");
