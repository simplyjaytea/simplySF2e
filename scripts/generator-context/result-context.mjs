// The completion counts shown in the "created" panel and the recent-previews list.
// Moved out of generator-app.mjs unchanged (T-P4): pure functions of their inputs.
import { completionSummary } from "../completion.mjs";
import { comparisonPair, highlightDifferences } from "../run-history.mjs";

/** Localized, count-only view of a validated completion manifest. */
export function completionContext(manifests) {
  const summary = completionSummary(manifests);
  const rows = [
    ["compendium", "SIMPLYSF2E.Generator.CompletionCompendium"],
    ["native", "SIMPLYSF2E.Generator.CompletionNative"],
    ["moduleBuilt", "SIMPLYSF2E.Generator.CompletionModuleBuilt"],
    ["customNarrative", "SIMPLYSF2E.Generator.CompletionCustomNarrative"],
    ["skipped", "SIMPLYSF2E.Generator.CompletionSkipped"],
    ["empty", "SIMPLYSF2E.Generator.CompletionEmpty"]
  ].filter(([key]) => summary[key] > 0).map(([key, label]) => ({
    text: game.i18n.format(label, { count: summary[key] })
  }));
  return { total: summary.total, rows };
}

/** One row per remembered preview, newest first. */
export function buildRecentContext(recent) {
  if (!recent.length) return null;
  const icons = {
    monster: "fa-dna", npc: "fa-id-badge", encounter: "fa-crosshairs",
    character: "fa-user-astronaut", reskin: "fa-masks-theater"
  };
  const modeKeys = { monster: "Monster", npc: "Npc", encounter: "Encounter", character: "Character", reskin: "Reskin" };
  return recent.map((entry) => {
    const mode = game.i18n.localize(`SIMPLYSF2E.Mode.${modeKeys[entry.mode]}`);
    const time = new Date(entry.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    return {
      id: entry.id,
      mode: entry.mode,
      icon: icons[entry.mode],
      name: entry.name || game.i18n.localize("SIMPLYSF2E.Recent.Unnamed"),
      detail: Number.isFinite(entry.level)
        ? game.i18n.format("SIMPLYSF2E.Recent.Detail", { mode, level: entry.level, time })
        : game.i18n.format("SIMPLYSF2E.Recent.DetailNoLevel", { mode, time })
    };
  });
}

export function buildRunHistoryContext(runs, compareIds) {
  if (!runs?.length) return null;
  const describe = (entry) => ({
    id: entry.id,
    name: entry.name || game.i18n.localize("SIMPLYSF2E.Recent.Unnamed"),
    model: entry.connection && entry.connection !== entry.model ? `${entry.model} · ${entry.connection}` : entry.model,
    elapsed: game.i18n.format("SIMPLYSF2E.RunHistory.Elapsed", {
      seconds: (entry.elapsedMs / 1000).toLocaleString([], { maximumFractionDigits: 1 })
    }),
    tokens: entry.tokens,
    cost: entry.cost,
    prompt: entry.recipe.input.prompt,
    compareSelected: compareIds.includes(entry.id)
  });
  const pair = comparisonPair(runs, compareIds);
  let comparison = null;
  if (pair.length === 2) {
    const [a, b] = pair;
    const labels = {
      Roster: "SIMPLYSF2E.RunHistory.Roster", Identity: "SIMPLYSF2E.RunHistory.Identity", Renames: "SIMPLYSF2E.RunHistory.Renames",
      Abilities: "SIMPLYSF2E.Preview.Abilities", Spells: "SIMPLYSF2E.Preview.Spells", Feats: "SIMPLYSF2E.Preview.Feats",
      Equipment: "SIMPLYSF2E.Preview.Equipment", Loot: "SIMPLYSF2E.Preview.Loot"
    };
    const display = (picks, against) => highlightDifferences(picks, against).map((pick) => ({
      ...pick,
      rankText: pick.rank === 0 ? game.i18n.localize("SIMPLYSF2E.RunHistory.Cantrip")
        : pick.rank !== null ? game.i18n.format("SIMPLYSF2E.RunHistory.Rank", { rank: pick.rank }) : null
    }));
    const groups = Object.entries(labels).flatMap(([key, label]) => {
      const left = a.picks[key] ?? [];
      const right = b.picks[key] ?? [];
      return left.length || right.length
        ? [{ label, left: display(left, right), right: display(right, left) }] : [];
    });
    comparison = { left: describe(a), right: describe(b), samePrompt: a.recipe.input.prompt === b.recipe.input.prompt, groups };
  }
  return { runs: runs.map(describe), comparison };
}
