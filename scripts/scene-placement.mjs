function intersects(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x
    && a.y < b.y + b.height && a.y + a.height > b.y;
}

function inside(rect, bounds) {
  return rect.x >= bounds.x && rect.y >= bounds.y
    && rect.x + rect.width <= bounds.x + bounds.width
    && rect.y + rect.height <= bounds.y + bounds.height;
}

/** Start with the GM's confirmed token. Fit the rest into nearby free grid positions. */
export function encounterTokenPositions(anchor, tokens, { bounds, step, obstacles = [] }) {
  const occupied = [{ x: anchor.x, y: anchor.y, ...anchor.getSize() }, ...obstacles];
  if (!inside(occupied[0], bounds) || !Number.isFinite(step) || step <= 0) return null;
  const positions = [{ x: anchor.x, y: anchor.y }];
  for (const token of tokens) {
    const { width, height } = token.getSize();
    let position = null;
    for (let ring = 1; ring <= 12 && !position; ring += 1) {
      for (let j = -ring; j <= ring && !position; j += 1) {
        for (let i = -ring; i <= ring; i += 1) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
          const { x, y } = token.getSnappedPosition({ x: anchor.x + i * step, y: anchor.y + j * step });
          const rect = { x, y, width, height };
          if (!inside(rect, bounds) || occupied.some((other) => intersects(other, rect))) continue;
          position = { x, y };
          occupied.push(rect);
          break;
        }
      }
    }
    if (!position) return null;
    positions.push(position);
  }
  return positions;
}

/** Use Foundry's own native cursor preview and confirm the group in a single scene write. */
export async function placeCreatedActors({ canvas, actors, isCurrent }) {
  const { scene, level, tokens: layer } = canvas;
  const ready = () => canvas.ready && canvas.scene === scene && canvas.level === level && isCurrent();
  const tokens = await Promise.all(actors.map((actor) => actor.getTokenDocument({ level: level.id }, { parent: scene })));
  if (!ready()) return [];
  const [anchor] = await layer.placeTokens([tokens[0].toObject()], { create: false });
  if (!anchor || !ready()) return [];
  // The confirmed anchor belongs to the GM. Only the automatic placements
  // must avoid the footprints already on this floor, including hidden tokens.
  const obstacles = Array.from(scene.tokens ?? [])
    .filter((token) => token.locatedInLevel(level))
    .map((token) => ({ x: token.x, y: token.y, ...token.getSize() }));
  const positions = encounterTokenPositions(anchor, tokens.slice(1), {
    obstacles,
    bounds: canvas.dimensions.sceneRect,
    step: canvas.dimensions.size
  });
  if (!positions) return null;
  const data = [anchor, ...tokens.slice(1)].map((token, index) => {
    const source = token.toObject();
    delete source._id;
    return { ...source, ...positions[index], elevation: anchor.elevation };
  });
  return scene.createEmbeddedDocuments("Token", data);
}
