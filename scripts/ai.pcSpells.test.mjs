// Production request + validation; network and Foundry settings are mocked.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SETTINGS } from "./settings.mjs";

const settings = new Map([
  [SETTINGS.apiBaseUrl, "http://localhost:11434/v1"], [SETTINGS.apiKey, ""],
  [SETTINGS.apiKeyBaseUrl, ""], [SETTINGS.model, "test-model"],
  [SETTINGS.temperature, 0.8], [SETTINGS.maxTokens, 8000], [SETTINGS.requestTimeout, 90]
]);
globalThis.game = { settings: { get: (_module, key) => settings.get(key) },
  i18n: { localize: (key) => key, format: (key) => key } };
const requests = [];
const replies = [];
const originalFetch = globalThis.fetch;
globalThis.fetch = async (_url, options) => {
  requests.push(JSON.parse(options.body));
  assert.ok(replies.length, "unexpected provider request");
  return new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify(replies.shift()) }, finish_reason: "stop" }],
    usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 }
  }), { headers: { "content-type": "application/json" } });
};
try {
  const { selectSpells } = await import("./ai.mjs");
  const args = {
    concept: { name: "Wizard", level: 5, traits: [], spellcasting: { tradition: "arcane", spells: [] } },
    candidates: [{ name: "Detect Magic", rank: 0 }, { name: "Force Barrage", rank: 1 }, { name: "Fireball", rank: 3 }],
    maxRank: 3, plannedPicks: { 0: 5, 1: 3, 2: 3, 3: 2 }, preparationMode: "prepared"
  };
  const picks = [
    { name: "Detect Magic", rank: 0 }, { name: "Detect Magic", rank: 0 },
    { name: "Detect Magic", rank: 1 }, { name: "Invented Spell", rank: 1 },
    { name: "force barrage", rank: 1 }, // exact catalog names, no fuzzy acceptance
    { name: "Force Barrage", rank: 1 }, { name: "Force Barrage", rank: 1 },
    { name: "Force Barrage", rank: 1 }, { name: "Force Barrage", rank: 1 },
    { name: "Force Barrage", rank: 2 }, { name: "Force Barrage", rank: "2" },
    { name: "Force Barrage", rank: 2.5 }, { name: "Force Barrage", rank: 0 },
    { name: "Fireball", rank: 2 }, { name: "Fireball", rank: 3 },
    { name: "Fireball", rank: 4 }, null, {}, { name: "Force Barrage", rank: -1 }
  ];
  const rankSlugs = ["cantrip", "rank-one", "rank-two", "rank-three", "rank-four"];
  const modelPicks = picks.map((pick) => pick && ({ ...pick,
    rank: Number.isInteger(pick.rank) && pick.rank >= 0 ? rankSlugs[pick.rank] : pick.rank }));
  modelPicks.push({ name: "Force Barrage", rank: 2 }); // model numbers are forbidden
  replies.push({ spells: modelPicks });
  const prepared = await selectSpells(args);
  assert.deepEqual(prepared.spells, [
    { name: "Detect Magic", rank: 0 },
    ...Array.from({ length: 3 }, () => ({ name: "Force Barrage", rank: 1 })),
    { name: "Force Barrage", rank: 2 }, { name: "Fireball", rank: 3 }
  ], "only explicit legal preparations fill slots, including repeated ranked picks");
  assert.equal(prepared.usage.total, 30);
  assert.equal(requests[0].temperature, 0);
  assert.equal(requests[0].max_tokens, 3072);
  assert.match(requests[0].messages[0].content, /ONE daily slot/);
  assert.match(requests[0].messages[0].content, /"cantrip":5,"rank-one":3,"rank-two":3,"rank-three":2/);
  assert.match(requests[0].messages[0].content, /enum slugs, never a number/);

  const focusCandidates = [
    { id: "focus-fire", name: "Fire Ray", rank: 1, ref: { packId: "pf2e.spells", _id: "fire" } },
    { id: "focus-healing", name: "Lay on Hands", rank: 1, ref: { packId: "pf2e.spells", _id: "healing" } }
  ];
  replies.push({ spells: [], focusSpellIds: ["S2", "invented", "S2", "S1", "focus-fire"] });
  const focus = await selectSpells({ ...args, focusCandidates });
  assert.deepEqual(focus.focusSpells, [
    { name: "Lay on Hands", candidate: { packId: "pf2e.spells", _id: "healing" } },
    { name: "Fire Ray", candidate: { packId: "pf2e.spells", _id: "fire" } }
  ], "focus spell selections retain only exact offered candidate references");
  assert.match(requests.at(-1).messages.map((message) => message.content).join("\n"), /Available focus spells: S1 Fire Ray/,
    "the model must receive short per-request focus IDs rather than unrestricted focus names");
  assert.doesNotMatch(requests.at(-1).messages.map((message) => message.content).join("\n"), /focus-fire|focus-healing/,
    "the catalog ids never reach the model; the issued id typed back (focus-fire) resolved nothing above");

  replies.push({ spells: modelPicks });
  const spontaneous = await selectSpells({ ...args, preparationMode: "spontaneous" });
  assert.deepEqual(spontaneous.spells, [
    { name: "Detect Magic", rank: 0 }, { name: "Force Barrage", rank: 1 },
    { name: "Force Barrage", rank: 2 }, { name: "Fireball", rank: 3 }
  ], "spontaneous repertoire deduplicates within rank, not across ranks");

  replies.push({ spells: [] });
  assert.deepEqual((await selectSpells(args)).spells, [], "no invented fill for empty plans");
  replies.push({}, { spells: [{ name: "Fireball", rank: "rank-three" }] });
  assert.equal((await selectSpells(args)).usage.total, 60, "PC operation retains structural retry accounting");
  const before = requests.length;
  await assert.rejects(selectSpells({ ...args, plannedPicks: { 1: 999 } }), /Invalid character/);
  await assert.rejects(selectSpells({ ...args, preparationMode: "invented" }), /Invalid character/);
  await assert.rejects(selectSpells({ ...args, plannedPicks: [] }), /Invalid character/);
  await assert.rejects(selectSpells({ ...args, maxRank: 11 }), /Invalid character/);
  assert.equal(requests.length, before, "invalid module plans cannot spend tokens");

  replies.push({ spells: [{ name: "Force Barrage", rank: 0 }] });
  const legacy = await selectSpells({ ...args, plannedPicks: undefined, preparationMode: undefined });
  assert.deepEqual(legacy.spells, [{ name: "Force Barrage", rank: 1 }]);
  assert.equal(requests.at(-1).max_tokens, 1536, "NPC selection keeps its existing profile");

  const signatureArgs = { ...args, preparationMode: "spontaneous", signatureRanks: [1, 2, 3] };
  replies.push({ spells: [
    { name: "Detect Magic", rank: "cantrip", signature: "signature" },
    { name: "Force Barrage", rank: "rank-one", signature: "signature" },
    { name: "Force Barrage", rank: "rank-two", signature: "regular" },
    { name: "Fireball", rank: "rank-three", signature: "signature" }
  ] });
  const signatures = await selectSpells(signatureArgs);
  assert.deepEqual(signatures.spells, [
    { name: "Detect Magic", rank: 0 },
    { name: "Force Barrage", rank: 1, signature: true },
    { name: "Force Barrage", rank: 2 },
    { name: "Fireball", rank: 3, signature: true }
  ], "only exact signature enums at eligible learned ranks gain a native-ready flag");
  assert.match(requests.at(-1).messages[0].content, /rank-one, rank-two, rank-three/);
  assert.equal(requests.at(-1).max_tokens, 3072, "signature selection reuses the existing PC request");

  replies.push({ spells: [
    { name: "Force Barrage", rank: "rank-three", signature: "signature" },
    { name: "Fireball", rank: "rank-three", signature: "signature" },
    { name: "Force Barrage", rank: "rank-one", signature: true },
    { name: "Force Barrage", rank: "rank-two", signature: "yes" }
  ] });
  const conflicts = await selectSpells(signatureArgs);
  assert.equal(conflicts.spells.length, 4, "invalid markers must not discard valid repertoire spells");
  assert.ok(conflicts.spells.every((spell) => !spell.signature), "conflicting signatures are all regular, not first-wins");

  replies.push({ spells: [{ name: "Force Barrage", rank: "rank-one", signature: "signature" }] });
  assert.ok(!(await selectSpells({ ...signatureArgs, signatureRanks: [] })).spells[0].signature,
    "below-level eligibility supplied by the module cannot be overridden by model output");
  replies.push({ spells: [{ name: "Force Barrage", rank: "rank-one", signature: "signature" }] });
  assert.ok(!(await selectSpells(args)).spells[0].signature, "prepared plans never auto-signature");
  await assert.rejects(selectSpells({ ...args, signatureRanks: [1] }), /Invalid character/);
  await assert.rejects(selectSpells({ ...signatureArgs, signatureRanks: [0] }), /Invalid character/);

  const rankTenArgs = { ...signatureArgs, maxRank: 10, plannedPicks: { 10: 2 }, signatureRanks: [10],
    candidates: [
      { name: "Common Ten A", rank: 10, rarity: "common" }, { name: "Common Ten B", rank: 10, rarity: "common" },
      { name: "Common Ten C", rank: 10, rarity: "common" }, { name: "Rare Ten", rank: 10, rarity: "rare" },
      { name: "Unknown Ten", rank: 10 }
    ] };
  replies.push({ spells: [
    { name: "Rare Ten", rank: "rank-ten" }, { name: "Unknown Ten", rank: "rank-ten" },
    { name: "Common Ten A", rank: "rank-ten", signature: "signature" },
    { name: "Common Ten B", rank: "rank-ten", signature: "regular" },
    { name: "Common Ten C", rank: "rank-ten" }
  ] });
  assert.deepEqual((await selectSpells(rankTenArgs)).spells, [
    { name: "Common Ten A", rank: 10, signature: true }, { name: "Common Ten B", rank: 10 }
  ], "two common repertoire picks survive even though native rank-ten casting has one slot");
  assert.match(requests.at(-1).messages[0].content, /"rank-ten":2/);

  // Technomancer spell database: module caps above five, each spell learned once, database prompt.
  const databaseArgs = { ...args, plannedPicks: { 0: 10, 1: 13, 2: 6, 3: 2 }, preparationMode: "prepared", database: true };
  replies.push({ spells: [
    { name: "Force Barrage", rank: "rank-one" }, { name: "Force Barrage", rank: "rank-two" },
    { name: "Detect Magic", rank: "cantrip" }, { name: "Fireball", rank: "rank-three" }
  ] });
  assert.deepEqual((await selectSpells(databaseArgs)).spells, [
    { name: "Force Barrage", rank: 1 }, { name: "Detect Magic", rank: 0 }, { name: "Fireball", rank: 3 }
  ], "a database spell is learned once, at its first valid rank");
  assert.match(requests.at(-1).messages[0].content, /spell DATABASE plan/);
  assert.match(requests.at(-1).messages[0].content, /Choose up to 10 DISTINCT cantrips/);
  assert.match(requests.at(-1).messages[0].content, /never repeat a spell at another rank/);
  await assert.rejects(selectSpells({ ...databaseArgs, plannedPicks: { 0: 10, 1: 51 } }), /Invalid character/);
  await assert.rejects(selectSpells({ ...databaseArgs, preparationMode: "spontaneous" }), /Invalid character/);
  assert.equal(replies.length, 0);
} finally { globalThis.fetch = originalFetch; }

// Static wiring is not live ApplicationV2 QA. Guard the ownership and fallback
// boundary while provider and builder tests exercise the real functions.
const generator = readFileSync(new URL("./generator-app.mjs", import.meta.url), "utf8");
const pcPipeline = readFileSync(new URL("./pc-pipeline.mjs", import.meta.url), "utf8");
// The grounded spell pass moved to creature-pipeline.mjs with the creature chain.
const pipeline = readFileSync(new URL("./creature-pipeline.mjs", import.meta.url), "utf8");
// The Generator window renders three part templates (window-parts.mjs).
const template = ["status", "brief", "result"]
  .map((part) => readFileSync(new URL(`../templates/generator-${part}.hbs`, import.meta.url), "utf8")).join("\n");
const locale = JSON.parse(readFileSync(new URL("../lang/en.json", import.meta.url), "utf8"));
assert.match(pcPipeline, /pcSpellcastingProfile\(resolved\.classDoc\)/);
assert.match(generator, /generatePC\(/);
assert.match(pipeline, /plannedPicks: selectionPicks/);
assert.match(pipeline, /selectionPicks = spellcasting\.selectionPicks \?\? spellcasting\.plannedPicks/);
assert.match(pipeline, /database: spellcasting\.database === true/);
assert.match(pipeline, /preparationMode: spellcasting\.preparationMode/);
assert.match(pipeline, /signatureRanks: spellcasting\.signatureRanks/);
assert.match(pipeline, /const \{ spells, focusSpells, usage, timing \} = await ctx\.ai\.selectSpells\(/,
  "the generator must retain grounded focus spells returned by the shared selector");
assert.match(pcPipeline, /plannedPicks = plan\.picks/);
assert.match(template, /role="status">\{\{pcPreview\.signatureSummary\}\}/);
assert.match(template, /\{\{#if this\.signature\}\}/);
assert.match(pipeline, /if \(spellcasting\.plannedPicks\) return;[\s\S]*?concept\.spellcasting = null;/,
  "a failed known spell plan must remain empty for completion validation, never fall back to draft names");
assert.match(template, /role="status">\{\{pcPreview\.spellcastingNotice\}\}/, "escaped, accessible review notice");
for (const key of ["PCBaseSpellPlan", "PCVariableSpellPlan", "PCApproximateSpellPlan", "Signature", "PCSignaturePlan"]) {
  assert.ok(locale.SIMPLYSF2E.Preview[key]);
}
console.log("PC spell planning: production requests and preview wiring passed");
