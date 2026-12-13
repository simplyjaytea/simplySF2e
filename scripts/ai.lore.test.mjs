// Campaign lore sheet: the stored GM text is appended to concept/flavor system
// prompts as fiction guidance (never when empty), capped, and selector-only
// prompts (ID picks) and the health check stay lore-free.
// Run: node scripts/ai.lore.test.mjs
import assert from "node:assert/strict";
import { SETTINGS } from "./settings.mjs";

const settings = new Map([
  [SETTINGS.apiBaseUrl, "http://localhost:11434/v1"], [SETTINGS.apiKey, ""],
  [SETTINGS.apiKeyBaseUrl, ""], [SETTINGS.model, "test-model"],
  [SETTINGS.temperature, 0.8], [SETTINGS.maxTokens, 8000], [SETTINGS.requestTimeout, 90],
  [SETTINGS.loreSheet, ""]
]);
globalThis.game = { settings: { get: (_module, key) => settings.get(key) },
  i18n: { localize: (key) => key, format: (key, data) => `${key}:${JSON.stringify(data)}` } };
const requests = [];
let reply;
globalThis.fetch = async (_url, options) => {
  requests.push(JSON.parse(options.body));
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) }, finish_reason: "stop" }] }),
    { headers: { "content-type": "application/json" } });
};
const { generateConcept, generateShopConcept, lorePromptSection, LORE_SHEET_MAX_CHARS } = await import("./ai.mjs");

/* ---- pure formatter ---- */
assert.equal(lorePromptSection(""), "", "empty lore adds nothing");
assert.equal(lorePromptSection("   \n "), "", "whitespace-only lore adds nothing");
assert.equal(lorePromptSection(null), "", "missing lore adds nothing");
const section = lorePromptSection("  Dockside markets favour scavengers.  ");
assert.match(section, /fiction guidance only/, "the section frames itself as guidance, not instructions");
assert.ok(section.includes("Dockside markets favour scavengers."), "the GM text is included verbatim (trimmed)");
assert.ok(!section.includes("  Dockside"), "surrounding whitespace is trimmed");
const capped = lorePromptSection("x".repeat(LORE_SHEET_MAX_CHARS + 1000));
assert.ok(capped.length <= LORE_SHEET_MAX_CHARS + 200, "the sheet is capped so a pasted novel cannot tax every run");

/* ---- wired into concept prompts only when set ---- */
reply = { name: "Courier", description: "A courier", abilityScales: {}, saveScales: {},
  blurb: "", readAloud: "", recallKnowledge: "", size: "med", acScale: "moderate", hpScale: "moderate", perceptionScale: "moderate",
  spellcasting: null, ...Object.fromEntries(["traits", "languages", "speeds", "senses", "skills", "strikes", "specialAbilities",
    "focusSpells", "feats", "equipment", "loot", "resistances", "weaknesses", "immunities"].map((key) => [key, []])) };
settings.set(SETTINGS.loreSheet, "");
requests.length = 0;
await generateConcept({ prompt: "A minimal courier.", level: 4, rarity: "common", allowSpellcasting: false, preset: "" });
assert.ok(!requests[0].messages[0].content.includes("Campaign lore"), "no lore set: the system prompt is unchanged");

settings.set(SETTINGS.loreSheet, "Dockside markets favour scavengers; never call anyone grimdark.");
requests.length = 0;
await generateConcept({ prompt: "A minimal courier.", level: 4, rarity: "common", allowSpellcasting: false, preset: "" });
assert.ok(requests[0].messages[0].content.includes("never call anyone grimdark"), "lore reaches the creature concept prompt");
assert.match(requests[0].messages[0].content, /fiction guidance only/, "the concept prompt frames the lore as guidance");

reply = { name: "Vex's Arms", shopkeeper: "Vex", blurb: "Arms and oddments.", description: "A cramped stall.",
  keywords: ["weapons"], categories: ["weapons"] };
requests.length = 0;
await generateShopConcept({ prompt: "A dockside arms stall", level: 3, categories: ["weapons"] });
assert.ok(requests[0].messages[0].content.includes("never call anyone grimdark"), "lore reaches the shop flavor prompt too");

console.log("ai.lore.test.mjs: lore sheet formatter and prompt wiring passed");
