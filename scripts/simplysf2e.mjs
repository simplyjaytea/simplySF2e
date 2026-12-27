import { MODULE_ID, SETTINGS, ensureProviderBank, getSetting, getProviderAuthWarningKey, migrateSettings, registerSettings } from "./settings.mjs";
import { GeneratorApp } from "./generator-app.mjs";
import { ItemForgeApp } from "./itemforge-app.mjs";
import { ShopApp } from "./shop-app.mjs";
import { TreasureApp } from "./treasure-app.mjs";
import { clearCompendiumCaches, clearCachesForChangedDocument } from "./compendium.mjs";
import { SourcesConfigApp } from "./sources-app.mjs";
import { ProviderSetupApp } from "./provider-setup-app.mjs";
import { WelcomeApp } from "./welcome-app.mjs";
import { shouldAutoOpenWelcome } from "./welcome.mjs";
import { WhatsNewApp } from "./whats-new-app.mjs";
import { SoundTestApp } from "./sound-test-app.mjs";
import { RELEASE_NOTES, unseenNotes, initialSeenIds, shouldAutoOpenWhatsNew } from "./whats-new.mjs";

let app = null;
let itemForgeApp = null;
let shopApp = null;
let treasureApp = null;
let welcomeApp = null;
let whatsNewApp = null;

function canOpenApps() {
  if (game.system?.id !== "sf2e") {
    if (game.user?.isGM) ui.notifications.error(game.i18n.localize("SIMPLYSF2E.Errors.WrongSystem"));
    return false;
  }
  if (!game.user?.isGM) {
    ui.notifications.warn(game.i18n.localize("SIMPLYSF2E.Errors.GMOnly"));
    return false;
  }
  return true;
}

function openGenerator() {
  if (!canOpenApps()) return null;
  app ??= new GeneratorApp();
  app.render(true);
  return app;
}

function openItemForge() {
  if (!canOpenApps()) return null;
  itemForgeApp ??= new ItemForgeApp();
  itemForgeApp.render(true);
  return itemForgeApp;
}

function openShop() {
  if (!canOpenApps()) return null;
  shopApp ??= new ShopApp();
  shopApp.render(true);
  return shopApp;
}

function openTreasure() {
  if (!canOpenApps()) return null;
  treasureApp ??= new TreasureApp();
  treasureApp.render(true);
  return treasureApp;
}

function openWelcome() {
  if (!canOpenApps()) return null;
  // The settings menu builds its own instance with the same id; reuse
  // whichever one is live so a cached copy is never left detached.
  const live = foundry.applications.instances?.get?.(WelcomeApp.DEFAULT_OPTIONS.id);
  welcomeApp = live ?? new WelcomeApp({}, openGenerator);
  welcomeApp.render(true);
  return welcomeApp;
}

// notes omitted = manual open: the newest notes, even when auto-open is off.
function openWhatsNew(notes = null) {
  if (!canOpenApps()) return null;
  const live = foundry.applications.instances?.get?.(WhatsNewApp.DEFAULT_OPTIONS.id);
  // A manual open on a window already on screen switches it to the manual view.
  if (live && notes === null) live.showManual();
  whatsNewApp = live ?? new WhatsNewApp({}, notes);
  whatsNewApp.render(true);
  return whatsNewApp;
}

function addDirectoryButton(html, { markerClass, icon, label, onClick, placement = "header" }) {
  const root = html instanceof HTMLElement ? html : html[0];
  if (!root || root.querySelector(`.${markerClass}`)) return;

  const button = document.createElement("button");
  button.type = "button";
  button.className = `spf-directory-button ${markerClass}`;
  button.innerHTML = `<i class="fa-solid ${icon}"></i> ${game.i18n.localize(label)}`;
  button.addEventListener("click", onClick);

  if (placement === "below-header-actions") {
    const header = root.querySelector(".directory-header");
    const row = document.createElement("div");
    row.className = "spf-directory-row";
    row.appendChild(button);
    if (header?.parentElement) {
      header.parentElement.insertBefore(row, header.nextSibling);
    } else {
      root.appendChild(row);
    }
    return;
  }

  const target = root.querySelector(".directory-header .header-actions")
    ?? root.querySelector(".directory-header")
    ?? root;
  target.appendChild(button);
}

Hooks.once("init", () => {
  registerSettings(SourcesConfigApp, ProviderSetupApp, WelcomeApp, WhatsNewApp, SoundTestApp);
  if (!Handlebars.helpers.eq) {
    Handlebars.registerHelper("eq", (a, b) => a === b);
  }
  // Shared markup of the tool windows, registered once here so each
  // HandlebarsApplicationMixin app can include it instead of duplicating the
  // block: {{> simplysf2e-progress}} (the progress card) and
  // {{> simplysf2e-statusbar}} (connection, model, readiness, key warning).
  foundry.applications.handlebars.loadTemplates({
    "simplysf2e-progress": `modules/${MODULE_ID}/templates/_progress.hbs`,
    "simplysf2e-statusbar": `modules/${MODULE_ID}/templates/_statusbar.hbs`
  });
});

Hooks.once("ready", async () => {
  if (game.system.id !== "sf2e") {
    if (game.user.isGM) {
      ui.notifications.error(game.i18n.localize("SIMPLYSF2E.Errors.WrongSystem"), { permanent: true });
    }
    return;
  }
  // Macro/console API: game.modules.get("simplysf2e").api.open(),
  // .openItemForge() for the magic item forge, .openShop() for the shop
  // generator, .openTreasure() for the treasure hoard and .openWelcome().
  const module = game.modules.get(MODULE_ID);
  module.api = { open: openGenerator, openItemForge, openShop, openTreasure, openWelcome, openWhatsNew: () => openWhatsNew() };

  // First-run welcome ("Until ready", JT 2026-10-03). Players never read the
  // settings; a failure here must not break the rest of the module's ready.
  if (!game.user.isGM) return;
  migrateSettings().catch((err) => console.warn(`${MODULE_ID} | could not migrate the settings`, err));
  let welcomeOpening = false;
  try {
    // Seed this browser's bank before Welcome reads the live route.
    await ensureProviderBank();
    welcomeOpening = shouldAutoOpenWelcome({
      isGM: true,
      systemId: game.system.id,
      dismissed: getSetting(SETTINGS.welcomeDismissed),
      providerReady: !getProviderAuthWarningKey()
    });
    if (welcomeOpening) openWelcome();
  } catch (err) {
    console.warn(`${MODULE_ID} | could not open the welcome window`, err);
  }

  // What's new: open once for notes this browser has not seen, unless
  // disabled or the welcome is opening now. With no stored list yet, a new
  // install marks every note seen (the welcome covers it) and an upgrading
  // GM sees them all once (whats-new.mjs initialSeenIds).
  try {
    let seenIds = getSetting(SETTINGS.whatsNewSeen);
    if (!Array.isArray(seenIds)) {
      seenIds = initialSeenIds(RELEASE_NOTES, { welcomeOpening });
      game.settings.set(MODULE_ID, SETTINGS.whatsNewSeen, seenIds)
        .catch((err) => console.warn(`${MODULE_ID} | could not save the What's new state`, err));
    }
    const unseen = unseenNotes(RELEASE_NOTES, seenIds);
    if (shouldAutoOpenWhatsNew({
      isGM: true,
      systemId: game.system.id,
      disabled: getSetting(SETTINGS.whatsNewDisabled),
      seenIds,
      unseenCount: unseen.length,
      welcomeOpening
    })) {
      openWhatsNew(unseen);
    }
  } catch (err) {
    console.warn(`${MODULE_ID} | could not open the What's new window`, err);
  }
});

/* Add a "SimplySF2e" button to the Actors directory header (GM only). */
Hooks.on("renderActorDirectory", (_directory, html) => {
  if (!game.user.isGM || game.system.id !== "sf2e") return;
  addDirectoryButton(html, {
    markerClass: "spf-generator-directory-button",
    icon: "fa-microchip",
    label: "SIMPLYSF2E.Generator.OpenButton",
    onClick: openGenerator
  });
  addDirectoryButton(html, {
    markerClass: "spf-shop-directory-button",
    icon: "fa-store",
    label: "SIMPLYSF2E.Shop.OpenButton",
    onClick: openShop
  });
  addDirectoryButton(html, {
    markerClass: "spf-treasure-directory-button",
    icon: "fa-gem",
    label: "SIMPLYSF2E.Treasure.OpenButton",
    onClick: openTreasure
  });
});

/*
 * Right-click an NPC in the Actors sidebar to reskin it (GM only).
 * Upstream: foundryvtt/pf2e v14-dev src/module/apps/sidebar/actor-directory.ts
 * lines 253-257 (hook `getActorContextOptions`, args (application, entries))
 * and lines 279-306 (entry shape: label, icon, visible(li), onClick(event, li)).
 */
Hooks.on("getActorContextOptions", (_directory, entries) => {
  if (!game.user?.isGM || game.system?.id !== "sf2e" || !Array.isArray(entries)) return;
  entries.push({
    label: game.i18n.localize("SIMPLYSF2E.ContextMenu.Reskin"),
    icon: "fa-solid fa-masks-theater",
    visible: (li) => game.actors.get(li?.dataset?.entryId)?.type === "npc",
    onClick: async (_event, li) => {
      const actor = game.actors.get(li?.dataset?.entryId);
      if (!actor) return;
      await openGenerator()?.reskinFromUuid(actor.uuid);
    }
  });
});

/* Add an "Item Forge" button to the Items directory header (GM only). */
Hooks.on("renderItemDirectory", (_directory, html) => {
  if (!game.user.isGM || game.system.id !== "sf2e") return;
  addDirectoryButton(html, {
    markerClass: "spf-itemforge-directory-button",
    icon: "fa-gears",
    label: "SIMPLYSF2E.ItemForge.OpenButton",
    onClick: openItemForge,
    placement: "below-header-actions"
  });
});

/*
 * World items and their actor/token copies share a companion macro. Delete
 * it only after the last world reference disappears, and only when its own
 * forge identity agrees. The initiating client alone handles cleanup.
 */
Hooks.on("deleteItem", async (item, _options, userId) => {
  if (userId !== game.user.id) return;
  const uuid = item?.getFlag?.(MODULE_ID, "activationMacroUuid");
  const forgeId = item?.getFlag?.(MODULE_ID, "forge")?.forgeId;
  if (!uuid || !forgeId) return;
  try {
    const referencesMacro = (candidate) => candidate !== item && candidate?.uuid !== item.uuid
      && candidate?.getFlag?.(MODULE_ID, "activationMacroUuid") === uuid;
    if (Array.from(game.items ?? []).some(referencesMacro)) return;
    if (Array.from(game.actors ?? []).some((actor) => Array.from(actor.items ?? []).some(referencesMacro))) return;
    for (const scene of game.scenes ?? []) {
      if (Array.from(scene.tokens ?? []).some((token) => Array.from(token.actor?.items ?? []).some(referencesMacro))) return;
    }
    const macro = await fromUuid(uuid);
    if (macro?.documentName === "Macro" && macro.getFlag?.(MODULE_ID, "forgeId") === forgeId) await macro.delete();
  } catch (err) {
    console.warn(`${MODULE_ID} | failed to clean up activation macro ${uuid}`, err);
  }
});

/*
 * Compendium caches (indexes, price samples, placeholder documents) follow the
 * GM's pack choice and the packs' content. `sourcePacks` is a world setting, so
 * its onChange fires on every client; settings.mjs raises the hook below.
 * Create/update/delete hooks fire for compendium documents too, with `.pack`
 * set to the pack id; world documents have no `pack` and are ignored, so an
 * ordinary actor update never clears anything.
 */
Hooks.on("simplysf2e.sourcePacksChanged", () => clearCompendiumCaches());
for (const name of ["createItem", "updateItem", "deleteItem", "createActor", "updateActor", "deleteActor"]) {
  Hooks.on(name, (doc) => clearCachesForChangedDocument(doc));
}

/*
 * The shared v14-dev rest macro still fires this exact hook name on the
 * initiating client, including player clients:
 *   foundryvtt/pf2e@v14-dev src/scripts/macros/rest-for-the-night.ts
 *   `Hooks.callAll("pf2e.restForTheNight", actor)`
 * No `sf2e.restForTheNight` (or other renamed hook) is cited in that source.
 * Residual: the event string remains `pf2e.*` even when game.system.id is
 * sf2e. Do not invent a replacement name. The owner resets only their
 * actor's forged daily counters.
 */
Hooks.on("pf2e.restForTheNight", async (actor) => {
  if (!actor?.isOwner || !actor.items) return;
  const updates = [];
  for (const item of actor.items) {
    const forge = item.getFlag?.(MODULE_ID, "forge");
    if (forge?.uses?.per === "day" && Number.isInteger(forge.uses.max) && forge.uses.max > 0 && forge.uses.value !== forge.uses.max) {
      updates.push({ _id: item.id, [`flags.${MODULE_ID}.forge.uses.value`]: forge.uses.max });
    }
  }
  if (updates.length) {
    try { await actor.updateEmbeddedDocuments("Item", updates); }
    catch (err) { console.warn(`${MODULE_ID} | failed to recharge forged items on rest`, err); }
  }
});

/*
 * Chat commands: /sf2e or /simplysf2e
 * Usage:
 *   /sf2e
 *   /sf2e itemforge
 *   /sf2e shop
 *   /sf2e treasure
 *   /sf2e welcome
 *   /sf2e whatsnew
 *   /sf2e [monster|npc|character|encounter] [level] [prompt]
 * A prompt starts a preview right away (the GM still clicks Create); without
 * one the command only fills in the form.
 */
Hooks.on("chatMessage", (_chatLog, message, _chatData) => {
  const trimmed = message.trim();
  // Whole command word only, any case: "/SF2E npc" counts, "/sf2efoo" does not.
  const command = /^\/(?:sf2e|simplysf2e)(?=\s|$)/i.exec(trimmed);
  if (!command) return true;
  if (!canOpenApps()) return false;

  const args = trimmed.slice(command[0].length).trim();
  if (!args) {
    openGenerator();
    return false;
  }

  if (/^welcome\b/i.test(args)) {
    openWelcome();
    return false;
  }

  if (/^whats?-?new\b/i.test(args)) {
    openWhatsNew();
    return false;
  }

  if (/^itemforge\b/i.test(args)) {
    openItemForge();
    return false;
  }

  if (/^shop\b/i.test(args)) {
    openShop();
    return false;
  }

  if (/^treasure\b/i.test(args)) {
    openTreasure();
    return false;
  }

  // Parse optional mode and level: e.g. "npc 5 cyberdoc with stolen cyberware"
  const match = /^(?:(monster|npc|character|encounter)(?=\s|$))?\s*(-?\d+)?\s*(.*)$/i.exec(args);
  const mode = match?.[1]?.toLowerCase();
  const level = match?.[2] ? Number(match[2]) : null;
  const prompt = match?.[3]?.trim();

  openGenerator();
  if (app && (mode || level != null || prompt)) {
    const update = {};
    if (mode) update.mode = mode;
    if (level != null) update.level = level;
    if (prompt) update.prompt = prompt;
    if (prompt) app.runFromChat?.(update)?.catch?.((err) => console.error(`${MODULE_ID} | chat command generation failed`, err));
    else app.setInput?.(update);
  }
  return false;
});
