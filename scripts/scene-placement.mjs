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
  // Reserve the hardest footprints first, but keep output matched to the roster.
  const followers = tokens.map((token, index) => ({ token, index, ...token.getSize() }))
    .sort((a, b) => b.width * b.height - a.width * a.height);
  // Cache snapped, scene-safe positions as needed. Only the followers move
  // during retries; never rescan the scene for each alternative arrangement.
  function* candidates({ token, width, height }) {
    const seen = new Set();
    for (let ring = 1; ring <= 12; ring += 1) {
      for (let j = -ring; j <= ring; j += 1) {
        for (let i = -ring; i <= ring; i += 1) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
          const { x, y } = token.getSnappedPosition({ x: anchor.x + i * step, y: anchor.y + j * step });
          const rect = { x, y, width, height };
          const key = `${x}:${y}`;
          if (!inside(rect, bounds) || seen.has(key)) continue;
          seen.add(key);
          if (!occupied.some((other) => intersects(other, rect))) yield rect;
        }
      }
    }
  }
  const choices = followers.map((f) => ({ cache: [], iterator: candidates(f) }));
  const placed = [];
  // Bound the search on impossible layouts so the GM's window stays responsive.
  let remaining = 50000;
  function fit(depth) {
    if (depth === followers.length) return true;
    const { cache, iterator } = choices[depth];
    for (let i = 0; remaining > 0; i += 1) {
      const rect = cache[i] ??= iterator.next().value;
      if (!rect) return false;
      remaining -= 1;
      if (placed.some((other) => intersects(other, rect))) continue;
      placed.push(rect);
      if (fit(depth + 1)) {
        positions[followers[depth].index + 1] = { x: rect.x, y: rect.y };
        return true;
      }
      placed.pop();
    }
    return false;
  }
  return fit(0) ? positions : null;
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
