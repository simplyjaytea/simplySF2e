import { RECENT_LIMIT, findRecent, rememberRecent } from "./recent-generations.mjs";

/** Keep the newest five successful runs of each mode for this page session. */
export function rememberRun(history, entry, replayOf = null) {
  const previous = history[entry.mode];
  const group = rememberRecent(previous, entry, RECENT_LIMIT);
  const original = findRecent(previous, replayOf);
  // Keep the baseline of a replay even when it was about to age out.
  if (original && !findRecent(group, original.id)) group[group.length - 1] = original;
  return { ...history, [entry.mode]: group };
}

export function selectComparison(ids, id) {
  return ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id].slice(-2);
}

export function comparisonPair(runs, ids) {
  return ids.map((id) => findRecent(runs, id)).filter(Boolean);
}

const row = (name, quantity, rank) => ({ name, quantity: quantity ?? 1, rank: rank ?? null });

/** Capture strings and scalars so editing a preview cannot rewrite a completed run. */
export function snapshotPicks(state, mode) {
  if (mode === "reskin") {
    return { Renames: (state.reskinFlavor?.renames ?? []).map(({ from, name }) => row(`${from} → ${name}`)) };
  }
  const members = mode === "encounter" ? state.encounter?.members ?? []
    : [{ concept: state.pcConcept ?? state.concept, resolved: state.pcResolved ?? state.resolved }];
  const picks = { Roster: [], Identity: [], Abilities: [], Spells: [], Feats: [], Equipment: [], Loot: [] };
  for (const { concept, resolved, count } of members) {
    if (!concept || !resolved) continue;
    const prefix = mode === "encounter" ? `${concept.name}: ` : "";
    if (prefix) picks.Roster.push(row(concept.name, count));
    if (mode === "character") {
      picks.Identity.push(...[concept.ancestry, concept.heritage, concept.background, concept.class, concept.multiclass]
        .filter(Boolean).map((name) => row(name)));
    }
    picks.Abilities.push(...(resolved.abilities ?? []).filter((pick) => pick.ability?.name).map((pick) => row(prefix + pick.ability.name)));
    picks.Spells.push(...[...(resolved.spells ?? []), ...(resolved.focusSpells ?? [])]
      .filter((pick) => pick.entry && (pick.spell?.name || pick.name))
      .map((pick) => row(prefix + (pick.spell?.name ?? pick.name), 1, pick.spell?.rank)));
    picks.Feats.push(...(resolved.feats ?? []).filter((pick) => pick.entry && pick.name).map((pick) => row(prefix + pick.name)));
    for (const [category, key] of [["equipment", "Equipment"], ["loot", "Loot"]]) {
      picks[key].push(...(resolved[category] ?? []).filter((pick) => pick.entry && pick.name)
        .map((pick) => row(prefix + pick.name, pick.quantity, pick.scroll?.rank)));
    }
  }
  return picks;
}

const pickKey = ({ name, quantity, rank }) => JSON.stringify([name, quantity, rank]);

/** Highlight extra occurrences too, for example one extra copy of a spell. */
export function highlightDifferences(picks, against) {
  const counts = new Map();
  for (const other of against) {
    const key = pickKey(other);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return picks.map((pick) => {
    const key = pickKey(pick);
    const count = counts.get(key) ?? 0;
    if (count > 0) counts.set(key, count - 1);
    return { ...pick, changed: count === 0 };
  });
}
