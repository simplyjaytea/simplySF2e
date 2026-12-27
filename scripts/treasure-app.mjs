import {
  MODULE_ID, getProviderAuthWarningKey, getProviderRequestConfig,
  authorizeApiKeyForCurrentBaseUrl
} from "./settings.mjs";
import { generateTreasureConcept, selectTreasureItems } from "./ai.mjs";
import { getShopCandidates, getCandidateDocument, getPacksFor, toItemData, unitPriceGp, describeMissingSources } from "./compendium.mjs";
import { SHOP_CATEGORIES, shopTypesFor } from "./shop.mjs";
import {
  TREASURE_AMOUNTS, TREASURE_PICKS, TREASURE_RARITIES, TREASURE_MIN_LEVEL, TREASURE_MAX_LEVEL,
  TREASURE_MIN_PARTY, TREASURE_MAX_PARTY, clampTreasureLevel, clampPartySize, treasureBudgetCredits,
  creditsEach, normalizeTreasureConcept, resolveIssuedPicks, fitHoardToBudget, hoardLeftover, treasureActorData
} from "./treasure.mjs";
import { verifyCreatedActor } from "./post-create.mjs";
import { moveToGeneratedFolder } from "./folders.mjs";
import { SourcesConfigApp } from "./sources-app.mjs";
import { gpToCredits, assembleCurrency, splitCurrency } from "./currency.mjs";
import { MARKET_DOCUMENT_CONCURRENCY, runPool } from "./pool.mjs";
import { activeParty } from "./party.mjs";
import { SpfApp, baseUrlCredentialWarning } from "./app-base.mjs";
import { CONSOLE_HEIGHT, windowPartsConfig } from "./window-parts.mjs";
import { progressView } from "./progress.mjs";
import { jevKeySource } from "./jev.mjs";

/**
 * Treasure hoard: describe a theme, the module sets the budget from the GM
 * Core Treasure by Level table, the AI picks items by ID from real equipment
 * of the party's level or lower, and Create makes a native loot actor holding
 * exact compendium clones plus a Credstick for the leftover credits.
 */
export class TreasureApp extends SpfApp {
  static DEFAULT_OPTIONS = {
    id: "simplysf2e-treasure",
    tag: "form",
    classes: ["simplysf2e"],
    window: {
      title: "SIMPLYSF2E.Treasure.Title",
      icon: "fa-solid fa-gem",
      resizable: true
    },
    position: { width: 720, height: CONSOLE_HEIGHT },
    actions: {
      generate: TreasureApp.#onGenerate,
      createTreasure: TreasureApp.#onCreateTreasure,
      discard: TreasureApp.#onDiscard,
      removeItem: TreasureApp.#onRemoveItem,
      undoRemove: TreasureApp.#onUndoRemove,
      useParty: TreasureApp.#onUseParty,
      authorizeApiKey: TreasureApp.#onAuthorizeApiKey,
      configureProvider: TreasureApp.#onConfigureProvider,
      configureSources: TreasureApp.#onConfigureSources,
      testProvider: TreasureApp.#onTestProvider,
      cancelGeneration: TreasureApp.#onCancelGeneration,
      levelUp: TreasureApp.#onLevelUp,
      levelDown: TreasureApp.#onLevelDown,
      partyUp: TreasureApp.#onPartyUp,
      partyDown: TreasureApp.#onPartyDown,
      copyBugReport: TreasureApp.#onCopyBugReport
    }
  };

  static WINDOW_ID = "treasure";

  /** status, brief and result (window-parts.mjs); the body element that holds them scrolls. */
  static PARTS = windowPartsConfig("treasure", MODULE_ID);

  #input = { prompt: "", level: 3, partySize: 4, amount: "encounter", rarity: "common" };
  #busy = false;
  #error = null;
  #readinessOpen = false;
  /** Normalized treasure concept of the current preview. */
  #concept = null;
  /** Item rows: {key, name, type, level, rarity, credits, quantity, itemData}. */
  #items = [];
  #removed = null;
  /** Level, party size and budget the hoard was filled at (the form may change after). */
  #level = null;
  #partySize = null;
  #budget = 0;
  /** The "How much" the shown hoard was filled for (the form may change after). */
  #amount = null;
  /** Picks dropped: not offered, unavailable, unpriced, or over budget. */
  #dropped = 0;

  _onPartRendered(partId, element) {
    super._onPartRendered?.(partId, element);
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
      runQuote: this.#quoteNext(this._modeQuote?.("treasure") ?? null, Boolean(this.#concept)),
      minLevel: TREASURE_MIN_LEVEL,
      maxLevel: TREASURE_MAX_LEVEL,
      minParty: TREASURE_MIN_PARTY,
      maxParty: TREASURE_MAX_PARTY,
      party: activeParty(),
      amounts: TREASURE_AMOUNTS.map((value) => ({
        value, label: `SIMPLYSF2E.Treasure.Amount${value[0].toUpperCase()}${value.slice(1)}`
      })),
      rarities: TREASURE_RARITIES.map((value) => ({
        value, label: `SIMPLYSF2E.Rarity.${value[0].toUpperCase()}${value.slice(1)}`
      })),
      preview: this.#buildPreviewContext(),
      tokenReport: this._buildTokenReport(),
      showEmptyState: !this.#busy && !this.#error && !this.#concept
    };
  }

  #buildPreviewContext() {
    if (!this.#concept) return null;
    const rows = this.#items.map((row) => ({
      key: row.key,
      name: row.name,
      level: row.level,
      rarity: row.rarity !== "common" ? row.rarity : null,
      price: row.credits.toLocaleString()
    }));
    const leftover = hoardLeftover(this.#budget, this.#items);
    return {
      concept: this.#concept,
      level: this.#level,
      rows,
      hasItems: rows.length > 0,
      count: rows.length,
      leftover: leftover.toLocaleString(),
      hasLeftover: leftover > 0,
      budget: this.#budget.toLocaleString(),
      each: creditsEach(this.#budget, this.#partySize).toLocaleString(),
      partySize: this.#partySize,
      amount: this.#amount,
      dropped: this.#dropped,
      canUndoRemove: Boolean(this.#removed)
    };
  }

  #readForm() {
    const form = this.element;
    if (!form) return;
    const prompt = form.querySelector('[name="prompt"]')?.value ?? this.#input.prompt;
    const level = clampTreasureLevel(form.querySelector('[name="level"]')?.value ?? this.#input.level, this.#input.level);
    const partySize = clampPartySize(form.querySelector('[name="partySize"]')?.value ?? this.#input.partySize, this.#input.partySize);
    const rawAmount = form.querySelector('[name="amount"]')?.value ?? this.#input.amount;
    const amount = TREASURE_AMOUNTS.includes(rawAmount) ? rawAmount : "encounter";
    const rawRarity = form.querySelector('[name="rarity"]')?.value ?? this.#input.rarity;
    const rarity = TREASURE_RARITIES.includes(rawRarity) ? rawRarity : "common";
    this.#input = { prompt, level, partySize, amount, rarity };
  }

  _preserveForm() {
    this.#readForm();
  }

  static #onLevelUp() {
    this.#stepNumber("level", 1, clampTreasureLevel);
  }

  static #onLevelDown() {
    this.#stepNumber("level", -1, clampTreasureLevel);
  }

  static #onPartyUp() {
    this.#stepNumber("partySize", 1, clampPartySize);
  }

  static #onPartyDown() {
    this.#stepNumber("partySize", -1, clampPartySize);
  }

  #stepNumber(name, delta, clamp) {
    const input = this.element.querySelector(`input[name="${name}"]`);
    if (!input) return;
    const current = Number.parseInt(input.value, 10);
    input.value = clamp((Number.isNaN(current) ? this.#input[name] : current) + delta, this.#input[name]);
  }

  /** Fill party level and size from the world's active party (same as Encounter mode). */
  static async #onUseParty() {
    if (this.#busy) return;
    this.#readForm();
    const party = activeParty();
    if (!party) {
      ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.Party.None"));
      return;
    }
    this.#input.level = clampTreasureLevel(party.level, this.#input.level);
    this.#input.partySize = clampPartySize(party.size, this.#input.partySize);
    ui.notifications.info(game.i18n.format("SIMPLYSF2E.Party.Filled", { name: party.name }));
    this._skipFormReadOnce = true;   // show the party's level and size, do not read the old form back
    await this.render({ parts: ["brief"] });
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

  /** Generate (and "Generate another hoard") runs the whole pipeline again from the form. */
  static async #onGenerate() {
    if (this.#busy) return;
    this.#readForm();
    if (!getPacksFor("equipment").some((packId) => game.packs?.get(packId))) {
      ui.notifications.error(game.i18n.localize("SIMPLYSF2E.Treasure.NoEquipmentPack"));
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
    const { prompt, level, partySize, amount, rarity } = this.#input;
    const budget = treasureBudgetCredits(level, amount);
    let signal = null;
    try {
      signal = this._beginProgress([
        ["treasureConcept", game.i18n.localize("SIMPLYSF2E.Treasure.ProgressConcept")],
        ["candidates", game.i18n.localize("SIMPLYSF2E.Treasure.ProgressCandidates")],
        ["picks", game.i18n.localize("SIMPLYSF2E.Treasure.ProgressPicks")],
        ["prices", game.i18n.localize("SIMPLYSF2E.Treasure.ProgressPrices")]
      ]);
      // 1. Flavor and search terms only.
      await this._setStep("treasureConcept");
      const { concept: raw, usage } = await generateTreasureConcept({
        prompt, level, categories: Object.keys(SHOP_CATEGORIES),
        onProgress: (p) => this._onAIProgress(p), signal
      });
      this._recordTokens(game.i18n.localize("SIMPLYSF2E.Treasure.ProgressConcept"), usage);
      const concept = normalizeTreasureConcept(raw);

      // 2. Real catalog: party level or lower, rarity cap.
      await this._setStep("candidates");
      const { types } = shopTypesFor(concept.categories);
      const candidates = await getShopCandidates(level, concept.keywords, { types, maxRarity: rarity });
      if (!candidates.length) throw new Error(game.i18n.localize("SIMPLYSF2E.Treasure.NoCandidates"));

      // 3. The AI picks IDs; only issued ones survive.
      await this._setStep("picks");
      const { ids, usage: pickUsage } = await selectTreasureItems({
        concept, candidates, count: TREASURE_PICKS[amount], amount, gmPrompt: prompt,
        onProgress: (p) => this._onAIProgress(p), signal
      });
      this._recordTokens(game.i18n.localize("SIMPLYSF2E.Treasure.ProgressPicks"), pickUsage);

      // 4. Exact documents: the price is the compendium document's own, read
      // the way the shop does (unitPriceGp, then gpToCredits).
      await this._setStep("prices");
      const { issued, unknown } = resolveIssuedPicks(ids, candidates);
      const unique = [...new Map(issued.map((candidate) => [candidate.id, candidate])).values()];
      const documents = await runPool(unique.length, MARKET_DOCUMENT_CONCURRENCY, (i) => {
        this._throwIfCancelled();
        return getCandidateDocument(unique[i]);
      });
      this._throwIfCancelled();
      const priced = [];
      const docs = new Map();
      for (const [i, candidate] of unique.entries()) {
        const doc = documents[i];
        if (!doc) {
          console.warn(`${MODULE_ID} | treasure pick "${candidate.name}" did not resolve; dropped`);
          continue;
        }
        docs.set(candidate.id, doc);
        priced.push({ ...candidate, credits: gpToCredits(unitPriceGp(doc)) });
      }
      const hoard = fitHoardToBudget(priced, budget);
      for (const id of unknown) console.warn(`${MODULE_ID} | treasure pick "${id}" was not on the offered list; dropped`);
      for (const name of hoard.overBudget) console.warn(`${MODULE_ID} | treasure pick "${name}" does not fit the budget; dropped`);
      for (const name of hoard.unpriced) console.warn(`${MODULE_ID} | treasure pick "${name}" has no price; dropped`);

      const rows = hoard.items.map((pick) => {
        const doc = docs.get(pick.id);
        const itemData = toItemData(doc);
        itemData.system ??= {};
        itemData.system.quantity = 1;
        return {
          key: pick.id,
          name: doc.name,
          type: doc.type,
          level: doc.system?.level?.value ?? pick.level,
          rarity: doc.system?.traits?.rarity ?? pick.rarity ?? "common",
          credits: pick.credits,
          quantity: 1,
          itemData
        };
      });
      if (!rows.length) throw new Error(game.i18n.localize("SIMPLYSF2E.Treasure.NoItems"));
      this.#concept = concept;
      this.#items = rows;
      this.#removed = null;
      this.#level = level;
      this.#partySize = partySize;
      this.#budget = budget;
      this.#amount = amount;
      this.#dropped = unknown.length + (unique.length - priced.length) + hoard.overBudget.length + hoard.unpriced.length;
      succeeded = true;
    } catch (err) {
      if (err?.cancelled) console.warn(`${MODULE_ID} | treasure generation cancelled`);
      else console.error(`${MODULE_ID} | treasure generation failed`, err);
      this.#error = String(err?.message ?? err ?? "");
      this._recordFailure(err, "treasure generation", this.#error);
    } finally {
      this.#busy = false;
      this._finishRun();
      if (!succeeded) this._tokenUsage = previousUsage;
      await this.render();
    }
  }

  static async #onRemoveItem(_event, target) {
    if (this.#busy) return;
    const index = this.#items.findIndex((row) => row.key === target?.dataset?.key);
    if (index < 0) return;
    this.#readForm();
    const [row] = this.#items.splice(index, 1);
    this.#removed = { row, index };
    await this.render({ parts: ["result"] });
  }

  static async #onUndoRemove() {
    if (this.#busy || !this.#removed) return;
    this.#readForm();
    const { row, index } = this.#removed;
    this.#items.splice(index, 0, row);
    this.#removed = null;
    // Preview and Create both derive the Credstick amount from the restored rows.
    await this.render({ parts: ["result"] });
  }

  static async #onCreateTreasure() {
    if (this.#busy || !this.#concept) return;
    this.#readForm();
    this.#busy = true;
    this.#error = null;
    let actor = null;
    try {
      this._beginProgress([
        ["assemble", game.i18n.localize("SIMPLYSF2E.Progress.CreateAssemble")],
        ["write", game.i18n.localize("SIMPLYSF2E.Progress.CreateHoard")],
        ["check", game.i18n.localize("SIMPLYSF2E.Progress.CreateCheck")]
      ], { cancellable: false });
      await this._setStep("assemble");
      await this.render();
      const items = this.#items.map((row) => foundry.utils.deepClone(row.itemData));
      // Removed rows hand their price back, so the Credstick holds whatever
      // the budget has left (cited credstick.json template, see currency.mjs).
      // One Credstick holds at most CURRENCY_ITEM_MAX credits (5,000,000), so
      // every supported hoard fits on one; splitCurrency stays as the guard.
      for (const part of splitCurrency(hoardLeftover(this.#budget, this.#items))) {
        const credstick = assembleCurrency("credits", part);
        if (!credstick) throw new Error(game.i18n.localize("SIMPLYSF2E.Treasure.NoItems"));
        items.push(credstick);
      }
      if (!items.length) throw new Error(game.i18n.localize("SIMPLYSF2E.Treasure.NoItems"));
      await this._setStep("write");
      actor = await Actor.create(treasureActorData(this.#concept, this.#level, items));
      await this._setStep("check");
      verifyCreatedActor(actor, { complete: true }, items);
      const created = actor;
      actor = null;
      await moveToGeneratedFolder(created, "treasure");
      // Committed: consume the draft before presentation so a sheet error
      // cannot lead to a duplicate hoard.
      this.#clearPreview();
      ui.notifications.info("SIMPLYSF2E.Treasure.Created", { localize: true, format: { name: created.name }, escape: true });
      try {
        await created.sheet.render(true);
      } catch (err) {
        console.warn(`${MODULE_ID} | treasure created, but its sheet could not be displayed`, err);
      }
    } catch (err) {
      console.error(`${MODULE_ID} | treasure creation failed`, err);
      // Roll back a half-made hoard so a failed create leaves nothing behind.
      let survivor = null;
      if (actor?.id) {
        try { await actor.delete(); } catch (deleteErr) {
          console.warn(`${MODULE_ID} | could not roll back treasure`, deleteErr);
          survivor = actor.name;
        }
      }
      if (survivor) {
        // The hoard still exists: drop the draft so a retry cannot duplicate it.
        this.#clearPreview();
        // A sentence break between the failure and the survivor note; the message may lack a period.
        const message = String(err?.message ?? err ?? "");
        const sep = /[.!?]$/.test(message.trim()) ? " " : ". ";
        this.#error = `${message}${sep}${game.i18n.format("SIMPLYSF2E.Treasure.RollbackSurvivor", { name: survivor })}`;
      } else {
        this.#error = String(err?.message ?? err ?? "");
      }
      this._recordFailure(err, "treasure creation", this.#error);
    } finally {
      this.#busy = false;
      this._finishRun();
      await this.render();
    }
  }

  static async #onCopyBugReport() {
    this.#readForm();
    return this._copyBugReport("Treasure", { ...this.#input });
  }

  static async #onDiscard() {
    if (this.#busy) return;
    if (!await this._confirm("SIMPLYSF2E.Generator.DiscardTitle", "SIMPLYSF2E.Generator.DiscardConfirm")) return;
    if (this.#busy) return;
    this.#readForm();
    this.#clearPreview();
    this.#error = null;
    this._tokenUsage = [];
    await this.render();
  }

  #clearPreview() {
    this.#concept = null;
    this.#items = [];
    this.#removed = null;
    this.#level = null;
    this.#partySize = null;
    this.#budget = 0;
    this.#amount = null;
    this.#dropped = 0;
  }
}
