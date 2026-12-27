import { captureEncounterDraft, encounterDraftStoreKey, restoreEncounterDraft } from "./encounter-prep-drafts.mjs";
import { monsterDraftStoreKey, readMonsterDrafts, writeMonsterDrafts, captureMonsterDraft, restoreMonsterDraft } from "./monster-prep-drafts.mjs";
import { placeCreatedActors } from "./scene-placement.mjs";
import {
  MODULE_ID, SETTINGS, getSetting, getProviderAuthWarningKey, getProviderRequestConfig,
  authorizeApiKeyForCurrentBaseUrl, isLikelyKeylessLocalEndpoint
} from "./settings.mjs";
import { rememberedInput, restoreGeneratorInput } from "./generator-memory.mjs";
import {
  generateLoot, selectSpells,
  generatePCConcept, generatePCLoot, selectAncestryBackgroundClass, selectFeats, selectCharacterChoices,
  generateReskin, selectRerollPick, selectEquipment, selectLoot
} from "./ai.mjs";
import { generateCreature, generateEncounter, refineSpells, refineEquipment, refineLoot } from "./creature-pipeline.mjs";
import {
  getSpellCandidates, getSpellRepairCandidates, matchesSpellRepairSlot, getScrollSpellCandidates, getEquipmentCandidates,
  getLootCandidates, getDocument, getIndexEntry, getCandidateDocument, getPacksFor,
  getAncestryCandidates, getBackgroundCandidates, getClassCandidates, getHeritageCandidates, getFeatCandidates, getAbilityCandidates, sourceReadiness, describeMissingSources
} from "./compendium.mjs";
import {
  normalizeLoot, resolveEquipment, resolveLoot, createActor, applyTreasureBudget, equipmentValueGp, lootValueGp,
  parseCoins, parseScroll, slugify, dedupeLootAgainstEquipment, enforceNamedLootBudget, reskinActorData,
  rerollAbilityInto, adjustedLevel
} from "./builder.mjs";
import { normalizeReskin, reskinRenameTargets } from "./reskin.mjs";
import { relevelReskin, loadRelevelSources, clampRelevel } from "./relevel.mjs";
import { REROLL_KINDS, rerollTarget, rerollPool, applyRerollPick, rerollKeywords } from "./reroll.mjs";
import { gearPinKey, editableGearIndices, differentGear, replaceGear, gearDraft } from "./gear-pins.mjs";
import {
  normalizePCConcept, resolvePCConcept, resolveFeatPicks, createCharacterActor, pcStartingWealthGp, archetypeCasterPlan, resolveArchetypeBridges
} from "./pc-builder.mjs";
import { pcSpellcastingProfile, pcSpellPlan } from "./pc-tables.mjs";
import { reviewUnresolvedChoices } from "./choice-set.mjs";
import { treasureBudget, TREASURE_AMOUNT_MULTIPLIER } from "./tables.mjs";
import { gpToCredits } from "./currency.mjs";
import { getCustomPresets, findPreset, examplePrompt, randomBrief, presetPickerGroups } from "./presets.mjs";
import { ManagePresetsApp } from "./manage-presets-app.mjs";
import { SourcesConfigApp } from "./sources-app.mjs";
import { composeEncounter, creatureXP, rosterXP, THREATS } from "./encounter.mjs";
import { findBestiaryScaffold, scaffoldArt } from "./art.mjs";
import { assertComplete, completionManifest } from "./completion.mjs";
import { verifyCreatedActor } from "./post-create.mjs";
import { classSpellTradition, manualNotesContent, supportedClassCandidates, isCompletePCClass } from "./pc-support.mjs";
import { validateArchetypeSlotPlacement } from "./pc-prerequisites.mjs";
import { SpfApp, baseUrlCredentialWarning, bindPromptErrorClear } from "./app-base.mjs";
import { CONSOLE_HEIGHT, briefFoldContext, modeSlideFrom, windowPartsConfig } from "./window-parts.mjs";
import { progressView } from "./progress.mjs";
import { jevKeySource } from "./jev.mjs";
import { esc, escAi } from "./text.mjs";
import { statCheckForActor, describeStatCheck, hasSpellEntry } from "./stat-check.mjs";
import { moveToGeneratedFolder, generatedFolderId } from "./folders.mjs";
import { createHandout } from "./handout.mjs";
import { findRecent, forgetRecent, previewModeOf, previewNameOf, rememberRecent } from "./recent-generations.mjs";
import { rememberRun, selectComparison, snapshotPicks } from "./run-history.mjs";
import { lastRunTokenTotal } from "./tokens.mjs";
import { activeParty } from "./party.mjs";
import { emptyFeatSlots } from "./generator-context/rows.mjs";
import { buildCreaturePreviewContext } from "./generator-context/creature-preview.mjs";
import { buildEncounterPreviewContext } from "./generator-context/encounter-preview.mjs";
import { buildReskinPreviewContext, buildRelevelContext } from "./generator-context/reskin-context.mjs";
import {
  buildPCPreviewContext, multiclassPickerContext, archetypePlacementContext, skillReportContext
} from "./generator-context/pc-preview.mjs";
import { completionContext, buildRecentContext, buildRunHistoryContext } from "./generator-context/result-context.mjs";

async function rollbackActor(actor, labelKey) {
  if (!actor) return null;
  const label = game.i18n.localize(labelKey);
  try {
    await actor.delete();
    return null;
  } catch (cleanupErr) {
    console.warn(`${MODULE_ID} | failed to roll back ${label} "${actor.name}"`, cleanupErr);
    return game.i18n.format("SIMPLYSF2E.Generator.SurvivorDraft", { label, name: actor.name });
  }
}

/**
 * The prompt → preview → create dialog.
 */
export class GeneratorApp extends SpfApp {
  static DEFAULT_OPTIONS = {
    id: "simplysf2e-generator",
    tag: "form",
    classes: ["simplysf2e"],
    window: {
      title: "SIMPLYSF2E.Generator.Title",
      icon: "fa-solid fa-microchip",
      resizable: true
    },
    position: { width: 720, height: CONSOLE_HEIGHT },
    actions: {
      generate: GeneratorApp.#onGenerate,
      toggleBrief: GeneratorApp.#onToggleBrief,
      previewPlan: GeneratorApp.#onPreviewPlan,
      generateRandom: GeneratorApp.#onGenerateRandom,
      createActor: GeneratorApp.#onCreateActor,
      discard: GeneratorApp.#onDiscard,
      dismissCharacterReview: GeneratorApp.#onDismissCharacterReview,
      openReviewedCharacter: GeneratorApp.#onOpenReviewedCharacter,
      openCreatedActor: GeneratorApp.#onOpenCreatedActor,
      placeCreatedActors: GeneratorApp.#onPlaceCreatedActors,
      generateAnother: GeneratorApp.#onGenerateAnother,
      managePresets: GeneratorApp.#onManagePresets,
      levelUp: GeneratorApp.#onLevelUp,
      reskinLevelUp: GeneratorApp.#onReskinLevelUp,
      reskinLevelDown: GeneratorApp.#onReskinLevelDown,
      levelDown: GeneratorApp.#onLevelDown,
      partyUp: GeneratorApp.#onPartyUp,
      partyDown: GeneratorApp.#onPartyDown,
      useParty: GeneratorApp.#onUseParty,
      memberUp: GeneratorApp.#onMemberUp,
      memberDown: GeneratorApp.#onMemberDown,
      rerollLoot: GeneratorApp.#onRerollLoot,
      rerollEquipment: GeneratorApp.#onRerollEquipment,
      toggleGearPin: GeneratorApp.#onToggleGearPin,
      swapGear: GeneratorApp.#onSwapGear,
      swapAbility: GeneratorApp.#onSwapAbility,
      repairSpell: GeneratorApp.#onRepairSpell,
      rerollPick: GeneratorApp.#onRerollPick,
      authorizeApiKey: GeneratorApp.#onAuthorizeApiKey,
      configureProvider: GeneratorApp.#onConfigureProvider,
      configureSources: GeneratorApp.#onConfigureSources,
      testProvider: GeneratorApp.#onTestProvider,
      cancelGeneration: GeneratorApp.#onCancelGeneration,
      openRecent: GeneratorApp.#onOpenRecent,
      saveEncounterDraft() { return this.#savePrepDraft("encounter"); },
      saveMonsterDraft() { return this.#savePrepDraft("monster"); },
      openMonsterDraft: GeneratorApp.#onOpenPrepDraft,
      openEncounterDraft: GeneratorApp.#onOpenPrepDraft,
      deleteMonsterDraft: GeneratorApp.#onDeletePrepDraft,
      deleteEncounterDraft: GeneratorApp.#onDeletePrepDraft,
      forgetRecent: GeneratorApp.#onForgetRecent,
      replayRun: GeneratorApp.#onReplayRun,
      compareRun: GeneratorApp.#onCompareRun,
      copyBugReport: GeneratorApp.#onCopyBugReport
    }
  };

  static WINDOW_ID = "generator";

  /** The draft is on screen while a run works and a reroll changes one row, so only a new kind of card arrives. */
  static ARRIVE_AFTER_RUN = false;

  /** status, brief and result (window-parts.mjs); the body element that holds them scrolls. */
  static PARTS = windowPartsConfig("generator", MODULE_ID);

  /** Form values, kept across re-renders. */
  #input = {
    mode: "monster", prompt: "", level: 1, rarity: "common",
    allowSpellcasting: true, preset: "", partySize: 4, threat: "moderate",
    treasureAmount: "standard", rarityCap: "unique", multiclass: "none"
  };
  #modePrompts = { monster: "", npc: "", encounter: "", character: "", reskin: "" };
  /** Reskin mode: the dropped NPC ({uuid, name, img, level}) and the validated flavor. */
  #reskinSource = null;
  #reskinFlavor = null;
  /** Reskin mode: the copy's level (re-level; null = the source's level) and the source data for its preview. */
  #reskinLevel = null;
  #reskinData = null;
  #reskinRequest = 0;
  // Glossary sources behind the copy's filled abilities (relevel.mjs loadRelevelSources).
  #reskinSources = {};
  #busy = false;
  #busyMessage = null;
  /** Name and blurb of the creature draft, shown while the rest of the run continues. */
  #draftPreview = null;
  /** Inline prompt validation (D5): set when a generate is refused for an empty prompt. */
  #promptError = false;
  #error = null;
  #readinessOpen = false;
  /** Brief fold (window-parts.mjs `briefFoldContext`): whether the last idle render had a result, and the GM's own toggle since the last run. */
  #briefAuto = null;
  #briefOverride = null;
  /** Selector of what a finished reroll replaced; the next idle render of the result flashes it once. */
  #flashPick = null;
  /** The mode whose tile the selection marker was last drawn on. */
  #modeShown = null;
  #concept = null;
  #resolved = null;
  /** Encounter mode result: {name, budget, spent, members: [...]}. */
  #encounter = null;
  /** Character mode result: normalized PC concept + resolved documents. */
  #pcConcept = null;
  #pcResolved = null;
  /** Snapshot for the last created PC; UI-only, never written to actor flags. */
  #characterReview = null;
  /** Successful one-click result; UI-only and never persisted. */
  #created = null;
  #placing = false;
  /** Validated plan manifest retained only until it is presented after creation. */
  #manifest = null;
  /** Earlier previews the GM moved away from, newest first. In memory only:
   * a page reload clears them (recent-generations.mjs). */
  #recent = [];
  #recentSeq = 0;
  #draftOperation = false;
  #aiRuns = {};
  #runSeq = 0;
  #compareIds = {};
  /** Mode, level and time of the preview on screen, set when it was made. */
  #previewMeta = null;
  /** True while a one-click Generate is between its preview and its create. */
  #createPending = false;
  /** Bumped whenever a run, a recent-preview swap or a new reskin load takes over the preview. */
  #previewEpoch = 0;
  /** Serialises encounter member-count loot re-fits so quick clicks resolve in order. */
  #stepQueue = Promise.resolve();
  /** Names rerolled away from, per "kind:index" slot, so a reroll never swaps back. */
  #rerollRejected = new Map();
  #gearPins = new Set();
  /** Cycles the example placeholder; starts randomly so reopening varies. */
  #exampleTick = Math.floor(Math.random() * 5);
  /** JSON of the last remembered settings, so unchanged input is not re-saved. */
  #savedInputJson = null;
  /** True while a chat command is rendering the form before its run starts. */
  #chatPending = false;
  /** Preview-only samples leave the GM's remembered Generator inputs untouched. */
  #rememberInputSuspended = false;
  /** The reskin source the on-screen re-level box was rendered for. */
  #relevelShownFor = null;
  constructor(...args) {
    super(...args);
    // Isolated tests build the app without Foundry's settings.
    if (!globalThis.game?.settings) return;
    try {
      this.#input = restoreGeneratorInput(getSetting(SETTINGS.generatorInput), this.#input);
    } catch (err) {
      console.warn(`${MODULE_ID} | could not restore generator settings`, err);
    }
  }

  /** External programmatic input update (e.g. from chat command). */
  setInput(updates = {}) {
    this.#mergeInput(updates);
    this._skipFormReadOnce = true;   // show the merged input, do not read the old form back
    this.render();
  }

  /** Merge external updates into #input (level clamped to the mode's range). */
  #mergeInput(updates = {}) {
    // The chat command calls this right after render(true), which is async:
    // on first open there is no form to read yet.
    if (this.element) this.#readForm();
    const input = { ...this.#input, ...updates };
    if (input.mode !== this.#input.mode) this.#previewEpoch += 1;
    // A mode switch without a prompt shows that mode's own draft, never the
    // previous mode's text (#readForm keeps one draft per mode).
    if (input.mode !== this.#input.mode && typeof updates.prompt !== "string") {
      input.prompt = this.#modePrompts[input.mode] ?? "";
    }
    const [levelMin, levelMax] = ["monster", "npc"].includes(input.mode) ? [-1, 24] : [1, 20];
    const level = Math.round(Number(input.level));
    input.level = Number.isFinite(level) ? Math.min(levelMax, Math.max(levelMin, level)) : this.#input.level;
    this.#input = input;
    if (typeof updates.prompt === "string") this.#modePrompts[input.mode] = input.prompt;
    this.#rememberInput();
  }

  /** Chat/sample prompt: fill the form and start a preview (no Create). */
  async runFromChat(updates = {}, { remember = true, replay = null } = {}) {
    const previousRememberSuspension = this.#rememberInputSuspended;
    this.#rememberInputSuspended = previousRememberSuspension || !remember;
    if (this.#busy || this.#createPending || this.#chatPending) {
      try {
        ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.Chat.Busy"));
      } finally {
        this.#rememberInputSuspended = previousRememberSuspension;
      }
      return;
    }
    // Held across the render so a second command cannot slip in before the run starts.
    this.#chatPending = true;
    // A sample (remember: false) gives the GM's own input back when it ends.
    let gmInput = null;
    try {
      if (!remember) {
        if (this.element) this.#readForm();   // persisting is suspended here
        gmInput = { input: { ...this.#input }, modePrompts: { ...this.#modePrompts } };
      }
      this.#mergeInput(updates);
      this._skipFormReadOnce = true;   // show the merged input, do not read the old form back
      await this.render({ force: true });
      this.#chatPending = false;
      return await this.#runGeneration(false, { create: false, replay }); // preview only; the GM still clicks Create
    } finally {
      this.#chatPending = false;
      // Restore before persisting resumes, so the sample's values are never remembered.
      if (gmInput) this.#restoreAfterSample(gmInput);
      this.#rememberInputSuspended = previousRememberSuspension;
    }
  }

  /**
   * After a sample run: the GM's own fields and drafts come back, so their
   * next click cannot remember the sample's level, preset or rarity. The
   * mode stays the sample's, because each mode shows only its own preview
   * and the GM asked to see this one.
   */
  #restoreAfterSample({ input, modePrompts }) {
    const mode = this.#input.mode;
    this.#modePrompts = modePrompts;
    const [levelMin, levelMax] = ["monster", "npc"].includes(mode) ? [-1, 24] : [1, 20];
    this.#input = {
      ...input,
      mode,
      prompt: modePrompts[mode] ?? "",
      level: Math.min(levelMax, Math.max(levelMin, input.level))
    };
    this._skipFormReadOnce = true;   // show the restored input, do not read the sample's form back
    this.render().catch((err) => console.warn(`${MODULE_ID} | could not show the restored Generator input`, err));
  }


  /** Status-bar profile select. Tests that stub SpfApp still get a select. */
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

  /** Party, threat and level as the form shows them, so the quote matches the next click. */
  #encounterPlan() {
    const levelRaw = Number(this.element?.querySelector?.('[name="level"]')?.value);
    const partyRaw = Number(this.element?.querySelector?.('[name="partySize"]')?.value);
    const threat = this.element?.querySelector?.('[name="threat"]')?.value;
    return {
      level: Number.isFinite(levelRaw) ? Math.min(20, Math.max(1, Math.round(levelRaw))) : this.#input.level,
      partySize: Number.isFinite(partyRaw) ? Math.min(8, Math.max(1, Math.round(partyRaw))) : this.#input.partySize,
      threat: Object.hasOwn(THREATS, threat) ? threat : this.#input.threat
    };
  }

  #runQuote() {
    if (this.#input.mode === "encounter" || typeof this._modeQuote !== "function") return null;
    const box = this.element?.querySelector?.('[name="allowSpellcasting"]');
    const spellcasting = box ? Boolean(box.checked) : Boolean(this.#input.allowSpellcasting);
    return this.#quoteForResult(this._modeQuote(this.#input.mode, { spellcasting }));
  }

  #quoteForResult(quote) {
    if (!quote) return null;
    const mode = this.#input.mode;
    const showing = Boolean(this.#created || this.#characterReview)
      || (mode === "encounter" && this.#encounter)
      || (mode === "character" && this.#pcConcept)
      || (mode === "reskin" && this.#reskinFlavor)
      || this.#creaturePreviewActive();
    return showing ? { ...quote, next: true } : quote;
  }

  #encounterQuote() {
    if (this.#input.mode !== "encounter" || typeof this._encounterQuoteText !== "function") return null;
    const plan = this.#encounterPlan();
    try {
      const composition = composeEncounter(plan.threat, plan.partySize, plan.level);
      const creatures = composition.members.reduce((sum, member) => sum + member.count, 0);
      return this.#quoteForResult(this._encounterQuoteText({ creatures, groups: composition.members.length }));
    } catch {
      return this.#quoteForResult(this._encounterQuoteText({ impossible: true }));
    }
  }

  #paintEncounterQuote() {
    const node = this.element?.querySelector?.("[data-encounter-quote]");
    const quote = this.#encounterQuote();
    if (!node || !quote) return;
    const span = node.querySelector(".spf-quote-text");
    if (span) span.textContent = quote.text;
    node.classList.toggle("spf-encounter-quote-over", quote.over);
    const icon = node.querySelector("i");
    if (icon) icon.className = `fa-solid ${quote.over ? "fa-triangle-exclamation" : "fa-coins"}`;
  }

  #paintRunQuote() {
    const node = this.element?.querySelector?.("[data-run-quote]");
    const quote = this.#runQuote();
    if (!node || !quote) return;
    const span = node.querySelector(".spf-quote-text");
    if (span) span.textContent = quote.text;
    node.classList.toggle("spf-encounter-quote-over", quote.over);
  }

  async _switchCostProfile(id) {
    await super._switchCostProfile(id);
    this.#paintEncounterQuote();
  }

  async _prepareContext() {
    const authState = getProviderRequestConfig();
    const authWarningKey = getProviderAuthWarningKey(authState);
    // Reskin copies an existing creature and grounds nothing against packs.
    const sources = globalThis.game?.packs && this.#input.mode !== "reskin" ? sourceReadiness(this.#input.mode, {
      allowSpellcasting: this.#input.allowSpellcasting
    }) : null;
    const presetGroups = presetPickerGroups(this.#input.preset, getCustomPresets());
    this.#input.preset = presetGroups.selectedId;
    const creaturePreviewActive = this.#creaturePreviewActive();
    const context = {
      input: this.#input,
      busy: this.#busy,
      busyMessage: this.#busyMessage,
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
      sourcesReady: sources?.ready ?? true,
      jevSource: jevKeySource(),
      sourcePackCount: sources?.packCount ?? 0,
      sourceMissing: describeMissingSources(sources?.missing),
      readinessOpen: this.#readinessOpen,
      canAuthorizeApiKey: Boolean(
        authState.baseUrl && authState.hasConfiguredApiKey && !authState.apiKeyIsBound && !authState.apiKeyInsecure
      ),
      model: authState.model,
      ...this.#costProfileContext(),
      rarities: [
        { value: "common", label: "SIMPLYSF2E.Rarity.Common" },
        { value: "uncommon", label: "SIMPLYSF2E.Rarity.Uncommon" },
        { value: "rare", label: "SIMPLYSF2E.Rarity.Rare" },
        { value: "unique", label: "SIMPLYSF2E.Rarity.Unique" }
      ],
      promptPlaceholder: `${game.i18n.localize("SIMPLYSF2E.Generator.PromptExample")} ${examplePrompt(this.#input.preset, this.#exampleTick)}...`,
      nonePresetSelected: !presetGroups.selectedId,
      standardPresets: presetGroups.standard.map((p) => ({
        id: p.id,
        label: game.i18n.localize(p.nameKey),
        selected: p.selected
      })),
      archetypePresets: (presetGroups.archetypes ?? []).map((p) => ({
        id: p.id,
        label: game.i18n.localize(p.nameKey),
        selected: p.selected
      })),
      customPresets: presetGroups.custom.map((p) => ({
        id: p.id,
        label: p.name,
        selected: p.selected
      })),
      encounterMode: this.#input.mode === "encounter",
      encounterQuote: this.#encounterQuote(),
      runQuote: this.#runQuote(),
      party: this.#input.mode === "encounter" ? activeParty() : null,
      characterMode: this.#input.mode === "character",
      monsterMode: this.#input.mode === "monster",
      npcMode: this.#input.mode === "npc",
      reskinMode: this.#input.mode === "reskin",
      reskinSource: this.#reskinSource,
      reskinRelevel: this.#input.mode === "reskin" ? this.#buildRelevelContext() : null,
      reskinPreview: this.#input.mode === "reskin" ? this.#buildReskinPreviewContext() : null,
      randomTooltipKey: {
        monster: "SIMPLYSF2E.Generator.RandomTooltip",
        npc: "SIMPLYSF2E.Generator.RandomNpcTooltip",
        encounter: "SIMPLYSF2E.Generator.RandomEncounterTooltip",
        character: "SIMPLYSF2E.Generator.RandomCharacterTooltip"
      }[this.#input.mode] ?? "SIMPLYSF2E.Generator.RandomTooltip",
      levelMin: ["monster", "npc"].includes(this.#input.mode) ? -1 : 1,
      levelMax: ["monster", "npc"].includes(this.#input.mode) ? 24 : 20,
      threats: Object.keys(THREATS).map((key) => ({
        value: key,
        label: `SIMPLYSF2E.Threat.${key.charAt(0).toUpperCase()}${key.slice(1)}`,
        selected: this.#input.threat === key
      })),
      treasureAmounts: Object.keys(TREASURE_AMOUNT_MULTIPLIER).map((key) => ({
        value: key,
        label: `SIMPLYSF2E.TreasureAmount.${key.charAt(0).toUpperCase()}${key.slice(1)}`,
        selected: this.#input.treasureAmount === key
      })),
      // Keep each mode's previous result available when the GM switches back,
      // but never render an incompatible preview under the active form.
      preview: creaturePreviewActive ? this.#buildPreviewContext() : null,
      draftPreview: this.#busy && this.#draftPreview && !creaturePreviewActive ? this.#draftPreview : null,
      creatureBlockers: creaturePreviewActive
        ? this.#manifest?.unresolved?.map(({ name }) => name).join(", ") ?? "" : "",
      encounterPreview: this.#input.mode === "encounter" ? this.#buildEncounterPreviewContext() : null,
      pcPreview: this.#input.mode === "character" ? this.#buildPCPreviewContext() : null,
      multiclassPicker: this.#input.mode === "character" && this.#freeArchetypeOn() ? this.#multiclassPickerContext() : null,
      characterReview: this.#characterReview,
      created: this.#created,
      placing: this.#placing,
      recent: this.#buildRecentContext(),
      monsterDrafts: this.#draftList("monster"),
      encounterDrafts: this.#input.mode === "encounter" ? this.#draftList("encounter") : [],
      canSaveEncounterDraft: Boolean(game.user?.isGM && this.#input.mode === "encounter"
        && this.#encounter?.members.some((member) => member.count > 0)),
      canSaveMonsterDraft: Boolean(game.user?.isGM && this.#input.mode === "monster"
        && this.#previewMeta?.mode === "monster" && this.#manifest?.complete),
      runHistory: this.#aiRuns[this.#input.mode]?.length
        ? buildRunHistoryContext(this.#aiRuns[this.#input.mode], this.#compareIds[this.#input.mode] ?? []) : null,
      tokenReport: this._buildTokenReport(),
      // Presentation only: show the getting-started panel when the active
      // mode has no result (busy/error states render their own blocks).
      showEmptyState: !this.#busy && !this.#error && !this.#characterReview && !this.#created
        && !creaturePreviewActive
        && !(this.#input.mode === "encounter" && this.#encounter)
        && !(this.#input.mode === "character" && this.#pcConcept)
        && !(this.#input.mode === "reskin" && this.#reskinFlavor)
    };
    context.briefFold = briefFoldContext(context, { auto: this.#briefAuto, override: this.#briefOverride });
    if (!this.#busy) this.#briefAuto = context.briefFold.hasResult;
    return context;
  }

  #buildReskinPreviewContext() {
    return buildReskinPreviewContext(this.#reskinFlavor, this.#reskinSource, this.#reskinTargetLevel());
  }


  /** The copy's level: the GM's re-level choice, else the source's own level. */
  #reskinTargetLevel() {
    return this.#reskinLevel ?? this.#reskinSource?.level ?? 0;
  }

  /** Re-level controls and the before/after rows for the loaded NPC (relevel.mjs). */
  #buildRelevelContext() {
    return buildRelevelContext(this.#reskinSource, this.#reskinTargetLevel(), this.#reskinData, this.#reskinSources);
  }

  /** Free Archetype is the campaign rule multiclass depends on; read it live, and treat an unreadable setting as off. */
  #freeArchetypeOn() {
    try {
      return Boolean(getSetting(SETTINGS.freeArchetype));
    } catch (err) {
      console.warn(`${MODULE_ID} | could not read the Free Archetype setting; multiclass stays off`, err);
      return false;
    }
  }

  /** Multiclass picker options: None, Let the AI decide, then each supported class. */
  #multiclassPickerContext() {
    return multiclassPickerContext(this.#input.multiclass);
  }

  #buildPCPreviewContext() {
    return buildPCPreviewContext(this.#pcConcept, this.#pcResolved);
  }

  /**
   * Stat check after Create: compare each new NPC's prepared sheet with the
   * preview and the GM Core range. Report only, after the commit, so it can
   * never roll back or block a creation. When something is off, the GM also
   * gets a chat whisper that outlives this window.
   * @param {{concept: object, resolved: object, actor: object}[]} pairs
   */
  static #statCheckContext(pairs) {
    try {
      const creatures = pairs.map(({ concept, resolved, actor }) => describeStatCheck(actor.name,
        statCheckForActor(concept, actor, { spellEntry: hasSpellEntry(concept, resolved) }), game.i18n));
      const problems = creatures.reduce((sum, creature) => sum + creature.problems, 0);
      if (problems) {
        try { GeneratorApp.#whisperStatCheck(creatures.filter((creature) => creature.problems)); }
        catch (err) { console.warn(`${MODULE_ID} | could not whisper the stat check`, err); }
      }
      return { creatures, problems, total: creatures.reduce((sum, creature) => sum + creature.total, 0), failed: null };
    } catch (err) {
      console.warn(`${MODULE_ID} | stat check failed`, err);
      return { creatures: [], problems: 0, total: 0, failed: game.i18n.localize("SIMPLYSF2E.StatCheck.Failed") };
    }
  }

  static #whisperStatCheck(creatures) {
    const body = creatures.map((creature) => `<p><strong>${escAi(creature.summary)}</strong></p><ul>${
      creature.rows.filter((row) => row.status !== "ok").map((row) => `<li>${escAi(row.text)}</li>`).join("")
    }</ul>`).join("");
    ChatMessage.create({
      content: `<p>${esc(game.i18n.localize("SIMPLYSF2E.StatCheck.ChatIntro"))}</p>${body}`,
      whisper: game.users.filter((user) => user.isGM).map((user) => user.id)
    }).catch((err) => console.warn(`${MODULE_ID} | could not whisper the stat check`, err));
  }

  #buildEncounterPreviewContext() {
    return buildEncounterPreviewContext(this.#encounter);
  }


  #buildPreviewContext() {
    return buildCreaturePreviewContext(this.#concept, this.#resolved, this.#gearPins, {
      canSwapAbility: this.#manifest?.mode === "monster"
    });
  }

  #creaturePreviewActive() {
    const mode = this.#input.mode;
    const previewMode = this.#previewMeta?.mode ?? this.#manifest?.mode ?? mode;
    return Boolean(this.#concept && this.#resolved && (mode === "monster" || mode === "npc") && previewMode === mode);
  }


  /** Read the current form inputs into #input. */
  #readForm() {
    const form = this.element;
    const previousMode = this.#input.mode;
    // Preserve each mode's draft independently. Creature descriptions,
    // encounter themes, and character briefs are not interchangeable, but a
    // GM switching back should not lose unfinished text.
    const promptEl = form.querySelector('[name="prompt"]');
    const renderedPrompt = promptEl ? promptEl.value : this.#input.prompt;
    if (promptEl) this.#modePrompts[previousMode] = renderedPrompt;
    const mode = form.querySelector('[name="mode"]:checked')?.value ?? this.#input.mode;
    if (mode !== previousMode) this.#previewEpoch += 1;
    const prompt = mode === previousMode ? renderedPrompt : (this.#modePrompts[mode] ?? "");
    this.#modePrompts[mode] = prompt;
    // Clamp to the mode's own range, the same way partySize is clamped below:
    // only Single mode's creature level goes -1..24, and a level left over
    // from a previous mode would otherwise be sent verbatim to the AI prompt
    // (the concept is clamped later; the prompt text was not).
    const [levelMin, levelMax] = ["monster", "npc"].includes(mode) ? [-1, 24] : [1, 20];
    // Reskin mode renders no level control; keep the GM's level for the
    // other modes instead of resetting it.
    const levelEl = form.querySelector('[name="level"]');
    const rawLevel = String(levelEl?.value ?? "").trim() === "" ? NaN : Number(levelEl.value);
    const level = !levelEl ? this.#input.level
      : Math.min(levelMax, Math.max(levelMin, Number.isNaN(rawLevel) ? 1 : Math.round(rawLevel)));
    const rarity = form.querySelector('[name="rarity"]')?.value ?? this.#input.rarity;
    const allowSpellcasting = form.querySelector('[name="allowSpellcasting"]')?.checked ?? this.#input.allowSpellcasting;
    const preset = form.querySelector('[name="preset"]')?.value ?? this.#input.preset;
    // partySize is only rendered in Encounter mode ({{#if encounterMode}} in
    // generator-brief.hbs) — outside that mode the selector is null, so fall back
    // to the prior #input value like every other optional field here, not a
    // literal default that would silently discard the GM's saved party size.
    const partySizeEl = form.querySelector('[name="partySize"]');
    const rawPartySize = partySizeEl && String(partySizeEl.value ?? "").trim() !== "" ? Number(partySizeEl.value) : NaN;
    const partySize = partySizeEl
      ? Math.min(8, Math.max(1, Number.isNaN(rawPartySize) ? this.#input.partySize : Math.round(rawPartySize)))
      : this.#input.partySize;
    const threat = form.querySelector('[name="threat"]')?.value ?? this.#input.threat;
    const treasureAmount = form.querySelector('[name="treasureAmount"]')?.value ?? this.#input.treasureAmount;
    const rarityCap = form.querySelector('[name="rarityCap"]')?.value ?? this.#input.rarityCap;
    const multiclass = form.querySelector('[name="multiclass"]')?.value ?? this.#input.multiclass;
    const rawAdj = form.querySelector('[name="adjustment"]')?.value ?? this.#input.adjustment;
    const adjustment = rawAdj === "elite" || rawAdj === "weak" ? rawAdj : null;
    const reskinLevelEl = form.querySelector('[name="reskinLevel"]');
    // A box rendered for an earlier source (a drop still loading) is not this source's level.
    if (reskinLevelEl && this.#reskinSource && this.#relevelShownFor === this.#reskinSource) {
      const reskinLevel = clampRelevel(reskinLevelEl.value, this.#reskinTargetLevel());
      this.#reskinLevel = reskinLevel === this.#reskinSource.level ? null : reskinLevel;
    }
    this.#input = { mode, prompt, level, rarity, adjustment, allowSpellcasting, preset, partySize, threat, treasureAmount, rarityCap, multiclass };
    this.#rememberInput();
  }

  /** Save the remembered settings (never the prompt) to this browser's client setting. */
  #rememberInput() {
    if (this.#rememberInputSuspended) return;
    const json = JSON.stringify(rememberedInput(this.#input));
    if (json === this.#savedInputJson) return;
    this.#savedInputJson = json;
    try {
      Promise.resolve(game.settings.set(MODULE_ID, SETTINGS.generatorInput, JSON.parse(json)))
        .catch((err) => console.warn(`${MODULE_ID} | could not save generator settings`, err));
    } catch (err) {
      console.warn(`${MODULE_ID} | could not save generator settings`, err);
    }
  }

  _preserveForm() {
    this.#readForm();
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    this.element?.classList?.toggle("spf-busy", Boolean(context?.busy));
  }

  /**
   * Listeners of a part that was just rendered. The status part carries the
   * readiness fold; the brief re-renders when the preset or mode changes so
   * the Random/Encounter forms and the cycling example placeholder track them.
   */
  _onPartRendered(partId, element) {
    super._onPartRendered?.(partId, element);
    if (partId === "status") {
      element.querySelector("details[data-readiness]")?.addEventListener("toggle", (event) => {
        this.#readinessOpen = event.currentTarget.open;
      });
      return;
    }
    if (partId === "result") {
      this.#playFlash(element);
      for (const select of element.querySelectorAll("[data-member-adjustment]")) {
        select.addEventListener("change", () => this.#setMemberAdjustment(select));
      }
    }
    if (partId !== "brief") return;
    bindPromptErrorClear(element, () => { this.#promptError = false; });
    this.#playModeSlide(element);
    const paintQuote = () => this.#paintEncounterQuote();
    element.querySelector('[name="partySize"]')?.addEventListener("input", paintQuote);
    element.querySelector('[name="level"]')?.addEventListener("input", paintQuote);
    element.querySelector('[name="threat"]')?.addEventListener("change", paintQuote);
    element.querySelector('[name="allowSpellcasting"]')?.addEventListener?.("change", () => this.#paintRunQuote());
    // The re-level box on screen now belongs to this source.
    this.#relevelShownFor = this.#reskinSource;
    element.querySelector('select[name="preset"]')?.addEventListener("change", () => {
      this.#readForm();
      // Restore the preset's saved generator defaults into the live form —
      // only the fields the preset actually defines (built-ins and older
      // customs carry none, so the GM's current values stay put).
      const preset = findPreset(this.#input.preset);
      if (preset) {
        if (preset.rarity) this.#input.rarity = preset.rarity;
        if (typeof preset.allowSpellcasting === "boolean") this.#input.allowSpellcasting = preset.allowSpellcasting;
        if (preset.treasureAmount) this.#input.treasureAmount = preset.treasureAmount;
      }
      this.#exampleTick++;
      this._skipFormReadOnce = true;   // show the preset's defaults, do not read the old form back
      this.render({ parts: ["brief"] });
    });
    // The render reads the form first, so the new re-level is kept.
    element.querySelector('input[name="reskinLevel"]')?.addEventListener("change", () => this.render({ parts: ["brief", "result"] }));
    const dropZone = element.querySelector("[data-reskin-drop]");
    if (dropZone) {
      dropZone.addEventListener("dragover", (event) => {
        event.preventDefault();
        dropZone.classList.add("spf-drag-over");
      });
      dropZone.addEventListener("dragleave", () => dropZone.classList.remove("spf-drag-over"));
      dropZone.addEventListener("drop", (event) => {
        event.preventDefault();
        dropZone.classList.remove("spf-drag-over");
        this.#onReskinDrop(event);
      });
    }
    for (const radio of element.querySelectorAll('input[name="mode"]')) {
      radio.addEventListener("change", async () => {
        this.#readForm();
        const selectedMode = this.#input.mode;
        // The prompt box still holds the previous mode's draft: do not read it back as this mode's.
        this._skipFormReadOnce = true;
        await this.render();
        // Foundry focuses the first hidden radio after an application render.
        // Restore focus to the mode the GM actually selected so Monster does
        // not receive a second, misleading focus highlight.
        if (this.#input.mode === selectedMode) {
          this.element.querySelector('[name="mode"]:checked')?.focus({ preventScroll: true });
        }
      });
    }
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

  /** Open the shared Compendium Sources settings app (same as the forge's gear). */
  static #onConfigureSources() {
    this.#readForm();
    SourcesConfigApp.open();
  }

  static async #onTestProvider(_event, target) {
    await this._testProvider(target);
  }

  static #onLevelDown() {
    this.#stepLevel(-1);
  }

  static #onReskinLevelUp() {
    this.#stepReskinLevel(1);
  }

  static #onReskinLevelDown() {
    this.#stepReskinLevel(-1);
  }

  /** Re-level stepper: the copy's level, within the GM Core tables' range. */
  #stepReskinLevel(delta) {
    if (this.#busy || !this.#reskinSource) return;
    this.#readForm();
    const level = clampRelevel(this.#reskinTargetLevel() + delta, this.#reskinTargetLevel());
    this.#reskinLevel = level === this.#reskinSource.level ? null : level;
    this._skipFormReadOnce = true;   // the re-level box still shows the old level
    this.render({ parts: ["brief", "result"] });
  }

  static async #onMemberUp(_event, target) {
    await this.#stepMemberCount(Number(target.dataset.index), 1);
  }

  static async #onMemberDown(_event, target) {
    await this.#stepMemberCount(Number(target.dataset.index), -1);
  }

  /**
   * Adjust a member's count (0 = skip it). Queue the local loot re-fit and
   * commit the count, loot and math together, in click order.
   */
  #stepMemberCount(index, delta) {
    const encounter = this.#encounter;
    const member = encounter?.members?.[index];
    if (this.#busy || this.#createPending || !member) return Promise.resolve();
    const run = this.#stepQueue.then(() => this.#refitMemberLoot(encounter, member, delta));
    this.#stepQueue = run.catch(() => {});
    return run;
  }

  async #setMemberAdjustment(select) {
    const encounter = this.#encounter;
    const index = Number(select.dataset.memberAdjustment);
    const member = encounter?.members?.[index];
    const adjustment = select.value;
    if (this.#busy || this.#createPending || !member || !["", "elite", "weak"].includes(adjustment)) return;
    member.concept = { ...member.concept, adjustment: adjustment || null };
    member.xpEach = creatureXP(adjustedLevel(member.concept.level, adjustment), encounter.partyLevel);
    encounter.spent = rosterXP(encounter.members);
    await this.render({ parts: ["result"] });
    if (this.#encounter === encounter) {
      this.element?.querySelector(`[data-member-adjustment="${index}"]`)?.focus({ preventScroll: true });
    }
  }

  /** A group's treasure share stays constant while its per-copy split changes. */
  async #refitMemberLoot(encounter, member, delta) {
    if (this.#encounter !== encounter) return;
    const count = Math.min(8, Math.max(0, member.count + delta));
    if (count === member.count) return;
    if (member.treasureGroupBudget != null) {
      const budget = member.treasureGroupBudget / Math.max(count, 1);
      const loot = await applyTreasureBudget(member.resolved.loot.map((line) => ({ ...line })), budget);
      if (this.#encounter !== encounter) return;
      member.treasureBudgetEach = budget;
      member.resolved.loot = loot;
      member.treasureEach = lootValueGp(loot);
    }
    member.count = count;
    encounter.spent = rosterXP(encounter.members);
    // Both treasure totals are per-creature × count, which now nets back to
    // each group's constant share regardless of how the stepper is set.
    encounter.treasureBudget = encounter.members.reduce((sum, m) => sum + m.count * (m.treasureBudgetEach ?? 0), 0);
    encounter.treasureSpent = encounter.members.reduce((sum, m) => sum + m.count * (m.treasureEach ?? 0), 0);
    // Counts and totals live in the preview: the form the GM may be typing in is left alone.
    await this.render({ parts: ["result"] });
  }

  #stepLevel(delta) {
    const input = this.element.querySelector('input[name="level"]');
    if (!input) return;
    const current = Number.parseInt(input.value, 10);
    // Party Level (encounter mode) and Character level are both PC levels,
    // 1-20; only Single mode's creature Level goes -1..24.
    const [min, max] = ["monster", "npc"].includes(this.#input.mode) ? [-1, 24] : [1, 20];
    input.value = Math.min(max, Math.max(min, (Number.isNaN(current) ? 1 : current) + delta));
    this.#paintEncounterQuote();
  }

  static #onPartyUp() {
    this.#stepParty(1);
  }

  static #onPartyDown() {
    this.#stepParty(-1);
  }

  /** Fill Party level and size from the world's active party (Encounter mode). */
  static async #onUseParty() {
    if (this.#busy || this.#createPending) return;
    this.#readForm();
    const party = activeParty();
    if (!party) {
      ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.Party.None"));
      return;
    }
    this.#input.level = party.level;
    this.#input.partySize = party.size;
    ui.notifications.info(game.i18n.format("SIMPLYSF2E.Party.Filled", { name: party.name }));
    this._skipFormReadOnce = true;   // show the party's level and size, do not read the old form back
    await this.render({ parts: ["brief"] });
  }

  #stepParty(delta) {
    const input = this.element.querySelector('input[name="partySize"]');
    if (!input) return;
    const current = Number.parseInt(input.value, 10);
    input.value = Math.min(8, Math.max(1, (Number.isNaN(current) ? 4 : current) + delta));
    this.#paintEncounterQuote();
  }

  static async #onCancelGeneration() {
    this._cancelGeneration();
  }

  #noteGenerationFailure(err, label) {
    if (err?.cancelled) console.warn(`${MODULE_ID} | ${label} cancelled`);
    else console.error(`${MODULE_ID} | ${label} failed`, err);
    this.#error = err?.message ?? String(err);
    this._recordFailure(err, label, this.#error);
  }

  /** Copy the last failure's report; the form as read now stands in for the run's input. */
  static async #onCopyBugReport() {
    this.#readForm();
    const input = { ...this.#input };
    if (input.mode === "reskin") {
      input.reskinSource = this.#reskinSource?.name ?? null;
      input.reskinLevel = this.#reskinTargetLevel();
    }
    return this._copyBugReport("Generator", input);
  }

  /**
   * Motion "slide": after a mode switch the selection marker starts from the
   * tile it left. Only a custom property and a class are set; the tiles are
   * already in their final state, so nothing waits for it.
   */
  #playModeSlide(element) {
    const toggle = element.querySelector?.(".spf-mode-toggle");
    const mode = toggle?.querySelector?.('input[name="mode"]:checked')?.value ?? null;
    const from = modeSlideFrom(this.#modeShown, mode);
    this.#modeShown = mode;
    if (from === null) return;
    toggle.style.setProperty("--spf-mode-from", String(from));
    toggle.classList.add("spf-slide");
  }

  /**
   * Motion "flash": after a reroll, light the row it replaced once (the loot
   * list after Reroll loot). Only a class is added; nothing waits for it, and
   * a failed or cancelled reroll leaves nothing to flash.
   */
  #playFlash(element) {
    if (this.#busy || !this.#flashPick) return;
    const selector = this.#flashPick;
    this.#flashPick = null;
    const hit = element.querySelector?.(selector);
    const row = hit?.matches?.("button") ? hit.closest("li, .spf-unmatched-pick") : hit;
    row?.classList?.add("spf-flash");
  }

  /**
   * Fold or unfold the brief by hand. Only classes and text change, so the
   * form keeps its values and focus and nothing is re-rendered. The choice
   * holds until the next run or create ends (`#endBusy`).
   */
  static #onToggleBrief(_event, target) {
    const brief = target?.closest?.(".spf-inputs");
    if (!brief) return;
    const collapsed = !brief.classList.contains("spf-brief-collapsed");
    this.#briefOverride = collapsed;
    brief.classList.toggle("spf-brief-collapsed", collapsed);
    target.setAttribute("aria-expanded", String(!collapsed));
    const body = brief.querySelector(".spf-brief-body");
    if (collapsed) {
      // The summary line repeats what the form holds now, not what it held at the last render.
      const prompt = brief.querySelector("[name='prompt']")?.value?.trim() ?? "";
      const level = brief.querySelector("[name='level']")?.value;
      const promptLine = brief.querySelector(".spf-brief-prompt");
      if (promptLine) promptLine.textContent = prompt;
      const levelValue = brief.querySelector(".spf-brief-level-value");
      if (levelValue && level !== undefined && level !== "") levelValue.textContent = level;
    } else if (body) {
      // Motion "unfold": the form fades in once; the class restarts the animation on each open.
      body.classList.remove("spf-unfold");
      void body.offsetWidth;
      body.classList.add("spf-unfold");
    }
  }

  static async #onGenerate() {
    return this.#runGeneration(false, { create: true });
  }

  /** Generate and validate without writing to the world. */
  static async #onPreviewPlan() {
    return this.#runGeneration(false, { create: false });
  }

  /** The dice button in every mode: same preview pipeline, module-rolled
   * surprise brief as the prompt. Ignores whatever the GM typed. */
  static async #onGenerateRandom() {
    return this.#runGeneration(true, { create: false });
  }

  #assertGenerationReady() {
    const warning = getProviderAuthWarningKey(getProviderRequestConfig());
    if (warning) {
      ui.notifications.warn(game.i18n.localize(warning));
      return false;
    }
    // Free Archetype archetype slots are validated staged (candidate-time
    // prerequisite filtering plus post-resolution placement checks below),
    // so level-2+ variant generation proceeds; unprovable placements fail
    // closed into the completion manifest instead of a pre-provider stop.
    // Isolated production-path tests intentionally do not construct Foundry's
    // pack collection; a live world always has it and receives this preflight.
    if (!globalThis.game?.packs || this.#input.mode === "reskin") return true;
    const sources = sourceReadiness(this.#input.mode, { allowSpellcasting: this.#input.allowSpellcasting });
    if (!sources.ready) {
      ui.notifications.warn(game.i18n.format("SIMPLYSF2E.Generator.SourcesMissing", {
        categories: describeMissingSources(sources.missing)
      }));
      return false;
    }
    return true;
  }

  async #runGeneration(isRandom, options = {}) {
    if (this.#busy || this.#createPending || this.#chatPending) return;
    // One-click Generate keeps the fresh preview locked between the run's
    // last render and its create, so Recent previews cannot swap it out.
    this.#createPending = Boolean(options.create);
    try {
      return await this.#runGenerationSteps(isRandom, options);
    } finally {
      this.#createPending = false;
    }
  }

  async #runGenerationSteps(isRandom, { create = false, replay = null } = {}) {
    this.#readForm();
    if (!this.#assertGenerationReady()) return;
    if (this.#input.mode === "reskin") {
      const fresh = await this.#generateReskin(replay);
      if (create && fresh && this.#reskinFlavor && !this.#error) await this.#createReskinActor();
      return;
    }
    if (this.#input.mode === "character") {
      const fresh = await this.#generatePC(isRandom, replay);
      if (create && fresh && this.#pcConcept && !this.#error) await this.#createCharacterActor();
      return;
    }
    if (this.#input.mode === "encounter") {
      await this.#generateEncounter(isRandom, replay);
      if (create && this.#encounter && !this.#error) await this.#createEncounterActors({ fromRun: true });
      return;
    }
    if (!isRandom && !this.#input.prompt.trim() && !replay) {
      await this.#failEmptyPrompt();
      return;
    }
    this.#promptError = false;
    this.#stashPreview();
    this.#beginBusy();
    this.#error = null;
    this.#created = null;
    this.#manifest = null;
    this.#rerollRejected.clear();
    this.#encounter = null;
    this.#pcConcept = null;
    this.#pcResolved = null;
    this._tokenUsage = [];
    let signal;
    try {
      signal = this._beginProgress([
        ["concept", game.i18n.localize("SIMPLYSF2E.Progress.Concept")],
        ...(this.#input.allowSpellcasting ? [["spells", game.i18n.localize("SIMPLYSF2E.Progress.Spells")]] : []),
        ["abilities", game.i18n.localize("SIMPLYSF2E.Progress.Abilities")],
        ["feats", game.i18n.localize("SIMPLYSF2E.Progress.Feats")],
        ["equipment", game.i18n.localize("SIMPLYSF2E.Progress.Equipment")],
        ["loot", game.i18n.localize("SIMPLYSF2E.Progress.Loot")],
        ["match", game.i18n.localize("SIMPLYSF2E.Progress.Match")]
      ]);
      const run = this.#beginAIRecord(isRandom ? randomBrief(this.#input.mode) : this.#input.prompt, isRandom, replay);
      const { concept, resolved, manifest } = await generateCreature({
        mode: this.#input.mode,
        prompt: run.recipe.input.prompt,
        level: this.#input.level,
        rarity: this.#input.rarity,
        allowSpellcasting: this.#input.allowSpellcasting,
        allowSpellRepair: true,
        adjustment: this.#input.adjustment ?? null,
        // Random mode rolls a fresh local brief each generation, so
        // Regenerate gives a genuinely different creature every time.
        preset: run.recipe.preset,
        treasureAmount: this.#input.treasureAmount,
        ...this.#creatureContext(signal),
        // The draft is shown as soon as it exists, before its grounding steps.
        onDraft: async (concept) => {
          this.#concept = concept;
          this.#draftPreview = {
            name: concept?.name ?? "",
            blurb: concept?.blurb ?? ""
          };
          await this.render({ parts: ["result"] });
        },
        onStep: (id, state) => {
          if (state.concept) this.#concept = state.concept;
          return this._setStep(id);
        }
      });
      this.#concept = concept;
      this.#resolved = resolved;
      this.#manifest = manifest;
      this.#markPreview(run);
      console.debug(`${MODULE_ID} | token usage`, this._tokenUsage);
    } catch (err) {
      this.#noteGenerationFailure(err, "generation");
      this.#concept = null;
      this.#resolved = null;
      this.#manifest = null;
    } finally {
      this.#endBusy({ finishRun: true });
      await this.render();
    }
    if (create && this.#manifest?.complete && !this.#error) await GeneratorApp.#onCreateActor.call(this);
  }

  /**
   * Encounter mode: the module fixes the composition to the XP budget, the
   * AI names the encounter and briefs each slot, then every member runs
   * through the normal single-creature pipeline.
   */
  async #generateEncounter(isRandom = false, replay = null) {
    const { level: partyLevel, partySize, threat, rarity } = this.#input;
    // Compose before the run starts so a large encounter can be declined
    // without a busy flash, and a budget that cannot be built still reports
    // through the same failure path as before.
    let composition;
    try {
      composition = composeEncounter(threat, partySize, partyLevel);
    } catch (err) {
      this.#stashPreview();
      this.#beginBusy();
      this.#error = null;
      this.#created = null;
      this.#manifest = null;
      this.#concept = null;
      this.#resolved = null;
      this.#pcConcept = null;
      this.#pcResolved = null;
      this._tokenUsage = [];
      this.#noteGenerationFailure(err, "encounter generation");
      this.#encounter = null;
      this.#endBusy({ finishRun: true });
      await this.render();
      return;
    }
    if (this._confirmLargeEncounter && !await this._confirmLargeEncounter(composition)) return;
    this.#stashPreview();
    this.#beginBusy();
    this.#error = null;
    this.#created = null;
    this.#manifest = null;
    this.#concept = null;
    this.#resolved = null;
    this.#pcConcept = null;
    this.#pcResolved = null;
    this._tokenUsage = [];
    try {
      const memberLabel = (i) => game.i18n.format("SIMPLYSF2E.Progress.Member", {
        index: i + 1, total: composition.members.length
      });
      const signal = this._beginProgress([
        ["design", game.i18n.localize("SIMPLYSF2E.Progress.Design")],
        ...composition.members.map((_, i) => [`member${i}`, memberLabel(i)]),
        ["match", game.i18n.localize("SIMPLYSF2E.Progress.Match")]
      ]);
      // Random mode always rolls a fresh theme, even over a typed prompt —
      // same contract as the other modes' dice button (#onGenerateRandom).
      const theme = isRandom ? randomBrief(this.#input.mode) : (this.#input.prompt.trim() || randomBrief(this.#input.mode));
      const run = this.#beginAIRecord(theme, isRandom, replay);
      const context = this.#creatureContext(signal);
      context.labels.member = memberLabel;
      this.#encounter = await generateEncounter({
        composition,
        theme: run.recipe.input.prompt,
        partyLevel,
        partySize,
        rarity,
        allowSpellcasting: this.#input.allowSpellcasting,
        // The preset row is now a stable slot in every mode: a selected
        // preset shapes each member the same way it shapes a single
        // creature (and, matching the Single dice button, Random ignores it).
        preset: run.recipe.preset,
        treasureAmount: this.#input.treasureAmount,
        local: isLikelyKeylessLocalEndpoint(getSetting(SETTINGS.apiBaseUrl)),
        ...context,
        concurrency: this._activeCostProfile?.().concurrency,
        onStep: (id) => this._setStep(id),
        onMemberStart: (index, counts) => this._setEncounterMember(index, "active", counts),
        onMemberDone: (index, counts) => this._setEncounterMember(index, "done", counts)
      });
      this.#markPreview(run);
      console.debug(`${MODULE_ID} | token usage`, this._tokenUsage);
    } catch (err) {
      this.#noteGenerationFailure(err, "encounter generation");
      this.#encounter = null;
    } finally {
      this.#endBusy({ finishRun: true });
      await this.render();
    }
  }

  /**
   * Inline prompt validation (D5): flag the brief's prompt field, re-render the
   * brief part and move focus to the field. Typing clears it (bindPromptErrorClear).
   */
  async #failEmptyPrompt() {
    this.#promptError = true;
    await this.render({ parts: ["brief"] });
    this.element?.querySelector?.('[name="prompt"]')?.focus?.();
    return false;
  }

  /**
   * Player Character mode: ground a first-draft AI concept into a real
   * ancestry/heritage/background/class, a batch of level-appropriate feats,
   * spells (if the class casts) and equipment — mirrors #runGeneration's
   * single-creature shape, with an extra "abc"/"feats" step. Unlike NPCs, no
   * stats are computed here: the PF2e system derives AC/HP/saves/
   * proficiencies/spell slots itself from the real items this assembles.
   * @returns {Promise<boolean>} true only when this call stored a new preview
   */
  async #generatePC(isRandom, replay = null) {
    if (!isRandom && !this.#input.prompt.trim() && !replay) {
      return this.#failEmptyPrompt();
    }
    this.#promptError = false;
    this.#stashPreview();
    this.#beginBusy();
    this.#error = null;
    this.#created = null;
    this.#manifest = null;
    this.#concept = null;
    this.#resolved = null;
    this.#encounter = null;
    this.#pcConcept = null;
    this.#pcResolved = null;
    this._tokenUsage = [];
    let signal;
    let fresh = false;
    try {
      const run = this.#beginAIRecord(isRandom ? randomBrief(this.#input.mode) : this.#input.prompt, isRandom, replay);
      signal = this._beginProgress([
        ["concept", game.i18n.localize("SIMPLYSF2E.Progress.PCConcept")],
        ["abc", game.i18n.localize("SIMPLYSF2E.Progress.ABC")],
        ["feats", game.i18n.localize("SIMPLYSF2E.Progress.Feats")],
        ...(this.#input.allowSpellcasting ? [["spells", game.i18n.localize("SIMPLYSF2E.Progress.Spells")]] : []),
        ["equipment", game.i18n.localize("SIMPLYSF2E.Progress.Equipment")],
        ["loot", game.i18n.localize("SIMPLYSF2E.Progress.Loot")],
        ["match", game.i18n.localize("SIMPLYSF2E.Progress.Match")]
      ]);
      await this._setStep("concept");
      // Multiclass needs Free Archetype. The AI is asked for a second class only
      // when the GM left the picker on "Let the AI decide"; a GM pick never asks it.
      const freeArchetype = this.#freeArchetypeOn();
      const multiclassChoice = freeArchetype ? this.#input.multiclass : "none";
      const { concept: raw, multiclass: aiMulticlass, usage } = await generatePCConcept({
        prompt: run.recipe.input.prompt,
        level: this.#input.level,
        allowSpellcasting: this.#input.allowSpellcasting,
        allowMulticlass: multiclassChoice === "ai",
        // Stable preset slot, PC flavor: the guidance steers class/style
        // choice only (generatePCConcept tells the model to ignore any
        // numeric scale wording — a PC's numbers come from the system).
        preset: run.recipe.preset,
        onProgress: (p) => this._onAIProgress(p), signal
      });
      this._recordTokens(game.i18n.localize("SIMPLYSF2E.Progress.PCConcept"), usage);
      const concept = normalizePCConcept(raw, { level: this.#input.level });
      concept.multiclass = null;
      if (isCompletePCClass(multiclassChoice)) concept.multiclass = slugify(multiclassChoice);
      else if (multiclassChoice === "ai") concept.multiclass = aiMulticlass;

      await this._setStep("abc");
      // Rarity cap: excludes ancestries/backgrounds/heritages rarer than the
      // GM's chosen max from the candidate lists the AI even sees, so e.g.
      // capping at Uncommon means a Rare pick like Fetchling can never be
      // offered — not just discouraged by prompt wording.
      const { rarityCap } = this.#input;
      const [ancestryCandidates, backgroundCandidates, allClassCandidates, heritageCandidates] = await Promise.all([
        getAncestryCandidates(rarityCap), getBackgroundCandidates(rarityCap), getClassCandidates(), getHeritageCandidates(rarityCap)
      ]);
      const classCandidates = supportedClassCandidates(allClassCandidates);
      if (!classCandidates.length) throw new Error(game.i18n.localize("SIMPLYSF2E.Generator.NoSupportedClasses"));
      const abc = await selectAncestryBackgroundClass({
        concept, ancestryCandidates, backgroundCandidates, classCandidates, heritageCandidates,
        onProgress: (p) => this._onAIProgress(p), signal
      });
      this._recordTokens(game.i18n.localize("SIMPLYSF2E.Progress.ABC"), abc.usage);
      concept.ancestry = abc.ancestry;
      concept.ancestryCandidate = abc.ancestryCandidate;
      concept.heritage = abc.heritage;
      concept.heritageCandidate = abc.heritageCandidate;
      concept.background = abc.background;
      concept.backgroundCandidate = abc.backgroundCandidate;
      concept.class = abc.class;
      concept.classCandidate = abc.classCandidate;
      concept.keyAbility = abc.keyAbility;

      // Resolve ABC + grants + feat-slot candidates now (index lookups are
      // cheap/cached) so the reused equipment/spell refine helpers below have
      // real ancestry/class trait slugs for thematic context.
      const choiceSelector = async (groups) => {
        const label = game.i18n.localize("SIMPLYSF2E.Progress.CharacterChoices");
        const { picks, usage, timing } = await selectCharacterChoices({
          concept, groups, onProgress: (p) => this._onAIProgress(p), signal
        });
        this._recordTokens(label, usage, timing);
        return picks;
      };
      let resolved = await resolvePCConcept(concept, { selectChoices: choiceSelector });
      concept.traits = [slugify(resolved.ancestryDoc.name), slugify(resolved.classDoc.name)];
      // A second class equal to the main class is no multiclass: drop it and warn, never substitute.
      if (concept.multiclass && slugify(resolved.classDoc.name) === concept.multiclass) {
        console.warn(`${MODULE_ID} | multiclass "${concept.multiclass}" is the main class — no second class`);
        concept.multiclass = null;
      }

      // The real class document owns the casting mode and base slot plan.
      // A Mystic's or Witchwarper's tradition comes from the Connection or
      // Paradox planned above (resolvePCConcept ran planClassPaths), never
      // from the AI; with none proven the class gets no spell entry.
      const castingProfile = pcSpellcastingProfile(resolved.classDoc);
      if (!this.#input.allowSpellcasting) concept.spellcasting = null;
      if (this.#input.allowSpellcasting && castingProfile) {
        const classTradition = classSpellTradition(castingProfile, resolved.pathPlan);
        if (!classTradition) {
          console.warn(`${MODULE_ID} | ${resolved.classDoc.name}: spell tradition not proven from the planned class path — no class spell entry`);
          concept.spellcasting = null;
        } else if (!concept.spellcasting) {
          concept.spellcasting = { tradition: classTradition, spells: [] };
        }
        concept.spellcastingNoticeKey = !classTradition
          ? "SIMPLYSF2E.Preview.PCSpellTraditionUnproven"
          : castingProfile.tradition
            ? "SIMPLYSF2E.Preview.PCBaseSpellPlan"
            : "SIMPLYSF2E.Preview.PCVariableSpellPlan";
        if (concept.spellcasting) {
          concept.spellcasting.tradition = classTradition;
          const plan = pcSpellPlan(concept.level, castingProfile);
          concept.spellcasting.plannedPicks = plan.picks;
          // A spell database (Technomancer) is selected against its own caps; the
          // daily slots above stay the completion check for prepared spells.
          concept.spellcasting.selectionPicks = plan.database ? plan.database.caps : null;
          concept.spellcasting.database = Boolean(plan.database);
          concept.spellcasting.signatureRanks = plan.signatureRanks;
          concept.spellcasting.preparationMode = castingProfile.mode;
          concept.spellcasting.maxRank = Math.max(...Object.entries(plan.slots)
            .filter(([, count]) => count > 0).map(([rank]) => Number(rank)));
        }
      } else if (concept.spellcasting) {
        concept.spellcastingNoticeKey = "SIMPLYSF2E.Preview.PCApproximateSpellPlan";
      }

      await this._setStep("feats");
      if (resolved.featSlots.length) {
        const { picks, usage: featUsage, timing: featTiming } = await selectFeats({
          concept, slots: resolved.featSlots, onProgress: (p) => this._onAIProgress(p), signal
        });
        this._recordTokens(game.i18n.localize("SIMPLYSF2E.Progress.Feats"), featUsage, featTiming);
        resolved.feats = await resolveFeatPicks(resolved.featSlots, picks, { exactContent: true });
        // Free Archetype slot-fit check without a grant graph: each resolved
        // archetype fill must sit in its own archetype slot with a readable
        // archetype trait at or below the slot level. Candidate time already
        // proved ordinary prerequisites against the staged actor; placement
        // here runs without skill data, so it checks slot fit only. A
        // rejected fill keeps its name but loses its entry and is marked
        // placement "rejected": completion treats it as an unresolved line
        // that blocks creation, because other legal candidates may have fit
        // the slot (fail-closed). A slot that never had a fill keeps a plain
        // null entry, which is an empty, non-blocking slot.
        const archetypePositions = [];
        resolved.featSlots.forEach((slot, index) => {
          if (slot?.archetype === true) archetypePositions.push(index);
        });
        if (archetypePositions.length) {
          const { dropped } = validateArchetypeSlotPlacement(
            archetypePositions.map((index) => resolved.featSlots[index]),
            archetypePositions.map((index) => resolved.feats[index]),
            archetypePlacementContext(resolved, concept)
          );
          for (const { index, name } of dropped) {
            const position = archetypePositions[index];
            resolved.feats[position] = {
              ...resolved.feats[position],
              name: name ?? resolved.feats[position]?.name ?? "archetype feat",
              entry: null,
              placement: "rejected"
            };
          }
        }
      } else {
        resolved.feats = [];
      }

      // Same defensive filter as the NPC pipeline: allowSpellcasting is only
      // enforced in the AI prompt, so a non-compliant model output can still
      // return a valid tradition.
      if (!this.#input.allowSpellcasting) concept.spellcasting = null;
      // A placed caster dedication gets its own spell list (a separate archetype
      // entry, never merged into the class list). Its tradition is proven in
      // archetypeCasterPlan or the dedication is skipped.
      // Pre-answer a Mystic/Witchwarper dedication's Connection/Paradox first:
      // the chosen option carries the archetype entry's tradition.
      if (this.#input.allowSpellcasting) {
        resolved.archetypeBridges = await resolveArchetypeBridges(concept, resolved, { selectChoices: choiceSelector });
      }
      const archetype = this.#input.allowSpellcasting ? archetypeCasterPlan(concept, resolved) : null;
      concept.archetypeSpellcasting = archetype ? {
        tradition: archetype.tradition, preparationMode: archetype.mode,
        plannedPicks: archetype.counts, maxRank: archetype.maxRank, spells: []
      } : null;

      // Both refine helpers reuse the NPC pipeline; the PC spell pass also
      // receives a class-qualified plan where supported. The
      // PC concept carries the same fields they read (blurb/description/
      // traits/strikes/equipment/loot/level/name/rarity).
      // Gate on the SAME condition the step list above was built from, same
      // as the NPC pipeline: only call _setStep("spells") when that key exists.
      if (this.#input.allowSpellcasting && concept.spellcasting) await this._setStep("spells");
      await this.#refineSpells(concept, signal);
      await this.#refineArchetypeSpells(concept, signal);

      await this._setStep("equipment");
      await this.#refineEquipment(concept, signal);

      await this._setStep("loot");
      await this.#refinePCLoot(concept, signal);

      await this._setStep("match");
      // #refineSpells/#refineEquipment/#refinePCLoot replaced the concept's
      // first-draft spell/equipment/loot picks with grounded ones —
      // re-resolve those parts (the ABC/grants/feat-slot lookups above are
      // cheap and index-cached, so redoing them here is harmless; keep the
      // feat picks already made).
      const final = await resolvePCConcept(concept, { exactContent: true, pathPlan: resolved.pathPlan });
      resolved = { ...final, feats: resolved.feats, pathPlan: resolved.pathPlan, archetypeBridges: resolved.archetypeBridges };
      // Cross-bucket dedup BEFORE any budget math sees the loot list: the AI
      // sometimes lists the same named item as both starting equipment and
      // loot (issue found in live QA — a "+1 Striking Dwarven War Axe" and a
      // "Sturdy Shield (Minor)" both shipped twice). buildEquipmentItems's own
      // dedup only catches repeats WITHIN equipment, so this drops any loot
      // entry whose name already appears in equipment. Must happen before the
      // budget below, or the budget counts gp for an item that then gets
      // dropped and the PC ends up under-provisioned.
      resolved.loot = dedupeLootAgainstEquipment(resolved.loot, resolved.equipment);
      // Starting wealth: GM Core Table 10-10 Character Wealth's lump sum for
      // a character created at this level (pcStartingWealthGp), NOT
      // treasureBudget() (an NPC per-encounter share of a PARTY total). PC
      // equipment embeds at its real gp value (unlike NPC gear, which is
      // free by design), so that value is paid for out of starting wealth
      // FIRST — only the remainder is left as a loot budget for
      // applyTreasureBudget to fill with items/coin. Without this, equipment
      // and loot both drew on the full wealth target and a PC's total assets
      // exceeded it by the gear's full value (worse at higher level, where
      // runes scale). applyTreasureBudget itself is reused completely
      // unchanged — it only ever flexes COIN entries, so the magic items
      // #refinePCLoot just grounded are left alone and only the coin
      // remainder is padded/trimmed to hit the (reduced) target.
      const wealthTarget = pcStartingWealthGp(concept.level, this.#input.treasureAmount);
      const equipmentGp = await equipmentValueGp(resolved.equipment);
      if (equipmentGp > wealthTarget) {
        console.warn(`${MODULE_ID} | PC equipment (${gpToCredits(equipmentGp)} credits) alone exceeds the starting wealth target (${gpToCredits(wealthTarget)} credits) — keeping the gear and flooring the loot budget at 0`);
      }
      const lootBudget = Math.max(wealthTarget - equipmentGp, 0);
      // PC-only: applyTreasureBudget() never trims NAMED items (by design,
      // for NPC treasure), so AI-named loot (e.g. three separate +1 armors)
      // could ship far over the starting-wealth budget. Trim named loot to
      // the budget FIRST — ascending price order naturally keeps cheap
      // consumables and drops the priciest overflow — then let
      // applyTreasureBudget do its usual coin-only pad/trim against whatever
      // value remains.
      resolved.loot = enforceNamedLootBudget(resolved.loot, lootBudget);
      // applyTreasureBudget() returns the loot unchanged for a budget of 0
      // (creature callers rely on that), so a PC whose gear already uses up
      // the starting wealth would keep every drafted coin line. Drop them here.
      if (lootBudget <= 0) {
        const coinLines = resolved.loot.filter((l) => parseCoins(l.name));
        if (coinLines.length) {
          resolved.loot = resolved.loot.filter((l) => !parseCoins(l.name));
          console.warn(`${MODULE_ID} | dropped ${gpToCredits(lootValueGp(coinLines))} credits (credits/UPB) of drafted coin: the PC's gear already uses up the starting wealth`);
        }
      }
      resolved.loot = await applyTreasureBudget(resolved.loot, lootBudget);

      // If most of the (equipment-adjusted) loot budget still sits as coin
      // after the first purchase pass, make ONE more pass to convert it into
      // real items (issue #64 item 6: PCs were leaving too much unspent
      // gold). Bounded to a single retry.
      const coinGp = lootValueGp(resolved.loot.filter((l) => parseCoins(l.name)));
      if (lootBudget > 0 && coinGp > lootBudget * 0.25) {
        try {
          const { loot: draft, usage: extraUsage } = await generatePCLoot({
            concept, amount: this.#input.treasureAmount, onProgress: (p) => this._onAIProgress(p), signal
          });
          this._recordTokens(game.i18n.localize("SIMPLYSF2E.Progress.Loot"), extraUsage);
          // Keep the already-grounded items, add the new draft, re-ground and re-budget.
          concept.loot = [...concept.loot.filter((l) => !parseCoins(l.name)), ...normalizeLoot(draft)];
          await this.#refineLoot(concept, signal);
          const topUp = await resolvePCConcept(concept, { exactContent: true, pathPlan: resolved.pathPlan });
          resolved = { ...topUp, feats: resolved.feats, pathPlan: resolved.pathPlan, archetypeBridges: resolved.archetypeBridges };
          resolved.loot = dedupeLootAgainstEquipment(resolved.loot, resolved.equipment);
          resolved.loot = enforceNamedLootBudget(resolved.loot, lootBudget);
          resolved.loot = await applyTreasureBudget(resolved.loot, lootBudget);
        } catch (err) {
          if (err?.cancelled || err?.runLimit) throw err;
          console.warn(`${MODULE_ID} | extra PC purchase pass failed, leaving remaining wealth as coin`, err);
        }
      }
      const manifest = completionManifest({ mode: "character", concept, resolved });
      this._throwIfCancelled();
      assertComplete(manifest);
      this.#manifest = manifest;

      this.#pcConcept = concept;
      this.#pcResolved = resolved;
      this.#markPreview(run);
      console.debug(`${MODULE_ID} | token usage`, this._tokenUsage);
      fresh = true;
    } catch (err) {
      this.#noteGenerationFailure(err, "character generation");
      this.#pcConcept = null;
      this.#pcResolved = null;
      this.#manifest = null;
    } finally {
      this.#endBusy({ finishRun: true });
      await this.render();
    }
    return fresh;
  }

  /**
   * Hooks the shared creature steps (creature-pipeline.mjs) report through:
   * localized token-row and progress labels, live AI progress, and the run's
   * abort signal. The PC and loot-reroll paths reuse the same grounding steps.
   */
  #creatureContext(signal) {
    return {
      signal,
      labels: {
        concept: game.i18n.localize("SIMPLYSF2E.Progress.Concept"),
        spellFocus: game.i18n.localize("SIMPLYSF2E.Progress.SpellFocus"),
        spells: game.i18n.localize("SIMPLYSF2E.Progress.Spells"),
        abilities: game.i18n.localize("SIMPLYSF2E.Progress.Abilities"),
        feats: game.i18n.localize("SIMPLYSF2E.Progress.Feats"),
        equipment: game.i18n.localize("SIMPLYSF2E.Progress.Equipment"),
        loot: game.i18n.localize("SIMPLYSF2E.Progress.Loot"),
        design: game.i18n.localize("SIMPLYSF2E.Progress.Design"),
        cancelled: game.i18n.localize("SIMPLYSF2E.Errors.Cancelled")
      },
      onProgress: (p) => this._onAIProgress(p),
      onTokens: (usage, { label, timing }) => this._recordTokens(label, usage, timing)
    };
  }

  /**
   * Grounded spell selection: first ask the AI for a thematic focus (so the
   * compendium query below can be narrowed instead of dumping every spell in
   * the tradition), then fetch that narrowed, level-capped list and let the
   * AI pick the actual spells from it. The first-draft spells from
   * generateConcept() are UNCONSTRAINED (the AI free-invents plausible names
   * as "inspiration" only) — if this grounded pass doesn't produce a real,
   * compendium-backed list, spells are dropped rather than left as unvetted
   * draft names, same fail-closed behavior as feats elsewhere in the pipeline.
   */
  #refineSpells(concept, signal) {
    return refineSpells(concept, this.#creatureContext(signal));
  }

  /**
   * Caster dedication spells: the same grounded flow as #refineSpells, with the
   * archetype's own tradition, per-rank caps and maximum rank. Fail closed: no
   * candidates or an AI failure leaves the archetype list empty; pc-builder
   * builds the entry without spells rather than inventing any.
   */
  async #refineArchetypeSpells(concept, signal) {
    const plan = concept?.archetypeSpellcasting;
    if (!plan) return;
    try {
      const candidates = await getSpellCandidates(plan.tradition, plan.maxRank, [], plan.plannedPicks);
      if (!candidates.length) {
        console.warn(`${MODULE_ID} | no archetype spell candidates found — archetype spells left empty`);
        return;
      }
      const { spells, usage, timing } = await selectSpells({
        concept: { ...concept, spellcasting: { tradition: plan.tradition, spells: [] } },
        candidates,
        focusCandidates: [],
        maxRank: plan.maxRank,
        plannedPicks: plan.plannedPicks,
        preparationMode: plan.preparationMode,
        signatureRanks: [],
        onProgress: (p) => this._onAIProgress({
          ...p,
          call: game.i18n.localize("SIMPLYSF2E.Progress.Spells")
        }), signal
      });
      this._recordTokens(game.i18n.localize("SIMPLYSF2E.Progress.Spells"), usage, timing);
      plan.spells = spells;
    } catch (err) {
      if (err?.cancelled || err?.runLimit) throw err;
      console.warn(`${MODULE_ID} | archetype spell selection failed — archetype spells left empty`, err);
    }
  }

  /**
   * Grounded equipment selection: fetch real, level-capped items from the
   * equipment compendium (narrowed by keywords drawn from the first-draft
   * gear names and strikes — no separate AI focus pass needed, unlike spells)
   * and let the AI pick the creature's carried gear from that list. The
   * final creation resolver accepts only retained candidate references.
   * Creatures designed to carry nothing (beasts, mindless) are skipped.
   */
  #refineEquipment(concept, signal) {
    return refineEquipment(concept, this.#creatureContext(signal));
  }

  /**
   * Grounded loot selection: fetch real compendium items (treasure included)
   * and have the AI re-pick the first-draft haul from that list — the loot
   * counterpart of #refineEquipment(). Without it, a pre-Remaster name the
   * model recalls ("Bag of Holding") never fuzzy-matches its Remaster item
   * ("Spacious Pouch") and silently becomes a wrong-named custom treasure
   * item. Coins stay module-built, while spell gems now select from a bounded
   * exact spell slice in the same AI request. A haul of only coins skips the
   * request. The final creation resolver accepts only retained candidate
   * references for all non-coin loot.
   */
  #refineLoot(concept, signal) {
    return refineLoot(concept, this.#creatureContext(signal));
  }

  /**
   * PC counterpart of the NPC pipeline's built-in first-draft loot: NPCs get
   * one from their main generateConcept() call, but PCs never had any, so
   * 100% of starting wealth became raw coin with nothing actually purchased
   * (feature request: wealth should buy magic items). Drafts a small
   * wishlist via generatePCLoot() (mirrors generateLoot's shape/reuse of
   * lootGuide, framed as purchases rather than drops), then runs it through
   * the EXISTING shared #refineLoot() grounding step unchanged. If either
   * step fails, concept.loot just stays empty — applyTreasureBudget() (still
   * called afterward by the caller) then pads with coin only, same as before
   * this feature — never a hard failure.
   */
  async #refinePCLoot(concept, signal) {
    try {
      const { loot: draft, usage } = await generatePCLoot({
        concept, amount: this.#input.treasureAmount, onProgress: (p) => this._onAIProgress(p), signal
      });
      this._recordTokens(game.i18n.localize("SIMPLYSF2E.Progress.Loot"), usage);
      concept.loot = normalizeLoot(draft);
      await this.#refineLoot(concept, signal);
    } catch (err) {
      if (err?.cancelled || err?.runLimit) throw err;
      console.warn(`${MODULE_ID} | PC starting-wealth item drafting failed, wealth will be all coin`, err);
    }
  }

  /** Create only the preview that belongs to the active mode. */
  static async #onCreateActor(_event, target) {
    // One-click Generate calls this directly while it holds the creation lock.
    if (this.#busy || (target && (this.#createPending || target.isConnected === false || target.disabled))) return;
    if (this.#input.mode === "reskin") return this.#createReskinActor();
    if (this.#input.mode === "encounter") return this.#createEncounterActors();
    if (this.#input.mode === "character") return this.#createCharacterActor();
    if (!this.#creaturePreviewActive() || this.#manifest?.complete === false) return;
    this.#beginBusy();
    this.#error = null;
    let actor = null;
    let committed = false;
    try {
      this._beginProgress([
        ["art", game.i18n.localize("SIMPLYSF2E.Progress.CreateArt")],
        ["write", game.i18n.localize("SIMPLYSF2E.Progress.CreateActor")],
        ["check", game.i18n.localize("SIMPLYSF2E.Progress.CreateCheck")]
      ], { cancellable: false });
      await this._setStep("art");
      await this.render();
      assertComplete(this.#manifest);
      // Art: borrowed from the closest-matching bestiary creature.
      const scaffold = await findBestiaryScaffold(this.#concept);
      if (!scaffold) throw new Error(game.i18n.localize("SIMPLYSF2E.Errors.NoBestiaryScaffold"));
      const img = scaffoldArt(scaffold);
      await this._setStep("write");
      const created = await createActor(this.#concept, this.#resolved, { img, scaffold });
      actor = created.actor;
      await this._setStep("check");
      verifyCreatedActor(actor, this.#manifest, created.expectedItems);
      // The actor now exists. Clear the retryable plan before any presentation
      // work so a sheet-render failure cannot create a duplicate on retry.
      const grounding = completionContext(this.#manifest);
      const createdConcept = this.#concept;
      const createdResolved = this.#resolved;
      const createdMode = this.#previewMeta?.mode;
      this.#concept = null;
      this.#resolved = null;
      this.#manifest = null;
      this.#previewMeta = null;
      this.#created = { name: actor.name, actorId: actor.id, count: 1, grounding, statCheck: null,
        placementIds: [actor.id] };
      committed = true;
      await moveToGeneratedFolder(actor, createdMode === "npc" ? "npc" : "creature");
      if (createdMode === "npc") {
        const handout = await createHandout(actor, createdConcept);
        if (handout) {
          try { ui.notifications.info("SIMPLYSF2E.Handout.Created", { localize: true, format: { name: actor.name }, escape: true }); }
          catch (err) { console.warn(`${MODULE_ID} | handout created, but its notice could not be shown`, err); }
        }
      }
      this.#created.statCheck = GeneratorApp.#statCheckContext([{ concept: createdConcept, resolved: createdResolved, actor }]);
      try {
        ui.notifications.info("SIMPLYSF2E.Generator.Created", { localize: true, format: { name: actor.name }, escape: true });
        await actor.sheet.render(true);
      } catch (err) {
        console.warn(`${MODULE_ID} | actor created, but its sheet could not be displayed`, err);
        try { ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.Generator.CreatedPresentationFailed")); }
        catch (notificationErr) { console.warn(`${MODULE_ID} | could not show creation presentation warning`, notificationErr); }
      }
    } catch (err) {
      if (!committed) {
        const survivor = await rollbackActor(actor, "SIMPLYSF2E.Generator.RollbackUnverifiedActor");
        if (survivor) {
          this.#concept = null;
          this.#resolved = null;
          this.#manifest = null;
          this.#previewMeta = null;
        }
        console.error(`${MODULE_ID} | actor creation failed`, err);
        this.#error = survivor ? `${String(err?.message ?? err ?? "")} ${survivor}` : String(err?.message ?? err ?? "");
        this._recordFailure(err, "actor creation", this.#error);
      } else {
        console.warn(`${MODULE_ID} | actor committed, but completion presentation failed`, err);
      }
    } finally {
      this.#endBusy({ finishRun: true });
      await this.render();
    }
  }

  /** Create the previewed PC actor. No bestiary art lookup (that's
   * creature-specific) — the character gets the default portrait. */
  async #createCharacterActor() {
    if (this.#busy || !this.#pcConcept) return;
    this.#beginBusy();
    this.#error = null;
    const applyingMessage = game.i18n.localize("SIMPLYSF2E.Progress.ApplyingCharacter");
    const applyLabel = game.i18n.localize("SIMPLYSF2E.Progress.Apply");
    this.#busyMessage = applyingMessage;
    let created = false;
    let committed = false;
    let actor = null;
    try {
      this._beginProgress([["apply", applyLabel]], { cancellable: false });
      await this._setStep("apply");
      if (this._progress) this._progress.detail = applyingMessage;
      await this.render();
      const result = await createCharacterActor(this.#pcConcept, this.#pcResolved, {
        selectChoices: async (groups) => {
          const label = game.i18n.localize("SIMPLYSF2E.Progress.CharacterChoices");
          this.#busyMessage = null;
          const signal = this._beginProgress([
            ["apply", applyLabel],
            ["choices", label]
          ], { cancellable: false, reuseRunSignal: true });
          try {
            await this._setStep("choices");
            const { picks, usage, timing } = await selectCharacterChoices({
              concept: this.#pcConcept, groups, onProgress: (p) => this._onAIProgress(p), signal
            });
            this._recordTokens(label, usage, timing);
            if (picks.length < groups.length) {
              ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.Generator.ChoicesNeedInput"));
            }
            return picks;
          } catch (err) {
            this._recordTokens(label, err.usage);
            // A cancelled run or a run-level limit must stop the run with its
            // own message; only an ordinary failure leaves choices to the GM.
            if (err?.cancelled || err?.runLimit) throw err;
            ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.Generator.ChoicesNeedInput"));
            throw err; // The builder leaves unanswered choices to PF2e.
          } finally {
            this._beginProgress([["apply", applyLabel]], { cancellable: false, reuseRunSignal: true });
            this.#busyMessage = applyingMessage;
            await this._setStep("apply");
            if (this._progress) this._progress.detail = applyingMessage;
            await this.render();
          }
        }
      });
      actor = result.actor;
      const { skillReport } = result;
      verifyCreatedActor(actor, this.#manifest, result.expectedItems);
      // Commit all creation state before any presentation. Rendering and
      // notifications are intentionally unable to roll back valid work.
      const grounding = completionContext(this.#manifest);
      const emptySlots = emptyFeatSlots(this.#pcResolved);
      this.#pcConcept = null;
      this.#pcResolved = null;
      this.#characterReview = null;
      this.#manifest = null;
      this.#previewMeta = null;
      this.#created = { name: actor.name, actorId: actor.id, count: 1, grounding, statCheck: null };
      created = true;
      committed = true;
      // Localized here because the empty-slot line carries its own arguments.
      const notes = (result.manualNotes ?? []).map((key) => game.i18n.localize(key));
      if (emptySlots.length) {
        notes.push(game.i18n.format("SIMPLYSF2E.PC.EmptyFeatSlots", { count: emptySlots.length, slots: emptySlots.join(", ") }));
      }
      if (notes.length) {
        ChatMessage.create({
          content: manualNotesContent(actor.name, notes, (note) => note),
          whisper: game.users.filter((u) => u.isGM).map((u) => u.id)
        }).catch((err) => console.warn(`${MODULE_ID} | could not whisper the manual follow-up`, err));
      }
      await moveToGeneratedFolder(actor, "character");
      try {
        let review;
        try {
          review = reviewUnresolvedChoices(actor.items.contents);
        } catch {
          review = { choices: [], incomplete: true };
        }
        if (skillReport || review.choices.length || review.incomplete) {
          const skills = skillReportContext(skillReport);
          const actionCount = (review.choices?.length ?? 0)
            + (skills?.warnings?.length ?? 0)
            + (skills?.loadoutWarnings?.length ?? 0)
            + (review.incomplete ? 1 : 0);
          this.#characterReview = { ...review, actorId: actor.id, actorName: actor.name,
            actionCount, skills };
        }
        if (review.choices.length || review.incomplete || skillReport?.warnings.length || skillReport?.loadoutWarnings?.length) {
          ui.notifications.warn("SIMPLYSF2E.Generator.ReviewCreated", { localize: true, format: { name: actor.name }, escape: true });
        } else {
          ui.notifications.info("SIMPLYSF2E.Generator.Created", { localize: true, format: { name: actor.name }, escape: true });
        }
        await actor.sheet.render(true);
      } catch (err) {
        console.warn(`${MODULE_ID} | character created, but presentation failed`, err);
        ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.Generator.CreatedPresentationFailed"));
      }
    } catch (err) {
      let survivor = null;
      if (actor && !committed) {
        survivor = await rollbackActor(actor, "SIMPLYSF2E.Generator.RollbackUnverifiedCharacter");
      } else if (err?.simplySF2eRollbackActor) {
        const stranded = err.simplySF2eRollbackActor;
        survivor = game.i18n.format("SIMPLYSF2E.Generator.SurvivorIncompleteCharacter", { name: stranded.name });
      }
      if (survivor) {
        this.#pcConcept = null;
        this.#pcResolved = null;
        this.#characterReview = null;
        this.#manifest = null;
        this.#previewMeta = null;
      }
      if (!committed) {
        console.error(`${MODULE_ID} | character actor creation failed`, err);
        this.#error = survivor ? `${String(err?.message ?? err ?? "")} ${survivor}` : String(err?.message ?? err ?? "");
        this._recordFailure(err, "character creation", this.#error);
      } else console.warn(`${MODULE_ID} | character committed, but completion presentation failed`, err);
    } finally {
      this.#endBusy({ finishRun: true });
      try {
        await this.render();
      } catch (err) {
        if (!created) throw err;
        console.warn(`${MODULE_ID} | character created, but review rendering failed`, err);
        ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.Generator.CreatedPresentationFailed"));
      }
    }
  }

  static async #onDismissCharacterReview() {
    this.#characterReview = null;
    await this.render({ parts: ["brief", "result"] });   // the Generate button's label follows the result
  }

  static async #onOpenReviewedCharacter() {
    const actor = game.actors.get(this.#characterReview?.actorId);
    if (!actor) {
      ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.Generator.ReviewUnavailable"));
      return;
    }
    await actor.sheet.render(true);
  }

  static async #onOpenCreatedActor() {
    const actor = game.actors.get(this.#created?.actorId);
    if (!actor) {
      ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.Generator.ReviewUnavailable"));
      return;
    }
    await actor.sheet.render(true);
  }

  static async #onPlaceCreatedActors() {
    const card = this.#created;
    if (!game.user?.isGM || this.#busy || this.#placing || !card?.placementIds?.length || card.placed) return;
    const active = globalThis.canvas;
    const warn = (key) => ui.notifications.warn(game.i18n.localize(key));
    if (!active?.ready || !active.scene || !active.level || typeof active.tokens?.placeTokens !== "function") {
      warn("SIMPLYSF2E.Generator.PlacementNeedsScene");
      return;
    }
    const actors = card.placementIds.map((id) => game.actors.get(id));
    if (actors.some((actor) => !actor)) {
      warn("SIMPLYSF2E.Generator.PlacementMissingActors");
      return;
    }
    this.#placing = true;
    try {
      await this.render({ parts: ["result"] });
      ui.notifications.info(game.i18n.localize("SIMPLYSF2E.Generator.PlacementHint"));
      const placed = await placeCreatedActors({
        canvas: active, actors,
        isCurrent: () => this.rendered && this.#created === card && !this.#busy && game.user?.isGM
          && actors.every((actor) => game.actors.has(actor.id))
      });
      if (placed === null) warn("SIMPLYSF2E.Generator.PlacementNoSpace");
      else if (placed.length) {
        card.placed = true;
        if (placed.length === actors.length) {
          ui.notifications.info(game.i18n.format("SIMPLYSF2E.Generator.PlacementDone", { count: placed.length }));
        } else {
          warn("SIMPLYSF2E.Generator.PlacementPartial");
        }
      }
    } catch (err) {
      console.warn(`${MODULE_ID} | scene placement failed`, err);
      warn("SIMPLYSF2E.Generator.PlacementFailed");
    } finally {
      this.#placing = false;
      if (this.rendered) await this.render({ parts: ["result"] });
    }
  }

  static async #onGenerateAnother() {
    this.#created = null;
    this.#characterReview = null;
    await this.render({ parts: ["brief", "result"] });   // the Generate button's label follows the result
  }

  /**
   * Create every encounter member, each with closest-match bestiary art.
   * `fromRun` is set only by the one-click Generate chain, which owns the
   * `#createPending` lock itself; a GM click on Create All never passes it.
   */
  async #createEncounterActors({ fromRun = false } = {}) {
    if (this.#busy || (this.#createPending && !fromRun) || !this.#encounter) return;
    this.#beginBusy();
    let folder = null;
    const actors = [];
    const checked = [];
    let committed = false;
    try {
      // Lock out new edits before waiting for the last accepted edit to fit the loot.
      await this.#stepQueue;
      if (this.#encounter.members.every((m) => !(m.count > 0))) {
        ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.Generator.NoMembers"));
        return;
      }
      this.#error = null;
      this._beginProgress([
        ["folder", game.i18n.localize("SIMPLYSF2E.Progress.CreateFolder")],
        ["write", game.i18n.localize("SIMPLYSF2E.Progress.CreateActors")],
        ["check", game.i18n.localize("SIMPLYSF2E.Progress.CreateCheck")]
      ], { cancellable: false });
      await this._setStep("folder");
      await this.render();
      let parentId = null;
      try { parentId = await generatedFolderId("Actor", "root"); }
      catch (err) { console.warn(`${MODULE_ID} | could not find the generated folder for the encounter`, err); }
      folder = await Folder.create({ name: this.#encounter.name, type: "Actor", folder: parentId });
      await this._setStep("write");
      let created = 0;
      for (const member of this.#encounter.members) {
        if (member.count < 1) continue;
        // Identical minions share one art lookup — same creature, same portrait.
        const scaffold = await findBestiaryScaffold(member.concept);
        if (!scaffold) throw new Error(game.i18n.localize("SIMPLYSF2E.Errors.NoBestiaryScaffold"));
        const img = scaffoldArt(scaffold);
        for (let i = 0; i < member.count; i++) {
          const createdActor = await createActor(member.concept, member.resolved, { img, scaffold });
          const actor = createdActor.actor;
          actors.push(actor);
          checked.push({ concept: member.concept, resolved: member.resolved, actor });
          const update = { folder: folder.id };
          if (member.count > 1) {
            update.name = `${actor.name} ${i + 1}`;
            update["prototypeToken.name"] = update.name;
          }
          await actor.update(update);
          await this._setStep("check");
          verifyCreatedActor(actor, member.manifest, createdActor.expectedItems);
          created++;
        }
      }
      // Commit before presentation: all writes succeeded, so this plan cannot
      // safely be retried even if the next render fails.
      const grounding = completionContext(this.#encounter.members.flatMap((member) =>
        Array.from({ length: member.count }, () => member.manifest)
      ));
      this.#encounter = null;
      this.#previewMeta = null;
      this.#created = { name: folder.name, actorId: actors[0]?.id ?? null, count: created, inFolder: true, grounding, statCheck: null,
        placementIds: actors.map(({ id }) => id) };
      committed = true;
      this.#created.statCheck = GeneratorApp.#statCheckContext(checked);
      try {
        ui.notifications.info("SIMPLYSF2E.Generator.CreatedAll", {
          localize: true, format: { count: created, name: folder.name }, escape: true
        });
      } catch (err) {
        console.warn(`${MODULE_ID} | encounter created, but completion presentation failed`, err);
        try { ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.Generator.CreatedPresentationFailed")); }
        catch (notificationErr) { console.warn(`${MODULE_ID} | could not show creation presentation warning`, notificationErr); }
      }
    } catch (err) {
      if (committed) {
        console.warn(`${MODULE_ID} | encounter committed, but completion presentation failed`, err);
        return;
      }
      console.error(`${MODULE_ID} | encounter creation failed`, err);
      // An encounter is all-or-nothing. Best-effort cleanup preserves the
      // original error while ensuring a retry cannot duplicate a partial roster.
      const survivors = [];
      for (const actor of actors.reverse()) {
        const survivor = await rollbackActor(actor, "SIMPLYSF2E.Generator.RollbackEncounterActor");
        if (survivor) survivors.push(survivor);
      }
      if (folder) {
        try { await folder.delete(); } catch (cleanupErr) {
          console.warn(`${MODULE_ID} | failed to roll back encounter folder "${folder.name}"`, cleanupErr);
          survivors.push(game.i18n.format("SIMPLYSF2E.Generator.SurvivorFolder", { name: folder.name }));
        }
      }
      if (survivors.length) {
        this.#encounter = null;
        this.#previewMeta = null;
        this.#error = `${String(err?.message ?? err ?? "")} ${survivors.join(" ")} ${game.i18n.localize("SIMPLYSF2E.Generator.PlanDiscarded")}`;
      } else this.#error = String(err?.message ?? err ?? "");
      this._recordFailure(err, "encounter creation", this.#error);
    } finally {
      this.#endBusy({ finishRun: true });
      await this.render();
    }
  }

  /** Accept an NPC dragged from the Actors sidebar or a compendium. */
  async #onReskinDrop(event) {
    if (this.#busy || this.#createPending) return;
    let data = null;
    try { data = JSON.parse(event.dataTransfer?.getData("text/plain") || "null"); } catch { data = null; }
    if (data?.type !== "Actor" || typeof data.uuid !== "string" || !data.uuid.trim()) {
      ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.Generator.ReskinNotNpc"));
      return;
    }
    await this.#loadReskinActor(data.uuid, ++this.#reskinRequest);
  }

  /** Keep the current source and preview until the newest selection is usable. */
  async #loadReskinActor(uuid, request) {
    const epoch = this.#previewEpoch;
    const current = () => request === this.#reskinRequest && epoch === this.#previewEpoch
      && !this.#busy && !this.#createPending && !this._closed && this.#input.mode === "reskin";
    if (!current()) return;
    let actor, data, sources;
    try {
      actor = uuid ? await fromUuid(uuid) : null;
      if (!current()) return;
      if (uuid && !actor) throw new Error(game.i18n.localize("SIMPLYSF2E.Generator.ReskinSourceGone"));
      if (actor?.documentName !== "Actor" || actor.type !== "npc") {
        ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.Generator.ReskinNotNpc"));
        return;
      }
      data = await this.#copyReskinSource(actor);
      if (!current()) return;
      sources = await loadRelevelSources(data, (sourceUuid) => fromUuid(sourceUuid));
    } catch (err) {
      if (current()) {
        console.warn(`${MODULE_ID} | could not load the reskin source`, err);
        ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.Generator.ReskinSourceGone"));
      }
      return;
    }
    if (!current()) return;
    this.#readForm();
    if (!current()) return;
    // A new source replaces the reskin on screen; keep the paid draft reachable.
    if (this.#reskinFlavor) this.#stashPreview();
    this.#reskinSource = {
      uuid: actor.uuid,
      name: actor.name,
      img: actor.img ?? null,
      // Use the source level before Elite or Weak modifies the prepared actor.
      level: actor._source?.system?.details?.level?.value ?? actor.system?.details?.level?.base
        ?? actor.system?.details?.level?.value ?? actor.level ?? 0
    };
    this.#reskinLevel = null;
    this.#reskinData = data;
    this.#reskinSources = sources;
    this.#previewEpoch += 1;
    this.#created = null;
    this.#error = null;
    await this.render();
  }

  /** Sidebar entry point: switch to Reskin mode and load the given NPC. */
  async reskinFromUuid(uuid) {
    if (this.#busy || this.#createPending) {
      ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.ContextMenu.Busy"));
      return;
    }
    const request = ++this.#reskinRequest;
    if (this.element) this.#readForm();
    this.#input.mode = "reskin";
    this.#input.prompt = this.#modePrompts.reskin ?? "";
    this._skipFormReadOnce = true;   // show Reskin, do not read the previous mode's form back
    await this.render({ force: true });   // the form now shows Reskin, so #readForm keeps it
    await this.#loadReskinActor(uuid, request);
  }

  /** Source data for the dropped NPC: a compendium creature is imported the
   * same way Foundry does (fromCompendium keeps embedded ids, which NPC
   * strikes use to link weapons); a world actor is copied. */
  async #reskinSourceData() {
    const actor = this.#reskinSource ? await fromUuid(this.#reskinSource.uuid) : null;
    if (!actor) throw new Error(game.i18n.localize("SIMPLYSF2E.Generator.ReskinSourceGone"));
    return this.#copyReskinSource(actor);
  }

  #copyReskinSource(actor) {
    return actor.pack ? game.actors.fromCompendium(actor) : actor.toObject();
  }

  /** @returns {Promise<boolean>} true only when this call stored a new preview */
  async #generateReskin(replay = null) {
    if (!this.#reskinSource && !replay?.recipe.reskinSource) {
      ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.Generator.ReskinNoSource"));
      return false;
    }
    if (!this.#input.prompt.trim()) {
      return this.#failEmptyPrompt();
    }
    this.#promptError = false;
    this.#stashPreview();
    if (replay?.recipe.reskinSource) {
      this.#reskinSource = { ...replay.recipe.reskinSource };
      this.#reskinLevel = replay.recipe.reskinLevel;
      this.#reskinData = null;
      this.#reskinSources = {};
    }
    this.#beginBusy();
    this.#error = null;
    this.#created = null;
    this.#reskinFlavor = null;
    this._tokenUsage = [];
    let signal;
    let fresh = false;
    try {
      const run = this.#beginAIRecord(this.#input.prompt, false, replay);
      signal = this._beginProgress([["reskin", game.i18n.localize("SIMPLYSF2E.Progress.Reskin")]]);
      await this._setStep("reskin");
      const source = await this.#reskinSourceData();
      if (replay) {
        this.#reskinData = source;
        this.#reskinSources = await loadRelevelSources(source, (uuid) => fromUuid(uuid));
      }
      const { flavor, usage } = await generateReskin({
        theme: run.recipe.input.prompt,
        creature: {
          name: source.name,
          level: this.#reskinTargetLevel(),
          rarity: source.system?.traits?.rarity ?? "common",
          traits: source.system?.traits?.value ?? [],
          blurb: source.system?.details?.blurb ?? ""
        },
        targets: reskinRenameTargets(source),
        onProgress: (p) => this._onAIProgress(p), signal
      });
      this._recordTokens(game.i18n.localize("SIMPLYSF2E.Progress.Reskin"), usage);
      this._throwIfCancelled();
      this.#reskinFlavor = normalizeReskin(flavor, source);
      this.#markPreview(run);
      fresh = true;
    } catch (err) {
      this.#noteGenerationFailure(err, "reskin");
      this.#reskinFlavor = null;
    } finally {
      this.#endBusy({ finishRun: true });
      await this.render();
    }
    return fresh;
  }

  async #createReskinActor() {
    if (this.#busy || !this.#reskinFlavor) return;
    const flavor = this.#reskinFlavor;
    this.#beginBusy();
    this.#error = null;
    try {
      this._beginProgress([
        ["relevel", game.i18n.localize("SIMPLYSF2E.Progress.CreateRelevel")],
        ["write", game.i18n.localize("SIMPLYSF2E.Progress.CreateActor")]
      ], { cancellable: false });
      await this._setStep("relevel");
      await this.render();
      const { data: releveled } = await relevelReskin(await this.#reskinSourceData(), this.#reskinTargetLevel(), (uuid) => fromUuid(uuid));
      const data = reskinActorData(releveled, flavor);
      await this._setStep("write");
      const actor = await Actor.create(data);
      this.#reskinFlavor = null;
      this.#previewMeta = null;
      this.#created = { name: actor.name, actorId: actor.id, count: 1, grounding: { total: 0, rows: [] }, statCheck: null };
      await moveToGeneratedFolder(actor, "creature");
      try {
        ui.notifications.info("SIMPLYSF2E.Generator.Created", { localize: true, format: { name: actor.name }, escape: true });
        await actor.sheet.render(true);
      } catch (err) {
        console.warn(`${MODULE_ID} | reskinned actor created, but its sheet could not be displayed`, err);
      }
    } catch (err) {
      console.error(`${MODULE_ID} | reskin creation failed`, err);
      this.#error = err?.message ?? String(err);
      this._recordFailure(err, "reskin creation", this.#error);
    } finally {
      this.#endBusy({ finishRun: true });
      await this.render();
    }
  }

  static async #onToggleGearPin(_event, target) {
    const { kind, index } = target.dataset;
    if (this.#busy || this.#createPending || !["equipment", "loot"].includes(kind)) return;
    const key = gearPinKey(kind, this.#resolved?.[kind]?.[Number(index)]);
    if (!key) return;
    if (this.#gearPins.has(key)) this.#gearPins.delete(key);
    else this.#gearPins.add(key);
    await this.render({ parts: ["result"] });
    this.element?.querySelector(`[data-action="toggleGearPin"][data-kind="${kind}"][data-index="${Number(index)}"]`)?.focus({ preventScroll: true });
  }

  static #onRerollEquipment() {
    return this.#changeGear("equipment");
  }

  static #onSwapGear(_event, target) {
    const { kind, index } = target.dataset;
    if (!["equipment", "loot"].includes(kind) || !Number.isInteger(Number(index))) return;
    return this.#changeGear(kind, Number(index));
  }

  async #changeGear(category, index = null) {
    if (this.#busy || this.#createPending || !this.#concept || !this.#resolved) return;
    const rows = this.#resolved[category] ?? [];
    const indices = editableGearIndices(category, rows, this.#gearPins).filter((i) => index === null || index === i);
    if (!indices.length) return;
    const aiReroll = index === null;
    const label = game.i18n.localize("SIMPLYSF2E.Generator.ReplaceGear");
    this.#beginBusy();
    this.#error = null;
    try {
      const signal = aiReroll ? this._beginProgress([["gear", label]]) : null;
      if (aiReroll) await this._setStep("gear");
      const editable = indices.map((i) => rows[i]);
      const choices = await this.#gearChoices(category, editable);
      this._throwIfCancelled();
      const replacements = aiReroll
        ? await this.#chooseGearWithAI(category, editable, choices, label, signal)
        : await this.#chooseGearManually(choices, editable[0]);
      if (!replacements) return;
      this._throwIfCancelled();
      await this.#applyGearChanges(category, rows, indices, replacements);
    } catch (err) {
      this.#noteGenerationFailure(err, "replace gear");
    } finally {
      this.#endBusy({ finishRun: aiReroll });
      await this.render();
    }
  }

  async #gearChoices(category, rows) {
    const concept = this.#concept;
    const loot = category === "loot";
    const keywords = [...new Set(rows.flatMap(({ name }) => [name, ...slugify(name).split("-")]))];
    const gemNames = loot ? rows.map((row) => parseScroll(row.name)?.spellName).filter(Boolean) : [];
    const [items, spells] = await Promise.all([
      loot ? getLootCandidates(concept.level, keywords) : getEquipmentCandidates(concept.level, keywords),
      gemNames.length ? getScrollSpellCandidates(10, gemNames) : []
    ]);
    const existing = [...(this.#resolved.equipment ?? []), ...(this.#resolved.loot ?? [])];
    return { candidates: differentGear(items, existing), scrollCandidates: differentGear(spells, existing) };
  }

  async #chooseGearWithAI(category, rows, choices, label, signal) {
    if (!choices.candidates.length && !choices.scrollCandidates.length) return [];
    const options = {
      ...choices, concept: { ...this.#concept, [category]: gearDraft(rows) },
      onProgress: (progress) => this._onAIProgress(progress), signal
    };
    const result = category === "loot" ? await selectLoot(options) : await selectEquipment(options);
    this._recordTokens(label, result.usage, result.timing);
    return result[category];
  }

  async #chooseGearManually({ candidates, scrollCandidates }, row) {
    const rank = row.scroll?.rank;
    const type = rank ? null : (await getIndexEntry(row.entry))?.type;
    const offered = rank
      ? scrollCandidates.filter((spell) => spell.rank <= rank)
        .map((spell) => ({ name: `Spell Gem of ${spell.name} (Rank ${rank})`, scrollCandidate: spell.ref }))
      : candidates.filter((item) => !type || item.type === type)
        .map((item) => ({ name: item.name, candidate: item.ref }));
    if (!offered.length) return [];
    const options = offered.map(({ name }, index) => `<option value="${index}">${esc(name)}</option>`).join("");
    const selected = await foundry.applications.api.DialogV2.prompt({
      window: { title: game.i18n.localize("SIMPLYSF2E.Generator.SwapGear") },
      position: { width: 460 },
      content: `<div class="form-group"><label for="spf-gear-choice">${esc(game.i18n.localize("SIMPLYSF2E.Generator.ReplaceGear"))}</label>
        <select id="spf-gear-choice" name="gearChoice">${options}</select></div>`,
      ok: {
        label: "SIMPLYSF2E.Generator.SwapGear",
        callback: (_event, button) => offered[Number(button.form.elements.gearChoice.value)] ?? null
      },
      rejectClose: false
    });
    return selected ? [{ ...selected, quantity: row.quantity, value: 0 }] : null;
  }

  async #applyGearChanges(category, rows, indices, replacements) {
    const concept = this.#concept;
    const loot = category === "loot";
    // Require the issued document to be readable now. A missing or stale pack
    // cannot replace a valid row, even if it was in the candidate index.
    const other = loot ? "equipment" : "loot";
    const existing = [...rows, ...(this.#resolved[other] ?? [])];
    const offered = differentGear(replacements.map((row) => ({ ...row, ref: row.candidate ?? row.scrollCandidate })), existing);
    const available = [];
    for (const replacement of offered) {
      this._throwIfCancelled();
      if (await getDocument(replacement.ref)) available.push(replacement);
      if (available.length === indices.length) break;
    }
    const proposed = { ...concept, [category]: loot ? normalizeLoot(available) : available };
    const load = loot ? resolveLoot : resolveEquipment;
    const matched = await load(proposed, { exactContent: true });
    const distinct = differentGear(matched, existing);
    if (!distinct.length) {
      ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.Generator.NoGearReplacement"));
      return;
    }
    const picks = replaceGear(rows, indices, distinct);
    const next = { ...concept, [category]: gearDraft(picks) };
    const resolved = { ...this.#resolved, [category]: loot
      ? await applyTreasureBudget(picks.map((row) => ({ ...row })), treasureBudget(concept.level, concept.rarity, this.#input.treasureAmount))
      : picks };
    const manifest = completionManifest({ mode: this.#manifest?.mode ?? "monster", concept: next, resolved });
    this._throwIfCancelled();
    assertComplete(manifest);
    this.#concept = next;
    this.#resolved = resolved;
    this.#manifest = manifest;
    this.#flashPick = `[data-section="${category}"]`;
  }

  static async #onRerollLoot() {
    if (this.#busy || this.#createPending || !this.#concept) return;
    if (this.#gearPins.size && this.#resolved?.loot?.some((row) => this.#gearPins.has(gearPinKey("loot", row)))) {
      return this.#changeGear("loot");
    }
    this.#beginBusy();
    this.#error = null;
    let signal;
    try {
      signal = this._beginProgress([["loot", game.i18n.localize("SIMPLYSF2E.Progress.LootReroll")]]);
      await this._setStep("loot");
      const { loot, usage } = await generateLoot({
        concept: this.#concept,
        amount: this.#input.treasureAmount,
        onProgress: (p) => this._onAIProgress(p), signal
      });
      this._recordTokens(game.i18n.localize("SIMPLYSF2E.Progress.LootReroll"), usage);
      // Keep the accepted preview usable if this replacement fails or is
      // cancelled. A shallow stage also preserves issued-reference identity.
      const concept = { ...this.#concept, loot: normalizeLoot(loot) };
      // Ground the fresh draft too — same Remaster-name protection as the
      // main pipeline (a reroll is a new ungrounded draft).
      await this.#refineLoot(concept, signal);
      const skippedLoot = [];
      const resolved = { ...this.#resolved, loot: await applyTreasureBudget(
        await resolveLoot(concept, { exactContent: true, skipped: skippedLoot }),
        concept.loot.length ? treasureBudget(concept.level, concept.rarity, this.#input.treasureAmount) : 0
      ) };
      resolved.skippedGear = [
        ...(this.#resolved.skippedGear ?? []).filter((item) => item.category !== "loot"), ...skippedLoot
      ];
      const manifest = completionManifest({ mode: this.#manifest?.mode ?? "monster", concept, resolved });
      this._throwIfCancelled();
      assertComplete(manifest);
      this.#concept = concept;
      this.#resolved = resolved;
      this.#manifest = manifest;
      this.#flashPick = '[data-section="loot"]';
    } catch (err) {
      this.#noteGenerationFailure(err, "loot reroll");
    } finally {
      this.#endBusy({ finishRun: true });
      await this.render();
    }
  }

  static async #onSwapAbility(_event, target) {
    if (this.#busy || this.#createPending || this.#manifest?.mode !== "monster") return;
    const concept = this.#concept;
    const resolved = this.#resolved;
    const index = Number(target?.dataset?.index);
    const current = rerollTarget(concept, "ability", index);
    if (!current || !resolved?.abilities.some((row, i) => (row.slot ?? i) === index && row.entry)) return;
    const localize = (suffix) => game.i18n.localize(`SIMPLYSF2E.Generator.${suffix}`);
    this.#beginBusy();
    const epoch = this.#previewEpoch;
    const currentPreview = () => this.rendered && this.#previewEpoch === epoch
      && this.#creaturePreviewActive() && this.#concept === concept && this.#resolved === resolved;
    try {
      const catalog = await getAbilityCandidates([], { limit: Infinity, includeFillable: false });
      if (!currentPreview()) return;
      const pool = rerollPool(catalog, { concept, kind: "ability", index });
      if (!pool.length) {
        ui.notifications.warn("SIMPLYSF2E.Generator.RerollPickNone", {
          localize: true, format: { name: current.name }, escape: true
        });
        return;
      }
      const options = pool.map(({ name, ref }, i) => {
        const pack = game.packs.get(ref.packId)?.metadata?.label ?? ref.packId;
        return `<option value="${i}">${esc(`${name} · ${pack}`)}</option>`;
      }).join("");
      const candidate = await foundry.applications.api.DialogV2.prompt({
        window: { title: localize("SwapAbility") },
        modal: true,
        position: { width: 510 },
        content: `<div class="form-group"><label for="spf-ability-choice">${esc(localize("ReplacementAbility"))}</label>
          <select id="spf-ability-choice" name="abilityChoice">${options}</select></div>`,
        ok: {
          label: "SIMPLYSF2E.Generator.SwapAbility",
          callback: (_event, button) => pool[Number(button.form.elements.abilityChoice.value)]
        },
        rejectClose: false
      });
      if (!candidate || !currentPreview()) return;
      const doc = await getCandidateDocument(candidate, getPacksFor("abilities"));
      const [available] = doc?.type === "action"
        ? rerollPool([{ ...candidate, name: doc.name }], { concept, kind: "ability", index })
        : [];
      const next = available
        ? await rerollAbilityInto(concept, resolved, { index, candidate: available, exactContent: true })
        : null;
      if (!currentPreview()) return;
      if (!next) {
        ui.notifications.warn(localize("SwapAbilityUnavailable"));
        return;
      }
      const manifest = completionManifest({ mode: "monster", concept: next.concept, resolved: next.resolved });
      assertComplete(manifest);
      this.#concept = next.concept;
      this.#resolved = next.resolved;
      this.#manifest = manifest;
      this.#flashPick = `[data-action="swapAbility"][data-index="${index}"]`;
    } catch (err) {
      console.warn(`${MODULE_ID} | ability swap failed`, err);
      if (currentPreview()) ui.notifications.warn(localize("SwapAbilityUnavailable"));
    } finally {
      this.#endBusy();
      if (this.rendered && !this._closed) await this.render();
    }
  }

  static async #onRepairSpell(_event, target) {
    const mode = this.#manifest?.mode;
    if (!game.user?.isGM || this.#busy || this.#createPending || !this.#creaturePreviewActive()
      || !["monster", "npc"].includes(mode)) return;
    const concept = this.#concept;
    const resolved = this.#resolved;
    const index = Number(target?.dataset?.index);
    const current = rerollTarget(concept, "spell", index);
    const slot = resolved?.spells?.[index];
    if (!current || !slot || slot.entry) return;

    const { tradition } = concept.spellcasting;
    const { rank } = current;
    const poolOptions = { concept, kind: "spell", index, allowCurrent: true };
    this.#beginBusy();
    const epoch = this.#previewEpoch;
    const stillCurrent = () => this.rendered && !this._closed && this.#previewEpoch === epoch
      && this.#input.mode === mode && this.#concept === concept && this.#resolved === resolved;
    const unavailable = () => ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.Generator.RepairSpellUnavailable"));
    try {
      const catalog = await getSpellRepairCandidates(tradition, rank);
      if (!stillCurrent()) return;
      const pool = rerollPool(catalog, poolOptions);
      if (!pool.length) {
        ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.Generator.RepairSpellNone"));
        return;
      }
      const choices = pool.map(({ name, ref }, i) => {
        const pack = game.packs.get(ref.packId)?.metadata?.label ?? ref.packId;
        return `<option value="${i}">${esc(`${name} · ${pack}`)}</option>`;
      }).join("");
      const label = esc(game.i18n.format("SIMPLYSF2E.Generator.RepairSpellLabel", { name: current.name }));
      const candidate = await foundry.applications.api.DialogV2.prompt({
        window: { title: game.i18n.localize("SIMPLYSF2E.Generator.RepairSpell") },
        modal: true,
        position: { width: 510 },
        content: `<div class="form-group"><label for="spf-spell-repair">${label}</label>
          <select id="spf-spell-repair" name="spellChoice">${choices}</select></div>`,
        ok: {
          label: "SIMPLYSF2E.Generator.RepairSpell",
          callback: (_event, button) => pool[Number(button.form.elements.spellChoice.value)]
        },
        rejectClose: false
      });
      if (!candidate || !stillCurrent()) return;
      const doc = await getCandidateDocument(candidate, getPacksFor("spells"));
      if (!stillCurrent()) return;
      const [replacement] = matchesSpellRepairSlot(doc, tradition, rank) && getPacksFor("spells").includes(candidate.ref.packId)
        ? rerollPool([{ ...candidate, name: doc.name }], poolOptions) : [];
      if (!replacement) {
        unavailable();
        return;
      }

      const next = applyRerollPick(concept, { kind: "spell", index, candidate: replacement });
      const spells = [...resolved.spells];
      spells[index] = { spell: next.spellcasting.spells[index], entry: replacement.ref };
      const nextResolved = { ...resolved, spells };
      // A single repair can stick while other required picks still need work.
      this.#manifest = completionManifest({ mode, concept: next, resolved: nextResolved });
      this.#concept = next;
      this.#resolved = nextResolved;
      this.#flashPick = `[data-action="rerollPick"][data-kind="spell"][data-index="${index}"]`;
    } catch (err) {
      console.warn(`${MODULE_ID} | spell repair failed`, err);
      if (stillCurrent()) unavailable();
    } finally {
      this.#endBusy();
      if (this.rendered && !this._closed) await this.render();
    }
  }

  /** Reroll one pick from an issued catalog of the same kind and slot. */
  static async #onRerollPick(_event, target) {
    const kind = target?.dataset?.kind;
    const index = Number(target?.dataset?.index);
    if (this.#busy || !this.#concept || !this.#resolved || !REROLL_KINDS.includes(kind)) return;
    const current = rerollTarget(this.#concept, kind, index);
    if (!current) return;
    const currentName = typeof current === "string" ? current : current.name;
    const slot = `${kind}:${index}`;
    this.#beginBusy();
    this.#error = null;
    const label = game.i18n.localize("SIMPLYSF2E.Progress.PickReroll");
    let signal;
    try {
      signal = this._beginProgress([["reroll", label]]);
      await this._setStep("reroll");
      const concept = this.#concept;
      const keywords = rerollKeywords(concept, kind, index);
      const catalog = kind === "spell"
        ? await getSpellCandidates(concept.spellcasting.tradition, concept.spellcasting.maxRank, keywords)
        : kind === "feat"
          ? await getFeatCandidates({ level: Math.max(concept.level, 1), category: "class" })
          : await getAbilityCandidates(keywords);
      const pool = rerollPool(catalog, { concept, kind, index, rejected: [...(this.#rerollRejected.get(slot) ?? [])] });
      if (!pool.length) {
        ui.notifications.warn("SIMPLYSF2E.Generator.RerollPickNone", { localize: true, format: { name: currentName }, escape: true });
        return;
      }
      const { candidate, usage } = await selectRerollPick({
        concept, kind, current: currentName, candidates: pool,
        onProgress: (p) => this._onAIProgress(p), signal
      });
      this._recordTokens(label, usage);
      this._throwIfCancelled();
      if (!candidate) {
        ui.notifications.warn("SIMPLYSF2E.Generator.RerollPickInvalid", { localize: true, format: { name: currentName }, escape: true });
        return;
      }
      let next;
      let resolved;
      if (kind === "ability") {
        // The same resolve decision as the early check (builder.mjs rerollAbilityInto).
        const rerolled = await rerollAbilityInto(concept, this.#resolved, { index, candidate });
        if (!rerolled) {
          ui.notifications.warn("SIMPLYSF2E.Generator.RerollPickBlocked", { localize: true, format: { name: currentName }, escape: true });
          return;
        }
        next = rerolled.concept;
        resolved = rerolled.resolved;
      } else {
        next = applyRerollPick(concept, { kind, index, candidate });
        resolved = { ...this.#resolved };
        if (kind === "spell") {
          resolved.spells = [...resolved.spells];
          resolved.spells[index] = { spell: next.spellcasting.spells[index], entry: candidate.ref };
        } else {
          resolved.feats = [...resolved.feats];
          resolved.feats[index] = { name: candidate.name, entry: candidate.ref };
        }
      }
      const manifest = completionManifest({ mode: this.#manifest?.mode ?? "monster", concept: next, resolved });
      assertComplete(manifest);
      if (!this.#rerollRejected.has(slot)) this.#rerollRejected.set(slot, new Set());
      this.#rerollRejected.get(slot).add(currentName);
      this.#concept = next;
      this.#resolved = resolved;
      this.#manifest = manifest;
      this.#flashPick = `[data-action="rerollPick"][data-kind="${kind}"][data-index="${index}"]`;
    } catch (err) {
      this.#noteGenerationFailure(err, "pick reroll");
    } finally {
      this.#endBusy({ finishRun: true });
      await this.render();
    }
  }

  static async #onDiscard() {
    if (this.#busy || this.#createPending) return;
    const onScreen = this.#onScreenPreview();
    if (!await this._confirm("SIMPLYSF2E.Generator.DiscardTitle", "SIMPLYSF2E.Generator.DiscardConfirm")) return;
    // Only discard the preview the GM confirmed: Open may have swapped it meanwhile.
    if (this.#busy || this.#onScreenPreview() !== onScreen) return;
    this.#readForm();
    this.#concept = null;
    this.#resolved = null;
    this.#encounter = null;
    this.#pcConcept = null;
    this.#pcResolved = null;
    this.#manifest = null;
    this.#rerollRejected.clear();
    this.#gearPins.clear();
    this.#reskinFlavor = null;
    this.#previewMeta = null;
    this.#error = null;
    this._tokenUsage = [];
    await this.render();
  }

  /** Identity of the preview on screen (its root state object), or null. */
  #onScreenPreview() {
    return this.#concept ?? this.#encounter ?? this.#pcConcept ?? this.#reskinFlavor ?? null;
  }

  /** Capture exactly the prompt and preset used, without keeping provider credentials. */
  #beginAIRecord(prompt, isRandom, replay) {
    const { model, connectionName } = getProviderRequestConfig();
    const recipe = replay?.recipe ?? {
      input: { ...this.#input, prompt, ...(isRandom ? { preset: "" } : {}) },
      preset: isRandom || this.#input.mode === "reskin" ? null : findPreset(this.#input.preset)?.prompt ?? null,
      ...(this.#input.mode === "reskin" ? {
        reskinSource: { ...this.#reskinSource },
        reskinLevel: this.#reskinLevel
      } : {})
    };
    return { recipe, model, connection: connectionName, started: performance.now(), replayOf: replay?.id };
  }

  /** Remember when the preview was made and snapshot its original picks and actual usage. */
  #markPreview(run) {
    this.#previewMeta = {
      mode: this.#input.mode,
      level: this.#input.mode === "reskin" ? (this.#reskinSource ? this.#reskinTargetLevel() : null) : this.#input.level,
      at: Date.now()
    };
    const { mode } = this.#previewMeta;
    const state = {
      concept: this.#concept, resolved: this.#resolved, encounter: this.#encounter,
      pcConcept: this.#pcConcept, pcResolved: this.#pcResolved, reskinFlavor: this.#reskinFlavor,
      reskinSource: this.#reskinSource
    };
    const usage = lastRunTokenTotal(this._tokenUsage);
    const entry = {
      id: `run-${++this.#runSeq}`, mode, name: previewNameOf(state, mode),
      recipe: run.recipe, model: run.model, connection: run.connection,
      elapsedMs: Math.max(0, performance.now() - run.started),
      tokens: usage ? game.i18n.format(usage.estimated ? "SIMPLYSF2E.Tokens.TotalEstimated" : "SIMPLYSF2E.Tokens.Total", {
        total: usage.total.toLocaleString()
      }) : null,
      cost: this._formatRunCost(this._runCostInfo()),
      picks: snapshotPicks(state, mode)
    };
    this.#aiRuns = rememberRun(this.#aiRuns, entry, run.replayOf);
    const retained = this.#aiRuns[mode];
    if (run.replayOf && findRecent(retained, run.replayOf)) this.#compareIds[mode] = [run.replayOf, entry.id];
    else this.#compareIds[mode] = (this.#compareIds[mode] ?? []).filter((id) => findRecent(retained, id));
  }

  /** The on-screen preview as a Recent generations entry, or null when there is none. */
  #capturePreview() {
    const all = {
      concept: this.#concept, resolved: this.#resolved, manifest: this.#manifest,
      encounter: this.#encounter, pcConcept: this.#pcConcept, pcResolved: this.#pcResolved,
      reskinSource: this.#reskinSource, reskinFlavor: this.#reskinFlavor,
      reskinLevel: this.#reskinLevel, reskinData: this.#reskinData, reskinSources: this.#reskinSources
    };
    const mode = previewModeOf(all, this.#previewMeta?.mode ?? this.#manifest?.mode);
    if (!mode) return null;
    // Keep only the fields this mode's preview reads, so restoring one entry
    // can never bring back a second, stale preview from another mode.
    const state = {
      monster: { concept: all.concept, resolved: all.resolved, manifest: all.manifest, rerollRejected: this.#copyRerollRejected(), gearPins: [...this.#gearPins] },
      npc: { concept: all.concept, resolved: all.resolved, manifest: all.manifest, rerollRejected: this.#copyRerollRejected(), gearPins: [...this.#gearPins] },
      encounter: { encounter: all.encounter },
      character: { pcConcept: all.pcConcept, pcResolved: all.pcResolved, manifest: all.manifest },
      reskin: { reskinSource: all.reskinSource, reskinFlavor: all.reskinFlavor, reskinLevel: all.reskinLevel, reskinData: all.reskinData, reskinSources: all.reskinSources }
    }[mode];
    return {
      id: `recent-${++this.#recentSeq}`,
      mode,
      name: previewNameOf(all, mode),
      level: this.#previewMeta?.level ?? null,
      at: this.#previewMeta?.at ?? Date.now(),
      tokenUsage: [...(this._tokenUsage ?? [])],
      state
    };
  }

  /** A detached copy of the per-slot rejected reroll names, owned by one preview. */
  #copyRerollRejected(source = this.#rerollRejected) {
    return new Map([...(source ?? [])].map(([slot, names]) => [slot, new Set(names)]));
  }

  /**
   * Leave the busy state. Every run ends here, from a `finally`, so a failed,
   * cancelled or thrown run always unlocks the window. `finishRun` also drops
   * the progress card and the run's abort signal (SpfApp._finishRun); the
   * create-only steps never opened one.
   */
  #endBusy({ finishRun = false } = {}) {
    this.#busy = false;
    this.#busyMessage = null;
    this.#draftPreview = null;
    this.#briefOverride = null;   // a finished run or create puts the brief back on automatic
    if (finishRun) this._finishRun();
  }

  /** Mark a run as started: set busy and take over the preview epoch so a late load leaves it alone. */
  #beginBusy() {
    this.#busy = true;
    this.#previewEpoch += 1;
  }

  /** Move the on-screen preview into Recent generations before anything replaces it. */
  #stashPreview() {
    const entry = this.#capturePreview();
    if (entry) this.#recent = rememberRecent(this.#recent, entry);
    this.#concept = null;
    this.#draftPreview = null;
    this.#resolved = null;
    this.#manifest = null;
    this.#encounter = null;
    this.#pcConcept = null;
    this.#pcResolved = null;
    this.#reskinFlavor = null;
    this.#rerollRejected.clear();
    this.#gearPins.clear();
    this.#previewMeta = null;
    this.#previewEpoch += 1;
  }

  #buildRecentContext() {
    return buildRecentContext(this.#recent);
  }

  #draftKey(kind) {
    const storeKey = kind === "encounter" ? encounterDraftStoreKey : monsterDraftStoreKey;
    return storeKey(game.world.id, game.user.id);
  }

  #draftList(kind) {
    if (!game.user?.isGM || !game.world?.id) return [];
    try {
      return readMonsterDrafts(localStorage, this.#draftKey(kind))
        .map(({ id, name }) => ({ id, name }));
    } catch {
      return [];
    }
  }

  async #savePrepDraft(kind) {
    if (!game.user?.isGM || this.#busy || this.#createPending || this.#draftOperation
      || this.#input.mode !== kind) return;
    const isEncounter = kind === "encounter";
    const preview = isEncounter ? this.#encounter : this.#concept;
    if (!preview || (!isEncounter && (this.#previewMeta?.mode !== "monster" || !this.#manifest?.complete))) return;
    this.#draftOperation = true;
    try {
      const label = game.i18n.localize("SIMPLYSF2E.PrepDrafts.Save");
      const name = await foundry.applications.api.DialogV2.prompt({
        window: { title: label },
        modal: true,
        content: `<div class="form-group"><label for="spf-draft-name">${esc(game.i18n.localize("SIMPLYSF2E.PrepDrafts.Name"))}</label>
          <input id="spf-draft-name" type="text" maxlength="80" name="draftName" value="${esc(preview.name.slice(0, 80))}" autofocus required></div>`,
        ok: { label, callback: (_event, button) => button.form.elements.draftName.value.trim() },
        rejectClose: false
      });
      if (isEncounter) await this.#stepQueue;
      if (!name || this._closed || this.#busy || this.#createPending || this.#input.mode !== kind
        || preview !== (isEncounter ? this.#encounter : this.#concept)) return;
      if (isEncounter && !preview.members.some((member) => member.count > 0)) return;
      const key = this.#draftKey(kind);
      const drafts = readMonsterDrafts(localStorage, key);
      const id = foundry.utils.randomID();
      const draft = isEncounter ? captureEncounterDraft(id, name, preview) : captureMonsterDraft({
        id, name, concept: preview, resolved: this.#resolved,
        gearPins: this.#gearPins, rerollRejected: this.#rerollRejected
      });
      writeMonsterDrafts(localStorage, key, [draft, ...drafts]);
    } catch (err) {
      console.warn(`${MODULE_ID} | draft save failed`, err);
      ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.PrepDrafts.SaveFailed"));
      return;
    } finally {
      this.#draftOperation = false;
    }
    ui.notifications.info(game.i18n.localize("SIMPLYSF2E.PrepDrafts.Saved"));
    await this.render({ parts: ["result"] });
  }

  static async #onOpenPrepDraft(_event, target) {
    if (!game.user?.isGM || this.#busy || this.#createPending || this.#draftOperation) return;
    const kind = target?.dataset?.draftKind === "encounter" ? "encounter" : "monster";
    const startingMode = this.#input.mode;
    const epoch = this.#previewEpoch;
    const onScreen = this.#onScreenPreview();
    this.#draftOperation = true;
    try {
      const draft = readMonsterDrafts(localStorage, this.#draftKey(kind)).find(({ id }) => id === target?.dataset?.draftId);
      if (!draft) return;
      await this.#stepQueue;
      const state = kind === "encounter" ? { encounter: await restoreEncounterDraft(draft) } : await restoreMonsterDraft(draft);
      if (this._closed || this.#busy || this.#createPending || epoch !== this.#previewEpoch
        || onScreen !== this.#onScreenPreview() || this.#input.mode !== startingMode) return;
      this.#readForm();
      const level = kind === "encounter" ? state.encounter.partyLevel : state.concept.level;
      await this.#restorePreview({ mode: kind, level, at: Date.now(), tokenUsage: [], state });
    } catch (err) {
      console.warn(`${MODULE_ID} | draft open failed`, err);
      if (kind === "encounter" && err?.memberName) {
        ui.notifications.warn("SIMPLYSF2E.PrepDrafts.MemberUnavailable", {
          localize: true, format: { name: err.memberName }, escape: true
        });
      } else {
        ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.PrepDrafts.OpenFailed"));
      }
    } finally {
      this.#draftOperation = false;
    }
  }

  static async #onDeletePrepDraft(_event, target) {
    if (!game.user?.isGM || this.#busy || this.#createPending || this.#draftOperation) return;
    const kind = target?.dataset?.draftKind === "encounter" ? "encounter" : "monster";
    const id = target?.dataset?.draftId;
    if (!id) return;
    this.#draftOperation = true;
    try {
      const message = kind === "encounter" ? "SIMPLYSF2E.PrepDrafts.DeleteEncounter" : "SIMPLYSF2E.PrepDrafts.DeleteConfirm";
      if (!await this._confirm("SIMPLYSF2E.PrepDrafts.DeleteTitle", message)) return;
      const key = this.#draftKey(kind);
      writeMonsterDrafts(localStorage, key, readMonsterDrafts(localStorage, key).filter((draft) => draft.id !== id));
      await this.render({ parts: ["result"] });
    } catch (err) {
      console.warn(`${MODULE_ID} | draft removal failed`, err);
      ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.PrepDrafts.DeleteFailed"));
    } finally {
      this.#draftOperation = false;
    }
  }

  /** Bring an earlier preview back on screen; the current one takes its place in the list. */
  static async #onOpenRecent(event, target) {
    if (this.#busy || this.#createPending) return;
    const entry = findRecent(this.#recent, target?.dataset?.recentId);
    if (!entry) return;
    this.#readForm();
    this.#recent = forgetRecent(this.#recent, entry.id);
    return this.#restorePreview(entry);
  }

  async #restorePreview(entry) {
    this.#stashPreview();
    const state = entry.state;
    this.#concept = state.concept ?? null;
    this.#resolved = state.resolved ?? null;
    this.#manifest = state.manifest ?? null;
    this.#encounter = state.encounter ?? null;
    this.#pcConcept = state.pcConcept ?? null;
    this.#pcResolved = state.pcResolved ?? null;
    this.#reskinFlavor = state.reskinFlavor ?? null;
    this.#rerollRejected = this.#copyRerollRejected(state.rerollRejected);
    this.#gearPins = new Set(state.gearPins);
    if (entry.mode === "reskin") {
      this.#reskinSource = state.reskinSource;
      this.#reskinLevel = state.reskinLevel ?? null;
      this.#reskinData = state.reskinData ?? null;
      this.#reskinSources = state.reskinSources ?? {};
    }
    this.#previewMeta = { mode: entry.mode, level: entry.level, at: entry.at };
    this._tokenUsage = [...entry.tokenUsage];
    this.#input.mode = entry.mode;
    if (entry.mode === "encounter" && this.#encounter) {
      this.#input.level = this.#encounter.partyLevel;
      this.#input.partySize = this.#encounter.partySize;
    }
    this.#input.prompt = this.#modePrompts[entry.mode] ?? "";
    const [levelMin, levelMax] = ["monster", "npc"].includes(entry.mode) ? [-1, 24] : [1, 20];
    this.#input.level = Math.min(levelMax, Math.max(levelMin, this.#input.level));
    // The character review card is about an actor that already exists; keep it.
    this.#created = null;
    this.#error = null;
    this._skipFormReadOnce = true;   // show the restored mode, do not read the previous mode's form back
    await this.render();
  }

  static async #onForgetRecent(event, target) {
    if (this.#busy || this.#createPending) return;
    this.#recent = forgetRecent(this.#recent, target?.dataset?.recentId);
    await this.render({ parts: ["result"] });
  }

  static async #onCompareRun(_event, target) {
    if (this.#busy || this.#createPending || this.#chatPending) return;
    const mode = this.#input.mode;
    const entry = findRecent(this.#aiRuns[mode], target?.dataset?.runId);
    if (!entry) return;
    this.#compareIds[mode] = selectComparison(this.#compareIds[mode] ?? [], entry.id);
    await this.render({ parts: ["result"] });
    this.element?.querySelector(`[data-action="compareRun"][data-run-id="${entry.id}"]`)?.focus({ preventScroll: true });
  }

  static #onReplayRun(_event, target) {
    if (this.#busy || this.#createPending || this.#chatPending) return;
    const entry = findRecent(this.#aiRuns[this.#input.mode], target?.dataset?.runId);
    if (!entry) return;
    return this.runFromChat(entry.recipe.input, { remember: false, replay: entry });
  }

  /** Open the Manage Custom Presets dialog (edit/duplicate/delete/export/import). */
  static #onManagePresets() {
    this.#readForm();
    this.#managePresets ??= new ManagePresetsApp({ generator: this });
    this.#managePresets.render(true);
  }

  /** Singleton Manage Presets dialog for this generator window. */
  #managePresets = null;
}
