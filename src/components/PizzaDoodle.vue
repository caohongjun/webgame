<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import pizzaPhoto from '../assets/pizza-cheese.webp';
import { PizzaScene, type SqueezePosition } from '../game/scene';

const FOLLOW_URL = 'https://x.com/intent/follow?screen_name=HongjunCao64592';
const IMAGE_FILENAME = 'pizza-doodle.png';
type ExportAction = 'download' | 'share';

const canvasRef = ref<HTMLCanvasElement | null>(null);
const dialogRef = ref<HTMLDialogElement | null>(null);
const phase = ref<'ready' | 'drawing' | 'finished'>('ready');
const remaining = ref(1);
const squeeze = ref<SqueezePosition | null>(null);
const loading = ref(true);
const loadError = ref(false);
const exporting = ref<ExportAction | null>(null);
const exportError = ref<ExportAction | null>(null);
const previewUrl = ref('');
const shareUrl = ref('');
const hasDrawing = computed(() => remaining.value < 1);
const percentLeft = computed(() => remaining.value === 0 ? 0 : Math.max(1, Math.floor(remaining.value * 100)));

let scene: PizzaScene | null = null;
let bottleTimeout: number | undefined;

function hideBottle() {
  window.clearTimeout(bottleTimeout);
  bottleTimeout = undefined;
  squeeze.value = null;
}

function updateBottle(position: SqueezePosition | null) {
  window.clearTimeout(bottleTimeout);
  if (position) squeeze.value = position;
  else bottleTimeout = window.setTimeout(hideBottle, 180);
}

async function mountScene() {
  const canvas = canvasRef.value;
  if (!canvas) return;
  loading.value = true;
  loadError.value = false;
  try {
    if (new URLSearchParams(window.location.search).get('pizza') === 'fail') {
      throw new Error('Pizza failed to load');
    }
    const image = new Image();
    image.src = pizzaPhoto.src;
    await image.decode();
    if (canvasRef.value !== canvas) return;
    scene?.destroy();
    scene = new PizzaScene(canvas, image, (fraction) => { remaining.value = fraction; }, updateBottle);
    scene.mount();
  } catch {
    loadError.value = true;
  } finally {
    loading.value = false;
  }
}

async function begin() {
  scene?.setMode('draw');
  phase.value = 'drawing';
  await nextTick();
  canvasRef.value?.focus();
}

async function finish() {
  if (phase.value !== 'drawing' || !hasDrawing.value) return;
  scene?.setMode('rotate');
  hideBottle();
  phase.value = 'finished';
  await nextTick();
  canvasRef.value?.focus();
}

function startOver() {
  exportError.value = null;
  scene?.clear();
  hideBottle();
  void begin();
}

function releasePreview() {
  if (!previewUrl.value) return;
  URL.revokeObjectURL(previewUrl.value);
  previewUrl.value = '';
}

function downloadImage(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = IMAGE_FILENAME;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}

async function exportImage(action: ExportAction) {
  const currentScene = scene;
  const dialog = action === 'share' ? dialogRef.value : null;
  if (!currentScene || phase.value !== 'finished' || exporting.value || dialogRef.value?.open) return;
  if (action === 'share' && !dialog) return;

  exportError.value = null;
  exporting.value = action;
  try {
    dialog?.showModal();
    if (new URLSearchParams(window.location.search).get('save') === 'fail') {
      throw new Error('Save failed');
    }
    const blob = await currentScene.exportPng();
    if (scene !== currentScene) return;
    if (action === 'download') downloadImage(blob);
    else if (dialog?.open) previewUrl.value = URL.createObjectURL(blob);
  } catch {
    exportError.value = action;
  } finally {
    exporting.value = null;
  }
}

onMounted(() => {
  const intent = new URL('https://x.com/intent/tweet');
  intent.searchParams.set('text', 'I made this with Pizza Doodle!');
  const { origin, pathname, protocol } = window.location;
  if (!import.meta.env.DEV && protocol === 'https:') {
    intent.searchParams.set('url', origin + pathname);
  }
  shareUrl.value = intent.href;
  void mountScene();
});

onBeforeUnmount(() => {
  scene?.destroy();
  scene = null;
  hideBottle();
  releasePreview();
});
</script>

<template>
  <div class="stage">
    <div class="playfield">
      <canvas
        ref="canvasRef"
        :class="{ 'can-rotate': phase === 'finished' }"
        :tabindex="phase === 'finished' ? 0 : -1"
        :aria-label="phase === 'finished' ? 'Finished pizza. Use arrow keys to rotate.' : 'Pizza drawing canvas'"
      ></canvas>
      <div v-if="loading" class="pie-loading" role="status">Loading pizza…</div>
      <div v-else-if="loadError" class="pie-error">
        <p>Pizza didn’t load.</p>
        <button type="button" class="pill" @click="mountScene">Retry</button>
      </div>
      <template v-if="phase === 'drawing'">
        <span v-if="remaining > 0" class="screen-reader-only">Ketchup remaining {{ percentLeft }}%</span>
        <p v-else class="playfield-note" role="status">Out of ketchup</p>
        <Transition name="squeeze">
          <div
            v-if="squeeze"
            class="squeeze-bottle"
            :class="{ 'tilts-left': squeeze.tiltLeft }"
            :style="{ left: squeeze.x + 'px', top: squeeze.y + 'px', '--fill': remaining * 100 + '%' }"
            aria-hidden="true"
          >
            <span class="bottle-body"><span class="bottle-fill"></span></span>
            <span class="bottle-collar"></span>
            <span class="bottle-nozzle"></span>
            <span v-if="remaining > 0" class="bottle-drop"></span>
          </div>
        </Transition>
      </template>
      <p v-if="phase === 'finished' && exportError === 'download'" class="playfield-note" role="status">
        Download failed. Try again.
      </p>
    </div>

    <div v-if="!loading && !loadError" class="controls">
      <div v-if="phase === 'finished'" class="result-note">
        <p>Drag to rotate</p>
        <a :href="FOLLOW_URL" class="follow-link" target="_blank" rel="noopener noreferrer">
          Follow on X
        </a>
      </div>

      <div v-if="phase === 'finished'" class="bar">
        <button type="button" class="pill icon-button" aria-label="Reset" title="Reset" :disabled="exporting !== null" @click="startOver">
          <span class="reset-icon" aria-hidden="true">↻</span>
        </button>
        <button
          type="button"
          class="pill icon-button"
          aria-label="Download PNG"
          title="Download PNG"
          :disabled="exporting !== null"
          :aria-busy="exporting === 'download'"
          @click="exportImage('download')"
        >
          <span class="download-icon" aria-hidden="true"></span>
        </button>
        <button
          type="button"
          class="pill primary icon-button share-button"
          aria-label="Share on X"
          title="Share on X"
          :disabled="exporting !== null"
          :aria-busy="exporting === 'share'"
          @click="exportImage('share')"
        >
          <span class="x-icon" aria-hidden="true">𝕏</span>
        </button>
      </div>
      <div v-else class="bar">
        <button v-if="phase === 'ready'" type="button" class="pill primary" @click="begin">Start</button>
        <template v-else>
          <button type="button" class="pill" :disabled="!hasDrawing" @click="startOver">Reset</button>
          <button type="button" class="pill primary" :disabled="!hasDrawing" @click="finish">Done</button>
        </template>
      </div>
    </div>

    <dialog ref="dialogRef" class="preview" aria-labelledby="share-title" @close="releasePreview">
      <form method="dialog" class="preview-header">
        <h2 id="share-title">Share on X</h2>
        <button type="submit" class="close" aria-label="Close share preview">×</button>
      </form>
      <img v-if="previewUrl" :src="previewUrl" alt="Your pizza drawing" />
      <p v-if="previewUrl">Attach the PNG on X.</p>
      <p v-else-if="exportError === 'share'" role="status">Image couldn’t load.</p>
      <p v-else role="status">Preparing PNG…</p>
      <div class="preview-actions">
        <a v-if="previewUrl" :href="previewUrl" class="pill" :download="IMAGE_FILENAME">Download</a>
        <a :href="shareUrl" class="pill primary" target="_blank" rel="noopener noreferrer">Open X</a>
      </div>
    </dialog>
  </div>
</template>

<style scoped>
.stage {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  background: #8d5e40;
}

.playfield {
  position: relative;
  flex: 1;
  min-height: 200px;
  overflow: hidden;
}

canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  cursor: default;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}

canvas.can-rotate { cursor: grab; }
canvas.can-rotate:active { cursor: grabbing; }
canvas:focus-visible { outline: 2px solid #fff5e8; outline-offset: -3px; }

.pie-loading {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: #fff5e8;
}

.pie-error {
  position: absolute;
  inset: 0;
  display: grid;
  align-content: center;
  justify-items: center;
  gap: 14px;
  padding: 24px;
  text-align: center;
  background: #fff;
}

.controls {
  display: grid;
  gap: 8px;
  flex: none;
  padding: 12px 12px max(14px, env(safe-area-inset-bottom));
  background: #38251c;
  color: #fff5e8;
  text-align: center;
}

.result-note {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: center;
  column-gap: 12px;
  font-size: 0.88rem;
}

.follow-link {
  display: inline-flex;
  align-items: center;
  min-height: 30px;
  padding: 0 12px;
  border: 1px solid #906e58;
  border-radius: 999px;
  color: #fff5e8;
  font-weight: 560;
  text-decoration: none;
}

.follow-link:hover { background: #50372a; }

.bar {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 10px;
}

.pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 0 19px;
  border: 1px solid #d7bb9f;
  border-radius: 999px;
  background: #fff8ec;
  color: #38251c;
  font-weight: 700;
  text-decoration: none;
  white-space: nowrap;
}

.primary {
  min-width: 104px;
  border-color: #a62d20;
  background: #a62d20;
  color: #fff;
}

.pill:disabled { opacity: 0.55; }

.icon-button {
  width: clamp(60px, 19vw, 80px);
  padding: 0;
}

.share-button { min-width: 90px; }

.reset-icon,
.x-icon {
  font-family: "Segoe UI Symbol", "Arial Unicode MS", sans-serif;
  font-size: 24px;
  line-height: 1;
}

.download-icon {
  position: relative;
  width: 20px;
  height: 20px;
  background: linear-gradient(currentColor, currentColor) center 1px / 2px 10px no-repeat;
}

.download-icon::before,
.download-icon::after {
  position: absolute;
  border: 2px solid currentColor;
  content: "";
}

.download-icon::before {
  top: 5px;
  left: 6px;
  width: 8px;
  height: 8px;
  transform: rotate(45deg);
  border-width: 0 2px 2px 0;
}

.download-icon::after {
  inset: auto 1px 1px;
  height: 6px;
  border-top: 0;
  border-radius: 0 0 3px 3px;
}

.screen-reader-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.playfield-note {
  position: absolute;
  top: 14px;
  left: 50%;
  transform: translateX(-50%);
  padding: 7px 12px;
  border-radius: 999px;
  background: #38251c;
  color: #fff5e8;
  font-size: 0.85rem;
  pointer-events: none;
}

.squeeze-bottle {
  --tilt: 18deg;
  position: absolute;
  width: clamp(37px, 9vw, 50px);
  height: clamp(91px, 23vw, 126px);
  transform-origin: center bottom;
  transform: translate(-50%, -100%) rotate(var(--tilt));
  filter: drop-shadow(2px 4px 3px rgb(60 27 12 / 28%));
  pointer-events: none;
}

.squeeze-bottle.tilts-left { --tilt: -18deg; }

.bottle-body {
  position: absolute;
  z-index: 2;
  inset: 0 0 22%;
  overflow: hidden;
  border: 2px solid #602c1f;
  border-radius: 35% 35% 29% 29% / 18% 18% 21% 21%;
  background: linear-gradient(90deg, #fff2e1, #fffaf1 58%, #ecd5bf);
}

.bottle-fill {
  position: absolute;
  inset: auto 0 0;
  height: var(--fill);
  border-radius: 45% 50% 0 0 / 4px 4px 0 0;
  background: linear-gradient(90deg, #a91913, #e34531 42%, #ab2015);
}

.bottle-body::after {
  position: absolute;
  inset: 9% auto 10% 13%;
  width: 16%;
  border-radius: 99px;
  background: rgb(255 247 230 / 44%);
  content: "";
}

.bottle-collar,
.bottle-nozzle {
  position: absolute;
  border: 2px solid #602c1f;
}

.bottle-collar {
  z-index: 1;
  inset: auto 17% 11%;
  height: 17%;
  border-radius: 6px;
  background: repeating-linear-gradient(90deg, #ab261b 0 3px, #d74731 3px 5px);
}

.bottle-nozzle {
  inset: auto 33% 1%;
  height: 16%;
  border-radius: 0 0 42% 42%;
  background: #fff1da;
}

.bottle-drop {
  position: absolute;
  left: 50%;
  bottom: -2px;
  width: 7px;
  height: 7px;
  transform: translateX(-50%);
  border-radius: 50%;
  background: radial-gradient(at 38% 28%, #ff7959, #a9231b 78%);
}

.squeeze-leave-active { transition: opacity 110ms ease-out; }
.squeeze-leave-to { opacity: 0; }

@media (prefers-reduced-motion: reduce) {
  .squeeze-leave-active { transition: none; }
}

.bar :focus-visible,
.result-note a:focus-visible {
  outline: 2px solid #fff5e8;
  outline-offset: 3px;
}

.preview {
  width: min(420px, calc(100% - 28px));
  max-height: calc(100% - 28px);
  padding: 16px;
  border: 0;
  border-radius: 18px;
  background: #fff8ec;
  color: #38251c;
}

.preview::backdrop { background: rgb(0 0 0 / 58%); }

.preview-header,
.preview-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.preview-header {
  justify-content: space-between;
  margin-bottom: 10px;
}

.preview h2 { font-size: 1.2rem; }

.close {
  width: 44px;
  height: 44px;
  border: 0;
  border-radius: 50%;
  background: #f2e4d3;
  font-size: 1.4rem;
}

.preview img {
  display: block;
  width: 100%;
  max-height: 48dvh;
  object-fit: contain;
  border-radius: 10px;
}

.preview p { margin: 12px 0; }
.preview-actions { justify-content: end; }
</style>
