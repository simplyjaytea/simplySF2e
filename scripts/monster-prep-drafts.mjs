import { resolveConcept, resolveLoot } from "./builder.mjs";
import { reissueDraftCandidate } from "./compendium.mjs";
import { assertComplete, completionManifest } from "./completion.mjs";
import { CURRENCY_ITEM_MAX, parseCoins } from "./currency.mjs";
import { gearPinKey } from "./gear-pins.mjs";

const VERSION = 1;
const MAX_DRAFTS = 20;

export function monsterDraftStoreKey(worldId, userId) {
  return "simplysf2e.monster-drafts." + JSON.stringify([worldId, userId]);
}

export function readMonsterDrafts(storage, key) {
  const raw = storage.getItem(key);
  if (raw === null) return [];
  const data = JSON.parse(raw);
  if (data.version !== VERSION || !Array.isArray(data.drafts)) throw new Error(globalThis.game?.i18n?.localize?.("SIMPLYSF2E.Errors.UnknownMonsterDraftFormat") ?? "Unknown monster draft format");
  return data.drafts;
}

export function writeMonsterDrafts(storage, key, drafts) {
  if (drafts.length > MAX_DRAFTS) throw new Error(globalThis.game?.i18n?.localize?.("SIMPLYSF2E.Errors.MonsterDraftLimit") ?? "Monster draft limit exceeded");
  storage.setItem(key, JSON.stringify({ version: VERSION, drafts }));
}

function selectionSignature(resolved) {
  const categories = ["abilities", "spells", "feats", "focusSpells", "equipment", "loot"];
  return JSON.stringify(categories.map((category) => (resolved[category] ?? [])
    .filter((row) => category !== "loot" || !parseCoins(row.name))
    .map((row) => [
      row.slot ?? null, row.ability?.name ?? row.spell?.name ?? row.name ?? null,
      row.entry?.packId ?? null, row.entry?._id ?? null, row.spell?.rank ?? row.scroll?.rank ?? null,
      row.quantity ?? null
    ])));
}

/** Only the staged creature, local selection state and player-facing name are saved. */
export function captureMonsterDraft({ id, name, concept, resolved, gearPins, rerollRejected }) {
  const currency = resolved.loot.flatMap(({ name, quantity }, index) =>
    parseCoins(name) ? [{ name, quantity, index }] : []
  );
  return JSON.parse(JSON.stringify({
    id, name, concept, currency, picks: selectionSignature(resolved),
    gearPins: [...gearPins],
    rerollRejected: [...rerollRejected].map(([slot, names]) => [slot, [...names]])
  }));
}

async function reissueRows(rows, category) {
  for (const row of rows ?? []) {
    if (row?.candidate) row.candidate = await reissueDraftCandidate(row.candidate, category);
    if (row?.scrollCandidate) row.scrollCandidate = await reissueDraftCandidate(row.scrollCandidate, "spells");
  }
}

/** Reopen only if all accepted picks still resolve to the same installed records. */
export async function restoreMonsterDraft(draft) {
  const concept = structuredClone(draft.concept);
  if (!Number.isInteger(concept?.level) || concept.level < -1 || concept.level > 24) throw new Error(globalThis.game?.i18n?.localize?.("SIMPLYSF2E.Errors.InvalidMonsterLevel") ?? "Invalid monster level");
  await reissueRows(concept.specialAbilities, "abilities");
  await reissueRows(concept.spellcasting?.spells, "spells");
  await reissueRows(concept.focusSpells, "spells");
  await reissueRows(concept.feats, "feats");
  await reissueRows(concept.equipment, "equipment");
  await reissueRows(concept.loot, "equipment");
  const resolved = await resolveConcept(concept, { exactContent: true });
  if (selectionSignature(resolved) !== draft.picks) throw new Error(globalThis.game?.i18n?.localize?.("SIMPLYSF2E.Errors.SavedPicksChanged") ?? "The saved compendium picks changed");

  // Use the actual saved credit quantities, which may have changed in a reroll.
  const coins = draft.currency.map(({ name, quantity }) => {
    if (!parseCoins(name) || !Number.isInteger(quantity) || quantity < 1 || quantity > CURRENCY_ITEM_MAX) {
      throw new Error(globalThis.game?.i18n?.localize?.("SIMPLYSF2E.Errors.InvalidSavedCurrency") ?? "Invalid saved currency");
    }
    return { name, quantity, value: 0 };
  });
  const currency = await resolveLoot({ ...concept, loot: coins }, { exactContent: true });
  if (currency.length !== coins.length) throw new Error(globalThis.game?.i18n?.localize?.("SIMPLYSF2E.Errors.SavedCurrencyUnavailable") ?? "A saved currency template is unavailable");
  resolved.loot = resolved.loot.filter((row) => !parseCoins(row.name));
  for (const [slot, row] of currency.entries()) {
    const { index } = draft.currency[slot];
    if (!Number.isInteger(index) || index < 0 || index > resolved.loot.length) throw new Error(globalThis.game?.i18n?.localize?.("SIMPLYSF2E.Errors.InvalidCurrencyPosition") ?? "Invalid currency position");
    resolved.loot.splice(index, 0, row);
  }
  const manifest = assertComplete(completionManifest({ mode: "monster", concept, resolved }));
  const gearKeys = ["equipment", "loot"].flatMap((category) => resolved[category].map((row) => gearPinKey(category, row)));
  return { concept, resolved, manifest,
    gearPins: draft.gearPins.filter((key) => typeof key === "string" && gearKeys.includes(key)),
    rerollRejected: draft.rerollRejected
  };
}
