// The three small dialogs. Shapes follow ProviderSetupApp._prepareContext()
// (provider-setup-app.mjs), SourcesConfigApp._prepareContext() (sources-app.mjs)
// and ManagePresetsApp._prepareContext() (manage-presets-app.mjs).
import { localize } from "./_shared.mjs";

// Copied from PROVIDER_PRESETS in provider-setup-app.mjs, which cannot be
// imported here because it needs the Foundry application classes at load.
const PROVIDER_PRESETS = [
  { id: "deepseek", label: "DeepSeek", icon: "fa-cloud" },
  { id: "openai", label: "OpenAI", icon: "fa-cloud" },
  { id: "openrouter", label: "OpenRouter", icon: "fa-cloud" },
  { id: "ollama", label: "Ollama", icon: "fa-server" },
  { id: "lmstudio", label: "LM Studio", icon: "fa-server" },
  { id: "basalt", label: "Basalt", icon: "fa-server" },
  { id: "custom", label: "Custom", icon: "fa-sliders" }
];

// Presets on the GM's own computer: keyless, so they build one at a time.
const LOCAL_PRESETS = ["ollama", "lmstudio", "basalt"];

// As localSetupContext() in provider-setup-app.mjs: the checklist shows for
// these presets and names the chosen server's own start, CORS and context steps.
const LOCAL_SERVER_STEPS = {
  ollama: "SIMPLYSF2E.ProviderSetup.LocalServerOllama",
  lmstudio: "SIMPLYSF2E.ProviderSetup.LocalServerLmStudio",
  basalt: "SIMPLYSF2E.ProviderSetup.LocalServerBasalt",
  custom: "SIMPLYSF2E.ProviderSetup.LocalServerCustom"
};
const LOCAL_START_STEPS = {
  ollama: "SIMPLYSF2E.ProviderSetup.LocalStartOllama",
  lmstudio: "SIMPLYSF2E.ProviderSetup.LocalStartLmStudio",
  basalt: "SIMPLYSF2E.ProviderSetup.LocalStartBasalt",
  custom: "SIMPLYSF2E.ProviderSetup.LocalStartCustom"
};
const LOCAL_CONTEXT_STEPS = {
  ollama: "SIMPLYSF2E.ProviderSetup.LocalContextOllama",
  lmstudio: "SIMPLYSF2E.ProviderSetup.LocalContextLmStudio",
  basalt: "SIMPLYSF2E.ProviderSetup.LocalContextBasalt",
  custom: "SIMPLYSF2E.ProviderSetup.LocalContextCustom"
};
const LOCAL_ORIGIN = "http://localhost:30000";
const localSetup = (selected) => {
  const id = selected in LOCAL_SERVER_STEPS ? selected : "custom";
  return {
    localFoundryOrigin: LOCAL_ORIGIN,
    localStartStep: localize(LOCAL_START_STEPS[id]),
    localServerStep: localize(LOCAL_SERVER_STEPS[id], { origin: LOCAL_ORIGIN }),
    localContextStep: localize(LOCAL_CONTEXT_STEPS[id])
  };
};

const CATEGORY_LABELS = {
  abilities: "SIMPLYSF2E.Sources.Abilities",
  spells: "SIMPLYSF2E.Sources.Spells",
  feats: "SIMPLYSF2E.Sources.Feats",
  equipment: "SIMPLYSF2E.Sources.Equipment",
  ancestries: "SIMPLYSF2E.Sources.Ancestries",
  backgrounds: "SIMPLYSF2E.Sources.Backgrounds",
  classes: "SIMPLYSF2E.Sources.Classes",
  classFeatures: "SIMPLYSF2E.Sources.ClassFeatures",
  heritages: "SIMPLYSF2E.Sources.Heritages",
  bestiaryActors: "SIMPLYSF2E.Sources.BestiaryActors"
};

function providerSetup(selected, patch = {}) {
  // The active connection is the one named by connectionName, so the select, the name field and the preset agree.
  const connectionName = patch.connectionName ?? "OpenRouter";
  return {
    providers: PROVIDER_PRESETS.map((provider) => ({ ...provider, selected: provider.id === selected })),
    hostedProviders: PROVIDER_PRESETS.filter((provider) => ["deepseek", "openai", "openrouter"].includes(provider.id)).map((provider) => ({ ...provider, selected: provider.id === selected })),
    localProviders: PROVIDER_PRESETS.filter((provider) => LOCAL_PRESETS.includes(provider.id)).map((provider) => ({ ...provider, selected: provider.id === selected })),
    customProvider: { ...PROVIDER_PRESETS.find((provider) => provider.id === "custom"), selected: selected === "custom" },
    connections: [
      { id: "c1", name: connectionName, active: true },
      { id: "c2", name: "Home Ollama", active: false }
    ],
    connectionName,
    canDeleteConnection: true,
    apiBaseUrl: "https://openrouter.ai/api/v1",
    baseUrlCredential: null,
    storedUrlWarning: "",
    model: "anthropic/claude-sonnet-5",
    availableModels: [],
    inputPerM: "",
    outputPerM: "",
    hasApiKey: true,
    hasJevKey: false,
    jevSources: [
      { id: "openrouter", label: "OpenRouter", selected: true },
      { id: "typesafe", label: "TypeSafe AI", selected: false }
    ],
    jevOnTypeSafe: false,
    jevEndpoint: "",
    jevDefaultEndpoint: "https://api.typesafe.ai/v1/systemone",
    jevKeyPlaceholder: localize("SIMPLYSF2E.ProviderSetup.JevKeyPlaceholder", { source: "OpenRouter" }),
    // Contract (docs/ui-contract.md, item 2): fold state and summaries.
    pricesOpen: false,
    priceError: null,
    priceErrorField: null,
    pricesSummary: null,
    jevOpen: false,
    costProfilesOpen: false,
    costProfileError: null,
    localCostProfile: LOCAL_PRESETS.includes(selected),
    costProfileSummary: `Standard · 60,000 tokens · ${LOCAL_PRESETS.includes(selected) ? 1 : 3} at a time`,
    costProfileRows: ["cheap", "standard", "quality"].map((id) => {
      const width = id === "cheap" || LOCAL_PRESETS.includes(selected) ? 1 : 3;
      return {
        id,
        label: id === "cheap" ? "Cheap" : id === "standard" ? "Standard" : "Quality",
        active: id === "standard",
        model: id === "cheap" ? "deepseek/deepseek-v4.1-flash" : "anthropic/claude-sonnet-5",
        tokenBudget: id === "cheap" ? 20000 : id === "standard" ? 60000 : 120000,
        budgetInvalid: false,
        widths: [1, 2, 3].map((n) => ({ n, selected: n === width }))
      };
    }),
    showLocalHint: selected in LOCAL_SERVER_STEPS,
    busyStatus: "",
    ...localSetup(selected),
    ...patch
  };
}

const pack = (id, title, pkg, checked, isDefault) => ({ id, title, package: pkg, checked, isDefault });

// Contract (docs/ui-contract.md, item 4): `filter` state, per-pack and
// per-category `hidden`, per-category `selectedCount`. Mirrors the pure
// helper the app must add (a case-insensitive match on title, package or id;
// "Selected only" keeps checked packs).
const packMatches = (pack, { query, selectedOnly }) => {
  const q = query.trim().toLowerCase();
  if (selectedOnly && !pack.checked) return false;
  return !q || [pack.title, pack.package, pack.id].some((text) => text.toLowerCase().includes(q));
};

function sources(patch = {}) {
  // `emptyCategory` (a CATEGORY_LABELS key) gets no packs; the others keep theirs.
  const filter = { query: "", selectedOnly: false, ...(patch.filter ?? {}) };
  const active = Boolean(filter.query.trim()) || filter.selectedOnly;
  const categories = Object.entries(CATEGORY_LABELS).map(([key, label]) => {
    const packs = [
      pack(`sf2e.${key}`, key === "bestiaryActors" ? "Alien Core Bestiary" : `${key[0].toUpperCase()}${key.slice(1)} (SF2e)`, "sf2e", true, true),
      pack(`homebrew.${key}`, `Homebrew ${key} with a deliberately long compendium title for wrapping`, "starfinder-homebrew-collection", key === "spells", false)
    ].map((p) => ({ ...p, hidden: active && !packMatches(p, filter) }));
    return {
      key, label, packs,
      selectedCount: packs.filter((p) => p.checked).length,
      hidden: active && packs.every((p) => p.hidden)
    };
  });
  const emptied = categories.map((c) => (patch.noPacks || c.key === patch.emptyCategory ? { ...c, packs: [], selectedCount: 0, hidden: false } : c));
  const all = emptied.flatMap((c) => c.packs);
  const shown = all.filter((p) => !p.hidden).length;
  return {
    categories: emptied,
    noPacks: emptied.every((c) => !c.packs.length),
    filter: { ...filter, active, shown, total: all.length, noMatches: active && shown === 0 }
  };
}

const preset = (id, name) => ({ id, name });

export default [
  { id: "provider-setup-saved", app: "provider-setup", context: providerSetup("openrouter"), open: ["details[data-section='cost-profiles']"] },
  {
    id: "provider-setup-loading-models",
    app: "provider-setup",
    context: providerSetup("openrouter", { busyStatus: localize("SIMPLYSF2E.ProviderSetup.LoadingModels") })
  },
  {
    id: "provider-setup-saving-testing",
    app: "provider-setup",
    context: providerSetup("openrouter", { busyStatus: localize("SIMPLYSF2E.ProviderSetup.SavingAndTesting") })
  },
  {
    id: "provider-setup-fresh",
    app: "provider-setup",
    context: providerSetup("custom", {
      connections: [{ id: "c1", name: "New connection", active: true }], connectionName: "New connection",
      canDeleteConnection: false, apiBaseUrl: "", model: "", hasApiKey: false
    })
  },
  {
    id: "provider-setup-models-loaded",
    app: "provider-setup",
    context: providerSetup("ollama", {
      connectionName: "Home Ollama", connections: [{ id: "c1", name: "Home Ollama", active: true }, { id: "c2", name: "OpenRouter", active: false }],
      apiBaseUrl: "http://localhost:11434/v1", model: "llama3.1:70b-instruct-q4_K_M", hasApiKey: false,
      availableModels: ["llama3.1:70b-instruct-q4_K_M", "qwen2.5:32b", "mistral-nemo:12b"]
    })
  },
  {
    // Basalt on the GM's computer, models loaded: one model, listed by its alias.
    id: "provider-setup-basalt",
    app: "provider-setup",
    context: providerSetup("basalt", {
      connectionName: "Basalt", connections: [{ id: "c1", name: "Basalt", active: true }, { id: "c2", name: "OpenRouter", active: false }],
      apiBaseUrl: "http://localhost:8080/v1", model: "qwen4", hasApiKey: false,
      availableModels: ["qwen4"]
    })
  },
  {
    id: "provider-setup-prices",
    app: "provider-setup",
    context: providerSetup("deepseek", {
      connectionName: "DeepSeek", apiBaseUrl: "https://api.deepseek.com/v1", model: "deepseek-v4-flash",
      inputPerM: 0.27, outputPerM: 1.1, pricesSummary: { input: "$0.27", output: "$1.10" }
    })
  },
  {
    id: "provider-setup-prices-open",
    app: "provider-setup",
    open: ["[data-section='prices']"],
    context: providerSetup("deepseek", {
      connectionName: "DeepSeek", apiBaseUrl: "https://api.deepseek.com/v1", model: "deepseek-v4-flash",
      inputPerM: 0.27, outputPerM: 1.1, pricesSummary: { input: "$0.27", output: "$1.10" }
    })
  },
  {
    // A save with a bad price: the section opened itself and shows the error.
    id: "provider-setup-price-error",
    app: "provider-setup",
    context: providerSetup("deepseek", {
      connectionName: "DeepSeek", apiBaseUrl: "https://api.deepseek.com/v1", model: "deepseek-v4-flash",
      inputPerM: -2, outputPerM: 1.1, pricesOpen: true,
      priceError: localize("SIMPLYSF2E.ProviderSetup.PriceInputInvalid"),
      priceErrorField: "input"
    })
  },
  {
    // A world that stored a secret in the URL before the refusal existed: the standing warning shows.
    id: "provider-setup-stored-secret",
    app: "provider-setup",
    context: providerSetup("custom", {
      connectionName: "Company gateway", connections: [{ id: "c1", name: "Company gateway", active: true }, { id: "c2", name: "Home Ollama", active: false }],
      apiBaseUrl: "https://gateway.example.com/v1?api-key=SECRET", model: "gpt-5.6-luna",
      baseUrlCredential: "query-secret",
      storedUrlWarning: localize("SIMPLYSF2E.ProviderSetup.StoredUrlHasSecret", { name: "api-key" })
    })
  },
  {
    id: "provider-setup-jev-typesafe",
    app: "provider-setup",
    context: providerSetup("openai", {
      connectionName: "OpenAI",
      apiBaseUrl: "https://api.openai.com/v1", model: "gpt-5.6-luna", hasJevKey: true,
      jevSources: [
        { id: "openrouter", label: "OpenRouter", selected: false },
        { id: "typesafe", label: "TypeSafe AI", selected: true }
      ],
      jevOnTypeSafe: true,
      jevOpen: true,
      jevEndpoint: "https://jev-proxy.example.com/v1/systemone",
      jevKeyPlaceholder: localize("SIMPLYSF2E.ProviderSetup.JevKeyPlaceholder", { source: "TypeSafe AI" })
    })
  },
  { id: "sources-default", app: "sources", height: 640, context: sources() },
  { id: "sources-no-packs", app: "sources", context: sources({ noPacks: true }) },
  { id: "sources-empty-category", app: "sources", height: 640, context: sources({ emptyCategory: "heritages" }) },
  { id: "sources-filtered", app: "sources", height: 640, context: sources({ filter: { query: "spell" } }) },
  { id: "sources-selected-only", app: "sources", height: 640, context: sources({ filter: { query: "homebrew", selectedOnly: true } }) },
  { id: "sources-no-match", app: "sources", height: 640, context: sources({ filter: { query: "pathfinder" } }) },
  {
    id: "manage-presets-list",
    app: "manage-presets",
    context: {
      presets: [preset("p1", "Vesk raider band"), preset("p2", "Corporate security (a deliberately very long preset name that must not break the row)"), preset("p3", "Void cultists")],
      loreText: "The docks are run by the Chain gangs; scavengers are honoured, debtors are auctioned, and nobody says the word grimdark on the Drift.",
      loreTokens: 37
    }
  },
  { id: "manage-presets-empty", app: "manage-presets", context: { presets: [], loreText: "", loreTokens: 0 } }
];
