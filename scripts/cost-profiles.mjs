/**
 * Cost profiles: Cheap, Standard and Quality on one connection.
 * Each stores a model, a run token budget and an encounter build width.
 * Pure (no Foundry globals). settings.mjs stores them on the connection bank.
 *
 * Token estimate: the 2026-11-14 bench measured a three-creature encounter at
 * 15,481 tokens after the compact-prompt pass. Compose runs one design call
 * plus one creature pipeline per role group (copies of a group are not a
 * second pipeline): 1,500 + 4,660 per group is 15,480 for three groups.
 */

export const COST_PROFILE_IDS = Object.freeze(["cheap", "standard", "quality"]);

export const COST_PROFILE_LABEL_KEYS = Object.freeze({
  cheap: "SIMPLYSF2E.CostProfile.cheap",
  standard: "SIMPLYSF2E.CostProfile.standard",
  quality: "SIMPLYSF2E.CostProfile.quality"
});

export const ENCOUNTER_DESIGN_TOKENS = 1500;
export const ENCOUNTER_MEMBER_TOKENS = 4660;
/** D6: ask before an encounter of more than this many creatures. */
export const ENCOUNTER_CONFIRM_ABOVE = 4;

/** A whole number of 0 or more, or `fallback` when the value is unusable. 0 means no token limit. */
export function normalizeBudget(value, fallback) {
  if (value == null || value === "") return fallback;
  const n = typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.floor(n);
}

/** 1, 2 or 3, or `fallback` when the value is unusable. */
export function normalizeConcurrency(value, fallback) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < 1 || n > 3) return fallback;
  return n;
}

/**
 * Profiles for a connection that has none yet. Standard keeps the world's
 * current run budget. Quality is at least 120,000 unless that budget is 0
 * (limit off), in which case Quality stays off too. A local server stores
 * width 1; a remote server stores 3 for Standard and Quality. Cheap is
 * 20,000 tokens and width 1. Every profile starts on `model`.
 */
export function defaultCostProfiles(model, { local = false, standardBudget = 60000 } = {}) {
  const m = String(model ?? "").trim();
  const standard = normalizeBudget(standardBudget, 60000);
  const width = local ? 1 : 3;
  return {
    active: "standard",
    cheap: { model: m, tokenBudget: 20000, concurrency: 1 },
    standard: { model: m, tokenBudget: standard, concurrency: width },
    quality: {
      model: m,
      tokenBudget: standard === 0 ? 0 : Math.max(standard, 120000),
      concurrency: width
    }
  };
}

/** Fill missing or invalid profile fields from the defaults. An explicit empty model stays empty. */
export function normalizeCostProfiles(raw, model, options = {}) {
  const defaults = defaultCostProfiles(model, options);
  if (!raw || typeof raw !== "object") return defaults;
  const active = COST_PROFILE_IDS.includes(raw.active) ? raw.active : "standard";
  const profiles = { active };
  for (const id of COST_PROFILE_IDS) {
    const row = raw[id];
    const base = defaults[id];
    const hasRow = row && typeof row === "object";
    profiles[id] = {
      model: hasRow && "model" in row ? String(row.model ?? "").trim() : base.model,
      tokenBudget: normalizeBudget(hasRow ? row.tokenBudget : undefined, base.tokenBudget),
      concurrency: normalizeConcurrency(hasRow ? row.concurrency : undefined, base.concurrency)
    };
  }
  return profiles;
}

/** Stable comparison key for the unsaved-edit check. */
export function costProfilesKey(profiles, model = "", options = {}) {
  const normalized = normalizeCostProfiles(profiles, model, options);
  return JSON.stringify({
    active: normalized.active,
    cheap: normalized.cheap,
    standard: normalized.standard,
    quality: normalized.quality
  });
}

/** The profile a run uses. */
export function activeCostProfile(profiles) {
  const normalized = normalizeCostProfiles(profiles, "");
  const id = normalized.active;
  return { id, ...normalized[id] };
}

/**
 * Read the Provider Setup rows. Returns `{ profiles }` or `{ error, id }`.
 * `error` is "active", "budget" or "concurrency".
 */
export function profilesFromForm(form) {
  const active = COST_PROFILE_IDS.includes(form?.active) ? form.active : null;
  if (!active) return { error: "active" };
  const profiles = { active };
  for (const id of COST_PROFILE_IDS) {
    const row = form[id] ?? {};
    const text = String(row.tokenBudget ?? "").trim();
    if (!/^\d+$/.test(text)) return { error: "budget", id };
    const concurrency = normalizeConcurrency(row.concurrency, null);
    if (concurrency == null) return { error: "concurrency", id };
    profiles[id] = {
      model: String(row.model ?? "").trim(),
      tokenBudget: Number(text),
      concurrency
    };
  }
  return { profiles };
}

/** Creatures on the table, and role groups the pipeline actually builds. */
export function encounterSize(composition) {
  const members = Array.isArray(composition?.members) ? composition.members : [];
  const creatures = members.reduce((sum, member) => sum + Math.max(0, Math.floor(Number(member?.count) || 0)), 0);
  return { groups: members.length, creatures };
}

export function encounterTokenEstimate(groupCount) {
  const groups = Math.max(0, Math.floor(Number(groupCount) || 0));
  return ENCOUNTER_DESIGN_TOKENS + ENCOUNTER_MEMBER_TOKENS * groups;
}

export function encounterConfirmNeeded(creatureCount) {
  return Math.floor(Number(creatureCount) || 0) > ENCOUNTER_CONFIRM_ABOVE;
}

/**
 * Numbers for the encounter form's pre-run line. `amount` is the estimate
 * priced entirely at the higher manual rate, or null when no rate is set.
 * A local server reports width 1.
 */
/**
 * Rough full-run totals from the token bench (2026-11-14 and 2026-12-08).
 * A beast is about 3,900. A caster NPC is about 8,900. Shop, Treasure and
 * Item Forge are one concept plus one catalog, about 1,300 to 1,400.
 * A character's measured figure is only the first three requests (about
 * 4,800); feats and spells are extra, so callers must say so.
 * Reskin is one flavor request and is always quoted as a beast, which is
 * high. Spellcasting does not add a spell-selection call on that path.
 */
export function runTokenEstimate(kind, { spellcasting = false } = {}) {
  switch (kind) {
    case "reskin":
      return 3900;
    case "monster":
    case "npc":
      return spellcasting ? 8900 : 3900;
    case "character":
      return 4800;
    case "shop":
      return 1400;
    case "treasure":
      return 1300;
    case "forge":
      return 1400;
    default:
      return null;
  }
}

export function encounterRunQuote({ creatures = 0, groups = 0, tokenBudget = 0, concurrency = 3, local = false, prices = null } = {}) {
  const tokens = encounterTokenEstimate(groups);
  const budget = normalizeBudget(tokenBudget, 0);
  const width = local ? 1 : normalizeConcurrency(concurrency, 3);
  const rates = [prices?.inputPerM, prices?.outputPerM]
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value >= 0);
  const rate = rates.length ? Math.max(...rates) : null;
  return {
    creatures: Math.max(0, Math.floor(Number(creatures) || 0)),
    groups: Math.max(0, Math.floor(Number(groups) || 0)),
    tokens,
    budget,
    width,
    over: budget > 0 && tokens > budget,
    amount: rate == null ? null : (tokens / 1e6) * rate
  };
}
