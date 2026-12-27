// Generator window. Shapes follow GeneratorApp._prepareContext() and the context
// builders in scripts/generator-context/*.mjs (rows, creature-preview,
// encounter-preview, reskin-context, pc-preview, result-context).
import {
  RARITIES, providerContext, PROVIDER_ATTENTION, PROVIDER_URL_WARNING, TOKEN_REPORT, TOKEN_REPORT_COST, TOKEN_REPORT_PARTIAL, progressAt, MONSTER_STEPS, markNextRun,
  concept, computeStats, adjustedStats, localize
} from "./_shared.mjs";
import { signed } from "../../../scripts/text.mjs";
import { briefFoldContext } from "../../../scripts/window-parts.mjs";
import { unmatchedRows } from "../../../scripts/generator-context/rows.mjs";
import { composeEncounter, creatureXP, encounterThreat, THREATS } from "../../../scripts/encounter.mjs";
import { encounterRunQuote, runTokenEstimate } from "../../../scripts/cost-profiles.mjs";
import { TREASURE_AMOUNT_MULTIPLIER } from "../../../scripts/tables.mjs";
import { expectedSheetStats, checkStats, describeStatCheck } from "../../../scripts/stat-check.mjs";

const MODE_FLAGS = (mode) => ({
  monsterMode: mode === "monster",
  npcMode: mode === "npc",
  encounterMode: mode === "encounter",
  characterMode: mode === "character",
  reskinMode: mode === "reskin"
});

const RANDOM_TOOLTIP = {
  monster: "SIMPLYSF2E.Generator.RandomTooltip",
  npc: "SIMPLYSF2E.Generator.RandomNpcTooltip",
  encounter: "SIMPLYSF2E.Generator.RandomEncounterTooltip",
  character: "SIMPLYSF2E.Generator.RandomCharacterTooltip"
};

/** buildRecentContext() rows (result-context.mjs): one per mode, plus an overlong name. */
const RECENT = [
  { id: "recent-5", mode: "character", icon: "fa-user-astronaut", name: "Kess Vandrel", detail: "Player Character · Level 3 · 14:32" },
  { id: "recent-4", mode: "encounter", icon: "fa-crosshairs", name: "Ambush at the Failing Lattice", detail: "Encounters · Level 4 · 14:20" },
  { id: "recent-3", mode: "reskin", icon: "fa-masks-theater", name: "Captain Voss of the Derelict", detail: "Reskin · Level 8 · 14:05" },
  { id: "recent-2", mode: "npc", icon: "fa-id-badge", name: "Station Quartermaster Ilyra Benthos-Varn of the Outer Ring Docks", detail: "NPC · Level 2 · 13:58" },
  { id: "recent-1", mode: "monster", icon: "fa-dna", name: "Rift-Scarred Vanguard", detail: "Monster · Level 4 · 13:41" }
];

const RUNS = [
  { id: "run-2", name: "Vanguard of the Fractured Lattice", model: "Second model", elapsed: "7.3 s", tokens: "3,150 tokens", cost: "Cost $0.0052", prompt: "A rift warden who patrols an abandoned space station.", compareSelected: true },
  { id: "run-1", name: "Rift-Scarred Vanguard", model: "First model", elapsed: "9.4 s", tokens: "3,900 tokens", cost: null, prompt: "A rift warden who patrols an abandoned space station.", compareSelected: true }
];

/** GeneratorApp #statCheckContext() output (still in generator-app.mjs), built with the module's own stat check. */
function statCheck(entries) {
  const i18n = { localize, format: localize };
  const creatures = entries.map(([name, c, patch = {}]) => {
    const expected = expectedSheetStats(c);
    const actual = { ...expected, saves: { ...expected.saves }, strikes: expected.strikes.map((s) => ({ ...s })), ...patch };
    return describeStatCheck(name, checkStats(expected, actual), i18n);
  });
  return {
    creatures,
    problems: creatures.reduce((sum, x) => sum + x.problems, 0),
    total: creatures.reduce((sum, x) => sum + x.total, 0),
    failed: null
  };
}

const cap = (s) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;

/** The encounter form's pre-run line, Standard profile, no manual prices. */
function encounterQuoteFixture(input) {
  if (input.mode !== "encounter") return null;
  try {
    const composition = composeEncounter(input.threat, input.partySize, input.level);
    const creatures = composition.members.reduce((sum, member) => sum + member.count, 0);
    const quote = encounterRunQuote({
      creatures, groups: composition.members.length, tokenBudget: 60000, concurrency: 3
    });
    const budgetLine = localize(
      quote.over ? "SIMPLYSF2E.Generator.EncounterQuoteOver" : "SIMPLYSF2E.Generator.EncounterQuoteWithin",
      { budget: quote.budget.toLocaleString() }
    );
    return {
      over: quote.over,
      text: `${localize("SIMPLYSF2E.Generator.EncounterQuote", {
        tokens: quote.tokens.toLocaleString(),
        creatures: quote.creatures,
        groups: quote.groups,
        width: quote.width
      })} ${budgetLine}`
    };
  } catch {
    return { over: true, text: localize("SIMPLYSF2E.Generator.EncounterQuoteImpossible") };
  }
}

/** The full _prepareContext() object for a mode, empty of results. */
export function generatorContext(mode, patch = {}) {
  const input = {
    mode, prompt: "", level: 1, rarity: "common", adjustment: null, allowSpellcasting: true,
    preset: "", partySize: 4, threat: "moderate", treasureAmount: "standard", rarityCap: "unique",
    ...(patch.input ?? {})
  };
  const creatureMode = ["monster", "npc"].includes(mode);
  const { input: _ignored, ...rest } = patch;
  const context = {
    input,
    busy: false,
    busyMessage: null,
    promptError: false,
    canCancel: false,
    error: null,
    progress: null,
    ...providerContext(),
    sourcesReady: true,
    // Contract (docs/ui-contract.md, item 6): per-window open state of the
    // readiness row, like Welcome's advancedOpen.
    readinessOpen: false,
    jevSource: "connection",
    sourcePackCount: 10,
    sourceMissing: "",
    rarities: RARITIES,
    promptPlaceholder: `${localize("SIMPLYSF2E.Generator.PromptExample")} a cult of solar-bleached smugglers...`,
    nonePresetSelected: true,
    standardPresets: ["envoy", "mechanic", "mystic", "operative", "solarian", "soldier", "technomancer", "witchwarper"].map((id) => ({
      id, label: cap(id), selected: false
    })),
    archetypePresets: [{ id: "brute", label: "Brute", selected: false }, { id: "sneak", label: "Sneak", selected: false }],
    customPresets: [{ id: "custom1", label: "Vesk raider band", selected: false }],
    ...MODE_FLAGS(mode),
    reskinSource: null,
    reskinRelevel: null,
    reskinPreview: null,
    randomTooltipKey: RANDOM_TOOLTIP[mode] ?? RANDOM_TOOLTIP.monster,
    levelMin: creatureMode ? -1 : 1,
    levelMax: creatureMode ? 24 : 20,
    threats: Object.keys(THREATS).map((key) => ({ value: key, label: `SIMPLYSF2E.Threat.${cap(key)}`, selected: input.threat === key })),
    treasureAmounts: Object.keys(TREASURE_AMOUNT_MULTIPLIER).map((key) => ({ value: key, label: `SIMPLYSF2E.TreasureAmount.${cap(key)}`, selected: input.treasureAmount === key })),
    preview: null,
    draftPreview: null,
    encounterPreview: null,
    party: null,
    pcPreview: null,
    multiclassPicker: null,
    characterReview: null,
    created: null,
    placing: false,
    recent: null,
    monsterDrafts: [],
    encounterDrafts: [],
    canSaveEncounterDraft: false,
    canSaveMonsterDraft: false,
    creatureBlockers: "",
    runHistory: null,
    showEmptyState: true,
    encounterQuote: encounterQuoteFixture(input),
    runQuote: input.mode === "encounter" ? null : {
      over: false,
      text: localize(
        input.mode === "character"
          ? "SIMPLYSF2E.Generator.RunQuoteOpening"
          : (input.mode === "monster" || input.mode === "npc") && input.allowSpellcasting
            ? "SIMPLYSF2E.Generator.RunQuoteSpell"
            : "SIMPLYSF2E.Generator.RunQuote",
        { tokens: runTokenEstimate(input.mode, { spellcasting: input.allowSpellcasting }).toLocaleString() }
      ) + (input.mode === "character" ? "" : ` ${localize("SIMPLYSF2E.Generator.EncounterQuoteWithin", { budget: "60,000" })}`)
    },
    ...rest
  };
  // As _prepareContext() does: derived from the finished context. A fixture
  // may pass briefFold itself to show the form opened by hand.
  context.briefFold = rest.briefFold ?? briefFoldContext(context, { auto: Boolean(rest.briefAuto) });
  delete context.briefAuto;
  return markNextRun(context);
}

/** mapNamed / mapSpells / mapGear row shapes (rows.mjs). */
const named = (name, found = true) => ({ name, found });
const spell = (name, rank, found = true, signature = false) => ({ name, rank, found, signature });
const PC_SPELLS = [spell("Telepathic Bond", 2, true, true), spell("Soothe", 1, false)];
const PC_EQUIPMENT = [named("Tactical Pistol (commercial)"), named("Explorer's Clothing", false)];
const PC_LOOT = [named("Credstick (300 credits)")];

/** Context of buildCreaturePreviewContext() (creature-preview.mjs) for a (possibly adjusted) creature concept. */
function creaturePreview(c, { abilities = [], spells = [], feats = [], equipment = [], loot = [] } = {}) {
  // Reroll slots, as buildCreaturePreviewContext() adds them: every row but narrative abilities.
  const slot = (row, index) => ({ ...row, index, rerollable: !row.narrative });
  abilities = abilities.map((row, index) => ({ ...slot(row, index), swappable: Boolean(row.fromGlossary) }));
  spells = spells.map(slot);
  feats = feats.map(slot);
  const stats = adjustedStats(computeStats(c), c);
  const all = [...spells, ...feats, ...equipment, ...loot];
  const total = all.length + abilities.filter((a) => !a.narrative && !a.moduleBuilt).length;
  const matched = all.filter((i) => i.found).length + abilities.filter((a) => a.fromGlossary).length;
  // Same display object the real buildCreaturePreviewContext() builds.
  const display = {
    perception: signed(stats.perception),
    skills: (stats.skills ?? []).map((skill) => ({ name: skill.name, mod: signed(skill.mod) })),
    saves: { fortitude: signed(stats.saves?.fortitude), reflex: signed(stats.saves?.reflex), will: signed(stats.saves?.will) },
    strikes: (stats.strikes ?? []).map((strike) => ({ ...strike, bonusText: signed(strike.bonus) })),
    spellAttack: signed(stats.spellAttack)
  };
  return {
    concept: c,
    stats,
    display,
    traits: [c.rarity !== "common" ? c.rarity : null, c.size, ...c.traits].filter(Boolean),
    speeds: c.speeds.map((s) => `${s.type} ${s.value} ft.`).join(", "),
    senses: c.senses.map((s) => [s.type, s.acuity, s.range ? `${s.range} ft.` : null].filter(Boolean).join(" ")).join(", "),
    languages: c.languages.join(", "),
    abilities, spells, feats,
    equipment: equipment.map((row) => ({ pinKey: null, ...row })),
    loot: loot.map((row) => ({ pinKey: null, ...row })),
    rerollEquipment: equipment.some((row) => row.pinKey && !row.pinned),
    allLootPinned: false,
    unmatched: unmatchedRows({ spells, feats, equipment, loot }),
    matchSummary: total ? { matched, total, text: localize("SIMPLYSF2E.Preview.MatchSummary", { matched, total }) } : null,
    iwr: {
      immunities: c.immunities.join(", "),
      resistances: c.resistances.map((r) => `${r} ${stats.resistanceValue}`).join(", "),
      weaknesses: c.weaknesses.map((w) => `${w} ${stats.resistanceValue}`).join(", ")
    }
  };
}

const RICH = {
  abilities: [
    { name: "Lattice Surge", fromGlossary: false, glossaryName: null, narrative: false, moduleBuilt: false, description: "The vanguard's blade flares; each creature within 10 feet takes 2d6 force damage (basic Reflex save)." },
    { name: "Shield Wall", fromGlossary: true, glossaryName: "Shield Block", narrative: false, moduleBuilt: false, description: "" },
    { name: "Frost Breath", fromGlossary: false, glossaryName: null, narrative: false, moduleBuilt: true, description: "Frost pours from the vanguard in a 30-foot cone." },
    { name: "Hums With the Lattice", fromGlossary: false, glossaryName: null, narrative: true, moduleBuilt: false, description: "Flavor only: the vanguard is always faintly audible." }
  ],
  spells: [spell("Force Barrage", 1), spell("Mystic Armor", 1, false)],
  feats: [named("Sudden Charge"), named("Lattice Reflex", false)],
  equipment: [
    { ...named("Tactical Plate Armor"), index: 0, pinKey: "armor", pinned: true },
    { ...named("Laser Pistol"), index: 1, pinKey: "pistol", pinned: false },
    named("Plasma Rifle (commercial)", false)
  ],
  loot: [named("Credstick (120 credits)"), { ...named("Spell Gem of Mage Armor (Rank 1)"), index: 1, pinKey: "spell-gem", pinned: false }]
};

/** Multiclass picker shown only with Free Archetype on: None, Let the AI decide, then each supported class. */
const MULTICLASS_SLUGS = ["envoy", "mechanic", "mystic", "operative", "solarian", "soldier", "technomancer", "witchwarper"];
function multiclassPicker(selected) {
  const options = [
    { value: "none", label: localize("SIMPLYSF2E.Generator.MulticlassNone") },
    { value: "ai", label: localize("SIMPLYSF2E.Generator.MulticlassAI") },
    ...MULTICLASS_SLUGS.map((slug) => ({ value: slug, label: cap(slug) }))
  ];
  return { options: options.map((option) => ({ ...option, selected: option.value === selected })) };
}

/** Character preview window; buildPCPreviewContext() (pc-preview.mjs) supplies the feat rows and emptyFeatNotice. */
function characterPreview(id, { feats, emptyFeatNotice = null, multiclass = null, classPaths = [] }) {
  const pcConcept = { name: "Kess Vandrel", level: 3, blurb: "A disgraced envoy who still believes in the mission.", spellcasting: { tradition: "occult" }, backstory: "Kess left the Pact Worlds diplomatic corps after a treaty she negotiated was used as cover for a raid." };
  return {
    id,
    app: "generator",
    context: generatorContext("character", {
      input: { level: 3 }, showEmptyState: false, tokenReport: TOKEN_REPORT,
      pcPreview: {
        concept: pcConcept,
        ancestry: named("Human"), heritage: named("Skilled Heritage Human", false), background: named("Diplomatic Attaché"), class: named("Envoy"), classPaths,
        skillPriorities: [{ name: "Diplomacy" }, { name: "Society" }, { name: "Intimidation" }],
        automaticSkills: false,
        spellcastingNotice: "Spellcasting data for this class is incomplete in the installed system; spells were picked best-effort.",
        signatureSummary: localize("SIMPLYSF2E.Preview.PCSignaturePlan", { selected: 1, total: 2 }),
        feats,
        emptyFeatNotice,
        spells: PC_SPELLS,
        equipment: PC_EQUIPMENT,
        loot: PC_LOOT,
        unmatched: unmatchedRows({ feats, spells: PC_SPELLS, equipment: PC_EQUIPMENT, loot: PC_LOOT }),
        matchSummary: { matched: 7, total: 10, text: localize("SIMPLYSF2E.Preview.MatchSummary", { matched: 7, total: 10 }) },
        multiclass
      }
    })
  };
}

export default [
  {
    id: "generator-saved-encounter-offline", app: "generator",
    open: ['[data-fold="encounter-prep-drafts"]'],
    context: generatorContext("encounter", {
      ...PROVIDER_ATTENTION, encounterDrafts: [{ id: "patrol", name: "Dock Patrol" }]
    })
  },
  ...["monster", "npc", "encounter", "character", "reskin"].map((mode) => ({
    id: `generator-empty-${mode}`,
    app: "generator",
    context: generatorContext(mode, {
      input: { level: mode === "character" ? 3 : 4 },
      ...(mode === "encounter" ? { party: { name: "The Drift Runners", count: 4, size: 4, level: 5 } } : {})
    })
  })),
  {
    id: "generator-empty-encounter-no-party",
    app: "generator",
    open: [".spf-advanced"],
    context: generatorContext("encounter", { input: { level: 4 }, party: null })
  },
  {
    id: "generator-empty-attention",
    app: "generator",
    context: generatorContext("monster", { ...PROVIDER_ATTENTION, sourcesReady: false, sourceMissing: "Spells, Feats" })
  },
  { id: "generator-url-credential-warning", app: "generator", context: generatorContext("monster", { ...PROVIDER_URL_WARNING }) },
  { id: "generator-prompt-error", app: "generator", context: generatorContext("monster", { promptError: true }) },
  { id: "generator-prompt-error-npc", app: "generator", context: generatorContext("npc", { promptError: true }) },
  { id: "generator-prompt-error-character", app: "generator", context: generatorContext("character", { promptError: true }) },
  { id: "generator-jev-off", app: "generator", context: generatorContext("monster", { jevSource: null }) },
  { id: "generator-readiness-open", app: "generator", context: generatorContext("monster", { readinessOpen: true }) },
  { id: "generator-readiness-open-jev-off", app: "generator", context: generatorContext("monster", { readinessOpen: true, jevSource: null }) },
  { id: "generator-jev-key", app: "generator", context: generatorContext("monster", { jevSource: "key" }) },
  { id: "generator-jev-typesafe", app: "generator", context: generatorContext("monster", { jevSource: "typesafe" }) },
  {
    id: "generator-two-connections",
    app: "generator",
    context: generatorContext("monster", {
      canSwitchConnection: true,
      connections: [{ id: "c1", name: "OpenRouter", active: true }, { id: "c2", name: "Home Ollama with a long profile name", active: false }]
    })
  },
  {
    id: "generator-busy-progress",
    app: "generator",
    context: generatorContext("monster", {
      input: { level: 4, prompt: "A mercenary half-fused with a failing warp lattice" },
      busy: true, canCancel: true, showEmptyState: false,
      progress: progressAt(MONSTER_STEPS, 3, { phase: "writing", percent: 46, detail: "Writing… ≈ 640 tokens" })
    })
  },
  {
    id: "generator-busy-no-progress",
    app: "generator",
    context: generatorContext("monster", {
      input: { level: 4, prompt: "A mercenary half-fused with a failing warp lattice" },
      busy: true, canCancel: false, showEmptyState: false,
      progress: progressAt([
        ["art", localize("SIMPLYSF2E.Progress.CreateArt")],
        ["write", localize("SIMPLYSF2E.Progress.CreateActor")],
        ["check", localize("SIMPLYSF2E.Progress.CreateCheck")]
      ], 1, { phase: "local", percent: 40, detail: localize("SIMPLYSF2E.Progress.CreateActor") }),
      preview: creaturePreview(concept({ rarity: "uncommon", specialAbilities: [], resistances: ["fire"], weaknesses: ["cold-iron"] }), RICH)
    })
  },
  {
    id: "generator-busy-draft",
    app: "generator",
    context: generatorContext("monster", {
      input: { level: 4, prompt: "A mercenary half-fused with a failing warp lattice" },
      busy: true, canCancel: true, showEmptyState: false,
      progress: progressAt(MONSTER_STEPS, 1, { phase: "writing", percent: 18, detail: "Writing… ≈ 220 tokens" }),
      draftPreview: { name: "Rift-Scarred Vanguard", blurb: "A mercenary half-fused with a failing warp lattice." }
    })
  },
  {
    id: "generator-busy-encounter",
    app: "generator",
    context: generatorContext("encounter", {
      input: { level: 4, prompt: "A smuggler ring" },
      party: { name: "The Drift Runners", count: 4, size: 4, level: 5 },
      busy: true, canCancel: true, showEmptyState: false,
      progress: (() => {
        const steps = [
          ["design", localize("SIMPLYSF2E.Progress.Design")],
          ["member0", localize("SIMPLYSF2E.Progress.Member", { index: 1, total: 3 })],
          ["member1", localize("SIMPLYSF2E.Progress.Member", { index: 2, total: 3 })],
          ["member2", localize("SIMPLYSF2E.Progress.Member", { index: 3, total: 3 })],
          ["match", localize("SIMPLYSF2E.Progress.Match")]
        ];
        const view = progressAt(steps, 0, { phase: "writing", percent: 22, detail: "Writing… ≈ 180 tokens" });
        view.steps[0].state = "done";
        view.steps[0].elapsed = "0.8s";
        view.steps[1].state = "done";
        view.steps[1].elapsed = "12s";
        view.steps[2].state = "active";
        view.steps[2].elapsed = "4.2s";
        view.steps[3].state = "active";
        view.steps[3].elapsed = "4.2s";
        view.encounterStatus = localize("SIMPLYSF2E.Progress.EncounterBuild", { done: 1, building: 2, total: 3 });
        return view;
      })()
    })
  },
  {
    id: "generator-testing-connection",
    app: "generator",
    context: generatorContext("monster", {
      providerTestStatus: localize("SIMPLYSF2E.ProviderSetup.Testing")
    })
  },
  {
    id: "generator-error",
    app: "generator",
    context: generatorContext("monster", {
      input: { prompt: "A very long prompt that failed" },
      error: "The provider returned HTTP 429: rate limit reached for model anthropic/claude-sonnet-5. Try again in a moment.",
      canReportBug: true,
      showEmptyState: false
    })
  },
  ...[
    ["generator-monster-preview", TOKEN_REPORT, "Last run: 2,716 tokens"],
    ["generator-monster-preview-cost", TOKEN_REPORT_COST, "Last run: 2,716 tokens · $0.0042"],
    ["generator-monster-preview-cost-partial", TOKEN_REPORT_PARTIAL, "Last run: 2,716 tokens · ≥ $0.0042"],
    ["generator-monster-preview-tokens-open", TOKEN_REPORT_PARTIAL, "Last run: 2,716 tokens · ≥ $0.0042", [".spf-token-report"]]
  ].map(([id, tokenReport, lastRunCost, open]) => {
    const c = concept({ rarity: "uncommon", specialAbilities: [], resistances: ["fire"], weaknesses: ["cold-iron"] });
    return {
      id,
      app: "generator",
      ...(open ? { open } : {}),
      context: generatorContext("monster", {
        // A long description, so the folded brief shows its one-line cut.
        input: { level: 4, prompt: "A mercenary half-fused with a failing warp lattice, hired by smugglers who no longer trust it" }, showEmptyState: false, tokenReport,
        lastRunCost,
        preview: creaturePreview({ ...c, spellcasting: { tradition: "arcane", dcScale: "moderate", attackScale: "moderate" } }, RICH)
      })
    };
  }),
  ...(() => {
    // Console layout: the GM opened the folded brief over a preview (the
    // handle reads "Hide form"), and a later run starts with the brief still
    // folded (the form does not jump open around the progress card).
    const c = concept({ rarity: "uncommon", specialAbilities: [], resistances: ["fire"], weaknesses: ["cold-iron"] });
    const input = { level: 4, prompt: "A mercenary half-fused with a failing warp lattice" };
    return [
      {
        id: "generator-brief-opened",
        app: "generator",
        context: generatorContext("monster", {
          input, showEmptyState: false, lastRunCost: "Last run: 2,716 tokens",
          tokenReport: TOKEN_REPORT,
          preview: creaturePreview(c, RICH),
          briefFold: { foldable: true, collapsed: false, hasResult: true }
        })
      },
      {
        id: "generator-busy-brief-folded",
        app: "generator",
        context: generatorContext("monster", {
          input, busy: true, canCancel: true, showEmptyState: false, briefAuto: true,
          progress: progressAt(MONSTER_STEPS, 1, { phase: "writing", percent: 12, detail: "Writing… ≈ 160 tokens" })
        })
      }
    ];
  })(),
  (() => {
    // Level -1, terrible scales, Weak adjustment: Perception, saves and skills go
    // negative, which is what the "+-1" bug shows. The strike bonus cannot: the
    // lowest cited attack bonus at level -1 is +4, so Weak gives +2.
    const c = concept({
      name: "Weak Scrap Drone With A Deliberately Overlong Name For Wrapping Checks",
      level: -1,
      acScale: "low", hpScale: "low", perceptionScale: "terrible",
      saveScales: { fortitude: "terrible", reflex: "terrible", will: "terrible" },
      skills: [{ name: "Stealth", scale: "low" }],
      strikes: [{ name: "Cutting Claw", type: "melee", attackScale: "low", damageScale: "low", damageType: "slashing", traits: [] }],
      traits: ["construct"], languages: [], senses: [], size: "tiny"
    }, { level: -1 });
    return {
      id: "generator-npc-negative",
      app: "generator",
      context: generatorContext("npc", {
        input: { level: -1, adjustment: "weak" }, showEmptyState: false,
        preview: creaturePreview({ ...c, adjustment: "weak" })
      })
    };
  })(),
  ...(() => {
    const mk = (over, level) => concept(over, { level });
    const members = [
      { count: 1, role: "boss", concept: mk({ name: "Warden Ixtl, Keeper of the Seventh Lattice", level: 6, spellcasting: { tradition: "arcane", dcScale: "high", attackScale: "high" }, strikes: [{ name: "Gravity Maul", type: "melee", attackScale: "high", damageScale: "high", damageType: "bludgeoning", traits: [] }] }, 6), blurb: "A rift warden." },
      { count: 5, role: "minion", concept: mk({ name: "Weak Scrap Drone", level: -1, adjustment: "weak", perceptionScale: "terrible", saveScales: { fortitude: "terrible", reflex: "terrible", will: "terrible" }, strikes: [{ name: "Claw", type: "melee", attackScale: "low", damageScale: "low", damageType: "slashing", traits: [] }] }, -1), blurb: "Scrap with opinions." },
      { count: 0, role: "minion", concept: mk({ name: "Skipped Medic", level: 3 }, 3), blurb: "" }
    ];
    const rows = members.map((member, index) => {
      const stats = adjustedStats(computeStats(member.concept), member.concept);
      const strike = stats.strikes[0];
      return {
        index, count: member.count, skipped: member.count === 0,
        maxCount: member.count === 8, elite: false, weak: member.concept.adjustment === "weak", xpEach: creatureXP(stats.level, 4),
        role: `SIMPLYSF2E.Role.${cap(member.role)}`,
        name: member.concept.name, level: stats.level, blurb: member.blurb,
        // Contract (docs/ui-contract.md, item 9): buildEncounterPreviewContext() (encounter-preview.mjs)
        // returns raw display values; the template adds the labels.
        stats: {
          ac: stats.ac, hp: stats.hp, perception: signed(stats.perception),
          fort: signed(stats.saves.fortitude), ref: signed(stats.saves.reflex), will: signed(stats.saves.will),
          strike: strike ? { name: strike.name, bonus: signed(strike.bonus), damage: strike.damage } : null,
          spellDC: stats.spellDC ?? null
        }
      };
    });
    const preview = (id, rowList, allSkipped) => {
      const spent = rowList.reduce((sum, row) => sum + row.count * row.xpEach, 0);
      return {
        id,
        app: "generator",
        context: generatorContext("encounter", {
          input: { level: 4 }, showEmptyState: false, tokenReport: TOKEN_REPORT,
          canSaveEncounterDraft: !allSkipped,
          encounterDrafts: [{ id: "patrol", name: "Dock Patrol" }],
          encounterPreview: {
            name: "Ambush at the Failing Lattice", budget: "120", spent: String(spent), overBudget: spent > 120, allSkipped,
            threat: `SIMPLYSF2E.Threat.${encounterThreat(spent, 4)}`,
            treasureBudget: "2,800", treasureSpent: allSkipped ? "0" : "1,200", treasureOverBudget: false, members: rowList
          }
        })
      };
    };
    return [
      preview("generator-encounter-preview", rows, false),
      // Every member skipped: Create All is disabled (T-BUG-GEN, docs/ui-contract.md).
      preview("generator-encounter-all-skipped", rows.map((r) => ({ ...r, count: 0, skipped: true })), true)
    ];
  })(),
  // Character preview. Feat rows and the empty-slot notice follow pcFeatRows() (rows.mjs) and
  // the emptyFeatNotice build in buildPCPreviewContext() (pc-preview.mjs): a found feat has no empty
  // flag set; an empty slot is { found: false, empty: true } and the notice lists it.
  characterPreview("generator-character-preview", {
    feats: [{ ...named("Nimble Dodge"), empty: false }, { ...named("Hobnobber", false), empty: false }],
    classPaths: [{ name: "Sharpshooter" }]
  }),
  characterPreview("generator-character-multiclass-preview", {
    feats: [{ ...named("Mystic Dedication"), empty: false }, { ...named("Nimble Dodge"), empty: false }],
    multiclass: { name: "Mystic", dedication: "Mystic Dedication" }
  }),
  characterPreview("generator-character-multiclass-unplaced", {
    feats: [{ ...named("Nimble Dodge"), empty: false }],
    multiclass: { name: "Mystic", dedication: null }
  }),
  {
    id: "generator-character-empty-free-archetype",
    app: "generator",
    open: [".spf-advanced"],
    context: generatorContext("character", {
      input: { level: 3, multiclass: "ai" },
      multiclassPicker: multiclassPicker("ai")
    })
  },
  characterPreview("generator-character-empty-slot", {
    feats: [{ ...named("Nimble Dodge"), empty: false }, { name: "general 3", found: false, empty: true }],
    emptyFeatNotice: localize("SIMPLYSF2E.PC.EmptyFeatSlots", { count: 1, slots: "general 3" })
  }),
  {
    id: "generator-character-review",
    app: "generator",
    context: generatorContext("character", {
      input: { level: 3 }, showEmptyState: false,
      // Contract (docs/ui-contract.md, item 1): skills.warnings and
      // skills.loadoutWarnings are {title, detail} pairs; actionCount totals
      // every row of the "To review" list.
      characterReview: {
        actorId: "a1", actorName: "Kess Vandrel", incomplete: true, actionCount: 5,
        choices: [
          { itemName: "Skilled Heritage", prompt: "PF2E.UI.RuleElements.ChoiceSet.Prompt" },
          { itemName: "Operative's Specialization", prompt: "PF2E.UI.RuleElements.ChoiceSet.Prompt" }
        ],
        skills: {
          rows: [{ name: "Diplomacy", rank: "Expert" }, { name: "Society", rank: "Trained" }, { name: "Stealth", rank: "Trained" }, { name: "Computers", rank: "Trained" }],
          automatic: false, budget: localize("SIMPLYSF2E.Skills.Budget", { spent: 5, total: 6 }),
          warnings: [{ title: localize("SIMPLYSF2E.Skills.UnspentTrainingTitle", { count: 1 }), detail: localize("SIMPLYSF2E.Skills.UnspentTraining", { count: 1 }) }],
          loadoutWarnings: [{ title: localize("SIMPLYSF2E.Loadout.UntrainedWeaponTitle"), detail: localize("SIMPLYSF2E.Loadout.UntrainedWeapon") }]
        }
      }
    })
  },
  {
    id: "generator-character-review-open",
    open: [".spf-review-action"],
    app: "generator",
    context: generatorContext("character", {
      input: { level: 3 }, showEmptyState: false,
      // Contract (docs/ui-contract.md, item 1): skills.warnings and
      // skills.loadoutWarnings are {title, detail} pairs; actionCount totals
      // every row of the "To review" list.
      characterReview: {
        actorId: "a1", actorName: "Kess Vandrel", incomplete: true, actionCount: 5,
        choices: [
          { itemName: "Skilled Heritage", prompt: "PF2E.UI.RuleElements.ChoiceSet.Prompt" },
          { itemName: "Operative's Specialization", prompt: "PF2E.UI.RuleElements.ChoiceSet.Prompt" }
        ],
        skills: {
          rows: [{ name: "Diplomacy", rank: "Expert" }, { name: "Society", rank: "Trained" }, { name: "Stealth", rank: "Trained" }, { name: "Computers", rank: "Trained" }],
          automatic: false, budget: localize("SIMPLYSF2E.Skills.Budget", { spent: 5, total: 6 }),
          warnings: [{ title: localize("SIMPLYSF2E.Skills.UnspentTrainingTitle", { count: 1 }), detail: localize("SIMPLYSF2E.Skills.UnspentTraining", { count: 1 }) }],
          loadoutWarnings: [{ title: localize("SIMPLYSF2E.Loadout.UntrainedWeaponTitle"), detail: localize("SIMPLYSF2E.Loadout.UntrainedWeapon") }]
        }
      }
    })
  },
  {
    id: "generator-character-review-clean",
    app: "generator",
    context: generatorContext("character", {
      input: { level: 3 }, showEmptyState: false,
      characterReview: {
        actorId: "a1", actorName: "Kess Vandrel", incomplete: false, actionCount: 0, choices: [],
        skills: {
          rows: [{ name: "Diplomacy", rank: "Expert" }, { name: "Society", rank: "Trained" }],
          automatic: true, budget: null, warnings: [], loadoutWarnings: []
        }
      }
    })
  },
  {
    id: "generator-recent-empty",
    app: "generator",
    context: generatorContext("character", { input: { level: 3 }, recent: RECENT })
  },
  {
    id: "generator-run-comparison",
    app: "generator",
    context: generatorContext("npc", {
      runHistory: {
        runs: RUNS,
        comparison: {
          left: RUNS[1], right: RUNS[0], samePrompt: true,
          groups: [{
            label: "SIMPLYSF2E.Preview.Equipment",
            left: [{ name: "Laser Pistol", quantity: 1, rankText: null, changed: true }],
            right: [{ name: "Tactical Plate Armor", quantity: 1, rankText: null, changed: true }]
          }, {
            label: "SIMPLYSF2E.Preview.Spells",
            left: [{ name: "Force Barrage", quantity: 1, rankText: "Rank 1", changed: false }],
            right: [{ name: "Force Barrage", quantity: 1, rankText: "Rank 1", changed: false }]
          }]
        }
      }
    })
  },
  (() => {
    const c = concept({ specialAbilities: [] });
    return {
      id: "generator-monster-spell-repair",
      app: "generator",
      context: generatorContext("monster", {
        input: { level: 4 }, showEmptyState: false, tokenReport: TOKEN_REPORT,
        creatureBlockers: "Mystic Armor, Unmatched Void Spark",
        preview: creaturePreview({ ...c, spellcasting: { tradition: "arcane", dcScale: "moderate", attackScale: "moderate" } }, {
          ...RICH,
          spells: [...RICH.spells, spell("Unmatched Void Spark", 0, false)],
          feats: []
        })
      })
    };
  })(),
  (() => {
    const c = concept({ specialAbilities: [] });
    return {
      id: "generator-recent-preview",
      app: "generator",
      context: generatorContext("monster", {
        input: { level: 4 }, showEmptyState: false, tokenReport: TOKEN_REPORT,
        preview: creaturePreview(c, RICH), recent: RECENT.slice(0, 2),
        canSaveMonsterDraft: true, monsterDrafts: [{ id: 'test-draft', name: 'Dockside ambush' }]
      })
    };
  })(),
  {
    id: "generator-created",
    app: "generator",
    context: generatorContext("monster", {
      showEmptyState: false, tokenReport: TOKEN_REPORT,
      created: {
        placed: false,
        inFolder: false,
        name: "Rift-Scarred Vanguard", actorId: "x1", count: 1, placementIds: ["x1"],
        grounding: { total: 9, rows: [{ text: "6 from the compendium" }, { text: "2 built by the module" }, { text: "1 narrative only" }] },
        statCheck: statCheck([["Rift-Scarred Vanguard", concept({ level: 4 })]])
      }
    })
  },
  {
    id: "generator-created-stat-problems",
    app: "generator",
    context: generatorContext("encounter", {
      showEmptyState: false, tokenReport: TOKEN_REPORT,
      created: {
        placed: false,
        inFolder: true,
        name: "Ambush at the Failing Lattice", actorId: "x1", count: 3, placementIds: ["x1", "x2", "x3"],
        grounding: { total: 18, rows: [{ text: "15 from the compendium" }, { text: "3 built by the module" }] },
        statCheck: (() => {
          const boss = concept({ level: 6 });
          const bossStats = expectedSheetStats(boss);
          return statCheck([
            ["Lattice Warden", boss, { ac: bossStats.ac + 2, strikes: [] }],
            ["Drift Scavenger 1", concept({ level: 3 })],
            ["Drift Scavenger 2", concept({ level: 3 })]
          ]);
        })()
      }
    })
  },
  {
    id: "generator-created-stat-failed",
    app: "generator",
    context: generatorContext("monster", {
      showEmptyState: false, tokenReport: null,
      created: {
        placed: false, placementIds: [],
        inFolder: false, name: "Rift-Scarred Vanguard", actorId: "x1", count: 1,
        grounding: { total: 0, rows: [] },
        statCheck: { creatures: [], problems: 0, total: 0, failed: localize("SIMPLYSF2E.StatCheck.Failed") }
      }
    })
  },
  {
    id: "generator-reskin-empty",
    app: "generator",
    context: generatorContext("reskin", {})
  },
  (() => {
    const source = { uuid: "Actor.abc", name: "Kasatha Warlord of the Seventh Lattice Remnant", img: "", level: 8 };
    return {
      id: "generator-reskin-dropped",
      app: "generator",
      context: generatorContext("reskin", {
        input: { prompt: "Make it a smuggler captain of a derelict freighter" }, reskinSource: source,
        reskinRelevel: { from: 8, level: 8, min: -1, max: 24, changed: false, hasRows: false, rows: [], strikes: [], abilities: [] }
      })
    };
  })(),
  (() => {
    // Real GM Core values for these scales at levels 8 and 12 (tables.mjs).
    const source = { uuid: "Actor.abc", name: "Kasatha Warlord", img: "", level: 8 };
    return {
      id: "generator-reskin-relevel",
      app: "generator",
      context: generatorContext("reskin", {
        input: { prompt: "Make it a smuggler captain of a derelict freighter" }, reskinSource: source,
        reskinRelevel: {
          from: 8, level: 12, min: -1, max: 24, changed: true,
          // Contract (docs/ui-contract.md, item 7): strike attack/damage rows
          // leave `rows` and are grouped per Strike in `strikes`.
          hasRows: true,
          rows: [
            { label: "AC", scale: "High", from: 27, to: 33 },
            { label: "Max HP", scale: "Moderate", from: 135, to: 215 },
            { label: "Perception", scale: "Moderate", from: 16, to: 22 },
            { label: "Fortitude", scale: "High", from: 19, to: 25 }
          ],
          strikes: [
            { name: "Halberd of the Seventh Lattice Remnant", attack: { scale: "High", from: 20, to: 26 }, damage: { scale: "High", from: "2d10+11", to: "3d10+14" } },
            { name: "Rail Pistol", attack: { scale: "Moderate", from: 17, to: 22 }, damage: { scale: "Moderate", from: "2d8+5", to: "2d12+12" } },
            { name: "Tail", attack: null, damage: { scale: "Low", from: "1d6+4", to: "2d6+6" } }
          ],
          abilities: [
            { kept: false, label: "Frost Breath rebuilt for level 12" },
            { kept: false, label: "Constrict rebuilt for level 12" },
            { kept: true, label: "Swallow Whole kept at the old level: size tiny has no smaller size" }
          ]
        }
      })
    };
  })(),
  (() => {
    // Real GM Core values for these scales at levels 8 and 12 (tables.mjs).
    const source = { uuid: "Actor.abc", name: "Kasatha Warlord", img: "", level: 8 };
    return {
      id: "generator-reskin-relevel-open",
      open: [".spf-relevel-unchanged"],
      app: "generator",
      context: generatorContext("reskin", {
        input: { prompt: "Make it a smuggler captain of a derelict freighter" }, reskinSource: source,
        reskinRelevel: {
          from: 8, level: 12, min: -1, max: 24, changed: true,
          // Contract (docs/ui-contract.md, item 7): strike attack/damage rows
          // leave `rows` and are grouped per Strike in `strikes`.
          hasRows: true,
          rows: [
            { label: "AC", scale: "High", from: 27, to: 33 },
            { label: "Max HP", scale: "Moderate", from: 135, to: 215 },
            { label: "Perception", scale: "Moderate", from: 16, to: 22 },
            { label: "Fortitude", scale: "High", from: 19, to: 25 }
          ],
          strikes: [
            { name: "Halberd of the Seventh Lattice Remnant", attack: { scale: "High", from: 20, to: 26 }, damage: { scale: "High", from: "2d10+11", to: "3d10+14" } },
            { name: "Rail Pistol", attack: { scale: "Moderate", from: 17, to: 22 }, damage: { scale: "Moderate", from: "2d8+5", to: "2d12+12" } },
            { name: "Tail", attack: null, damage: { scale: "Low", from: "1d6+4", to: "2d6+6" } }
          ],
          abilities: [
            { kept: false, label: "Frost Breath rebuilt for level 12" },
            { kept: false, label: "Constrict rebuilt for level 12" },
            { kept: true, label: "Swallow Whole kept at the old level: size tiny has no smaller size" }
          ]
        }
      })
    };
  })(),
  (() => {
    const source = { uuid: "Actor.abc", name: "Kasatha Warlord", img: "", level: 8 };
    return {
      id: "generator-reskin-preview",
      app: "generator",
      context: generatorContext("reskin", {
        reskinSource: source, showEmptyState: false, tokenReport: TOKEN_REPORT,
        reskinRelevel: { from: 8, level: 8, min: -1, max: 24, changed: false, hasRows: false, rows: [], strikes: [], abilities: [] },
        reskinPreview: {
          name: "Captain Voss of the Derelict", level: 8, releveled: false, sourceName: "Kasatha Warlord",
          blurb: "A smuggler captain who holds a dead freighter together by reputation.",
          readAloud: "The airlock groans open. Behind it, a four-armed woman in a salvaged flight coat is already smiling.",
          paragraphs: ["Voss never fires first. She talks until the other side blinks.", "Her crew would die for her, mostly because they owe her money."],
          recallKnowledge: "DC 22 Society: Voss has outrun three blockades and sold the maps afterward.",
          renames: [{ from: "Warlord's Banner", name: "Captain's Pennant" }, { from: "Halberd", name: "Boarding Hook" }]
        }
      })
    };
  })()
];
