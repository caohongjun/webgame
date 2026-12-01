import * as THREE from 'three';

export const SAUCE_REFERENCE_DIAMETER = 1.82;

const RING_STEPS = 10;
const CAP_STEPS = 4;
const SAMPLE_SPACING = 0.016;

export type SaucePoint = { x: number; z: number; w: number };
type Sample = { x: number; z: number; radius: number };

function sampleStroke(points: SaucePoint[]): Sample[] {
  const radiusScale = SAUCE_REFERENCE_DIAMETER / 2;
  const knots = points.map(({ x, z }) => new THREE.Vector3(x, 0, z));
  const samples = [{ x: knots[0].x, z: knots[0].z, radius: points[0].w * radiusScale }];
  if (knots.length === 1) return samples;

  const curve = new THREE.CatmullRomCurve3(knots);
  const sample = new THREE.Vector3();
  for (let index = 1; index < knots.length; index += 1) {
    const steps = Math.ceil(knots[index - 1].distanceTo(knots[index]) / SAMPLE_SPACING);
    for (let step = 1; step <= steps; step += 1) {
      const progress = step / steps;
      curve.getPoint((index - 1 + progress) / (knots.length - 1), sample);
      const width = THREE.MathUtils.lerp(points[index - 1].w, points[index].w, progress);
      samples.push({ x: sample.x, z: sample.z, radius: width * radiusScale });
    }
  }
  return samples;
}

export function sauceGeometry(points: SaucePoint[], surfaceHeight: (x: number, z: number) => number) {
  const samples = sampleStroke(points);
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  let length = 0;

  function addRing(x: number, z: number, radius: number, dx: number, dz: number, height: number) {
    const floor = surfaceHeight(x, z) - 0.001;
    const ring = positions.length / 3;
    for (let side = 0; side <= RING_STEPS; side += 1) {
      const angle = Math.PI * side / RING_STEPS;
      const sideways = Math.cos(angle) * radius;
      const top = Math.sin(angle);
      positions.push(x - dz * sideways, floor + radius * top * height, z + dx * sideways);
      const shade = 0.72 + top * 0.28;
      colors.push(shade, shade, shade);

      if (ring > 0 && side < RING_STEPS) {
        const current = ring + side - RING_STEPS - 1;
        const next = ring + side;
        indices.push(current, next, current + 1, next, next + 1, current + 1);
      }
    }
  }

  for (const [index, point] of samples.entries()) {
    const previous = samples[Math.max(0, index - 1)];
    const next = samples[Math.min(index + 1, samples.length - 1)];
    const heading = Math.atan2(next.z - previous.z, next.x - previous.x);
    const dx = Math.cos(heading);
    const dz = Math.sin(heading);
    length += Math.hypot(point.x - previous.x, point.z - previous.z);
    const variation = Math.sin(length * 27) * 0.10 + Math.sin(length * 63) * 0.06 + Math.sin(length * 107) * 0.025;
    const radius = point.radius * (1 + variation + 0.12 * Math.exp(-length * 32));
    const height = 0.66 + Math.sin(length * 35) * 0.07;

    if (index === 0) {
      for (let step = CAP_STEPS; step > 0; step -= 1) {
        const angle = (Math.PI / 2) * step / CAP_STEPS;
        const offset = Math.sin(angle) * radius;
        addRing(point.x - dx * offset, point.z - dz * offset, radius * Math.cos(angle), dx, dz, height);
      }
    }
    addRing(point.x, point.z, radius, dx, dz, height);
    if (index === samples.length - 1) {
      for (let step = 1; step <= CAP_STEPS; step += 1) {
        const angle = (Math.PI / 2) * step / CAP_STEPS;
        const offset = Math.sin(angle) * radius;
        addRing(point.x + dx * offset, point.z + dz * offset, radius * Math.cos(angle), dx, dz, height);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
