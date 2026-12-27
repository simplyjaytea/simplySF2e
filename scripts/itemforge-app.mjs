import {
  MODULE_ID, getProviderAuthWarningKey, getProviderRequestConfig,
  authorizeApiKeyForCurrentBaseUrl
} from "./settings.mjs";
import { generateMagicItemConcept, generateRunedItemConcept } from "./ai.mjs";
import { getForgeEffectCatalog, EFFECT_KINDS } from "./rule-templates.mjs";
import {
  normalizeMagicItemConcept, buildMagicItemData, priceForLevel, getUsageOptions, describeEffect,
  describeActivation, MIN_ITEM_LEVEL, MAX_ITEM_LEVEL,
  getBaseItemCandidates, getPropertyRuneCandidates, getFundamentalRuneTiers,
  normalizeRunedItemConcept, buildRunedItem, RUNED_ITEM_KINDS, CONCEPT_ITEM_KINDS, KIND_USAGE,
  getGradeTiers
} from "./item-builder.mjs";
import { createActivationMacro } from "./macro-templates.mjs";
import { SourcesConfigApp } from "./sources-app.mjs";
import { gpToCredits } from "./currency.mjs";
import { SpfApp, baseUrlCredentialWarning, bindPromptErrorClear } from "./app-base.mjs";
import { CONSOLE_HEIGHT, windowPartsConfig } from "./window-parts.mjs";
import { progressView } from "./progress.mjs";
import { getPacksFor, describeMissingSources } from "./compendium.mjs";
import { jevKeySource } from "./jev.mjs";

/* Prompt placeholder per kind tile. Literal keys so i18n-keys.test.mjs sees them as used;
 * an unknown kind falls back to the generic ItemForge.PromptPlaceholder. */
const PROMPT_PLACEHOLDER_KEYS = {
  wondrous: "SIMPLYSF2E.ItemForge.Placeholder.Wondrous",
  weapon: "SIMPLYSF2E.ItemForge.Placeholder.Weapon",
  armor: "SIMPLYSF2E.ItemForge.Placeholder.Armor",
  augmentation: "SIMPLYSF2E.ItemForge.Placeholder.Augmentation",
  crystal: "SIMPLYSF2E.ItemForge.Placeholder.Crystal"
};

/* Localized label per equipment grade slug (EQUIPMENT_GRADES, runes.mjs). Literal
 * keys so i18n-keys.test.mjs sees them as used. An unknown slug shows no grade. */
const GRADE_LABEL_KEYS = {
  commercial: "SIMPLYSF2E.ItemForge.GradeCommercial",
  tactical: "SIMPLYSF2E.ItemForge.GradeTactical",
  advanced: "SIMPLYSF2E.ItemForge.GradeAdvanced",
  superior: "SIMPLYSF2E.ItemForge.GradeSuperior",
  elite: "SIMPLYSF2E.ItemForge.GradeElite",
  ultimate: "SIMPLYSF2E.ItemForge.GradeUltimate",
  paragon: "SIMPLYSF2E.ItemForge.GradeParagon"
};

/**
 * The item forge: describe a wondrous magic item → AI concept constrained to
 * effect kinds this world has real rule exemplars for → preview → create a
 * real Item document whose Rule Elements are clones of published rules
 * (see rule-templates.mjs for the grounding principle).
 */
export class ItemForgeApp extends SpfApp {
  static DEFAULT_OPTIONS = {
    id: "simplysf2e-itemforge",
    tag: "form",
    classes: ["simplysf2e"],
    window: {
      title: "SIMPLYSF2E.ItemForge.Title",
      icon: "fa-solid fa-gears",
      resizable: true
    },
    position: { width: 720, height: CONSOLE_HEIGHT },
    actions: {
      generate: ItemForgeApp.#onGenerate,
      createItem: ItemForgeApp.#onCreateItem,
      discard: ItemForgeApp.#onDiscard,
      authorizeApiKey: ItemForgeApp.#onAuthorizeApiKey,
      configureProvider: ItemForgeApp.#onConfigureProvider,
      configureSources: ItemForgeApp.#onConfigureSources,
      testProvider: ItemForgeApp.#onTestProvider,
      cancelGeneration: ItemForgeApp.#onCancelGeneration,
      levelUp: ItemForgeApp.#onLevelUp,
      levelDown: ItemForgeApp.#onLevelDown,
      selectKind: ItemForgeApp.#onSelectKind,
      copyBugReport: ItemForgeApp.#onCopyBugReport
    }
  };

  static WINDOW_ID = "itemforge";

  /** status, brief and result (window-parts.mjs); the body element that holds them scrolls. */
  static PARTS = windowPartsConfig("itemforge", MODULE_ID);

  /** Form values, kept across re-renders. "kind": "wondrous"|"augmentation"|"crystal"|"weapon"|"armor". */
  #input = { prompt: "", level: 4, rarity: "common", kind: "wondrous" };
  #busy = false;
  /** Inline prompt validation (D5): set when a generate is refused for an empty prompt. */
  #promptError = false;
  #error = null;
  #readinessOpen = false;
  #concept = null;
  /** Which pipeline the current #concept/#itemData came from — set at generation time. */
  #kind = "wondrous";
  /** Benchmark price for the current WONDROUS concept (computed at preview time). */
  #price = 0;
  /** Final, already-resolved item data for a RUNED (weapon/armor) concept — built at generation
   * time since its name/price/level all depend on real component documents. */
  #itemData = null;
  /** Transient runed totals for preview only (rune-component price sum and max
   * component level, per buildRunedItem); the cloned base source values stay
   * untouched for system preparation and these are never persisted. */
  #runedPreview = null;
  /** Effect kinds with no real exemplar in this world (set after first scan). */
  #unavailableKinds = null;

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
      runQuote: this.#quoteNext(this._modeQuote?.("forge") ?? null, Boolean(this.#concept || this.#itemData)),
      promptPlaceholder: game.i18n.localize(PROMPT_PLACEHOLDER_KEYS[this.#input.kind] ?? "SIMPLYSF2E.ItemForge.PromptPlaceholder"),
      minLevel: MIN_ITEM_LEVEL,
      maxLevel: MAX_ITEM_LEVEL,
      kinds: [
        { value: "wondrous", label: "SIMPLYSF2E.ItemForge.KindWondrous", short: "SIMPLYSF2E.ItemForge.KindWondrousShort", hint: "SIMPLYSF2E.ItemForge.KindWondrousHint", icon: "fa-ring" },
        { value: "weapon", label: "SIMPLYSF2E.ItemForge.KindWeapon", short: "SIMPLYSF2E.ItemForge.KindWeaponShort", hint: "SIMPLYSF2E.ItemForge.KindWeaponHint", icon: "fa-sword" },
        { value: "armor", label: "SIMPLYSF2E.ItemForge.KindArmor", short: "SIMPLYSF2E.ItemForge.KindArmorShort", hint: "SIMPLYSF2E.ItemForge.KindArmorHint", icon: "fa-shield-halved" },
        { value: "augmentation", label: "SIMPLYSF2E.ItemForge.KindAugmentation", short: "SIMPLYSF2E.ItemForge.KindAugmentationShort", hint: "SIMPLYSF2E.ItemForge.KindAugmentationHint", icon: "fa-microchip" },
        { value: "crystal", label: "SIMPLYSF2E.ItemForge.KindCrystal", short: "SIMPLYSF2E.ItemForge.KindCrystalShort", hint: "SIMPLYSF2E.ItemForge.KindCrystalHint", icon: "fa-gem" }
      ].map((kind) => ({ ...kind, selected: kind.value === this.#input.kind })),
      rarities: [
        { value: "common", label: "SIMPLYSF2E.Rarity.Common" },
        { value: "uncommon", label: "SIMPLYSF2E.Rarity.Uncommon" },
        { value: "rare", label: "SIMPLYSF2E.Rarity.Rare" },
        { value: "unique", label: "SIMPLYSF2E.Rarity.Unique" }
      ],
      unavailableNote: this.#unavailableKinds?.length
        ? game.i18n.format("SIMPLYSF2E.ItemForge.KindsUnavailable", { kinds: this.#unavailableKinds.join(", ") })
        : null,
      preview: CONCEPT_ITEM_KINDS.has(this.#kind) ? this.#buildPreviewContext() : this.#buildRunedPreviewContext(),
      tokenReport: this._buildTokenReport(),
      // Presentation only: getting-started panel when there is no result yet.
      showEmptyState: !this.#busy && !this.#error
        && !(CONCEPT_ITEM_KINDS.has(this.#kind) ? this.#concept : this.#itemData)
    };
  }

  #buildPreviewContext() {
    if (!this.#concept) return null;
    const concept = this.#concept;
    return {
      concept,
      traits: [concept.rarity !== "common" ? concept.rarity : null, ...concept.traits].filter(Boolean),
      usage: concept.usage,
      bulk: concept.bulk === 0.1 ? "L" : concept.bulk === 0 ? "—" : String(concept.bulk),
      price: game.i18n.format("SIMPLYSF2E.ItemForge.PriceCredits", { amount: gpToCredits(this.#price).toLocaleString() }),
      invested: concept.invested,
      effects: concept.effects.map((e) => describeEffect(e)),
      hasEffects: concept.effects.length > 0,
      activation: concept.activation ? describeActivation(concept.activation) : null
    };
  }

  /** Read the current form inputs into #input. */
  #readForm() {
    const form = this.element;
    const prompt = form.querySelector('[name="prompt"]')?.value ?? this.#input.prompt;
    const rawLevel = Number(form.querySelector('[name="level"]')?.value ?? this.#input.level);
    const level = Number.isFinite(rawLevel)
      ? Math.min(MAX_ITEM_LEVEL, Math.max(MIN_ITEM_LEVEL, Math.round(rawLevel)))
      : this.#input.level;
    const rarity = form.querySelector('[name="rarity"]')?.value ?? "common";
    // The kind tiles are buttons, so preserve the authoritative selected kind
    // when no form control for it exists in the current render.
    const rawKind = form.querySelector('[name="kind"]:checked')?.value ?? this.#input.kind;
    const kind = CONCEPT_ITEM_KINDS.has(rawKind) || RUNED_ITEM_KINDS.has(rawKind) ? rawKind : "wondrous";
    this.#input = { prompt, level, rarity, kind };
  }

  _preserveForm() {
    this.#readForm();
  }

  /** Preview context for a runed weapon/armor concept from the same resolution pass. */
  #buildRunedPreviewContext() {
    if (!this.#itemData || !this.#runedPreview) return null;
    const data = this.#itemData;
    const preview = this.#runedPreview;
    const priceCredits = preview.priceCredits ?? gpToCredits(preview.priceGp);
    const priceText = game.i18n.format("SIMPLYSF2E.ItemForge.PriceCredits", { amount: priceCredits.toLocaleString() });
    const skipped = preview.skippedUpgrades ?? [];
    const gradeKey = GRADE_LABEL_KEYS[preview.grade ?? data.system.grade ?? "commercial"];
    return {
      skippedNote: skipped.length ? game.i18n.format("SIMPLYSF2E.ItemForge.UpgradesSkipped", { upgrades: skipped.join(", ") }) : null,
      concept: { name: data.name, level: preview.level, description: this.#concept?.description ?? "" },
      traits: [data.system.traits?.rarity !== "common" ? data.system.traits?.rarity : null, ...(data.system.traits?.value ?? [])].filter(Boolean),
      price: priceText,
      runed: true,
      gradeLabel: gradeKey ? game.i18n.localize(gradeKey) : null,
      upgrades: preview.upgrades ?? this.#concept?.upgrades ?? [],
      propertyRunes: this.#concept?.propertyRunes ?? []
    };
  }

  static #onLevelUp() {
    this.#stepLevel(1);
  }

  static async #onAuthorizeApiKey(_event, target) {
    // Authorization refreshes the provider strip. Preserve any concept or
    // controls the GM changed before the re-render, just like Configure does.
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

  /** Open the shared Compendium Sources settings app (same as the generator's gear). */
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

  static #onLevelDown() {
    this.#stepLevel(-1);
  }

  static async #onSelectKind(_event, target) {
    if (this.#busy) return;
    const kind = target?.dataset?.kind;
    const validKinds = new Set([...CONCEPT_ITEM_KINDS, ...RUNED_ITEM_KINDS]);
    if (!validKinds.has(kind)) return;
    this.#readForm();
    this.#input = { ...this.#input, kind };
    this._skipFormReadOnce = true;   // show the input just set, do not read the old form back
    await this.render();
  }

  #stepLevel(delta) {
    const input = this.element.querySelector('input[name="level"]');
    if (!input) return;
    const current = Number.parseInt(input.value, 10);
    input.value = Math.min(MAX_ITEM_LEVEL, Math.max(MIN_ITEM_LEVEL, (Number.isNaN(current) ? 4 : current) + delta));
  }

  static async #onGenerate() {
    if (this.#busy) return;
    this.#readForm();
    if (!this.#input.prompt.trim()) {
      this.#promptError = true;
      await this.render({ parts: ["brief"] });
      this.element?.querySelector?.('[name="prompt"]')?.focus?.();
      return;
    }
    this.#promptError = false;
    this.#busy = true;
    this.#error = null;
    // Keep the previous preview (and its token report) on screen until this run
    // produces a replacement: the run works on locals and the preview fields
    // (including #kind, which the preview and Create read) are assigned only at
    // the very end of a success; a failed or cancelled run puts the old usage back.
    const previousUsage = this._tokenUsage;
    this._tokenUsage = [];
    this.#unavailableKinds = null;
    const kind = this.#input.kind;
    const succeeded = CONCEPT_ITEM_KINDS.has(kind)
      ? await this.#generateWondrous(kind)
      : await this.#generateRuned(kind);
    if (!succeeded) this._tokenUsage = previousUsage;
    await this.render();
  }

  async #generateWondrous(kind) {
    let signal = null;
    let succeeded = false;
    try {
      signal = this._beginProgress([
        ["templates", game.i18n.localize("SIMPLYSF2E.ItemForge.ProgressTemplates")],
        ["concept", game.i18n.localize("SIMPLYSF2E.ItemForge.ProgressConcept")],
        ["assemble", game.i18n.localize("SIMPLYSF2E.ItemForge.ProgressAssemble")]
      ]);
      // 1. Ground truth first: which effect kinds have real rule exemplars
      // in this world's compendiums? Only those are offered to the AI.
      await this._setStep("templates");
      // Implanted and "other" items are never invested, so effects that need
      // investment are not offered for them.
      const fixedUsage = KIND_USAGE[kind];
      const effectCatalog = (await getForgeEffectCatalog(this.#input.level, this.#input.rarity))
        .filter((effect) => !fixedUsage || !effect.exemplar?.requiresInvestment);
      const availableKinds = [...new Set(effectCatalog.map((effect) => effect.kind))];
      this.#unavailableKinds = EFFECT_KINDS.filter((k) => !availableKinds.includes(k));
      const usageOptions = await getUsageOptions(kind);

      // 2. One AI call, constrained to the available kinds and real usages.
      await this._setStep("concept");
      const { concept: raw, usage } = await generateMagicItemConcept({
        prompt: this.#input.prompt,
        level: this.#input.level,
        rarity: this.#input.rarity,
        availableKinds,
        effectCatalog,
        usageOptions,
        kind,
        onProgress: (p) => this._onAIProgress(p), signal
      });
      this._recordTokens(game.i18n.localize("SIMPLYSF2E.ItemForge.ProgressConcept"), usage);

      // 3. Normalize defensively and price from the empirical benchmark.
      await this._setStep("assemble");
      const concept = normalizeMagicItemConcept(raw, {
        level: this.#input.level,
        rarity: this.#input.rarity,
        availableKinds,
        effectCatalog,
        usageOptions,
        kind
      });
      const price = await priceForLevel(concept.level, concept.rarity);
      this._throwIfCancelled();
      this.#kind = kind;
      this.#itemData = null;
      this.#runedPreview = null;
      this.#concept = concept;
      this.#price = price;
      succeeded = true;
      console.debug(`${MODULE_ID} | token usage`, this._tokenUsage);
    } catch (err) {
      if (err?.cancelled) console.warn(`${MODULE_ID} | item generation cancelled`);
      else console.error(`${MODULE_ID} | item generation failed`, err);
      this.#error = String(err?.message ?? err ?? "");
      this._recordFailure(err, "item generation", this.#error);
    } finally {
      this.#busy = false;
      this._finishRun();
    }
    return succeeded;
  }

  /**
   * Generate a runed weapon/armor (item forge Phase 3). Every choice the AI
   * makes is picked from real compendium candidates harvested up front, and
   * the final name/price/level are all resolved from those real component
   * documents at generation time — see item-builder.mjs's buildRunedItem.
   */
  async #generateRuned(kind) {
    let signal = null;
    let succeeded = false;
    try {
      signal = this._beginProgress([
        ["templates", game.i18n.localize("SIMPLYSF2E.ItemForge.ProgressCandidates")],
        ["concept", game.i18n.localize("SIMPLYSF2E.ItemForge.ProgressConcept")],
        ["assemble", game.i18n.localize("SIMPLYSF2E.ItemForge.ProgressAssemble")]
      ]);
      // 1. Ground truth first: real base items, real property runes, and
      // which fundamental rune tiers actually fit under the target level.
      await this._setStep("templates");
      const maxLevel = this.#input.level;
      const [baseCandidates, runeCandidates, tiers, gradeTiers] = await Promise.all([
        getBaseItemCandidates(kind, maxLevel),
        getPropertyRuneCandidates(kind, maxLevel),
        getFundamentalRuneTiers(kind, maxLevel),
        getGradeTiers(kind, maxLevel)
      ]);
      if (!baseCandidates.length) {
        throw new Error(game.i18n.format("SIMPLYSF2E.ItemForge.NoBaseItems", { kind }));
      }

      // 2. One AI call, constrained to those real candidates.
      await this._setStep("concept");
      const { concept: raw, usage } = await generateRunedItemConcept({
        prompt: this.#input.prompt,
        level: this.#input.level,
        rarity: this.#input.rarity,
        kind,
        baseCandidates,
        runeCandidates,
        grades: gradeTiers.grades,
        potencyTiers: tiers.potencyTiers,
        secondaryTiers: tiers.secondaryTiers,
        onProgress: (p) => this._onAIProgress(p), signal
      });
      this._recordTokens(game.i18n.localize("SIMPLYSF2E.ItemForge.ProgressConcept"), usage);

      // 3. Normalize against the same candidate lists, then resolve the real
      // documents to compute the final name/price/level right away — a runed
      // item's preview IS its final data, there is no separate build step.
      await this._setStep("assemble");
      const concept = normalizeRunedItemConcept(raw, {
        kind, rarity: this.#input.rarity, level: this.#input.level, baseCandidates, runeCandidates,
        grades: gradeTiers.grades,
        potencyTiers: tiers.potencyTiers, secondaryTiers: tiers.secondaryTiers
      });
      const built = await buildRunedItem(concept);
      this._throwIfCancelled();
      this.#kind = kind;
      this.#concept = concept;
      this.#itemData = built.itemData;
      this.#runedPreview = built.preview;
      succeeded = true;
      console.debug(`${MODULE_ID} | token usage`, this._tokenUsage);
    } catch (err) {
      if (err?.cancelled) console.warn(`${MODULE_ID} | runed item generation cancelled`);
      else console.error(`${MODULE_ID} | runed item generation failed`, err);
      this.#error = String(err?.message ?? err ?? "");
      this._recordFailure(err, `${kind} generation`, this.#error);
    } finally {
      this.#busy = false;
      this._finishRun();
    }
    return succeeded;
  }

  static async #onCreateItem() {
    if (this.#busy) return;
    if (CONCEPT_ITEM_KINDS.has(this.#kind) ? !this.#concept : !this.#itemData) return;
    this.#busy = true;
    this.#error = null;
    try {
      this._beginProgress([
        ["build", game.i18n.localize("SIMPLYSF2E.Progress.CreateBuild")],
        ["write", game.i18n.localize("SIMPLYSF2E.Progress.CreateItem")]
      ], { cancellable: false });
      await this._setStep("build");
      await this.render();
      const concept = this.#concept;
      const data = CONCEPT_ITEM_KINDS.has(this.#kind)
        ? await buildMagicItemData(concept)
        : this.#itemData;
      await this._setStep("write");
      const item = await Item.create(data);
      if (!item?.id) throw new Error(game.i18n.localize("SIMPLYSF2E.ItemForge.CreateFailed"));

      // The item is committed. Consume the draft before any companion or
      // presentation work so a display failure cannot enable duplicate writes.
      this.#clearPreview();
      try {
        if (CONCEPT_ITEM_KINDS.has(this.#kind) && concept.activation) {
          try {
            await createActivationMacro({ item, concept });
          } catch (err) {
            console.error(`${MODULE_ID} | activation macro creation failed`, err);
            ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.ItemForge.MacroFailed"));
          }
        }
        ui.notifications.info("SIMPLYSF2E.ItemForge.Created", { localize: true, format: { name: item.name }, escape: true });
        await item.sheet.render(true);
      } catch (err) {
        console.error(`${MODULE_ID} | created item presentation failed`, err);
        ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.ItemForge.CreatedPresentationFailed"));
      }
    } catch (err) {
      console.error(`${MODULE_ID} | item creation failed`, err);
      this.#error = String(err?.message ?? err ?? "");
      this._recordFailure(err, "item creation", this.#error);
    } finally {
      this.#busy = false;
      this._finishRun();
      await this.render();
    }
  }

  /** Copy the last failure's report with the form as read now. */
  static async #onCopyBugReport() {
    this.#readForm();
    return this._copyBugReport("Item Forge", { ...this.#input });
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
    this.#itemData = null;
    this.#runedPreview = null;
  }
}
