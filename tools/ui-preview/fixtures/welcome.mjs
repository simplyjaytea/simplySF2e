// Final Welcome states. Shape follows WelcomeApp._prepareContext()
// (welcome-app.mjs); no connection behavior runs in the preview harness.
import { localize } from "./_shared.mjs";

const hosted = [
  { id: "openrouter", label: "OpenRouter", icon: "fa-cloud", selected: true, recommended: true, note: "" },
  { id: "openai", label: "OpenAI", icon: "fa-cloud", selected: false, recommended: false, note: "" },
  { id: "deepseek", label: "DeepSeek", icon: "fa-cloud", selected: false, recommended: false, note: "" },
  { id: "google", label: "Google", icon: "fa-cloud", selected: false, recommended: false, note: localize("SIMPLYSF2E.Welcome.LiveCheckPending") }
];
const local = [
  { id: "ollama", label: "Ollama", icon: "fa-server", selected: false, recommended: false, note: "" },
  { id: "lmstudio", label: "LM Studio", icon: "fa-server", selected: false, recommended: false, note: "" },
  { id: "basalt", label: "Basalt", icon: "fa-server", selected: false, recommended: false, note: "" }
];

const LOCAL_ORIGIN = "http://localhost:30000";
const localSteps = (id) => ({
  localFoundryOrigin: LOCAL_ORIGIN,
  localStartStep: localize(`SIMPLYSF2E.ProviderSetup.LocalStart${id === "lmstudio" ? "LmStudio" : id === "basalt" ? "Basalt" : "Ollama"}`),
  localServerStep: localize(`SIMPLYSF2E.ProviderSetup.LocalServer${id === "lmstudio" ? "LmStudio" : id === "basalt" ? "Basalt" : "Ollama"}`, { origin: LOCAL_ORIGIN }),
  localContextStep: localize(`SIMPLYSF2E.ProviderSetup.LocalContext${id === "lmstudio" ? "LmStudio" : id === "basalt" ? "Basalt" : "Ollama"}`)
});

function welcome(patch = {}) {
  return {
    sourcesMissing: false,
    readinessWarning: "",
    hostedProviders: hosted.map((provider) => ({ ...provider })),
    localProviders: local.map((provider) => ({ ...provider })),
    selectedProvider: "OpenRouter",
    apiKey: "",
    keyless: false,
    showBaseUrl: false,
    baseUrl: "",
    model: "",
    availableModels: [],
    modelChoice: false,
    connectDisabled: true,
    connecting: false,
    connectSteps: [
      { id: "models", label: "SIMPLYSF2E.Welcome.StepValidate", state: "pending" },
      { id: "choose", label: "SIMPLYSF2E.Welcome.StepModel", state: "pending" },
      { id: "test", label: "SIMPLYSF2E.Welcome.StepTest", state: "pending" }
    ],
    connected: false,
    connectionProvider: "",
    errorMessage: "",
    advancedOpen: false,
    dismissed: false,
    localFoundryOrigin: "",
    localStartStep: "",
    localServerStep: "",
    localContextStep: "",
    ...patch
  };
}

function localWelcome(id, patch = {}) {
  return welcome({
    hostedProviders: hosted.map((provider) => ({ ...provider, selected: false })),
    localProviders: local.map((provider) => ({ ...provider, selected: provider.id === id })),
    selectedProvider: id === "lmstudio" ? "LM Studio" : id === "basalt" ? "Basalt" : "Ollama",
    keyless: true,
    showBaseUrl: true,
    connectDisabled: false,
    ...localSteps(id),
    ...patch
  });
}

export default [
  { id: "welcome-fresh", app: "welcome", context: welcome() },
  {
    id: "welcome-key-entered",
    app: "welcome",
    context: welcome({ apiKey: "sk-or-v1-preview-only", connectDisabled: false })
  },
  {
    id: "welcome-connecting",
    app: "welcome",
    context: welcome({
      apiKey: "sk-or-v1-preview-only",
      connecting: true,
      connectSteps: [
        { id: "models", label: "SIMPLYSF2E.Welcome.StepValidate", state: "active" },
        { id: "choose", label: "SIMPLYSF2E.Welcome.StepModel", state: "pending" },
        { id: "test", label: "SIMPLYSF2E.Welcome.StepTest", state: "pending" }
      ]
    })
  },
  {
    id: "welcome-connecting-test",
    app: "welcome",
    context: welcome({
      apiKey: "sk-or-v1-preview-only",
      connecting: true,
      connectSteps: [
        { id: "models", label: "SIMPLYSF2E.Welcome.StepValidate", state: "done" },
        { id: "choose", label: "SIMPLYSF2E.Welcome.StepModel", state: "done" },
        { id: "test", label: "SIMPLYSF2E.Welcome.StepTest", state: "active" }
      ]
    })
  },
  {
    id: "welcome-model-choice",
    app: "welcome",
    context: welcome({
      modelChoice: true,
      availableModels: ["deepseek/deepseek-v4.1-flash", "openai/gpt-6-luna"]
    })
  },
  {
    id: "welcome-model-selected",
    app: "welcome",
    context: welcome({
      modelChoice: true,
      model: "openai/gpt-6-luna",
      availableModels: ["deepseek/deepseek-v4.1-flash", "openai/gpt-6-luna"],
      connectDisabled: false
    })
  },
  {
    id: "welcome-connected",
    app: "welcome",
    context: welcome({
      connected: true,
      connectionProvider: "OpenRouter",
      model: "deepseek/deepseek-v4.1-flash"
    })
  },
  {
    id: "welcome-error",
    app: "welcome",
    context: welcome({
      apiKey: "sk-or-v1-preview-only",
      connectDisabled: false,
      errorMessage: localize("SIMPLYSF2E.Errors.ApiError", {
        status: 401,
        detail: localize("SIMPLYSF2E.Errors.NoErrorDetail"),
        hint: localize("SIMPLYSF2E.Errors.ApiAuthHint")
      })
    })
  },
  { id: "welcome-advanced", app: "welcome", context: welcome({ advancedOpen: true }) },
  {
    id: "welcome-ollama",
    app: "welcome",
    context: localWelcome("ollama", { baseUrl: "http://localhost:11434/v1" })
  },
  {
    id: "welcome-basalt",
    app: "welcome",
    context: localWelcome("basalt", { baseUrl: "http://localhost:8080/v1" })
  },
  {
    id: "welcome-local-error",
    app: "welcome",
    context: localWelcome("basalt", {
      baseUrl: "http://localhost:8080/v1",
      errorMessage: localize("SIMPLYSF2E.Errors.LocalNetworkError", {
        message: "Failed to fetch",
        origin: LOCAL_ORIGIN
      })
    })
  },
  {
    id: "welcome-readiness-warning",
    app: "welcome",
    context: welcome({
      sourcesMissing: true,
      readinessWarning: localize("SIMPLYSF2E.Welcome.SourcesMissing", { categories: "Spells" })
    })
  }
];
