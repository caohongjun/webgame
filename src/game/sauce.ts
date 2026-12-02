import * as THREE from 'three';

export const SAUCE_REFERENCE_DIAMETER = 1.82;

const RING_STEPS = 10;
const CAP_STEPS = 4;
const SAMPLE_SPACING = 0.009;
const SMOOTHING_SAMPLES = 4;
const TAPER_LENGTH = 0.065;
const LANDING_RESPONSE_MS = 24;
const MAX_LANDING_LAG = SAUCE_REFERENCE_DIAMETER * 0.022;
const VOLUME_REFERENCE_WIDTH = 0.023;

export type SaucePosition = { x: number; z: number };
export type SaucePoint = SaucePosition & { w: number; pooled?: boolean };

export function landSauce(from: SaucePosition, nozzle: SaucePosition, elapsed: number): SaucePosition {
  const distance = Math.hypot(nozzle.x - from.x, nozzle.z - from.z);
  // Let the strand trail the nozzle, with a short limit so fast strokes still track the gesture.
  const timeFollow = -Math.expm1(-Math.max(0, elapsed) / LANDING_RESPONSE_MS);
  const maxLagFollow = 1 - MAX_LANDING_LAG / Math.max(distance, MAX_LANDING_LAG);
  const follow = Math.max(timeFollow, maxLagFollow);
  return {
    x: THREE.MathUtils.lerp(from.x, nozzle.x, follow),
    z: THREE.MathUtils.lerp(from.z, nozzle.z, follow),
  };
}

export function lineVolume(distance: number, fromWidth: number, toWidth: number) {
  // Integrate the squared width across a segment that changes thickness.
  return distance * (fromWidth ** 2 + fromWidth * toWidth + toWidth ** 2) / (3 * VOLUME_REFERENCE_WIDTH ** 2);
}

export function dropVolume(width: number) {
  return (2 * width ** 3) / (3 * VOLUME_REFERENCE_WIDTH ** 2);
}
type Sample = { x: number; z: number; radius: number };
type Ring = Sample & { dx: number; dz: number };

function sampleStroke(points: SaucePoint[], taperEnd: boolean): Sample[] {
  const radiusScale = SAUCE_REFERENCE_DIAMETER / 2;
  const first = points[0];
  const samples = [{ x: first.x, z: first.z, radius: first.w * radiusScale }];
  let length = 0;
  let nextDistance = SAMPLE_SPACING;

  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1];
    const to = points[index];
    const distance = Math.hypot(to.x - from.x, to.z - from.z);
    const end = length + distance;
    for (; nextDistance < end; nextDistance += SAMPLE_SPACING) {
      const progress = (nextDistance - length) / distance;
      samples.push({
        x: THREE.MathUtils.lerp(from.x, to.x, progress),
        z: THREE.MathUtils.lerp(from.z, to.z, progress),
        radius: THREE.MathUtils.lerp(from.w, to.w, progress) * radiusScale,
      });
    }
    length = end;
  }

  const last = points[points.length - 1];
  if (length > 0) {
    if (samples.length > 1 && nextDistance - length > SAMPLE_SPACING / 2) samples.pop();
    samples.push({ x: last.x, z: last.z, radius: last.w * radiusScale });
  }

  const taperLength = taperEnd ? Math.min(TAPER_LENGTH, length * 0.28) : 0;
  const tipScale = THREE.MathUtils.lerp(0.52, 0.79, THREE.MathUtils.smoothstep(last.w, 0.012, 0.032));
  // Filter by distance along the line so dense pointer events don't dominate.
  return samples.map((_, index) => {
    const span = Math.min(SMOOTHING_SAMPLES, index, samples.length - 1 - index);

    let x = 0;
    let z = 0;
    let radius = 0;
    for (let offset = -span; offset <= span; offset += 1) {
      const sample = samples[index + offset];
      const weight = span + 1 - Math.abs(offset);
      x += sample.x * weight;
      z += sample.z * weight;
      radius += sample.radius * weight;
    }
    const totalWeight = (span + 1) ** 2;
    const remainingDistance = index === samples.length - 1 ? 0 : length - index * SAMPLE_SPACING;
    const taper = taperLength > 0
      ? THREE.MathUtils.lerp(tipScale, 1, THREE.MathUtils.smoothstep(remainingDistance, 0, taperLength))
      : 1;
    return { x: x / totalWeight, z: z / totalWeight, radius: radius * taper / totalWeight };
  });
}

function canJoinRings(from: Ring, to: Ring) {
  const x = to.x - from.x;
  const z = to.z - from.z;
  const turn = Math.abs(from.dx * to.dz - from.dz * to.dx);
  // An inner edge that doubles back would turn the top faces inside out.
  return x * from.dx + z * from.dz > turn * to.radius
    && x * to.dx + z * to.dz > turn * from.radius;
}

export function sauceGeometry(
  points: SaucePoint[],
  surfaceHeight: (x: number, z: number) => number,
  taperEnd = false,
) {
  const samples = sampleStroke(points, taperEnd);
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  function addRing(ring: Ring, scale: number, connect: boolean) {
    const { x, z, dx, dz } = ring;
    const radius = ring.radius * scale;
    const floor = surfaceHeight(x, z);
    // Follow the surface across the width as well as along the stroke.
    const left = surfaceHeight(x - dz * radius, z + dx * radius);
    const right = surfaceHeight(x + dz * radius, z - dx * radius);
    const height = radius * THREE.MathUtils.lerp(0.99, 0.60, THREE.MathUtils.smoothstep(ring.radius, 0.015, 0.042));
    const start = positions.length / 3;
    for (let side = 0; side <= RING_STEPS; side += 1) {
      const angle = Math.PI * side / RING_STEPS;
      const across = Math.cos(angle);
      const sideways = across * radius;
      const top = Math.sin(angle);
      const base = THREE.MathUtils.lerp(floor, across >= 0 ? left : right, Math.abs(across));
      positions.push(x - dz * sideways, base - 0.001 + height * top, z + dx * sideways);
      const shade = 0.65 + top * 0.35;
      colors.push(shade, shade, shade);

      if (connect && side < RING_STEPS) {
        const current = start + side - RING_STEPS - 1;
        const next = start + side;
        indices.push(current, next, current + 1, next, next + 1, current + 1);
      }
    }
  }

  function addCap(ring: Ring, start: boolean) {
    for (let step = 1; step <= CAP_STEPS; step += 1) {
      const angle = (Math.PI / 2) * (start ? CAP_STEPS + 1 - step : step) / CAP_STEPS;
      const offset = Math.sin(angle) * ring.radius * (start ? -1 : 1);
      addRing({ ...ring, x: ring.x + ring.dx * offset, z: ring.z + ring.dz * offset }, Math.cos(angle), !start || step > 1);
    }
  }

  let previousRing: Ring | undefined;
  for (const [index, point] of samples.entries()) {
    const previous = samples[Math.max(0, index - 1)];
    const next = samples[Math.min(index + 1, samples.length - 1)];
    const heading = Math.atan2(next.z - previous.z, next.x - previous.x);
    const ring = { ...point, dx: Math.cos(heading), dz: Math.sin(heading) };

    if (!previousRing || !canJoinRings(previousRing, ring)) {
      if (previousRing) addCap(previousRing, false);
      addCap(ring, true);
    }
    addRing(ring, 1, true);
    previousRing = ring;
  }
  if (previousRing) addCap(previousRing, false);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
