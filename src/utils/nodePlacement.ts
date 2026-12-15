export type Position = { x: number; y: number };
export type NodeRect = Position & { width: number; height: number };

const SEARCH_RADIUS = 5;
const NODE_GAP = 24;

export function findNodePosition(
  viewport: NodeRect,
  occupied: NodeRect[],
  size: { width: number; height: number },
): Position {
  const center = {
    x: viewport.x + (viewport.width - size.width) / 2,
    y: viewport.y + (viewport.height - size.height) / 2,
  };
  const maxOffsetX = Math.max(0, (viewport.width - size.width) / 2);
  const maxOffsetY = Math.max(0, (viewport.height - size.height) / 2);
  const stepX = Math.min(size.width + NODE_GAP, maxOffsetX / SEARCH_RADIUS);
  const stepY = Math.min(size.height + NODE_GAP, maxOffsetY / SEARCH_RADIUS);

  function vacant({ x, y }: Position): boolean {
    return !occupied.some((rect) =>
      x < rect.x + rect.width && x + size.width > rect.x &&
      y < rect.y + rect.height && y + size.height > rect.y,
    );
  }

  if (vacant(center)) return center;

  for (let ring = 1; ring <= SEARCH_RADIUS; ring++) {
    for (let y = -ring; y <= ring; y++) {
      for (let x = -ring; x <= ring; x++) {
        if (Math.max(Math.abs(x), Math.abs(y)) !== ring) continue;
        const candidate = { x: center.x + x * stepX, y: center.y + y * stepY };
        if (vacant(candidate)) return candidate;
      }
    }
  }

  // A crowded canvas still gets a visible node.
  return center;
}
