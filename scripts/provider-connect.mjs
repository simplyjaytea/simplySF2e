import {
  MODULE_ID, SETTINGS, assertApiBaseUrlHasNoCredential, bindApiKeyToCurrentBaseUrlUnlocked, describeProvider,
  getProviderRequestConfig, getSetting, normalizeApiBaseUrl, runProviderBankExclusive, setActiveCostProfilesUnlocked,
  setActiveProviderPricesUnlocked, upsertActiveProviderConnectionUnlocked, withProviderConnectionGuard
} from "./settings.mjs";
import { parsePrice } from "./cost.mjs";

export function findProviderPreset(id, presets) {
  return presets.find((preset) => preset.id === id) ?? null;
}

export function filterProviderModels(models, { anthropicOnly = false } = {}) {
  return models.filter((model) => !anthropicOnly || model.startsWith("anthropic/"));
}

export function defaultModelPresent(models, defaultModel) {
  return Boolean(defaultModel) && models.includes(defaultModel);
}

export function resolveModelChoice(models, { defaultModel = "", anthropicOnly = false } = {}) {
  const availableModels = filterProviderModels(models, { anthropicOnly });
  const useDefault = !anthropicOnly && defaultModelPresent(availableModels, defaultModel);
  return {
    availableModels,
    model: useDefault ? defaultModel : "",
    needsModelChoice: !useDefault
  };
}

const CONNECTION_SNAPSHOT_KEYS = Object.freeze([
  SETTINGS.apiBaseUrl, SETTINGS.model, SETTINGS.apiKey, SETTINGS.apiKeyBaseUrl, SETTINGS.providerBank
]);

/** Clone every setting a temporary Welcome connection probe can touch. */
export function snapshotProviderConnection(read = (key) => getSetting(key)) {
  return Object.fromEntries(CONNECTION_SNAPSHOT_KEYS.map((key) => [key, structuredClone(read(key))]));
}

/**
 * Restore the exact pre-probe route, key binding and named-connection bank.
 * Runs in the connection-bank queue, after any switch or save already queued.
 */
export function restoreProviderConnection(
  snapshot,
  write = (key, value) => game.settings.set(MODULE_ID, key, value),
  read = (key) => game.settings.get(MODULE_ID, key)
) {
  return runProviderBankExclusive(async () => {
    await withProviderConnectionGuard(async () => {
      for (const key of CONNECTION_SNAPSHOT_KEYS) {
        // The live URL and model live on the restored bank. Writing them back
        // to the world seed would push this browser's route onto other GMs.
        if (key === SETTINGS.apiBaseUrl || key === SETTINGS.model) continue;
        await write(key, structuredClone(snapshot[key]));
      }
    });
    const restoredBinding = await read(SETTINGS.apiKeyBaseUrl);
    if (restoredBinding !== snapshot[SETTINGS.apiKeyBaseUrl]) {
      throw new Error(globalThis.game?.i18n?.localize?.("SIMPLYSF2E.Errors.PreviousApiKeyBindingNotRestored") ?? "Previous API key endpoint binding was not restored");
    }
    return restoredBinding;
  });
}

// Every unsaved edit Provider Setup holds for the connection being left. The
// clear-key checkbox and the two manual prices persist only on Save, so they
// count as edits too.
const DIRTY_FIELDS = Object.freeze([
  "connectionName", "apiBaseUrl", "model", "apiKey", "clearApiKey", "inputPerM", "outputPerM", "costProfiles"
]);

/** A manual price as a comparable value: a number, or null when unset. "0.27" equals 0.27. */
export function priceKey(value) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : text;
}

/**
 * Form fields that differ from a saved connection, in DIRTY_FIELDS order.
 * Text values are trimmed and an undefined value counts as "". The API key field
 * never shows the stored secret, so a blank key means "keep it" and is not a
 * change; a typed key is compared only as changed or not. clearApiKey is dirty
 * when checked (a boolean). Prices compare as numbers (priceKey). Other form keys are ignored.
 */
export function connectionFormDirty(saved = {}, form = {}) {
  const text = (value) => String(value ?? "").trim();
  return DIRTY_FIELDS.filter((field) => {
    if (field === "clearApiKey") return form?.clearApiKey === true;
    if (field === "costProfiles") {
      if (form?.costProfiles == null) return false;
      return form.costProfiles !== (saved?.costProfiles ?? "");
    }
    if (field === "inputPerM" || field === "outputPerM") return priceKey(form?.[field]) !== priceKey(saved?.[field]);
    const next = text(form?.[field]);
    if (field === "apiKey") return next !== "" && next !== text(saved?.apiKey);
    return next !== text(saved?.[field]);
  });
}

/** The form side of connectionFormDirty: each DIRTY_FIELDS entry read through `read(name)`. */
export function connectionFormValues(read) {
  return Object.fromEntries(DIRTY_FIELDS.map((field) => [field, read(field)]));
}

/**
 * The saved side of connectionFormDirty, from a snapshotProviderConnection()
 * record (SETTINGS keys) and the connection's name and manual prices. The URL
 * is normalised the way the form shows it, so a stored trailing slash is not an edit.
 */
export function savedConnectionForDirty(snapshot = {}, { connectionName = "", prices = {}, costProfiles = null } = {}) {
  return {
    connectionName,
    apiBaseUrl: normalizeApiBaseUrl(snapshot?.[SETTINGS.apiBaseUrl]),
    model: snapshot?.[SETTINGS.model],
    apiKey: snapshot?.[SETTINGS.apiKey],
    inputPerM: prices?.inputPerM,
    outputPerM: prices?.outputPerM,
    costProfiles
  };
}

/**
 * Save and authorize one exact provider route for Provider Setup and Welcome.
 * Optional `prices` ({ inputPerM, outputPerM }, Provider Setup only) are written inside
 * the same queued step as the connection, so no switch can land between the two. They are
 * validated first (Error with `field`, nothing written). When the endpoint changed and
 * `pricesEdited` is false the old provider's prices are cleared, not re-applied.
 */
export async function saveProviderConnection({
  baseUrl, model = "", enteredApiKey = "", clearApiKey = false, connectionName = "",
  notify = true, requireModel = true, prices = null, pricesEdited = true, costProfiles = null
} = {}) {
  if (prices) {
    for (const field of ["inputPerM", "outputPerM"]) {
      if (!parsePrice(prices[field]).error) continue;
      const err = new Error(game.i18n.localize(`SIMPLYSF2E.ProviderSetup.${field === "inputPerM" ? "PriceInput" : "PriceOutput"}Invalid`));
      err.field = field;
      throw err;
    }
  }
  baseUrl = normalizeApiBaseUrl(baseUrl);
  model = String(model ?? "").trim();
  enteredApiKey = String(enteredApiKey ?? "").trim();
  connectionName = String(connectionName ?? "").trim();

  let parsed;
  try { parsed = new URL(baseUrl); }
  catch { throw new Error(game.i18n.localize("SIMPLYSF2E.ProviderSetup.InvalidBaseUrl")); }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(game.i18n.localize("SIMPLYSF2E.ProviderSetup.InvalidBaseUrl"));
  }
  assertApiBaseUrlHasNoCredential(baseUrl);
  if (requireModel && !model) throw new Error(game.i18n.localize("SIMPLYSF2E.Errors.NoModel"));

  // One queued step: no switch, create, delete or other save can run between
  // writing the live settings and storing them on the active connection.
  const authorized = await runProviderBankExclusive(async () => {
    const currentBaseUrl = normalizeApiBaseUrl(getSetting(SETTINGS.apiBaseUrl));
    const baseChanged = currentBaseUrl !== baseUrl;

    // A stored key belongs to its old endpoint. Switching providers without
    // entering a replacement clears it instead of silently offering that
    // secret for authorization against a different service.
    if (clearApiKey || baseChanged || enteredApiKey) {
      await game.settings.set(MODULE_ID, SETTINGS.apiKey, clearApiKey ? "" : enteredApiKey);
    }

    // Store the form URL first: key binding reads the live route from this
    // browser's bank, so the new endpoint has to be on the profile already.
    await upsertActiveProviderConnectionUnlocked({ name: connectionName }, { apiBaseUrl: baseUrl, model });
    const configuredKey = String(getSetting(SETTINGS.apiKey) ?? "").trim();
    const bound = configuredKey
      ? (await bindApiKeyToCurrentBaseUrlUnlocked(baseUrl)) === true
      : false;
    if (bound) await upsertActiveProviderConnectionUnlocked({}, { apiBaseUrl: baseUrl, model });
    // Profiles are written in this same queued step. The saved model is the
    // active profile's model; the other two keep the values from the form.
    if (costProfiles) {
      costProfiles[costProfiles.active].model = model;
      await setActiveCostProfilesUnlocked(costProfiles);
    }
    // Manual prices belong to the provider they were entered for.
    if (baseChanged) await setActiveProviderPricesUnlocked({});
    if (prices && !(baseChanged && !pricesEdited)) await setActiveProviderPricesUnlocked(prices);
    return bound;
  });
  const provider = describeProvider(baseUrl, model);
  const state = getProviderRequestConfig();
  const insecure = Boolean(state.apiKeyInsecure);
  const messageKey = insecure
    ? "SIMPLYSF2E.Errors.InsecureKeyEndpoint"
    : authorized
      ? "SIMPLYSF2E.ProviderSetup.SavedAuthorized"
      : state.keylessLocal
        ? "SIMPLYSF2E.ProviderSetup.Saved"
        : "SIMPLYSF2E.ProviderSetup.SavedNeedsKey";
  if (notify) {
    const notifySaved = insecure || (!authorized && !state.keylessLocal)
      ? ui.notifications.warn.bind(ui.notifications)
      : ui.notifications.info.bind(ui.notifications);
    notifySaved(game.i18n.format(
      messageKey,
      { provider: provider.name, model }
    ));
  }
  return { provider, model, state };
}
