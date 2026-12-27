/**
 * The player-character generation chain: first-draft concept → ABC pick →
 * feat slots → grounded spells, equipment and loot → starting-wealth budget
 * → completion manifest.
 *
 * Pure module: no UI, no app state, no Foundry Application classes. GeneratorApp
 * owns the progress bar, token display, Create and render; this module reports
 * through callbacks (`onStep`, `onProgress`, `onTokens`) and honours one
 * AbortSignal. AI calls default to the real ai.mjs exports and can be replaced
 * via `ai`. Grounding stays serial: spells, then equipment, then loot.
 */
import {
  generatePCConcept, generatePCLoot, selectAncestryBackgroundClass, selectFeats,
  selectCharacterChoices, selectSpells
} from "./ai.mjs";
import { MODULE_ID } from "./settings.mjs";
import {
  getAncestryCandidates, getBackgroundCandidates, getClassCandidates, getHeritageCandidates,
  getSpellCandidates
} from "./compendium.mjs";
import {
  normalizeLoot, applyTreasureBudget, equipmentValueGp, lootValueGp, parseCoins,
  slugify, dedupeLootAgainstEquipment, enforceNamedLootBudget
} from "./builder.mjs";
import { refineSpells, refineEquipment, refineLoot } from "./creature-pipeline.mjs";
import {
  normalizePCConcept, resolvePCConcept, resolveFeatPicks, pcStartingWealthGp,
  archetypeCasterPlan, resolveArchetypeBridges
} from "./pc-builder.mjs";
import { pcSpellcastingProfile, pcSpellPlan } from "./pc-tables.mjs";
import { gpToCredits } from "./currency.mjs";
import { assertComplete, completionManifest } from "./completion.mjs";
import { classSpellTradition, supportedClassCandidates, isCompletePCClass } from "./pc-support.mjs";
import { validateArchetypeSlotPlacement } from "./pc-prerequisites.mjs";
import { archetypePlacementContext } from "./generator-context/pc-preview.mjs";

const DEFAULT_AI = {
  generatePCConcept, generatePCLoot, selectAncestryBackgroundClass, selectFeats,
  selectCharacterChoices, selectSpells
};

/**
 * Normalize one run's context. `labels` holds already-localized strings for
 * token rows and progress detail; a missing label stays undefined, so a
 * headless caller can omit them.
 */
function makeContext({ ai, labels, onStep, onProgress, onTokens, signal } = {}) {
  return {
    ai: { ...DEFAULT_AI, ...ai },
    labels: labels ?? {},
    onStep,
    onProgress: onProgress ?? (() => {}),
    onTokens: onTokens ?? (() => {}),
    signal
  };
}

/** Throw the cancellation error the app already classifies (`err.cancelled`). */
function throwIfCancelled(ctx) {
  if (!ctx.signal?.aborted) return;
  const err = new Error(ctx.labels.cancelled ?? "Cancelled");
  err.cancelled = true;
  throw err;
}

function progressFor(ctx, call) {
  if (call === undefined) return ctx.onProgress;
  return (p) => ctx.onProgress({ ...p, call });
}

function recordUsage(ctx, label, usage, timing) {
  ctx.onTokens(usage, { label, timing });
}

/**
 * Caster dedication spells: the same grounded flow as the class spell pass,
 * with the archetype's own tradition, per-rank caps and maximum rank. Fail
 * closed: no candidates or an AI failure leaves the archetype list empty;
 * pc-builder builds the entry without spells rather than inventing any.
 */
async function refineArchetypeSpells(concept, ctx) {
  const plan = concept?.archetypeSpellcasting;
  if (!plan) return;
  try {
    const candidates = await getSpellCandidates(plan.tradition, plan.maxRank, [], plan.plannedPicks);
    if (!candidates.length) {
      console.warn(`${MODULE_ID} | no archetype spell candidates found — archetype spells left empty`);
      return;
    }
    const { spells, usage, timing } = await ctx.ai.selectSpells({
      concept: { ...concept, spellcasting: { tradition: plan.tradition, spells: [] } },
      candidates,
      focusCandidates: [],
      maxRank: plan.maxRank,
      plannedPicks: plan.plannedPicks,
      preparationMode: plan.preparationMode,
      signatureRanks: [],
      onProgress: progressFor(ctx, ctx.labels.spells), signal: ctx.signal
    });
    recordUsage(ctx, ctx.labels.spells, usage, timing);
    plan.spells = spells;
  } catch (err) {
    if (err?.cancelled || err?.runLimit) throw err;
    console.warn(`${MODULE_ID} | archetype spell selection failed — archetype spells left empty`, err);
  }
}

/**
 * PC counterpart of the NPC pipeline's built-in first-draft loot: NPCs get
 * one from their main generateConcept() call, but PCs never had any, so
 * starting wealth would otherwise become raw coin. Drafts a small wishlist
 * via generatePCLoot(), then runs it through the shared loot grounding step.
 * If either step fails, concept.loot stays empty and the budget pads with
 * coin only — never a hard failure.
 */
async function refinePCLoot(concept, ctx, treasureAmount) {
  try {
    const { loot: draft, usage } = await ctx.ai.generatePCLoot({
      concept, amount: treasureAmount, onProgress: progressFor(ctx), signal: ctx.signal
    });
    recordUsage(ctx, ctx.labels.loot, usage);
    concept.loot = normalizeLoot(draft);
    await refineLoot(concept, ctx);
  } catch (err) {
    if (err?.cancelled || err?.runLimit) throw err;
    console.warn(`${MODULE_ID} | PC starting-wealth item drafting failed, wealth will be all coin`, err);
  }
}

/**
 * One character from first draft to a checked manifest. Resolves ABC, feats,
 * spells, gear and starting wealth, then throws on unresolved required picks.
 *
 * @returns {Promise<{concept: object, resolved: object, manifest: object}>}
 */
export async function generatePC(input) {
  const ctx = makeContext(input);
  const {
    prompt, level, allowSpellcasting, preset = null, treasureAmount,
    rarityCap, multiclassChoice = "none"
  } = input;
  const step = (id) => ctx.onStep?.(id);

  await step("concept");
  // Multiclass needs Free Archetype. The AI is asked for a second class only
  // when the GM left the picker on "Let the AI decide"; a GM pick never asks it.
  const { concept: raw, multiclass: aiMulticlass, usage } = await ctx.ai.generatePCConcept({
    prompt,
    level,
    allowSpellcasting,
    allowMulticlass: multiclassChoice === "ai",
    // Stable preset slot, PC flavor: the guidance steers class/style
    // choice only (generatePCConcept tells the model to ignore any
    // numeric scale wording — a PC's numbers come from the system).
    preset,
    onProgress: progressFor(ctx), signal: ctx.signal
  });
  recordUsage(ctx, ctx.labels.concept, usage);
  const concept = normalizePCConcept(raw, { level });
  concept.multiclass = null;
  if (isCompletePCClass(multiclassChoice)) concept.multiclass = slugify(multiclassChoice);
  else if (multiclassChoice === "ai") concept.multiclass = aiMulticlass;

  await step("abc");
  // Rarity cap: excludes ancestries/backgrounds/heritages rarer than the
  // GM's chosen max from the candidate lists the AI even sees, so e.g.
  // capping at Uncommon means a Rare pick like Fetchling can never be
  // offered — not just discouraged by prompt wording.
  const [ancestryCandidates, backgroundCandidates, allClassCandidates, heritageCandidates] = await Promise.all([
    getAncestryCandidates(rarityCap), getBackgroundCandidates(rarityCap), getClassCandidates(), getHeritageCandidates(rarityCap)
  ]);
  const classCandidates = supportedClassCandidates(allClassCandidates);
  if (!classCandidates.length) throw new Error(ctx.labels.noSupportedClasses ?? "No supported classes");
  const abc = await ctx.ai.selectAncestryBackgroundClass({
    concept, ancestryCandidates, backgroundCandidates, classCandidates, heritageCandidates,
    onProgress: progressFor(ctx), signal: ctx.signal
  });
  recordUsage(ctx, ctx.labels.abc, abc.usage);
  concept.ancestry = abc.ancestry;
  concept.ancestryCandidate = abc.ancestryCandidate;
  concept.heritage = abc.heritage;
  concept.heritageCandidate = abc.heritageCandidate;
  concept.background = abc.background;
  concept.backgroundCandidate = abc.backgroundCandidate;
  concept.class = abc.class;
  concept.classCandidate = abc.classCandidate;
  concept.keyAbility = abc.keyAbility;

  // Resolve ABC + grants + feat-slot candidates now (index lookups are
  // cheap/cached) so the reused equipment/spell refine helpers below have
  // real ancestry/class trait slugs for thematic context.
  const choiceSelector = async (groups) => {
    const label = ctx.labels.characterChoices;
    const { picks, usage, timing } = await ctx.ai.selectCharacterChoices({
      concept, groups, onProgress: progressFor(ctx), signal: ctx.signal
    });
    recordUsage(ctx, label, usage, timing);
    return picks;
  };
  let resolved = await resolvePCConcept(concept, { selectChoices: choiceSelector });
  concept.traits = [slugify(resolved.ancestryDoc.name), slugify(resolved.classDoc.name)];
  // A second class equal to the main class is no multiclass: drop it and warn, never substitute.
  if (concept.multiclass && slugify(resolved.classDoc.name) === concept.multiclass) {
    console.warn(`${MODULE_ID} | multiclass "${concept.multiclass}" is the main class — no second class`);
    concept.multiclass = null;
  }

  // The real class document owns the casting mode and base slot plan.
  // A Mystic's or Witchwarper's tradition comes from the Connection or
  // Paradox planned above (resolvePCConcept ran planClassPaths), never
  // from the AI; with none proven the class gets no spell entry.
  const castingProfile = pcSpellcastingProfile(resolved.classDoc);
  if (!allowSpellcasting) concept.spellcasting = null;
  if (allowSpellcasting && castingProfile) {
    const classTradition = classSpellTradition(castingProfile, resolved.pathPlan);
    if (!classTradition) {
      console.warn(`${MODULE_ID} | ${resolved.classDoc.name}: spell tradition not proven from the planned class path — no class spell entry`);
      concept.spellcasting = null;
    } else if (!concept.spellcasting) {
      concept.spellcasting = { tradition: classTradition, spells: [] };
    }
    concept.spellcastingNoticeKey = !classTradition
      ? "SIMPLYSF2E.Preview.PCSpellTraditionUnproven"
      : castingProfile.tradition
        ? "SIMPLYSF2E.Preview.PCBaseSpellPlan"
        : "SIMPLYSF2E.Preview.PCVariableSpellPlan";
    if (concept.spellcasting) {
      concept.spellcasting.tradition = classTradition;
      const plan = pcSpellPlan(concept.level, castingProfile);
      concept.spellcasting.plannedPicks = plan.picks;
      // A spell database (Technomancer) is selected against its own caps; the
      // daily slots above stay the completion check for prepared spells.
      concept.spellcasting.selectionPicks = plan.database ? plan.database.caps : null;
      concept.spellcasting.database = Boolean(plan.database);
      concept.spellcasting.signatureRanks = plan.signatureRanks;
      concept.spellcasting.preparationMode = castingProfile.mode;
      concept.spellcasting.maxRank = Math.max(...Object.entries(plan.slots)
        .filter(([, count]) => count > 0).map(([rank]) => Number(rank)));
    }
  } else if (concept.spellcasting) {
    concept.spellcastingNoticeKey = "SIMPLYSF2E.Preview.PCApproximateSpellPlan";
  }

  await step("feats");
  if (resolved.featSlots.length) {
    const { picks, usage: featUsage, timing: featTiming } = await ctx.ai.selectFeats({
      concept, slots: resolved.featSlots, onProgress: progressFor(ctx), signal: ctx.signal
    });
    recordUsage(ctx, ctx.labels.feats, featUsage, featTiming);
    resolved.feats = await resolveFeatPicks(resolved.featSlots, picks, { exactContent: true });
    // Free Archetype slot-fit check without a grant graph: each resolved
    // archetype fill must sit in its own archetype slot with a readable
    // archetype trait at or below the slot level. Candidate time already
    // proved ordinary prerequisites against the staged actor; placement
    // here runs without skill data, so it checks slot fit only. A
    // rejected fill keeps its name but loses its entry and is marked
    // placement "rejected": completion treats it as an unresolved line
    // that blocks creation, because other legal candidates may have fit
    // the slot (fail-closed). A slot that never had a fill keeps a plain
    // null entry, which is an empty, non-blocking slot.
    const archetypePositions = [];
    resolved.featSlots.forEach((slot, index) => {
      if (slot?.archetype === true) archetypePositions.push(index);
    });
    if (archetypePositions.length) {
      const { dropped } = validateArchetypeSlotPlacement(
        archetypePositions.map((index) => resolved.featSlots[index]),
        archetypePositions.map((index) => resolved.feats[index]),
        archetypePlacementContext(resolved, concept)
      );
      for (const { index, name } of dropped) {
        const position = archetypePositions[index];
        resolved.feats[position] = {
          ...resolved.feats[position],
          name: name ?? resolved.feats[position]?.name ?? "archetype feat",
          entry: null,
          placement: "rejected"
        };
      }
    }
  } else {
    resolved.feats = [];
  }

  // Same defensive filter as the NPC pipeline: allowSpellcasting is only
  // enforced in the AI prompt, so a non-compliant model output can still
  // return a valid tradition.
  if (!allowSpellcasting) concept.spellcasting = null;
  // A placed caster dedication gets its own spell list (a separate archetype
  // entry, never merged into the class list). Its tradition is proven in
  // archetypeCasterPlan or the dedication is skipped.
  // Pre-answer a Mystic/Witchwarper dedication's Connection/Paradox first:
  // the chosen option carries the archetype entry's tradition.
  if (allowSpellcasting) {
    resolved.archetypeBridges = await resolveArchetypeBridges(concept, resolved, { selectChoices: choiceSelector });
  }
  const archetype = allowSpellcasting ? archetypeCasterPlan(concept, resolved) : null;
  concept.archetypeSpellcasting = archetype ? {
    tradition: archetype.tradition, preparationMode: archetype.mode,
    plannedPicks: archetype.counts, maxRank: archetype.maxRank, spells: []
  } : null;

  // Both refine helpers reuse the NPC pipeline; the PC spell pass also
  // receives a class-qualified plan where supported. The
  // PC concept carries the same fields they read (blurb/description/
  // traits/strikes/equipment/loot/level/name/rarity).
  // Gate on the SAME condition the step list above was built from, same
  // as the NPC pipeline: only call onStep("spells") when that key exists.
  if (allowSpellcasting && concept.spellcasting) await step("spells");
  await refineSpells(concept, ctx);
  await refineArchetypeSpells(concept, ctx);

  await step("equipment");
  await refineEquipment(concept, ctx);

  await step("loot");
  await refinePCLoot(concept, ctx, treasureAmount);

  await step("match");
  // Spell, equipment and loot grounding replaced the concept's first-draft
  // picks — re-resolve those parts (the ABC/grants/feat-slot lookups above
  // are cheap and index-cached, so redoing them here is harmless; keep the
  // feat picks already made).
  const final = await resolvePCConcept(concept, { exactContent: true, pathPlan: resolved.pathPlan });
  resolved = { ...final, feats: resolved.feats, pathPlan: resolved.pathPlan, archetypeBridges: resolved.archetypeBridges };
  // Cross-bucket dedup BEFORE any budget math sees the loot list: the AI
  // sometimes lists the same named item as both starting equipment and
  // loot (issue found in live QA — a "+1 Striking Dwarven War Axe" and a
  // "Sturdy Shield (Minor)" both shipped twice). buildEquipmentItems's own
  // dedup only catches repeats WITHIN equipment, so this drops any loot
  // entry whose name already appears in equipment. Must happen before the
  // budget below, or the budget counts gp for an item that then gets
  // dropped and the PC ends up under-provisioned.
  resolved.loot = dedupeLootAgainstEquipment(resolved.loot, resolved.equipment);
  // Starting wealth: GM Core Table 10-10 Character Wealth's lump sum for
  // a character created at this level (pcStartingWealthGp), NOT
  // treasureBudget() (an NPC per-encounter share of a PARTY total). PC
  // equipment embeds at its real gp value (unlike NPC gear, which is
  // free by design), so that value is paid for out of starting wealth
  // FIRST — only the remainder is left as a loot budget for
  // applyTreasureBudget to fill with items/coin. Without this, equipment
  // and loot both drew on the full wealth target and a PC's total assets
  // exceeded it by the gear's full value (worse at higher level, where
  // runes scale). applyTreasureBudget itself is reused completely
  // unchanged — it only ever flexes COIN entries, so the magic items
  // refinePCLoot just grounded are left alone and only the coin
  // remainder is padded/trimmed to hit the (reduced) target.
  const wealthTarget = pcStartingWealthGp(concept.level, treasureAmount);
  const equipmentGp = await equipmentValueGp(resolved.equipment);
  if (equipmentGp > wealthTarget) {
    console.warn(`${MODULE_ID} | PC equipment (${gpToCredits(equipmentGp)} credits) alone exceeds the starting wealth target (${gpToCredits(wealthTarget)} credits) — keeping the gear and flooring the loot budget at 0`);
  }
  const lootBudget = Math.max(wealthTarget - equipmentGp, 0);
  // PC-only: applyTreasureBudget() never trims NAMED items (by design,
  // for NPC treasure), so AI-named loot (e.g. three separate +1 armors)
  // could ship far over the starting-wealth budget. Trim named loot to
  // the budget FIRST — ascending price order naturally keeps cheap
  // consumables and drops the priciest overflow — then let
  // applyTreasureBudget do its usual coin-only pad/trim against whatever
  // value remains.
  resolved.loot = enforceNamedLootBudget(resolved.loot, lootBudget);
  // applyTreasureBudget() returns the loot unchanged for a budget of 0
  // (creature callers rely on that), so a PC whose gear already uses up
  // the starting wealth would keep every drafted coin line. Drop them here.
  if (lootBudget <= 0) {
    const coinLines = resolved.loot.filter((l) => parseCoins(l.name));
    if (coinLines.length) {
      resolved.loot = resolved.loot.filter((l) => !parseCoins(l.name));
      console.warn(`${MODULE_ID} | dropped ${gpToCredits(lootValueGp(coinLines))} credits (credits/UPB) of drafted coin: the PC's gear already uses up the starting wealth`);
    }
  }
  resolved.loot = await applyTreasureBudget(resolved.loot, lootBudget);

  // If most of the (equipment-adjusted) loot budget still sits as coin
  // after the first purchase pass, make ONE more pass to convert it into
  // real items (issue #64 item 6: PCs were leaving too much unspent
  // gold). Bounded to a single retry.
  const coinGp = lootValueGp(resolved.loot.filter((l) => parseCoins(l.name)));
  if (lootBudget > 0 && coinGp > lootBudget * 0.25) {
    try {
      const { loot: draft, usage: extraUsage } = await ctx.ai.generatePCLoot({
        concept, amount: treasureAmount, onProgress: progressFor(ctx), signal: ctx.signal
      });
      recordUsage(ctx, ctx.labels.loot, extraUsage);
      // Keep the already-grounded items, add the new draft, re-ground and re-budget.
      concept.loot = [...concept.loot.filter((l) => !parseCoins(l.name)), ...normalizeLoot(draft)];
      await refineLoot(concept, ctx);
      const topUp = await resolvePCConcept(concept, { exactContent: true, pathPlan: resolved.pathPlan });
      resolved = { ...topUp, feats: resolved.feats, pathPlan: resolved.pathPlan, archetypeBridges: resolved.archetypeBridges };
      resolved.loot = dedupeLootAgainstEquipment(resolved.loot, resolved.equipment);
      resolved.loot = enforceNamedLootBudget(resolved.loot, lootBudget);
      resolved.loot = await applyTreasureBudget(resolved.loot, lootBudget);
    } catch (err) {
      if (err?.cancelled || err?.runLimit) throw err;
      console.warn(`${MODULE_ID} | extra PC purchase pass failed, leaving remaining wealth as coin`, err);
    }
  }
  const manifest = completionManifest({ mode: "character", concept, resolved });
  throwIfCancelled(ctx);
  assertComplete(manifest);
  return { concept, resolved, manifest };
}
