// Provider-path contract: forge output fields choose enum slugs, never values.
import assert from "node:assert/strict";
import { SETTINGS } from "./settings.mjs";
import { AI_TASK } from "./ai-task-profiles.mjs";
import { taskResponseProblem } from "./ai-response-validation.mjs";

const settings = new Map([
  [SETTINGS.apiBaseUrl, "http://localhost:11434/v1"], [SETTINGS.apiKey, ""],
  [SETTINGS.apiKeyBaseUrl, ""], [SETTINGS.model, "test-model"],
  [SETTINGS.temperature, 0.8], [SETTINGS.maxTokens, 8000], [SETTINGS.requestTimeout, 90]
]);
globalThis.game = {
  settings: { get: (_module, key) => settings.get(key) },
  i18n: { localize: (key) => key, format: (key) => key }
};
const requests = [];
const queuedReplies = [];
globalThis.fetch = async (_url, options) => {
  requests.push(JSON.parse(options.body));
  const reply = queuedReplies.shift() ?? (requests.length === 1
    ? { name: "QA Charm", description: "A quiet charm.", rarity: "common", usage: "worn", traits: ["magical"], bulk: "light", invested: true, effects: [] }
    : { baseItemId: "B1 Armor C", grade: "tactical", upgrades: [], description: "A quiet suit." });
  return new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify(reply) }, finish_reason: "stop" }],
    usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 }
  }), { headers: { "content-type": "application/json" } });
};
const { generateMagicItemConcept, generateRunedItemConcept } = await import("./ai.mjs");
await generateMagicItemConcept({
  prompt: "Quiet charm", level: 3, rarity: "common", usageOptions: ["worn"],
  availableKinds: ["itemBonus", "resistance"], effectCatalog: [
    { kind: "itemBonus", statistic: "stealth", value: 1 },
    { kind: "itemBonus", statistic: "stealth", value: 2 },
    { kind: "itemBonus", statistic: "stealth", exemplar: { requiresInvestment: true } },
    { kind: "resistance", damageType: "fire" }
  ]
});
const magicPrompt = requests[0].messages[0].content;
assert.match(magicPrompt, /"scale": "low"\|"moderate"\|"high"/);
assert.match(magicPrompt, /^itemBonus: \{"statistic":"stealth"\}; \{"statistic":"stealth","requiresInvestment":true\}$/m,
  "the target is deduplicated while investment requirements stay distinct");
assert.match(magicPrompt, /^resistance: \{"damageType":"fire"\}$/m);
assert.match(magicPrompt, /"actionCost": "single"/);
assert.match(magicPrompt, /"bulk": "negligible"/);
assert.doesNotMatch(magicPrompt, /"(?:level|value|range|dc|durationRounds|durationMinutes)":\s*number/);
assert.doesNotMatch(magicPrompt, /"(?:damageDice|healDice)":/);
const { concept: armor } = await generateRunedItemConcept({
  prompt: "Quiet armor", level: 12, rarity: "common", kind: "armor",
  baseCandidates: [
    { name: "Armor A (Commercial)", level: 1, category: "light" },
    { name: "Armor B", level: 1, category: "heavy" },
    { name: "Armor C", level: 1, category: "light" }
  ],
  runeCandidates: [{ name: "Upgrade A", level: 3 }, { name: "Upgrade B", level: 3 }],
  grades: ["commercial", "tactical", "advanced", "superior", "elite"]
});
const runedPrompt = requests[1].messages[0].content;
assert.equal(armor.baseItemName, "Armor C", "an exact offered name wins when the model echoes a mismatched ID");
assert.match(runedPrompt, /"baseItemId": string/);
assert.match(runedPrompt, /EXACTLY one enum from available grades: commercial, tactical, advanced, superior/);
assert.match(runedPrompt, /commercial \(L0\), tactical \(L5\), advanced \(L8\), superior \(L11\)/);
assert.doesNotMatch(runedPrompt, /elite \(L14\)/);
assert.match(runedPrompt, /Use "superior" for this level-12 brief unless the GM explicitly requests another legal grade/);
assert.match(runedPrompt, /^L1 light armor: B1 Armor A \(Commercial\); B2 Armor C$/m);
assert.match(runedPrompt, /^L1 heavy armor: B3 Armor B$/m);
assert.match(runedPrompt, /^L3: Upgrade A; Upgrade B$/m);
assert.doesNotMatch(runedPrompt, /"(?:grade|level)":\s*number/);
assert.equal(requests.length, 2, "both forge schemas work through the normal bounded request path");

const gradeCases = [
  ["Practical armor. Use commercial grade even though the level limit is 18.", "commercial"],
  ["Practical armor; Grade: ultimate.", "ultimate"],
  ["Commercial-grade armor is forbidden.", "tactical"],
  ["Grade: commercial is prohibited.", "tactical"],
  ["Use commercial grade or advanced grade.", "tactical"],
  ["Use commercial grade, or advanced if it fits.", "tactical"],
  ["Use commercial grade only if the armor can fit a module.", "tactical"],
  ["Use commercial grade, provided it can fit a module.", "tactical"],
  ["Use commercial grade. Use superior grade.", "tactical"],
  ["Do not use commercial grade.", "tactical"],
  ["A commercial salvage foreman needs armor.", "tactical"],
  ["Use paragon grade.", "tactical"]
];
for (const [prompt, grade] of gradeCases) {
  const before = requests.length;
  const { concept } = await generateRunedItemConcept({
    prompt, level: 18, rarity: "common", kind: "armor",
    baseCandidates: [{ name: "Armor C", level: 1 }]
  });
  assert.equal(concept.grade, grade, prompt);
  assert.equal(requests.length, before + 1, "honoring a legal grade still uses one request");
}
queuedReplies.push({ baseItemId: "B1", grade: "ultimate", description: "A quiet suit." });
const { concept: negativeBrief } = await generateRunedItemConcept({
  prompt: "Commercial-grade armor is forbidden.", level: 18, rarity: "common", kind: "armor",
  baseCandidates: [{ name: "Armor C", level: 1 }]
});
assert.equal(negativeBrief.grade, "ultimate");
assert.match(taskResponseProblem(AI_TASK.RUNED_ITEM_CONCEPT, {
  baseItemName: 123, description: "A sword."
}), /non-empty string/, "invalid types trigger the existing bounded retry");
queuedReplies.push({ baseItemId: "B1", description: "A sword." }, { baseItemName: "Sword", description: "A sword." });
const beforeWeapon = requests.length;
const { concept: weapon } = await generateRunedItemConcept({
  prompt: "A sword", level: 5, rarity: "common", kind: "weapon", baseCandidates: [{ name: "Sword", level: 1 }]
});
assert.equal(weapon.baseItemName, "Sword", "weapon selection still retries a reply missing the base name");
assert.equal(requests.length, beforeWeapon + 2);
assert.match(taskResponseProblem(AI_TASK.MAGIC_ITEM_CONCEPT, {
  name: "QA Charm", description: "A charm.", rarity: "common", usage: "worn", traits: [], bulk: 100, invested: true, effects: []
}), /enum slugs/, "numeric bulk cannot pass the provider contract");
console.log("forge provider enum contracts passed");
