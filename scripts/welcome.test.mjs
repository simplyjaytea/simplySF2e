// First-run welcome: readiness banner and when the window opens by itself.
// Run: node scripts/welcome.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  MIN_SYSTEM_VERSION, compareVersions, welcomePresetIdForBaseUrl, welcomeReadinessIssue, welcomeState, shouldAutoOpenWelcome
} from "./welcome.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// The minimum shown in the welcome is the one module.json enforces.
const manifest = JSON.parse(readFileSync(join(root, "module.json"), "utf8"));
const sf2e = manifest.relationships.systems.find((system) => system.id === "sf2e");
assert.equal(MIN_SYSTEM_VERSION, sf2e.compatibility.minimum, "MIN_SYSTEM_VERSION matches module.json");

// Version comparison.
assert.equal(compareVersions("1.5.1", "1.5.0") > 0, true);
assert.equal(compareVersions("1.5", "1.5.0"), 0);
assert.equal(compareVersions("1.4.9", "1.5.0") < 0, true);
assert.equal(compareVersions("1.10.0", "1.9.0") > 0, true, "numeric, not string, comparison");
assert.equal(compareVersions(undefined, "1.5.0") < 0, true);

const ready = { ready: true, missing: [], packCount: 7 };

// All green.
let state = welcomeState({
  systemId: "sf2e", systemVersion: "1.6.1",
  creatureSources: ready, characterSources: { ready: true, missing: [], packCount: 9 },
  providerWarningKey: null, jevSource: "connection"
});
assert.equal(state.ready, true);
assert.equal(state.sources.packCount, 9);
assert.deepEqual(state.jev, { on: true, source: "connection" });
assert.equal(welcomeReadinessIssue(state), null, "no readiness banner when system and sources are ready");

// Old system, missing packs (deduplicated across modes), no provider.
state = welcomeState({
  systemId: "sf2e", systemVersion: "1.4.2",
  creatureSources: { ready: false, missing: ["spells", "bestiaryActors"], packCount: 3 },
  characterSources: { ready: false, missing: ["spells", "classes"], packCount: 4 },
  providerWarningKey: "SIMPLYSF2E.Generator.NoApiKey", jevSource: null
});
assert.equal(state.system.ready, false);
assert.equal(state.system.minimum, MIN_SYSTEM_VERSION);
assert.deepEqual(state.sources.missing, ["spells", "bestiaryActors", "classes"]);
assert.equal(state.sources.ready, false);
assert.deepEqual(state.provider, { ready: false, warningKey: "SIMPLYSF2E.Generator.NoApiKey" });
assert.equal(state.ready, false);
assert.equal(welcomeReadinessIssue(state), "system", "one banner prioritizes the system problem");
assert.equal(welcomeReadinessIssue({ ...state, system: { ...state.system, ready: true } }), "sources");
assert.equal(welcomeReadinessIssue({ ...state, provider: { ready: false, warningKey: "x" }, system: { ready: true }, sources: { ready: true } }), null, "provider setup is not a readiness-banner problem");

// Jev off is optional: it never blocks readiness.
state = welcomeState({ systemId: "sf2e", systemVersion: "1.6.0", creatureSources: ready, characterSources: ready });
assert.equal(state.jev.on, false);
assert.equal(state.ready, true);

// sf2e 1.5 is below the 1.6 minimum, so the system is not ready.
assert.equal(welcomeState({ systemId: "sf2e", systemVersion: "1.5.1", creatureSources: ready, characterSources: ready }).system.ready, false);

// Wrong system is never ready.
assert.equal(welcomeState({ systemId: "pf2e", systemVersion: "7.0.0", creatureSources: ready, characterSources: ready }).system.ready, false);

// Auto-open: GM on sf2e, not dismissed, connection not working yet.
assert.equal(shouldAutoOpenWelcome({ isGM: true, systemId: "sf2e", dismissed: false, providerReady: false }), true);
assert.equal(shouldAutoOpenWelcome({ isGM: true, systemId: "sf2e", dismissed: false, providerReady: true }), false, "stops once the connection works");
assert.equal(shouldAutoOpenWelcome({ isGM: true, systemId: "sf2e", dismissed: true, providerReady: false }), false, "Don't show again wins");
assert.equal(shouldAutoOpenWelcome({ isGM: false, systemId: "sf2e", dismissed: false, providerReady: false }), false, "players never see it");
assert.equal(shouldAutoOpenWelcome({ isGM: true, systemId: "pf2e", dismissed: false, providerReady: false }), false, "wrong system shows its own error instead");

const welcomePresets = [
  { id: "openrouter", baseUrl: "https://openrouter.ai/api/v1" },
  { id: "ollama", baseUrl: "http://localhost:11434/v1" },
  { id: "basalt", baseUrl: "http://localhost:8080/v1" }
];
assert.equal(welcomePresetIdForBaseUrl("http://localhost:8080/v1/", welcomePresets), "basalt", "a saved Basalt URL reopens on the Basalt tile");
assert.equal(welcomePresetIdForBaseUrl("http://localhost:11434/v1", welcomePresets), "ollama");
assert.equal(welcomePresetIdForBaseUrl("http://localhost:8080", welcomePresets), "", "another local port is not guessed onto a tile");
assert.equal(welcomePresetIdForBaseUrl("", welcomePresets), "");

// Every data-action in the template has a handler in the app.
const template = readFileSync(join(root, "templates/welcome.hbs"), "utf8");
const app = readFileSync(join(root, "scripts/welcome-app.mjs"), "utf8");
const actions = [...new Set([...template.matchAll(/data-action="(\w+)"/g)].map((m) => m[1]))];
assert.ok(actions.length >= 4, "template declares its actions");
for (const action of actions) assert.match(app, new RegExp(`\\b${action}: WelcomeApp\\.#`), `action ${action} is wired`);

// Connect writes the active connection (saveProviderConnection), so it must refuse
// while a generation runs in another window, like Provider Setup's save/switch do.
assert.match(app, /import \{ anotherRunInProgress \} from "\.\/app-base\.mjs";/, "Welcome imports the shared run check");
assert.match(app, /#hydrateSavedConnection\(\)/, "Welcome reopens on the connection this browser already saved");
const connectStart = app.indexOf("static async #onConnect()");
const connectBody = app.slice(connectStart, app.indexOf("static #onSample", connectStart));
assert.match(connectBody, /anotherRunInProgress\(this\)/, "Connect refuses while another window runs");
assert.ok(
  connectBody.indexOf("anotherRunInProgress(this)") < connectBody.indexOf("saveProviderConnection({"),
  "the run check precedes the first save"
);

// The welcome stylesheet ships.
assert.ok(manifest.styles.includes("styles/apps/welcome.css"), "module.json lists welcome.css");

console.log("welcome.test.mjs: readiness banner, auto-open rule and template wiring verified");
