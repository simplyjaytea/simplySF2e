import {
  MODULE_ID, getProviderAuthWarningKey, getProviderRequestConfig,
  authorizeApiKeyForCurrentBaseUrl
} from "./settings.mjs";
import { generateShopConcept, selectShopStock } from "./ai.mjs";
import { getShopCandidates, getCandidateDocument, getIndexEntry, getPacksFor, toItemData, unitPriceGp, describeMissingSources } from "./compendium.mjs";
import {
  SHOP_SIZES, SHOP_CATEGORIES, SHOP_RARITIES, SHOP_MIN_LEVEL, SHOP_MAX_LEVEL,
  clampShopLevel, normalizeShopConcept, shopTypesFor, pickShopStock, shopStockValue, shopActorData, withinShopRarity
} from "./shop.mjs";
import { verifyCreatedActor } from "./post-create.mjs";
import { moveToGeneratedFolder } from "./folders.mjs";
import { SourcesConfigApp } from "./sources-app.mjs";
import { gpToCredits } from "./currency.mjs";
import { MARKET_DOCUMENT_CONCURRENCY, runPool } from "./pool.mjs";
import { SpfApp, baseUrlCredentialWarning, bindPromptErrorClear } from "./app-base.mjs";
import { CONSOLE_HEIGHT, windowPartsConfig } from "./window-parts.mjs";
import { progressView } from "./progress.mjs";
import { jevKeySource } from "./jev.mjs";
import { esc } from "./text.mjs";
import { canRestockMerchant, planMerchantRestock, pendingRestock } from "./merchant-restock.mjs";

const restocking = new Set();

function canStackRestock(item, data) {
  const source = foundry.utils.deepClone(data);
  // SF2e compares prices when stacking. Use the existing price on the
  // temporary comparison item so the actual merchant keeps their override.
  source.system.price = foundry.utils.deepClone(item._source?.system?.price ?? item.system.price);
  const candidate = new CONFIG.Item.documentClass(source);
  return item.isStackableWith?.(candidate) === true;
}

const MAX_STOCK_QUANTITY = 999;

const TYPE_LABELS = {
  weapon: "SIMPLYSF2E.Shop.TypeWeapon",
  ammo: "SIMPLYSF2E.Shop.TypeAmmo",
  armor: "SIMPLYSF2E.Shop.TypeArmor",
  shield: "SIMPLYSF2E.Shop.TypeShield",
  equipment: "SIMPLYSF2E.Shop.TypeGear",
  backpack: "SIMPLYSF2E.Shop.TypeGear",
  consumable: "SIMPLYSF2E.Shop.TypeConsumable"
};

/**
 * Shop generator: describe a shop, the AI names it and picks its stock by ID
 * from real equipment-pack items of the shop's level, and Create makes a
 * native loot actor in Merchant mode holding exact compendium clones.
 */
export class ShopApp extends SpfApp {
  static DEFAULT_OPTIONS = {
    id: "simplysf2e-shop",
    tag: "form",
    classes: ["simplysf2e"],
    window: {
      title: "SIMPLYSF2E.Shop.Title",
      icon: "fa-solid fa-store",
      resizable: true
    },
    position: { width: 720, height: CONSOLE_HEIGHT },
    actions: {
      generate: ShopApp.#onGenerate,
      createShop: ShopApp.#onCreateShop,
      restockMerchant: ShopApp.#onRestockMerchant,
      discard: ShopApp.#onDiscard,
      removeStock: ShopApp.#onRemoveStock,
      editStock: ShopApp.#onEditStock,
      undoRemove: ShopApp.#onUndoRemove,
      authorizeApiKey: ShopApp.#onAuthorizeApiKey,
      configureProvider: ShopApp.#onConfigureProvider,
      configureSources: ShopApp.#onConfigureSources,
      testProvider: ShopApp.#onTestProvider,
      cancelGeneration: ShopApp.#onCancelGeneration,
      levelUp: ShopApp.#onLevelUp,
      levelDown: ShopApp.#onLevelDown,
      copyBugReport: ShopApp.#onCopyBugReport
    }
  };

  static WINDOW_ID = "shop";

  /** status, brief and result (window-parts.mjs); the body element that holds them scrolls. */
  static PARTS = windowPartsConfig("shop", MODULE_ID);

  #input = { prompt: "", level: 3, size: "standard", rarity: "common" };
  #busy = false;
  /** Inline prompt validation (D5): set when a generate is refused for an empty prompt. */
  #promptError = false;
  #error = null;
  #readinessOpen = false;
  /** Normalized shop concept of the current preview. */
  #concept = null;
  /** Stock rows: {key, name, type, level, rarity, credits, quantity, itemData}. */
  #stock = [];
  #removed = null;
  #stockRarity = null;
  #editing = false;
  #restock = null;
  /** Shop level the stock was picked at (the form may change after). */
  #level = null;
  /** Picks dropped because they were not offered, were unavailable, or had no price. */
  #dropped = 0;

  _onPartRendered(partId, element) {
    super._onPartRendered?.(partId, element);
    if (partId === "brief") bindPromptErrorClear(element, () => { this.#promptError = false; });
    if (partId !== "status") return;
    element.querySelector("details[data-readiness]")?.addEventListener("toggle", (event) => {
      this.#readinessOpen = event.currentTarget.open;
    });
  }

  #costProfileContext() {
    const strip = this._costProfileStrip?.();
    if (!strip) {
      return {
        costProfiles: [
          { id: "cheap", label: "Cheap", active: false },
          { id: "standard", label: "Standard", active: true },
          { id: "quality", label: "Quality", active: false }
        ],
        costProfileDetail: ""
      };
    }
    return { costProfiles: strip.choices, costProfileDetail: strip.detail };
  }

  #quoteNext(quote, showing) {
    if (!quote || !showing) return quote;
    return { ...quote, next: true };
  }

  async _prepareContext() {
    const equipmentPacks = getPacksFor("equipment");
    const authState = getProviderRequestConfig();
    const authWarningKey = getProviderAuthWarningKey(authState);
    return {
      input: this.#input,
      busy: this.#busy,
      promptError: this.#promptError && !this.#input.prompt.trim(),
      restockPending: Boolean(this.#restock),
      canCancel: this._canCancel,
      lastRunCost: this._formatLastRunCost(),
      error: this.#error,
      canReportBug: this._canReportBug(this.#error),
      progress: progressView(this._progress, this._elapsedUnits()),
      apiKeyWarning: authWarningKey ? game.i18n.localize(authWarningKey) : null,
      baseUrlCredentialWarning: baseUrlCredentialWarning(authState),
      providerBaseUrl: authState.baseUrl,
      provider: authState.provider,
      connectionName: authState.connectionName,
      connections: authState.connections ?? [],
      canSwitchConnection: (authState.connections?.length ?? 0) > 1,
      providerTestStatus: this._providerTestStatus,
      providerReady: !authWarningKey,
      sourcesReady: equipmentPacks.length > 0,
      sourcePackCount: equipmentPacks.length,
      sourceMissing: equipmentPacks.length ? "" : describeMissingSources(["equipment"]),
      jevSource: jevKeySource(),
      readinessOpen: this.#readinessOpen,
      canAuthorizeApiKey: Boolean(
        authState.baseUrl && authState.hasConfiguredApiKey && !authState.apiKeyIsBound && !authState.apiKeyInsecure
      ),
      model: authState.model,
      ...this.#costProfileContext(),
      runQuote: this.#quoteNext(this._modeQuote?.("shop") ?? null, Boolean(this.#concept)),
      minLevel: SHOP_MIN_LEVEL,
      maxLevel: SHOP_MAX_LEVEL,
      sizes: Object.entries(SHOP_SIZES).map(([value, count]) => ({
        value, count, label: `SIMPLYSF2E.Shop.Size${value[0].toUpperCase()}${value.slice(1)}`
      })),
      rarities: SHOP_RARITIES.map((value) => ({
        value, label: `SIMPLYSF2E.Rarity.${value[0].toUpperCase()}${value.slice(1)}`
      })),
      preview: this.#buildPreviewContext(),
      tokenReport: this._buildTokenReport(),
      showEmptyState: !this.#busy && !this.#error && !this.#concept
    };
  }

  #buildPreviewContext() {
    if (!this.#concept) return null;
    const concept = this.#concept;
    const rows = this.#stock.map((row) => ({
      key: row.key,
      name: row.name,
      typeLabel: TYPE_LABELS[row.type] ?? "SIMPLYSF2E.Shop.TypeGear",
      level: row.level,
      rarity: row.rarity !== "common" ? row.rarity : null,
      price: `${row.credits.toLocaleString()}`,
      quantity: row.quantity
    }));
    return {
      concept,
      level: this.#level,
      categories: concept.categories.map((slug) => `SIMPLYSF2E.Shop.Category${slug[0].toUpperCase()}${slug.slice(1)}`),
      rows,
      hasStock: rows.length > 0,
      count: rows.length,
      total: shopStockValue(this.#stock).toLocaleString(),
      dropped: this.#dropped,
      canUndoRemove: Boolean(this.#removed),
      canRestock: Boolean(this.#restock) || Array.from(game.actors ?? [])
        .some((actor) => canRestockMerchant(actor, game.user))
    };
  }

  #readForm() {
    const form = this.element;
    if (!form) return;
    const prompt = form.querySelector('[name="prompt"]')?.value ?? this.#input.prompt;
    const level = clampShopLevel(form.querySelector('[name="level"]')?.value ?? this.#input.level, this.#input.level);
    const rawSize = form.querySelector('[name="size"]')?.value ?? this.#input.size;
    const size = Object.hasOwn(SHOP_SIZES, rawSize) ? rawSize : "standard";
    const rawRarity = form.querySelector('[name="rarity"]')?.value ?? this.#input.rarity;
    const rarity = SHOP_RARITIES.includes(rawRarity) ? rawRarity : "common";
    this.#input = { prompt, level, size, rarity };
  }

  _preserveForm() {
    this.#readForm();
  }

  static #onLevelUp() {
    this.#stepLevel(1);
  }

  static #onLevelDown() {
    this.#stepLevel(-1);
  }

  #stepLevel(delta) {
    const input = this.element.querySelector('input[name="level"]');
    if (!input) return;
    const current = Number.parseInt(input.value, 10);
    input.value = clampShopLevel((Number.isNaN(current) ? this.#input.level : current) + delta, this.#input.level);
  }

  static async #onAuthorizeApiKey(_event, target) {
    this.#readForm();
    const authorized = await authorizeApiKeyForCurrentBaseUrl(target.dataset.baseUrl);
    if (authorized) {
      ui.notifications.info(game.i18n.localize("SIMPLYSF2E.Generator.ApiKeyAuthorized"));
    } else {
      ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.Generator.ApiKeyAuthorizationFailed"));
    }
    await this.render({ parts: ["status"] });   // only the strip shows the key state
  }

  static #onConfigureProvider() {
    this.#readForm();
    this._openProviderSetup();
  }

  static #onConfigureSources() {
    this.#readForm();
    SourcesConfigApp.open();
  }

  static async #onTestProvider(_event, target) {
    await this._testProvider(target);
  }

  static #onCancelGeneration() {
    this._cancelGeneration();
  }

  static async #onGenerate() {
    if (this.#busy || this.#restock) return;
    this.#readForm();
    if (!this.#input.prompt.trim()) {
      this.#promptError = true;
      await this.render({ parts: ["brief"] });
      this.element?.querySelector?.('[name="prompt"]')?.focus?.();
      return;
    }
    this.#promptError = false;
    if (!getPacksFor("equipment").some((packId) => game.packs?.get(packId))) {
      ui.notifications.error(game.i18n.localize("SIMPLYSF2E.Shop.NoEquipmentPack"));
      return;
    }
    this.#busy = true;
    this.#error = null;
    // Keep the previous preview (and its token report) on screen until this run
    // produces a replacement: the preview fields are only assigned at the very end
    // of a successful run, and a failed or cancelled run puts the old usage back.
    const previousUsage = this._tokenUsage;
    this._tokenUsage = [];
    let succeeded = false;
    const { prompt, level, size, rarity } = this.#input;
    const count = SHOP_SIZES[size];
    let signal = null;
    try {
      signal = this._beginProgress([
        ["shopConcept", game.i18n.localize("SIMPLYSF2E.Shop.ProgressConcept")],
        ["candidates", game.i18n.localize("SIMPLYSF2E.Shop.ProgressCandidates")],
        ["stock", game.i18n.localize("SIMPLYSF2E.Shop.ProgressStock")],
        ["prices", game.i18n.localize("SIMPLYSF2E.Shop.ProgressPrices")]
      ]);
      // 1. Flavor and search terms only.
      await this._setStep("shopConcept");
      const { concept: raw, usage } = await generateShopConcept({
        prompt, level, categories: Object.keys(SHOP_CATEGORIES),
        onProgress: (p) => this._onAIProgress(p), signal
      });
      this._recordTokens(game.i18n.localize("SIMPLYSF2E.Shop.ProgressConcept"), usage);
      const concept = normalizeShopConcept(raw);

      // 2. Real catalog: the shop's types, level or lower, rarity cap.
      await this._setStep("candidates");
      const { types } = shopTypesFor(concept.categories);
      const candidates = await getShopCandidates(level, concept.keywords, { types, maxRarity: rarity });
      if (!candidates.length) throw new Error(game.i18n.localize("SIMPLYSF2E.Shop.NoCandidates"));

      // 3. The AI picks IDs; only issued ones survive.
      await this._setStep("stock");
      const { ids, usage: stockUsage } = await selectShopStock({
        concept, candidates, count, gmPrompt: prompt,
        onProgress: (p) => this._onAIProgress(p), signal
      });
      this._recordTokens(game.i18n.localize("SIMPLYSF2E.Shop.ProgressStock"), stockUsage);
      const { stock, unknown } = pickShopStock(ids, candidates, count);
      for (const id of unknown) console.warn(`${MODULE_ID} | shop pick "${id}" was not on the offered list; dropped`);

      // 4. Exact documents: price and item data come from the compendium.
      await this._setStep("prices");
      const docs = await runPool(stock.length, MARKET_DOCUMENT_CONCURRENCY, (i) => {
        this._throwIfCancelled();
        return getCandidateDocument(stock[i]);
      });
      this._throwIfCancelled();
      const rows = [];
      for (const [i, pick] of stock.entries()) {
        const doc = docs[i];
        if (!doc) {
          console.warn(`${MODULE_ID} | shop pick "${pick.name}" did not resolve; dropped`);
          continue;
        }
        const credits = gpToCredits(unitPriceGp(doc));
        if (!Number.isFinite(credits) || credits <= 0) {
          console.warn(`${MODULE_ID} | shop pick "${pick.name}" has no price; dropped`);
          continue;
        }
        const itemData = toItemData(doc);
        itemData.system ??= {};
        itemData.system.quantity = pick.quantity;
        rows.push({
          key: pick.id,
          name: doc.name,
          type: doc.type,
          level: doc.system?.level?.value ?? pick.level,
          rarity: doc.system?.traits?.rarity ?? pick.rarity ?? "common",
          credits,
          quantity: pick.quantity,
          itemData
        });
      }
      if (!rows.length) {
        const button = game.i18n.localize(this.#concept ? "SIMPLYSF2E.Shop.GenerateAnotherVersion" : "SIMPLYSF2E.Shop.Generate");
        throw Object.assign(new Error(game.i18n.format("SIMPLYSF2E.Shop.NoStock", { button })), { recoverable: true });
      }
      rows.sort((a, b) => a.type.localeCompare(b.type) || a.level - b.level || a.name.localeCompare(b.name));
      this.#concept = concept;
      this.#stock = rows;
      this.#stockRarity = rarity;
      this.#removed = null;
      this.#level = level;
      this.#dropped = unknown.length + (stock.length - rows.length);
      succeeded = true;
    } catch (err) {
      if (err?.cancelled) console.warn(`${MODULE_ID} | shop generation cancelled`);
      else console.error(`${MODULE_ID} | shop generation failed`, err);
      this.#error = String(err?.message ?? err ?? "");
      // An empty stock is a recoverable miss, not a module failure: no bug report.
      if (!err?.recoverable) this._recordFailure(err, "shop generation", this.#error);
      else this._failure = null;
    } finally {
      this.#busy = false;
      this._finishRun();
      if (!succeeded) this._tokenUsage = previousUsage;
      await this.render();
    }
  }

  static async #onRemoveStock(_event, target) {
    if (this.#busy || this.#restock) return;
    const index = this.#stock.findIndex((row) => row.key === target?.dataset?.key);
    if (index < 0) return;
    this.#readForm();
    const [row] = this.#stock.splice(index, 1);
    this.#removed = { row, index };
    await this.render({ parts: ["result"] });
  }

  static async #onUndoRemove() {
    if (this.#busy || this.#restock || !this.#removed) return;
    this.#readForm();
    const { row, index } = this.#removed;
    this.#stock.splice(index, 0, row);
    this.#removed = null;
    await this.render({ parts: ["result"] });
  }

  static async #onEditStock(_event, target) {
    const row = this.#stock.find((item) => item.key === target?.dataset?.key);
    if (this.#busy || this.#editing || this.#restock || !row) return;
    this.#editing = true;
    const concept = this.#concept;
    const unchanged = () => !this.#busy && this.#concept === concept && this.#stock.includes(row);
    const excluded = () => new Set([...this.#stock.map((item) => item.key), this.#removed?.row.key]);
    const localize = (key) => game.i18n.localize(key);
    try {
      const choices = (await getShopCandidates(this.#level, concept.keywords, {
        types: new Set([row.type]), maxRarity: this.#stockRarity
      })).filter((pick) => !excluded().has(pick.id)).slice(0, 24);
      const alternatives = await Promise.all(choices.map(async (pick, index) => {
        const entry = await getIndexEntry(pick.ref);
        const credits = gpToCredits(unitPriceGp(entry));
        if (!(credits > 0)) return "";
        const source = game.packs.get(pick.ref.packId)?.metadata?.label ?? pick.ref.packId;
        const label = game.i18n.format("SIMPLYSF2E.Shop.StockAlternative", { name: pick.name, level: pick.level,
          price: credits.toLocaleString(), source });
        return `<option value="${index}">${esc(label)}</option>`;
      }));
      if (!unchanged()) return;
      const change = await foundry.applications.api.DialogV2.prompt({
        window: { title: localize("SIMPLYSF2E.Shop.EditStock") },
        modal: true,
        position: { width: 540 },
        content: `<div class="form-group"><label for="spf-stock-quantity">${esc(localize("SIMPLYSF2E.Shop.ColQtyFull"))}</label>
          <input id="spf-stock-quantity" name="quantity" type="number" min="1" max="${MAX_STOCK_QUANTITY}" step="1" value="${row.quantity}"></div>
          <div class="form-group"><label for="spf-stock-choice">${esc(localize("SIMPLYSF2E.Shop.ReplaceStock"))}</label>
          <select id="spf-stock-choice" name="choice"><option value="">${esc(row.name)}</option>${alternatives.join("")}</select></div>`,
        ok: {
          label: "SIMPLYSF2E.Shop.ApplyStock",
          callback: (_event, button) => {
            const { quantity, choice } = button.form.elements;
            return { quantity: quantity.valueAsNumber, pick: choice.value === "" ? null : choices[Number(choice.value)] };
          }
        },
        rejectClose: false
      });
      if (!change || !unchanged()) return;
      if (!Number.isInteger(change.quantity) || change.quantity < 1 || change.quantity > MAX_STOCK_QUANTITY) {
        ui.notifications.warn(localize("SIMPLYSF2E.Shop.StockQuantityInvalid"));
        return;
      }
      let next = { ...row };
      if (change.pick) {
        const { pick } = change;
        const doc = await getCandidateDocument(pick, getPacksFor("equipment"));
        if (!unchanged()) return;
        const level = doc?.system?.level?.value ?? pick.level;
        const rarity = doc?.system?.traits?.rarity ?? pick.rarity;
        const credits = gpToCredits(unitPriceGp(doc));
        if (doc?.type !== row.type || level > this.#level || !withinShopRarity(rarity, this.#stockRarity)
          || !(credits > 0) || excluded().has(pick.id)) {
          ui.notifications.warn(localize("SIMPLYSF2E.Shop.StockUnavailable"));
          return;
        }
        next = { key: pick.id, name: doc.name, type: doc.type, level, rarity, credits, itemData: toItemData(doc) };
      }
      next.quantity = change.quantity;
      next.itemData = { ...next.itemData, system: { ...next.itemData.system, quantity: change.quantity } };
      this.#readForm();
      this.#stock[this.#stock.indexOf(row)] = next;
      await this.render({ parts: ["result"] });
    } catch (err) {
      console.warn(`${MODULE_ID} | stock edit failed`, err);
      ui.notifications.warn(localize("SIMPLYSF2E.Shop.StockUnavailable"));
    } finally {
      this.#editing = false;
    }
  }

  static async #onCreateShop() {
    if (this.#busy || this.#restock || !this.#concept || !this.#stock.length) return;
    this.#readForm();
    this.#busy = true;
    this.#error = null;
    let actor = null;
    try {
      this._beginProgress([
        ["write", game.i18n.localize("SIMPLYSF2E.Progress.CreateMerchant")],
        ["check", game.i18n.localize("SIMPLYSF2E.Progress.CreateCheck")]
      ], { cancellable: false });
      await this._setStep("write");
      await this.render();
      const items = this.#stock.map((row) => foundry.utils.deepClone(row.itemData));
      actor = await Actor.create(shopActorData(this.#concept, this.#level, items, {
        shopkeeperLabel: game.i18n.localize("SIMPLYSF2E.Shop.Shopkeeper")
      }));
      await this._setStep("check");
      verifyCreatedActor(actor, { complete: true }, items);
      const created = actor;
      actor = null;
      await moveToGeneratedFolder(created, "shop");
      // Committed: consume the draft before presentation so a sheet error
      // cannot lead to a duplicate shop.
      this.#clearPreview();
      ui.notifications.info("SIMPLYSF2E.Shop.Created", { localize: true, format: { name: created.name }, escape: true });
      try {
        await created.sheet.render(true);
      } catch (err) {
        console.warn(`${MODULE_ID} | shop created, but its sheet could not be displayed`, err);
      }
    } catch (err) {
      console.error(`${MODULE_ID} | shop creation failed`, err);
      // Roll back a half-made merchant so a failed create leaves nothing behind.
      let survivor = null;
      if (actor?.id) {
        try { await actor.delete(); } catch (deleteErr) {
          console.warn(`${MODULE_ID} | could not roll back shop`, deleteErr);
          survivor = actor.name;
        }
      }
      if (survivor) {
        // The merchant still exists: drop the draft so a retry cannot duplicate it.
        this.#clearPreview();
        // A sentence break between the failure and the survivor note; the message may lack a period.
        const message = String(err?.message ?? err ?? "");
        const sep = /[.!?]$/.test(message.trim()) ? " " : ". ";
        this.#error = `${message}${sep}${game.i18n.format("SIMPLYSF2E.Shop.RollbackSurvivor", { name: survivor })}`;
      } else {
        this.#error = String(err?.message ?? err ?? "");
      }
      this._recordFailure(err, "shop creation", this.#error);
    } finally {
      this.#busy = false;
      this._finishRun();
      await this.render();
    }
  }

  async #reviewRestock() {
    const localize = (key) => game.i18n.localize(`SIMPLYSF2E.Shop.${key}`);
    const merchants = Array.from(game.actors)
      .filter((actor) => canRestockMerchant(actor, game.user))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (!merchants.length) return null;
    const options = merchants.map((actor, index) => {
      const label = actor.folder?.name ? `${actor.name} · ${actor.folder.name}` : actor.name;
      return `<option value="${index}">${esc(label)}</option>`;
    }).join("");
    const actor = await foundry.applications.api.DialogV2.prompt({
      window: { title: localize("Restock") },
      modal: true,
      content: `<div class="form-group"><label for="spf-restock-merchant">${esc(localize("RestockMerchant"))}</label>
        <select id="spf-restock-merchant" name="merchant">${options}</select></div>`,
      ok: {
        label: "SIMPLYSF2E.Shop.ReviewRestock",
        callback: (_event, button) => merchants[Number(button.form.elements.merchant.value)]
      },
      rejectClose: false
    });
    if (!actor || !this.rendered || !canRestockMerchant(actor, game.user)) return null;

    const plan = planMerchantRestock(actor, this.#stock, {
      canStack: canStackRestock, makeId: () => foundry.utils.randomID()
    });
    const lines = plan.map(({ data, matchId }) => game.i18n.format(
      matchId ? "SIMPLYSF2E.Shop.RestockExistingPrice" : "SIMPLYSF2E.Shop.RestockAddition",
      { name: data.name, quantity: data.system.quantity, price: gpToCredits(unitPriceGp(data)).toLocaleString() }
    ));
    const content = `<p>${esc(game.i18n.format("SIMPLYSF2E.Shop.RestockReview", { name: actor.name }))}</p>
      <ul style="max-height:45vh;overflow:auto">${lines.map((line) => `<li>${esc(line)}</li>`).join("")}</ul>`;
    const confirmed = await foundry.applications.api.DialogV2.confirm({
      window: { title: localize("ReviewRestock") }, modal: true, content,
      yes: { label: "SIMPLYSF2E.Shop.ApplyRestock" }, rejectClose: false
    });
    return confirmed && this.rendered ? { actorId: actor.id, plan, attempted: new Set() } : null;
  }

  static async #onRestockMerchant() {
    if (this.#busy || this.#editing || !game.user?.isGM || !this.#stock.length) return;
    this.#readForm();
    this.#busy = true;
    this.#error = null;
    let actorId = null;
    try {
      const intent = this.#restock ?? await this.#reviewRestock();
      if (!intent) return;
      const actor = game.actors.get(intent.actorId);
      const localize = (key) => game.i18n.localize(`SIMPLYSF2E.Shop.${key}`);
      const stale = () => new Error(localize("RestockChanged"));
      if (!canRestockMerchant(actor, game.user)) throw stale();
      if (restocking.has(intent.actorId)) throw new Error(localize("RestockBusy"));
      actorId = intent.actorId;
      restocking.add(actorId);
      const remaining = () => pendingRestock(actor, intent.plan, { canStack: canStackRestock, attempted: intent.attempted });
      const creates = remaining();
      if (!creates) throw stale();
      this.#restock = intent;
      if (creates.length) {
        for (const { _id } of creates) intent.attempted.add(_id);
        await actor.createEmbeddedDocuments("Item", creates, { keepId: true });
        if (!canRestockMerchant(game.actors.get(actorId), game.user)) throw stale();
      }
      if (remaining()?.length !== 0) throw stale();
      this.#clearPreview();
      ui.notifications.info("SIMPLYSF2E.Shop.Restocked", { localize: true, format: { name: actor.name }, escape: true });
    } catch (err) {
      console.warn(`${MODULE_ID} | merchant restock failed`, err);
      const key = this.#restock ? "RestockInterrupted" : "RestockStopped";
      this.#error = game.i18n.format(`SIMPLYSF2E.Shop.${key}`, { detail: String(err?.message ?? err ?? "") });
    } finally {
      if (actorId) restocking.delete(actorId);
      this.#busy = false;
      if (this.rendered) await this.render();
    }
  }

  static async #onCopyBugReport() {
    this.#readForm();
    return this._copyBugReport("Shop", { ...this.#input });
  }

  static async #onDiscard() {
    if (this.#busy) return;
    const confirmation = this.#restock ? "SIMPLYSF2E.Shop.DiscardRestock" : "SIMPLYSF2E.Generator.DiscardConfirm";
    if (!await this._confirm("SIMPLYSF2E.Generator.DiscardTitle", confirmation)) return;
    if (this.#busy) return;
    this.#readForm();
    this.#clearPreview();
    this.#error = null;
    this._tokenUsage = [];
    await this.render();
  }

  #clearPreview() {
    this.#concept = null;
    this.#stock = [];
    this.#removed = null;
    this.#stockRarity = null;
    this.#restock = null;
    this.#level = null;
    this.#dropped = 0;
  }
}
