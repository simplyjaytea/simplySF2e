import {
  MODULE_ID, SETTINGS, apiBaseUrlCredentialInfo, createProviderConnection, deleteProviderConnection,
  ensureProviderBank, getActiveCostProfiles, getActiveProviderPrices, getJevRequestConfig, getProviderAuthWarningKey, getProviderRequestConfig,
  isLikelyKeylessLocalEndpoint, normalizeApiBaseUrl, selectProviderConnection
} from "./settings.mjs";
import { COST_PROFILE_IDS, COST_PROFILE_LABEL_KEYS, costProfilesKey, profilesFromForm } from "./cost-profiles.mjs";
import {
  connectionFormDirty, connectionFormValues, saveProviderConnection, savedConnectionForDirty, snapshotProviderConnection
} from "./provider-connect.mjs";
import { listProviderModels, testProviderConnection } from "./ai.mjs";
import {
  JEV_SOURCES, TYPESAFE_JEV_ENDPOINT, normalizeJevSource, normalizeTypeSafeEndpoint, testJevConnection
} from "./jev.mjs";
import { esc } from "./text.mjs";
import { parsePrice } from "./cost.mjs";
import { anotherRunInProgress, refreshOtherConnectionViews } from "./app-base.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export const PROVIDER_PRESETS = Object.freeze([
  { id: "deepseek", label: "DeepSeek", icon: "fa-cloud", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-v4-flash" },
  { id: "openai", label: "OpenAI", icon: "fa-cloud", baseUrl: "https://api.openai.com/v1", model: "gpt-6-luna" },
  { id: "openrouter", label: "OpenRouter", icon: "fa-cloud", baseUrl: "https://openrouter.ai/api/v1", model: "deepseek/deepseek-v4.1-flash" },
  { id: "ollama", label: "Ollama", icon: "fa-server", baseUrl: "http://localhost:11434/v1", model: "" },
  { id: "lmstudio", label: "LM Studio", icon: "fa-server", baseUrl: "http://localhost:1234/v1", model: "" },
  { id: "basalt", label: "Basalt", icon: "fa-server", baseUrl: "http://localhost:8080/v1", model: "" },
  { id: "custom", label: "Custom", icon: "fa-sliders", baseUrl: "", model: "", preserve: true }
]);

/** Localized labels for the fields the Unsaved changes dialog can name. */
const UNSAVED_FIELD_LABELS = Object.freeze({
  connectionName: "SIMPLYSF2E.ProviderSetup.ConnectionName",
  apiBaseUrl: "SIMPLYSF2E.Settings.ApiBaseUrl.Name",
  model: "SIMPLYSF2E.Settings.Model.Name",
  apiKey: "SIMPLYSF2E.Settings.ApiKey.Name",
  clearApiKey: "SIMPLYSF2E.ProviderSetup.ClearApiKey",
  inputPerM: "SIMPLYSF2E.ProviderSetup.PriceInput",
  outputPerM: "SIMPLYSF2E.ProviderSetup.PriceOutput",
  costProfiles: "SIMPLYSF2E.ProviderSetup.CostProfilesLegend",
  jevSource: "SIMPLYSF2E.ProviderSetup.JevSourceLabel",
  jevEndpoint: "SIMPLYSF2E.ProviderSetup.JevEndpointLabel",
  jevApiKey: "SIMPLYSF2E.ProviderSetup.JevKeyLabel",
  clearJevApiKey: "SIMPLYSF2E.ProviderSetup.ClearJevKey"
});

/** Prices as the summary line shows them, as used after a save. */
function pricesSummaryText(prices) {
  if (prices.inputPerM == null && prices.outputPerM == null) return game.i18n.localize("SIMPLYSF2E.ProviderSetup.CostNotSet");
  const shown = (value) => (value == null ? "—" : `$${value}`);
  return game.i18n.format("SIMPLYSF2E.ProviderSetup.CostSummary", { input: shown(prices.inputPerM), output: shown(prices.outputPerM) });
}

/**
 * Presets that talk to a server the GM runs, so the local-server hint applies,
 * each with its own step for letting this Foundry page call it (CORS). Custom
 * gets the general rule.
 */
const LOCAL_SERVER_STEPS = Object.freeze({
  ollama: "SIMPLYSF2E.ProviderSetup.LocalServerOllama",
  lmstudio: "SIMPLYSF2E.ProviderSetup.LocalServerLmStudio",
  basalt: "SIMPLYSF2E.ProviderSetup.LocalServerBasalt",
  custom: "SIMPLYSF2E.ProviderSetup.LocalServerCustom"
});
const LOCAL_PRESET_IDS = new Set(Object.keys(LOCAL_SERVER_STEPS));

const LOCAL_START_STEPS = Object.freeze({
  ollama: "SIMPLYSF2E.ProviderSetup.LocalStartOllama",
  lmstudio: "SIMPLYSF2E.ProviderSetup.LocalStartLmStudio",
  basalt: "SIMPLYSF2E.ProviderSetup.LocalStartBasalt",
  custom: "SIMPLYSF2E.ProviderSetup.LocalStartCustom"
});
const LOCAL_CONTEXT_STEPS = Object.freeze({
  ollama: "SIMPLYSF2E.ProviderSetup.LocalContextOllama",
  lmstudio: "SIMPLYSF2E.ProviderSetup.LocalContextLmStudio",
  basalt: "SIMPLYSF2E.ProviderSetup.LocalContextBasalt",
  custom: "SIMPLYSF2E.ProviderSetup.LocalContextCustom"
});

/** Foundry origin the local server must allow. */
export function localFoundryOrigin() {
  return globalThis.location?.origin ?? "Foundry";
}

/** Checklist lines for one local preset. */
export function localSetupContext(presetId) {
  const origin = localFoundryOrigin();
  const id = LOCAL_PRESET_IDS.has(presetId) ? presetId : "custom";
  return {
    localFoundryOrigin: origin,
    localStartStep: game.i18n.localize(LOCAL_START_STEPS[id]),
    localServerStep: game.i18n.format(LOCAL_SERVER_STEPS[id], { origin }),
    localContextStep: game.i18n.localize(LOCAL_CONTEXT_STEPS[id])
  };
}

/**
 * The preset tile for a saved endpoint: the preset whose address it is, else
 * the preset of the provider the address names, else Custom. Only the exact
 * address lights Basalt: its port, 8080, is also llama.cpp's and LocalAI's
 * default, so describeProvider never names a server Basalt from the port.
 */
export function presetForEndpoint(baseUrl, providerId) {
  const url = normalizeApiBaseUrl(baseUrl);
  const exact = url
    ? PROVIDER_PRESETS.find((preset) => preset.baseUrl && normalizeApiBaseUrl(preset.baseUrl) === url)
    : null;
  if (exact) return exact.id;
  return PROVIDER_PRESETS.some((preset) => preset.id === providerId) ? providerId : "custom";
}

/**
 * Toast for a Test Jev result: `{ level, key, data }`. Pure so it is node-testable.
 * A browser reports a CORS refusal as a plain network error, so on the official
 * TypeSafe endpoint a network failure names the known CORS block; on a GM's own
 * proxy it names that address instead.
 */
export function jevTestNotice(result) {
  const source = JEV_SOURCES[normalizeJevSource(result?.source)]?.label ?? "OpenRouter";
  const seconds = (Math.max(0, Number(result?.ms) || 0) / 1000).toFixed(1);
  if (result?.ok) return { level: "info", key: "SIMPLYSF2E.ProviderSetup.JevTestSuccess", data: { source, seconds } };
  const fail = (suffix, data = {}) => ({ level: "error", key: `SIMPLYSF2E.ProviderSetup.JevTest${suffix}`, data: { source, ...data } });
  switch (result?.reason) {
    case "unconfigured": return fail("Off");
    case "http": return [401, 403].includes(result.status) ? fail("BadKey", { status: result.status }) : fail("Http", { status: result.status || "?" });
    case "network":
      if (result.source !== "typesafe") return fail("Network");
      return result.endpoint && result.endpoint !== TYPESAFE_JEV_ENDPOINT
        ? fail("ProxyNetwork", { endpoint: result.endpoint })
        : fail("TypeSafeCors");
    case "timeout": return fail("Timeout");
    case "shape": return fail("Shape");
    default: return fail("Network");
  }
}

/** Focused provider setup, reachable both from module settings and the generator. */
export class ProviderSetupApp extends HandlebarsApplicationMixin(ApplicationV2) {
  /** Everyone waiting to hear about a saved connection (each opener's header strip). */
  #savedListeners = new Set();
  #selectedPreset = null;
  #keysElement = null;
  #availableModels = [];
  #modelsBaseUrl = "";
  #busy = false;
  #pricesOpen = false;
  #costProfilesOpen = false;
  #costProfileError = null;
  #costProfileErrorId = null;
  #renderedCostProfile = null;
  #priceError = null;
  /** Which manual price the last validation rejected: "input", "output" or null. */
  #priceErrorField = null;
  #jevOpen = false;
  /** The connection the open form was rendered for, and its saved values then (to tell edits from the original). */
  #renderedConnectionId = null;
  #renderedSaved = null;

  constructor(options = {}, onSaved = null) {
    if (typeof options === "function") {
      onSaved = options;
      options = {};
    }
    super(options);
    this.addSavedListener(onSaved);
  }

  /** The window already on screen under this id, if any (the settings menu builds its own instances). */
  static #live() {
    return foundry.applications.instances?.get?.(ProviderSetupApp.DEFAULT_OPTIONS.id) ?? null;
  }

  /**
   * Bring an already open window to the front without re-rendering it: its form
   * holds unsaved edits and is patched in place, so a re-render could drop them.
   */
  static #bringToFront(live) {
    if (live.minimized) live.maximize?.();
    live.bringToFront?.();
  }

  /**
   * Open Provider Setup, or reach the one already open. `onSaved` is told when
   * a connection is saved either way. Use this instead of `new ProviderSetupApp()`.
   */
  static open(onSaved = null) {
    const live = ProviderSetupApp.#live();
    if (live) {
      live.addSavedListener(onSaved);
      if (live.rendered === false) live.render(true);
      else ProviderSetupApp.#bringToFront(live);
      return live;
    }
    const app = new ProviderSetupApp({}, onSaved);
    app.render(true);
    return app;
  }

  /** Call `listener` after every connection save while this window is open; cleared on close. */
  addSavedListener(listener) {
    if (typeof listener === "function") this.#savedListeners.add(listener);
  }

  /** Every listener runs; one that throws is logged and does not stop the others. */
  async #notifySaved() {
    for (const listener of [...this.#savedListeners]) {
      try {
        await listener();
      } catch (err) {
        console.error("simplysf2e | a Provider Setup save listener failed", err);
      }
    }
  }

  /**
   * The settings menu builds `new ProviderSetupApp()` under the fixed id. When
   * another instance is already open, hand over to it (listeners included)
   * instead of replacing its DOM and losing its unsaved edits.
   */
  async render(options = {}, _options = {}) {
    const live = ProviderSetupApp.#live();
    if (live && live !== this && live instanceof ProviderSetupApp && live.rendered !== false) {
      for (const listener of this.#savedListeners) live.addSavedListener(listener);
      this.#savedListeners.clear();
      ProviderSetupApp.#bringToFront(live);
      return live;
    }
    return super.render(options, _options);
  }

  _onClose(options) {
    this.#savedListeners.clear();
    return super._onClose?.(options);
  }

  static DEFAULT_OPTIONS = {
    id: "simplysf2e-provider-setup",
    tag: "form",
    classes: ["simplysf2e"],
    window: {
      title: "SIMPLYSF2E.ProviderSetup.Title",
      icon: "fa-solid fa-plug-circle-check",
      resizable: true
    },
    position: { width: 520, height: "auto" },
    form: {
      handler: ProviderSetupApp.#onSubmit,
      submitOnChange: false,
      closeOnSubmit: false
    },
    actions: {
      chooseProvider: ProviderSetupApp.#onChooseProvider,
      copyFoundryOrigin: ProviderSetupApp.#onCopyFoundryOrigin,
      loadModels: ProviderSetupApp.#onLoadModels,
      saveAndTest: ProviderSetupApp.#onSaveAndTest,
      saveJevKey: ProviderSetupApp.#onSaveJevKey,
      testJev: ProviderSetupApp.#onTestJev,
      createConnection: ProviderSetupApp.#onCreateConnection,
      deleteConnection: ProviderSetupApp.#onDeleteConnection,
      cancel: ProviderSetupApp.#onCancel
    }
  };

  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/provider-setup.hbs`, scrollable: [""] }
  };

  async _prepareContext() {
    await ensureProviderBank();
    const state = getProviderRequestConfig();
    if (this.#modelsBaseUrl && state.baseUrl !== this.#modelsBaseUrl) {
      this.#availableModels = [];
      this.#modelsBaseUrl = "";
    }
    const selected = this.#selectedPreset ?? presetForEndpoint(state.baseUrl, state.provider.id);
    const prices = getActiveProviderPrices();
    this.#renderedConnectionId = state.connectionId;
    const costProfiles = getActiveCostProfiles();
    this.#renderedCostProfile = costProfiles?.active ?? "standard";
    this.#renderedSaved = savedConnectionForDirty(snapshotProviderConnection(), {
      connectionName: state.connectionName,
      prices,
      costProfiles: costProfilesKey(costProfiles)
    });
    const jev = ProviderSetupApp.#jevContext();
    const pricesSummary = (prices.inputPerM == null && prices.outputPerM == null)
      ? null
      : { input: prices.inputPerM == null ? "—" : `$${prices.inputPerM}`, output: prices.outputPerM == null ? "—" : `$${prices.outputPerM}` };
    const providers = PROVIDER_PRESETS.map((provider) => ({
      ...provider,
      selected: provider.id === selected
    }));
    return {
      providers,
      hostedProviders: providers.filter((provider) => provider.id === "deepseek" || provider.id === "openai" || provider.id === "openrouter"),
      localProviders: providers.filter((provider) => provider.id === "ollama" || provider.id === "lmstudio" || provider.id === "basalt"),
      customProvider: providers.find((provider) => provider.id === "custom"),
      connections: state.connections,
      connectionName: state.connectionName,
      canDeleteConnection: state.connections.length > 1,
      apiBaseUrl: state.baseUrl,
      // Standing warning under the URL field while it holds a credential (non-blocking; text only, never the value).
      baseUrlCredential: state.baseUrlCredential ?? null,
      storedUrlWarning: ProviderSetupApp.#storedUrlWarningText(state.baseUrl),
      model: state.model,
      availableModels: this.#availableModels,
      inputPerM: prices.inputPerM ?? "",
      outputPerM: prices.outputPerM ?? "",
      hasApiKey: state.hasConfiguredApiKey,
      ...jev,
      ...ProviderSetupApp.#costProfileContext(costProfiles, state),
      costProfilesOpen: this.#costProfileError != null || this.#costProfilesOpen,
      costProfileError: this.#costProfileError,
      pricesOpen: this.#priceError != null || this.#pricesOpen,
      priceError: this.#priceError,
      priceErrorField: this.#priceErrorField,
      pricesSummary,
      jevOpen: jev.jevOnTypeSafe || jev.hasJevKey || this.#jevOpen,
      showLocalHint: LOCAL_PRESET_IDS.has(selected),
      busyStatus: "",
      ...localSetupContext(selected)
    };
  }

  static #costProfileContext(profiles, state) {
    const active = COST_PROFILE_IDS.includes(profiles?.active) ? profiles.active : "standard";
    const row = profiles?.[active] ?? {};
    const budgetLabel = Number(row.tokenBudget) > 0
      ? Number(row.tokenBudget).toLocaleString()
      : game.i18n.localize("SIMPLYSF2E.ProviderSetup.CostProfilesBudgetOff");
    const label = game.i18n.localize(COST_PROFILE_LABEL_KEYS[active] ?? COST_PROFILE_LABEL_KEYS.standard);
    return {
      localCostProfile: Boolean(state?.keylessLocal),
      costProfileSummary: game.i18n.format("SIMPLYSF2E.ProviderSetup.CostProfilesSummary", {
        profile: label,
        budget: budgetLabel,
        width: state?.keylessLocal ? 1 : (row.concurrency ?? 3)
      }),
      costProfileRows: COST_PROFILE_IDS.map((id) => {
        const entry = profiles?.[id] ?? {};
        return {
          id,
          label: game.i18n.localize(COST_PROFILE_LABEL_KEYS[id]),
          active: id === active,
          model: entry.model ?? "",
          tokenBudget: entry.tokenBudget ?? 0,
          budgetInvalid: false,
          widths: [1, 2, 3].map((n) => ({ n, selected: Number(entry.concurrency) === n }))
        };
      })
    };
  }

  static #readCostProfileForm(root) {
    const value = (name) => root?.querySelector?.(`[name='${name}']`)?.value;
    const active = root?.querySelector?.("[name='costProfileActive']:checked")?.value
      ?? root?.querySelector?.("[name='costProfileActive']")?.value;
    const form = { active };
    for (const id of COST_PROFILE_IDS) {
      form[id] = {
        model: value(`costProfileModel-${id}`),
        tokenBudget: value(`costProfileBudget-${id}`),
        concurrency: value(`costProfileWidth-${id}`)
      };
    }
    return form;
  }

  static #jevContext() {
    const jev = getJevRequestConfig();
    const source = normalizeJevSource(jev.source);
    return {
      hasJevKey: Boolean(jev.apiKey),
      jevSources: Object.values(JEV_SOURCES).map(({ id, label }) => ({ id, label, selected: id === source })),
      jevOnTypeSafe: source === "typesafe",
      jevEndpoint: String(jev.endpoint ?? "").trim(),
      jevDefaultEndpoint: TYPESAFE_JEV_ENDPOINT,
      jevKeyPlaceholder: ProviderSetupApp.#jevPlaceholder(Boolean(jev.apiKey), source)
    };
  }

  /** The Jev key placeholder is the same whether or not a key is saved; the saved state shows as a hint (JevKeySaved). */
  static #jevPlaceholder(_hasKey, source) {
    return game.i18n.format("SIMPLYSF2E.ProviderSetup.JevKeyPlaceholder", { source: JEV_SOURCES[source].label });
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    // A saved key belongs to its route (source, and for TypeSafe the endpoint);
    // once the form shows another route, the key field asks for a new key.
    const syncJevRoute = () => {
      const source = normalizeJevSource(this.element.querySelector("[name='jevSource']")?.value);
      for (const typeSafeOnly of this.element.querySelectorAll(".spf-jev-warning, .spf-jev-endpoint")) {
        typeSafeOnly.hidden = source !== "typesafe";
      }
      const stored = getJevRequestConfig();
      const typed = this.element.querySelector("[name='jevEndpoint']")?.value;
      const sameRoute = source === normalizeJevSource(stored.source)
        && (source !== "typesafe" || normalizeTypeSafeEndpoint(typed) === normalizeTypeSafeEndpoint(stored.endpoint));
      const hasKey = Boolean(stored.apiKey) && sameRoute;
      const input = this.element.querySelector("[name='jevApiKey']");
      if (input) input.placeholder = ProviderSetupApp.#jevPlaceholder(hasKey, source);
      const clearLabel = this.element.querySelector(".spf-jev-clear");
      if (clearLabel) clearLabel.hidden = !hasKey;
    };
    this.element.querySelector("[name='jevSource']")?.addEventListener("change", syncJevRoute);
    this.element.querySelector("[name='jevEndpoint']")?.addEventListener("input", syncJevRoute);
    // open jev section on typesafe
    const jevDetails = this.element.querySelector("details[data-section='jev']");
    if (jevDetails && (normalizeJevSource(this.element.querySelector("[name='jevSource']")?.value) === "typesafe")) jevDetails.open = true;
    for (const details of this.element.querySelectorAll("details[data-section]")) {
      details.addEventListener("toggle", () => {
        if (details.dataset.section === "prices") this.#pricesOpen = details.open;
        if (details.dataset.section === "cost-profiles") this.#costProfilesOpen = details.open;
        if (details.dataset.section === "jev") this.#jevOpen = details.open;
      });
    }
    this.element.querySelector("[name='apiBaseUrl']")?.addEventListener("input", (event) => {
      if (normalizeApiBaseUrl(event.currentTarget.value) !== this.#modelsBaseUrl) {
        this.#clearModelSuggestions();
      }
      this.#syncEndpointKeyHint();
      this.#syncStoredUrlWarning();
    });
    this.#syncEndpointKeyHint();
    this.#syncStoredUrlWarning();
    this.#bindCostProfileModelSync();
    // A rejected price sets a custom validity message; a changed value drops it, or the
    // stale message would block the native submit (Save without testing). The visible
    // field error stays until the next save validates the new value.
    for (const name of ["inputPerM", "outputPerM"]) {
      this.element.querySelector(`[name='${name}']`)?.addEventListener("input", (event) => {
        event.currentTarget.setCustomValidity?.("");
      });
    }
    // Enter in a field runs the visual primary (Save & test), not the native submit (Save without testing).
    // The frame survives re-renders but not close and reopen, so bind once per frame (as app-base does).
    if (this.#keysElement !== this.element && this.element?.addEventListener) {
      this.#keysElement = this.element;
      this.element.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" || event.isComposing || event.defaultPrevented) return;
        const field = event.target;
        if (field?.tagName !== "INPUT" || ["checkbox", "button", "submit"].includes(field.type)) return;
        event.preventDefault();
        this.element.querySelector("[data-action='saveAndTest']")?.click();
      });
    }
    this.element.querySelector("[name='activeConnection']")?.addEventListener("change", (event) =>
      ProviderSetupApp.#switchConnection.call(this, event.currentTarget.value)
    );
  }

  /** "connection" or "profile" when this form would save onto a different route than it shows, else "". */
  #formIsStale() {
    const state = getProviderRequestConfig();
    if (this.#renderedConnectionId != null && state.connectionId !== this.#renderedConnectionId) return "connection";
    const profile = getActiveCostProfiles()?.active ?? "standard";
    if (this.#renderedCostProfile && profile !== this.#renderedCostProfile) return "profile";
    return "";
  }

  /** Keep the main Model field and the active profile's model row as one value while the form is open. */
  #bindCostProfileModelSync() {
    const main = this.element?.querySelector?.("[name='model']");
    const radios = this.element?.querySelectorAll?.("[name='costProfileActive']") ?? [];
    if (!main || !radios.length) return;
    const rowFor = (id) => this.element.querySelector(`[name='costProfileModel-${id}']`);
    const activeId = () => this.element.querySelector("[name='costProfileActive']:checked")?.value;
    main.addEventListener("input", () => {
      const row = rowFor(activeId());
      if (row) row.value = main.value;
    });
    for (const radio of radios) {
      radio.addEventListener("change", () => {
        if (!radio.checked) return;
        const row = rowFor(radio.value);
        if (row) main.value = row.value;
      });
    }
  }

  /** Reload the form from the active connection, dropping model suggestions of the old one. */
  async #reloadForm() {
    this.#selectedPreset = null;
    this.#availableModels = [];
    this.#modelsBaseUrl = "";
    await this.render();
  }

  /**
   * Another window changed the active connection. A clean form reloads at once.
   * A form with unsaved edits stays as it is (a render would drop them); its
   * Save then refuses and reloads (see #saveSettings).
   */
  async _refreshForConnectionChange() {
    if (this.#busy || !this.#formIsStale()) return;
    const form = connectionFormValues((name) => this.#readConnectionField(name));
    const edited = connectionFormDirty(this.#renderedSaved ?? {}, form).length + this.#jevDirtyFields().length;
    if (edited) return;
    await this.#reloadForm();
  }

  /**
   * The endpoint-change hint under the URL field: shown only while a key is saved
   * and the field differs from the saved endpoint (saveProviderConnection then
   * clears that key unless a replacement is entered).
   */
  #syncEndpointKeyHint() {
    const hint = this.element?.querySelector(".spf-endpoint-key-hint");
    if (!hint) return;
    const state = getProviderRequestConfig();
    const typed = this.element.querySelector("[name='apiBaseUrl']")?.value;
    hint.hidden = !(state.hasConfiguredApiKey && normalizeApiBaseUrl(typed) !== normalizeApiBaseUrl(state.baseUrl));
  }

  /** Warning text for a URL that carries a credential, or "". Names the parameter, never its value. */
  static #storedUrlWarningText(value) {
    const { reason, name } = apiBaseUrlCredentialInfo(value);
    if (reason === "userinfo") return game.i18n.localize("SIMPLYSF2E.ProviderSetup.StoredUrlHasUserinfo");
    if (reason === "query-secret") return game.i18n.format("SIMPLYSF2E.ProviderSetup.StoredUrlHasSecret", { name });
    return "";
  }

  /** The standing credential warning under the URL field follows what the field holds now. */
  #syncStoredUrlWarning() {
    const line = this.element?.querySelector(".spf-stored-url-warning");
    if (!line) return;
    const text = ProviderSetupApp.#storedUrlWarningText(this.element.querySelector("[name='apiBaseUrl']")?.value);
    const span = line.querySelector?.("span");
    if (span) span.textContent = text;
    line.hidden = !text;
  }

  #clearModelSuggestions() {
    this.#availableModels = [];
    this.#modelsBaseUrl = "";
    this.element.querySelector("#spf-provider-model-list")?.replaceChildren?.();
  }

  /**
   * Freeze the displayed provider configuration for an async setup action.
   * Otherwise a second action or a mid-request edit can make the dialog show
   * a different configuration from the one that was saved and tested.
   */
  #beginBusy(target, statusKey) {
    if (this.#busy) return null;
    this.#busy = true;
    const element = this.element;
    const controls = [...element.querySelectorAll("button, input, select, textarea")];
    const disabled = controls.map((control) => control.disabled);
    const icon = target?.querySelector?.("i");
    const originalIconClass = icon?.className;
    for (const control of controls) control.disabled = true;
    if (icon) icon.className = "fa-solid fa-spinner fa-spin";
    element.setAttribute?.("aria-busy", "true");
    this.#paintBusyStatus(statusKey ? game.i18n.localize(statusKey) : "");
    // Foundry clears this.element when a successful Save & Test closes the
    // application. Keep the element that was made busy so cleanup remains
    // safe even after the dialog has been destroyed.
    return { element, controls, disabled, icon, originalIconClass };
  }

  #endBusy(state) {
    state.controls.forEach((control, index) => {
      control.disabled = state.disabled[index];
    });
    if (state.icon && state.originalIconClass) {
      state.icon.className = state.originalIconClass;
    }
    state.element?.removeAttribute?.("aria-busy");
    this.#paintBusyStatus("");
    this.#busy = false;
  }

  #paintBusyStatus(text) {
    const node = this.element?.querySelector?.(".spf-provider-busy");
    if (!node) return;
    node.textContent = text || "";
    node.hidden = !text;
  }

  /** Fields the GM edited on the connection being left, as form field names. */
  #dirtyFields() {
    const state = getProviderRequestConfig();
    const snapshot = snapshotProviderConnection();
    const form = connectionFormValues((name) => this.#readConnectionField(name));
    return connectionFormDirty(
      savedConnectionForDirty(snapshot, {
        connectionName: state.connectionName,
        prices: getActiveProviderPrices(),
        costProfiles: costProfilesKey(getActiveCostProfiles())
      }),
      form
    );
  }

  #readConnectionField(name) {
    if (name === "costProfiles") {
      if (!this.element?.querySelector?.("[name='costProfileActive']")) return null;
      return costProfilesKey(ProviderSetupApp.#readCostProfileForm(this.element));
    }
    const control = this.element?.querySelector(`[name='${name}']`);
    return name === "clearApiKey" ? Boolean(control?.checked) : control?.value;
  }

  /** Unsaved Jev edits in the form (they persist only on their own Save), as form field names. */
  #jevDirtyFields() {
    const stored = getJevRequestConfig();
    const control = (name) => this.element?.querySelector(`[name='${name}']`);
    const dirty = [];
    const source = control("jevSource");
    if (source && normalizeJevSource(source.value) !== normalizeJevSource(stored.source)) dirty.push("jevSource");
    const endpoint = control("jevEndpoint");
    if (endpoint && String(endpoint.value ?? "").trim() !== String(stored.endpoint ?? "").trim()) dirty.push("jevEndpoint");
    if (String(control("jevApiKey")?.value ?? "").trim()) dirty.push("jevApiKey");
    if (control("clearJevApiKey")?.checked) dirty.push("clearJevApiKey");
    return dirty;
  }

  /**
   * Ask before a render would drop unsaved chat or Jev edits. True when there
   * are none, or the GM chooses to go on. Same dialog for every action that renders.
   */
  #unsavedEditsHtml({ continuing = false, deleting = false } = {}) {
    const dirty = [...this.#dirtyFields(), ...this.#jevDirtyFields()];
    if (!dirty.length) return "";
    const name = esc(getProviderRequestConfig().connectionName);
    const labels = dirty.map((field) => game.i18n.localize(UNSAVED_FIELD_LABELS[field]));
    // Create is not a switch: its dialog says Continue, not Switch. Delete names no connection (its own question names it).
    const body = deleting ? "SIMPLYSF2E.ProviderSetup.UnsavedBodyDelete"
      : continuing ? "SIMPLYSF2E.ProviderSetup.UnsavedBodyContinue" : "SIMPLYSF2E.ProviderSetup.UnsavedBody";
    const fields = esc(labels.join(", "));
    return `<p>${game.i18n.format(body, deleting ? { fields } : { fields, name })}</p>`;
  }

  async #confirmDropEdits({ continuing = false } = {}) {
    const content = this.#unsavedEditsHtml({ continuing });
    if (!content) return true;
    const { DialogV2 } = foundry.applications.api;
    const yes = continuing ? "SIMPLYSF2E.ProviderSetup.UnsavedContinue" : "SIMPLYSF2E.ProviderSetup.UnsavedSwitch";
    return DialogV2.confirm({
      window: { title: "SIMPLYSF2E.ProviderSetup.UnsavedTitle" },
      content,
      yes: { label: yes },
      no: { label: "SIMPLYSF2E.ProviderSetup.UnsavedStay" },
      rejectClose: false
    });
  }

  static async #switchConnection(id) {
    const current = getProviderRequestConfig().connectionId;
    if (!id || id === current) return;
    // Stay, or a refused switch: put the select back on the connection still loaded.
    const keepCurrent = () => {
      const select = this.element?.querySelector("[name='activeConnection']");
      if (select) select.value = current;
    };
    // A run in this window or in another one reads the connection per request: refuse, do not switch under it.
    if (this.#busy || anotherRunInProgress(this)) {
      ui.notifications.warn("SIMPLYSF2E.ProviderSetup.BusySwitch", { localize: true });
      keepCurrent();
      return;
    }
    if (!(await this.#confirmDropEdits())) {
      keepCurrent();
      return;
    }
    // The dialog was open: a save, test or run may have started meanwhile.
    if (this.#busy || anotherRunInProgress(this)) {
      keepCurrent();
      return;
    }
    await selectProviderConnection(id);
    await this.#reloadForm();
    await refreshOtherConnectionViews(this);
  }

  static async #onCreateConnection() {
    if (this.#busy) return;
    // Create makes the new connection active: refuse while a run in another window reads the current one.
    if (anotherRunInProgress(this)) {
      ui.notifications.warn("SIMPLYSF2E.ProviderSetup.BusySwitch", { localize: true });
      return;
    }
    if (!(await this.#confirmDropEdits({ continuing: true })) || this.#busy || anotherRunInProgress(this)) return;
    const current = getProviderRequestConfig();
    const selected = this.#selectedPreset ?? presetForEndpoint(current.baseUrl, current.provider.id);
    const preset = PROVIDER_PRESETS.find((entry) => entry.id === selected) ?? PROVIDER_PRESETS.at(-1);
    await createProviderConnection({
      name: preset.preserve ? game.i18n.localize("SIMPLYSF2E.ProviderSetup.NewConnection") : preset.label,
      apiBaseUrl: preset.baseUrl,
      model: preset.model
    });
    this.#selectedPreset = preset.id;
    this.#availableModels = [];
    this.#modelsBaseUrl = "";
    await this.render();
    await refreshOtherConnectionViews(this);
  }

  static async #onDeleteConnection() {
    if (this.#busy) return;
    // Delete activates another connection: refuse while a run in another window reads the current one.
    if (anotherRunInProgress(this)) {
      ui.notifications.warn("SIMPLYSF2E.ProviderSetup.BusySwitch", { localize: true });
      return;
    }
    const state = getProviderRequestConfig();
    if (!state.connectionId || state.connections.length < 2) return;
    const unsaved = this.#unsavedEditsHtml({ continuing: true, deleting: true });
    const { DialogV2 } = foundry.applications.api;
    const confirmed = await DialogV2.confirm({
      window: { title: "SIMPLYSF2E.ProviderSetup.DeleteTitle" },
      content: `<p>${game.i18n.format("SIMPLYSF2E.ProviderSetup.DeleteConfirm", {
        name: esc(state.connectionName)
      })}</p>${unsaved}`,
      rejectClose: false
    });
    if (!confirmed || this.#busy || anotherRunInProgress(this)) return;
    // The GM may have switched connection while the dialog was open: delete nothing then.
    if (getProviderRequestConfig().connectionId !== state.connectionId) return;
    await deleteProviderConnection(state.connectionId);
    await this.#reloadForm();
    await refreshOtherConnectionViews(this);
  }

  static async #onCopyFoundryOrigin() {
    const origin = localFoundryOrigin();
    try {
      await navigator.clipboard.writeText(origin);
      ui.notifications.info("SIMPLYSF2E.ProviderSetup.OriginCopied", { localize: true });
    } catch {
      ui.notifications.warn(game.i18n.format("SIMPLYSF2E.ProviderSetup.OriginCopyFailed", { origin }));
    }
  }

  static async #onChooseProvider(_event, target) {
    if (this.#busy) return;
    const preset = PROVIDER_PRESETS.find((entry) => entry.id === target.dataset.provider);
    if (!preset) return;
    this.#selectedPreset = preset.id;
    const localHint = this.element.querySelector(".spf-provider-local-hint");
    if (localHint) localHint.hidden = !LOCAL_PRESET_IDS.has(preset.id);
    if (LOCAL_PRESET_IDS.has(preset.id)) {
      const local = localSetupContext(preset.id);
      const start = this.element.querySelector(".spf-provider-local-start");
      const step = this.element.querySelector(".spf-provider-local-hint-text");
      const context = this.element.querySelector(".spf-provider-local-context");
      const origin = this.element.querySelector(".spf-provider-local-origin");
      if (start) start.textContent = local.localStartStep;
      if (step) step.textContent = local.localServerStep;
      if (context) context.textContent = local.localContextStep;
      if (origin) origin.textContent = local.localFoundryOrigin;
    }
    for (const button of this.element.querySelectorAll("[data-action='chooseProvider']")) {
      const active = button === target;
      button.classList.toggle("spf-provider-preset-active", active);
      button.setAttribute("aria-pressed", String(active));
    }
    if (!preset.preserve) {
      this.element.querySelector("[name='apiBaseUrl']").value = preset.baseUrl;
      this.element.querySelector("[name='model']").value = preset.model;
      if (normalizeApiBaseUrl(preset.baseUrl) !== this.#modelsBaseUrl) {
        this.#clearModelSuggestions();
      }
      this.#syncEndpointKeyHint();
      this.#syncStoredUrlWarning();
    }
  }

  /**
   * Save the chat connection form. Returns null, writing nothing, when another
   * window is running a generation, or when the active connection changed in
   * another window since this form was rendered: the edits belong to a
   * connection that is no longer active, so the form reloads instead.
   * Callers stop on null.
   */
  static async #saveSettings({ notify = true, requireModel = true } = {}) {
    // Saving writes the active connection a run in another window reads per
    // request: refuse, like switch/Create/Delete already do. Callers stop on null.
    if (anotherRunInProgress(this)) {
      ui.notifications.warn("SIMPLYSF2E.ProviderSetup.BusySwitch", { localize: true });
      return null;
    }
    const stale = this.#formIsStale();
    if (stale) {
      ui.notifications.warn(stale === "profile"
        ? "SIMPLYSF2E.ProviderSetup.StaleProfile"
        : "SIMPLYSF2E.ProviderSetup.StaleConnection", { localize: true });
      await this.#reloadForm();
      return null;
    }
    // Validate the price fields first: a bad value blocks the whole save with a field error.
    const priceInputs = {
      inputPerM: this.element.querySelector("[name='inputPerM']"),
      outputPerM: this.element.querySelector("[name='outputPerM']")
    };
    for (const input of Object.values(priceInputs)) input?.setCustomValidity?.("");
    this.#priceError = null;
    this.#priceErrorField = null;
    const prices = { inputPerM: priceInputs.inputPerM?.value, outputPerM: priceInputs.outputPerM?.value };
    for (const field of ["inputPerM", "outputPerM"]) {
      // A number field blanks non-numeric text; validity.badInput still sees it.
      if (!parsePrice(prices[field]).error && !priceInputs[field]?.validity?.badInput) continue;
      const message = game.i18n.localize(`SIMPLYSF2E.ProviderSetup.Price${field === "inputPerM" ? "Input" : "Output"}Invalid`);
      this.#priceError = message;
      this.#priceErrorField = field === "inputPerM" ? "input" : "output";
      priceInputs[field]?.closest?.("details")?.setAttribute?.("open", "");
      const errEl = priceInputs[field]?.closest?.("details")?.querySelector?.("[data-price-error]");
      if (errEl) { errEl.hidden = false; const span = errEl.querySelector("span"); if (span) span.textContent = message; }
      priceInputs[field]?.setCustomValidity?.(message);
      priceInputs[field]?.reportValidity?.();
      throw new Error(message);
    }
    // saveProviderConnection clears manual prices when the base URL changes. Prices the GM left
    // untouched are the old provider's: re-applying them would put those rates on the new endpoint.
    const savedPrices = getActiveProviderPrices();
    const pricesEdited = ["inputPerM", "outputPerM"].some((field) => parsePrice(prices[field]).value !== parsePrice(savedPrices?.[field]).value);
    this.#costProfileError = null;
    this.#costProfileErrorId = null;
    let costProfiles = null;
    if (this.element.querySelector("[name='costProfileActive']")) {
      const parsed = profilesFromForm(ProviderSetupApp.#readCostProfileForm(this.element));
      if (parsed.error) {
        const message = game.i18n.localize(parsed.error === "budget"
          ? "SIMPLYSF2E.ProviderSetup.CostProfileBudgetInvalid"
          : "SIMPLYSF2E.ProviderSetup.CostProfileWidthInvalid");
        this.#costProfileError = message;
        this.#costProfileErrorId = parsed.id ?? null;
        const details = this.element.querySelector("details[data-section='cost-profiles']");
        details?.setAttribute?.("open", "");
        const errEl = details?.querySelector?.("[data-cost-profile-error]");
        if (errEl) {
          errEl.hidden = false;
          const span = errEl.querySelector("span");
          if (span) span.textContent = message;
        }
        const field = parsed.id ? this.element.querySelector(`[name='costProfileBudget-${parsed.id}']`) : null;
        field?.setCustomValidity?.(message);
        field?.reportValidity?.();
        throw new Error(message);
      }
      costProfiles = parsed.profiles;
    }
    const result = await saveProviderConnection({
      baseUrl: this.element.querySelector("[name='apiBaseUrl']")?.value,
      model: this.element.querySelector("[name='model']")?.value,
      enteredApiKey: this.element.querySelector("[name='apiKey']")?.value,
      clearApiKey: Boolean(this.element.querySelector("[name='clearApiKey']")?.checked),
      connectionName: this.element.querySelector("[name='connectionName']")?.value,
      notify,
      requireModel,
      // Written inside the same queued step as the connection (a switch cannot land between).
      prices: priceInputs.inputPerM && priceInputs.outputPerM ? prices : null,
      pricesEdited,
      costProfiles
    });
    await this.#notifySaved();
    return result;
  }

  /**
   * Save or clear the separate Jev key, its source and the TypeSafe endpoint.
   * Independent of #saveSettings so a GM with no chat model can still save it.
   * Empty input keeps the stored key, unless the route changed (another source,
   * or another TypeSafe endpoint): a key belongs to the address it was saved for,
   * so a route change without a new key clears the old one (as a chat key is
   * cleared when its base URL changes). An unusable endpoint throws before any
   * write. Returns "saved", "cleared", "source" (route only) or null.
   */
  static async #saveJevKey() {
    const entered = String(this.element.querySelector("[name='jevApiKey']")?.value ?? "").trim();
    const clear = Boolean(this.element.querySelector("[name='clearJevApiKey']")?.checked);
    const stored = getJevRequestConfig();
    const storedSource = normalizeJevSource(stored.source);
    const picker = this.element.querySelector("[name='jevSource']");
    const source = picker ? normalizeJevSource(picker.value) : storedSource;
    const storedEndpoint = normalizeTypeSafeEndpoint(stored.endpoint);
    const endpointField = this.element.querySelector("[name='jevEndpoint']");
    const endpoint = endpointField ? normalizeTypeSafeEndpoint(endpointField.value) : storedEndpoint;
    // The field is hidden unless TypeSafe is the source, so a bad value there never
    // blocks an OpenRouter save; it is simply not written.
    if (!endpoint && source === "typesafe") {
      throw new Error(game.i18n.localize("SIMPLYSF2E.ProviderSetup.JevEndpointInvalid"));
    }
    // Store "" for the official endpoint so a later default change follows it.
    const endpointSetting = endpoint === TYPESAFE_JEV_ENDPOINT ? "" : endpoint;
    const endpointChanged = Boolean(endpoint) && endpointSetting !== String(stored.endpoint ?? "").trim();
    const sourceChanged = source !== storedSource;
    const routeChanged = sourceChanged || (source === "typesafe" && endpoint !== storedEndpoint);
    // Clear the old key before the route moves, so no read in between (or a
    // failed later write) can pair the old key with another address.
    if (routeChanged && stored.apiKey) await game.settings.set(MODULE_ID, SETTINGS.jevApiKey, "");
    if (endpointChanged) await game.settings.set(MODULE_ID, SETTINGS.jevTypeSafeEndpoint, endpointSetting);
    if (sourceChanged) await game.settings.set(MODULE_ID, SETTINGS.jevSource, source);
    const sourceOrEndpointSaved = sourceChanged || endpointChanged;
    if (clear) {
      if (!routeChanged || !stored.apiKey) await game.settings.set(MODULE_ID, SETTINGS.jevApiKey, "");
      return "cleared";
    }
    if (entered) {
      await game.settings.set(MODULE_ID, SETTINGS.jevApiKey, entered);
      return "saved";
    }
    if (routeChanged && stored.apiKey) return "cleared";
    return sourceOrEndpointSaved ? "source" : null;
  }

  /** Toast for a #saveJevKey result; null shows nothing. */
  static #notifyJevSaved(result) {
    const key = {
      saved: "SIMPLYSF2E.ProviderSetup.JevSaved",
      cleared: "SIMPLYSF2E.ProviderSetup.JevCleared",
      source: "SIMPLYSF2E.ProviderSetup.JevSourceSaved"
    }[result];
    if (key) ui.notifications.info(game.i18n.localize(key));
  }

  /**
   * The visible "key is saved" hint sits right after its key input, as the
   * template renders it when hasApiKey / hasJevKey is true. Keep it in step
   * with the stored key after an in-place update.
   */
  #syncSavedHint(input, saved, messageKey) {
    const hint = input?.parentElement?.querySelector(".spf-key-saved");
    if (saved && !hint) input?.insertAdjacentHTML?.("afterend", `<p class="spf-hint spf-key-saved">${esc(game.i18n.localize(messageKey))}</p>`);
    else if (!saved && hint) hint.remove();
  }

  #syncJevControls(hasKey) {
    const input = this.element.querySelector("[name='jevApiKey']");
    if (input) {
      input.value = "";
      input.placeholder = ProviderSetupApp.#jevPlaceholder(hasKey, normalizeJevSource(getJevRequestConfig().source));
    }
    this.#syncSavedHint(input, hasKey, "SIMPLYSF2E.ProviderSetup.JevKeySaved");
    const clear = this.element.querySelector("[name='clearJevApiKey']");
    if (clear) clear.checked = false;
    const label = this.element.querySelector(".spf-jev-clear");
    if (label) label.hidden = !hasKey;
  }

  static async #onSaveJevKey(_event, target) {
    const busy = this.#beginBusy(target);
    if (!busy) return;
    try {
      const result = await ProviderSetupApp.#saveJevKey.call(this);
      if (result) {
        ProviderSetupApp.#notifyJevSaved(result);
        // Update in place: a re-render would discard unsaved chat fields.
        this.#syncJevControls(Boolean(getJevRequestConfig().apiKey));
        await this.#notifySaved();
      }
    } catch (err) {
      console.error("simplysf2e | Jev key save failed", err);
      ui.notifications.error("SIMPLYSF2E.ProviderSetup.JevSaveFailed", {
        localize: true, format: { message: err?.message ?? String(err) }, escape: true
      });
    } finally {
      this.#endBusy(busy);
    }
  }

  /**
   * Save the Jev key/source, then send one tiny question over the exact route
   * generation would use (separate key, else the saved OpenRouter connection).
   * Leaves the window open and unsaved chat fields untouched.
   */
  static async #onTestJev(_event, target) {
    const busy = this.#beginBusy(target);
    if (!busy) return;
    try {
      const saved = await ProviderSetupApp.#saveJevKey.call(this);
      if (saved) {
        ProviderSetupApp.#notifyJevSaved(saved);
        this.#syncJevControls(Boolean(getJevRequestConfig().apiKey));
        await this.#notifySaved();
      }
      const notice = jevTestNotice(await testJevConnection());
      ui.notifications[notice.level](notice.key, { localize: true, format: notice.data, escape: true });
    } catch (err) {
      console.error("simplysf2e | Jev test failed", err);
      ui.notifications.error("SIMPLYSF2E.ProviderSetup.JevSaveFailed", {
        localize: true, format: { message: err?.message ?? String(err) }, escape: true
      });
    } finally {
      this.#endBusy(busy);
    }
  }

  static async #onSubmit(_event, _form, _formData) {
    const state = this.#beginBusy(this.element.querySelector("button[type='submit']"));
    if (!state) return;
    try {
      // First, so a Jev key typed before Save is kept even if the chat save throws.
      ProviderSetupApp.#notifyJevSaved(await ProviderSetupApp.#saveJevKey.call(this));
      if (!(await ProviderSetupApp.#saveSettings.call(this))) return;
      await this.close();
    } catch (err) {
      // closeOnSubmit is off so a failed save keeps the form open with its edits.
      console.error("simplysf2e | provider save failed", err);
      ui.notifications.error("SIMPLYSF2E.ProviderSetup.SaveFailed", {
        localize: true, format: { message: err?.message ?? String(err) }, escape: true
      });
    } finally {
      this.#endBusy(state);
    }
  }

  /** What a settings save can change in the open form, updated in place (no render). */
  #refreshAfterSave(state) {
    const list = this.element?.querySelector("#spf-provider-model-list");
    if (list) list.innerHTML = this.#availableModels.map((model) => `<option value="${esc(model)}"></option>`).join("");
    const option = this.element?.querySelector(`[name='activeConnection'] option[value='${state.connectionId}']`);
    if (option) option.textContent = state.connectionName;
    const summary = this.element?.querySelector("details[data-section='prices'] .spf-fold-state");
    const prices = getActiveProviderPrices();
    if (summary && this.#priceError == null) summary.textContent = pricesSummaryText(prices);
    // The price boxes show what is stored (a save may have cleared them with the base URL).
    for (const field of ["inputPerM", "outputPerM"]) {
      const box = this.element?.querySelector(`[name='${field}']`);
      if (box && this.#priceError == null && parsePrice(box.value).value !== (prices[field] ?? null)) box.value = prices[field] ?? "";
    }
    // The key field and the clear-key box follow hasApiKey, as provider-setup.hbs renders them.
    const keyInput = this.element?.querySelector("[name='apiKey']");
    if (keyInput) {
      keyInput.placeholder = state.hasConfiguredApiKey ? "" : game.i18n.localize("SIMPLYSF2E.ProviderSetup.ApiKeyOptional");
      keyInput.value = "";
      this.#syncSavedHint(keyInput, state.hasConfiguredApiKey, "SIMPLYSF2E.ProviderSetup.ApiKeySaved");
    }
    this.#syncSavedHint(this.element?.querySelector("[name='jevApiKey']"), Boolean(getJevRequestConfig().apiKey), "SIMPLYSF2E.ProviderSetup.JevKeySaved");
    const clearBox = this.element?.querySelector(".spf-provider-clear-key");
    const privacy = this.element?.querySelector(".spf-provider-privacy");
    if (state.hasConfiguredApiKey && !clearBox) {
      privacy?.insertAdjacentHTML("beforebegin", `<label class="spf-provider-clear-key"><input type="checkbox" name="clearApiKey"> ${esc(game.i18n.localize("SIMPLYSF2E.ProviderSetup.ClearApiKey"))}</label>`);
    } else if (!state.hasConfiguredApiKey && clearBox) {
      clearBox.remove();
    }
    this.#syncEndpointKeyHint();
    this.#syncStoredUrlWarning();
    // The form now shows what is stored: re-take the snapshot _prepareContext takes, or a later
    // connection-change refresh would count these saved values as unsaved edits.
    this.#renderedSaved = savedConnectionForDirty(snapshotProviderConnection(), { connectionName: state.connectionName, prices: getActiveProviderPrices() });
  }

  /** Save/bind the displayed endpoint first, then populate model suggestions. */
  static async #onLoadModels(_event, target) {
    const busy = this.#beginBusy(target, "SIMPLYSF2E.ProviderSetup.LoadingModels");
    if (!busy) return;
    try {
      const saved = await ProviderSetupApp.#saveSettings.call(this, {
        notify: false,
        requireModel: false
      });
      if (!saved) return;
      const { state } = saved;
      const warningKey = getProviderAuthWarningKey(
        state, globalThis.location?.protocol, false
      );
      if (warningKey) throw new Error(game.i18n.localize(warningKey));
      this.#availableModels = await listProviderModels();
      this.#modelsBaseUrl = state.baseUrl;
      // In place, not a render: a render would drop unsaved Jev and chat edits.
      this.#refreshAfterSave(state);
      ui.notifications.info("SIMPLYSF2E.ProviderSetup.ModelsLoaded", {
        localize: true, format: { count: this.#availableModels.length }, escape: true
      });
    } catch (err) {
      console.error("simplysf2e | provider model discovery failed", err);
      const baseUrl = this.element?.querySelector?.("[name='apiBaseUrl']")?.value ?? getProviderRequestConfig().baseUrl;
      const local = isLikelyKeylessLocalEndpoint(baseUrl);
      ui.notifications.error(local ? "SIMPLYSF2E.ProviderSetup.ModelsFailedLocal" : "SIMPLYSF2E.ProviderSetup.ModelsFailed", {
        localize: true,
        format: {
          message: err?.message ?? String(err),
          ...(local ? { origin: localFoundryOrigin() } : {})
        },
        escape: true
      });
    } finally {
      this.#endBusy(busy);
    }
  }

  /** Save first, then exercise the exact production request path. */
  static async #onSaveAndTest(_event, target) {
    const busy = this.#beginBusy(target, "SIMPLYSF2E.ProviderSetup.SavingAndTesting");
    if (!busy) return;
    try {
      const jev = await ProviderSetupApp.#saveJevKey.call(this);
      ProviderSetupApp.#notifyJevSaved(jev);
      if (jev) this.#syncJevControls(Boolean(getJevRequestConfig().apiKey));
      const saved = await ProviderSetupApp.#saveSettings.call(this, { notify: false });
      if (!saved) return;
      const { provider, model, state } = saved;
      const warningKey = getProviderAuthWarningKey(state);
      if (warningKey) throw new Error(game.i18n.localize(warningKey));
      const usage = await testProviderConnection();
      ui.notifications.info("SIMPLYSF2E.ProviderSetup.TestSuccess", {
        localize: true,
        format: { provider: provider.name, model, total: usage.total.toLocaleString() },
        escape: true
      });
      await this.close();
    } catch (err) {
      console.error("simplysf2e | provider save-and-test failed", err);
      ui.notifications.error("SIMPLYSF2E.ProviderSetup.TestFailed", {
        localize: true, format: { message: err?.message ?? String(err) }, escape: true
      });
    } finally {
      this.#endBusy(busy);
    }
  }

  static async #onCancel() {
    if (this.#busy) return;
    await this.close();
  }
}
