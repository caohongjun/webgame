import * as THREE from 'three';
import { WIDTH_POOL, WIDTH_TAP, widthForSpeed } from './geometry';
import {
  SAUCE_REFERENCE_DIAMETER, dropVolume, landSauce, lineVolume, sauceGeometry, type SaucePoint, type SaucePosition,
} from './sauce';

const SAUCE_CAPACITY = 20.8;
const LANDING_PAUSE_MS = 60;
const MIN_SAUCE_STEP = SAUCE_REFERENCE_DIAMETER * 0.003;
const DRAW_SAMPLE_PX = 7;
const MAX_DRAW_SAMPLES = 96;
const POOL_DELAY_MS = 300;
const POOL_GROWTH_MS = 600;
const POOL_STEP_MS = 32;
const VIEW_TARGET_Y = 0.12;
const VIEW_DISTANCE = 5.35;
const VIEW_FRAME_FOV = 28;
const MIN_ELEVATION = 0;
const MAX_ELEVATION = Math.PI / 2;
const EXPORT_WIDTH = 1080;
const EXPORT_HEIGHT = 1920;
const ROTATION_FRICTION = 6.4;
const ROTATION_STOP_SPEED = 0.055;
const PLATE_RADIUS = 1.63;
const SURFACE_SAMPLES_PER_UNIT = 250;
const SURFACE_GRID_WIDTH = 2 * Math.ceil(PLATE_RADIUS * SURFACE_SAMPLES_PER_UNIT) + 1;

type SauceSegment = { mesh: THREE.Mesh; points: SaucePoint[]; taperEnd: boolean };
type SceneMode = 'idle' | 'draw' | 'rotate';
type PointerLocation = { x: number; y: number; time: number };
type SurfaceHit = SaucePosition & { surface: THREE.Object3D | null };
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
    color: 0xab2c17,
    roughness: 0.46,
    clearcoat: 0.29,
    clearcoatRoughness: 0.26,
    vertexColors: true,
  });
  private readonly dirtySauce = new Set<SauceSegment>();
  private readonly drawingSurfaces: THREE.Mesh[];
  private readonly observer: ResizeObserver;

  private pointerId: number | null = null;
  private activeSauce: SauceSegment | null = null;
  private activeSurface: SurfaceHit['surface'] = null;
  private lastDrawClient: PointerLocation | null = null;
  private landingDelay: number | undefined;
  private poolDelay: number | undefined;
  private poolFrame: number | undefined;
  private growingPool: { point: SaucePoint; initialWidth: number; deposited: number } | undefined;
  private lastDrawTime: number | undefined;
  private lastWidth = WIDTH_TAP;
  private lastClient: PointerLocation | null = null;
  private readonly dragVelocity = new THREE.Vector2();
  private inertiaFrame = 0;
  private mode: SceneMode = 'idle';
  private sauceRemaining = SAUCE_CAPACITY;
  private azimuth = 0;
  private elevation = MAX_ELEVATION;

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
    // The light is fixed. Camera rotation can reuse the previous shadow map.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.setClearColor(0x8d5e40);
    this.scene.fog = new THREE.Fog(0x8d5e40, 8, 24);

    this.camera = new THREE.PerspectiveCamera(VIEW_FRAME_FOV, 1, 0.1, 40);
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

  layout() {
    this.resize();
  }

  setMode(mode: SceneMode) {
    this.finishStroke();
    this.mode = mode;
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
    const image = document.createElement('canvas');
    image.width = EXPORT_WIDTH;
    image.height = EXPORT_HEIGHT;
    const context = image.getContext('2d');
    if (!context) throw new Error('PNG export unavailable');

    try {
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(EXPORT_WIDTH, EXPORT_HEIGHT, false);
      this.framePizza(EXPORT_WIDTH, EXPORT_HEIGHT, 0);
      this.render();
      context.drawImage(this.canvas, 0, 0);
    } finally {
      this.resize();
    }

    const blob = await new Promise<Blob | null>((resolve) => image.toBlob(resolve, 'image/png'));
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
    key.shadow.bias = -0.00035;
    key.shadow.normalBias = 0.003;
    this.scene.add(hemi, ambient, key);

    const wood = woodTextures();
    const maxAnisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    for (const texture of [wood.map, wood.roughnessMap, wood.bumpMap]) {
      texture.anisotropy = maxAnisotropy;
    }
    const table = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40),
      new THREE.MeshStandardMaterial({
        map: wood.map,
        roughnessMap: wood.roughnessMap,
        bumpMap: wood.bumpMap,
        bumpScale: 0.045,
        roughness: 0.72,
        metalness: 0,
      }),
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

    // The photo is unlit, so receive the sauce's shadow on a transparent overlay.
    const pizzaShadow = new THREE.Mesh(pizza.geometry.clone(), new THREE.ShadowMaterial({
      color: 0x4b2516,
      opacity: 0.33,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }));
    pizzaShadow.receiveShadow = true;
    this.scene.add(pizza, pizzaShadow, this.sauce);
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
    const nextElevation = THREE.MathUtils.clamp(this.elevation + elevation, MIN_ELEVATION, MAX_ELEVATION);
    if (azimuth === 0 && nextElevation === this.elevation) return;
    this.azimuth = (this.azimuth + azimuth) % (2 * Math.PI);
    this.elevation = nextElevation;
    this.updateCamera();
    this.render();
  }

  private stopInertia() {
    if (this.inertiaFrame) window.cancelAnimationFrame(this.inertiaFrame);
    this.inertiaFrame = 0;
  }

  private startInertia(azimuth: number, elevation: number) {
    if (Math.hypot(azimuth, elevation) < ROTATION_STOP_SPEED
      || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let previousFrame = performance.now();
    const advance = (time: number) => {
      this.inertiaFrame = 0;
      const elapsed = THREE.MathUtils.clamp((time - previousFrame) / 1000, 0, 0.05);
      previousFrame = time;
      const decay = Math.exp(-ROTATION_FRICTION * elapsed);
      const travel = (1 - decay) / ROTATION_FRICTION;
      this.rotate(azimuth * travel, elevation * travel);
      azimuth *= decay;
      elevation *= decay;
      if ((this.elevation === MIN_ELEVATION && elevation < 0)
        || (this.elevation === MAX_ELEVATION && elevation > 0)) elevation = 0;
      if (Math.hypot(azimuth, elevation) >= ROTATION_STOP_SPEED) {
        this.inertiaFrame = window.requestAnimationFrame(advance);
      }
    };
    this.inertiaFrame = window.requestAnimationFrame(advance);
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

  private controlInset() {
    const controls = this.canvas.closest('.stage')?.querySelector('.controls');
    if (!(controls instanceof HTMLElement)) return 0;
    return Math.min(this.canvas.clientHeight * 0.46, controls.getBoundingClientRect().height);
  }

  private framePizza(width: number, height: number, inset = this.controlInset()) {
    const viewHeight = Math.max(1, height - inset);
    const aspect = width / viewHeight;
    const slope = Math.tan(THREE.MathUtils.degToRad(VIEW_FRAME_FOV / 2)) / Math.min(aspect, 1);
    this.camera.aspect = aspect;
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(slope));
    this.camera.updateProjectionMatrix();
    if (inset > 0) this.camera.setViewOffset(width, viewHeight, 0, 0, width, height);
    else this.camera.clearViewOffset();
  }

  private render() {
    this.renderer.render(this.scene, this.camera);
  }

  private clearSauce() {
    for (const child of this.sauce.children) {
      if (child instanceof THREE.Mesh) child.geometry.dispose();
    }
    this.sauce.clear();
    this.renderer.shadowMap.needsUpdate = true;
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
    for (const { mesh, points, taperEnd } of this.dirtySauce) {
      mesh.geometry.dispose();
      mesh.geometry = sauceGeometry(points, this.surfaceHeight, taperEnd);
    }
    this.dirtySauce.clear();
    this.renderer.shadowMap.needsUpdate = true;
    this.render();
  }

  private createSauceSegment(): SauceSegment {
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.sauceMaterial);
    mesh.castShadow = true;
    this.sauce.add(mesh);
    return { mesh, points: [], taperEnd: false };
  }

  private setSauceRemaining(remaining: number) {
    this.sauceRemaining = Math.max(0, remaining);
    if (this.sauceRemaining === 0) this.finishStroke();
    this.onSauceChange(this.sauceRemaining / SAUCE_CAPACITY);
  }

  private stopPool(discardGrowingPool = false) {
    window.clearTimeout(this.poolDelay);
    window.clearTimeout(this.poolFrame);
    this.poolDelay = undefined;
    this.poolFrame = undefined;

    const pool = this.growingPool;
    this.growingPool = undefined;
    if (discardGrowingPool && pool) {
      pool.point.w = pool.initialWidth;
      pool.point.pooled = false;
      this.sauceRemaining += pool.deposited;
      if (this.activeSauce) this.dirtySauce.add(this.activeSauce);
    }
  }

  private schedulePool(segment: SauceSegment, point: SaucePoint) {
    this.poolDelay = window.setTimeout(() => {
      this.poolDelay = undefined;
      const available = this.sauceRemaining;
      const initialWidth = point.w;
      const initialVolume = dropVolume(initialWidth);
      const fullCost = dropVolume(WIDTH_POOL) - initialVolume;
      if (fullCost <= 0) return;
      const limit = Math.min(fullCost, available);
      const start = performance.now();
      const grow = () => {
        this.poolFrame = undefined;
        const progress = Math.min(1, (performance.now() - start) / POOL_GROWTH_MS);
        const deposited = Math.min(fullCost * progress, limit);
        point.w = initialWidth * Math.cbrt(1 + deposited / initialVolume);
        point.pooled = true;
        this.dirtySauce.add(segment);
        this.growingPool = deposited < limit ? { point, initialWidth, deposited } : undefined;
        this.setSauceRemaining(available - deposited);
        if (this.dirtySauce.size) this.renderSauce();
        if (this.growingPool) this.poolFrame = window.setTimeout(grow, POOL_STEP_MS);
      };
      this.poolFrame = window.setTimeout(grow, POOL_STEP_MS);
    }, POOL_DELAY_MS);
  }

  private moveBottle(event: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect();
    const x = THREE.MathUtils.clamp(event.clientX - rect.left, 0, rect.width);
    const y = THREE.MathUtils.clamp(event.clientY - rect.top, 0, rect.height);
    this.onSqueeze({ x, y, tiltLeft: x > rect.width * 0.82 });
  }

  private locate(clientX: number, clientY: number, rect: DOMRect): SurfaceHit | null {
    if (rect.width === 0 || rect.height === 0) return null;
    const x = (clientX - rect.left) / rect.width;
    const y = (clientY - rect.top) / rect.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return null;
    this.pointer.set(2 * x - 1, 1 - 2 * y);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObjects(this.drawingSurfaces, false)[0];
    const point = hit?.point ?? this.raycaster.ray.intersectPlane(this.tablePlane, this.tablePoint);
    return point ? { x: point.x, z: point.z, surface: hit?.object ?? null } : null;
  }

  private onDown = (event: PointerEvent) => {
    if (this.mode === 'idle' || event.button !== 0 || this.pointerId !== null) return;
    if (this.mode === 'draw' && this.sauceRemaining === 0) return;
    const point = this.mode === 'draw'
      ? this.locate(event.clientX, event.clientY, this.canvas.getBoundingClientRect())
      : null;
    if (this.mode === 'draw' && !point) return;
    this.stopInertia();
    this.pointerId = event.pointerId;
    try {
      this.canvas.setPointerCapture(event.pointerId);
    } catch {
      /* Some browsers reject capture for this event. */
    }
    event.preventDefault();
    if (point) {
      this.moveBottle(event);
      this.lastDrawClient = { x: event.clientX, y: event.clientY, time: event.timeStamp };
      this.activeSurface = point.surface;
      this.addDab(point, event.timeStamp);
      if (this.dirtySauce.size) this.renderSauce();
    } else {
      this.lastClient = { x: event.clientX, y: event.clientY, time: event.timeStamp };
    }
  };

  private onMove = (event: PointerEvent) => {
    if (event.pointerId !== this.pointerId) return;
    event.preventDefault();
    if (this.mode === 'rotate' && this.lastClient) {
      const dx = this.lastClient.x - event.clientX;
      const dy = event.clientY - this.lastClient.y;
      if (dx === 0 && dy === 0) return;

      const sensitivity = Math.PI * 2 / Math.max(1, Math.min(this.canvas.clientWidth, this.canvas.clientHeight));
      const azimuth = dx * sensitivity;
      const beforeElevation = this.elevation;
      this.rotate(azimuth, dy * sensitivity * 0.6);
      const elapsed = Math.max(8, event.timeStamp - this.lastClient.time) / 1000;
      const blend = -Math.expm1(-elapsed / 0.038);
      const speedX = THREE.MathUtils.clamp(azimuth / elapsed, -9, 9);
      const speedY = THREE.MathUtils.clamp((this.elevation - beforeElevation) / elapsed, -4, 4);
      this.dragVelocity.x = THREE.MathUtils.lerp(this.dragVelocity.x, speedX, blend);
      this.dragVelocity.y = THREE.MathUtils.lerp(this.dragVelocity.y, speedY, blend);
      this.lastClient = { x: event.clientX, y: event.clientY, time: event.timeStamp };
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
    const pause = this.lastClient ? Math.max(0, event.timeStamp - this.lastClient.time) : Infinity;
    const carry = event.type === 'pointerup' && pause < 100 ? Math.exp(-pause / 42) : 0;
    const azimuth = this.dragVelocity.x * carry;
    const elevation = this.dragVelocity.y * carry;
    this.finishStroke();
    if (carry > 0) this.startInertia(azimuth, elevation);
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
    const horizontal = Number(event.key === 'ArrowLeft') - Number(event.key === 'ArrowRight');
    const vertical = Number(event.key === 'ArrowUp') - Number(event.key === 'ArrowDown');
    if (horizontal === 0 && vertical === 0) return;
    this.stopInertia();
    this.rotate(horizontal * step, vertical * step / 2);
    event.preventDefault();
  };

  private onHide = () => {
    if (document.visibilityState === 'hidden') this.finishStroke();
  };

  private follow(event: PointerEvent) {
    if (this.pointerId === null) return;
    this.stopLanding();

    const next = { x: event.clientX, y: event.clientY, time: event.timeStamp };
    const from = this.lastDrawClient ?? next;
    const distance = Math.hypot(next.x - from.x, next.y - from.y);
    const steps = THREE.MathUtils.clamp(Math.ceil(distance / DRAW_SAMPLE_PX), 1, MAX_DRAW_SAMPLES);
    const bounds = this.canvas.getBoundingClientRect();
    let nozzle: SurfaceHit | null = null;
    for (let step = 1; step <= steps && this.pointerId !== null; step += 1) {
      const progress = step / steps;
      nozzle = this.locate(
        THREE.MathUtils.lerp(from.x, next.x, progress),
        THREE.MathUtils.lerp(from.y, next.y, progress),
        bounds,
      );
      if (nozzle) this.depositOnSurface(nozzle, THREE.MathUtils.lerp(from.time, next.time, progress));
      else this.endSauceSegment();
    }

    if (this.pointerId === null) return;
    this.lastDrawClient = next;
    const deposited = this.activeSauce?.points.at(-1);
    if (nozzle && deposited && Math.hypot(nozzle.x - deposited.x, nozzle.z - deposited.z) >= MIN_SAUCE_STEP) {
      const target = nozzle;
      this.landingDelay = window.setTimeout(() => {
        this.landingDelay = undefined;
        this.addDab(target, next.time + LANDING_PAUSE_MS);
        if (this.dirtySauce.size) this.renderSauce();
      }, LANDING_PAUSE_MS);
    }
  }

  private depositOnSurface(nozzle: SurfaceHit, time: number) {
    if (this.activeSauce && nozzle.surface !== this.activeSurface) {
      // Separate deposits at a step between surfaces without restarting the flow.
      const width = this.lastWidth;
      this.endSauceSegment(true);
      this.lastWidth = width;
    }
    this.activeSurface = nozzle.surface;

    const tip = this.activeSauce?.points.at(-1);
    const landing = tip && this.lastDrawTime !== undefined
      ? landSauce(tip, nozzle, time - this.lastDrawTime)
      : nozzle;
    this.addDab(landing, time);
  }

  private stopLanding() {
    window.clearTimeout(this.landingDelay);
    this.landingDelay = undefined;
  }

  private addDab(point: SaucePosition, time: number) {
    const points = this.activeSauce?.points;
    const from = points?.at(-1);
    const distance = from ? Math.hypot(point.x - from.x, point.z - from.z) : 0;
    if (from && distance < MIN_SAUCE_STEP) return;
    const travel = distance / SAUCE_REFERENCE_DIAMETER;
    const fromWidth = this.lastWidth;

    // An input gap can resemble a pause. Reclaim a partial pool when movement resumes.
    this.stopPool(true);
    if (this.lastDrawTime !== undefined) {
      const elapsed = THREE.MathUtils.clamp(time - this.lastDrawTime, 1, 48);
      const width = widthForSpeed(travel * 1000 / elapsed);
      const follow = points?.length === 1 ? 1 : -Math.expm1(-elapsed / 55);
      this.lastWidth = THREE.MathUtils.lerp(this.lastWidth, width, follow);
    }
    this.lastDrawTime = time;

    const cost = from ? lineVolume(travel, fromWidth, this.lastWidth) : dropVolume(this.lastWidth);
    const fraction = Math.min(1, this.sauceRemaining / cost);
    const dab: SaucePoint = from
      ? {
          x: THREE.MathUtils.lerp(from.x, point.x, fraction),
          z: THREE.MathUtils.lerp(from.z, point.z, fraction),
          w: THREE.MathUtils.lerp(from.w, this.lastWidth, fraction),
        }
      : { x: point.x, z: point.z, w: this.lastWidth * Math.cbrt(fraction) };
    const segment = this.activeSauce ??= this.createSauceSegment();
    segment.points.push(dab);
    this.dirtySauce.add(segment);
    this.setSauceRemaining(this.sauceRemaining - cost);
    if (this.pointerId !== null) this.schedulePool(segment, dab);
  }

  private endSauceSegment(discardGrowingPool = false) {
    this.stopLanding();
    this.stopPool(discardGrowingPool);
    const segment = this.activeSauce;
    if (segment && segment.points.length > 1 && !segment.points.at(-1)?.pooled) {
      segment.taperEnd = true;
      this.dirtySauce.add(segment);
    }
    this.activeSauce = null;
    this.activeSurface = null;
    this.lastDrawTime = undefined;
    this.lastWidth = WIDTH_TAP;
  }

  private finishStroke = () => {
    const id = this.pointerId;
    this.pointerId = null;
    this.endSauceSegment();
    this.lastDrawClient = null;
    this.lastClient = null;
    this.dragVelocity.set(0, 0);
    this.stopInertia();
    if (this.dirtySauce.size) this.renderSauce();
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

function woodTextures() {
  const size = 1024;
  const color = document.createElement('canvas');
  const rough = document.createElement('canvas');
  const bump = document.createElement('canvas');
  for (const canvas of [color, rough, bump]) {
    canvas.width = size;
    canvas.height = size;
  }
  const ctx = color.getContext('2d');
  const roughCtx = rough.getContext('2d');
  const bumpCtx = bump.getContext('2d');
  if (!ctx || !roughCtx || !bumpCtx) throw new Error('Canvas unavailable');

  const boards = [
    [168, 114, 72],
    [142, 92, 56],
    [156, 104, 64],
    [128, 82, 48],
  ];
  const knots = [
    { x: size * 0.22, y: size * 0.3, rx: 34, ry: 20 },
    { x: size * 0.78, y: size * 0.72, rx: 28, ry: 17 },
  ];
  const colorData = ctx.createImageData(size, size);
  const roughData = roughCtx.createImageData(size, size);
  const bumpData = bumpCtx.createImageData(size, size);
  const pixels = colorData.data;
  const roughPixels = roughData.data;
  const bumpPixels = bumpData.data;

  for (let y = 0; y < size; y += 1) {
    const board = Math.min(boards.length - 1, Math.floor((y / size) * boards.length));
    const [baseRed, baseGreen, baseBlue] = boards[board];
    const boardSpan = size / boards.length;
    const edge = Math.min(y % boardSpan, boardSpan - (y % boardSpan));
    const seam = edge < 2.4 ? 1 - edge / 2.4 : 0;
    for (let x = 0; x < size; x += 1) {
      const drift = Math.sin(x * 0.006 + board) * 4.5 + Math.sin(x * 0.021) * 1.4;
      const gy = y + drift;
      const grain = Math.sin(gy * 0.22 + board * 1.4);
      const fine = Math.sin(gy * 1.15 + x * 0.01);
      const blotch = Math.sin(x * 0.013 + board * 1.7) * Math.sin(y * 0.009 + 0.6);
      const speck = woodHash(x, y) - 0.5;
      const ray = woodHash(Math.floor(x / 2), Math.floor(y / 11) + board * 19) > 0.975 ? 0.55 : 0;
      let knot = 0;
      for (const item of knots) {
        const dx = (x - item.x) / item.rx;
        const dy = (y - item.y) / item.ry;
        const distance = Math.hypot(dx, dy);
        if (distance < 1.45) {
          const falloff = 1 - distance / 1.45;
          knot += falloff * (0.45 + 0.28 * Math.sin(distance * 16));
        }
      }
      const late = Math.max(0, grain) * 18;
      let red = baseRed + 10 + blotch * 14 - late + fine * 5 + speck * 16 - ray * 22 - knot * 46 - seam * 58;
      let green = baseGreen + 4 + blotch * 9 - late * 0.72 + fine * 3 + speck * 10 - ray * 16 - knot * 32 - seam * 40;
      let blue = baseBlue + blotch * 5 - late * 0.45 + fine * 2 + speck * 6 - ray * 10 - knot * 20 - seam * 26;
      const index = (y * size + x) * 4;
      pixels[index] = clampChannel(red);
      pixels[index + 1] = clampChannel(green);
      pixels[index + 2] = clampChannel(blue);
      pixels[index + 3] = 255;
      const roughValue = 168 + late * 0.7 + seam * 34 + ray * 12 - knot * 16 + speck * 10;
      roughPixels[index] = roughPixels[index + 1] = roughPixels[index + 2] = clampChannel(roughValue);
      roughPixels[index + 3] = 255;
      const bumpValue = 132 - late * 0.85 - seam * 48 - knot * 28 + ray * 8 + fine * 3;
      bumpPixels[index] = bumpPixels[index + 1] = bumpPixels[index + 2] = clampChannel(bumpValue);
      bumpPixels[index + 3] = 255;
    }
  }

  ctx.putImageData(colorData, 0, 0);
  roughCtx.putImageData(roughData, 0, 0);
  bumpCtx.putImageData(bumpData, 0, 0);

  const map = new THREE.CanvasTexture(color);
  const roughnessMap = new THREE.CanvasTexture(rough);
  const bumpMap = new THREE.CanvasTexture(bump);
  for (const texture of [map, roughnessMap, bumpMap]) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    // The camera sits close over the plate, so a larger repeat keeps the grain
    // sharp. The offset parks the texture seam outside that close view.
    texture.repeat.set(5.5, 5.5);
    texture.offset.set(0.75, 0.75);
  }
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, roughnessMap, bumpMap };
}

function woodHash(x: number, y: number) {
  const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return value - Math.floor(value);
}

function clampChannel(value: number) {
  return Math.max(0, Math.min(255, Math.round(value)));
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
