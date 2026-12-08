import { parseCoins } from "./currency.mjs";
import { slugify } from "./text.mjs";

const refKey = (ref) => ref?.packId && ref?._id ? `${ref.packId}:${ref._id}` : null;

/** Pins belong to a resolved item in one preview, including the rank of a spell gem. */
export function gearPinKey(category, row) {
  const source = refKey(row?.entry);
  return source && !parseCoins(row.name) ? `${category}:${source}:${row.scroll?.rank ?? ""}` : null;
}

export function editableGearIndices(category, rows, pins) {
  return rows.flatMap((row, index) => {
    const key = gearPinKey(category, row);
    return key && !pins.has(key) ? [index] : [];
  });
}

/** Keep replacements distinct from all current gear, as well as other replacements. */
export function differentGear(candidates, existing) {
  const usedNames = new Set(existing.map((row) => slugify(row.name)));
  const usedRefs = new Set(existing.map((row) => refKey(row.entry)).filter(Boolean));
  return candidates.filter((candidate) => {
    const source = refKey(candidate.ref ?? candidate.entry);
    const name = slugify(candidate.name);
    if (!source || !name || parseCoins(candidate.name) || usedNames.has(name) || usedRefs.has(source)) return false;
    usedNames.add(name);
    usedRefs.add(source);
    return true;
  });
}

/** Results with fewer replacements leave the remaining slots alone. */
export function replaceGear(rows, indices, replacements) {
  const next = [...rows];
  replacements.slice(0, indices.length).forEach((row, i) => { next[indices[i]] = row; });
  return next;
}

export function gearDraft(rows) {
  return rows.map(({ name, quantity, value, entry, scroll }) => ({
    name, quantity, value, ...(scroll ? { scrollCandidate: entry } : { candidate: entry })
  }));
}
