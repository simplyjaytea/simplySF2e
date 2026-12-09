import { MODULE_ID } from "./settings.mjs";

/** Existing SF2e world merchants only. A synthetic token actor is not a merchant target. */
export function canRestockMerchant(actor, user) {
  return Boolean(user?.isGM && actor?.type === "loot" && !actor.isToken && !actor.pack
    && actor.system?.lootSheetType === "Merchant" && actor.canUserModify?.(user, "update"));
}

function stockSource(data) {
  const source = data?._stats?.compendiumSource ?? data?.flags?.core?.sourceId;
  return typeof source === "string" && source.startsWith("Compendium.") ? source : null;
}

function sameStockItem(item, data) {
  const stored = item._source ?? item;
  const source = stockSource(data);
  return source !== null && stockSource(stored) === source && item.name === data.name
    && item.type === data.type && !stored.system?.containerId
    && (stored.system?.grade ?? "commercial") === (data.system?.grade ?? "commercial");
}

function stockPrice(item) {
  return (item._source ?? item).system?.price ?? item.system?.price;
}

function atSamePrice(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function matchingStock(actor, data, canStack) {
  const matches = [...actor.items.values()].filter((item) =>
    sameStockItem(item, data) && canStack(item, data) && stockPrice(item) != null);
  const originals = matches.filter((item) => !(item._source ?? item).flags?.[MODULE_ID]?.merchantRestockLot);
  const preferred = originals.length ? originals : matches;
  const first = preferred[0];
  return first && preferred.every((item) => atSamePrice(stockPrice(item), stockPrice(first))) ? first : null;
}

/**
 * Review additive stock lots. Existing items supply the price but are never
 * updated, so overlapping approvals and purchases cannot lose quantities.
 */
export function planMerchantRestock(actor, stock, { canStack, makeId }) {
  const reserved = new Set();
  return stock.map((row) => {
    if (!stockSource(row.itemData) || !Number.isSafeInteger(row.quantity) || row.quantity < 1) {
      throw new RangeError("Invalid restock item");
    }
    const matched = matchingStock(actor, row.itemData, canStack);
    const id = makeId();
    if (actor.items.has(id) || reserved.has(id)) throw new RangeError("Invalid restock destination");
    reserved.add(id);
    const data = structuredClone(row.itemData);
    data._id = id;
    data.system.quantity = row.quantity;
    if (matched) data.system.price = structuredClone(stockPrice(matched));
    data.flags ??= {};
    data.flags[MODULE_ID] = { ...data.flags[MODULE_ID], merchantRestockLot: true };
    return { data, matchId: matched?.id ?? null };
  });
}

/** Recognize confirmed lots by their own IDs. A missing, previously sent lot
 * may have sold out, so don't resend it when the outcome is uncertain. */
export function pendingRestock(actor, plan, { canStack, attempted = new Set() }) {
  const creates = [];
  for (const { data, matchId } of plan) {
    const existing = actor.items.get(data._id);
    if (attempted.has(data._id)) {
      if (existing && sameStockItem(existing, data)
        && (existing._source ?? existing).flags?.[MODULE_ID]?.merchantRestockLot) continue;
      return null;
    }
    if (existing) return null;
    if (matchId) {
      const match = actor.items.get(matchId);
      if (!match || !sameStockItem(match, data) || !canStack(match, data)
        || !atSamePrice(stockPrice(match), data.system.price)) return null;
    }
    creates.push(data);
  }
  return creates;
}
