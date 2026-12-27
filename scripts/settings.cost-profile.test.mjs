// Cost profiles ride on the connection bank and apply model plus token budget.
import assert from "node:assert/strict";
import {
  SETTINGS, createProviderConnection, ensureProviderBank, getActiveCostProfiles,
  getProviderRequestConfig, setActiveCostProfile
} from "./settings.mjs";

const values = new Map();
globalThis.game = {
  settings: {
    get: (_moduleId, key) => values.get(key),
    set: async (_moduleId, key, value) => {
      values.set(key, value);
      return value;
    },
    register: () => {},
    registerMenu: () => {}
  }
};

values.set(SETTINGS.apiBaseUrl, "https://openrouter.ai/api/v1");
values.set(SETTINGS.model, "deepseek/deepseek-v4.1-flash");
values.set(SETTINGS.apiKey, "");
values.set(SETTINGS.apiKeyBaseUrl, "");
values.set(SETTINGS.runTokenBudget, 60000);
values.set(SETTINGS.providerBank, { activeId: "", connections: [] });

const bank = await ensureProviderBank();
const seeded = bank.connections[0].costProfiles;
assert.equal(seeded.active, "standard");
assert.equal(seeded.standard.model, "deepseek/deepseek-v4.1-flash");
assert.equal(seeded.standard.tokenBudget, 60000);
assert.equal(seeded.standard.concurrency, 3);
assert.equal(seeded.cheap.tokenBudget, 20000);
assert.equal(seeded.cheap.concurrency, 1);
assert.equal(seeded.quality.tokenBudget, 120000);
assert.equal(getActiveCostProfiles().active, "standard");

seeded.cheap.model = "cheap-model";
seeded.cheap.tokenBudget = 15000;
values.set(SETTINGS.providerBank, { activeId: bank.activeId, connections: bank.connections });
assert.equal(await setActiveCostProfile("nope"), false, "unknown profile ids fail closed");
assert.equal(await setActiveCostProfile("cheap"), true);
assert.equal(getProviderRequestConfig().model, "cheap-model");
assert.equal(values.get(SETTINGS.runTokenBudget), 15000);
assert.equal(getActiveCostProfiles().active, "cheap");
assert.equal(await setActiveCostProfile("standard"), true);
assert.equal(getProviderRequestConfig().model, "deepseek/deepseek-v4.1-flash");
assert.equal(values.get(SETTINGS.runTokenBudget), 60000);

const local = await createProviderConnection({
  name: "Ollama",
  apiBaseUrl: "http://localhost:11434/v1",
  model: "llama"
});
assert.equal(local.costProfiles.standard.concurrency, 1, "a local connection stores width 1");
assert.equal(local.costProfiles.quality.concurrency, 1);
assert.equal(getProviderRequestConfig().model, "llama");

console.log("settings.cost-profile.test.mjs: ok");
