// Distance from point (px, py) to line segment (x1, y1)-(x2, y2)
export function distToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): { dist: number; t: number } {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return { dist: Math.hypot(px - x1, py - y1), t: 0 };
  let t = ((px - x1) * dx + (py - y1) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return { dist: Math.hypot(px - projX, py - projY), t };
}

// Distance from point to polyline (curve points)
export function distToPolyline(
  px: number,
  py: number,
  pts: { x: number; y: number }[]
): number {
  let minDist = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const { dist } = distToSegment(
      px,
      py,
      pts[i].x,
      pts[i].y,
      pts[i + 1].x,
      pts[i + 1].y
    );
    if (dist < minDist) minDist = dist;
  }
  return minDist;
}

// Color mapper for Orthogonal Quality (0.0 to 1.0, higher is better)
// 0.0 -> Red, 0.3 -> Orange, 0.7 -> Yellow/Green, 1.0 -> High Emerald
export function getOrthoQualityColor(q: number, alpha: number = 0.5): string {
  const clamped = Math.max(0, Math.min(1, q));
  if (clamped < 0.2) {
    return `rgba(239, 68, 68, ${alpha})`; // Red
  } else if (clamped < 0.5) {
    return `rgba(245, 158, 11, ${alpha})`; // Amber
  } else if (clamped < 0.75) {
    return `rgba(234, 179, 8, ${alpha})`; // Yellow
  } else {
    return `rgba(16, 185, 129, ${alpha})`; // Emerald
  }
}

// Color mapper for Aspect Ratio (1.0 to 100.0, lower is better for isotropic cells)
export function getAspectRatioColor(ar: number, alpha: number = 0.5): string {
  if (ar <= 2.5) {
    return `rgba(56, 189, 248, ${alpha})`; // Sky blue
  } else if (ar <= 10.0) {
    return `rgba(168, 85, 247, ${alpha})`; // Purple
  } else if (ar <= 30.0) {
    return `rgba(245, 158, 11, ${alpha})`; // Amber
  } else {
    return `rgba(239, 68, 68, ${alpha})`; // Red
  }
}
