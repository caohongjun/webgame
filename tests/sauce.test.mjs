import assert from 'node:assert/strict';
import test from 'node:test';
import { SAUCE_REFERENCE_DIAMETER, dropVolume, landSauce, lineVolume, sauceGeometry } from '../src/game/sauce.ts';
import { WIDTH_MAX, WIDTH_MIN, WIDTH_POOL, WIDTH_TAP, widthForSpeed } from '../src/game/geometry.ts';

test('sauce stays facing upward through uneven pointer samples and sharp reversals', () => {
  const points = [
    { x: 0, z: 0, w: 0.028 },
    ...Array.from({ length: 35 }, (_, index) => ({
      x: (index + 1) * 0.008,
      z: index % 2 === 0 ? 0.004 : -0.004,
      w: index % 2 === 0 ? 0.034 : 0.016,
    })),
    { x: 0.282, z: 0.013, w: 0.032 },
    { x: 0.279, z: 0.030, w: 0.031 },
    { x: 0.260, z: 0.050, w: 0.032 },
    { x: 0.236, z: 0.056, w: 0.033 },
    { x: 0.262, z: 0.057, w: 0.033 },
    { x: 0.300, z: 0.060, w: 0.030 },
  ];
  const geometry = sauceGeometry(points, () => 0.18);
  const positions = geometry.getAttribute('position');
  const indices = geometry.getIndex().array;

  assert.ok(indices.length > 0);
  assert.ok(positions.array.every(Number.isFinite));
  for (let index = 0; index < indices.length; index += 3) {
    const [a, b, c] = indices.subarray(index, index + 3);
    const projectedArea = (positions.getZ(b) - positions.getZ(a)) * (positions.getX(c) - positions.getX(a))
      - (positions.getX(b) - positions.getX(a)) * (positions.getZ(c) - positions.getZ(a));
    assert.ok(projectedArea >= -1e-9, 'The sauce should not fold under itself');
  }
});

test('faster motion lays down a thinner line', () => {
  assert.equal(widthForSpeed(0), WIDTH_MAX);
  assert.ok(widthForSpeed(0.25) > widthForSpeed(1.5));
  assert.ok(widthForSpeed(1.5) > widthForSpeed(6));
  assert.ok(widthForSpeed(6) > WIDTH_MIN);
});

test('fast strokes taper more on release and keep the starting drop', () => {
  function widthAtX(positions, x) {
    const sides = [];
    for (let index = 0; index < positions.count; index += 1) {
      if (Math.abs(positions.getX(index) - x) < 1e-6) sides.push(positions.getZ(index));
    }
    assert.ok(sides.length > 0);
    return Math.max(...sides) - Math.min(...sides);
  }

  function taperRatio(w) {
    const points = [{ x: 0, z: 0, w: WIDTH_TAP }, { x: 0.6, z: 0, w }];
    const open = sauceGeometry(points, () => 0).getAttribute('position');
    const released = sauceGeometry(points, () => 0, true).getAttribute('position');
    assert.equal(widthAtX(open, 0), widthAtX(released, 0));
    return widthAtX(released, 0.6) / widthAtX(open, 0.6);
  }

  const fast = taperRatio(0.014);
  const slow = taperRatio(0.029);
  assert.ok(fast < slow && slow < 1);
});

test('a wide drop spreads while the edges follow the surface', () => {
  const point = { x: 0, z: 0 };
  const slope = (_, z) => 0.18 + z * 0.4;
  const measureDrop = (w) => {
    const positions = sauceGeometry([{ ...point, w }], slope).getAttribute('position');
    let radius = 0;
    let rise = 0;
    for (let index = 0; index < positions.count; index += 1) {
      const z = positions.getZ(index);
      radius = Math.max(radius, Math.abs(z));
      rise = Math.max(rise, positions.getY(index) - slope(0, z));
    }
    return { radius, rise };
  };

  const tap = measureDrop(WIDTH_TAP);
  const pool = measureDrop(WIDTH_POOL);
  assert.ok(pool.radius > tap.radius);
  assert.ok(pool.rise / pool.radius < tap.rise / tap.radius);
});

test('the sauce landing point trails a turn without drifting far from the nozzle', () => {
  const from = { x: 0, z: 0 };
  const straight = landSauce(from, { x: 0.035, z: 0 }, 12);
  assert.ok(straight.x > 0 && straight.x < 0.035);

  const nozzle = { x: 0.035, z: 0.02 };
  const corner = landSauce(straight, nozzle, 12);
  assert.ok(corner.x < nozzle.x && corner.z > 0 && corner.z < nozzle.z);
  const caughtUp = landSauce(corner, nozzle, 60);
  assert.ok(Math.hypot(caughtUp.x - nozzle.x, caughtUp.z - nozzle.z) < 0.004);

  const flick = landSauce(from, { x: 1, z: 0 }, 6);
  assert.ok(1 - flick.x <= SAUCE_REFERENCE_DIAMETER * 0.022 + 1e-9);
});

test('thicker lines and larger drops spend more sauce', () => {
  const thin = widthForSpeed(4);
  const thick = widthForSpeed(0.2);
  assert.ok(lineVolume(0.5, thick, thick) > lineVolume(0.5, thin, thin));
  const transition = lineVolume(0.5, thick, thin);
  const middle = (thick + thin) / 2;
  assert.ok(Math.abs(transition - lineVolume(0.25, thick, middle) - lineVolume(0.25, middle, thin)) < 1e-9);
  assert.equal(dropVolume(0.02), dropVolume(0.01) * 8);
});
