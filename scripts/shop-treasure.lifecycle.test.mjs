// Shop and Treasure create/rollback, progress-start and notification boundaries.
// Same vm-module stubbing as itemforge-app.lifecycle.test.mjs; unlisted imports are no-ops.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import vm from "node:vm";
import { unitPriceGp as realUnitPriceGp } from "./compendium.mjs";
import { gpToCredits as realGpToCredits } from "./currency.mjs";
import { shopStockValue as realShopStockValue, pickShopStock, withinShopRarity as realWithinShopRarity } from "./shop.mjs";
import { esc as realEsc } from "./text.mjs";
import { fitHoardToBudget, hoardLeftover, resolveIssuedPicks } from "./treasure.mjs";
import { MARKET_DOCUMENT_CONCURRENCY, runPool } from "./pool.mjs";
import { canRestockMerchant, planMerchantRestock, pendingRestock } from "./merchant-restock.mjs";

if (!vm.SourceTextModule) {
  const run = spawnSync(process.execPath, ["--experimental-vm-modules", import.meta.filename], { stdio: "inherit" });
  process.exit(run.status ?? 1);
}
const clone = (value) => JSON.parse(JSON.stringify(value));
const notices = [];
let createdName = "Merchant";
let deleteFailure = null;
let verifyFailure = null;
let beginFailure = null;
let generationCalls = 0;
let createCalls = 0;
const CANDIDATE = { id: "item-1", name: "Kit", type: "equipment", level: 1, rarity: "common", quantity: 1 };
const DOC = { name: "Kit", type: "equipment", system: { level: { value: 1 }, price: { value: { gp: 1 } } } };
let currentDoc = DOC;
let catalog = [CANDIDATE];
let selectedIds = [CANDIDATE.id];
let loadDocument = async () => currentDoc;
let hoardBudget = 680;
let lastShopItems = [];
let showEditChoice = false;
let dialogChoice = null;
let dialogContent = "";
let confirmationContent = "";
let confirmChoice = true;
let nextItemId = 0;
const ALT = { id: "alternate", ref: { packId: "sf2e.equipment", _id: "alt" }, name: "Medical <Kit>", type: "equipment", level: 1, rarity: "common" };
const ALT_DOC = { name: ALT.name, type: ALT.type, system: { level: { value: 1 }, price: { value: { sp: 500 }, per: 10 } } };
let alternateDoc = ALT_DOC;
let lastHoardItems = [];
const context = vm.createContext({
  console: { log() {}, debug() {}, warn() {}, error() {} },
  game: { i18n: { localize: (key) => key, format: (key, data) => (data ? `${key}:${JSON.stringify(data)}` : key) }, packs: { get: () => ({}) } },
  ui: { notifications: { info: (...args) => notices.push(["info", ...args]), warn: (...args) => notices.push(["warn", ...args]), error: (...args) => notices.push(["error", ...args]) } },
  CONFIG: { Item: { documentClass: class { constructor(data) { Object.assign(this, data); } } } },
  foundry: { utils: { deepClone: clone, randomID: () => `new-${++nextItemId}` }, applications: { api: { DialogV2: { confirm: async (config) => {
    confirmationContent = config.content;
    return confirmChoice;
  }, prompt: async (config) => {
    dialogContent = config.content;
    return dialogChoice;
  } } } } },
  Actor: { create: async () => {
    createCalls++;
    return {
      id: `actor-${createCalls}`, name: createdName,
      delete: async () => { if (deleteFailure) throw deleteFailure; },
      sheet: { render: async () => {} }
    };
  } }
});
class MockSpfApp {
  _elapsedUnits() { return { seconds: "s", minutes: "m" }; }
  _tokenUsage = [];
  _progress = null;
  _formatLastRunCost() { return null; }
  _buildTokenReport() { return null; }
  _recordTokens() {}
  _recordFailure(err, operation, shown) { this.recordedFailure = { err, operation, shown }; }
  _canReportBug() { return false; }
  _onAIProgress() {}
  async render() {}
  _beginProgress() {
    if (beginFailure) { const failure = beginFailure; beginFailure = null; throw failure; }
    this.abort = new AbortController(); return this.abort.signal;
  }
  _throwIfCancelled() {
    if (this.abort?.signal.aborted) throw Object.assign(new Error("cancelled"), { cancelled: true });
  }
  async _setStep() { this._throwIfCancelled(); }
  _cancelGeneration() { this.abort?.abort(); }
  _finishRun() { this.abort = null; }
}
const mocks = {
  MODULE_ID: "simplysf2e", SpfApp: MockSpfApp,
  getProviderRequestConfig: () => ({ provider: {}, connections: [], hasConfiguredApiKey: false, connectionName: "" }),
  getProviderAuthWarningKey: () => null,
  authorizeApiKeyForCurrentBaseUrl: async () => true,
  getPacksFor: () => ["sf2e.equipment"],
  getShopCandidates: async () => showEditChoice ? [...catalog, ALT] : catalog,
  getIndexEntry: async () => ALT_DOC,
  getCandidateDocument: async (pick) => pick.id === ALT.id && showEditChoice ? alternateDoc : loadDocument(pick),
  toItemData: (doc) => ({ name: doc.name, type: doc.type, system: clone(doc.system),
    _stats: { compendiumSource: doc.uuid } }),
  canRestockMerchant, planMerchantRestock, pendingRestock,
  esc: realEsc,
  withinShopRarity: realWithinShopRarity,
  unitPriceGp: realUnitPriceGp,
  gpToCredits: realGpToCredits,
  MARKET_DOCUMENT_CONCURRENCY,
  runPool,
  verifyCreatedActor: () => { if (verifyFailure) throw verifyFailure; },
  moveToGeneratedFolder: async () => {},
  SourcesConfigApp: class {},
  activeParty: () => null,
  // Shop
  generateShopConcept: async () => { generationCalls++; return { concept: {}, usage: { total: 1 } }; },
  selectShopStock: async () => ({ ids: selectedIds, usage: { total: 1 } }),
  SHOP_SIZES: { standard: 16 }, SHOP_CATEGORIES: { armor: {} }, SHOP_RARITIES: ["common"],
  SHOP_MIN_LEVEL: 0, SHOP_MAX_LEVEL: 20,
  clampShopLevel: (value, fallback) => Number(value) || fallback,
  normalizeShopConcept: () => ({ categories: ["armor"], keywords: [], name: "Merchant" }),
  shopTypesFor: () => ({ types: ["equipment"] }),
  pickShopStock,
  shopStockValue: realShopStockValue,
  shopActorData: (_concept, _level, items) => { lastShopItems = items; return { name: "Merchant", type: "npc" }; },
  // Treasure
  generateTreasureConcept: async () => { generationCalls++; return { concept: {}, usage: { total: 1 } }; },
  selectTreasureItems: async () => ({ ids: selectedIds, usage: { total: 1 } }),
  TREASURE_AMOUNTS: ["encounter"], TREASURE_PICKS: { encounter: 1 }, TREASURE_RARITIES: ["common"],
  TREASURE_MIN_LEVEL: 0, TREASURE_MAX_LEVEL: 20, TREASURE_MIN_PARTY: 1, TREASURE_MAX_PARTY: 8,
  clampTreasureLevel: (value, fallback) => Number(value) || fallback,
  clampPartySize: (value) => Number(value) || 4,
  treasureBudgetCredits: () => hoardBudget,
  creditsEach: () => 170,
  normalizeTreasureConcept: () => ({ categories: ["armor"], keywords: [] }),
  resolveIssuedPicks,
  fitHoardToBudget,
  hoardLeftover,
  splitCurrency: (credits) => credits ? [credits] : [],
  assembleCurrency: (_denomination, credits) => ({ name: "Credstick", credits }),
  treasureActorData: (_concept, _level, items) => { lastHoardItems = items; return { name: "Hoard", type: "npc" }; }
};
const names = (source) => [...source.matchAll(/import\s*\{([^}]+)\}\s*from\s*"([^"]+)"/g)];
async function load(file) {
  const source = await readFile(new URL(file, import.meta.url), "utf8");
  const module = new vm.SourceTextModule(source, { context });
  await module.link((specifier) => {
    const imports = names(source)
      .filter((match) => match[2] === specifier)
      .flatMap((match) => match[1].split(",").map((name) => name.trim()).filter(Boolean));
    return new vm.SyntheticModule(imports, function () {
      for (const name of imports) this.setExport(name, mocks[name] ?? (() => {}));
    }, { context });
  });
  await module.evaluate();
  return module.namespace;
}
const { ShopApp } = await load("./shop-app.mjs");
const { TreasureApp } = await load("./treasure-app.mjs");

function form(controls) {
  return { querySelector: (selector) => {
    const name = selector.match(/name="(\w+)"/)?.[1];
    return name in controls ? { value: controls[name] } : null;
  } };
}
function instance(App, controls) {
  const app = new App();
  app.element = form(controls);
  return app;
}
const shopControls = { prompt: "QA shop", level: "4", size: "standard", rarity: "common" };
const hoardControls = { prompt: "QA hoard", level: "4", partySize: "4", amount: "encounter", rarity: "common" };

for (const [label, App, controls, createdKey, survivorKey] of [
  ["shop", ShopApp, shopControls, "SIMPLYSF2E.Shop.Created", "SIMPLYSF2E.Shop.RollbackSurvivor"],
  ["treasure", TreasureApp, hoardControls, "SIMPLYSF2E.Treasure.Created", "SIMPLYSF2E.Treasure.RollbackSurvivor"]
]) {
  const actions = App.DEFAULT_OPTIONS.actions;
  const create = actions.createShop ?? actions.createTreasure;
  const generate = actions.generate;

  // (a) Create succeeds, verification throws, and the rollback delete fails: the
  // error names the surviving actor and the preview is cleared, so a retry cannot duplicate it.
  let app = instance(App, controls);
  await generate.call(app);
  createdName = "Survivor One";
  verifyFailure = new Error("verify failed");
  deleteFailure = new Error("delete refused");
  createCalls = 0;
  await create.call(app);
  const afterFailure = await app._prepareContext();
  assert.ok(afterFailure.error?.includes(survivorKey), `${label}: error names the survivor`);
  assert.ok(afterFailure.error?.includes("Survivor One"), `${label}: error includes the surviving actor's name`);
  assert.equal(afterFailure.preview, null, `${label}: preview is cleared when the survivor exists`);
  await create.call(app);
  assert.equal(createCalls, 1, `${label}: a retry after a surviving actor does not create a second one`);
  verifyFailure = null;
  deleteFailure = null;

  // (a2) The survivor note is its own sentence: a period is added when the failure lacks one, never doubled.
  for (const [message, lead] of [["manifest did not match", "manifest did not match. "], ["Verify failed.", "Verify failed. "]]) {
    app = instance(App, controls);
    await generate.call(app);
    createdName = "Survivor Two";
    verifyFailure = new Error(message);
    deleteFailure = new Error("delete refused");
    await create.call(app);
    const error = (await app._prepareContext()).error;
    assert.ok(error.startsWith(lead + survivorKey), `${label}: "${message}" is followed by a separate sentence (got ${error})`);
    assert.ok(!error.includes(".."), `${label}: no doubled period`);
    verifyFailure = null;
    deleteFailure = null;
    createdName = "Merchant";
  }

  // (a3) A thrown non-Error (no .message) still gets the survivor note; nothing throws.
  app = instance(App, controls);
  await generate.call(app);
  createdName = "Survivor Three";
  verifyFailure = "plain string failure";
  deleteFailure = new Error("delete refused");
  await create.call(app);
  const plain = (await app._prepareContext()).error;
  assert.ok(plain?.startsWith("plain string failure. ") && plain.includes(survivorKey), `${label}: a plain-string throw keeps the survivor note (got ${plain})`);
  assert.ok(plain.includes("Survivor Three"), `${label}: the survivor name is in the note`);
  verifyFailure = null;
  deleteFailure = null;
  createdName = "Merchant";

  // (a4) A plain-string throw with a successful rollback still shows that string as the error.
  app = instance(App, controls);
  await generate.call(app);
  verifyFailure = "plain string, clean rollback";
  deleteFailure = null;
  await create.call(app);
  const cleanPlain = (await app._prepareContext()).error;
  assert.equal(cleanPlain, "plain string, clean rollback", `${label}: the plain-string message is the error text (got ${cleanPlain})`);
  verifyFailure = null;

  // (b) Starting progress throws once: Generate is not left busy.
  app = instance(App, controls);
  beginFailure = new Error("progress setup failed");
  const before = generationCalls;
  await generate.call(app).catch(() => {});
  await generate.call(app);
  assert.equal(generationCalls, before + 1, `${label}: a failed progress start must not leave Generate stuck busy`);

  // (c) An AI name reaches the notification as an escaped format value.
  app = instance(App, controls);
  createdName = "<b>x</b>";
  await generate.call(app);
  notices.length = 0;
  await create.call(app);
  const created = notices.find(([, key]) => key === createdKey);
  assert.ok(created, `${label}: the created notice is sent`);
  assert.equal(created[2].localize, true, `${label}: key is localized`);
  assert.equal(created[2].escape, true, `${label}: AI names are escaped by the notification`);
  assert.equal(created[2].format.name, "<b>x</b>", `${label}: the raw name is a format value`);
  createdName = "Merchant";
}
// (d) Pack-priced ammo (price.per 10): the shop row and the hoard pick use the unit price.
const packAmmo = { name: "Ammo", type: "ammo", system: { level: { value: 1 }, price: { value: { sp: 5000 }, per: 10 }, quantity: 1 } };
const unpricedPer = { name: "Ammo", type: "ammo", system: { level: { value: 1 }, price: { value: { sp: 5000 } }, quantity: 1 } };
const zeroPer = { name: "Ammo", type: "ammo", system: { level: { value: 1 }, price: { value: { sp: 5000 }, per: 0 }, quantity: 1 } };
const shopPrice = async (doc) => {
  currentDoc = doc;
  const shop = instance(ShopApp, shopControls);
  await ShopApp.DEFAULT_OPTIONS.actions.generate.call(shop);
  return (await shop._prepareContext()).preview.rows[0].price;
};
assert.equal(await shopPrice(packAmmo), "500", "a 10-round pack priced 5,000 sp shows 500 credits per round");
assert.equal(await shopPrice(unpricedPer), (5000).toLocaleString(), "no per: the row price is unchanged");
assert.equal(await shopPrice(zeroPer), (5000).toLocaleString(), "per 0 counts as one: the row price is unchanged");

currentDoc = packAmmo;
hoardBudget = 4000;
const hoard = instance(TreasureApp, hoardControls);
await TreasureApp.DEFAULT_OPTIONS.actions.generate.call(hoard);
const ammoPreview = (await hoard._prepareContext()).preview;
assert.equal(ammoPreview.budget, (4000).toLocaleString(), "the hoard budget is the 4000-credit budget");
assert.equal(ammoPreview.rows[0].price, "500", "the hoard prices the ammo pick at its unit price (500 credits)");
hoardBudget = 680;
currentDoc = DOC;

function marketCatalog(count) {
  catalog = Array.from({ length: count }, (_, index) => ({
    ...CANDIDATE, id: `pick-${index}`, name: `Item ${index}`
  }));
  selectedIds = catalog.map(({ id }) => id);
}

function resetMarket() {
  catalog = [CANDIDATE];
  selectedIds = [CANDIDATE.id];
  loadDocument = async () => currentDoc;
  hoardBudget = 680;
}

await test("shop drops stock that has no price when the full document is loaded", async () => {
  marketCatalog(2);
  const [unpriced] = catalog;
  loadDocument = async (pick) => pick.id === unpriced.id
    ? { ...DOC, name: pick.name, system: { price: { value: {} } } }
    : { ...DOC, name: pick.name };
  try {
    const shop = instance(ShopApp, shopControls);
    await ShopApp.DEFAULT_OPTIONS.actions.generate.call(shop);
    const { preview } = await shop._prepareContext();
    assert.deepEqual(Array.from(preview.rows, ({ name }) => name), ["Item 1"]);
    assert.equal(preview.dropped, 1);
  } finally {
    resetMarket();
  }
});

await test("treasure looks up a missing pick once and counts it separately from unknown picks", async () => {
  marketCatalog(2);
  const [missing, available] = catalog;
  selectedIds = [missing.name, missing.id, "Unknown", available.id];
  const reads = [];
  loadDocument = async (pick) => {
    reads.push(pick.id);
    return pick.id === missing.id ? null : { ...DOC, name: pick.name };
  };
  try {
    const hoard = instance(TreasureApp, hoardControls);
    await TreasureApp.DEFAULT_OPTIONS.actions.generate.call(hoard);
    const { preview } = await hoard._prepareContext();
    assert.deepEqual(reads, [missing.id, available.id]);
    assert.deepEqual(Array.from(preview.rows, ({ name }) => name), [available.name]);
    assert.equal(preview.dropped, 2);
  } finally {
    resetMarket();
  }
});

for (const [label, App, controls] of [["shop", ShopApp, shopControls], ["treasure", TreasureApp, hoardControls]]) {
  const { generate, cancelGeneration } = App.DEFAULT_OPTIONS.actions;

  await test(`${label} loads at most four stock documents at a time and keeps result order`, async () => {
    marketCatalog(8);
    if (label === "treasure") hoardBudget = 45;
    let inFlight = 0;
    let peak = 0;
    let reads = 0;
    loadDocument = async (pick) => {
      reads++;
      peak = Math.max(peak, ++inFlight);
      await new Promise((resolve) => setTimeout(resolve, pick.id === "pick-0" ? 10 : 0));
      inFlight--;
      return { ...DOC, name: pick.name };
    };
    try {
      const app = instance(App, controls);
      await generate.call(app);
      const { preview } = await app._prepareContext();
      assert.equal(reads, 8);
      assert.equal(peak, 4);
      const expected = label === "treasure" ? catalog.slice(0, 4) : catalog;
      assert.deepEqual(Array.from(preview.rows, ({ name }) => name), expected.map(({ name }) => name));
      if (label === "treasure") assert.equal(preview.leftover, "5");
    } finally {
      resetMarket();
    }
  });

  await test(`${label} stops scheduling document reads after cancellation`, async () => {
    const app = instance(App, controls);
    await generate.call(app);
    const { preview: previous } = await app._prepareContext();
    assert.ok(previous, "the first run produced a preview");
    marketCatalog(8);
    let reads = 0;
    const firstRead = Promise.withResolvers();
    const pendingReads = Promise.withResolvers();
    loadDocument = async () => {
      reads++;
      firstRead.resolve();
      await pendingReads.promise;
      return DOC;
    };
    try {
      const run = generate.call(app);
      await Promise.race([firstRead.promise, run]);
      const started = reads;
      cancelGeneration.call(app);
      pendingReads.resolve();
      await run;
      assert.ok(started >= 1 && started < catalog.length);
      assert.equal(reads, started, "queued documents were never opened");
      assert.equal(app.recordedFailure?.err.cancelled, true);
      assert.deepEqual((await app._prepareContext()).preview, previous);
    } finally {
      pendingReads.resolve();
      resetMarket();
    }
  });
}

// A pending edit makes no AI call and keeps the quantity and price in the exact embedded copy.
{
  const actions = ShopApp.DEFAULT_OPTIONS.actions;
  const app = instance(ShopApp, shopControls);
  currentDoc = { ...DOC, system: { level: { value: 1 }, price: { value: { sp: 15 } } } };
  await actions.generate.call(app);
  const before = generationCalls;
  showEditChoice = true;
  dialogChoice = { quantity: 7, pick: ALT };
  await actions.editStock.call(app, null, { dataset: { key: CANDIDATE.id } });
  assert.equal(generationCalls, before);
  const edited = (await app._prepareContext()).preview;
  assert.equal(edited.rows[0].name, ALT.name);
  assert.equal(edited.rows[0].price, "50");
  assert.equal(edited.rows[0].quantity, 7);
  assert.equal(edited.total, "350");
  assert.ok(dialogContent.includes("Medical &lt;Kit&gt;") && dialogContent.includes("sf2e.equipment"));

  await actions.removeStock.call(app, null, { dataset: { key: ALT.id } });
  assert.equal((await app._prepareContext()).preview.canUndoRemove, true);
  assert.equal((await app._prepareContext()).preview.hasStock, false);
  await actions.undoRemove.call(app);
  assert.equal((await app._prepareContext()).preview.rows[0].quantity, 7);
  await actions.createShop.call(app);
  assert.equal(lastShopItems[0].system.quantity, 7);
  assert.equal(lastShopItems[0].name, ALT.name);
  assert.equal(realUnitPriceGp(lastShopItems[0]), 5);

  showEditChoice = false;
  await actions.generate.call(app);
  showEditChoice = true;
  alternateDoc = { ...ALT_DOC, system: { level: { value: 12 }, price: { value: { sp: 15 } } } };
  dialogChoice = { quantity: 7, pick: ALT };
  await actions.editStock.call(app, null, { dataset: { key: CANDIDATE.id } });
  assert.equal((await app._prepareContext()).preview.rows[0].name, DOC.name, "stale catalog does not replace stock");
  dialogChoice = { quantity: 0, pick: null };
  await actions.editStock.call(app, null, { dataset: { key: CANDIDATE.id } });
  assert.equal((await app._prepareContext()).preview.rows[0].quantity, 1);
  dialogChoice = null;
  await actions.editStock.call(app, null, { dataset: { key: CANDIDATE.id } });
  assert.equal((await app._prepareContext()).preview.rows[0].name, DOC.name);
  showEditChoice = false;
}

// Undo runs through both the preview and the real creation handler.
{
  const actions = TreasureApp.DEFAULT_OPTIONS.actions;
  const app = instance(TreasureApp, hoardControls);
  currentDoc = packAmmo;
  hoardBudget = 680;
  await actions.generate.call(app);
  const before = (await app._prepareContext()).preview;
  assert.equal(before.leftover, "180");
  await actions.removeItem.call(app, null, { dataset: { key: CANDIDATE.id } });
  const removed = (await app._prepareContext()).preview;
  assert.equal(removed.leftover, "680");
  assert.equal(removed.canUndoRemove, true);
  beginFailure = new Error("preview preserved");
  await actions.generate.call(app);
  assert.equal((await app._prepareContext()).preview.canUndoRemove, true, "failed generation keeps undo");
  await actions.undoRemove.call(app);
  const restored = (await app._prepareContext()).preview;
  assert.equal(restored.canUndoRemove, false);
  assert.equal(restored.rows[0].key, before.rows[0].key);
  assert.equal(restored.budget, before.budget);
  assert.equal(restored.leftover, before.leftover);
  await actions.createTreasure.call(app);
  assert.equal(lastHoardItems[0].system.quantity, 1, "the restored item keeps its quantity");
  assert.equal(lastHoardItems[1].credits, 180);

  await actions.generate.call(app);
  await actions.removeItem.call(app, null, { dataset: { key: CANDIDATE.id } });
  await actions.generate.call(app);
  assert.equal((await app._prepareContext()).preview.canUndoRemove, false, "new successful generation clears undo");
}
console.log("shop-treasure.lifecycle.test.mjs: survivor report, progress-start recovery, escaped names and unit pricing passed");

// Exercise the actual Shop action after a committed create whose response is lost.
{
  const existingSource = "Compendium.sf2e.equipment.Item.kit";
  const extraSource = "Compendium.sf2e.equipment.Item.serum";
  const existing = {
    id: "item-at-custom-price", name: "Kit", type: "equipment",
    system: { quantity: 2, price: { value: { gp: 9 } } },
    _source: { _stats: { compendiumSource: existingSource }, system: { price: { value: { gp: 9 } } } },
    isStackableWith: (draft) => draft.system.price.value.gp === 9
  };
  let additions = 0;
  const merchant = {
    id: "merchant", name: "Vex’s <Merchant>", type: "loot", system: { lootSheetType: "Merchant" },
    canUserModify: () => true, items: new Map([[existing.id, existing]]),
    async createEmbeddedDocuments(type, rows, options) {
      assert.equal(type, "Item");
      assert.equal(options.keepId, true);
      additions += rows.length;
      for (const row of rows) this.items.set(row._id, { ...row, id: row._id });
      throw new Error("connection lost after create");
    },
  };
  context.game.user = { isGM: true };
  context.game.actors = Object.assign([merchant], { get: (id) => id === merchant.id ? merchant : undefined });
  const extra = { id: "item-2", name: "Serum", type: "equipment", level: 1, rarity: "common" };
  catalog = [CANDIDATE, extra];
  selectedIds = catalog.map((row) => row.id);
  loadDocument = async (pick) => pick.id === CANDIDATE.id
    ? { ...DOC, uuid: existingSource } : { ...DOC, name: extra.name, uuid: extraSource };
  dialogChoice = merchant;

  const app = instance(ShopApp, shopControls);
  app.rendered = true;
  const actions = ShopApp.DEFAULT_OPTIONS.actions;
  await actions.generate.call(app);
  assert.equal((await app._prepareContext()).preview.canRestock, true);
  confirmChoice = false;
  await actions.restockMerchant.call(app);
  assert.equal(merchant.items.size, 1);
  assert.match(confirmationContent, /RestockExistingPrice/);
  assert.match(confirmationContent, /RestockAddition/);
  assert.match(confirmationContent, /&lt;Merchant&gt;/);

  confirmChoice = true;
  await actions.restockMerchant.call(app);
  assert.equal(additions, 2);
  assert.equal((await app._prepareContext()).restockPending, true);
  await actions.restockMerchant.call(app);
  assert.equal(additions, 2, "resuming does not duplicate a previously written item");
  assert.equal(existing.system.quantity, 2);
  assert.equal(existing.system.price.value.gp, 9);
  const batch = [...merchant.items.values()].find((item) => item.id !== existing.id && item.name === "Kit");
  assert.equal(batch.system.quantity, 1);
  assert.equal(batch.system.price.value.gp, 9);
  assert.equal((await app._prepareContext()).preview, null);
}
