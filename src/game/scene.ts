import * as THREE from 'three';
import { WIDTH_TAP, widthForSpeed } from './geometry';
import { mulberry32 } from './random';

const TEXTURE_SIZE = 1024;

type Dab = { u: number; v: number; w: number; shine: boolean };
type Stroke = { segments: Dab[][] };

export class PizzaScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly sauceCanvas = document.createElement('canvas');
  private readonly sauceCtx: CanvasRenderingContext2D;
  private readonly sauceTexture: THREE.CanvasTexture;
  private readonly cheese: THREE.Mesh;
  private readonly observer: ResizeObserver;

  private strokes: Stroke[] = [];
  private active: Stroke | null = null;
  private pointerId: number | null = null;
  private lastDab: Dab | null = null;
  private lastWidth = WIDTH_TAP;
  private lastClient: { x: number; y: number; t: number } | null = null;
  private playing = false;
  private ink = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onInk: (hasInk: boolean) => void,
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

    this.sauceCanvas.width = TEXTURE_SIZE;
    this.sauceCanvas.height = TEXTURE_SIZE;
    const ctx = this.sauceCanvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    this.sauceCtx = ctx;
    this.clipSauce();

    this.sauceTexture = new THREE.CanvasTexture(this.sauceCanvas);
    this.sauceTexture.colorSpace = THREE.SRGBColorSpace;
    this.sauceTexture.anisotropy = 4;

    this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 40);
    this.camera.position.set(0, 2.85, 3.55);
    this.camera.lookAt(0, 0.08, 0);

    this.cheese = this.buildWorld();
    this.observer = new ResizeObserver(() => this.resize());
  }

  mount() {
    this.canvas.addEventListener('pointerdown', this.onDown);
    this.canvas.addEventListener('pointermove', this.onMove);
    this.canvas.addEventListener('pointerup', this.onUp);
    this.canvas.addEventListener('pointercancel', this.onUp);
    this.canvas.addEventListener('lostpointercapture', this.onLostCapture);
    this.canvas.addEventListener('contextmenu', this.onMenu);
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
    window.removeEventListener('blur', this.finishStroke);
    document.removeEventListener('visibilitychange', this.onHide);
    this.renderer.dispose();
    this.sauceTexture.dispose();
  }

  start() {
    this.playing = true;
  }

  undo() {
    this.finishStroke();
    this.strokes.pop();
    this.redrawSauce();
    this.publishInk();
    this.render();
  }

  clear() {
    this.finishStroke();
    this.strokes = [];
    this.redrawSauce();
    this.publishInk();
    this.render();
  }

  get canUndo() {
    return this.strokes.length > 0 || this.active !== null;
  }

  async exportPng(): Promise<Blob> {
    const cssWidth = this.canvas.clientWidth;
    const cssHeight = this.canvas.clientHeight;
    const width = 1080;
    const height = Math.max(1, Math.round(width * (cssHeight / Math.max(cssWidth, 1))));
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.render();
    const blob = await new Promise<Blob | null>((resolve) => {
      this.canvas.toBlob((result) => resolve(result), 'image/png');
    });
    this.resize();
    if (!blob) throw new Error('PNG export failed');
    return blob;
  }

  private buildWorld() {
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

    const crustMat = new THREE.MeshStandardMaterial({ color: 0xd7a04a, roughness: 0.72 });
    const crust = new THREE.Mesh(new THREE.TorusGeometry(1.08, 0.12, 28, 140), crustMat);
    crust.rotation.x = Math.PI / 2;
    crust.position.y = 0.2;
    crust.castShadow = true;

    const sauce = new THREE.Mesh(
      new THREE.CircleGeometry(1.05, 96),
      new THREE.MeshStandardMaterial({ color: 0xc43724, roughness: 0.58 }),
    );
    sauce.geometry.rotateX(-Math.PI / 2);
    sauce.position.y = 0.29;

    const cheeseGeo = cheeseGeometry(1.02);
    const cheese = new THREE.Mesh(cheeseGeo, cheeseMaterial());
    cheese.castShadow = true;
    cheese.position.y = 0.305;

    const ketchup = new THREE.Mesh(
      cheeseGeo.clone(),
      new THREE.MeshBasicMaterial({
        map: this.sauceTexture,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    ketchup.position.y = 0.312;
    ketchup.raycast = () => undefined;

    const pie = new THREE.Group();
    pie.add(crust, sauce, cheese, ketchup);
    this.scene.add(pie);
    return cheese;
  }

  private resize = () => {
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    if (width < 8 || height < 8) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.render();
  };

  private render() {
    this.renderer.render(this.scene, this.camera);
  }

  private clipSauce() {
    const ctx = this.sauceCtx;
    ctx.beginPath();
    ctx.arc(TEXTURE_SIZE / 2, TEXTURE_SIZE / 2, TEXTURE_SIZE / 2 - 2, 0, Math.PI * 2);
    ctx.clip();
  }

  private redrawSauce() {
    const ctx = this.sauceCtx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
    ctx.restore();
    for (const stroke of this.strokes) {
      for (const segment of stroke.segments) {
        for (const dab of segment) this.stamp(dab);
      }
    }
    this.sauceTexture.needsUpdate = true;
  }

  private stamp(dab: Dab) {
    const radius = Math.max(2.2, (dab.w * TEXTURE_SIZE) / 2);
    const x = dab.u * TEXTURE_SIZE;
    const y = (1 - dab.v) * TEXTURE_SIZE;
    const ctx = this.sauceCtx;
    const body = ctx.createRadialGradient(x - radius * 0.28, y - radius * 0.32, radius * 0.1, x, y, radius);
    body.addColorStop(0, '#ff734f');
    body.addColorStop(0.5, '#e43324');
    body.addColorStop(1, '#9d1d14');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    if (!dab.shine) return;
    ctx.fillStyle = 'rgba(255, 236, 214, 0.8)';
    ctx.beginPath();
    ctx.ellipse(x - radius * 0.26, y - radius * 0.3, radius * 0.28, radius * 0.14, -0.6, 0, Math.PI * 2);
    ctx.fill();
  }

  private paintDabs(dabs: Dab[]) {
    for (const dab of dabs) this.stamp(dab);
    this.sauceTexture.needsUpdate = true;
    this.render();
  }

  private locate(event: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObject(this.cheese, false)[0];
    if (!hit?.uv) return null;
    return { u: hit.uv.x, v: hit.uv.y };
  }

  private onDown = (event: PointerEvent) => {
    if (!this.playing || event.button !== 0 || this.pointerId !== null) return;
    const point = this.locate(event);
    if (!point) return;
    this.pointerId = event.pointerId;
    try {
      this.canvas.setPointerCapture(event.pointerId);
    } catch {
      /* Some browsers reject capture for this event. */
    }
    event.preventDefault();
    this.active = { segments: [] };
    this.lastDab = null;
    this.lastWidth = WIDTH_TAP;
    this.lastClient = null;
    this.addDab(point.u, point.v, WIDTH_TAP, event.timeStamp, event.clientX, event.clientY, true);
  };

  private onMove = (event: PointerEvent) => {
    if (!this.playing || event.pointerId !== this.pointerId || !this.active) return;
    event.preventDefault();
    const samples = event.getCoalescedEvents?.() ?? [event];
    for (const sample of samples) this.follow(sample);
  };

  private onUp = (event: PointerEvent) => {
    if (event.pointerId !== this.pointerId) return;
    if (this.active) this.follow(event);
    this.finishStroke();
  };

  private onLostCapture = (event: PointerEvent) => {
    if (event.pointerId !== this.pointerId) return;
    this.finishStroke();
  };

  private onMenu = (event: Event) => {
    event.preventDefault();
  };

  private onHide = () => {
    if (document.visibilityState === 'hidden') this.finishStroke();
  };

  private follow(event: PointerEvent) {
    if (!this.active) return;
    const point = this.locate(event);
    if (!point) {
      this.lastDab = null;
      this.lastClient = { x: event.clientX, y: event.clientY, t: event.timeStamp };
      return;
    }
    const width = this.widthFor(event);
    this.addDab(point.u, point.v, width, event.timeStamp, event.clientX, event.clientY, false);
  }

  private widthFor(event: PointerEvent) {
    if (!this.lastClient) return this.lastWidth;
    const dt = Math.max(16, event.timeStamp - this.lastClient.t);
    const speed = Math.hypot(event.clientX - this.lastClient.x, event.clientY - this.lastClient.y) / dt;
    const target = widthForSpeed(speed);
    return this.lastWidth + (target - this.lastWidth) * 0.4;
  }

  private addDab(
    u: number,
    v: number,
    width: number,
    time: number,
    clientX: number,
    clientY: number,
    cap: boolean,
  ) {
    if (!this.active) return;
    if (this.lastDab) {
      const distance = Math.hypot(u - this.lastDab.u, v - this.lastDab.v) * TEXTURE_SIZE;
      if (distance < 1.2) {
        this.lastClient = { x: clientX, y: clientY, t: time };
        return;
      }
    }
    const dab: Dab = { u, v, w: width, shine: cap || !this.lastDab };
    const fresh = this.samplesFrom(dab);
    if (!fresh.length) return;
    this.paintDabs(fresh);
    this.lastDab = fresh[fresh.length - 1];
    this.lastWidth = width;
    this.lastClient = { x: clientX, y: clientY, t: time };
    if (!this.ink) {
      this.ink = true;
      this.onInk(true);
    }
  }

  private samplesFrom(dab: Dab) {
    if (!this.active) return [];
    if (!this.lastDab) {
      this.active.segments.push([dab]);
      return [dab];
    }
    const from = this.lastDab;
    const spacing = Math.max(0.0035, ((from.w + dab.w) / 2) * 0.32);
    const distance = Math.hypot(dab.u - from.u, dab.v - from.v);
    const segment = this.active.segments[this.active.segments.length - 1];
    if (distance <= spacing) {
      segment.push(dab);
      return [dab];
    }
    const steps = Math.ceil(distance / spacing);
    const samples: Dab[] = [];
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      samples.push({
        u: from.u + (dab.u - from.u) * t,
        v: from.v + (dab.v - from.v) * t,
        w: from.w + (dab.w - from.w) * t,
        shine: t === 1,
      });
    }
    segment.push(...samples);
    return samples;
  }

  private finishStroke = () => {
    if (this.pointerId === null && !this.active) return;
    const id = this.pointerId;
    const stroke = this.active;
    this.pointerId = null;
    this.active = null;
    this.lastDab = null;
    this.lastClient = null;
    if (stroke && stroke.segments.some((segment) => segment.length > 0)) {
      this.strokes.push(stroke);
    }
    if (id !== null && this.canvas.hasPointerCapture(id)) {
      try {
        this.canvas.releasePointerCapture(id);
      } catch {
        /* The pointer is already gone. */
      }
    }
  };

  private publishInk() {
    const has = this.strokes.some((stroke) => stroke.segments.some((segment) => segment.length > 0));
    this.ink = has;
    this.onInk(has);
  }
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
    new THREE.Vector2(0.02, 0.03),
    new THREE.Vector2(1.2, 0.04),
    new THREE.Vector2(1.38, 0.07),
    new THREE.Vector2(1.52, 0.13),
    new THREE.Vector2(1.62, 0.17),
    new THREE.Vector2(1.66, 0.14),
    new THREE.Vector2(1.48, 0.02),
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

function cheeseGeometry(radius: number) {
  const geometry = new THREE.CircleGeometry(radius, 96);
  geometry.rotateX(-Math.PI / 2);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const z = position.getZ(i);
    const bump = Math.sin(x * 14) * Math.cos(z * 12) * 0.012 + Math.sin((x + z) * 22) * 0.006;
    position.setY(i, position.getY(i) + bump);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function cheeseMaterial() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  const rand = mulberry32(0x43484545);
  const base = ctx.createRadialGradient(480, 460, 20, 512, 512, 540);
  base.addColorStop(0, '#ffe7b0');
  base.addColorStop(0.75, '#f3cc62');
  base.addColorStop(1, '#e4b348');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 700; i += 1) {
    const x = rand() * 1024;
    const y = rand() * 1024;
    const radius = 1.5 + rand() * 3.5;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255, 244, 214, 0.35)' : 'rgba(176, 120, 36, 0.22)';
    ctx.fillRect(x, y, radius, radius);
  }
  for (let i = 0; i < 28; i += 1) {
    const angle = rand() * Math.PI * 2;
    const dist = Math.sqrt(rand()) * 420;
    const x = 512 + Math.cos(angle) * dist;
    const y = 512 + Math.sin(angle) * dist;
    const radius = 4 + rand() * 8;
    const spot = ctx.createRadialGradient(x, y, 0, x, y, radius);
    spot.addColorStop(0, 'rgba(150, 82, 28, 0.75)');
    spot.addColorStop(1, 'rgba(150, 82, 28, 0)');
    ctx.fillStyle = spot;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: texture, roughness: 0.72, metalness: 0 });
}
