/** Pizza circle, in units of the square canvas (0–1). */
export const PIZZA_RADIUS = 0.445;

/** Sauce width as a fraction of the reference diameter. */
export const WIDTH_MIN = 0.010;
export const WIDTH_MAX = 0.034;
export const WIDTH_TAP = 0.030;
export const WIDTH_POOL = 0.046;

export type Dab = {
  x: number;
  y: number;
  w: number;
  shine?: boolean;
};

export type Stroke = {
  segments: Dab[][];
};

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function insidePizza(x: number, y: number) {
  const dx = x - 0.5;
  const dy = y - 0.5;
  return dx * dx + dy * dy <= PIZZA_RADIUS * PIZZA_RADIUS;
}

/** First point where the segment crosses the pizza edge. */
export function circleHit(
  from: { x: number; y: number },
  to: { x: number; y: number },
): { x: number; y: number } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const fx = from.x - 0.5;
  const fy = from.y - 0.5;
  const a = dx * dx + dy * dy;
  if (a < 1e-12) return { x: to.x, y: to.y };
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - PIZZA_RADIUS * PIZZA_RADIUS;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return { x: to.x, y: to.y };
  const root = Math.sqrt(disc);
  const times = [(-b - root) / (2 * a), (-b + root) / (2 * a)].filter(
    (t) => t >= 0 && t <= 1,
  );
  if (!times.length) return { x: to.x, y: to.y };
  const t = Math.min(...times);
  return { x: from.x + dx * t, y: from.y + dy * t };
}

export function widthForSpeed(diametersPerSecond: number) {
  // At roughly constant flow, a faster stroke deposits less sauce per unit of length.
  const flow = 0.24 / (0.24 + diametersPerSecond);
  return Math.sqrt(WIDTH_MIN ** 2 + (WIDTH_MAX ** 2 - WIDTH_MIN ** 2) * flow);
}

export function pizzaMetrics(size: number) {
  return {
    cx: size / 2,
    cy: size / 2,
    r: size * PIZZA_RADIUS,
  };
}

/** Points after `from`, ending at `to`, spaced for overlapping sauce dabs. */
export function samplesBetween(from: Dab, to: Dab, spacing: number): Dab[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  if (distance <= spacing) return [{ ...to }];
  const steps = Math.ceil(distance / spacing);
  const samples: Dab[] = [];
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    samples.push({
      x: from.x + dx * t,
      y: from.y + dy * t,
      w: from.w + (to.w - from.w) * t,
      shine: t === 1 ? to.shine : undefined,
    });
  }
  return samples;
}
