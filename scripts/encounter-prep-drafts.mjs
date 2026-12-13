import { adjustedLevel, lootValueGp } from "./builder.mjs";
import { creatureXP, rosterXP } from "./encounter.mjs";
import { captureMonsterDraft, restoreMonsterDraft } from "./monster-prep-drafts.mjs";

export function encounterDraftStoreKey(worldId, userId) {
  return "simplysf2e.encounter-drafts." + JSON.stringify([worldId, userId]);
}

export function captureEncounterDraft(id, name, encounter) {
  return {
    id, name, partyLevel: encounter.partyLevel, partySize: encounter.partySize, budget: encounter.budget,
    members: encounter.members.map(({ role, count, treasureGroupBudget, concept, resolved }) => ({
      role, count, treasureGroupBudget,
      creature: captureMonsterDraft({ concept, resolved, gearPins: [], rerollRejected: [] })
    }))
  };
}

const inRange = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const validBudget = (value) => Number.isFinite(value) && value >= 0;

export async function restoreEncounterDraft(draft) {
  const { name, partyLevel, partySize, budget } = draft;
  if (typeof name !== "string" || !name.trim() || !inRange(partyLevel, 1, 20)
    || !inRange(partySize, 1, 8) || !validBudget(budget) || !Array.isArray(draft.members)
    || !draft.members.some((member) => member.count > 0)) throw new Error(globalThis.game?.i18n?.localize?.("SIMPLYSF2E.Errors.InvalidEncounterDraft") ?? "Invalid encounter draft");
  const members = [];
  for (const { role, count, treasureGroupBudget, creature } of draft.members) {
    if (!["boss", "minion"].includes(role) || !inRange(count, 0, 8) || !validBudget(treasureGroupBudget)) {
      throw new Error(globalThis.game?.i18n?.localize?.("SIMPLYSF2E.Errors.InvalidEncounterMember") ?? "Invalid encounter member");
    }
    // Restore even skipped members, since the GM can add them back after opening.
    let restored;
    try {
      restored = await restoreMonsterDraft(creature);
    } catch (cause) {
      const error = new Error("Could not restore a saved encounter member", { cause });
      error.memberName = creature?.concept?.name;
      throw error;
    }
    const { concept, resolved, manifest } = restored;
    const xpEach = creatureXP(adjustedLevel(concept.level, concept.adjustment), partyLevel);
    members.push({
      role, count, level: concept.level, xpEach, treasureGroupBudget, concept, resolved, manifest,
      treasureBudgetEach: treasureGroupBudget / Math.max(1, count), treasureEach: lootValueGp(resolved.loot)
    });
  }
  return { name, partyLevel, partySize, budget, spent: rosterXP(members), members,
    treasureBudget: members.reduce((sum, m) => sum + m.count * m.treasureBudgetEach, 0),
    treasureSpent: members.reduce((sum, m) => sum + m.count * m.treasureEach, 0)
  };
}
