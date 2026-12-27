// Run-state races and notification escaping in the production GeneratorApp
// (T-BUG-GEN, bug hunt rows 1, 2, 4, 5, 6). The real scripts/generator-app.mjs
// is loaded in a vm module with its imports mocked; private names are made
// public with a _test_ prefix, the same seam generator-app.rerollPick.test.mjs uses.
// The context builders (scripts/generator-context/*.mjs) are the real modules, so the encounter
// preview in the all-skipped case runs the real stat helpers and currency conversion; the test
// therefore builds real normalized concepts instead of mocking computeStats/adjustedStats/gpToCredits.
// Run: node scripts/generator-app.races.test.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import vm from "node:vm";
import * as windowParts from "./window-parts.mjs";
import * as reroll from "./reroll.mjs";
import * as recentGenerations from "./recent-generations.mjs";
import * as encounterDrafts from "./encounter-prep-drafts.mjs";
import * as monsterDrafts from "./monster-prep-drafts.mjs";
import { placeCreatedActors } from "./scene-placement.mjs";
import { resolveConcept } from "./builder.mjs";
import { esc } from "./text.mjs";
import * as runHistory from "./run-history.mjs";
import { lastRunTokenTotal } from "./tokens.mjs";
import { readdirSync } from "node:fs";
import { adjustedLevel, normalizeConcept } from "./builder.mjs";
import { creatureXP, rosterXP } from "./encounter.mjs";

if (!vm.SourceTextModule) {
  const run = spawnSync(process.execPath, ["--experimental-vm-modules", import.meta.filename], { stdio: "inherit" });
  process.exit(run.status ?? 1);
}

// `#name` after whitespace or a dot is a private member (strings and hex colours are not).
const source = (await readFile(new URL("./generator-app.mjs", import.meta.url), "utf8"))
  .replace(/(?<=[.\s])#([A-Za-z_]\w*)/g, "_test_$1");

const notices = [];
const folders = [];
let fromUuidImpl = async () => null;
const context = vm.createContext({
  performance,
  console: { warn() {}, error() {}, log() {}, debug() {} },
  game: {
    i18n: { localize: (key) => key, format: (key, data) => `${key}:${JSON.stringify(data)}` },
    actors: { fromCompendium: (a) => a.toObject() }
  },
  ui: {
    notifications: {
      info: (message, options) => notices.push({ level: "info", message, options }),
      warn: (message, options) => notices.push({ level: "warn", message, options })
    }
  },
  Folder: { create: async (data) => { folders.push(data); return { id: "F", name: data.name, delete: async () => {} }; } },
  fromUuid: (uuid) => fromUuidImpl(uuid)
});

const generatorContext = Object.assign({}, ...await Promise.all(readdirSync(new URL("./generator-context/", import.meta.url))
  .filter((file) => file.endsWith(".mjs")).map((file) => import(`./generator-context/${file}`))));
// A real concept for the encounter preview (the builder now runs the real stat helpers).
const memberConcept = (name) => normalizeConcept({
  name, level: 1, rarity: "common", size: "medium", blurb: "", description: "",
  abilityScales: { str: "moderate", dex: "moderate", con: "moderate", int: "low", wis: "moderate", cha: "low" },
  acScale: "moderate", hpScale: "moderate", perceptionScale: "moderate", saveScales: { fortitude: "moderate", reflex: "moderate", will: "moderate" },
  speeds: [{ type: "land", value: 25 }], senses: [], languages: [], skills: [], strikes: [], specialAbilities: [], feats: [], equipment: [], loot: [],
  traits: ["humanoid"], resistances: [], weaknesses: [], immunities: []
}, { level: 1, rarity: "common" });
let beginFails = 0;
let treasureCalls = [];
const createdWith = [];
let reskinReply = { flavor: { blurb: "x" }, usage: { total: 1 } };
const featRef = (id) => ({ packId: "sf2e.feats", _id: id });
const mocks = {
  ...runHistory, ...encounterDrafts, ...monsterDrafts, esc, placeCreatedActors,
  lastRunTokenTotal,
  ...windowParts,
  adjustedLevel, creatureXP, rosterXP,
  MODULE_ID: "simplysf2e",
  getProviderRequestConfig: () => ({ model: "fixture-model" }),
  SETTINGS: { generatorInput: "generatorInput" }, getSetting: () => undefined,
  restoreGeneratorInput: (_saved, defaults) => defaults, rememberedInput: (input) => input,
  SpfApp: class {
    _beginProgress() {
      if (beginFails > 0) { beginFails -= 1; throw new Error("progress setup failed"); }
      this.abort = new AbortController();
      return this.abort.signal;
    }
    async _setStep() {}
    _recordTokens() {}
    _runCostInfo() { return null; }
    _formatRunCost() { return null; }
    _finishRun() {}
    _recordFailure() {}
    _throwIfCancelled() {}
    _onAIProgress() {}
    async render() {}
  },
  ...reroll,
  ...recentGenerations,
  // The context builders moved out of generator-app.mjs (T-P4): the real ones.
  ...generatorContext,
  generateReskin: async () => reskinReply,
  normalizeReskin: (flavor) => ({ ...flavor, normalized: true }),
  reskinRenameTargets: () => [],
  loadRelevelSources: async () => ({}),
  lootValueGp: (loot) => Number(loot?.[0]?.target ?? 0),
  applyTreasureBudget: (loot, target) => treasureCalls.shift()?.(loot, target),
  getFeatCandidates: async () => [{ id: "F0", name: "Quick Draw", ref: featRef("qd") }],
  selectRerollPick: async () => ({ candidate: null, usage: { total: 1 } }),
  generatedFolderId: async () => null,
  completionManifest: () => ({ complete: true }),
  completionSummary: () => ({ total: 0 }),
  statCheckForActor: () => ({}),
  describeStatCheck: () => ({ problems: 0, total: 0 }),
  hasSpellEntry: () => false,
  findBestiaryScaffold: async () => ({}),
  scaffoldArt: () => null,
  createActor: async (concept, resolved) => {
    createdWith.push({ name: concept.name, adjustment: concept.adjustment, loot: resolved.loot });
    const actor = { id: `A${createdWith.length}`, name: concept.name, update: async () => {}, sheet: { render: async () => {} } };
    return { actor, expectedItems: [] };
  },
  verifyCreatedActor: () => {},
  rollbackActor: async () => null,
  moveToGeneratedFolder: async () => {},
  assertComplete: () => {}
};
const module = new vm.SourceTextModule(source, { context });
await module.link((specifier) => {
  const imports = [...source.matchAll(/import\s*\{([^}]+)\}\s*from\s*"([^"]+)"/g)]
    .filter((match) => match[2] === specifier)
    .flatMap((match) => match[1].split(",").map((name) => name.trim()));
  return new vm.SyntheticModule(imports, function () {
    for (const name of imports) this.setExport(name, mocks[name] ?? (() => { throw new Error(`Unexpected dependency: ${name}`); }));
  }, { context });
});
await module.evaluate();
const App = module.namespace.GeneratorApp;
// No DOM here: the form read is a no-op, so inputs are whatever the test sets.
// Blanks // and /* */ comments and the bodies of string and template literals (keeping delimiters and
// newlines, so offsets match). A quoted "SIMPLYSF2E.<key>" literal keeps its body.
function scrubLiterals(text) {
  const out = text.split("");
  const blank = (from, to) => { for (let k = from; k < to; k += 1) if (out[k] !== "\n") out[k] = " "; };
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === "/" && text[i + 1] === "/") {
      const end = text.indexOf("\n", i);
      const stop = end < 0 ? text.length : end;
      blank(i, stop);
      i = stop;
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      const stop = end < 0 ? text.length : end + 2;
      blank(i, stop);
      i = stop;
    } else if (c === "'" || c === '"' || c === "`") {
      let j = i + 1;
      while (j < text.length && text[j] !== c) {
        if (c !== "`" && text[j] === "\n") break;
        j += text[j] === "\\" ? 2 : 1;
      }
      const body = text.slice(i + 1, j);
      if (c === "`" || !/^SIMPLYSF2E\.[\w.]+$/.test(body)) blank(i + 1, j);
      i = j + 1;
    } else {
      i += 1;
    }
  }
  return out.join("");
}

// The first argument's text: everything before the first comma that sits outside any brackets.
function topLevelFirstArg(args) {
  let depth = 0;
  for (let k = 0; k < args.length; k += 1) {
    const c = args[k];
    if ("([{".includes(c)) depth += 1;
    else if (")]}".includes(c)) depth -= 1;
    else if (c === "," && depth === 0) return args.slice(0, k);
  }
  return args;
}

const makeApp = () => { const app = new App(); app._test_readForm = () => {}; return app; };
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
};
const npc = (uuid, name = "Source") => ({
  documentName: "Actor", type: "npc", uuid, name, img: null,
  _source: { system: { details: { level: { value: 3 } } } }, toObject: () => ({ name, system: {} })
});

// --- Row 1: a reskin load that resumes after a finished run must not wipe its preview ---
{
  const app = makeApp();
  const gate = deferred();
  let calls = 0;
  fromUuidImpl = async () => {
    calls += 1;
    if (calls === 1) {
      await gate.promise;
      return npc("Actor.new");
    }
    return npc("Actor.src");
  };
  app._test_input.mode = "reskin";
  app._test_input.prompt = "a swamp theme";
  app._test_reskinSource = { uuid: "Actor.src", name: "Source", level: 3 };
  const load = app.reskinFromUuid("Actor.new");
  app._test_input.prompt = "a swamp theme";
  await tick();
  await app._test_generateReskin();   // a whole run, started and finished during the load
  assert.ok(app._test_reskinFlavor?.normalized, "the run produced a preview");
  const flavor = app._test_reskinFlavor;
  gate.resolve();
  await load;
  assert.equal(app._test_reskinFlavor, flavor, "the late load leaves the finished preview alone");
  assert.equal(app._test_reskinSource.uuid, "Actor.src");
  assert.equal(app._test_busy, false);
}

// A load that resumes while a run is still in flight leaves the busy run's state alone.
{
  const app = makeApp();
  const gate = deferred();
  fromUuidImpl = async () => { await gate.promise; return npc("Actor.src"); };
  const load = app.reskinFromUuid("Actor.src");
  await tick();
  app._test_busy = true;
  app._test_error = "kept";
  gate.resolve();
  await load;
  assert.equal(app._test_error, "kept", "a busy run's error is not cleared by the load");
}

// An ordinary load (nothing started meanwhile) still resets the preview, as before.
{
  const app = makeApp();
  fromUuidImpl = async () => npc("Actor.src");
  app._test_error = "old";
  await app.reskinFromUuid("Actor.src");
  assert.equal(app._test_error, null);
  assert.equal(app._test_reskinFlavor, null);
  assert.deepEqual(app._test_reskinData, { name: "Source", system: {} });
}

// A rejected item is not a new NPC selection.
{
  const app = makeApp();
  const gate = deferred();
  fromUuidImpl = async (uuid) => { await gate.promise; return npc(uuid); };
  const load = app.reskinFromUuid("Actor.pending");
  await tick();
  await app._test_onReskinDrop({ dataTransfer: { getData: () => '{"type":"Item","uuid":"Item.invalid"}' } });
  assert.equal(notices.at(-1).message, "SIMPLYSF2E.Generator.ReskinNotNpc");
  gate.resolve();
  await load;
  assert.equal(app._test_reskinSource?.uuid, "Actor.pending");
}

// A slow sidebar selection cannot replace a newer drop. A failed replacement keeps both.
{
  const app = makeApp();
  const gate = deferred();
  fromUuidImpl = async (uuid) => {
    if (uuid === "Actor.old") await gate.promise;
    if (uuid === "Actor.gone") throw new Error("Document load failed");
    return npc(uuid, uuid);
  };
  const old = app.reskinFromUuid("Actor.old");
  await tick();
  await app._test_onReskinDrop({ dataTransfer: { getData: () => '{"type":"Actor","uuid":"Actor.new"}' } });
  gate.resolve();
  await old;
  assert.equal(app._test_reskinSource.uuid, "Actor.new");
  assert.equal(app._test_reskinData.name, "Actor.new");
  notices.length = 0;
  await app.reskinFromUuid("Actor.gone");
  assert.equal(app._test_reskinSource.uuid, "Actor.new");
  assert.equal(app._test_reskinData.name, "Actor.new");
  assert.equal(notices[0].message, "SIMPLYSF2E.Generator.ReskinSourceGone");
}

// A creature preview (including a blocked repair draft) stays in its own mode.
{
  const app = makeApp();
  app._test_concept = memberConcept("Dock Guard");
  app._test_resolved = { abilities: [], spells: [], feats: [], equipment: [], loot: [] };
  app._test_manifest = { mode: "monster", complete: true };
  app._test_previewMeta = { mode: "monster" };
  assert.equal(app._test_creaturePreviewActive(), true);
  app._test_input.mode = "npc";
  assert.equal(app._test_creaturePreviewActive(), false);
  const actorCount = createdWith.length;
  await App.DEFAULT_OPTIONS.actions.createActor.call(app);
  assert.equal(createdWith.length, actorCount);
  app._test_input.mode = "monster";
  assert.equal(app._test_creaturePreviewActive(), true);
  assert.equal(app._test_concept.name, "Dock Guard");
}

// --- Row 4: member-count loot fits resolve in order, the last matches the final count ---
{
  const app = makeApp();
  const member = { count: 1, xpEach: 10, treasureGroupBudget: 90, treasureBudgetEach: 90, treasureEach: 90, resolved: { loot: [{ target: 90 }] } };
  app._test_encounter = { members: [member], spent: 10, budget: 100 };
  const pending = [];
  const apply = (loot, target) => {
    const d = deferred();
    pending.push({ target, resolve: () => d.resolve([{ target }]) });
    return d.promise;
  };
  treasureCalls = [apply, apply];
  const first = app._test_stepMemberCount(0, 1);    // count 2
  const second = app._test_stepMemberCount(0, 1);   // count 3
  assert.equal(member.count, 1, "the count and its fitted loot change together");
  // Resolve the newest pending fit first each round, so an unserialised pair lands out of order.
  let done = false;
  const both = Promise.all([first, second]).then(() => { done = true; });
  for (let guard = 0; guard < 20 && !done; guard += 1) {
    await tick();
    while (pending.length) pending.pop().resolve();
  }
  await both;
  assert.equal(member.treasureBudgetEach, 30, "per-copy budget follows the final count (90 / 3)");
  assert.equal(member.count, 3, "both clicks reach the final count");
  assert.equal(member.resolved.loot[0].target, 30, "the loot is fitted to the final count");
  assert.equal(member.treasureEach, 30, "treasureEach matches the loot");
  assert.equal(app._test_encounter.treasureSpent, 90);
}

{
  const app = makeApp();
  const base = memberConcept("Captain");
  const member = { count: 2, xpEach: 40, role: "boss", concept: base };
  app._test_encounter = { members: [member], partyLevel: 1, partySize: 4, spent: 80, budget: 80 };
  const select = { dataset: { memberAdjustment: "0" }, value: "elite" };
  await app._test_setMemberAdjustment(select);
  assert.equal(member.concept.level, 1, "the base creature level is never rewritten");
  assert.equal(member.concept.adjustment, "elite", "creation reads the same concept as the preview");
  assert.equal(app._test_encounter.spent, 120);
  assert.equal(app._test_buildEncounterPreviewContext().threat, "SIMPLYSF2E.Threat.Severe");
  select.value = "weak";
  await app._test_setMemberAdjustment(select);
  assert.equal(app._test_buildEncounterPreviewContext().members[0].level, -1, "weak level 1 drops by two under the native rules");
  assert.equal(app._test_encounter.spent, 40);
  select.value = "";
  await app._test_setMemberAdjustment(select);
  assert.equal(app._test_encounter.spent, 80, "switching back restores the base XP without stacking");
}

// --- Row 5: all counts 0 -> no folder, a notice, not busy ---
{
  const app = makeApp();
  app._test_encounter = {
    name: "Empty", members: [{ count: 0, role: "minion", concept: memberConcept("A") }, { count: 0, role: "minion", concept: memberConcept("B") }], spent: 0, budget: 100
  };
  folders.length = 0;
  notices.length = 0;
  await app._test_createEncounterActors();
  assert.equal(folders.length, 0, "no empty folder is created");
  assert.equal(notices.length, 1);
  assert.equal(notices[0].message, "SIMPLYSF2E.Generator.NoMembers");
  assert.equal(app._test_busy, false);
  assert.equal(app._test_buildEncounterPreviewContext().allSkipped, true, "the template disables Create All");
  app._test_encounter.members[0].count = 1;
  assert.equal(app._test_buildEncounterPreviewContext().allSkipped, false);
}

// --- Row 6: a throw while the progress bar is set up must not leave the window busy ---
{
  const app = makeApp();
  app._test_reskinSource = { uuid: "Actor.src", name: "Source", level: 3 };
  app._test_input.mode = "reskin";
  app._test_input.prompt = "a theme";
  beginFails = 1;
  await app._test_generateReskin();
  assert.equal(app._test_busy, false, "busy is reset after a setup failure");
  assert.equal(beginFails, 0);
}

// --- Row 2: an AI name reaches the notification as an escaped format value ---
{
  const app = makeApp();
  const evil = "<b>x</b>";
  const feats = [{ name: evil, candidate: featRef("qd") }];
  app._test_concept = {
    name: "N", level: 5, traits: [], spellcasting: null, focusSpells: [], feats, specialAbilities: [],
    equipment: [], loot: []
  };
  app._test_resolved = {
    spells: [], feats: [{ name: evil, entry: featRef("qd") }], abilities: [], focusSpells: [], equipment: [], loot: [], skippedGear: []
  };
  notices.length = 0;
  await App.DEFAULT_OPTIONS.actions.rerollPick.call(app, null, { dataset: { kind: "feat", index: "0" } });
  const notice = notices.find((n) => /RerollPick/.test(n.message));
  assert.ok(notice, "the reroll notice fired");
  assert.deepEqual(JSON.parse(JSON.stringify(notice.options)), { localize: true, format: { name: evil }, escape: true },
    "the AI name travels as an escaped format value, not pre-formatted into the message");
  assert.ok(!notice.message.includes(evil), "the raw name is not in the message string");
}

// --- Epoch: a manual create that finishes during a reskin load keeps its created card ---
{
  const app = makeApp();
  const gate = deferred();
  let calls = 0;
  fromUuidImpl = async () => {
    calls += 1;
    if (calls === 1) await gate.promise;
    return npc("Actor.src");
  };
  const load = app._test_loadReskinActor(npc("Actor.src"));
  await tick();
  app._test_concept = { name: "Made", level: 1, traits: [], feats: [], specialAbilities: [], equipment: [], loot: [] };
  app._test_resolved = { spells: [], feats: [], abilities: [], focusSpells: [], equipment: [], loot: [], skippedGear: [] };
  app._test_manifest = { complete: true };
  await App._test_onCreateActor.call(app);   // a whole manual create, started and finished during the load
  assert.equal(app._test_created?.name, "Made", `the create produced its card (${app._test_error})`);
  gate.resolve();
  await load;
  assert.equal(app._test_created?.name, "Made", "the late load leaves the created card alone");
}

// --- Create All waits for a queued +/- fit and embeds loot fitted to the final count ---
{
  const app = makeApp();
  const member = {
    count: 1, xpEach: 10, treasureGroupBudget: 90, treasureBudgetEach: 90, treasureEach: 90,
    concept: { name: "Grunt" }, manifest: {}, resolved: { loot: [{ target: 90 }] }
  };
  app._test_encounter = { name: "Fight", members: [member], spent: 10, budget: 100 };
  const fit = deferred();
  treasureCalls = [(loot, target) => fit.promise.then(() => [{ target }])];
  createdWith.length = 0;
  const step = app._test_stepMemberCount(0, 1);   // count 2, fit still in flight
  const create = app._test_createEncounterActors();
  const lateStep = app._test_stepMemberCount(0, 1);
  await tick();
  assert.equal(app._test_busy, true, "Create All locks the roster before awaiting pending edits");
  assert.equal(createdWith.length, 0, "no actor is built while the fit is pending");
  fit.resolve();
  await step;
  await lateStep;
  await create;
  assert.equal(createdWith.length, 2);
  assert.ok(createdWith.every((c) => c.loot[0].target === 45), "both actors carry loot fitted to the final count (90 / 2)");
}

// --- Every notification that carries an AI/actor name escapes it (all sites, not just reroll) ---
{
  // Comments and string/template bodies are blanked (same length, so offsets map back to the raw
  // source). Only a bare "SIMPLYSF2E.<key>" literal keeps its body. Name detection uses the raw text,
  // so a name hidden in a comment still selects its call, and the options must be live code.
  const scrubbed = scrubLiterals(source);
  const calls = [];
  for (const match of scrubbed.matchAll(/ui\.notifications\.(?:info|warn|error)\(/g)) {
    const open = match.index + match[0].length;
    let depth = 1;
    let close = open;
    for (; close < scrubbed.length && depth > 0; close += 1) {
      if (scrubbed[close] === "(") depth += 1;
      else if (scrubbed[close] === ")") depth -= 1;
    }
    calls.push({ code: scrubbed.slice(open, close - 1), raw: source.slice(open, close - 1) });
  }
  const named = calls.filter(({ raw }) => /\b(?:actor|folder)\.name\b|\bcurrentName\b/.test(raw));
  assert.ok(named.length >= 9, `found the name-carrying notification sites (${named.length})`);
  for (const { code, raw } of named) {
    const first = topLevelFirstArg(code);
    assert.ok(/^\s*(['"])SIMPLYSF2E\.[\w.]+\1\s*$/.test(first), `first argument is a bare key: ${raw}`);
    assert.ok(/localize:\s*true/.test(code) && /format:\s*\{/.test(code) && /escape:\s*true/.test(code),
      `escaped options object in live code: ${raw}`);
    assert.ok(!/game\.i18n\.format/.test(code) && !code.includes("`"), `no pre-formatted string or template literal: ${raw}`);
  }
}
// Runtime: a manual create with a hostile name reaches the notice as an escaped format value.
{
  const app = makeApp();
  app._test_concept = { name: "<i>x</i>", level: 1, traits: [], feats: [], specialAbilities: [], equipment: [], loot: [] };
  app._test_resolved = { spells: [], feats: [], abilities: [], focusSpells: [], equipment: [], loot: [], skippedGear: [] };
  app._test_manifest = { complete: true };
  notices.length = 0;
  await App._test_onCreateActor.call(app);
  const made = notices.find((n) => n.message === "SIMPLYSF2E.Generator.Created");
  assert.deepEqual(JSON.parse(JSON.stringify(made?.options)), { localize: true, format: { name: "<i>x</i>" }, escape: true });
}

// Start a fresh Generator on game night with no AI transport. Exercise the
// actual save/open/create/place actions and the production compendium resolver.
{
  const actions = App.DEFAULT_OPTIONS.actions;
  const storage = new Map();
  context.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value)
  };
  context.game.user = { id: "gm", isGM: true };
  context.game.world = { id: "station" };
  context.game.settings = { get: () => ({}) };
  context.game.packs = new Map();
  globalThis.game = context.game;
  context.foundry = { utils: { randomID: () => "patrol" }, applications: {
    api: { DialogV2: { prompt: async () => "Dock Patrol" } }
  } };
  const prep = makeApp();
  prep._test_input.mode = "encounter";
  const members = [];
  for (const [role, name, count] of [["boss", "Sergeant", 1], ["minion", "Guard", 2]]) {
    const concept = memberConcept(name);
    concept.adjustment = role === "boss" ? "weak" : null;
    const resolved = await resolveConcept(concept, { exactContent: true });
    members.push({ role, concept, resolved, count, treasureGroupBudget: 0 });
  }
  prep._test_encounter = { name: "Patrol", partyLevel: 1, partySize: 4, budget: 80, members };
  await actions.saveEncounterDraft.call(prep);
  const key = encounterDrafts.encounterDraftStoreKey("station", "gm");
  assert.equal(monsterDrafts.readMonsterDrafts(context.localStorage, key)[0].name, "Dock Patrol");

  const play = makeApp();
  play._test_input.mode = "encounter";
  play._test_input.level = 2;
  play._test_input.partySize = 3;
  const target = { dataset: { draftKind: "encounter", draftId: "patrol" } };
  const saved = storage.get(key);
  const stale = JSON.parse(saved);
  stale.drafts[0].members[1].creature.picks = "unavailable saved picks";
  storage.set(key, JSON.stringify(stale));
  await actions.openEncounterDraft.call(play, null, target);
  assert.equal(play._test_encounter, null, "an unavailable second member never opens a partial roster");
  assert.equal(notices.at(-1).options.format.name, "Guard");
  assert.equal(storage.get(key), JSON.stringify(stale), "a failed reopen keeps the saved roster");
  storage.set(key, saved);
  await actions.openEncounterDraft.call(play, null, target);
  assert.equal(play._test_encounter.name, "Dock Patrol");
  assert.equal(play._test_encounter.spent, 100);
  assert.deepEqual([play._test_input.level, play._test_input.partySize], [1, 4]);
  assert.deepEqual(Array.from(play._test_encounter.members, (m) => [m.count, m.concept.adjustment]), [[1, "weak"], [2, null]]);
  createdWith.length = 0;
  play._test_input.mode = "monster";
  await actions.createActor.call(play);
  assert.equal(createdWith.length, 0, "a hidden encounter cannot be created");
  play._test_input.mode = "encounter";
  await actions.createActor.call(play, null, { isConnected: false });
  assert.equal(createdWith.length, 0, "a detached button cannot create the newly visible preview");
  await actions.createActor.call(play);
  assert.deepEqual(createdWith.map((actor) => actor.name), ["Sergeant", "Guard", "Guard"]);
  assert.equal(createdWith[0].adjustment, "weak");

  const token = (actorId) => ({
    x: 100, y: 100, elevation: 0, getSize: () => ({ width: 50, height: 50 }),
    getSnappedPosition: (position) => position, toObject: () => ({ actorId })
  });
  context.game.actors = new Map(play._test_created.placementIds.map((id) => [id, { id, getTokenDocument: async () => token(id) }]));
  const placed = [];
  context.canvas = {
    ready: true, level: { id: "deck-two" }, dimensions: { size: 50, sceneRect: { x: 0, y: 0, width: 300, height: 300 } },
    tokens: { placeTokens: async ([first]) => [token(first.actorId)] },
    scene: { id: "different-map", tokens: [], createEmbeddedDocuments: async (_type, data) => { placed.push(...data); return data; } }
  };
  play.rendered = true;
  await actions.placeCreatedActors.call(play);
  assert.deepEqual(placed.map((row) => row.actorId), Array.from(play._test_created.placementIds));
  assert.equal(play._test_created.placed, true);
  assert.equal(monsterDrafts.readMonsterDrafts(context.localStorage, key).length, 1);
}
console.log("generator-app.races.test.mjs: reskin load, member steps, empty encounter, busy reset and notice escaping passed");
