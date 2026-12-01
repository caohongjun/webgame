import * as THREE from 'three';
import { WIDTH_TAP, widthForSpeed } from './geometry';
import { mulberry32 } from './random';
import { SAUCE_REFERENCE_DIAMETER, sauceGeometry, type SaucePoint } from './sauce';

const SAUCE_CAPACITY = 20.8;
const POOL_DELAY_MS = 110;
const POOL_GROWTH_MS = 340;
const VIEW_TARGET_Y = 0.08;
const VIEW_DISTANCE = 5.35;
const MIN_ELEVATION = Math.PI / 6;
const MAX_ELEVATION = Math.PI / 2;
const PLATE_RADIUS = 1.63;
const SURFACE_SAMPLES_PER_UNIT = 250;
const SURFACE_GRID_WIDTH = 2 * Math.ceil(PLATE_RADIUS * SURFACE_SAMPLES_PER_UNIT) + 1;

type SauceSegment = { mesh: THREE.Mesh; points: SaucePoint[] };
type SceneMode = 'idle' | 'draw' | 'rotate';
export type SqueezePosition = { x: number; y: number; tiltLeft: boolean };

export class PizzaScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly raycaster = new THREE.Raycaster();
  private readonly surfaceRaycaster = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  private readonly surfaceHeights = new Map<number, number>();
  private readonly tablePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0));
  private readonly tablePoint = new THREE.Vector3();
  private readonly pointer = new THREE.Vector2();
  private readonly sauce = new THREE.Group();
  private readonly sauceMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xb62217,
    roughness: 0.36,
    clearcoat: 0.46,
    clearcoatRoughness: 0.28,
    vertexColors: true,
  });
  private readonly dirtySauce = new Set<SauceSegment>();
  private readonly drawingSurfaces: THREE.Mesh[];
  private readonly observer: ResizeObserver;

  private pointerId: number | null = null;
  private activeSauce: SauceSegment | null = null;
  private poolDelay: number | undefined;
  private poolFrame: number | undefined;
  private lastWidth = WIDTH_TAP;
  private lastClient: { x: number; y: number; t: number } | null = null;
  private mode: SceneMode = 'idle';
  private sauceRemaining = SAUCE_CAPACITY;
  private azimuth = 0;
  private elevation = MAX_ELEVATION;
  private completedAspect: number | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    pizzaImage: HTMLImageElement,
    private readonly onSauceChange: (remainingFraction: number) => void,
    private readonly onSqueeze: (position: SqueezePosition | null) => void,
  ) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      preserveDrawingBuffer: true,
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setClearColor(0x8d5e40);

    this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 40);
    this.updateCamera();

    this.drawingSurfaces = this.buildWorld(pizzaImage);
    this.observer = new ResizeObserver(() => this.resize());
  }

  mount() {
    this.canvas.addEventListener('pointerdown', this.onDown);
    this.canvas.addEventListener('pointermove', this.onMove);
    this.canvas.addEventListener('pointerup', this.onUp);
    this.canvas.addEventListener('pointercancel', this.onUp);
    this.canvas.addEventListener('lostpointercapture', this.onLostCapture);
    this.canvas.addEventListener('contextmenu', this.onMenu);
    this.canvas.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('blur', this.finishStroke);
    document.addEventListener('visibilitychange', this.onHide);
    this.observer.observe(this.canvas);
    this.resize();
  }

  destroy() {
    this.finishStroke();
    this.observer.disconnect();
    this.canvas.removeEventListener('pointerdown', this.onDown);
    this.canvas.removeEventListener('pointermove', this.onMove);
    this.canvas.removeEventListener('pointerup', this.onUp);
    this.canvas.removeEventListener('pointercancel', this.onUp);
    this.canvas.removeEventListener('lostpointercapture', this.onLostCapture);
    this.canvas.removeEventListener('contextmenu', this.onMenu);
    this.canvas.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('blur', this.finishStroke);
    document.removeEventListener('visibilitychange', this.onHide);
    this.clearSauce();
    this.sauceMaterial.dispose();
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        object.material.map?.dispose();
        object.material.dispose();
      }
      if (object instanceof THREE.DirectionalLight) object.shadow.dispose();
    });
    this.renderer.dispose();
  }

  setMode(mode: SceneMode) {
    this.finishStroke();
    this.mode = mode;
    const { clientWidth, clientHeight } = this.canvas;
    this.completedAspect = mode === 'rotate' && clientWidth && clientHeight ? clientWidth / clientHeight : null;
  }

  clear() {
    this.setMode('idle');
    this.sauceRemaining = SAUCE_CAPACITY;
    this.azimuth = 0;
    this.elevation = MAX_ELEVATION;
    this.updateCamera();
    this.clearSauce();
    this.render();
    this.onSauceChange(1);
  }

  async exportPng(): Promise<Blob> {
    const cssWidth = this.canvas.clientWidth;
    const cssHeight = this.canvas.clientHeight;
    const width = 1080;
    const height = Math.max(1, Math.round(width * (cssHeight / Math.max(cssWidth, 1))));
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.framePizza(width, height);
    this.render();
    const blob = await new Promise<Blob | null>((resolve) => {
      this.canvas.toBlob((result) => resolve(result), 'image/png');
    });
    this.resize();
    if (!blob) throw new Error('PNG export failed');
    return blob;
  }

  private buildWorld(pizzaImage: HTMLImageElement) {
    const hemi = new THREE.HemisphereLight(0xfff6ea, 0x8a5a3a, 1.15);
    const ambient = new THREE.AmbientLight(0xfff3e4, 0.35);
    const key = new THREE.DirectionalLight(0xfffaf3, 2.4);
    key.position.set(-2.4, 4.2, 2.2);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 12;
    key.shadow.camera.left = -3;
    key.shadow.camera.right = 3;
    key.shadow.camera.top = 3;
    key.shadow.camera.bottom = -3;
    key.shadow.bias = -0.0008;
    this.scene.add(hemi, ambient, key);

    const table = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40),
      new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.92, metalness: 0 }),
    );
    table.rotation.x = -Math.PI / 2;
    table.receiveShadow = true;
    this.scene.add(table);

    const plate = new THREE.Mesh(plateGeometry(), plateMaterial());
    plate.receiveShadow = true;
    plate.castShadow = true;
    this.scene.add(plate);

    const pizzaTexture = new THREE.Texture(pizzaImage);
    pizzaTexture.colorSpace = THREE.SRGBColorSpace;
    pizzaTexture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    pizzaTexture.needsUpdate = true;
    const pizza = new THREE.Mesh(
      pizzaGeometry(pizzaImage),
      new THREE.MeshBasicMaterial({ map: pizzaTexture, vertexColors: true, toneMapped: false, alphaTest: 0.45 }),
    );
    pizza.castShadow = true;

    this.scene.add(pizza, this.sauce);
    return [pizza, plate];
  }

  private updateCamera() {
    const vertical = Math.sin(this.elevation);
    const horizontal = Math.cos(this.elevation);
    const x = Math.sin(this.azimuth);
    const z = Math.cos(this.azimuth);
    this.camera.position.set(
      VIEW_DISTANCE * horizontal * x,
      VIEW_TARGET_Y + VIEW_DISTANCE * vertical,
      VIEW_DISTANCE * horizontal * z,
    );
    this.camera.up.set(-x * vertical, horizontal, -z * vertical);
    this.camera.lookAt(0, VIEW_TARGET_Y, 0);
  }

  private rotate(azimuth: number, elevation: number) {
    if (azimuth === 0 && elevation === 0) return;
    this.azimuth = (this.azimuth + azimuth) % (2 * Math.PI);
    this.elevation = THREE.MathUtils.clamp(this.elevation + elevation, MIN_ELEVATION, MAX_ELEVATION);
    this.updateCamera();
    this.render();
  }

  private resize = () => {
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    if (width < 8 || height < 8) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.framePizza(width, height);
    this.render();
  };

  private framePizza(width: number, height: number) {
    const aspect = width / height;
    // Fit the drawing area even when the result controls change the canvas aspect.
    const drawingAspect = this.completedAspect ?? aspect;
    const baseFov = 34;
    const baseSlope = Math.tan(THREE.MathUtils.degToRad(baseFov / 2));
    const slope = baseSlope / Math.min(drawingAspect, 1) * Math.max(1, drawingAspect / aspect);
    this.camera.aspect = aspect;
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(slope));
    this.camera.updateProjectionMatrix();
  }

  private render() {
    this.renderer.render(this.scene, this.camera);
  }

  private clearSauce() {
    for (const child of this.sauce.children) {
      if (child instanceof THREE.Mesh) child.geometry.dispose();
    }
    this.sauce.clear();
    this.dirtySauce.clear();
    this.surfaceHeights.clear();
  }

  private surfaceHeight = (x: number, z: number) => {
    if (x * x + z * z > PLATE_RADIUS ** 2) return 0;
    const column = Math.round(x * SURFACE_SAMPLES_PER_UNIT);
    const row = Math.round(z * SURFACE_SAMPLES_PER_UNIT);
    const cell = row * SURFACE_GRID_WIDTH + column;
    const cached = this.surfaceHeights.get(cell);
    if (cached !== undefined) return cached;

    this.surfaceRaycaster.ray.origin.set(column / SURFACE_SAMPLES_PER_UNIT, 1, row / SURFACE_SAMPLES_PER_UNIT);
    const height = this.surfaceRaycaster.intersectObjects(this.drawingSurfaces, false)[0]?.point.y ?? 0;
    this.surfaceHeights.set(cell, height);
    return height;
  };

  private renderSauce() {
    for (const { mesh, points } of this.dirtySauce) {
      mesh.geometry.dispose();
      mesh.geometry = sauceGeometry(points, this.surfaceHeight);
    }
    this.dirtySauce.clear();
    this.render();
  }

  private createSauceSegment(): SauceSegment {
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.sauceMaterial);
    this.sauce.add(mesh);
    return { mesh, points: [] };
  }

  private setSauceRemaining(remaining: number) {
    this.sauceRemaining = Math.max(0, remaining);
    if (this.sauceRemaining === 0) this.finishStroke();
    this.onSauceChange(this.sauceRemaining / SAUCE_CAPACITY);
  }

  private stopPool() {
    window.clearTimeout(this.poolDelay);
    if (this.poolFrame !== undefined) window.cancelAnimationFrame(this.poolFrame);
    this.poolDelay = undefined;
    this.poolFrame = undefined;
  }

  private schedulePool(point: SaucePoint) {
    this.stopPool();
    this.poolDelay = window.setTimeout(() => {
      this.poolDelay = undefined;
      const available = this.sauceRemaining;
      const targetWidth = Math.max(point.w * 1.25, WIDTH_TAP * 1.28);
      // Charge for the added area of the same drop as it spreads.
      const fullCost = (targetWidth ** 2 - point.w ** 2) / point.w;
      const limit = Math.min(fullCost, available);
      const start = performance.now();
      let pool: SauceSegment | undefined;
      const grow = (now: number) => {
        this.poolFrame = undefined;
        const progress = THREE.MathUtils.clamp((now - start) / POOL_GROWTH_MS, 0, 1);
        const deposited = Math.min(fullCost * progress * (2 - progress), limit);
        if (deposited > 0) {
          pool ??= this.createSauceSegment();
          pool.points[0] = { ...point, w: Math.sqrt(point.w ** 2 + deposited * point.w) };
          this.dirtySauce.add(pool);
          this.setSauceRemaining(available - deposited);
          this.renderSauce();
        }
        if (deposited < limit && progress < 1) this.poolFrame = window.requestAnimationFrame(grow);
      };
      this.poolFrame = window.requestAnimationFrame(grow);
    }, POOL_DELAY_MS);
  }

  private moveBottle(event: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect();
    const x = THREE.MathUtils.clamp(event.clientX - rect.left, 0, rect.width);
    const y = THREE.MathUtils.clamp(event.clientY - rect.top, 0, rect.height);
    this.onSqueeze({ x, y, tiltLeft: x > rect.width * 0.82 });
  }

  private locate(event: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return null;
    this.pointer.set(2 * x - 1, 1 - 2 * y);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObjects(this.drawingSurfaces, false)[0]?.point;
    const point = hit ?? this.raycaster.ray.intersectPlane(this.tablePlane, this.tablePoint);
    return point ? { x: point.x, z: point.z } : null;
  }

  private onDown = (event: PointerEvent) => {
    if (this.mode === 'idle' || event.button !== 0 || this.pointerId !== null) return;
    if (this.mode === 'draw' && this.sauceRemaining === 0) return;
    const point = this.mode === 'draw' ? this.locate(event) : null;
    if (this.mode === 'draw' && !point) return;
    this.pointerId = event.pointerId;
    try {
      this.canvas.setPointerCapture(event.pointerId);
    } catch {
      /* Some browsers reject capture for this event. */
    }
    event.preventDefault();
    if (point) {
      this.lastWidth = WIDTH_TAP;
      this.moveBottle(event);
      this.addDab(point, WIDTH_TAP, event);
      this.renderSauce();
    } else {
      this.lastClient = { x: event.clientX, y: event.clientY, t: event.timeStamp };
    }
  };

  private onMove = (event: PointerEvent) => {
    if (event.pointerId !== this.pointerId) return;
    event.preventDefault();
    if (this.mode === 'rotate' && this.lastClient) {
      const speed = Math.PI * 2 / Math.max(1, Math.min(this.canvas.clientWidth, this.canvas.clientHeight));
      this.rotate((this.lastClient.x - event.clientX) * speed, (event.clientY - this.lastClient.y) * speed * 0.6);
      this.lastClient = { x: event.clientX, y: event.clientY, t: event.timeStamp };
      return;
    }
    this.moveBottle(event);
    const samples = event.getCoalescedEvents?.();
    for (const sample of samples?.length ? samples : [event]) this.follow(sample);
    if (this.dirtySauce.size) this.renderSauce();
  };

  private onUp = (event: PointerEvent) => {
    if (event.pointerId !== this.pointerId) return;
    if (event.type === 'pointerup') this.onMove(event);
    this.finishStroke();
  };

  private onLostCapture = (event: PointerEvent) => {
    if (event.pointerId !== this.pointerId) return;
    this.finishStroke();
  };

  private onMenu = (event: Event) => {
    event.preventDefault();
  };

  private onKeyDown = (event: KeyboardEvent) => {
    if (this.mode !== 'rotate') return;
    const step = Math.PI / 12;
    switch (event.key) {
      case 'ArrowLeft': this.rotate(step, 0); break;
      case 'ArrowRight': this.rotate(-step, 0); break;
      case 'ArrowUp': this.rotate(0, step / 2); break;
      case 'ArrowDown': this.rotate(0, -step / 2); break;
      default: return;
    }
    event.preventDefault();
  };

  private onHide = () => {
    if (document.visibilityState === 'hidden') this.finishStroke();
  };

  private follow(event: PointerEvent) {
    if (this.pointerId === null) return;
    const point = this.locate(event);
    if (!point) {
      this.stopPool();
      this.activeSauce = null;
      this.lastClient = { x: event.clientX, y: event.clientY, t: event.timeStamp };
      return;
    }
    this.addDab(point, this.widthFor(event), event);
  }

  private widthFor(event: PointerEvent) {
    if (!this.lastClient) return this.lastWidth;
    const dt = Math.max(16, event.timeStamp - this.lastClient.t);
    const speed = Math.hypot(event.clientX - this.lastClient.x, event.clientY - this.lastClient.y) / dt;
    const target = widthForSpeed(speed);
    return this.lastWidth + (target - this.lastWidth) * 0.4;
  }

  private addDab(point: Pick<SaucePoint, 'x' | 'z'>, width: number, event: PointerEvent) {
    const from = this.activeSauce?.points.at(-1);
    this.lastClient = { x: event.clientX, y: event.clientY, t: event.timeStamp };
    const cost = from ? Math.hypot(point.x - from.x, point.z - from.z) / SAUCE_REFERENCE_DIAMETER : width;
    if (from && cost < 0.003) return;

    const fraction = Math.min(1, this.sauceRemaining / cost);
    const dab: SaucePoint = from
      ? {
          x: from.x + (point.x - from.x) * fraction,
          z: from.z + (point.z - from.z) * fraction,
          w: from.w + (width - from.w) * fraction,
        }
      : { ...point, w: width * Math.sqrt(fraction) };
    this.activeSauce ??= this.createSauceSegment();
    this.activeSauce.points.push(dab);
    this.dirtySauce.add(this.activeSauce);
    this.lastWidth = dab.w;
    this.setSauceRemaining(this.sauceRemaining - cost);
    if (this.pointerId !== null) this.schedulePool(dab);
  }

  private finishStroke = () => {
    const id = this.pointerId;
    this.pointerId = null;
    this.stopPool();
    this.activeSauce = null;
    this.lastClient = null;
    if (id !== null && this.mode === 'draw') this.onSqueeze(null);
    if (id !== null && this.canvas.hasPointerCapture(id)) {
      try {
        this.canvas.releasePointerCapture(id);
      } catch {
        /* The pointer is already gone. */
      }
    }
  };
}

function woodTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.fillStyle = '#9a6846';
  ctx.fillRect(0, 0, 512, 512);
  const rand = mulberry32(0x574f4f44);
  for (let i = 0; i < 40; i += 1) {
    const y = rand() * 512;
    const shade = 90 + Math.floor(rand() * 40);
    ctx.fillStyle = `rgba(${shade}, ${Math.floor(shade * 0.62)}, ${Math.floor(shade * 0.38)}, 0.18)`;
    ctx.fillRect(0, y, 512, 6 + rand() * 10);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2.5, 2.5);
  return texture;
}

function plateGeometry() {
  const points = [
    new THREE.Vector2(1.45, 0.024),
    new THREE.Vector2(1.57, 0.068),
    new THREE.Vector2(PLATE_RADIUS, 0.132),
    new THREE.Vector2(1.60, 0.159),
    new THREE.Vector2(1.52, 0.149),
    new THREE.Vector2(1.36, 0.091),
    new THREE.Vector2(1.20, 0.051),
    new THREE.Vector2(0, 0.05),
  ];
  return new THREE.LatheGeometry(points, 96);
}

function plateMaterial() {
  return new THREE.MeshStandardMaterial({
    color: 0xf6f3ee,
    roughness: 0.42,
    metalness: 0.02,
  });
}

function pizzaGeometry(image: HTMLImageElement) {
  const maskSize = 256;
  const canvas = document.createElement('canvas');
  canvas.width = maskSize;
  canvas.height = maskSize;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.drawImage(image, 0, 0, maskSize, maskSize);
  const pixels = ctx.getImageData(0, 0, maskSize, maskSize).data;

  // Follow the photo's outline and wrap the crust color down the side of the dough.
  const profile = [
    { radius: 0, height: 0.187, uv: 0, light: 1 },
    { radius: 0.78, height: 0.19, uv: 0.78, light: 1 },
    { radius: 0.87, height: 0.225, uv: 0.87, light: 1 },
    { radius: 0.94, height: 0.258, uv: 0.94, light: 1 },
    { radius: 1, height: 0.18, uv: 0.993, light: 0.94 },
    { radius: 0.99, height: 0.12, uv: 0.974, light: 0.76 },
    { radius: 0.95, height: 0.055, uv: 0.945, light: 0.60 },
  ];
  const spokes = 128;
  const vertices: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let spoke = 0; spoke < spokes; spoke += 1) {
    const angle = (spoke / spokes) * Math.PI * 2;
    const x = Math.cos(angle);
    const z = Math.sin(angle);
    let edge = 0.49;
    for (; edge > 0.35; edge -= 1 / maskSize) {
      const col = Math.floor((0.5 + x * edge) * maskSize);
      const row = Math.floor((0.5 + z * edge) * maskSize);
      if (pixels[(row * maskSize + col) * 4 + 3] >= 230) break;
    }

    const nextSpoke = (spoke + 1) % spokes;
    const crustRise = Math.sin(angle * 9) * 0.009 + Math.sin(angle * 17 + 0.8) * 0.006;
    for (const [ring, point] of profile.entries()) {
      const radius = point.radius * edge * 2.56;
      const height = point.height + crustRise * Math.max(0, (point.radius - 0.78) / 0.22);
      vertices.push(x * radius, height, z * radius);
      uvs.push(0.5 + x * edge * point.uv, 0.5 - z * edge * point.uv);
      colors.push(point.light, point.light, point.light);
      if (ring === profile.length - 1) continue;
      const current = spoke * profile.length + ring;
      const next = nextSpoke * profile.length + ring;
      indices.push(current, next, current + 1, next, next + 1, current + 1);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  return geometry;
}
