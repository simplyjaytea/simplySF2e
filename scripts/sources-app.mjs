import { MODULE_ID, SETTINGS, getSetting } from "./settings.mjs";
import { CATEGORIES, CATEGORY_LABELS, DEFAULT_PACKS, detectAvailablePacks } from "./compendium.mjs";
import { applyFilter } from "./sources-filter.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/**
 * Settings menu: scan the world's Item compendiums and let the GM choose
 * which packs each category (abilities, spells, feats, equipment) may draw
 * from. Empty selection for a category falls back to the system defaults.
 */
export class SourcesConfigApp extends HandlebarsApplicationMixin(ApplicationV2) {
  #filter = { query: "", selectedOnly: false };

  /** Open Compendium Sources, or reach the window already open. Use this instead of `new SourcesConfigApp()`. */
  static open() {
    const live = foundry.applications.instances?.get?.(SourcesConfigApp.DEFAULT_OPTIONS.id);
    if (live) {
      // Not re-rendered: its pack checkboxes may hold unsaved changes.
      if (live.rendered === false) live.render(true);
      else SourcesConfigApp.#bringToFront(live);
      return live;
    }
    const app = new SourcesConfigApp();
    app.render(true);
    return app;
  }

  static #bringToFront(live) {
    if (live.minimized) live.maximize?.();
    live.bringToFront?.();
  }

  /** The settings menu builds its own instance under the fixed id: hand over to a window already open. */
  async render(options = {}, _options = {}) {
    const live = foundry.applications.instances?.get?.(SourcesConfigApp.DEFAULT_OPTIONS.id);
    if (live && live !== this && live instanceof SourcesConfigApp && live.rendered !== false) {
      SourcesConfigApp.#bringToFront(live);
      return live;
    }
    return super.render(options, _options);
  }

  static DEFAULT_OPTIONS = {
    id: "simplysf2e-sources",
    tag: "form",
    classes: ["simplysf2e"],
    window: {
      title: "SIMPLYSF2E.Sources.Title",
      icon: "fa-solid fa-book-atlas",
      resizable: true
    },
    position: { width: 560, height: 640 },
    form: {
      handler: SourcesConfigApp.#onSubmit,
      submitOnChange: false,
      closeOnSubmit: true
    },
    actions: {
      reset: SourcesConfigApp.#onReset
    }
  };

  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/sources.hbs`, scrollable: [""] }
  };

  async _prepareContext() {
    const detected = await detectAvailablePacks();
    const stored = getSetting(SETTINGS.sourcePacks) ?? {};
    const categories = CATEGORIES.map((key) => {
      const selected = new Set(
        Array.isArray(stored[key]) && stored[key].length ? stored[key] : DEFAULT_PACKS[key]
      );
      const packs = detected[key].map((pack) => ({
        ...pack, checked: selected.has(pack.id), isDefault: DEFAULT_PACKS[key].includes(pack.id)
      }));
      return { key, label: CATEGORY_LABELS[key], packs };
    });
    const { categories: filtered, ...counts } = applyFilter(categories, this.#filter);
    return { categories: filtered, noPacks: counts.total === 0, filter: { ...this.#filter, ...counts } };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    const root = this.element;
    const filterInput = root.querySelector("[data-source-filter]");
    if (!filterInput) return;
    const selectedOnly = root.querySelector("[data-source-selected-only]");
    const status = root.querySelector("[data-source-filter-status]");
    const countEl = root.querySelector("[data-source-filter-count]");
    const noMatch = root.querySelector("[data-source-no-match]");
    const categories = [...root.querySelectorAll("fieldset[data-source-category]")].map((fieldset) => ({
      fieldset,
      count: fieldset.querySelector("[data-source-count]"),
      packs: [...fieldset.querySelectorAll("label.spf-pack")].map((row) => {
        const checkbox = row.querySelector("input[type='checkbox']");
        return {
          row, checkbox, id: checkbox.dataset.pack, package: checkbox.dataset.package,
          title: row.querySelector(".spf-pack-title").textContent
        };
      })
    }));
    const update = () => {
      const focused = root.ownerDocument.activeElement;
      this.#filter = { query: filterInput.value, selectedOnly: selectedOnly.checked };
      const live = categories.map((category) => ({
        ...category,
        packs: category.packs.map((pack) => ({ ...pack, checked: pack.checkbox.checked }))
      }));
      const result = applyFilter(live, this.#filter);
      const packs = result.categories.flatMap((category) => category.packs);
      const hiddenFocus = packs.findIndex((pack) => pack.hidden && pack.checkbox === focused);
      if (hiddenFocus !== -1) {
        const next = packs.slice(hiddenFocus + 1).find((pack) => !pack.hidden)
          ?? packs.slice(0, hiddenFocus).findLast((pack) => !pack.hidden);
        (next?.checkbox ?? selectedOnly).focus();
      }
      for (const { fieldset, count, packs, selectedCount, hidden } of result.categories) {
        for (const pack of packs) pack.row.hidden = pack.hidden;
        fieldset.hidden = hidden;
        const label = game.i18n.format("SIMPLYSF2E.Sources.CategoryCount", { selected: selectedCount, total: packs.length });
        if (count.textContent !== label) count.textContent = label;
      }
      const label = game.i18n.format("SIMPLYSF2E.Sources.FilterStatus", { shown: result.shown, total: result.total });
      status.hidden = !result.active;
      noMatch.hidden = !result.noMatches;
      if (countEl.textContent !== label) countEl.textContent = label;
    };
    filterInput?.addEventListener("input", update);
    // The filter applies as the GM types. Enter must not submit the form (that saves and closes).
    filterInput?.addEventListener("keydown", (event) => {
      if (event.key === "Enter") event.preventDefault();
    });
    selectedOnly.addEventListener("change", update);
    for (const { packs } of categories) {
      for (const { checkbox } of packs) checkbox.addEventListener("change", update);
    }
    root.querySelector("[data-source-filter-clear]")?.addEventListener("click", () => {
      filterInput.value = "";
      selectedOnly.checked = false;
      update();
      filterInput.focus();
    });
    // re-apply filter from context on render
    update();
  }

  static async #onSubmit() {
    const selection = {};
    for (const category of CATEGORIES) {
      selection[category] = [
        ...this.element.querySelectorAll(`input[data-category="${category}"]:checked`)
      ].map((el) => el.dataset.pack);
    }
    await game.settings.set(MODULE_ID, SETTINGS.sourcePacks, selection);
    ui.notifications.info(game.i18n.localize("SIMPLYSF2E.Sources.Saved"));
  }

  static async #onReset() {
    const { DialogV2 } = foundry.applications.api;
    const confirmed = await DialogV2.confirm({
      window: { title: "SIMPLYSF2E.Sources.ResetTitle" },
      content: `<p>${game.i18n.localize("SIMPLYSF2E.Sources.ResetConfirm")}</p>`,
      rejectClose: false
    });
    if (!confirmed) return;
    await game.settings.set(MODULE_ID, SETTINGS.sourcePacks, {});
    ui.notifications.info(game.i18n.localize("SIMPLYSF2E.Sources.ResetDone"));
    await this.render();
  }
}
