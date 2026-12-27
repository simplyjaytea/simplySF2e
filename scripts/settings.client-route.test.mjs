// The live provider URL and model come from this browser's connection bank.
// A world URL change must not move another GM's route.
// Run: node scripts/settings.client-route.test.mjs
import assert from "node:assert/strict";
import {
  SETTINGS,
  ensureProviderBank,
  getProviderRequestConfig,
  getSetting,
  selectProviderConnection
} from "./settings.mjs";
import { saveProviderConnection } from "./provider-connect.mjs";

const values = new Map();
globalThis.game = {
  i18n: { localize: (key) => key, format: (key) => key },
  settings: {
    get: (_moduleId, key) => values.get(key),
    set: async (_moduleId, key, value) => {
      values.set(key, structuredClone(value));
      return value;
    }
  }
};

values.set(SETTINGS.apiBaseUrl, "https://world.example/v1");
values.set(SETTINGS.model, "world-model");
values.set(SETTINGS.apiKey, "");
values.set(SETTINGS.apiKeyBaseUrl, "");
assert.equal(getSetting(SETTINGS.apiBaseUrl), "https://world.example/v1", "an empty bank falls back to the world seed");

await ensureProviderBank();
assert.equal(getSetting(SETTINGS.apiBaseUrl), "https://world.example/v1", "the first bank copies the world seed");
assert.equal(getSetting(SETTINGS.model), "world-model");

values.set(SETTINGS.apiBaseUrl, "https://other-gm.example/v1");
values.set(SETTINGS.model, "other-model");
assert.equal(getProviderRequestConfig().baseUrl, "https://world.example/v1", "a later world change does not move this browser");
assert.equal(getProviderRequestConfig().model, "world-model");

await saveProviderConnection({
  baseUrl: "http://localhost:11434/v1",
  model: "qwen4",
  notify: false
});
assert.equal(getProviderRequestConfig().baseUrl, "http://localhost:11434/v1");
assert.equal(getProviderRequestConfig().model, "qwen4");
assert.equal(values.get(SETTINGS.apiBaseUrl), "https://other-gm.example/v1", "saving a local URL does not rewrite the world seed");

await selectProviderConnection(getProviderRequestConfig().connectionId);
assert.equal(getProviderRequestConfig().baseUrl, "http://localhost:11434/v1", "switching back keeps this browser's local URL");

console.log("settings.client-route tests passed");
