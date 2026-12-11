import assert from "node:assert/strict";
import { encounterTokenPositions, placeCreatedActors } from "./scene-placement.mjs";

const size = (width, height = width) => ({
  getSize: () => ({ width, height }),
  getSnappedPosition: ({ x, y }) => ({ x: Math.round(x / 50) * 50, y: Math.round(y / 50) * 50 })
});
const anchor = { x: 150, y: 150, elevation: 20, ...size(100), toObject: () => ({ actorId: "a", _id: "preview", hidden: true }) };
const bounds = { x: 0, y: 0, width: 250, height: 250 };
const group = encounterTokenPositions(anchor, [size(100), size(50), size(50)], { bounds, step: 50 });
assert.equal(group.length, 4);
assert.deepEqual(group[0], { x: 150, y: 150 });
assert.equal(new Set(group.map(({ x, y }) => `${x}:${y}`)).size, 4);
assert.ok(group.every(({ x, y }) => x >= 0 && y >= 0 && x < 250 && y < 250));
assert.equal(encounterTokenPositions(anchor, [size(300)], { bounds, step: 50 }), null);

const calls = [];
let previewResult = [anchor];
let current = true;
const scene = { createEmbeddedDocuments: async (type, data) => {
  calls.push([type, data]);
  return data;
} };
const canvas = {
  scene, ready: true, level: { id: "upper" }, dimensions: { sceneRect: bounds, size: 50 },
  tokens: { activate() {}, placeTokens: async (docs, options) => {
    assert.equal(docs.length, 1, "native Foundry preview asks for one group anchor");
    assert.equal(options.create, false);
    return previewResult;
  } }
};
const actors = ["a", "b"].map((id) => ({
  getTokenDocument: async (data, options) => {
    assert.equal(data.level, "upper");
    assert.equal(options.parent, scene);
    return { ...size(50), toObject: () => ({ actorId: id, texture: { src: "token.webp" } }) };
  }
}));
const tokens = await placeCreatedActors({ canvas, actors, isCurrent: () => current });
assert.equal(calls.length, 1);
assert.equal(calls[0][0], "Token");
assert.equal(tokens[0]._id, undefined);
assert.equal(tokens[0].hidden, true);
assert.equal(tokens[1].actorId, "b");
assert.equal(tokens[1].elevation, 20);
assert.equal(tokens[1].texture.src, "token.webp");
// The first automatic square is northwest of the GM's chosen anchor.
const existing = { x: 100, y: 100, ...size(50), locatedInLevel: (level) => level === canvas.level };
scene.tokens = [existing];
const onPopulatedMap = await placeCreatedActors({ canvas, actors, isCurrent: () => current });
assert.notDeepEqual([onPopulatedMap[1].x, onPopulatedMap[1].y], [100, 100]);
assert.deepEqual([onPopulatedMap[0].x, onPopulatedMap[0].y], [150, 150]);
scene.tokens = [{ ...existing, locatedInLevel: () => false }];
const otherFloor = await placeCreatedActors({ canvas, actors, isCurrent: () => current });
assert.deepEqual([otherFloor[1].x, otherFloor[1].y], [100, 100]);
scene.tokens = [{ ...existing, x: 0, y: 0, ...size(250) }];
assert.equal(await placeCreatedActors({ canvas, actors, isCurrent: () => current }), null);
assert.equal(calls.length, 3, "a full map receives no partial group");
previewResult = [];
assert.deepEqual(await placeCreatedActors({ canvas, actors, isCurrent: () => current }), []);
previewResult = [anchor];
current = false;
assert.deepEqual(await placeCreatedActors({ canvas, actors, isCurrent: () => current }), []);
assert.equal(calls.length, 3);
console.log("scene-placement: one confirmation, prototype settings, scene guard and cancellation passed");
