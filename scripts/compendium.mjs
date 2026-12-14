/**
 * Fuzzy lookups against compendium packs so the AI can reference abilities,
 * spells, feats and equipment by name and we pull the real documents. Which
 * packs each category draws from is configurable (Compendium Sources menu);
 * the SF2e system packs are the defaults (system.sf2e.json 1.5.1 on v14-dev; 1.5.0 has the same packs).
 */

import { SETTINGS, getSetting } from "./settings.mjs";
import { hasPlaceholderValues, isFillableEntry } from "./ability-fill.mjs";
export { hasPlaceholderValues, isFillableEntry };
import { featPrerequisitesMet } from "./pc-prerequisites.mjs";
import { slugify } from "./text.mjs";
import { runPool } from "./pool.mjs";
import { withinShopRarity, hasPositivePrice } from "./shop.mjs";

export const CATEGORIES = [
  "abilities", "spells", "feats", "equipment", "ancestries", "backgrounds", "classes", "classFeatures", "heritages", "bestiaryActors"
];

/** i18n keys naming each source category (shared by Sources and the Generator). */
export const CATEGORY_LABELS = {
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

const BLANK_SPELL_CONSUMABLES = new Set(["spell-gem", "scroll"]);

export const DEFAULT_PACKS = {
  // Collection ids are `sf2e.<packs[].name>` from system.sf2e.json 1.5.1
  // (foundryvtt/pf2e v14-dev). SF2e has no family-ability glossary packs.
  abilities: ["sf2e.bestiary-ability-glossary-srd"],
  spells: ["sf2e.spells"],
  equipment: ["sf2e.equipment"],
  feats: ["sf2e.feats"],
  ancestries: ["sf2e.ancestries"],
  backgrounds: ["sf2e.backgrounds"],
  classes: ["sf2e.classes"],
  // Class-path features are selected from this explicitly enabled source.
  // They are not ordinary PC feat candidates: the native class grant graph
  // owns their creation. Pack name is hyphenated (`class-features`), unlike
  // PF2e's `classfeatures`.
  classFeatures: ["sf2e.class-features"],
  heritages: ["sf2e.heritages"],
  // Every creature Actor pack in system.sf2e.json 1.5.1 (same in 1.5.0).
  // `iconics` and `paizo-pregens` are player characters, not creatures.
  bestiaryActors: [
    "sf2e.alien-core-bestiary",
    "sf2e.guilt-of-the-grave-world-bestiary",
    "sf2e.secrets-of-the-swarm-bestiary",
    "sf2e.standalone-adventure-bestiary",
    "sf2e.starfinder-society-bestiary",
    "sf2e.rulebook-bestiaries",
    "sf2e.tales-from-the-vast-bestiary"
  ]
};

export const EQUIPMENT_TYPES = new Set([
  "weapon", "armor", "equipment", "consumable", "ammo", "treasure", "backpack", "shield", "kit"
]);
export const ABILITY_CANDIDATE_LIMIT = 96;

/**
 * Convert a price-value denomination object into a single gp number.
 * Classic coins: pp/gp/sp/cp. SF2e credits/UPB use the cited v14-dev
 * `DENOMINATION_RATES` (credits: 10, upb: 10, same scale as sp). Persisted
 * credstick source stores credits as `sp` (`addCurrency` create path);
 * prepared documents may expose `credits` instead. Count credits/upb when
 * present so we do not double-count a toObject() merge into sp.
 */
export function priceToGp(price) {
  if (!price || typeof price !== "object") return 0;
  const credits = Number(price.credits) || 0;
  const upb = Number(price.upb) || 0;
  const sp = (credits || upb) ? 0 : (Number(price.sp) || 0);
  return (Number(price.pp) || 0) * 10
    + (Number(price.gp) || 0)
    + (sp + credits + upb) / 10
    + (Number(price.cp) || 0) / 100;
}

/**
 * Gp per unit of a document's price: a pack price (`price.per`, for example ten
 * arrows) is divided by its count, as v14-dev `Coins.fromPrice` does (coins.ts:144-145).
 * An optional surcharge in gp applies to the whole pack before division.
 */
export function unitPriceGp(doc, surchargeGp = 0) {
  const price = doc?.system?.price;
  return (priceToGp(price?.value) + surchargeGp) / Math.max(1, Number(price?.per) || 1);
}

/* Ordered common < uncommon < rare < unique. Single source of truth for every
   rarity comparison in the module (the GM's rarity cap, the item forge's
   base-item-vs-requested-rarity pick). */
export const RARITY_RANK = { common: 0, uncommon: 1, rare: 2, unique: 3 };

/* Cache registry. Every module-level cache here (and in item-builder.mjs and
   runes.mjs, which register theirs) adds a reset function; clearCompendiumCaches
   runs them all when the GM changes the pack sources or a pack's content changes.
   A load that started before a clear compares its generation before writing. */
const cacheResets = [];
let cacheGeneration = 0;

/** Register a function that empties one cache. */
export function registerCompendiumCache(reset) {
  if (typeof reset === "function") cacheResets.push(reset);
}

/** Bumped by every clear; a load writes its result only if this is unchanged. */
export function compendiumCacheGeneration() { return cacheGeneration; }

/** Forget every cached index, document, price sample and pack warning. */
export function clearCompendiumCaches() {
  cacheGeneration += 1;
  for (const reset of cacheResets) reset();
}

/**
 * Clear the caches when a compendium document changed in a pack the module has
 * read. World documents (no `pack`) and unread packs are ignored.
 * @param {{pack?: string|{collection?: string}|null}} doc
 */
export function clearCachesForChangedDocument(doc) {
  const pack = doc?.pack;
  const packId = typeof pack === "string" ? pack : pack?.collection;
  if (!packId) return;
  if (indexCache.has(packId) || equipmentIndexCache.has(packId)) clearCompendiumCaches();
}

/**
 * One shared load per key. The promise is stored before it settles, so
 * parallel callers share it; a rejected load is dropped so the next call
 * retries. A clear removes the entry, so a stale load is never re-cached.
 * @template T
 * @param {Map<string, Promise<T>>} cache
 * @param {string} key
 * @param {() => Promise<T>|T} load
 * @returns {Promise<T>}
 */
export function sharedLoad(cache, key, load) {
  if (cache.has(key)) return cache.get(key);
  const promise = (async () => load())();
  cache.set(key, promise);
  promise.catch(() => { if (cache.get(key) === promise) cache.delete(key); });
  return promise;
}

/* Messages already printed by getPacksFor, so each warning shows once per session
   instead of on every render of the apps that call it. */
const warnedPacks = new Set();
registerCompendiumCache(() => warnedPacks.clear());

function warnOnce(message) {
  if (warnedPacks.has(message)) return;
  warnedPacks.add(message);
  console.warn(message);
}

/**
 * Pack ids a category draws from: the GM's Compendium Sources selection, or
 * the system defaults when the category is unset/empty. Missing packs (e.g.
 * from an uninstalled module) are warned and dropped; if that empties the
 * whole category, falls back to the (filtered) system defaults instead of
 * silently starving downstream pipelines (spell/equipment candidates, etc.)
 * with an empty list.
 */
export function getPacksFor(category) {
  const stored = getSetting(SETTINGS.sourcePacks) ?? {};
  const configured = Array.isArray(stored[category]) && stored[category].length;
  const ids = configured ? stored[category] : DEFAULT_PACKS[category];
  if (configured) {
    for (const id of ids) {
      if (!game.packs.get(id)) warnOnce(`simplysf2e | configured ${category} pack "${id}" is not available (uninstalled/disabled?) — skipping`);
    }
  }
  const packs = ids.filter((id) => game.packs.get(id));
  if (packs.length || !DEFAULT_PACKS[category]) return packs;
  warnOnce(`simplysf2e | no configured ${category} packs are available, falling back to system defaults`);
  return DEFAULT_PACKS[category].filter((id) => game.packs.get(id));
}

/** Forget which pack warnings were printed. For tests only. */
export function resetPackWarnings() { warnedPacks.clear(); }

/** Report the enabled packs required before a generation may spend tokens. */
export function sourceReadiness(mode, { allowSpellcasting = true } = {}) {
  const character = mode === "character";
  const required = character
    ? ["ancestries", "backgrounds", "classes", "feats", "equipment", "spells"]
    : ["abilities", "feats", "equipment", "spells", "bestiaryActors"];
  const categories = required.map((category) => ({ category, packs: getPacksFor(category) }));
  const missing = categories.filter(({ packs }) => !packs.length).map(({ category }) => category);
  return { categories, missing, packCount: categories.reduce((count, item) => count + item.packs.length, 0), ready: missing.length === 0 };
}

/** Human-readable, comma-joined names for missing source categories. */
export function describeMissingSources(missing = []) {
  return missing
    .map((category) => (CATEGORY_LABELS[category] ? game.i18n.localize(CATEGORY_LABELS[category]) : category))
    .join(", ");
}

/**
 * Every pack that can serve `category`: the configured/default packs UNION all
 * installed Item packs auto-detected to contain that type. Fixes ABC lookups
 * failing when a legit AI pick lives in an add-on compendium the
 * hardcoded DEFAULT_PACKS list doesn't name (issue #51). Reuses the cached
 * detectAvailablePacks() scan (same runtime-discovery pattern as the item
 * forge's equipment-pack scan), so it does not rescan per lookup.
 */
export async function getAllPacksFor(category) {
  const configured = getPacksFor(category);
  const detected = (await detectAvailablePacks())[category]?.map((p) => p.id) ?? [];
  return [...new Set([...configured, ...detected])];
}

const detectedPacks = new Map();
registerCompendiumCache(() => detectedPacks.clear());

/**
 * Scan every Item compendium in the world and report which packs can serve
 * each category, based on the item types they actually contain.
 * @returns {Promise<Record<string, {id: string, title: string, package: string}[]>>}
 */
export function detectAvailablePacks() {
  return sharedLoad(detectedPacks, "all", scanAvailablePacks);
}

async function scanAvailablePacks() {
  const result = {
    abilities: [], spells: [], feats: [], equipment: [],
    ancestries: [], backgrounds: [], classes: [], classFeatures: [], heritages: [], bestiaryActors: []
  };
  for (const pack of game.packs) {
    if (pack.metadata.type === "Actor") {
      const entries = await getIndex(pack.collection);
      if (entries?.some((entry) => entry.type === "npc")) {
        result.bestiaryActors.push({ id: pack.collection, title: pack.title ?? pack.metadata.label, package: pack.metadata.packageName });
      }
      continue;
    }
    if (pack.metadata.type !== "Item") continue;
    const entries = await getIndex(pack.collection);
    if (!entries?.length) continue;
    const types = new Set(entries.map((e) => e.type));
    const info = { id: pack.collection, title: pack.title ?? pack.metadata.label, package: pack.metadata.packageName };
    if (types.has("action")) result.abilities.push(info);
    if (types.has("spell")) result.spells.push(info);
    if (types.has("feat")) result.feats.push(info);
    if ([...types].some((t) => EQUIPMENT_TYPES.has(t))) result.equipment.push(info);
    if (types.has("ancestry")) result.ancestries.push(info);
    if (types.has("background")) result.backgrounds.push(info);
    if (types.has("class")) result.classes.push(info);
    if (types.has("feat")) result.classFeatures.push(info);
    if (types.has("heritage")) result.heritages.push(info);
  }
  for (const list of Object.values(result)) list.sort((a, b) => a.title.localeCompare(b.title));
  return result;
}

// packId -> promise of the entries (null for a missing pack), shared while loading.
const indexCache = new Map();
registerCompendiumCache(() => indexCache.clear());

function normalize(name) {
  return String(name ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function getIndex(packId) {
  return sharedLoad(indexCache, packId, () => loadIndex(packId));
}

async function loadIndex(packId) {
  const pack = game.packs.get(packId);
  if (!pack) return null;
  const index = await pack.getIndex({
    fields: [
      "name", "type", "system.slug", "system.level.value", "system.ancestry.uuid",
      "system.traits.value", "system.traits.traditions", "system.ritual",
      "system.category", "system.spell", "system.traits.rarity", "system.traits.otherTags", "system.prerequisites.value",
      "system.group", "system.price.value", "system.price.per"
    ]
  });
  return index.map((e) => ({ ...e, packId, normalized: normalize(e.name) }));
}

/* packId -> index entries carrying the extra fields the equipment-heavy
   callers need (price/usage), which the shared index above doesn't request. */
const equipmentIndexCache = new Map();
registerCompendiumCache(() => equipmentIndexCache.clear());

/**
 * Equipment-pack index extended with level, price, usage and traits — used by
 * the rune helpers (runes.mjs) and the item forge's empirical pricing, both of
 * which need real prices and `usage` strings the default index omits.
 * @returns {Promise<object[]>} index entries, or [] when the pack is missing
 */
export function getEquipmentIndex(packId) {
  return sharedLoad(equipmentIndexCache, packId, () => loadEquipmentIndex(packId));
}

async function loadEquipmentIndex(packId) {
  const pack = game.packs.get(packId);
  if (!pack) return [];
  try {
    const index = await pack.getIndex({
      fields: ["name", "type", "system.level.value", "system.price.value", "system.price.per", "system.usage.value", "system.traits.value", "system.category", "system.specific", "system.group"]
    });
    return [...index];
  } catch (err) {
    // Let sharedLoad evict the rejection instead of caching an empty catalog.
    throw new Error(`Could not load equipment pack "${packId}".`, { cause: err });
  }
}

/**
 * Every equipment-pack entry, deduped by name, as lightweight records. One
 * scan serves rune lookups, base-item candidates and price sampling alike.
 * @returns {Promise<{name: string, type: string, level: number, gp: number, usage: string|null, category: string|null, group: string|null, specific: boolean}[]>}
 */
const equipmentEntriesCache = new Map();
registerCompendiumCache(() => equipmentEntriesCache.clear());
export function getAllEquipmentEntries() {
  return sharedLoad(equipmentEntriesCache, "all", async () => {
    const entries = [];
    const seen = new Set();
    for (const packId of getPacksFor("equipment")) {
      for (const entry of await getEquipmentIndex(packId)) {
        const key = slugify(entry.name);
        if (seen.has(key)) continue;
        seen.add(key);
        entries.push({
          name: entry.name,
          type: entry.type,
          level: entry.system?.level?.value ?? 0,
          gp: unitPriceGp(entry),
          usage: entry.system?.usage?.value ?? null,
          category: entry.system?.category ?? null,
          // Real weapon group ("projectile", "laser", ...); projectile-only upgrades check it.
          group: entry.system?.group ?? null,
          // PF2e 8.4.1 weapon/armor isSpecific is true for a non-null
          // system.specific. Missing legacy/homebrew data remains ordinary.
          specific: entry.system?.specific != null
        });
      }
    }
    return entries;
  });
}

/* Filler words that shouldn't block a token match ("Potion of Invisibility"
   must still find "Invisibility Potion"). */
const STOPWORDS = new Set(["of", "the", "a", "an"]);

function scoreMatch(query, candidate) {
  if (candidate === query) return 3;
  if (candidate.startsWith(query) || query.startsWith(candidate)) return 2;
  const queryTokens = query.split(" ").filter((t) => !STOPWORDS.has(t));
  const candidateTokens = new Set(candidate.split(" "));
  if (queryTokens.length && queryTokens.every((t) => candidateTokens.has(t))) return 1;
  return 0;
}

/**
 * Find the best-matching index entry for `name` across `packIds`.
 * @param {string[]} packIds
 * @param {string} name
 * @param {(entry: object) => boolean} [filter]
 * @returns {Promise<object|null>} index entry with `packId`, or null
 */
export async function findEntry(packIds, name, filter) {
  const query = normalize(name);
  if (!query) return null;
  let best = null;
  let bestScore = 0;
  for (const packId of packIds) {
    const entries = await getIndex(packId);
    if (!entries) continue;
    for (const entry of entries) {
      if (filter && !filter(entry)) continue;
      const score = scoreMatch(query, entry.normalized);
      if (score > bestScore) {
        best = entry;
        bestScore = score;
        if (score === 3) return best;
      }
    }
  }
  return best;
}

/**
 * Cached index entry (name, type, system.level/traits...) for a `{packId, _id}`
 * reference, or null. An issued candidate ref carries only those two ids.
 */
export async function getIndexEntry(ref) {
  if (!ref?.packId || !ref?._id) return null;
  const entries = await getIndex(ref.packId);
  return entries?.find((e) => e._id === ref._id) ?? null;
}

/** Fetch the full document for an index entry returned by findEntry(). */
export async function getDocument(entry) {
  if (!entry) return null;
  const pack = game.packs.get(entry.packId);
  if (!pack) return null;
  return pack.getDocument(entry._id);
}

/**
 * Stable, opaque identifier for a candidate offered to the model. The model
 * never needs a pack name or document id; those stay in this local reference.
 */
export function candidateId(entry) {
  const packId = String(entry?.packId ?? "");
  const documentId = String(entry?._id ?? "");
  return packId && documentId ? `c-${btoa(`${packId}\u0000${documentId}`).replaceAll("=", "")}` : null;
}

const issuedCandidateRefs = new WeakSet();

function candidateRecord(entry, fields = {}) {
  const ref = { packId: entry.packId, _id: entry._id };
  issuedCandidateRefs.add(ref);
  return {
    id: candidateId(entry),
    ref,
    ...fields
  };
}

/** True only for the in-memory reference produced by this run's candidate catalog. */
export function isIssuedCandidate(ref, packIds = null) {
  if (!ref?.packId || !ref?._id || !issuedCandidateRefs.has(ref)) return false;
  return !Array.isArray(packIds) || packIds.includes(ref.packId);
}

/** Reissue a GM-saved local draft reference only from a current, enabled Item pack. */
export async function reissueDraftCandidate(ref, category) {
  const allowed = {
    abilities: new Set(["action"]), spells: new Set(["spell"]), feats: new Set(["feat"]), equipment: EQUIPMENT_TYPES
  }[category];
  if (!allowed || !getPacksFor(category).includes(ref?.packId) || typeof ref?._id !== "string") return null;
  const entry = await getIndexEntry(ref);
  if (!allowed.has(entry?.type)) return null;
  const doc = await getDocument(entry);
  return doc?.type === entry.type ? candidateRecord(entry).ref : null;
}

/** Resolve only an exact, locally-issued candidate reference. */
export async function getCandidateDocument(candidate, packIds = null) {
  const ref = candidate?.ref;
  if (!isIssuedCandidate(ref, packIds)) return null;
  return getDocument(ref);
}

/* Hard ceilings for the name catalogs serialized into AI prompts. These stay
 * deliberately conservative: broad enough to offer real choices, but small
 * enough that installing another content pack cannot silently consume the
 * model's whole context window. */
export const SPELL_CANDIDATE_LIMIT = 96;
export const SPELL_CANDIDATES_PER_RANK = 12;
export const SPELL_CANDIDATE_FLOOR = 40;
export const EQUIPMENT_CANDIDATE_LIMIT = 120;
export const LOOT_CANDIDATE_LIMIT = 120;
export const EQUIPMENT_CANDIDATE_FLOOR = 48;
export const FEAT_CANDIDATE_LIMIT = 16;
export const FEAT_CANDIDATES_PER_LEVEL = 8;

const normalizedKeywords = (keywords) => [...new Set(
  (Array.isArray(keywords) ? keywords : [])
    .map((keyword) => normalize(keyword))
    .filter((keyword) => keyword && !STOPWORDS.has(keyword))
)];

/* Exact names win, then name/trait matches. Cache scores only for this
 * selection so sorting and filtering reuse them with the same keywords. */
function relevanceScorer(keywords) {
  if (!keywords.length) return () => 0;
  const terms = keywords.map((keyword) => ({
    keyword,
    tokens: keyword.split(" ").filter((token) => !STOPWORDS.has(token))
  }));
  const scores = new Map();
  return (candidate) => {
    const cached = scores.get(candidate);
    if (cached !== undefined) return cached;
    const name = normalize(candidate.name);
    const nameTokens = new Set(name.split(" ").filter(Boolean));
    const traits = new Set(
      (Array.isArray(candidate.traits) ? candidate.traits : []).map(normalize).filter(Boolean)
    );
    const group = normalize(candidate.group);
    let score = 0;
    for (const { keyword, tokens } of terms) {
      if (name === keyword) score += 10000;
      else if (name.includes(keyword)) score += 1000;
      if (traits.has(keyword) || group === keyword) score += 800;
      if (tokens.length && tokens.every((token) => nameTokens.has(token))) score += 400;
    }
    scores.set(candidate, score);
    return score;
  };
}

function roundRobin(buckets, limit) {
  const capped = Math.max(Math.floor(Number(limit) || 0), 0);
  if (!capped) return [];
  const offsets = buckets.map(() => 0);
  const selected = [];
  let advanced = true;
  while (selected.length < capped && advanced) {
    advanced = false;
    for (let i = 0; i < buckets.length && selected.length < capped; i++) {
      if (offsets[i] >= buckets[i].length) continue;
      selected.push(buckets[i][offsets[i]++]);
      advanced = true;
    }
  }
  return selected;
}

function withPriority(buckets, priority, limit) {
  const capped = Math.max(Math.floor(Number(limit) || 0), 0);
  const selected = priority.slice(0, capped);
  const used = new Set(selected);
  const remaining = buckets.map((bucket) => bucket.filter((candidate) => !used.has(candidate)));
  selected.push(...roundRobin(remaining, capped - selected.length));
  return selected;
}

/** Pure bounded selector used by getSpellCandidates() and its regression test. */
export function limitSpellCandidates(candidates, keywords = [], limit = SPELL_CANDIDATE_LIMIT, plannedPicks = null) {
  const list = Array.isArray(candidates) ? candidates : [];
  const kw = normalizedKeywords(keywords);
  const score = relevanceScorer(kw);
  const exactNames = new Set(kw);
  const byRank = new Map();
  for (const candidate of list) {
    const rank = Number(candidate.rank) || 0;
    if (!byRank.has(rank)) byRank.set(rank, []);
    byRank.get(rank).push(candidate);
  }
  const buckets = [...byRank.entries()]
    // Start each round at the highest rank so top-rank options survive even
    // when an unusual caller supplies a very small override limit.
    .sort(([a], [b]) => b - a)
    .map(([, entries]) => {
      const sorted = entries.sort((a, b) => score(b) - score(a)
        || a.name.localeCompare(b.name));
      const matched = sorted.filter((candidate) => score(candidate) > 0);
      // Same alphabetical-tail fix as equipment: sample no-match spells
      // across the whole rank, not only its A-to-M names.
      return [...matched, ...spreadOrder(sorted.slice(matched.length))].slice(0, SPELL_CANDIDATES_PER_RANK);
    });
  const exact = list
    .filter((candidate) => exactNames.has(normalize(candidate.name)))
    .sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name));
  const matchedCount = kw.length
    ? list.filter((candidate) => score(candidate) > 0).length
    : limit;
  // A PC needs enough distinct candidates to fill its base plan, especially
  // five cantrips. Exact first-draft names alone can starve other ranks.
  // Reserve relevant choices per rank before those names, within the same cap.
  const reserved = plannedPicks ? buckets.flatMap((bucket) => bucket.slice(0,
    Math.min(SPELL_CANDIDATES_PER_RANK, Math.max(0, Number(plannedPicks[bucket[0]?.rank]) || 0)))) : [];
  // A database and a repertoire both need their cantrips. Buckets are built
  // highest rank first, which used to fill the 96 cap before rank 0 survived.
  reserved.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  // Ordinary rank-ten repertoires require common spells. Keep enough common
  // ranked options even when rare exact-name matches occupy the top buckets.
  // Lower-base spells can legally be learned heightened; cantrips cannot.
  const commonOptions = plannedPicks?.[10] > 0 ? list
    .filter((candidate) => candidate.rarity === "common" && candidate.rank > 0 && candidate.rank <= 10)
    .sort((a, b) => score(b) - score(a)
      || b.rank - a.rank || a.name.localeCompare(b.name))
    .slice(0, Math.min(SPELL_CANDIDATES_PER_RANK, plannedPicks[10])) : [];
  // Cantrips first, then the rank-ten commons a repertoire must keep, then the
  // other planned ranks, then exact names. Highest-rank-first used to fill
  // the 96 cap before cantrips survived.
  const cantrips = reserved.filter((candidate) => candidate.rank === 0);
  const plannedRanks = reserved.filter((candidate) => candidate.rank !== 0);
  const priority = [...new Set([...cantrips, ...commonOptions, ...plannedRanks, ...exact])];
  const target = kw.length
    ? Math.min(limit, Math.max(SPELL_CANDIDATE_FLOOR, matchedCount, new Set([...commonOptions, ...reserved]).size))
    : limit;
  return withPriority(buckets, priority, target)
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
}

const EQUIPMENT_LEVEL_BANDS = ["high", "mid", "low", "zero"];

function equipmentLevelBand(level, maxLevel) {
  const lv = Math.max(Number(level) || 0, 0);
  if (lv === 0) return "zero";
  if (maxLevel <= 1 || lv / maxLevel > 2 / 3) return "high";
  if (lv / maxLevel > 1 / 3) return "mid";
  return "low";
}

/**
 * Order entries so every prefix samples the whole list evenly (bit-reversed
 * index order). A bucket's no-keyword-match tail used to stay alphabetical,
 * so a draft name with no lexical hit ("rusted dagger") left the selector a
 * catalog of A-named items only (Acid Dart Rifle, Aeon Rifle, Arc Pistol...).
 */
function spreadOrder(entries) {
  const n = entries.length;
  if (n <= 2) return entries;
  const bits = Math.ceil(Math.log2(n));
  const order = [];
  for (let i = 0; i < 2 ** bits; i++) {
    const reversed = parseInt(i.toString(2).padStart(bits, "0").split("").reverse().join(""), 2);
    if (reversed < n) order.push(entries[reversed]);
  }
  return order;
}

/**
 * One weapon per weapon group (`system.group`, e.g. sf2e `knife`, `sword`,
 * `laser`), best keyword match first. A first-draft weapon whose name the
 * catalog lacks ("dagger") then always has a real same-kind substitute
 * ("Knife", group `knife`) on the list for the selector to pick.
 */
const WEAPON_CATEGORY_RANK = { simple: 0, martial: 1, advanced: 2 };

function weaponGroupRepresentatives(list, score) {
  // Plainest member first: best keyword match, then simple before martial
  // before advanced, lowest level, shortest name ("Knife" over "Dogslicer").
  const rank = (candidate) => [
    -score(candidate), WEAPON_CATEGORY_RANK[candidate.category] ?? 3,
    Number(candidate.level) || 0, candidate.name.length
  ];
  const better = (a, b) => {
    const [ra, rb] = [rank(a), rank(b)];
    for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] < rb[i];
    return a.name.localeCompare(b.name) < 0;
  };
  const byGroup = new Map();
  for (const candidate of list) {
    if (candidate.type !== "weapon" || !candidate.group) continue;
    const best = byGroup.get(candidate.group);
    if (!best || better(candidate, best)) byGroup.set(candidate.group, candidate);
  }
  return [...byGroup.keys()].sort().map((group) => byGroup.get(group));
}

/** Pure bounded selector used for both carried equipment and dropped loot. */
export function limitEquipmentCandidates(candidates, keywords = [], limit = EQUIPMENT_CANDIDATE_LIMIT,
  { weaponGroups = false } = {}) {
  const list = Array.isArray(candidates) ? candidates : [];
  const kw = normalizedKeywords(keywords);
  const score = relevanceScorer(kw);
  const exactNames = new Set(kw);
  const maxLevel = list.reduce(
    (highest, candidate) => Math.max(highest, Number(candidate.level) || 0), 0
  );
  const types = [
    ...[...EQUIPMENT_TYPES].filter((type) => list.some((candidate) => candidate.type === type)),
    ...[...new Set(list.map((candidate) => candidate.type).filter(Boolean))]
      .filter((type) => !EQUIPMENT_TYPES.has(type)).sort()
  ];
  const grouped = new Map();
  for (const candidate of list) {
    const key = `${candidate.type}\u0000${equipmentLevelBand(candidate.level, maxLevel)}`;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(candidate);
  }
  const buckets = [];
  for (const band of EQUIPMENT_LEVEL_BANDS) {
    for (const type of types) {
      const entries = grouped.get(`${type}\u0000${band}`);
      if (!entries?.length) continue;
      const sorted = entries.sort((a, b) => score(b) - score(a)
        || b.level - a.level || a.name.localeCompare(b.name));
      const matched = sorted.filter((candidate) => score(candidate) > 0);
      buckets.push([...matched, ...spreadOrder(sorted.slice(matched.length))]);
    }
  }
  const exact = list
    .filter((candidate) => exactNames.has(normalize(candidate.name)))
    .sort((a, b) => score(b) - score(a)
      || b.level - a.level || a.name.localeCompare(b.name));
  const matchedCount = kw.length
    ? list.filter((candidate) => score(candidate) > 0).length
    : limit;
  const target = kw.length
    ? Math.min(limit, Math.max(EQUIPMENT_CANDIDATE_FLOOR, matchedCount))
    : limit;
  const exactSet = new Set(exact);
  const reps = weaponGroups ? weaponGroupRepresentatives(list, score) : [];
  const priority = [...new Set([...exact, ...reps])];
  // Group representatives get their own room on top of the keyword target,
  // so they never push a keyword-matched item out of the catalog.
  const extra = reps.filter((candidate) => !exactSet.has(candidate) && score(candidate) === 0).length;
  return withPriority(buckets, priority, Math.min(limit, Math.max(target + extra, priority.length)))
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
}

function evenlySpaced(entries, limit) {
  if (entries.length <= limit) return entries;
  if (limit <= 1) return entries.slice(0, Math.max(limit, 0));
  return Array.from({ length: limit }, (_, i) =>
    entries[Math.round(i * (entries.length - 1) / (limit - 1))]);
}

/** Pure per-slot feat limiter. Balances levels and samples each alphabetic
 * level list evenly so the cap does not permanently favor A-prefixed feats. */
export function limitFeatCandidates(
  candidates, limit = FEAT_CANDIDATE_LIMIT, preferredNames = []
) {
  const list = Array.isArray(candidates) ? candidates : [];
  const preferred = new Set(normalizedKeywords(preferredNames));
  const byLevel = new Map();
  for (const candidate of list) {
    const level = Number(candidate.level) || 0;
    if (!byLevel.has(level)) byLevel.set(level, []);
    byLevel.get(level).push(candidate);
  }
  const levels = [...byLevel.keys()].sort((a, b) => a - b);
  const interleaved = [];
  let lo = 0;
  let hi = levels.length - 1;
  while (lo <= hi) {
    interleaved.push(levels[hi]);
    hi -= 1;
    if (lo <= hi) {
      interleaved.push(levels[lo]);
      lo += 1;
    }
  }
  const buckets = interleaved
    .map((level) => evenlySpaced(
      byLevel.get(level).sort((a, b) => a.name.localeCompare(b.name)),
      FEAT_CANDIDATES_PER_LEVEL
    ));
  const exact = list
    .filter((candidate) => preferred.has(normalize(candidate.name)))
    .sort((a, b) => b.level - a.level || a.name.localeCompare(b.name));
  return withPriority(buckets, exact, limit)
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
}

/**
 * List real, castable spells of a tradition up to a maximum rank, so the AI
 * can choose from the compendium instead of naming spells from memory.
 *
 * Keyword/name matches rank first. The returned list is hard-capped and
 * balanced across spell ranks; narrow matches are padded with bounded real
 * options instead of falling back to the full tradition catalog.
 * @param {string[]} [keywords]
 * @param {object} [plannedPicks] module-owned PC base plan; reserves rank candidates
 * @returns {Promise<{name: string, rank: number, traits: string[]}[]>} sorted by rank then name
 */
export async function getSpellCandidates(tradition, maxRank, keywords = [], plannedPicks = null) {
  const candidates = await collectSpellCandidates(tradition, maxRank);
  return limitSpellCandidates(candidates, keywords, SPELL_CANDIDATE_LIMIT, plannedPicks);
}

/** The manual picker needs every regular spell at the missing slot's rank,
 * including cantrips at rank 0. Recheck the same fields on the chosen document. */
export function matchesSpellRepairSlot(entry, tradition, rank) {
  if (entry?.type !== "spell" || entry.system?.ritual) return false;
  const { traditions = [], value: traits = [] } = entry.system?.traits ?? {};
  if (!traditions.includes(tradition) || traits.includes("focus")) return false;
  return (traits.includes("cantrip") ? 0 : entry.system?.level?.value) === rank;
}

export function getSpellRepairCandidates(tradition, rank) {
  return collectSpellCandidates(tradition, rank, { repair: true });
}

async function collectSpellCandidates(tradition, maxRank, { repair = false } = {}) {
  const candidates = [];
  const seen = new Set();
  for (const packId of getPacksFor("spells")) {
    const entries = await getIndex(packId);
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.type !== "spell") continue;
      if (entry.system?.ritual) continue;
      if (repair && !matchesSpellRepairSlot(entry, tradition, maxRank)) continue;
      const traditions = entry.system?.traits?.traditions ?? [];
      if (!traditions.includes(tradition)) continue;
      const traits = entry.system?.traits?.value ?? [];
      const isCantrip = traits.includes("cantrip");
      const rank = isCantrip ? 0 : (entry.system?.level?.value ?? 1);
      if (rank > maxRank) continue;
      if (seen.has(entry.normalized)) continue;
      seen.add(entry.normalized);
      candidates.push(candidateRecord(entry, { name: entry.name, rank, traits, rarity: entry.system?.traits?.rarity }));
    }
  }
  candidates.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  return candidates;
}

/**
 * Bounded exact candidates for spell gems. Gem legality is independent
 * of a creature's casting tradition, but it still excludes cantrips/rituals
 * and carries the published base rank for local validation.
 */
export async function getScrollSpellCandidates(maxRank = 10, keywords = []) {
  const candidates = [];
  const seen = new Set();
  for (const packId of getPacksFor("spells")) {
    const entries = await getIndex(packId);
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.type !== "spell" || entry.system?.ritual) continue;
      const traits = entry.system?.traits?.value ?? [];
      if (traits.includes("cantrip")) continue;
      const rank = entry.system?.level?.value ?? 1;
      if (rank > maxRank || seen.has(entry.normalized)) continue;
      seen.add(entry.normalized);
      candidates.push(candidateRecord(entry, { name: entry.name, rank, traits, rarity: entry.system?.traits?.rarity }));
    }
  }
  candidates.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  return limitSpellCandidates(candidates, keywords, SPELL_CANDIDATE_LIMIT);
}

/**
 * Bounded exact candidates for focus spells. Focus spells deliberately do not
 * filter by tradition: published focus spells commonly carry no tradition in
 * their trait data, and their legal source is established by the class/grant
 * pipeline rather than the spell's own tradition field.
 */
export async function getFocusSpellCandidates(maxRank, keywords = []) {
  const candidates = [];
  const seen = new Set();
  for (const packId of getPacksFor("spells")) {
    const entries = await getIndex(packId);
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.type !== "spell" || entry.system?.ritual) continue;
      const traits = entry.system?.traits?.value ?? [];
      if (!traits.includes("focus")) continue;
      const rank = traits.includes("cantrip") ? 0 : (entry.system?.level?.value ?? 1);
      if (rank > maxRank || seen.has(entry.normalized)) continue;
      seen.add(entry.normalized);
      candidates.push(candidateRecord(entry, { name: entry.name, rank, traits, rarity: entry.system?.traits?.rarity }));
    }
  }
  candidates.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  return limitSpellCandidates(candidates, keywords, SPELL_CANDIDATE_LIMIT);
}

/**
 * List real equipment items the creature could carry, so the AI can choose
 * from the compendium instead of naming gear from memory — the equipment
 * counterpart of getSpellCandidates().
 *
 * Treasure is excluded (coins and valuables belong only in loot). The item
 * level is capped at the creature's level, matching resolveConcept()'s
 * equipment filter exactly so every candidate offered can actually resolve.
 *
 * Keyword/name matches rank first. The returned list is hard-capped and
 * balanced across item types and low/mid/high level bands, so custom packs
 * cannot make the prompt grow without bound.
 * @param {number} level creature level
 * @param {string[]} [keywords]
 * @param {{treasure?: boolean, limit?: number}} [options] treasure inclusion and hard result cap
 * @returns {Promise<{name: string, type: string, level: number}[]>} sorted by level then name
 */
export async function getEquipmentCandidates(
  level, keywords = [], { treasure = false, limit = EQUIPMENT_CANDIDATE_LIMIT } = {}
) {
  const maxLevel = Math.max(level, 0);
  const candidates = [];
  const seen = new Set();
  for (const packId of getPacksFor("equipment")) {
    const entries = await getIndex(packId);
    if (!entries) continue;
    for (const entry of entries) {
      if (!EQUIPMENT_TYPES.has(entry.type) || (!treasure && entry.type === "treasure")) continue;
      // Published spell gems (sf2e) and scrolls (PF2e) are blank rank
      // templates: category "spell-gem"/"scroll" with a null system.spell.
      // They are only an internal builder source, not a selectable finished
      // item. One with an embedded spell remains eligible.
      if (entry.type === "consumable" && BLANK_SPELL_CONSUMABLES.has(entry.system?.category) && entry.system?.spell == null) continue;
      const itemLevel = entry.system?.level?.value ?? 0;
      if (itemLevel > maxLevel) continue;
      if (seen.has(entry.normalized)) continue;
      seen.add(entry.normalized);
      candidates.push(candidateRecord(entry, {
        name: entry.name,
        type: entry.type,
        level: itemLevel,
        traits: entry.system?.traits?.value ?? [],
        ...(entry.type === "weapon" && entry.system?.group
          ? { group: entry.system.group, category: entry.system?.category ?? null } : {})
      }));
    }
  }
  candidates.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  const strip = ({ id, ref, name, type, level: lv }) => ({ id, ref, name, type, level: lv });
  // Carried gear must cover every weapon kind; loot (treasure: true) does not.
  return limitEquipmentCandidates(candidates, keywords, limit, { weaponGroups: !treasure }).map(strip);
}

/**
 * Loot counterpart of getEquipmentCandidates(): treasure INCLUDED (valuables
 * belong in loot), item level capped at creature level + 2, matching
 * resolveLoot()'s filter exactly so every candidate offered can resolve.
 */
export function getLootCandidates(level, keywords = []) {
  return getEquipmentCandidates(level + 2, keywords, { treasure: true, limit: LOOT_CANDIDATE_LIMIT });
}

/**
 * Shop stock catalog: real equipment-pack items of the shop's level or lower,
 * limited to the shop's item types and rarity cap, balanced and capped by
 * limitEquipmentCandidates() like the carried-gear catalog. Spell-gem and
 * scroll templates and treasure never qualify.
 * @param {number} level shop level
 * @param {string[]} keywords flavor keywords from the shop concept
 * @param {{types: Set<string>, maxRarity?: string, limit?: number}} options
 * @returns {Promise<{id: string, ref: object, name: string, type: string, level: number, rarity: string}[]>}
 */
export async function getShopCandidates(level, keywords = [], { types, maxRarity = "common", limit = EQUIPMENT_CANDIDATE_LIMIT } = {}) {
  const maxLevel = Math.max(Number(level) || 0, 0);
  const candidates = [];
  const seen = new Set();
  const unpriced = [];
  for (const packId of getPacksFor("equipment")) {
    const entries = await getIndex(packId);
    if (!entries) continue;
    for (const entry of entries) {
      if (!EQUIPMENT_TYPES.has(entry.type) || entry.type === "treasure" || !types?.has(entry.type)) continue;
      if (entry.type === "consumable" && BLANK_SPELL_CONSUMABLES.has(entry.system?.category) && entry.system?.spell == null) continue;
      const itemLevel = entry.system?.level?.value ?? 0;
      if (itemLevel > maxLevel) continue;
      const rarity = entry.system?.traits?.rarity ?? "common";
      if (!withinShopRarity(rarity, maxRarity)) continue;
      // Shop stock and hoards only: an item with no positive price would be
      // sold or hoarded for 0 credits, so it is left out before the AI sees it.
      if (!hasPositivePrice(entry.system?.price?.value)) {
        unpriced.push(entry.name);
        continue;
      }
      if (seen.has(entry.normalized)) continue;
      seen.add(entry.normalized);
      candidates.push(candidateRecord(entry, {
        name: entry.name,
        type: entry.type,
        level: itemLevel,
        rarity,
        traits: entry.system?.traits?.value ?? [],
        ...(entry.type === "weapon" && entry.system?.group
          ? { group: entry.system.group, category: entry.system?.category ?? null } : {})
      }));
    }
  }
  if (unpriced.length) {
    console.warn(`simplysf2e | ${unpriced.length} equipment item(s) left out of shop and hoard stock: no positive price (${unpriced.join(", ")})`);
  }
  candidates.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  return limitEquipmentCandidates(candidates, keywords, limit, { weaponGroups: types?.has("weapon") ?? false })
    .map(({ id, ref, name, type, level: lv, rarity }) => ({ id, ref, name, type, level: lv, rarity }));
}

/**
 * Full unfiltered index of a category's packs, restricted to one item type —
 * used for ancestries/backgrounds/classes/heritages, which are small (dozens
 * of entries), so no keyword-narrowing threshold is needed like the spell/
 * equipment candidate lists above.
 * @param {string} category
 * @param {string} type
 * @param {string} [maxRarity] drop entries rarer than this ("common"|"uncommon"|"rare"|"unique")
 */
async function getFullCandidates(category, type, maxRarity) {
  const maxRank = RARITY_RANK[maxRarity] ?? RARITY_RANK.unique;
  const candidates = [];
  const seen = new Set();
  for (const packId of getPacksFor(category)) {
    const entries = await getIndex(packId);
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.type !== type) continue;
      const rarity = entry.system?.traits?.rarity ?? "common";
      if ((RARITY_RANK[rarity] ?? 0) > maxRank) continue;
      if (seen.has(entry.normalized)) continue;
      seen.add(entry.normalized);
      candidates.push(candidateRecord(entry, {
        name: entry.name,
        traits: entry.system?.traits?.value ?? [],
        // A heritage links its ancestry by compendium uuid (`system.ancestry.uuid`), the first thing
        // heritageMatchesAncestry (pc-builder.mjs) compares. The slug is not used here: an ancestry's
        // slugified name is not always its pack slug (G'folian is "gfolian"). Versatile heritages have no link.
        ...(type === "ancestry" ? { uuid: `Compendium.${entry.packId}.Item.${entry._id}` } : {}),
        ...(type === "heritage" && entry.system?.ancestry?.uuid ? { ancestryUuid: entry.system.ancestry.uuid } : {})
      }));
    }
  }
  candidates.sort((a, b) => a.name.localeCompare(b.name));
  return candidates;
}

// Successful reads only: "clean" or "blank". Failed reads are never cached.
const placeholderCache = new Map();
// The document behind each classified entry, kept so resolveConcept can dry-run
// the build-time fill without a second pack read (FIX-B5).
const placeholderDocs = new Map();
// Loads in flight, shared by parallel callers; a settled load leaves this map.
const placeholderPending = new Map();
registerCompendiumCache(() => {
  placeholderCache.clear();
  placeholderDocs.clear();
  placeholderPending.clear();
});

/**
 * Load the full document and classify it. "unreadable" (missing or thrown)
 * fails closed and warns; it is not cached, so a transient error does not hide
 * the ability for the session. Callers choose the warning for "blank".
 * @returns {Promise<"clean"|"blank"|"unreadable">}
 */
export async function placeholderState(entry) {
  const key = `${entry?.packId}:${entry?._id}`;
  if (placeholderCache.has(key)) return placeholderCache.get(key);
  let load = placeholderPending.get(key);
  if (!load) {
    load = loadPlaceholderState(entry, key, cacheGeneration);
    placeholderPending.set(key, load);
    const settled = () => { if (placeholderPending.get(key) === load) placeholderPending.delete(key); };
    load.then(settled, settled);
  }
  return load;
}

async function loadPlaceholderState(entry, key, generation) {
  let doc = null;
  try {
    doc = await getDocument(entry);
  } catch (err) {
    console.warn(`simplysf2e | could not read ability "${entry?.name ?? key}", skipped`, err);
    return "unreadable";
  }
  if (!doc) {
    console.warn(`simplysf2e | could not read ability "${entry?.name ?? key}", skipped`);
    return "unreadable";
  }
  const state = hasPlaceholderValues(doc) ? "blank" : "clean";
  if (generation === cacheGeneration) {
    placeholderCache.set(key, state);
    placeholderDocs.set(key, doc);
  }
  return state;
}

/** The document loaded by placeholderState for this entry, or null. */
export function placeholderDocFor(entry) {
  return placeholderDocs.get(`${entry?.packId}:${entry?._id}`) ?? null;
}

/** True unless the ability is clean: blank and unreadable are both left out. */
export async function isPlaceholderEntry(entry) {
  return (await placeholderState(entry)) !== "clean";
}

/** Test seam: forget classified documents (packs are not edited during a session). */
export function clearPlaceholderCache() {
  cacheGeneration += 1;
  placeholderCache.clear();
  placeholderDocs.clear();
  placeholderPending.clear();
}

/** Most placeholder document loads in flight at once. */
const PLACEHOLDER_LOAD_LIMIT = 8;

/**
 * Bounded exact bestiary-action candidates for creature ability selection.
 * @param {string[]} [keywords]
 * @param {{signal?: AbortSignal, limit?: number, includeFillable?: boolean}} [options]
 */
export async function getAbilityCandidates(keywords = [], {
  signal, limit = ABILITY_CANDIDATE_LIMIT, includeFillable = true
} = {}) {
  const pending = [];
  for (const packId of getPacksFor("abilities")) {
    const entries = await getIndex(packId);
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.type === "action") pending.push(entry);
    }
  }
  // The placeholder check applies to every configured abilities pack, by
  // design: fail closed for any pack, not only the bundled glossary. Documents
  // load a few at a time; the cache keeps later calls cheap.
  const states = await runPool(pending.length, PLACEHOLDER_LOAD_LIMIT, (i) => placeholderState(pending[i]));
  if (signal?.aborted) {
    const err = new Error("Cancelled");
    err.cancelled = true;
    throw err;
  }
  const candidates = [];
  const seen = new Set();
  pending.forEach((entry, i) => {
    const offered = states[i] === "clean" || (includeFillable && states[i] === "blank" && isFillableEntry(entry));
    if (!offered || seen.has(entry.normalized)) return;
    seen.add(entry.normalized);
    candidates.push(candidateRecord(entry, {
      name: entry.name,
      traits: entry.system?.traits?.value ?? [],
      actionType: entry.system?.actionType?.value ?? "passive"
    }));
  });
  const score = relevanceScorer(normalizedKeywords(keywords));
  const ranked = candidates.sort((a, b) => score(b) - score(a)
    || a.name.localeCompare(b.name));
  return ranked.slice(0, limit);
}

/**
 * @param {string} [maxRarity]
 * @returns {Promise<{name: string, traits: string[]}[]>} every ancestry at or below maxRarity
 */
export function getAncestryCandidates(maxRarity) {
  return getFullCandidates("ancestries", "ancestry", maxRarity);
}

/**
 * @param {string} [maxRarity]
 * @returns {Promise<{name: string, traits: string[]}[]>} every background at or below maxRarity
 */
export function getBackgroundCandidates(maxRarity) {
  return getFullCandidates("backgrounds", "background", maxRarity);
}

/** @returns {Promise<{name: string, traits: string[]}[]>} every class */
export function getClassCandidates() {
  return getFullCandidates("classes", "class");
}

/**
 * Exact, enabled-source class-feature candidates carrying one native path
 * tag (for example `rogue-racket`). These are deliberately separate from
 * ordinary feats: the class's own grant graph creates them.
 */
export async function getClassFeatureCandidates(tag) {
  if (typeof tag !== "string" || !tag) return [];
  const candidates = [];
  const seen = new Set();
  for (const packId of getPacksFor("classFeatures")) {
    const entries = await getIndex(packId);
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.type !== "feat" || entry.system?.category !== "classfeature") continue;
      const tags = entry.system?.traits?.otherTags;
      if (!Array.isArray(tags) || !tags.includes(tag)) continue;
      const identity = `${entry.packId}\u0000${entry._id}`;
      if (seen.has(identity)) continue;
      seen.add(identity);
      candidates.push(candidateRecord(entry, {
        name: entry.name,
        type: entry.type,
        level: entry.system?.level?.value ?? 0,
        traits: entry.system?.traits?.value ?? [],
        uuid: `Compendium.${entry.packId}.Item.${entry._id}`
      }));
    }
  }
  return candidates.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * @param {string} [maxRarity]
 * @returns {Promise<{name: string, traits: string[]}[]>} every heritage at or below maxRarity
 */
export function getHeritageCandidates(maxRarity) {
  return getFullCandidates("heritages", "heritage", maxRarity);
}

/**
 * List real feats a PC could take for one feat slot, drawn from the existing
 * feats packs (sf2e.feats, already wired via getPacksFor("feats")).
 * Filters by item level <= the slot's level, and (when given) by the feat's
 * `system.category` ("ancestry"|"class"|"skill"|"general" — the PF2e system's
 * own discriminator) and a trait intersection (e.g. the ancestry's own trait
 * slug for ancestry feats, the class's trait slug for class feats).
 * A general slot legally holds general or skill feats, so `category` may be
 * an array; an array matches any listed category. An empty array matches none.
 * `excludeUuids` keeps feats out by compendium uuid
 * (`Compendium.<packId>.Item.<_id>`) or by slugified name, for example feats a
 * class path has already reserved.
 * @param {object} args
 * @param {number} args.level        max item level (the slot's level)
 * @param {string|string[]} [args.category] "ancestry"|"class"|"skill"|"general", or an array of those
 * @param {string[]} [args.traits]   at least one must appear on the feat
 * @param {string[]} [args.preferredNames] exact legal first-draft picks kept before sampling
 * @param {string[]} [args.excludeUuids] compendium uuids or slugified names to skip
 * @param {boolean} [args.requireNoPrerequisites] empty-array gate when no staged context is supplied
 * @param {object} [args.prerequisiteContext] staged-actor snapshot from `stagedActorContext()`
 * @returns {Promise<{name: string, level: number, traits: string[]}[]>} sorted by level then name
 */
export async function getFeatCandidates({
  level, category, traits = [], preferredNames = [], excludeUuids = [], requireNoPrerequisites = false, prerequisiteContext = null
} = {}) {
  const categories = Array.isArray(category) ? category : (category ? [category] : null);
  const excluded = new Set(excludeUuids ?? []);
  const candidates = [];
  const seen = new Set();
  for (const packId of getPacksFor("feats")) {
    const entries = await getIndex(packId);
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.type !== "feat") continue;
      if ((entry.system?.level?.value ?? 0) > level) continue;
      if (categories && !categories.includes(entry.system?.category)) continue;
      if (excluded.size && (excluded.has(`Compendium.${entry.packId}.Item.${entry._id}`) || excluded.has(slugify(entry.name)))) continue;
      // PF2e stores prerequisite text as authored strings, not an eligibility
      // API. Complete-only catalogs evaluate that text against a staged actor
      // when one is supplied; otherwise they still accept only an explicit
      // empty list. NPC/legacy callers omit both flags and stay permissive.
      if (prerequisiteContext) {
        if (!featPrerequisitesMet(entry, prerequisiteContext)) continue;
      } else if (requireNoPrerequisites && !(Array.isArray(entry.system?.prerequisites?.value)
        && entry.system.prerequisites.value.length === 0)) continue;
      const entryTraits = entry.system?.traits?.value ?? [];
      if (traits.length && !traits.some((t) => entryTraits.includes(t))) continue;
      if (seen.has(entry.normalized)) continue;
      seen.add(entry.normalized);
      // Prerequisite text rides on the record so Free Archetype placement can
      // read archetype membership (validateArchetypeSlotPlacement) without the
      // full document. The AI never sees it (encodeFeatCandidateSlots: name, ref).
      const clauses = Array.isArray(entry.system?.prerequisites?.value) ? entry.system.prerequisites.value : [];
      const prerequisites = clauses.map((clause) => clause?.value).filter((text) => typeof text === "string");
      candidates.push(candidateRecord(entry, { name: entry.name, level: entry.system?.level?.value ?? 0, traits: entryTraits, prerequisites }));
    }
  }
  candidates.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  return limitFeatCandidates(candidates, FEAT_CANDIDATE_LIMIT, preferredNames);
}

/** Clone a compendium document into plain item data ready for embedding. */
export function toItemData(doc) {
  const data = doc.toObject();
  delete data._id;
  delete data.folder;
  delete data.ownership;
  data._stats ??= {};
  data._stats.compendiumSource = doc.uuid;
  return data;
}
