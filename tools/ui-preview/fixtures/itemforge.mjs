// Item Forge window. Shapes follow ItemForgeApp._prepareContext(),
// #buildPreviewContext() (wondrous / augmentation / crystal) and
// #buildRunedPreviewContext() (weapon / armor) in scripts/itemforge-app.mjs.
import { RARITIES, providerContext, PROVIDER_ATTENTION, TOKEN_REPORT, TOKEN_REPORT_COST, progressAt, localize, markNextRun } from "./_shared.mjs";
import { runTokenEstimate } from "../../../scripts/cost-profiles.mjs";

// Contract (docs/ui-contract.md, item 5): each kind adds `short`, the key of
// its compact button label.
const KINDS = [
  { value: "wondrous", label: "SIMPLYSF2E.ItemForge.KindWondrous", hint: "SIMPLYSF2E.ItemForge.KindWondrousHint", short: "SIMPLYSF2E.ItemForge.KindWondrousShort", icon: "fa-ring" },
  { value: "weapon", label: "SIMPLYSF2E.ItemForge.KindWeapon", hint: "SIMPLYSF2E.ItemForge.KindWeaponHint", short: "SIMPLYSF2E.ItemForge.KindWeaponShort", icon: "fa-sword" },
  { value: "armor", label: "SIMPLYSF2E.ItemForge.KindArmor", hint: "SIMPLYSF2E.ItemForge.KindArmorHint", short: "SIMPLYSF2E.ItemForge.KindArmorShort", icon: "fa-shield-halved" },
  { value: "augmentation", label: "SIMPLYSF2E.ItemForge.KindAugmentation", hint: "SIMPLYSF2E.ItemForge.KindAugmentationHint", short: "SIMPLYSF2E.ItemForge.KindAugmentationShort", icon: "fa-microchip" },
  { value: "crystal", label: "SIMPLYSF2E.ItemForge.KindCrystal", hint: "SIMPLYSF2E.ItemForge.KindCrystalHint", short: "SIMPLYSF2E.ItemForge.KindCrystalShort", icon: "fa-gem" }
];

const FORGE_STEPS = [
  ["templates", localize("SIMPLYSF2E.ItemForge.ProgressTemplates")],
  ["concept", localize("SIMPLYSF2E.ItemForge.ProgressConcept")],
  ["assemble", localize("SIMPLYSF2E.ItemForge.ProgressAssemble")]
];

const PROMPT_PLACEHOLDERS = {
  wondrous: localize("SIMPLYSF2E.ItemForge.Placeholder.Wondrous"),
  weapon: localize("SIMPLYSF2E.ItemForge.Placeholder.Weapon"),
  armor: localize("SIMPLYSF2E.ItemForge.Placeholder.Armor"),
  augmentation: localize("SIMPLYSF2E.ItemForge.Placeholder.Augmentation"),
  crystal: localize("SIMPLYSF2E.ItemForge.Placeholder.Crystal")
};

export function itemforgeContext(kind, patch = {}) {
  const input = { prompt: "", level: 4, rarity: "common", kind, ...(patch.input ?? {}) };
  const { input: _ignored, ...rest } = patch;
  return markNextRun({
    input,
    busy: false,
    promptError: false,
    canCancel: false,
    error: null,
    progress: null,
    ...providerContext(),
    runQuote: {
      over: false,
      text: `${localize("SIMPLYSF2E.Generator.RunQuote", { tokens: runTokenEstimate("forge").toLocaleString() })} ${localize("SIMPLYSF2E.Generator.EncounterQuoteWithin", { budget: "60,000" })}`
    },
    sourcesReady: true, sourcePackCount: 3, sourceMissing: "", jevSource: "key", readinessOpen: false,
    minLevel: 1,
    maxLevel: 20,
    kinds: KINDS.map((k) => ({ ...k, selected: k.value === kind })),
    promptPlaceholder: PROMPT_PLACEHOLDERS[kind] ?? "e.g. A scorched visor that shields the wearer's mind and lets them see in the dark...",
    rarities: RARITIES,
    unavailableNote: null,
    preview: null,
    showEmptyState: true,
    ...rest
  });
}

const wondrous = (kind = "wondrous") => ({
  concept: {
    name: kind === "crystal" ? "Resonant Solarian Crystal of the Long Dusk" : "Mindshutter Band",
    level: 6,
    description: "A narrow band of matte alloy that hums when anyone nearby tries to read the wearer's thoughts."
  },
  traits: ["uncommon", "invested", "tech"],
  usage: "worn headband",
  bulk: "L",
  price: "21,500 credits",
  invested: true,
  effects: ["Item bonus +1 to Perception", "Resistance 3 mental"],
  hasEffects: true,
  activation: "Activate (reaction) — deal 2d6 mental damage, DC 24 basic Will save (1/day)"
});

export default [
  {
    id: "itemforge-sources-missing",
    app: "itemforge",
    context: itemforgeContext("wondrous", { sourcesReady: false, sourcePackCount: 0, sourceMissing: "Equipment", showEmptyState: true })
  },
  { id: "itemforge-prompt-error", app: "itemforge", context: itemforgeContext("wondrous", { promptError: true }) },
  ...KINDS.map((k) => ({
    id: `itemforge-empty-${k.value}`,
    app: "itemforge",
    context: itemforgeContext(k.value)
  })),
  {
    id: "itemforge-empty-attention",
    app: "itemforge",
    context: itemforgeContext("wondrous", { ...PROVIDER_ATTENTION })
  },
  {
    id: "itemforge-busy-create",
    app: "itemforge",
    optionalKeys: ["busyMessage", "preview.runed"],
    context: itemforgeContext("wondrous", {
      input: { prompt: "A band that hides thoughts" }, busy: true, canCancel: false, showEmptyState: false,
      progress: progressAt([
        ["build", localize("SIMPLYSF2E.Progress.CreateBuild")],
        ["write", localize("SIMPLYSF2E.Progress.CreateItem")]
      ], 0, { phase: "local", percent: 12, detail: localize("SIMPLYSF2E.Progress.CreateBuild") }),
      preview: wondrous()
    })
  },
  {
    id: "itemforge-busy",
    app: "itemforge",
    // ItemForgeApp._prepareContext() has no busyMessage; _progress.hbs reads it.
    optionalKeys: ["busyMessage"],
    context: itemforgeContext("wondrous", {
      input: { prompt: "A band that hides thoughts" }, busy: true, canCancel: true, showEmptyState: false,
      progress: progressAt(FORGE_STEPS, 1, { phase: "thinking", percent: 22, detail: "Thinking…" })
    })
  },
  {
    id: "itemforge-error",
    app: "itemforge",
    context: itemforgeContext("wondrous", {
      error: "The provider returned no usable item. Try rewording the prompt.", showEmptyState: false, canReportBug: true,
      unavailableNote: localize("SIMPLYSF2E.ItemForge.KindsUnavailable", { kinds: "weakness, immunity, speed" })
    })
  },
  {
    id: "itemforge-wondrous-preview",
    open: [".spf-token-report"],
    app: "itemforge",
    optionalKeys: ["preview.runed"],
    context: itemforgeContext("wondrous", { showEmptyState: false, tokenReport: TOKEN_REPORT_COST, lastRunCost: "Last run: 1,840 tokens", preview: wondrous() })
  },
  {
    id: "itemforge-wondrous-no-effects",
    app: "itemforge",
    optionalKeys: ["preview.runed"],
    context: itemforgeContext("wondrous", {
      showEmptyState: false,
      preview: { ...wondrous(), effects: [], hasEffects: false, activation: null, invested: false }
    })
  },
  {
    id: "itemforge-augmentation-preview",
    app: "itemforge",
    optionalKeys: ["preview.runed"],
    context: itemforgeContext("augmentation", { showEmptyState: false, preview: { ...wondrous("augmentation"), usage: "implanted" } })
  },
  {
    id: "itemforge-crystal-preview",
    app: "itemforge",
    optionalKeys: ["preview.runed"],
    context: itemforgeContext("crystal", { showEmptyState: false, preview: wondrous("crystal") })
  },
  ...["weapon", "armor"].map((kind) => ({
    id: `itemforge-${kind}-preview`,
    app: "itemforge",
    context: itemforgeContext(kind, {
      showEmptyState: false, tokenReport: TOKEN_REPORT,
      preview: {
        concept: { name: kind === "weapon" ? "Plasma Rifle (Advanced: Flaming Module, Ghost Touch Module)" : "Fortress Plate (Advanced: Hardened Plating)", level: 5, description: "Grade-native gear with installed upgrade modules." },
        traits: ["uncommon", "tech"],
        price: "1,350 credits",
        runed: true,
        gradeLabel: "Advanced",
        upgrades: kind === "weapon" ? ["Flaming Module", "Ghost Touch Module"] : ["Hardened Plating"],
        skippedNote: kind === "armor" ? localize("SIMPLYSF2E.ItemForge.UpgradesSkipped", { upgrades: "Servo Assist" }) : null,
        potency: 0,
        secondary: null,
        propertyRunes: []
      }
    })
  }))
];
