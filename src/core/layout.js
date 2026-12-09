// Greedy circle packing: biggest bubble in the center, the rest spiral outward
// into the first free spot, like the Apple Watch app grid.

export function pack(radii, width, height, gap = 10) {
  const cx = width / 2;
  const cy = height / 2;
  const placed = [];
  radii.forEach((r, i) => {
    if (i === 0) { placed.push({ x: cx, y: cy, r }); return; }
    let spot = null;
    for (let t = 0; t < 4000 && !spot; t++) {
      const angle = t * 0.37;
      const dist = 6 * Math.sqrt(t) * 3;
      const x = cx + Math.cos(angle) * dist;
      const y = cy + Math.sin(angle) * dist * 0.8;
      if (x - r < 4 || x + r > width - 4 || y - r < 4 || y + r > height - 4) continue;
      if (placed.every((p) => Math.hypot(p.x - x, p.y - y) >= p.r + r + gap)) spot = { x, y, r };
    }
    // If it doesn't fit, park it along the bottom edge scaled down rather than overlapping.
    placed.push(spot || { x: 20 + ((i * 47) % Math.max(40, width - 40)), y: height - 24, r: Math.min(r, 18), overflow: true });
  });
  return placed;
}
