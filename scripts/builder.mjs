import * as T from "./tables.mjs";
import { getPacksFor, findEntry, getDocument, getIndexEntry, toItemData, priceToGp, unitPriceGp, isIssuedCandidate, placeholderState, placeholderDocFor } from "./compendium.mjs";
import { ABILITY_DAMAGE_TYPES, ABILITY_DC_SCALES, fillBlocker, fillPlaceholderAbility, fillableSlug, hasPlaceholderValues, isFillableEntry } from "./ability-fill.mjs";
import {
  buildModuleTemplate, isModuleTemplate, normalizeAreaBlast, normalizeAura, normalizeTargeted,
  costAction, actionCostIcon, templateKind, templateSpec, withoutTemplate
} from "./ability-templates.mjs";
import { slugify, capitalized, esc, escAi, toHtml, searchKeywords } from "./text.mjs";
import { applyReskin, recallKnowledgeNote } from "./reskin.mjs";
import { applyRerollPick } from "./reroll.mjs";
import { isPlaceholderArt } from "./art.mjs";
import { parseRunes, applyRunes, dropUncitedRunePrefix, runeGp, hasRunes } from "./runes.mjs";
import {
  parseCoins, currencyQuantity, isCurrencyDocument, gpToCredits,
  assembleCurrency, resolveCurrencyTemplate, CREDIT_UNIT_GP, creditsToGp, CURRENCY_ITEM_MAX
} from "./currency.mjs";

/* Re-exported so the rest of the module keeps importing its shared helpers
   from one place; the definitions live in text.mjs / runes.mjs / compendium.mjs. */
export { slugify, capitalized, esc, toHtml } from "./text.mjs";
export { parseRunes, applyRunes, dropUncitedRunePrefix } from "./runes.mjs";
export { priceToGp } from "./compendium.mjs";
export { parseCoins, isCoinageDocument, isCurrencyDocument, assembleCurrency } from "./currency.mjs";

const SIZES = new Set(["tiny", "sm", "med", "lg", "huge", "grg"]);
const RARITIES = new Set(["common", "uncommon", "rare", "unique"]);
const SCALE4 = new Set(["extreme", "high", "moderate", "low"]);
const SCALE5 = new Set(["extreme", "high", "moderate", "low", "terrible"]);
const TRADITIONS = new Set(["arcane", "divine", "occult", "primal"]);
const SPEED_TYPES = new Set(["land", "fly", "swim", "climb", "burrow"]);
const STANDARD_SKILLS = new Set([
  "acrobatics", "arcana", "athletics", "crafting", "deception", "diplomacy",
  "intimidation", "medicine", "nature", "occultism", "performance", "religion",
  "society", "stealth", "survival", "thievery",
  // sf2e adds these when SYSTEM_ID === "sf2e" (pf2e v14-dev src/scripts/config/index.ts)
  "computers", "piloting"
]);

/*
 * NPC strike values are written directly into a MeleePF2e document. Keep the
 * boundary at normalization: a model may describe the fiction of a weapon,
 * but it may not invent PF2e damage types, attack traits, or attack effects.
 *
 * Source (PF2e 8.4.1, checked 2026-08-30):
 * - src/module/item/melee/data.ts: damageType choices are
 *   CONFIG.PF2E.damageTypes; traits are CONFIG.PF2E.npcAttackTraits; range
 *   increments are integer multiples of 5 from 5 through 500.
 * - src/scripts/config/damage.ts: the complete fallback damage type list
 *   below for non-Foundry unit imports; a live world always uses its runtime
 *   CONFIG.PF2E.damageTypes catalog.
 * - src/scripts/config/index.ts: the complete attack-effect list below.
 *
 * NPC attack traits deliberately have no partial local copy. Foundry always
 * provides CONFIG.PF2E.npcAttackTraits before this module can create a
 * document; outside that runtime we fail closed rather than let a test or a
 * future integration silently accept made-up traits.
 */
const STRIKE_DAMAGE_TYPES = new Set([
  "acid", "bleed", "bludgeoning", "cold", "electricity", "fire", "force",
  "mental", "piercing", "poison", "slashing", "sonic", "spirit", "untyped",
  "vitality", "void"
]);
const ATTACK_EFFECTS = new Set([
  "grab", "improved-grab", "constrict", "greater-constrict", "knockdown",
  "improved-knockdown", "push", "improved-push", "trip"
]);

function pf2eChoiceSet(key) {
  const choices = typeof CONFIG !== "undefined" ? CONFIG.PF2E?.[key] : null;
  return choices && typeof choices === "object" ? new Set(Object.keys(choices)) : null;
}

function filterStrikeValues(values, configKey, fallback, label) {
  const allowed = pf2eChoiceSet(configKey) ?? fallback;
  return filterAllowed(values, allowed, label);
}

function normalizeStrikeRange(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  return Math.min(500, Math.max(5, Math.round(numeric / 5) * 5));
}

function thrownRangeFromTraits(traits) {
  const thrownTrait = traits.find((trait) => /^thrown-\d+$/.test(trait));
  return thrownTrait ? normalizeStrikeRange(Number(thrownTrait.slice("thrown-".length))) : null;
}

/*
 * IWR (immunity/weakness/resistance) type slugs, senses, and languages are
 * AI-invented free text like traits (see the validTraits filter below) — bare
 * slugify has no bound on what comes out, and createActor writes the result
 * straight into actor system data. Per invariant 5 these are validated against
 * the REAL pf2e allowed-value lists (invariant 2: fetched live, not recalled)
 * and anything that doesn't match is dropped with a console.warn.
 *
 * Sources (fetched 2026-10-02 from raw.githubusercontent.com/foundryvtt/pf2e/v14-dev,
 * the branch sf2e 1.5.1 is built from):
 *
 * - src/scripts/config/iwr.ts — immunityTypes / weaknessTypes / resistanceTypes
 *   each `...`-spread three shared pieces before their own explicit keys:
 *     - materialIWR: src/scripts/config/damage.ts materialDamageEffects
 *       (abysium, adamantine, cold-iron, dawnsilver, djezet, duskwood,
 *       inubrix, keep-stone, noqual, orichalcum, peachwood, siccatite, silver,
 *       sisterstone-dusk, sisterstone-scarlet, sovereign-steel, warpglass)
 *       minus iwr.ts's R.omit of "keep-stone", "sisterstone-dusk",
 *       "sisterstone-scarlet", "sovereign-steel", "warpglass" — the 12 below.
 *     - traditionIWR: magicTraditions (src/scripts/config/traits.ts):
 *       arcane/divine/occult/primal.
 *     - sanctifiedIWR: holy/unholy.
 * - "custom" is left out of all three lists on purpose: it stands for a
 *   GM-written rule with its own label, which a model-picked slug can't carry.
 * - src/module/actor/creature/values.ts — SENSE_TYPES, and LANGUAGES, which
 *   is ["common", ...LANGUAGES_BY_RARITY[SYSTEM_ID]] — the `sf2e` entry
 *   (common + uncommon; rare and secret are empty), not PF2e's list.
 */
const IWR_MATERIALS = [
  "abysium", "adamantine", "cold-iron", "dawnsilver", "djezet", "duskwood",
  "inubrix", "noqual", "orichalcum", "peachwood", "siccatite", "silver"
];
const IWR_SANCTIFIED = ["holy", "unholy"];
const IWR_TRADITIONS = ["arcane", "divine", "occult", "primal"];

const IMMUNITY_TYPES = new Set([
  ...IWR_MATERIALS, ...IWR_SANCTIFIED, ...IWR_TRADITIONS,
  "acid", "aging", "air", "alchemical", "area-damage", "auditory", "bleed", "blinded",
  "bludgeoning", "clumsy", "cold", "confused", "controlled", "critical-hits",
  "curse", "dazzled", "deafened", "death-effects", "detection",
  "disease", "doomed", "drained", "earth", "electricity", "emotion", "energy",
  "enfeebled", "fascinated", "fatigued", "fear-effects", "fire", "fleeing",
  "force", "fortune-effects", "frightened", "grabbed", "healing", "illusion",
  "immobilized", "inhaled", "light", "magic", "mental", "metal",
  "misfortune-effects", "non-magical", "nonlethal-attacks",
  "object-immunities", "off-guard", "olfactory", "paralyzed",
  "persistent-damage", "petrified", "physical", "piercing", "plant", "poison",
  "polymorph", "possession", "precision", "prediction", "prone", "radiation", "restrained",
  "salt-water", "scrying", "sickened", "slashing", "sleep", "slowed", "sonic",
  "spell-deflection", "spirit", "stunned", "stupefied", "swarm-attacks",
  "swarm-mind", "time", "trip", "unarmed-attacks", "unconscious", "visual", "vitality",
  "void", "water", "wood", "wounded"
]);

const WEAKNESS_TYPES = new Set([
  ...IWR_MATERIALS, ...IWR_SANCTIFIED, ...IWR_TRADITIONS,
  "acid", "air", "alchemical", "all-damage", "area-damage",
  "arrow-vulnerability", "axe-vulnerability", "bleed", "bludgeoning", "cold",
  "critical-hits", "earth", "electricity", "emotion", "energy",
  "fire", "force", "ghost-touch", "glass", "light", "magical", "mental",
  "metal", "mythic", "non-magical", "nonlethal-attacks", "persistent-damage",
  "physical", "piercing", "plant", "poison", "precision", "radiation", "salt",
  "salt-water", "slashing", "sonic", "spells", "spirit", "splash-damage",
  "time", "unarmed-attacks", "vampire-weaknesses", "vitality", "void", "vorpal",
  "vorpal-fear", "vulnerable-to-sunlight", "water", "weapons",
  "weapons-shedding-bright-light", "wood"
]);

const RESISTANCE_TYPES = new Set([
  ...IWR_MATERIALS, ...IWR_SANCTIFIED, ...IWR_TRADITIONS,
  "acid", "air", "alchemical", "all-damage", "area-damage", "axes", "bleed",
  "bludgeoning", "cold", "critical-hits", "damage-from-spells",
  "earth", "electricity", "energy", "fire", "force", "ghost-touch", "light",
  "magical", "mental", "metal", "mythic", "non-magical", "nonlethal",
  "nonlethal-attacks", "persistent-damage", "physical", "piercing", "plant",
  "poison", "precision", "protean-anatomy", "radiation", "salt", "salt-water",
  "slashing", "sonic", "spells", "spirit", "time", "unarmed-attacks", "vitality",
  "void", "vorpal", "vorpal-adamantine", "water", "weapons",
  "weapons-shedding-bright-light", "wood"
]);

const SENSE_TYPES = new Set([
  "bloodsense", "darkvision", "echolocation", "electromagnetic-sense",
  "greater-darkvision", "infrared-vision", "lifesense", "low-light-vision", "magicsense", "motion-sense", "scent",
  "see-invisibility", "spiritsense", "thoughtsense", "tremorsense",
  "truesight", "wavesense"
]);

const LANGUAGE_TYPES = new Set([
  "common",
  // LANGUAGES_BY_RARITY.sf2e.common
  "akitonian", "brethedan", "castrovelian", "diasporan", "draconic", "eoxian",
  "kasatha", "pact-common", "pahtra", "trinary", "vercite", "vesk",
  // LANGUAGES_BY_RARITY.sf2e.uncommon
  "aballonian", "acsie", "aklo", "alghollthu", "arboreal", "atraxid", "azlanti",
  "bantridi", "binnaquid", "brenneri", "chthonian", "copaxi", "coshyco",
  "daemonic", "diabolic", "dorjosh", "dwarven", "elindrian", "elven", "embri",
  "empyrean", "entu", "fey", "first-one", "formian", "garaggakal", "gfolian",
  "gnarefuroid", "gnomish", "goblin", "halfling", "izalguun", "jinsul", "jotun",
  "kalo", "khizar", "kothama", "krethiskarian", "kucharn", "kuxoran",
  "lashunta", "lazelan", "madrosarai", "maraquoi", "maratan",
  "morandomandranan", "muan", "nchaki", "necril", "orbian", "orcish", "osharu",
  "petran", "prelurian", "primacy", "pyric", "raxi", "requian", "rodnarthian",
  "sarcesian", "sarcesian-signed", "shadowtongue", "shirren", "shobhad",
  "starsong", "sussuran", "szandite", "talican", "talphirian", "thalassic",
  "triaxian", "urog", "utopian", "vlaka", "vulkari", "worlanisi", "xofirthian",
  "ysoki"
]);

/*
 * Speeds and sense ranges have no Building Creatures table, so the model
 * picks feet and the module moves each to the nearest value a published sf2e
 * creature uses. Values are every distinct one in the 452 NPCs of the seven
 * creature packs in system.sf2e.json 1.5.1 (alien-core-bestiary,
 * guilt-of-the-grave-world-bestiary, secrets-of-the-swarm-bestiary,
 * standalone-adventure-bestiary, starfinder-society-bestiary,
 * rulebook-bestiaries, tales-from-the-vast-bestiary; foundryvtt/pf2e tag
 * sf2e-1.5.1, read 2026-10-08).
 */
const PUBLISHED_SPEEDS = {
  land: [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 60],
  fly: [10, 15, 20, 25, 30, 40, 45, 50, 60, 75, 80, 90, 100, 120, 140, 150, 160, 180, 200],
  climb: [10, 15, 20, 25, 30, 40, 50],
  burrow: [5, 10, 15, 20, 25, 30, 40, 45],
  swim: [20, 25, 30, 40, 50, 60, 100]
};

/*
 * Sense shapes, from pf2e v14-dev src/module/actor/creature/values.ts:
 * SENSES_WITH_UNLIMITED_RANGE carry no range, and SENSES_WITH_MANDATORY_ACUITIES
 * are always precise (published creatures store the unlimited ones as a bare
 * type). Every other sense needs an acuity and a range (creature/data.ts
 * SenseData). Published ranges and the most common acuity per sense come from
 * the same seven-pack read; a sense no published creature has uses
 * every published sense range, and 60 feet when the model gives none (the
 * most common published sense range).
 */
const UNLIMITED_RANGE_SENSES = new Set(["darkvision", "greater-darkvision", "low-light-vision", "see-invisibility"]);
const MANDATORY_ACUITY_SENSES = new Set(["echolocation", "greater-darkvision", "infrared-vision", "low-light-vision", "see-invisibility", "truesight", "darkvision"]);
const PUBLISHED_SENSES = {
  bloodsense: { acuity: "imprecise", ranges: [120], range: 120 },
  "infrared-vision": { acuity: "precise", ranges: [30, 60], range: 60 },
  lifesense: { acuity: "imprecise", ranges: [30, 40, 60, 100, 120, 500], range: 60 },
  "motion-sense": { acuity: "imprecise", ranges: [30, 60], range: 30 },
  scent: { acuity: "imprecise", ranges: [15, 30, 60, 120], range: 60 },
  thoughtsense: { acuity: "precise", ranges: [60, 120, 200], range: 60 },
  tremorsense: { acuity: "imprecise", ranges: [10, 30, 60, 90, 200], range: 60 },
  truesight: { acuity: "precise", ranges: [60], range: 60 },
  wavesense: { acuity: "imprecise", ranges: [120], range: 120 }
};
const ALL_PUBLISHED_SENSE_RANGES = [10, 15, 30, 40, 60, 90, 100, 120, 200, 500];

/** The published value nearest `value` (the lower one on a tie). */
export function nearestPublished(value, published) {
  return published.reduce((best, option) =>
    Math.abs(option - value) < Math.abs(best - value) ? option : best);
}

/**
 * One sense in the shape published creatures use. Acuity and range a sense
 * can't have are dropped; a ranged sense always gets both, snapped to
 * published values.
 */
export function shapeSense({ type, acuity = null, range = null }) {
  if (UNLIMITED_RANGE_SENSES.has(type)) return { type };
  const published = PUBLISHED_SENSES[type];
  const ranges = published?.ranges ?? ALL_PUBLISHED_SENSE_RANGES;
  return {
    type,
    acuity: MANDATORY_ACUITY_SENSES.has(type) ? "precise" : acuity ?? published?.acuity ?? "imprecise",
    range: Number(range) > 0 ? nearestPublished(Number(range), ranges) : published?.range ?? 60
  };
}

/*
 * Model text for a narrative-only ability must not carry rules. Dice, a DC or
 * a Hit Point or damage amount would read as a working mechanic the module never built,
 * so such an ability is dropped rather than shown.
 */
const NARRATIVE_MECHANICS = /\b\d+d\d+\b|\bDC\s*\d+|\b\d+\s*(?:hit points|hp)\b|\b\d+\s+(?:[a-z]+\s+){0,2}damage\b/i;

/** True when narrative-only text reads like a rule (dice, a DC, Hit Points). */
export function narrativeHasMechanics(text) {
  return NARRATIVE_MECHANICS.test(String(text ?? ""));
}

/**
 * Filter a slugified list against a real allowed-value set (invariant 5:
 * fail closed, never guess). Shared by the IWR/sense/language whitelists.
 */
function filterAllowed(values, allowed, label) {
  const kept = values.filter((v) => allowed.has(v));
  const dropped = values.filter((v) => !allowed.has(v));
  if (dropped.length) console.warn(`simplysf2e | dropped invalid ${label}: ${dropped.join(", ")}`);
  return kept;
}

function scale4(value, fallback = "moderate") {
  return SCALE4.has(value) ? value : fallback;
}
function scale5(value, fallback = "moderate") {
  return SCALE5.has(value) ? value : fallback;
}

/* Name key for matching a strike to a carried weapon: case, punctuation and
 * a trailing "(Commercial)"-style parenthetical don't matter. */
function weaponKey(name) {
  return slugify(String(name ?? "").replace(/\([^)]*\)\s*$/, ""));
}

/**
 * Give a strike the mechanics of the published weapon it is named after.
 * Published sf2e NPCs (packs/sf2e/alien-core-bestiary, e.g. Aeon Guard
 * Trooper's Aeon Rifle and Pulse Gauntlet) copy the carried weapon's damage
 * type, traits, reload/expend and range onto the matching melee item; only
 * the attack bonus and damage dice come from the creature's level. So the
 * weapon's values replace the model's guesses here, and the GM Core scales
 * still set the numbers. Traits go through the same npcAttackTraits filter as
 * model-written ones.
 * @param {object} strike   normalized concept strike
 * @param {object} weapon   published weapon data ({system: {damage, traits, range, reload, expend}})
 * @param {Set<string>|null} [allowedTraits]  defaults to CONFIG.PF2E.npcAttackTraits
 * @returns {object} a new strike
 */
export function strikeFromWeapon(strike, weapon, allowedTraits = null) {
  const system = weapon?.system ?? {};
  const traits = [...(system.traits?.value ?? [])];
  // Published NPCs fire grenades and area weapons (Frag Grenade, Plasma
  // Cannon, Flash Grenade) as a strike with a maximum range and no grenade,
  // area, reload or expend trait. Cones and lines are treated the same way;
  // no published NPC strike shows one. A grenade with no range of its own
  // (Szynegation) can't be shaped like that, so its strike keeps the draft.
  const isArea = traits.some((trait) => trait === "grenade" || /^area-/.test(trait));
  if (isArea && normalizeStrikeRange(system.range) == null) return strike;
  const reload = String(system.reload?.value ?? "");
  if (!isArea && /^\d+$/.test(reload)) traits.push(`reload-${reload}`);
  if (!isArea && Number.isInteger(system.expend) && system.expend > 0) traits.push(`expend-${system.expend}`);
  const allowed = allowedTraits ?? pf2eChoiceSet("npcAttackTraits") ?? new Set();
  let kept = filterAllowed([...new Set(traits)], allowed, "NPC attack traits")
    .filter((trait) => !isArea || (trait !== "grenade" && !/^area-/.test(trait)));
  const damageType = slugify(system.damage?.damageType);
  const validDamage = (pf2eChoiceSet("damageTypes") ?? STRIKE_DAMAGE_TYPES).has(damageType);
  const thrownRange = thrownRangeFromTraits(kept);
  const weaponRange = normalizeStrikeRange(system.range);
  // A weapon with its own range is a ranged weapon; one without fights in
  // melee unless the model chose to throw a thrown weapon.
  const type = weaponRange != null ? "ranged" : strike.type === "ranged" && thrownRange != null ? "ranged" : "melee";
  // pf2e melee/document.ts gives any strike with a thrown-N trait a range,
  // which makes it ranged; published melee strikes of thrown weapons
  // (Ichor Lord's Aucturnite Chakram) leave the trait off.
  if (type === "melee") kept = kept.filter((trait) => !/^thrown-\d+$/.test(trait));
  const result = {
    ...strike,
    type,
    damageType: validDamage ? damageType : strike.damageType,
    traits: kept,
    range: type === "ranged" ? weaponRange ?? thrownRange : null
  };
  if (isArea && type === "ranged") result.rangeMax = true;
  else delete result.rangeMax;
  return result;
}

/**
 * Pair each strike with a carried published weapon whose name ends it
 * ("rusted laser pistol" uses the Laser Pistol), longest name first, and
 * rebuild the strike from that weapon. Strikes with no matching weapon
 * (claws, jaws) keep their validated draft values.
 * @param {object[]} strikes
 * @param {{names: string[], weapon: object}[]} weapons
 * @param {Set<string>|null} [allowedTraits]
 */
export function alignStrikesToWeapons(strikes, weapons, allowedTraits = null) {
  const keyed = weapons
    .flatMap(({ names, weapon }) => names.map((name) => ({ key: weaponKey(name), weapon })))
    .filter(({ key }) => key)
    .sort((a, b) => b.key.length - a.key.length);
  return strikes.map((strike) => {
    // The weapon name must end the strike name, so "rusted laser pistol"
    // matches but "pistol whip" does not. A name like "plasma cannon blast"
    // then keeps its validated draft values, which is the safe side.
    const key = weaponKey(strike.name);
    const match = keyed.find((w) => key === w.key || key.endsWith(`-${w.key}`));
    return match ? strikeFromWeapon(strike, match.weapon, allowedTraits) : strike;
  });
}

/**
 * Coerce whatever the AI returned into a well-formed concept. Guarantees every
 * field downstream code touches exists and has a legal value.
 */
/**
 * Template abilities (area blast, aura) are the module's own: two with the same name on one
 * creature would share a slug on the actor, so a repeated name gets " 2", " 3", ... (only on collision).
 */
/**
 * A creature has each published ability once: a second draft of the same glossary
 * name is dropped before the 6-slot cap, so it cannot waste a slot or be merged onto
 * the first draft. Templates keep their own names (uniqueTemplateNames).
 */
function dedupeGlossaryDrafts(abilities) {
  const seen = new Set();
  return abilities.filter((ability) => {
    const glossary = ability.glossary ? String(ability.glossary).trim().toLowerCase() : "";
    if (!glossary || normalizeAreaBlast(ability) || normalizeAura(ability)) return true;
    if (seen.has(glossary)) {
      console.warn(`simplysf2e | duplicate glossary ability "${ability.glossary}" dropped: a creature has it once`);
      return false;
    }
    seen.add(glossary);
    return true;
  });
}

function uniqueTemplateNames(abilities) {
  const used = new Set();
  return abilities.map((ability) => {
    if (!isModuleTemplate(ability)) return ability;
    let name = ability.name;
    if (used.has(name)) {
      let n = 2;
      while (used.has(`${ability.name} ${n}`)) n += 1;
      name = `${ability.name} ${n}`;
    }
    used.add(name);
    return name === ability.name ? ability : { ...ability, name };
  });
}

export function normalizeConcept(raw, { level, rarity }) {
  const c = typeof raw === "object" && raw !== null ? raw : {};
  const clampedLevel = Math.min(Math.max(Math.round(Number(level) || 0), T.MIN_LEVEL), T.MAX_LEVEL);

  const abilities = {};
  for (const key of ["str", "dex", "con", "int", "wis", "cha"]) {
    abilities[key] = scale4(c.abilityScales?.[key], "moderate");
  }

  const speeds = (Array.isArray(c.speeds) ? c.speeds : [])
    .filter((s) => SPEED_TYPES.has(s?.type) && Number(s?.value) > 0)
    .map((s) => ({ type: s.type, value: nearestPublished(Number(s.value), PUBLISHED_SPEEDS[s.type]) }));
  if (!speeds.length) speeds.push({ type: "land", value: 25 });

  const strikes = (Array.isArray(c.strikes) ? c.strikes : [])
    .filter((s) => s?.name)
    .slice(0, 4)
    .map((s) => {
      const traits = filterStrikeValues(
        (Array.isArray(s.traits) ? s.traits : []).map(slugify).filter(Boolean),
        "npcAttackTraits", new Set(), "NPC attack traits"
      );
      // PF2e itself gives thrown attacks their range from the trait during
      // preparation. Use that same source here so preview/manifest data and
      // the created document cannot disagree about a valid thrown increment.
      const thrownRange = thrownRangeFromTraits(traits);
      const type = s.type === "ranged" || thrownRange != null ? "ranged" : "melee";
      const damageType = slugify(s.damageType);
      const validDamageType = (pf2eChoiceSet("damageTypes") ?? STRIKE_DAMAGE_TYPES).has(damageType)
        ? damageType : "bludgeoning";
      if (damageType && damageType !== validDamageType) {
        console.warn(`simplysf2e | dropped invalid strike damage type: ${damageType}`);
      }
      return {
        name: String(s.name),
        type,
        attackScale: scale4(s.attackScale, "high"),
        damageScale: scale4(s.damageScale, "high"),
        damageType: validDamageType,
        traits,
        range: type === "ranged" ? thrownRange ?? normalizeStrikeRange(s.range) : null,
        attackEffects: filterStrikeValues(
          (Array.isArray(s.attackEffects) ? s.attackEffects : []).map(slugify).filter(Boolean),
          "attackEffects", ATTACK_EFFECTS, "NPC attack effects"
        )
      };
    });
  if (!strikes.length) {
    strikes.push({
      name: "fist", type: "melee", attackScale: "high", damageScale: "high",
      damageType: "bludgeoning", traits: ["agile"], range: null, attackEffects: []
    });
  }

  // PF2e's hard ceiling is rank 10 — a level 21-24 creature's naive
  // ceil(level/2) would compute 11-12, which doesn't exist as a spell rank.
  const maxSpellRank = Math.min(10, Math.max(1, Math.ceil(clampedLevel / 2)));
  let spellcasting = null;
  if (c.spellcasting && TRADITIONS.has(c.spellcasting.tradition)) {
    // Spells may be empty at this point; the grounded compendium selection
    // pass fills the final list, and empty spellcasting is dropped after it.
    const spells = (Array.isArray(c.spellcasting.spells) ? c.spellcasting.spells : [])
      .filter((s) => s?.name)
      .map((s) => ({
        name: String(s.name),
        rank: Math.min(Math.max(Math.round(Number(s.rank) || 0), 0), maxSpellRank)
      }));
    spellcasting = {
      tradition: c.spellcasting.tradition,
      dcScale: ["extreme", "high", "moderate"].includes(c.spellcasting.dcScale)
        ? c.spellcasting.dcScale : "high",
      maxRank: maxSpellRank,
      spells
    };
    // Spell themes drafted with the concept; refineSpells searches the spell list with them
    // and asks for them in a separate request only when the draft carried none.
    const keywords = searchKeywords(c.spellcasting.keywords);
    if (keywords.length) spellcasting.keywords = keywords;
  }

  // Traits are AI-free-invented; validate against the real installed PF2e
  // trait list (CONFIG.PF2E.creatureTraits, same "derive from real data"
  // discipline as abilities/feats/spells/equipment) when that global exists.
  const draftTraits = (Array.isArray(c.traits) ? c.traits : []).map(slugify).filter(Boolean);
  let validTraits = draftTraits;
  if (typeof CONFIG !== "undefined" && CONFIG.PF2E?.creatureTraits) {
    validTraits = draftTraits.filter((t) => t in CONFIG.PF2E.creatureTraits);
    const dropped = draftTraits.filter((t) => !(t in CONFIG.PF2E.creatureTraits));
    if (dropped.length) console.warn(`simplysf2e | dropped invalid creature traits: ${dropped.join(", ")}`);
  }

  return {
    name: String(c.name || "Unnamed Creature").slice(0, 120),
    blurb: String(c.blurb ?? ""),
    description: String(c.description ?? ""),
    readAloud: String(c.readAloud ?? ""),
    recallKnowledge: String(c.recallKnowledge ?? ""),
    level: clampedLevel,
    adjustment: c.adjustment === "elite" || c.adjustment === "weak" ? c.adjustment : null,
    rarity: RARITIES.has(rarity) ? rarity : RARITIES.has(c.rarity) ? c.rarity : "common",
    size: SIZES.has(c.size) ? c.size : "med",
    traits: validTraits,
    languages: filterAllowed(
      (Array.isArray(c.languages) ? c.languages : []).map(slugify).filter(Boolean),
      LANGUAGE_TYPES, "creature languages"
    ),
    abilityScales: abilities,
    acScale: scale4(c.acScale),
    hpScale: ["high", "moderate", "low"].includes(c.hpScale) ? c.hpScale : "moderate",
    perceptionScale: scale5(c.perceptionScale),
    saveScales: {
      fortitude: scale5(c.saveScales?.fortitude),
      reflex: scale5(c.saveScales?.reflex),
      will: scale5(c.saveScales?.will)
    },
    speeds,
    senses: (Array.isArray(c.senses) ? c.senses : [])
      .filter((s) => s?.type)
      .map((s) => ({
        type: slugify(s.type),
        acuity: ["precise", "imprecise", "vague"].includes(s.acuity) ? s.acuity : null,
        range: Number(s.range) > 0 ? Number(s.range) : null
      }))
      .filter((s) => {
        if (SENSE_TYPES.has(s.type)) return true;
        console.warn(`simplysf2e | dropped invalid creature sense: ${s.type}`);
        return false;
      })
      .map(shapeSense),
    skills: (Array.isArray(c.skills) ? c.skills : [])
      .filter((s) => s?.name)
      .filter((s) => {
        if (slugify(s.name) !== "perception") return true;
        console.warn("simplysf2e | dropped Perception from skills: perceptionScale owns that statistic");
        return false;
      })
      .slice(0, 8)
      .map((s) => ({ name: String(s.name), scale: scale4(s.scale, "high") })),
    strikes,
    specialAbilities: uniqueTemplateNames(dedupeGlossaryDrafts((Array.isArray(c.specialAbilities) ? c.specialAbilities : [])
      .filter((a) => a?.name))
      .slice(0, 6)
      .map((a) => {
        // A valid area-blast template is built from enums (ability-templates.mjs).
        // Its flavor is dropped when it names dice, a DC or Hit Points.
        const areaBlast = normalizeAreaBlast(a);
        const aura = areaBlast ? null : normalizeAura(a);
        const targeted = areaBlast || aura ? null : normalizeTargeted(a);
        const template = Boolean(areaBlast || aura || targeted);
        // "cost" is an enum word (the AI never writes a number); actionType/actions are
        // still read for older stored concepts and for picks merged from a draft.
        const cost = costAction(a.cost);
        const rawDescription = String(a.description ?? "");
        return {
        name: String(a.name),
        // A valid template is built from enums: a glossary name would only route it past the template.
        glossary: template ? null : (a.glossary ? String(a.glossary) : null),
        candidate: a.candidate?.packId && a.candidate?._id ? a.candidate : null,
        narrative: Boolean(a.narrative),
        actionType: cost?.actionType ?? (["action", "reaction", "free", "passive"].includes(a.actionType) ? a.actionType : "passive"),
        actions: cost ? cost.actions : ([1, 2, 3].includes(Number(a.actions)) ? Number(a.actions) : null),
        areaBlast,
        aura,
        targeted,
        description: template && (narrativeHasMechanics(rawDescription) || /[@\[\]{}]/.test(rawDescription)) ? "" : rawDescription,
        abilityDcScale: ABILITY_DC_SCALES.includes(a.abilityDcScale) ? a.abilityDcScale : null,
        damageType: ABILITY_DAMAGE_TYPES.includes(a.damageType) ? a.damageType : null,
        traits: (Array.isArray(a.traits) ? a.traits : []).map(slugify).filter(Boolean)
        };
      })),
    spellcasting,
    // Focus spells ride on the normal spellcasting DC (v1 scope: focus-only
    // creatures are unsupported), so force [] when spellcasting is absent —
    // defense in depth against the AI ignoring the schema's own gate. Cap at
    // 3 AFTER filtering (the hard focus-pool ceiling), same as the PC path.
    focusSpells: !spellcasting ? [] : (Array.isArray(c.focusSpells) ? c.focusSpells : [])
      .map((s) => {
        const name = typeof s === "string" ? s.trim() : String(s?.name ?? "").trim();
        const candidate = s?.candidate?.packId && s?.candidate?._id ? s.candidate : null;
        return name ? { name, ...(candidate ? { candidate } : {}) } : null;
      })
      .filter(Boolean)
      .slice(0, 3),
    feats: (Array.isArray(c.feats) ? c.feats : [])
      .map((feat) => {
        const name = typeof feat === "string" ? feat.trim() : String(feat?.name ?? "").trim();
        const candidate = feat?.candidate?.packId && feat?.candidate?._id ? feat.candidate : null;
        return name ? { name, ...(candidate ? { candidate } : {}) } : null;
      })
      .filter(Boolean).slice(0, 3),
    equipment: (Array.isArray(c.equipment) ? c.equipment : [])
      .map((e) => {
        if (typeof e === "string" && e) return { name: e, quantity: 1, value: 0 };
        if (e?.name) {
          return {
            name: String(e.name),
            quantity: Math.min(Math.max(Math.round(Number(e.quantity) || 1), 1), 10),
            value: Math.max(Number(e.value) || 0, 0)
          };
        }
        return null;
      })
      // Currency belongs in loot only; drop any that slip into equipment
      // (parseCoins maps credits/UPB and leftover gold-piece language).
      .filter((e) => e && !parseCoins(e.name))
      .slice(0, 12),
    loot: normalizeLoot(c.loot),
    resistances: filterAllowed(
      (Array.isArray(c.resistances) ? c.resistances : []).map((r) => slugify(r?.type ?? r)).filter(Boolean),
      RESISTANCE_TYPES, "resistance types"
    ).slice(0, 4),
    weaknesses: filterAllowed(
      (Array.isArray(c.weaknesses) ? c.weaknesses : []).map((w) => slugify(w?.type ?? w)).filter(Boolean),
      WEAKNESS_TYPES, "weakness types"
    ).slice(0, 4),
    immunities: filterAllowed(
      (Array.isArray(c.immunities) ? c.immunities : []).map(slugify).filter(Boolean),
      IMMUNITY_TYPES, "immunity types"
    ).slice(0, 8)
  };
}

/**
 * Coerce a raw AI loot array into {name, quantity} entries. Currency entries
 * are folded onto Credstick/UPB (gold-piece language converts through cited
 * denomination rates); everything else keeps the equipment quantity cap.
 */
export function normalizeLoot(raw) {
  return (Array.isArray(raw) ? raw : [])
    .map((e) => {
      const name = typeof e === "string" ? e : e?.name;
      if (!name) return null;
      const quantity = Math.max(Math.round(Number(e?.quantity) || 1), 1);
      const value = Math.max(Number(e?.value) || 0, 0);
      const candidate = e?.candidate?.packId && e?.candidate?._id ? e.candidate : null;
      const scrollCandidate = e?.scrollCandidate?.packId && e?.scrollCandidate?._id ? e.scrollCandidate : null;
      const coins = parseCoins(name);
      if (coins) {
        return { name: coins.name, quantity: currencyQuantity(coins, quantity), value: CREDIT_UNIT_GP };
      }
      return {
        name: String(name), quantity: Math.min(quantity, 10), value,
        ...(candidate ? { candidate } : {}), ...(scrollCandidate ? { scrollCandidate } : {})
      };
    })
    .filter(Boolean)
    .slice(0, 24); // fits LOOT_GUIDE's hoard guidance (~12-20 items) with headroom, still bounds runaway output
}

/**
 * Recognize spell-consumable loot like "Spell Gem of Fireball (Rank 3)". sf2e's
 * only spell consumable is the spell gem (v14-dev
 * src/scripts/config/spell-consumables.ts); a PF2e-style "Scroll of X" draft
 * is read the same way and built as a spell gem.
 */
export function parseScroll(name) {
  const match = /^\s*(?:scroll|spell gem) of\s+(.+?)\s*(?:\(\s*rank\s*(\d+)\s*\))?\s*$/i.exec(String(name ?? ""));
  if (!match) return null;
  return { spellName: match[1], rank: match[2] ? Number(match[2]) : null };
}

/**
 * Resolve loot names against the equipment packs. Loot may sit a little above
 * the creature's level — treasure rewards run ahead of encounter level.
 * Spell gems resolve their SPELL instead (sf2e ships only blank rank
 * templates); the gem is assembled from the rank template at creation.
 *
 * Each returned entry carries `resolvedValue`: the real per-unit gp price of
 * the matched compendium item (or the rank template, for spell gems), falling
 * back to the AI's own estimate when nothing matched or the match has no
 * price. The treasure-budget enforcement sums these, so real prices beat the
 * AI's guesses wherever a real item resolved. A runed name resolves to its
 * BASE item, so the runes' own real price is added on top (see runes.runeGp) —
 * otherwise a "+1 striking longsword" budgets as a 1 gp longsword while the
 * sheet renders a ~1,000 gp item, and the coin padding overshoots wildly.
 */
export async function resolveLoot(concept, { exactContent = false, skipped = null } = {}) {
  const loot = [];
  for (const { name, quantity, value, candidate, scrollCandidate } of concept.loot) {
    // Currency is module-built from cited credstick/UPB templates, not
    // AI-selected equipment. Always resolve even under exactContent.
    const coins = parseCoins(name);
    if (coins) {
      const resolved = resolveCurrencyTemplate(coins.name);
      if (!resolved) {
        console.warn(`simplysf2e | dropped currency loot "${name}": cited ${coins.name} template is unusable`);
        continue;
      }
      loot.push({
        name: coins.name, quantity, value, runes: dropUncitedRunePrefix(coins.name).runes,
        entry: resolved.entry, resolvedValue: resolved.resolvedValue
      });
      continue;
    }
    const scroll = parseScroll(name);
    if (scroll) {
      let entry = null;
      if (isIssuedCandidate(scrollCandidate, getPacksFor("spells"))) {
        const doc = await getDocument(scrollCandidate);
        if (doc?.type === "spell" && !(doc.system?.traits?.value ?? []).includes("cantrip") && !doc.system?.ritual) {
          entry = scrollCandidate;
        }
      } else if (!exactContent) {
        entry = await findEntry(getPacksFor("spells"), scroll.spellName, (e) =>
          e.type === "spell" && !(e.system?.traits?.value ?? []).includes("cantrip") && !e.system?.ritual
        );
      }
      if (!entry && skipUnmatched(exactContent, skipped, "loot", name, quantity)) continue;
      // An issued ref has no `system`; read the spell's real rank from its index entry.
      const spellInfo = entry ? (entry.system ? entry : await getIndexEntry(entry)) : null;
      const baseRank = spellInfo?.system?.level?.value ?? 1;
      const rank = Math.min(Math.max(scroll.rank ?? baseRank, baseRank), 10);
      // A spell gem's real price lives on the rank template it will be built
      // from at creation (there is no premade gem to price).
      const templateDoc = await getDocument(await findSpellGemTemplate(rank));
      // buildLootItems throws at Create when the rank template is missing, so
      // resolve must reach the same decision: drop the pick here, fail closed.
      if (entry && !templateDoc) {
        console.warn(`simplysf2e | spell gem "${name}": no rank ${rank} spell gem template installed`);
        skipUnmatched(true, skipped, "loot", name, quantity);
        continue;
      }
      const templateGp = priceToGp(templateDoc?.system?.price?.value);
      loot.push({
        name, quantity, value, runes: dropUncitedRunePrefix(name).runes, entry, scroll: { rank },
        resolvedValue: templateGp > 0 ? templateGp : creditsToGp(value)
      });
      continue;
    }
    // Loot may sit up to 2 levels above the creature. SF2e tech/analog items
    // use published grades, not PF2e fundamental-rune prefixes (v14-dev
    // Migration942EquipmentGrade). Drop an uncited prefix and match the base.
    const maxLevel = Math.max(concept.level + 2, 0);
    const stripped = dropUncitedRunePrefix(name);
    if (stripped.dropped) {
      console.warn(`simplysf2e | ignored uncited fundamental-rune prefix on loot "${name}"`);
    }
    const entry = isIssuedCandidate(candidate, getPacksFor("equipment"))
      ? candidate : (exactContent ? null : await findEntry(
        getPacksFor("equipment"),
        stripped.name,
        (e) => (e.system?.level?.value ?? 0) <= maxLevel
      ));
    const runes = stripped.runes;
    let resolvedValue = creditsToGp(value);
    if (entry) {
      const doc = await getDocument(entry);
      const gp = unitPriceGp(doc);
      if (gp > 0) resolvedValue = gp + await runeGp(runes, entry.type);
      else if (hasRunes(runes)) resolvedValue = creditsToGp(value) + await runeGp(runes, entry.type);
    }
    if (!entry && skipUnmatched(exactContent, skipped, "loot", stripped.dropped ? stripped.name : name, quantity)) continue;
    loot.push({ name: stripped.dropped ? stripped.name : name, quantity, value, runes, entry, resolvedValue });
  }
  return loot;
}

/** Total gp value of a resolved loot list (per-unit resolvedValue × quantity). */
export function lootValueGp(loot) {
  return (Array.isArray(loot) ? loot : []).reduce(
    (sum, l) => sum + (Number(l?.resolvedValue) || 0) * (Number(l?.quantity) || 1),
    0
  );
}

const coinUnitGp = (line) => {
  const coins = parseCoins(line.name);
  if (!coins) return 0;
  const resolved = Number(line.resolvedValue) || 0;
  return resolved > 0 ? resolved : CREDIT_UNIT_GP;
};

/**
 * Nudge a resolved loot list toward the target gp budget (from
 * tables.treasureBudget). Only fungible currency entries flex: if the haul
 * is more than ~20% short, credits are added (or a Credstick line is
 * created) to close the gap; if more than ~20% over, currency quantities
 * shrink, largest unit first. Named items are NEVER deleted or shrunk to
 * hit a budget — with no currency left to trim, an overshoot just gets a
 * console note. Defensive by design: any failure returns the loot unchanged
 * rather than blocking actor creation.
 */
export async function applyTreasureBudget(loot, targetGp) {
  try {
    if (!Array.isArray(loot) || !Number.isFinite(targetGp) || targetGp <= 0) return loot;
    const total = lootValueGp(loot);
    if (total >= targetGp * 0.8 && total <= targetGp * 1.2) return loot;

    if (total < targetGp * 0.8) {
      const gap = targetGp - total;
      const credits = loot.find((l) => parseCoins(l.name)?.name === "Credstick");
      if (credits) {
        const unit = coinUnitGp(credits) || CREDIT_UNIT_GP;
        const wanted = credits.quantity + Math.max(Math.round(gap / unit), 1);
        if (wanted > CURRENCY_ITEM_MAX) console.warn("simplysf2e | treasure-budget credit padding clamped at", CURRENCY_ITEM_MAX, "credits (target", targetGp, "gp)");
        credits.quantity = Math.min(wanted, CURRENCY_ITEM_MAX);
      } else {
        const resolved = resolveCurrencyTemplate("Credstick");
        if (!resolved) {
          console.warn("simplysf2e | treasure-budget credit padding skipped: cited Credstick template is unusable");
          return loot;
        }
        const unit = resolved.resolvedValue || CREDIT_UNIT_GP;
        const wanted = Math.max(Math.round(gap / unit), 1);
        if (wanted > CURRENCY_ITEM_MAX) console.warn("simplysf2e | treasure-budget credit padding clamped at", CURRENCY_ITEM_MAX, "credits (target", targetGp, "gp)");
        loot.push({
          name: "Credstick",
          quantity: Math.min(wanted, CURRENCY_ITEM_MAX),
          value: unit,
          runes: parseRunes("Credstick"),
          entry: resolved.entry,
          resolvedValue: unit
        });
      }
      return loot;
    }

    // Overshoot: trim coins, biggest denomination first, never below zero.
    let excess = total - targetGp;
    const coinLines = loot.filter((l) => parseCoins(l.name)).sort((a, b) => coinUnitGp(b) - coinUnitGp(a));
    for (const line of coinLines) {
      if (excess <= 0) break;
      const unit = coinUnitGp(line);
      if (unit <= 0) continue;
      const removable = Math.min(Number(line.quantity) || 0, Math.floor(excess / unit));
      if (removable <= 0) continue;
      line.quantity -= removable;
      excess -= removable * unit;
    }
    if (excess > targetGp * 0.2) {
      console.debug(`simplysf2e | loot is ~${gpToCredits(excess)} credits over the treasure budget with no coins left to trim — named items are never removed to hit a budget`);
    }
    // Drop coin lines trimmed all the way to zero.
    return loot.filter((l) => !(parseCoins(l.name) && (Number(l.quantity) || 0) <= 0));
  } catch (err) {
    console.warn("simplysf2e | treasure-budget enforcement failed, leaving loot unchanged", err);
    return loot;
  }
}

/**
 * Decide whether an embedded NPC spell needs `location.heightenedLevel` set
 * so it groups under the AI-assigned (possibly heightened) rank instead of
 * falling back to its own base rank. Returns the rank to record, or null
 * when nothing should be written (cantrip, or rank matches the base rank —
 * matching real bestiary data convention of only recording a heightened
 * level when one actually applies).
 * @param {object} spellSystemData  the spell doc's `system` data (post toItemData)
 * @param {number} assignedRank     the rank resolveConcept clamped the AI's pick to
 * @returns {number|null}
 */
export function heightenedLevelFor(spellSystemData, assignedRank) {
  const isCantrip = (spellSystemData?.traits?.value ?? []).includes("cantrip");
  if (isCantrip) return null;
  const baseRank = spellSystemData?.level?.value ?? 0;
  if (assignedRank === baseRank) return null;
  return assignedRank;
}

// v14-dev src/module/item/spell/values.ts:
// const MAGIC_TRADITIONS = new Set(["arcane", "divine", "occult", "primal"] as const);
const MAGIC_TRADITIONS = new Set(["arcane", "divine", "occult", "primal"]);

const RANK_ORDINALS = ["1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th", "10th"];

/**
 * Find the blank spell gem template for a rank. v14-dev
 * src/scripts/config/spell-consumables.ts lists sf2e's only spell consumable,
 * "spell-gem", with one template per rank (e.g. rank 1:
 * "Compendium.sf2e.equipment.Item.R6LuVXimv1Hh8ehE", named
 * "Spell Gem (1st-Rank Spell)" in packs/sf2e/equipment/consumables/spell-gems).
 */
async function findSpellGemTemplate(rank) {
  const ordinal = RANK_ORDINALS[rank - 1] ?? "1st";
  return findEntry(getPacksFor("equipment"), `Spell Gem (${ordinal}-Rank Spell)`, (e) => e.type === "consumable");
}

/**
 * Assemble a spell gem the way the system's createConsumableFromSpell does
 * (v14-dev src/module/item/consumable/spell-consumables.ts): clone the rank
 * template, merge the spell's traits and rarity, drop "magical" when a
 * tradition trait is present, name it from the "spell-gem" nameTemplate
 * ("Spell Gem of {name} (Rank {level})"), link the spell above the template
 * description, and embed the spell heightened to the gem's rank.
 * @param {object} spellEntry  index entry of the spell (from resolveLoot)
 * @param {number} rank        rank the gem casts the spell at
 * @returns {Promise<object|null>} item data, or null when spell/template is missing
 */
export async function buildSpellGemItem(spellEntry, rank) {
  const spellDoc = await getDocument(spellEntry);
  if (!spellDoc) return null;
  const templateDoc = await getDocument(await findSpellGemTemplate(rank));
  if (!templateDoc) return null;
  const data = toItemData(templateDoc);
  const spell = spellDoc.toObject();
  spell._id = foundry.utils.randomID();
  spell.system.location = { ...(spell.system.location ?? {}), value: null, heightenedLevel: rank };
  data.name = `Spell Gem of ${spellDoc.name} (Rank ${rank})`;
  data.system.spell = spell;

  data.system.traits ??= { value: [] };
  const traits = [...new Set([...(data.system.traits.value ?? []), ...(spellDoc.system?.traits?.value ?? [])])];
  if (traits.includes("magical") && traits.some((t) => MAGIC_TRADITIONS.has(t))) traits.splice(traits.indexOf("magical"), 1);
  data.system.traits.value = traits.sort();
  data.system.traits.rarity = spellDoc.system?.traits?.rarity ?? data.system.traits.rarity;

  const sourceId = spellDoc.uuid ?? spellEntry?.uuid;
  const link = sourceId ? `@UUID[${sourceId}]{${esc(spellDoc.name)}}` : esc(spellDoc.name);
  data.system.description ??= { value: "" };
  data.system.description.value = `<p>${link}</p><hr />${data.system.description.value ?? ""}`;
  return data;
}

/**
 * Fallback for loot with no compendium match: a custom treasure item carrying
 * the AI's estimated value, so the haul keeps its worth instead of vanishing.
 */
export function customTreasureItem(name, quantity, value) {
  const gp = Math.max(Math.round(creditsToGp(value)), 0);
  const item = {
    name: capitalized(name),
    type: "treasure",
    img: "icons/svg/item-bag.svg",
    system: {
      price: { value: { gp } },
      description: { value: `<p>${game.i18n.localize("SIMPLYSF2E.Loot.CustomItem")}</p>` }
    }
  };
  if (quantity > 1) item.system.quantity = quantity;
  return item;
}

/**
 * Fallback for carried equipment with no compendium match: a custom gear item
 * (type "equipment", not "treasure") at the AI's estimated price, so gear the
 * creature should be carrying doesn't silently vanish or masquerade as coins.
 */
export function customEquipmentItem(name, quantity, value) {
  const gp = Math.max(Math.round(creditsToGp(value)), 0);
  const item = {
    name: capitalized(name),
    type: "equipment",
    img: "icons/svg/item-bag.svg",
    system: {
      price: { value: { gp } },
      description: { value: `<p>${game.i18n.localize("SIMPLYSF2E.Equipment.CustomItem")}</p>` }
    }
  };
  if (quantity > 1) item.system.quantity = quantity;
  return item;
}

/**
 * Why a fillable blank cannot be filled for this creature, or null (FIX-B5).
 * A dry run of the build-time fill on the loaded document, so resolve and build
 * share one decision. The concept's strikes have no damage formula yet (the
 * build computes it), so a placeholder "1d4" stands in for the dry run only;
 * the build fills with the built strikes' real damage.
 */
function fillDryRunBlocker(item, doc, ability, concept) {
  const reason = fillBlocker(item, { level: concept.level, size: concept.size, strikes: concept.strikes ?? [] });
  if (reason) return reason;
  if (!doc) return "its published text could not be read";
  const dryStrikes = (concept.strikes ?? []).filter((s) => s.type !== "ranged").map((s) => ({ name: s.name, type: "melee", damage: "1d4" }));
  const filled = fillPlaceholderAbility(toItemData(doc), {
    level: concept.level, size: concept.size, strikes: dryStrikes,
    abilityDcScale: ability.abilityDcScale, damageType: ability.damageType
  });
  return filled ? null : "published text does not match the expected blanks";
}

/**
 * One ability's resolve decision. resolveConcept and the single-ability reroll
 * (rerollAbilityInto) both call it, so the early check and the reroll apply one rule.
 * Returns {ability, entry}, or null when the ability is dropped.
 */
export async function resolveAbilityPick(ability, concept, { exactContent = false } = {}) {
  // An area blast is built by createActor from its enum spec: no compendium entry, not narrative.
  if (isModuleTemplate(ability)) {
    // Dry run of the build (same call as createActor), so early and late decisions match.
    if (buildModuleTemplate(ability, { level: concept.level })) return { ability, entry: null };
    console.warn(`simplysf2e | "${ability.name}" could not be built as a module template for this creature (level ${concept.level})`);
    if (narrativeHasMechanics(ability.description)) {
      console.warn(`simplysf2e | dropped "${ability.name}": it is not a valid template and its text names dice, a DC or Hit Points`);
      return null;
    }
    return { ability: withoutTemplate(ability), entry: null };
  }
  let entry = null;
  if (isIssuedCandidate(ability.candidate, getPacksFor("abilities"))) {
    entry = ability.candidate;
  } else if (!exactContent) {
    if (ability.glossary) entry = await findEntry(getPacksFor("abilities"), ability.glossary, (e) => e.type === "action");
    if (!entry) entry = await findEntry(getPacksFor("abilities"), ability.name, (e) => e.type === "action");
  }
  let kept = ability;
  // A published ability with blank values (I-ZERO) or one that cannot be read
  // is never cloned. Its thematic text stays narrative-only when it names no numbers.
  if (entry) {
    const state = await placeholderState(entry);
    // The loaded document carries the name and slug; a selector's candidate ref has neither.
    const doc = placeholderDocFor(entry);
    const item = doc ?? entry;
    // A fillable blank is kept if this creature can take its fill (createActor fills it);
    // otherwise it is treated like any other blank ability.
    const unfillable = state === "blank" && isFillableEntry(item)
      ? fillDryRunBlocker(item, doc, ability, concept)
      : null;
    if (unfillable) console.warn(`simplysf2e | "${ability.name}" cannot be filled for this creature: ${unfillable}`);
    if (state !== "clean" && !(state === "blank" && isFillableEntry(item) && !unfillable)) {
      entry = null;
      if (state === "blank" && !unfillable) {
        if (narrativeHasMechanics(ability.description)) {
          console.warn(`simplysf2e | dropped "${ability.name}": its glossary ability has blank published values and its text names dice, a DC or Hit Points`);
        } else {
          console.warn(`simplysf2e | "${ability.name}" has blank published values in the glossary; kept as narrative only`);
        }
      }
      if (!narrativeHasMechanics(ability.description)) kept = { ...ability, narrative: true };
    }
  }
  return { ability: kept, entry };
}

/**
 * Single-ability reroll: the slot at `index` takes `candidate` and goes through the
 * same resolve decision as resolveConcept. Returns the new concept and its resolved
 * list, or null when the replacement is dropped (the caller keeps the old pick).
 */
export async function rerollAbilityInto(concept, resolved, { index, candidate, exactContent = false }) {
  const target = concept.specialAbilities[index];
  // resolved.abilities holds only the abilities that survived resolve, so the slot is looked up by its tag.
  const hasSlots = resolved.abilities.some((record) => typeof record.slot === "number");
  const at = hasSlots ? resolved.abilities.findIndex((record) => record.slot === index) : index;
  if (at < 0) return null;
  const replaced = applyRerollPick(concept, { kind: "ability", index, candidate });
  // The slot's draft DC scale and damage type survive the reroll (refine's withDraft fields).
  const replacement = {
    ...replaced.specialAbilities[index],
    abilityDcScale: target?.abilityDcScale ?? null,
    damageType: target?.damageType ?? null
  };
  const next = { ...replaced, specialAbilities: replaced.specialAbilities.map((a, i) => (i === index ? replacement : a)) };
  const picked = await resolveAbilityPick(next.specialAbilities[index], next, { exactContent });
  // A replacement that cannot be used (a blocked fill, unreadable text) keeps the old pick.
  if (!picked?.entry) return null;
  const abilities = [...resolved.abilities];
  abilities[at] = { ...picked, slot: index };
  return { concept: next, resolved: { ...resolved, abilities } };
}

/**
 * Resolve every compendium reference in a concept. Returns lookup results so
 * the preview can show what was found and what will become a custom ability.
 */
export async function resolveConcept(concept, { exactContent = false } = {}) {
  // Carried weapons first: aligning strikes to them can flip a strike melee <-> ranged,
  // and the Trample dry run below must see the strikes createActor will build
  // (neither equipment nor weapon lookup reads strikes or abilities).
  const skippedGear = [];
  const equipment = await resolveEquipment(concept, { exactContent, skipped: skippedGear });
  const weapons = [];
  for (const line of equipment) {
    if (!line.entry) continue;
    const doc = await getDocument(line.entry);
    if (doc?.type === "weapon") weapons.push({ names: [doc.name, line.name], weapon: doc });
  }
  if (weapons.length) concept.strikes = alignStrikesToWeapons(concept.strikes, weapons);

  const abilities = [];
  for (const [slot, ability] of concept.specialAbilities.entries()) {
    const picked = await resolveAbilityPick(ability, concept, { exactContent });
    // The slot tags the record: a dropped ability leaves a gap, so position is not the slot.
    if (picked) abilities.push({ ...picked, slot });
  }

  const spells = [];
  if (concept.spellcasting) {
    for (const spell of concept.spellcasting.spells) {
      const exact = spell.candidate;
      let entry = isIssuedCandidate(exact, getPacksFor("spells"))
        ? exact : (exactContent ? null : await findEntry(getPacksFor("spells"), spell.name, (e) => e.type === "spell"));
      // An issued ref carries only ids; trait and rank reads need the index entry.
      let info = entry?.system ? entry : null;
      if (entry && !info) {
        info = await getIndexEntry(entry);
        if (!info) {
          console.warn(`simplysf2e | spell "${spell.name}": issued candidate has no index entry; treated as unresolved`);
          entry = null;
        }
      }
      // A ranked spell assigned rank 0 (or below its own rank) would be
      // misfiled as a cantrip slot in createActor — clamp to the real rank.
      if (info && !(info.system?.traits?.value ?? []).includes("cantrip")) {
        spell.rank = Math.max(spell.rank, info.system?.level?.value ?? 1);
      }
      spells.push({ spell, entry });
    }
  }

  const feats = [];
  for (const feat of concept.feats) {
    const name = typeof feat === "string" ? feat : feat.name;
    const candidate = feat?.candidate;
    const entry = isIssuedCandidate(candidate, getPacksFor("feats"))
      ? candidate : (exactContent ? null : await findEntry(
        getPacksFor("feats"),
        name,
        (e) => e.type === "feat" && (e.system?.level?.value ?? 0) <= Math.max(concept.level, 1)
      ));
    feats.push({ name, entry });
  }

  // Gated on spellcasting (not just normalize-time): #refineSpells can null
  // out concept.spellcasting after normalizeConcept ran, and focus spells
  // have no DC of their own without it (v1 scope).
  const focusSpells = concept.spellcasting
    ? await resolveFocusSpells(concept.focusSpells ?? [], { exactContent }) : [];

  const loot = await resolveLoot(concept, { exactContent, skipped: skippedGear });

  return { abilities, spells, feats, focusSpells, equipment, loot, skippedGear };
}

/**
 * Exact-content gear with no issued compendium pick is optional, so it is
 * dropped with a warning instead of blocking the whole creature or PC
 * (Invariant 5). The name goes to `skipped` so the preview and completion
 * manifest can still show it as skipped. Legacy non-exact callers keep the
 * entry, which buildEquipmentItems/buildLootItems turn into custom gear.
 * @returns {boolean} true when the caller should drop the entry
 */
function skipUnmatched(exactContent, skipped, category, name, quantity) {
  if (!exactContent) return false;
  console.warn(`simplysf2e | skipped ${category} "${name}": no published compendium match`);
  if (!Array.isArray(skipped)) return true;
  const repeat = skipped.find((item) => item.category === category && item.name === name);
  if (repeat) repeat.quantity += Number(quantity) || 0;
  else skipped.push({ category, name, quantity });
  return true;
}

/**
 * Resolve a concept's carried equipment against the equipment packs. Shared
 * by NPC resolveConcept() and the PC pipeline (pc-builder.mjs), which both
 * carry the same {name, quantity, value} equipment shape and level cap.
 */
export async function resolveEquipment(concept, { exactContent = false, skipped = null } = {}) {
  const equipment = [];
  const maxLevel = Math.max(concept.level, 0);
  for (const { name, quantity, value, candidate } of concept.equipment) {
    // SF2e tech/analog items use published grades (`system.grade`), not PF2e
    // fundamental-rune prefixes. Drop an uncited "+1 striking" prefix and
    // match the published base name.
    const stripped = dropUncitedRunePrefix(name);
    if (stripped.dropped) {
      console.warn(`simplysf2e | ignored uncited fundamental-rune prefix on equipment "${name}"`);
    }
    const entry = isIssuedCandidate(candidate, getPacksFor("equipment"))
      ? candidate : (exactContent ? null : await findEntry(
        getPacksFor("equipment"),
        stripped.name,
        (e) => (e.system?.level?.value ?? 0) <= maxLevel
      ));
    if (!entry && skipUnmatched(exactContent, skipped, "equipment", stripped.dropped ? stripped.name : name, quantity)) continue;
    equipment.push({ name: stripped.dropped ? stripped.name : name, quantity, value, runes: stripped.runes, entry });
  }
  return equipment;
}

/**
 * Total gp value of a resolved equipment list (real base price + real rune
 * price where a compendium entry matched, else the AI's own estimate) —
 * mirrors resolveLoot()'s resolvedValue logic exactly, since resolveEquipment
 * doesn't precompute a resolvedValue field the way resolveLoot does. PC
 * equipment embeds at this real value (buildEquipmentItems), so the PC
 * pipeline deducts this from starting wealth before budgeting loot; NPC gear
 * is free by design and never calls this.
 * @param {object[]} equipment  entries from resolveEquipment()
 * @returns {Promise<number>}
 */
export async function equipmentValueGp(equipment) {
  let total = 0;
  // Same name-dedup rule as buildEquipmentItems({ dedup: true }) — the PC
  // embed drops repeated names (AI pads thin lists), so a duplicate's value
  // must not be deducted from the wealth budget either.
  const seen = new Set();
  for (const { name, quantity, value, runes, entry } of equipment ?? []) {
    const key = slugify(name);
    if (seen.has(key)) continue;
    seen.add(key);
    let unitGp = creditsToGp(value);
    if (entry) {
      const doc = await getDocument(entry);
      const gp = unitPriceGp(doc);
      if (gp > 0) unitGp = gp + await runeGp(runes, entry.type);
      else if (hasRunes(runes)) unitGp = unitGp + await runeGp(runes, entry.type);
    }
    total += unitGp * (Number(quantity) || 1);
  }
  return total;
}

/** Resolved loot/equipment line's total gp value (per-unit resolvedValue/value × quantity). */
function lineGp(line) {
  const unit = Number(line?.resolvedValue ?? line?.value) || 0;
  return unit * (Number(line?.quantity) || 1);
}

/**
 * PC-only cross-bucket dedup: buildEquipmentItems({ dedup: true }) already
 * drops repeated names WITHIN the equipment list, and buildLootItems does the
 * same within loot — but neither checks the other bucket, so the AI listing
 * the same item as both starting gear AND treasure (e.g. a named weapon in
 * both `concept.equipment` and `concept.loot`) ships two physical copies.
 * Drops any loot entry whose slugified name also appears in the resolved
 * equipment list, before treasure budgeting ever sees it — dropping later
 * would let the budget count gp for an item that then vanishes anyway.
 * NPC path never calls this (NPC gear is free by design, separate from
 * dropped loot, and no cross-bucket check has ever applied there).
 * @param {object[]} loot        entries from resolveLoot()
 * @param {object[]} equipment   entries from resolveEquipment()
 * @returns {object[]} loot with equipment-duplicate names removed
 */
export function dedupeLootAgainstEquipment(loot, equipment) {
  if (!Array.isArray(loot)) return loot;
  const equipNames = new Set((Array.isArray(equipment) ? equipment : []).map((e) => slugify(e?.name ?? "")));
  const kept = [];
  for (const line of loot) {
    const key = slugify(line?.name ?? "");
    if (key && equipNames.has(key)) {
      console.warn(`simplysf2e | dropped loot item "${line?.name}" — already carried as starting equipment`);
      continue;
    }
    kept.push(line);
  }
  return kept;
}

/**
 * PC-only budget enforcement for NAMED loot. applyTreasureBudget() only ever
 * flexes coin entries by design (NPC treasure must never lose a named item),
 * so for PCs that leaves AI-named valuable loot (extra runed armor, etc.)
 * free to ship far over the starting-wealth budget. Keeps named (non-coin)
 * entries in ascending resolved-value order for as long as the running total
 * still fits budgetGp, and drops the rest with one summarizing console.warn —
 * ascending order means cheap consumables (potions/spell gems) tend to survive
 * while the priciest overflow items are what gets cut. Coin lines pass
 * through untouched; applyTreasureBudget() handles padding/trimming those
 * afterward against whatever value remains. Never throws: a non-array input
 * or a zero/negative budget just yields an empty named list.
 * @param {object[]} loot     entries from resolveLoot()
 * @param {number} budgetGp   gp-equivalent remaining for loot after equipment (see equipmentValueGp)
 * @returns {object[]} loot with named entries trimmed to fit budgetGp
 */
export function enforceNamedLootBudget(loot, budgetGp) {
  if (!Array.isArray(loot)) return loot;
  const budget = Number.isFinite(budgetGp) ? Math.max(budgetGp, 0) : 0;
  const coinLines = loot.filter((l) => parseCoins(l?.name));
  const named = loot.filter((l) => !parseCoins(l?.name));
  const sorted = [...named].sort((a, b) => lineGp(a) - lineGp(b));
  const kept = [];
  const dropped = [];
  let running = 0;
  for (const line of sorted) {
    const gp = lineGp(line);
    if (running + gp <= budget) {
      kept.push(line);
      running += gp;
    } else {
      dropped.push(line);
    }
  }
  if (dropped.length) {
    const droppedGp = dropped.reduce((sum, l) => sum + lineGp(l), 0);
    console.warn(`simplysf2e | dropped ${dropped.length} named loot item(s) worth ~${gpToCredits(droppedGp)} credits over the PC loot budget (~${gpToCredits(budget)} credits): ${dropped.map((l) => l?.name).join(", ")}`);
  }
  return [...coinLines, ...kept];
}

/**
 * Resolve exact focus-spell candidates against the spell packs. Focus spells carry the
 * "focus" trait and have an EMPTY system.traits.traditions (verified against
 * real pack data, e.g. lay-on-hands.json), so the tradition-filtered
 * getSpellCandidates() can never match one — matched by trait here instead.
 * Shared: used by the PC pipeline (pc-builder.mjs) now, NPC pipeline later.
 * Unmatched names keep a null entry — downstream skips them, same fail-closed
 * treatment as every other unresolved compendium pick in this module.
 * @param {({name: string}|string)[]} names
 * @returns {Promise<{name: string, entry: object|null}[]>}
 */
export async function resolveFocusSpells(names, { exactContent = false } = {}) {
  const resolved = [];
  for (const raw of Array.isArray(names) ? names : []) {
    const name = typeof raw === "string" ? raw : raw?.name;
    if (!name) continue;
    const exact = raw?.candidate;
    let entry = null;
    if (isIssuedCandidate(exact, getPacksFor("spells"))) {
      const doc = await getDocument(exact);
      if (doc?.type === "spell" && (doc.system?.traits?.value ?? []).includes("focus")) entry = exact;
    } else if (!exactContent) {
      entry = await findEntry(
        getPacksFor("spells"),
        name,
        (e) => e.type === "spell" && (e.system?.traits?.value ?? []).includes("focus")
      );
    }
    resolved.push({ name, entry });
  }
  return resolved;
}

/**
 * Compute the numeric stat block written to the actor: always at the
 * concept's base level. Elite/Weak (Alien Core pp. 204/207) is NOT applied
 * here. createActor stores `attributes.adjustment`, and v14-dev
 * npc/document.ts applies it on every prep (level shift, +/-2 to every base
 * modifier, the HP adjustment, strike and spell damage, spell DC/attack).
 * Applying it here too counted it twice. Use adjustedStats() to show what
 * the sheet will display.
 */
export function computeStats(concept) {
  const lv = concept.level;

  const abilities = {};
  for (const [key, scale] of Object.entries(concept.abilityScales)) {
    abilities[key] = T.lookup(T.ABILITY_MODIFIER, lv, scale);
  }
  const spellDC = concept.spellcasting
    ? T.lookup(T.SPELL_DC, lv, concept.spellcasting.dcScale, ["high", "moderate"])
    : null;
  const spellAttack = concept.spellcasting
    ? T.lookup(T.SPELL_ATTACK, lv, concept.spellcasting.dcScale, ["high", "moderate"])
    : null;

  return {
    abilities,
    ac: T.lookup(T.AC, lv, concept.acScale),
    hp: T.lookup(T.HP, lv, concept.hpScale, ["moderate", "low"]),
    perception: T.lookup(T.PERCEPTION_AND_SAVES, lv, concept.perceptionScale),
    saves: {
      fortitude: T.lookup(T.PERCEPTION_AND_SAVES, lv, concept.saveScales.fortitude),
      reflex: T.lookup(T.PERCEPTION_AND_SAVES, lv, concept.saveScales.reflex),
      will: T.lookup(T.PERCEPTION_AND_SAVES, lv, concept.saveScales.will)
    },
    skills: concept.skills.map((s) => ({ ...s, mod: T.lookup(T.SKILL, lv, s.scale) })),
    strikes: concept.strikes.map((s) => ({
      ...s,
      bonus: T.lookup(T.STRIKE_ATTACK, lv, s.attackScale),
      damage: T.lookup(T.STRIKE_DAMAGE, lv, s.damageScale),
      average: T.averageDamage(T.lookup(T.STRIKE_DAMAGE, lv, s.damageScale))
    })),
    spellDC,
    spellAttack,
    resistanceValue: T.lookup(T.RESISTANCE, lv, "minimum", ["maximum"]),
    classDC: {
      extreme: T.lookup(T.SPELL_DC, lv, "extreme"),
      high: T.lookup(T.SPELL_DC, lv, "high"),
      moderate: T.lookup(T.SPELL_DC, lv, "moderate")
    }
  };
}

/**
 * Elite/Weak level, mirroring pf2e v14-dev npc/document.ts prepareBaseData:
 * "Elite: Increase the creature's level by 1; if the creature is -1 or 0,
 * instead increase its level by 2 / Weak: Decrease the creature's level by 1;
 * if the creature is level 1, instead decrease its level by 2".
 */
export function adjustedLevel(level, adjustment) {
  if (adjustment === "elite") return level < 1 ? level + 2 : level + 1;
  if (adjustment === "weak") return level === 1 ? level - 2 : level - 1;
  return level;
}

/**
 * Elite/Weak HP change, a copy of pf2e v14-dev creature/helpers.ts
 * getHpAdjustment (elite: 20+ 30HP, 5~19 20HP, 2~4 15HP, 1 or lower 10HP;
 * weak: 21+ -30HP, 6~20 -20HP, 3~5 -15HP, 1-2 -10HP).
 */
export function hpAdjustment(level, adjustment) {
  if (adjustment === "elite") {
    if (level >= 20) return 30;
    if (level >= 5) return 20;
    if (level >= 2) return 15;
    return 10;
  }
  if (adjustment === "weak") {
    if (level >= 21) return -30;
    if (level >= 6) return -20;
    if (level >= 3) return -15;
    if (level === 1 || level === 2) return -10;
  }
  return 0;
}

/**
 * Current HP of an NPC at full health: stored `hp.max` is the base value and
 * pf2e adds the Elite/Weak change on prep (npc/document.ts applyAdjustment
 * moves `hp.value` by the same amount), so a full-health copy stores the
 * adjusted figure. `level` is the stored (base) level.
 */
export function fullHealthHp(baseMax, level, adjustment) {
  return Math.max(1, baseMax + hpAdjustment(level, adjustment ?? null));
}

function shiftFormula(formula, delta) {
  const m = /^(\d+d\d+)([+-]\d+)?$/.exec(String(formula).replaceAll(" ", ""));
  if (!m) return formula;
  const flat = Number(m[2] ?? 0) + delta;
  return flat === 0 ? m[1] : `${m[1]}${flat > 0 ? "+" : ""}${flat}`;
}

/**
 * Preview-only: the numbers the sheet shows once pf2e applies the stored
 * Elite/Weak adjustment to computeStats() output (npc/document.ts
 * `getNewValue: (base: number) => base + 2` on every base modifier,
 * melee/document.ts +/-2 on the first damage instance, the
 * spellcasting-entry +/-2, and getHpAdjustment on HP). Never persisted.
 */
export function adjustedStats(stats, concept) {
  const adj = concept.adjustment;
  const delta = adj === "elite" ? 2 : adj === "weak" ? -2 : 0;
  if (!delta) return { ...stats, level: concept.level };
  const strikes = stats.strikes.map((strike) => {
    const damage = shiftFormula(strike.damage, delta);
    return { ...strike, bonus: strike.bonus + delta, damage, average: T.averageDamage(damage) };
  });
  return {
    ...stats,
    level: adjustedLevel(concept.level, adj),
    ac: stats.ac + delta,
    hp: Math.max(1, stats.hp + hpAdjustment(concept.level, adj)),
    perception: stats.perception + delta,
    saves: Object.fromEntries(Object.entries(stats.saves).map(([key, value]) => [key, value + delta])),
    skills: stats.skills.map((skill) => ({ ...skill, mod: skill.mod + delta })),
    strikes,
    spellDC: stats.spellDC === null ? null : stats.spellDC + delta,
    spellAttack: stats.spellAttack === null ? null : stats.spellAttack + delta
  };
}

/*
 * Which skills identify a creature, by creature-type trait. Copied from the
 * Starfinder GM Core pg. 54 "Creature Identification" table (sf2e
 * packs/sf2e/journals/gm-screen.json, v14-dev, checked 2026-10-03). pf2e
 * v14-dev src/module/recall-knowledge.ts identifySkills differs only by a
 * "time" row (Occultism) that the SF2e table doesn't have, so a time
 * creature gets no named skill here.
 */
const RECALL_KNOWLEDGE_SKILLS = {
  aberration: ["occultism"], animal: ["nature"], astral: ["occultism"],
  beast: ["arcana", "nature"], celestial: ["religion"], construct: ["arcana", "crafting"],
  dragon: ["arcana"], dream: ["occultism"], elemental: ["arcana", "nature"],
  ethereal: ["occultism"], fey: ["nature"], fiend: ["religion"], fungus: ["nature"],
  humanoid: ["society"], monitor: ["religion"], ooze: ["occultism"], plant: ["nature"],
  robot: ["computers", "crafting"], shade: ["religion"], spirit: ["occultism"],
  undead: ["religion"]
};

/**
 * The Recall Knowledge skills for a concept's creature-type traits, in table
 * order with duplicates removed. Empty when no trait is in the table: the
 * module never picks a skill the rules don't name.
 */
export function recallKnowledgeSkills(traits) {
  return [...new Set((traits ?? []).flatMap((trait) => RECALL_KNOWLEDGE_SKILLS[trait] ?? []))];
}

/**
 * Turn resolved equipment into embeddable item data: real compendium clones
 * with quantities, fundamental runes and sensible carry states applied;
 * anything unmatched becomes a custom gear item at the AI's estimated price so
 * it doesn't silently vanish. Shared verbatim by the NPC and PC pipelines —
 * the only difference between them was PC-side name dedup, which is now the
 * `dedup` flag (the AI pads a thin list by repeating items; a repeated NAME is
 * filler, since a genuine stack arrives as one entry with quantity > 1).
 * @param {object[]} equipment  entries from resolveEquipment()
 * @param {{dedup?: boolean}} [options]
 * @returns {Promise<object[]>} item data ready to embed
 */
export async function buildEquipmentItems(equipment, { dedup = false } = {}) {
  const items = [];
  const seen = new Set();
  for (const { name, quantity, value, runes, entry } of equipment ?? []) {
    if (dedup) {
      const key = slugify(name);
      if (seen.has(key)) continue;
      seen.add(key);
    }
    const doc = await getSelectedDocument(entry);
    if (!doc) {
      items.push(customEquipmentItem(name, quantity, value));
      continue;
    }
    const data = toItemData(doc);
    setQuantity(data, quantity);
    applyRunes(data, runes);
    applySourceEquipState(data);
    items.push(data);
  }
  return items;
}

/**
 * Set an equipped state only when the published item's own usage proves it.
 * PF2e parses held/worn usage (including two-handed weapons) from
 * `system.usage.value`; guessing one hand made a two-handed loadout invalid.
 */
export function applySourceEquipState(data) {
  const usage = data?.system?.usage?.value;
  if (typeof usage !== "string") return data;
  if (usage.startsWith("held-in-")) {
    const handsHeld = usage === "held-in-two-hands" ? 2 : 1;
    data.system.equipped = { ...data.system.equipped, carryType: "held", handsHeld };
  } else if (usage === "worn" || usage.startsWith("worn")) {
    data.system.equipped = { ...data.system.equipped, carryType: "worn", inSlot: true };
  }
  return data;
}

/**
 * Turn resolved loot into embeddable item data (unequipped, in inventory):
 * cited credstick/UPB clones (sheet currency via TreasurePF2e#isCurrency),
 * spell gems assembled from their rank template, everything else a real
 * compendium clone with quantities and runes, and unmatched non-currency
 * names a custom treasure item at the AI's estimated value so the haul
 * keeps its worth. Currency lines never use that custom fallback. Shared by
 * the NPC pipeline (dropped loot) and the PC one (starting wealth). Deduped
 * by name for the same reason equipment is, except currency which may repeat.
 * @param {object[]} loot  entries from resolveLoot()
 * @returns {Promise<object[]>} item data ready to embed
 */
export async function buildLootItems(loot) {
  const items = [];
  const seen = new Set();
  for (const { name, quantity, value, runes, entry, scroll } of loot ?? []) {
    const coins = parseCoins(name);
    // Currency is the one line that legitimately repeats (applyTreasureBudget
    // may add a Credstick line next to an AI-drafted one), so it skips
    // dedup. Credits stack on one stick via price.value; a second stick is
    // valid per the cited credstick description.
    if (!coins) {
      const key = slugify(name);
      if (seen.has(key)) continue;
      seen.add(key);
    } else {
      const unit = coins.unit ?? entry?.currency;
      const item = assembleCurrency(unit, quantity);
      if (!item || !isCurrencyDocument(item)) {
        throw new Error(`Cannot create currency loot "${name}": cited ${coins.name} template is unusable`);
      }
      items.push(item);
      continue;
    }
    if (scroll) {
      const data = await buildSpellGemItem(entry, scroll.rank);
      if (!data) throw new Error(`Cannot create spell gem "${name}": its spell or template source is unavailable`);
      items.push(setQuantity(data, quantity));
      continue;
    }
    const doc = await getSelectedDocument(entry);
    if (!doc) {
      items.push(customTreasureItem(name, quantity, value));
      continue;
    }
    const data = toItemData(doc);
    setQuantity(data, quantity);
    applyRunes(data, runes);
    items.push(data);
  }
  return items;
}

/** Set a stack size, but only on item types that actually carry one. */
function setQuantity(data, quantity) {
  if (Number.isInteger(quantity) && quantity >= 1 && "quantity" in (data.system ?? {})) data.system.quantity = quantity;
  return data;
}

/** A selected source may disappear after preview. Never silently replace it. */
async function getSelectedDocument(entry) {
  const doc = await getDocument(entry);
  if (entry && !doc) throw new Error(`Selected compendium source is unavailable: ${entry.packId}.${entry._id}`);
  return doc;
}

/**
 * Final safety net before Actor.create: a single item of a type the actor's
 * schema rejects renders the whole sheet unopenable, so anything outside the
 * allowed set is dropped with a warning rather than sinking the actor.
 */
export function filterItemTypes(items, allowed, actorLabel) {
  return items.filter((item) => {
    if (allowed.has(item.type)) return true;
    console.warn(`simplysf2e | dropped "${item.name}": item type "${item.type}" is not allowed on ${actorLabel} actors`);
    return false;
  });
}

/**
 * Item types the PF2e system allows on NPC actors (its NPCPF2e.allowedItemTypes
 * plus creature-level types). Anything else embedded on an NPC breaks the
 * sheet, so createActor() filters against this list as a final safety net.
 */
const NPC_ITEM_TYPES = new Set([
  "action", "lore", "melee", "spell", "spellcastingEntry",
  "weapon", "armor", "equipment", "consumable", "ammo", "treasure", "backpack", "shield", "kit",
  "condition", "effect"
]);

/**
 * NPCs may not embed feat items (the system forbids the type and the sheet
 * fails to render), so a matched feat becomes an NPC action item carrying the
 * feat's cost, rules text and automation — the same way bestiary statblocks
 * present feat-based abilities like Goblin Scuttle or Attack of Opportunity.
 */
export function featToAction(feat, compendiumSource = null) {
  const actionType = feat.system?.actionType?.value ?? "passive";
  const data = {
    name: feat.name,
    type: "action",
    img: feat.img ?? actionIcon(actionType),
    system: {
      actionType: { value: actionType },
      actions: { value: actionType === "action" ? (feat.system?.actions?.value ?? 1) : null },
      category: "offensive",
      description: { value: feat.system?.description?.value ?? "" },
      traits: { value: feat.system?.traits?.value ?? [] },
      rules: feat.system?.rules ?? [],
      slug: feat.system?.slug ?? null,
      selfEffect: feat.system?.selfEffect ?? null
    }
  };
  // NPC feats must be action items, but this remains a faithful conversion of
  // an exact compendium document. Preserve that source for transaction checks.
  if (compendiumSource) data._stats = { compendiumSource };
  return data;
}

/**
 * System-icon path resolved against the live system id.
 * The SF2e system is built from the same source tree as PF2e
 * (foundryvtt/pf2e v14-dev, system.sf2e.json) and ships the identical
 * static/icons tree — verified: actions/{OneAction,Reaction,FreeAction,
 * Passive}.webp and default-icons/{lore,melee,spellcastingEntry}.svg all
 * exist there — but serves it under systems/sf2e/, so a hardcoded
 * systems/pf2e/ prefix 404s. The "sf2e" default keeps node/test contexts
 * (no game global) deterministic; live, game.system.id is always set
 * (simplysf2e.mjs refuses to boot on any other system).
 * @param {string} rel  path relative to the system root, e.g. "icons/actions/Passive.webp"
 * @returns {string}
 */
export function systemIcon(rel) {
  const id = globalThis.game?.system?.id ?? "sf2e";
  return `systems/${id}/${rel}`;
}

function actionIcon(actionType) {
  const file = {
    action: "OneAction.webp",
    reaction: "Reaction.webp",
    free: "FreeAction.webp",
    passive: "Passive.webp"
  }[actionType] ?? "Passive.webp";
  return systemIcon(`icons/actions/${file}`);
}

/*
 * Slots per known rank for a generated spontaneous caster. No table gives
 * this; 3 is what most published sf2e casters carry per rank
 * (packs/sf2e/alien-core-bestiary, v14-dev: prepared dragons and Necrovite
 * at 3, spontaneous casters 2 to 4).
 */
export const NPC_SLOTS_PER_RANK = 3;

/** Item data with the module's build provenance (data only, no rules), for re-level. */
function withBuildProvenance(item, built) {
  return { ...item, flags: { ...(item.flags ?? {}), simplysf2e: { ...(item.flags?.simplysf2e ?? {}), built } } };
}

/**
 * The module-built "Narrative: <name>" action for a narrative-only ability.
 * The stored document name stays plain (no zero-width characters: names are
 * copied, searched and compared); the description is AI prose and goes through escAi.
 */
export function narrativeAbilityItem(ability) {
  const label = String(ability.name ?? "").trim() || "Ability";
  const escaped = escAi(ability.description);
  // The action cost is the concept's enum pick (normalizeConcept); anything else is passive.
  const actionType = ["action", "reaction", "free"].includes(ability.actionType) ? ability.actionType : "passive";
  const actions = actionType === "action" && [1, 2, 3].includes(ability.actions) ? ability.actions : null;
  return {
    name: `Narrative: ${label}`,
    type: "action",
    img: actionCostIcon(actionType, actions ?? 1),
    system: {
      actionType: { value: actionType },
      actions: { value: actionType === "action" ? actions ?? 1 : null },
      category: "interaction",
      description: {
        value: `<p><em>Custom narrative only — no module-authored mechanics.</em></p><p>${escaped}</p>`
      },
      traits: { value: [] }
    }
  };
}

/**
 * NPC public notes (read-aloud, description, Recall Knowledge): AI prose made inert
 * for the enriched actor description.
 */
export function npcPublicNotes(concept) {
  const notesParts = [];
  if (concept.readAloud) {
    notesParts.push(`<blockquote class="spf-read-aloud"><em>${escAi(concept.readAloud)}</em></blockquote>`);
  }
  if (concept.description) {
    notesParts.push(toHtml(concept.description));
  }
  if (concept.recallKnowledge) {
    // pf2e recall-knowledge.ts uses the prepared (Elite/Weak-adjusted) level.
    const dc = T.identificationDC(adjustedLevel(concept.level, concept.adjustment ?? null), concept.rarity);
    notesParts.push(recallKnowledgeNote(recallKnowledgeSkills(concept.traits), dc, concept.recallKnowledge));
  }
  return notesParts.join("\n");
}

/**
 * Build the full actor + embedded item data and create the NPC actor.
 * @param {object} [options]
 * @param {string|null} [options.img]  portrait/token image path
 * @returns {Promise<{actor: Actor, expectedItems: object[]}>}
 */
export async function createActor(concept, resolved, { img = null, scaffold = null } = {}) {
  const stats = computeStats(concept);
  const items = [];

  // Core skills are NPC source data: system.skills.<slug>.base (v14-dev
  // npc/data.ts NPCSkillSource; npc/document.ts marks a skill proficient when
  // `slug in this._source.system.skills`). Only Lore skills are lore items:
  // item/lore.ts sluggifyLoreName appends "-lore" to any other name, so a
  // "Stealth" lore item would become a separate stealth-lore skill.
  const skills = {};
  for (const skill of stats.skills) {
    const slug = slugify(skill.name).replaceAll("-", "");
    if (STANDARD_SKILLS.has(slug)) {
      skills[slug] = { base: skill.mod };
      continue;
    }
    items.push({
      name: skill.name,
      type: "lore",
      img: systemIcon("icons/default-icons/lore.svg"),
      system: { mod: { value: skill.mod } }
    });
  }

  // Strikes → melee items
  for (const strike of stats.strikes) {
    items.push({
      name: capitalized(strike.name),
      type: "melee",
      img: systemIcon("icons/default-icons/melee.svg"),
      system: {
        bonus: { value: strike.bonus },
        damageRolls: {
          [foundry.utils.randomID()]: {
            damage: strike.damage,
            damageType: strike.damageType,
            category: null
          }
        },
        traits: { value: strike.traits },
        attackEffects: { value: strike.attackEffects },
        // PF2e 8.4.1 stores NPC range as structured system data. The old
        // range-increment-* trait encoding is migration input, not a valid
        // new-document trait (see item/melee/data.ts).
        range: strike.type !== "ranged" ? null
          : strike.rangeMax ? { increment: null, max: strike.range } : { increment: strike.range ?? 30, max: null }
      }
    });
  }

  // Special abilities → exact glossary clones or explicitly narrative actions.
  // Melee strikes as built above, for a fillable ability's trample strike (R6).
  const meleeStrikes = stats.strikes.filter((s) => s.type !== "ranged").map((s) => ({ name: capitalized(s.name), damage: s.damage, type: "melee" }));
  for (const { ability: resolvedAbility, entry } of resolved.abilities) {
    let ability = resolvedAbility;
    if (isModuleTemplate(ability)) {
      const blast = buildModuleTemplate(ability, { level: concept.level });
      if (blast) {
        // Provenance (data only): lets a later re-level rebuild this item (relevel.mjs).
        items.push(withBuildProvenance(blast, {
          kind: templateKind(ability),
          spec: templateSpec(ability),
          flavor: ability.description ?? "",
          name: blast.name
        }));
        continue;
      }
      console.warn(`simplysf2e | "${ability.name}" could not be built as a module template for this creature (level ${concept.level})`);
      if (narrativeHasMechanics(ability.description)) {
        console.warn(`simplysf2e | dropped "${ability.name}": it is not a valid template and its text names dice, a DC or Hit Points`);
        continue;
      }
      ability = withoutTemplate(ability);
    }
    const doc = await getSelectedDocument(entry);
    if (doc) {
      const data = toItemData(doc);
      if (!hasPlaceholderValues(data)) {
        items.push(data);
        continue;
      }
      const filled = fillPlaceholderAbility(data, {
        level: concept.level, size: concept.size, strikes: meleeStrikes,
        abilityDcScale: ability.abilityDcScale, damageType: ability.damageType
      });
      if (!filled) {
        console.warn(`simplysf2e | dropped "${ability.name}": its blank values cannot be filled for this creature (level ${concept.level}, size ${concept.size})`);
        continue;
      }
      items.push(withBuildProvenance(filled, {
        kind: "glossary-fill",
        spec: { slug: fillableSlug(data), abilityDcScale: ability.abilityDcScale ?? null, damageType: ability.damageType ?? null },
        name: filled.name,
        source: data._stats?.compendiumSource ?? null
      }));
      continue;
    }
    if (!ability.narrative) continue;
    items.push(narrativeAbilityItem(ability));
  }

  // Feats (class-like trained techniques) become NPC action items
  for (const { entry } of resolved.feats) {
    const doc = await getSelectedDocument(entry);
    if (!doc) continue;
    items.push(featToAction(doc.toObject(), doc.uuid));
  }

  // Spellcasting entry + spells (skipped when no spell resolved to a document)
  if (concept.spellcasting && resolved.spells.some((s) => s.entry)) {
    const entryId = foundry.utils.randomID();
    const ranksUsed = new Set(resolved.spells.filter((s) => s.entry).map((s) => s.spell.rank));
    const slots = {};
    for (const rank of ranksUsed) {
      if (rank === 0) continue;
      slots[`slot${rank}`] = { value: NPC_SLOTS_PER_RANK, max: NPC_SLOTS_PER_RANK };
    }
    items.push({
      _id: entryId,
      name: `${capitalized(concept.spellcasting.tradition)} Spells`,
      type: "spellcastingEntry",
      img: systemIcon("icons/default-icons/spellcastingEntry.svg"),
      system: {
        tradition: { value: concept.spellcasting.tradition },
        prepared: { value: "spontaneous", flexible: false },
        spelldc: { value: stats.spellAttack, dc: stats.spellDC, mod: 0 },
        slots,
        showSlotlessLevels: { value: false }
      }
    });
    for (const { spell, entry } of resolved.spells) {
      const doc = await getSelectedDocument(entry);
      if (!doc) continue;
      const data = toItemData(doc);
      data.system.location = { ...(data.system.location ?? {}), value: entryId };
      // Record the AI-assigned rank when it heightens the spell above its
      // base rank — otherwise SpellPF2e#rank falls back to the base rank
      // (heightenedLevel unset) and the spell groups under the wrong slot
      // row with 0/0 slots, becoming uncastable. Never set this on cantrips:
      // the system auto-heightens cantrips itself, and cantrips have no
      // slot rank to mismatch against.
      const heightenedLevel = heightenedLevelFor(data.system, spell.rank);
      if (heightenedLevel != null) data.system.location.heightenedLevel = heightenedLevel;
      items.push(data);
    }
  }

  // Focus spells: a separate `prepared.value: "focus"` entry — how the real
  // system identifies a focus pool — with NO slots object (focus spells spend
  // pool points, not slots). v1 scope: only attached alongside normal
  // spellcasting, so the entry reuses the existing spell DC/attack. Unlike
  // the PC path (pc-builder.mjs), NO Rule Element is needed for the pool max:
  // npc/document.ts merges system.resources.focus with the SOURCE data
  // winning, so value/max set on the actor below persist directly.
  let focusPoolSize = 0;
  if (concept.spellcasting && resolved.focusSpells?.some((s) => s.entry)) {
    const focusEntryId = foundry.utils.randomID();
    // Pool size = distinct focus-spell count, capped at 3 (PF2e's hard
    // ceiling) — a defensible module default, NOT verified against GM Core's
    // own creature-design guidance for this number (same class of gap as
    // TREASURE_BY_LEVEL, see tables.mjs).
    focusPoolSize = Math.min(resolved.focusSpells.filter((s) => s.entry).length, 3);
    items.push({
      _id: focusEntryId,
      name: "Focus Spells",
      type: "spellcastingEntry",
      img: systemIcon("icons/default-icons/spellcastingEntry.svg"),
      system: {
        tradition: { value: concept.spellcasting.tradition },
        prepared: { value: "focus", flexible: false },
        spelldc: { value: stats.spellAttack, dc: stats.spellDC, mod: 0 },
        showSlotlessLevels: { value: false }
      }
    });
    for (const { entry } of resolved.focusSpells) {
      const doc = await getSelectedDocument(entry);
      if (!doc) continue;
      const data = toItemData(doc);
      data.system.location = { ...(data.system.location ?? {}), value: focusEntryId };
      items.push(data);
    }
  }

  items.push(...await buildEquipmentItems(resolved.equipment));
  items.push(...await buildLootItems(resolved.loot));

  const safeItems = filterItemTypes(items, NPC_ITEM_TYPES, "NPC");

  const description = npcPublicNotes(concept);

  const actorData = {
    name: concept.name,
    type: "npc",
    items: safeItems,
    system: {
      abilities: Object.fromEntries(
        Object.entries(stats.abilities).map(([k, mod]) => [k, { mod }])
      ),
      attributes: {
        ac: { value: stats.ac, details: "" },
        // max is the base value; pf2e adds the Elite/Weak HP modifier on prep.
        // value starts full, matching npc/document.ts applyAdjustment.
        hp: { value: fullHealthHp(stats.hp, concept.level, concept.adjustment), max: stats.hp, temp: 0, details: "" },
        adjustment: concept.adjustment ?? null,
        speed: {
          value: concept.speeds.find((s) => s.type === "land")?.value ?? 0,
          otherSpeeds: concept.speeds.filter((s) => s.type !== "land"),
          details: ""
        },
        immunities: concept.immunities.map((type) => ({ type })),
        resistances: concept.resistances.map((type) => ({ type, value: stats.resistanceValue })),
        weaknesses: concept.weaknesses.map((type) => ({ type, value: stats.resistanceValue }))
      },
      perception: {
        mod: stats.perception,
        details: "",
        senses: concept.senses.map((s) => {
          const sense = { type: s.type };
          if (s.acuity) sense.acuity = s.acuity;
          if (s.range) sense.range = s.range;
          return sense;
        })
      },
      skills,
      saves: {
        fortitude: { value: stats.saves.fortitude, saveDetail: "" },
        reflex: { value: stats.saves.reflex, saveDetail: "" },
        will: { value: stats.saves.will, saveDetail: "" }
      },
      details: {
        level: { value: concept.level },
        blurb: concept.blurb,
        publicNotes: description,
        languages: { value: concept.languages, details: "" }
      },
      traits: {
        value: concept.traits,
        rarity: concept.rarity,
        size: { value: concept.size }
      },
      // NPC focus pool max IS plain actor data (unlike PCs) — see the focus
      // entry block above for the npc/document.ts merge behavior.
      ...(focusPoolSize ? { resources: { focus: { value: focusPoolSize, max: focusPoolSize } } } : {})
    },
    prototypeToken: {
      // Cloned so nested flags/sight/texture are not shared with the scaffold
      // (Encounter members reuse one scaffold; document creation merges in place).
      ...structuredClone(scaffold?.prototypeToken ?? {}),
      // The scaffold's token is named after the bestiary creature; name it for the new one.
      name: concept.name,
      displayName: CONST.TOKEN_DISPLAY_MODES.OWNER_HOVER,
      displayBars: CONST.TOKEN_DISPLAY_MODES.OWNER_HOVER
    }
  };
  if (img) {
    actorData.img = img;
    // Keep the scaffold's own token art (and its scale etc.); only fill a
    // missing or placeholder token texture with the portrait.
    if (isPlaceholderArt(actorData.prototypeToken.texture?.src)) {
      actorData.prototypeToken.texture = { ...(actorData.prototypeToken.texture ?? {}), src: img };
    }
  }

  const actor = await Actor.create(actorData);
  // Transient creation data gives post-create verification exact source
  // identity without persisting module metadata onto the actor.
  return { actor, expectedItems: safeItems };
}

/**
 * Reskin an existing bestiary or world NPC actor:
 * Keeps 100% of the mathematical statistics, level, AC, HP, saves, and native items,
 * but applies fresh AI flavor: name, description, blurb, and read-aloud notes.
 * @param {object} baseActorDoc  Source Actor document to clone and reskin
 * @param {object} newFlavor     { name, description, blurb, readAloud, recallKnowledge }
 * @returns {Promise<object>} Created Actor document
 */
export async function reskinActor(baseActorDoc, newFlavor = {}) {
  const rawData = baseActorDoc.toObject ? baseActorDoc.toObject() : structuredClone(baseActorDoc);
  return Actor.create(reskinActorData(rawData, newFlavor));
}

/** Creation data for a reskinned copy; see reskin.mjs applyReskin. */
export function reskinActorData(rawData, flavor = {}) {
  return applyReskin(rawData, flavor, {
    recallSkill: recallKnowledgeSkills,
    recallDC: (level, rarity) => T.identificationDC(adjustedLevel(level, rawData.system?.attributes?.adjustment ?? null), rarity)
  });
}
