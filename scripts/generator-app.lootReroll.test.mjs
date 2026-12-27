// Exercise production reroll/create actions without provider or Foundry writes.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import vm from "node:vm";
import * as windowParts from "./window-parts.mjs";
import * as recentGenerations from "./recent-generations.mjs";
import * as gearPins from "./gear-pins.mjs";
import { captureMonsterDraft, readMonsterDrafts, writeMonsterDrafts, monsterDraftStoreKey } from "./monster-prep-drafts.mjs";
import { esc } from "./text.mjs";
import * as runHistory from "./run-history.mjs";
import { lastRunTokenTotal } from "./tokens.mjs";
import { completionManifest, assertComplete } from "./completion.mjs";
import { normalizeConcept, normalizeLoot, parseCoins, parseScroll } from "./builder.mjs";
import { composeEncounter } from "./encounter.mjs";

if (!vm.SourceTextModule) {
  const run = spawnSync(process.execPath, ["--experimental-vm-modules", import.meta.filename], { stdio: "inherit" });
  process.exit(run.status ?? 1);
}
const source = (await readFile(new URL("./generator-app.mjs", import.meta.url), "utf8"))
  .replace(/#(input|concept|resolved|manifest|error|busy|generateEncounter|readForm|runGeneration|assertGenerationReady|refineEquipment|gearPins|previewMeta|aiRuns|compareIds)\b/g, "_test_$1");
let chooseSwap = true;
let draftStore = new Map();
let draftToRestore;
let draftRestoreFails = false;
const context = vm.createContext({
  performance,
  console: { warn() {}, error() {}, log() {}, debug() {} },
  game: { i18n: { localize: (key) => key }, world: { id: "world" }, user: { id: "gm-a", isGM: true } },
  localStorage: { getItem: (key) => draftStore.get(key) ?? null, setItem: (key, data) => draftStore.set(key, data) },
  ui: { notifications: { warn() {}, info() {} } },
  foundry: { utils: { randomID: () => "saved" }, applications: { api: { DialogV2: {
    prompt: async ({ ok }) => chooseSwap ? ok.callback(null, { form: { elements: { gearChoice: { value: "0" }, draftName: { value: "Night watch" } } } }) : null
  } } } }
});
let providerFailure;
let selectedLoot = [];
let omittedLoot = false;
let equipmentSelection = { equipment: [], omitted: false };
let budgetTarget;
let resolveOptions;
let writes = 0;
let abortController;
let abortDuringResolve = false;
let model = "fixture-model";
const generationPrompts = [];
const ref = { packId: "test.equipment", _id: "potion" };
const oldRef = { packId: "test.equipment", _id: "old" };
let equipmentRequests = 0;
const mocks = {
  ...runHistory,
  lastRunTokenTotal,
  ...windowParts,
  ...recentGenerations,
  ...gearPins, esc,
  captureMonsterDraft, readMonsterDrafts, writeMonsterDrafts, monsterDraftStoreKey,
  restoreMonsterDraft: async (draft) => {
    if (draftRestoreFails) throw new Error("source missing");
    assert.equal(draft.name, "Night watch");
    return draftToRestore;
  },
  MODULE_ID: "simplysf2e",
  getProviderRequestConfig: () => ({ model }),
  SETTINGS: { generatorInput: "generatorInput" }, getSetting: () => undefined,
  restoreGeneratorInput: (_saved, defaults) => defaults, rememberedInput: (input) => input,
  SpfApp: class {
    _beginProgress() { abortController = new AbortController(); return abortController.signal; }
    async _setStep() {}
    _recordTokens() {}
    _runCostInfo() { return null; }
    _formatRunCost() { return null; }
    _recordFailure() {}
    _canReportBug() { return false; }
    _finishRun() {}
    _throwIfCancelled() {
      if (abortController?.signal.aborted) throw Object.assign(new Error("cancelled"), { cancelled: true });
    }
    async render() {}
  },
  generateLoot: async () => {
    if (providerFailure) throw providerFailure;
    return { loot: [{ name: "Healing Potion", quantity: 1 }] };
  },
  normalizeConcept, normalizeLoot, parseCoins, parseScroll, completionManifest, assertComplete,
  composeEncounter,
  findPreset: () => null,
  generateConcept: async ({ prompt }) => {
    generationPrompts.push(prompt);
    return { concept: { name: "Courier", loot: [], equipment: [] } };
  },
  resolveConcept: async () => ({ abilities: [], spells: [], feats: [], focusSpells: [], equipment: [], loot: [] }),
  getEquipmentCandidates: async () => [{ name: "Healing Potion", ref, type: "consumable" }],
  selectEquipment: async () => { equipmentRequests++; return equipmentSelection; },
  slugify: (name) => name.toLowerCase().replaceAll(" ", "-"),
  getDocument: async (source) => source === ref ? { name: "Healing Potion" } : null,
  getIndexEntry: async () => ({ type: "consumable" }),
  resolveEquipment: async ({ equipment }) => equipment.map((item) => ({ ...item, entry: item.candidate })),
  getLootCandidates: async () => [{ name: "Healing Potion", ref }],
  selectLoot: async () => ({ loot: selectedLoot, omitted: omittedLoot }),
  resolveLoot: async (concept, options) => {
    resolveOptions = options;
    if (abortDuringResolve) abortController.abort();
    // Mirrors resolveLoot: exact mode skips (and reports) an ungrounded name.
    return concept.loot.flatMap((item) => {
      if (item.candidate === ref || !options?.exactContent) return [{ ...item, entry: ref }];
      options.skipped?.push({ category: "loot", name: item.name, quantity: item.quantity });
      return [];
    });
  },
  applyTreasureBudget: async (loot, target) => { budgetTarget = target; return loot; },
  treasureBudget: () => 10,
  findBestiaryScaffold: async () => ({ img: "test.webp" }),
  createActor: async () => { writes++; throw new Error("native create must not run"); }
};
const pipelineSource = await readFile(new URL("./creature-pipeline.mjs", import.meta.url), "utf8");
const pcPipelineSource = await readFile(new URL("./pc-pipeline.mjs", import.meta.url), "utf8");
// creature-pipeline.mjs and pc-pipeline.mjs are linked from the same mocks, so the shared step chain runs against them.
const pipelineModule = new vm.SourceTextModule(pipelineSource, { context });
const pcPipelineModule = new vm.SourceTextModule(pcPipelineSource, { context });
const linkWith = (text) => (specifier) => {
  if (specifier === "./creature-pipeline.mjs") return pipelineModule;
  if (specifier === "./pc-pipeline.mjs") return pcPipelineModule;
  const imports = [...text.matchAll(/import\s*\{([^}]+)\}\s*from\s*"([^"]+)"/g)]
    .filter((match) => match[2] === specifier)
    .flatMap((match) => match[1].split(",").map((name) => name.trim()));
  return new vm.SyntheticModule(imports, function () {
    for (const name of imports) this.setExport(name, mocks[name] ?? (() => { throw new Error(`Unexpected dependency: ${name}`); }));
  }, { context });
};
await pipelineModule.link(linkWith(pipelineSource));
await pcPipelineModule.link(linkWith(pcPipelineSource));
const module = new vm.SourceTextModule(source, { context });
await module.link(linkWith(source));
await module.evaluate();
const App = module.namespace.GeneratorApp;
function preview() {
  const app = new App();
  app._test_concept = { name: "Courier", level: 4, rarity: "common", loot: [{ name: "Credstick", quantity: 50 }] };
  app._test_resolved = { loot: [{ name: "Credstick", quantity: 50, entry: { currency: "credits" } }] };
  app._test_manifest = completionManifest({ mode: "npc", concept: app._test_concept, resolved: app._test_resolved });
  return app;
}
function retained(app) {
  return { concept: app._test_concept, resolved: app._test_resolved, manifest: app._test_manifest };
}
function assertRetained(app, before) {
  assert.equal(app._test_concept, before.concept, "failed reroll preserves the accepted concept");
  assert.equal(app._test_resolved, before.resolved, "failed reroll preserves resolved content");
  assert.equal(app._test_manifest, before.manifest, "failed reroll preserves the accepted completion manifest");
  assert.equal(app._test_concept.loot[0].name, "Credstick");
  assert.equal(app._test_busy, false);
}

{
  const app = preview();
  const pinned = { name: "Battery", quantity: 3, entry: { packId: "test.equipment", _id: "battery" } };
  const unpinned = { name: "Medkit", quantity: 1, entry: oldRef };
  app._test_resolved.equipment = [pinned, unpinned];
  app._test_concept.equipment = gearPins.gearDraft(app._test_resolved.equipment);
  app._test_gearPins.add(gearPins.gearPinKey("equipment", pinned));
  equipmentSelection = { equipment: [{ name: "Healing Potion", candidate: ref, quantity: 1 }] };
  await App.DEFAULT_OPTIONS.actions.rerollEquipment.call(app);
  assert.equal(app._test_error, null);
  assert.equal(app._test_resolved.equipment[0], pinned, "a pinned stack keeps its object, source and quantity");
  assert.equal(app._test_resolved.equipment[1].entry, ref, "the unpinned slot receives the issued item");
  assert.equal(app._test_manifest.complete, true);
  equipmentSelection = { equipment: [], omitted: false };
}

{
  const app = preview();
  const previous = { name: "Serum", quantity: 2, entry: oldRef };
  app._test_resolved.equipment = [previous];
  app._test_concept.equipment = gearPins.gearDraft([previous]);
  const swap = () => App.DEFAULT_OPTIONS.actions.swapGear.call(app, null, { dataset: { kind: "equipment", index: "0" } });
  const before = equipmentRequests;
  chooseSwap = false;
  await swap();
  assert.equal(app._test_resolved.equipment[0], previous, "closing the picker does not change the item");
  chooseSwap = true;
  await swap();
  assert.equal(equipmentRequests, before, "manual swaps do not use the AI");
  assert.equal(app._test_resolved.equipment[0].entry, ref);
  assert.equal(app._test_resolved.equipment[0].quantity, 2);
}

{
  const actions = App.DEFAULT_OPTIONS.actions;
  const original = preview();
  original._test_input.mode = "monster";
  original._test_previewMeta = { mode: "monster", level: 4 };
  original._test_manifest.mode = "monster";
  original._test_gearPins.add("equipment:test.equipment:old:");
  draftToRestore = { ...retained(original), gearPins: [...original._test_gearPins] };
  await actions.saveMonsterDraft.call(original);
  assert.equal(draftStore.size, 1);
  const [saved] = readMonsterDrafts(context.localStorage, monsterDraftStoreKey("world", "gm-a"));
  assert.equal(saved.name, "Night watch");

  const reopened = preview(); // A fresh Generator after a page reload.
  reopened.element = { querySelector: () => null };
  const before = retained(reopened);
  draftRestoreFails = true;
  await actions.openMonsterDraft.call(reopened, null, { dataset: { draftId: saved.id } });
  assertRetained(reopened, before);
  draftRestoreFails = false;
  await actions.openMonsterDraft.call(reopened, null, { dataset: { draftId: saved.id } });
  assert.equal(reopened._test_resolved, draftToRestore.resolved);
  assert.equal(reopened._test_gearPins.has("equipment:test.equipment:old:"), true);
  assert.equal(reopened._test_input.mode, "monster");
}
for (const failure of [new Error("provider unavailable"), Object.assign(new Error("cancelled"), { cancelled: true })]) {
  const app = preview();
  const before = retained(app);
  providerFailure = failure;
  await App.DEFAULT_OPTIONS.actions.rerollLoot.call(app);
  assertRetained(app, before);
  assert.equal(app._test_error, failure.message);
}
providerFailure = null;
{
  const app = preview();
  const before = retained(app);
  selectedLoot = [];
  await App.DEFAULT_OPTIONS.actions.rerollLoot.call(app);
  assert.equal(resolveOptions?.exactContent, true, "rerolls cannot fuzzy-match ungrounded draft loot");
  assert.notEqual(app._test_resolved, before.resolved, "ungrounded draft loot no longer blocks the reroll");
  assert.equal(app._test_resolved.loot.length, 0, "ungrounded draft loot is never created");
  assert.ok(app._test_resolved.skippedGear.length > 0, "ungrounded draft loot is reported as skipped");
  assert.ok(app._test_resolved.skippedGear.every((item) => item.category === "loot"));
  assert.equal(app._test_manifest.complete, true);
  assert.equal(app._test_error, null);
}
{
  const app = preview();
  const before = retained(app);
  app._test_input.mode = "character";
  selectedLoot = [{ name: "Healing Potion", quantity: 1, candidate: ref }];
  await App.DEFAULT_OPTIONS.actions.rerollLoot.call(app);
  assert.notEqual(app._test_concept, before.concept, "successful reroll commits a new concept");
  assert.notEqual(app._test_resolved, before.resolved);
  assert.equal(app._test_resolved.loot[0].entry, ref, "opaque issued reference identity survives staging");
  assert.equal(app._test_manifest.mode, "npc", "a preview retains its original mode after the form mode changes");
  assert.equal(app._test_manifest.complete, true);
  assert.equal(app._test_error, null);
}
{
  const app = preview();
  const before = retained(app);
  abortDuringResolve = true;
  await App.DEFAULT_OPTIONS.actions.rerollLoot.call(app);
  assertRetained(app, before);
  assert.equal(app._test_error, "cancelled", "cancelling during local resolution also preserves the old plan");
  abortDuringResolve = false;
}
{
  const app = preview();
  omittedLoot = true;
  selectedLoot = [];
  await App.DEFAULT_OPTIONS.actions.rerollLoot.call(app);
  assert.equal(app._test_concept.loot.length, 0, "explicitly omitted replacement loot stays empty");
  assert.equal(budgetTarget, 0, "empty requested loot cannot be repopulated by automatic coin padding");
  assert.equal(app._test_manifest.complete, true);
  omittedLoot = false;
}
for (const omitted of [false, true]) {
  const app = new App();
  const concept = { level: 1, equipment: [{ name: "Healing Potion" }], strikes: [] };
  equipmentSelection = { equipment: [], omitted };
  await pipelineModule.namespace.refineEquipment(concept, {
    signal: abortController?.signal,
    onProgress() {},
    onTokens() {},
    labels: {}
  });
  assert.equal(concept.equipment.length, omitted ? 0 : 1,
    "only an explicit optional-equipment omission clears the draft");
}
{
  const app = preview();
  app._test_manifest = null;
  await App.DEFAULT_OPTIONS.actions.createActor.call(app);
  assert.equal(writes, 0, "an invalid draft must fail before any actor write");
  assert.match(app._test_error, /Generation is incomplete/);
}
{
  const app = new App();
  Object.assign(app._test_input, { mode: "encounter", level: 1, partySize: 1, threat: "trivial" });
  await app._test_generateEncounter();
  assert.match(app._test_error, /budget is too small/,
    "an unsupported tiny encounter is reported before any provider request");
  assert.equal(app._test_busy, false, "early composition failure must unlock the app");
}
{
  const app = new App();
  const fields = { '[name="mode"]:checked': "encounter", '[name="level"]': "3.7", '[name="partySize"]': "2.4" };
  app.element = { querySelector: (selector) => selector in fields ? { value: fields[selector] } : null };
  app._test_readForm();
  assert.equal(app._test_input.level, 4);
  assert.equal(app._test_input.partySize, 2, "encounter math accepts whole creatures and whole PC levels");
}
{
  const app = new App();
  const gmPrompt = "A minimal courier with no loot.";
  app._test_input.prompt = gmPrompt;
  app.element = { querySelector: () => null };
  app._test_assertGenerationReady = () => true;
  await app._test_runGeneration(false);
  assert.equal(app._test_error, null);
  assert.equal(app._test_concept.gmPrompt, gmPrompt, "normalization retains the original request for every refinement");
  const original = app._test_aiRuns.monster[0];
  assert.equal(original.model, "fixture-model");
  assert.equal(original.recipe.input.prompt, gmPrompt);
  assert.ok(Number.isFinite(original.elapsedMs));
  model = "alternate-model";
  app._test_input.prompt = "A new unfinished draft";
  await App.DEFAULT_OPTIONS.actions.replayRun.call(app, null, { dataset: { runId: original.id } });
  assert.equal(app._test_error, null);
  assert.equal(generationPrompts.at(-1), gmPrompt);
  assert.equal(app._test_input.prompt, "A new unfinished draft", "the replay keeps the GM's unsent brief");
  const replay = app._test_aiRuns.monster[0];
  assert.equal(replay.model, "alternate-model");
  assert.equal(replay.recipe, original.recipe);
  assert.deepEqual(Array.from(app._test_compareIds.monster), [original.id, replay.id]);
  assert.equal(writes, 0, "replay only previews");
  assert.equal(budgetTarget, 0, "initial empty loot remains empty despite default treasure budgets");
}
console.log("generator-app.lootReroll.test.mjs: atomic exact-grounded rerolls and pre-write completion gate passed");
