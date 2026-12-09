import { AI_TASK } from "./ai-task-profiles.mjs";

const CREATURE_KEYS = [
  "name", "blurb", "description", "readAloud", "recallKnowledge", "size", "traits", "languages",
  "abilityScales", "acScale", "hpScale", "perceptionScale", "saveScales", "speeds", "senses",
  "skills", "strikes", "specialAbilities", "spellcasting", "focusSpells", "feats", "equipment",
  "loot", "resistances", "weaknesses", "immunities"
];

const PC_KEYS = [
  "name", "ancestry", "heritage", "background", "class", "keyAbility", "blurb", "backstory",
  "appearance", "age", "gender", "height", "weight", "ethnicity", "nationality", "personality",
  "alignmentFlavor", "likes", "dislikes", "allies", "enemies", "organizations", "languages", "feats",
  "spellcasting", "focusSpells", "equipment"
];

const RULES = Object.freeze({
  [AI_TASK.CREATURE_CONCEPT]: {
    required: CREATURE_KEYS,
    arrays: [
      "traits", "languages", "speeds", "senses", "skills", "strikes", "specialAbilities",
      "focusSpells", "feats", "equipment", "loot", "resistances", "weaknesses", "immunities"
    ],
    objects: ["abilityScales", "saveScales"],
    nonEmptyStrings: ["name", "description"]
  },
  [AI_TASK.PC_CONCEPT]: {
    required: PC_KEYS,
    arrays: ["languages", "feats", "focusSpells", "equipment"],
    nonEmptyStrings: ["name", "ancestry", "background", "class", "backstory"]
  },
  [AI_TASK.LOOT_DRAFT]: { required: ["loot"], arrays: ["loot"] },
  [AI_TASK.SPELL_FOCUS]: { required: ["keywords"], arrays: ["keywords"] },
  [AI_TASK.SPELL_SELECTION]: { required: ["spells"], arrays: ["spells"] },
  [AI_TASK.PC_SPELL_SELECTION]: { required: ["spells"], arrays: ["spells"] },
  [AI_TASK.EQUIPMENT_SELECTION]: { required: ["equipment"], arrays: ["equipment"] },
  [AI_TASK.LOOT_SELECTION]: { required: ["loot"], arrays: ["loot"] },
  [AI_TASK.ABILITY_SELECTION]: { required: ["abilityIds"], arrays: ["abilityIds"] },
  [AI_TASK.CREATURE_FEAT_SELECTION]: { required: ["featIds"], arrays: ["featIds"] },
  // The prompt asks for ids (ancestryId, ...); a model may answer with names instead. Each slot
  // needs a non-empty id or name; what resolves is decided by the issued catalog, not here.
  [AI_TASK.ABC_SELECTION]: {
    required: ["keyAbility"],
    nonEmptyStrings: ["keyAbility"],
    eitherStrings: [["ancestryId", "ancestry"], ["backgroundId", "background"], ["classId", "class"]]
  },
  [AI_TASK.FEAT_SELECTION]: { required: ["picks"], arrays: ["picks"] },
  [AI_TASK.CHARACTER_CHOICES]: { required: ["picks"], arrays: ["picks"] },
  [AI_TASK.MAGIC_ITEM_CONCEPT]: {
    required: ["name", "description", "rarity", "usage", "traits", "bulk", "invested", "effects"],
    arrays: ["traits", "effects"],
    nonEmptyStrings: ["name", "description", "rarity", "usage"],
    enums: { bulk: ["negligible", "light", "one", "two"] }
  },
  [AI_TASK.RUNED_ITEM_CONCEPT]: {
    required: ["baseItemName", "description"],
    nonEmptyStrings: ["baseItemName", "description"]
  },
  [AI_TASK.ENCOUNTER_DESIGN]: {
    required: ["name", "briefs"],
    arrays: ["briefs"],
    nonEmptyStrings: ["name"]
  },
  [AI_TASK.RESKIN_FLAVOR]: {
    required: ["name", "blurb", "description", "readAloud", "recallKnowledge", "renames"],
    arrays: ["renames"],
    nonEmptyStrings: ["name", "description"]
  },
  [AI_TASK.REROLL_PICK]: { required: ["id"], nonEmptyStrings: ["id"] },
  [AI_TASK.SHOP_CONCEPT]: {
    required: ["name", "shopkeeper", "blurb", "description", "keywords", "categories"],
    arrays: ["keywords", "categories"],
    nonEmptyStrings: ["name", "description"]
  },
  [AI_TASK.SHOP_SELECTION]: { required: ["ids"], arrays: ["ids"] },
  [AI_TASK.TREASURE_CONCEPT]: {
    required: ["name", "description", "keywords", "categories"],
    arrays: ["keywords", "categories"],
    nonEmptyStrings: ["name", "description"]
  },
  [AI_TASK.TREASURE_SELECTION]: { required: ["ids"], arrays: ["ids"] }
});

const isPlainObject = (value) => Boolean(value && typeof value === "object" && !Array.isArray(value));

/**
 * The AI's optional second class for a PC: a slug from `allowed` or null.
 * Anything else (a number, an unlisted class, a name the list lacks) becomes
 * null with a warning, so an unsupported pick never reaches the builder.
 */
export function normalizeMulticlassPick(value, allowed) {
  if (value === null || value === undefined) return null;
  const slug = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (slug && allowed.has(slug)) return slug;
  console.warn(`simplysf2e | dropped unsupported multiclass pick ${JSON.stringify(value)} — no second class`);
  return null;
}

/** Return concise structural problem text, or null when required shape exists. */
export function taskResponseProblem(task, data, { allowForgeBaseId = false } = {}) {
  const rule = allowForgeBaseId && task === AI_TASK.RUNED_ITEM_CONCEPT ? {
    required: ["description"],
    nonEmptyStrings: ["description"],
    eitherStrings: [["baseItemId", "baseItemName"]]
  } : RULES[task];
  if (!rule) return `unknown task ${String(task)}`;
  if (!isPlainObject(data)) return "root must be a JSON object";

  const missing = rule.required.filter((key) => !Object.hasOwn(data, key));
  if (missing.length) return `missing required fields: ${missing.join(", ")}`;

  const wrongArrays = (rule.arrays ?? []).filter((key) => !Array.isArray(data[key]));
  if (wrongArrays.length) return `fields must be arrays: ${wrongArrays.join(", ")}`;

  const wrongObjects = (rule.objects ?? []).filter((key) => !isPlainObject(data[key]));
  if (wrongObjects.length) return `fields must be objects: ${wrongObjects.join(", ")}`;

  const emptyStrings = (rule.nonEmptyStrings ?? [])
    .filter((key) => typeof data[key] !== "string" || !data[key].trim());
  if (emptyStrings.length) return `fields must be non-empty strings: ${emptyStrings.join(", ")}`;
  const filled = (key) => typeof data[key] === "string" && data[key].trim() !== "";
  const noEither = (rule.eitherStrings ?? []).filter((keys) => !keys.some(filled)).map((keys) => keys.join(" or "));
  if (noEither.length) return `fields must be non-empty strings: ${noEither.join(", ")}`;
  const wrongEnums = Object.entries(rule.enums ?? {})
    .filter(([key, allowed]) => !allowed.includes(data[key]))
    .map(([key]) => key);
  if (wrongEnums.length) return `fields must use offered enum slugs: ${wrongEnums.join(", ")}`;
  return null;
}
