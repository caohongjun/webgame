<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import pizzaPhoto from '../assets/pizza-cheese.webp';
import { PizzaScene, type SqueezePosition } from '../game/scene';
import { initLocale, translate } from '../i18n';

initLocale();

const FOLLOW_URL = 'https://x.com/intent/follow?screen_name=HongjunCao64592';
const IMAGE_FILENAME = 'pizza-doodle.png';

const canvasRef = ref<HTMLCanvasElement | null>(null);
const phase = ref<'ready' | 'drawing' | 'finished'>('ready');
const remaining = ref(1);
const squeeze = ref<SqueezePosition | null>(null);
const loading = ref(true);
const loadError = ref(false);
const exporting = ref(false);
const exportError = ref(false);
const shareIntent = ref('');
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
  await nextTick();
  scene?.layout();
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
  exportError.value = false;
  shareIntent.value = '';
  scene?.clear();
  hideBottle();
  void begin();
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

function xShareLink() {
  const intent = new URL('https://x.com/intent/tweet');
  const page = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href
    ?? new URL(window.location.pathname, window.location.origin).href;
  intent.searchParams.set('text', `#PizzaDoodle\n${page}`);
  return intent.href;
}

function shareOnX() {
  if (!scene || phase.value !== 'finished' || exporting.value) return;
  void exportImage('share');
  window.open(xShareLink(), '_blank', 'noopener,noreferrer');
}

async function exportImage(action: 'download' | 'share') {
  const currentScene = scene;
  if (!currentScene || phase.value !== 'finished' || exporting.value) return;

  exportError.value = false;
  shareIntent.value = '';
  exporting.value = true;
  try {
    if (new URLSearchParams(window.location.search).get('save') === 'fail') {
      throw new Error('Save failed');
    }
    const blob = await currentScene.exportPng();
    if (scene !== currentScene) return;
    downloadImage(blob);
    if (action === 'share') shareIntent.value = xShareLink();
  } catch {
    exportError.value = true;
  } finally {
    exporting.value = false;
  }
}

onMounted(() => {
  void mountScene();
});

watch([phase, shareIntent], async () => {
  await nextTick();
  scene?.layout();
});

onBeforeUnmount(() => {
  scene?.destroy();
  scene = null;
  hideBottle();
});
</script>

<template>
  <div class="stage">
    <div class="playfield">
      <canvas
        ref="canvasRef"
        :class="{ 'can-rotate': phase === 'finished' }"
        :tabindex="phase === 'finished' ? 0 : -1"
        :aria-label="phase === 'finished' ? translate('canvasFinished') : translate('canvasDrawing')"
      ></canvas>
      <div v-if="loading" class="pie-loading" role="status">{{ translate('loading') }}</div>
      <div v-else-if="loadError" class="pie-error">
        <p>{{ translate('loadError') }}</p>
        <button type="button" class="pill" @click="mountScene">{{ translate('retry') }}</button>
      </div>
      <template v-if="phase === 'drawing'">
        <span v-if="remaining > 0" class="screen-reader-only">{{ translate('sauceRemaining', { n: percentLeft }) }}</span>
        <p v-else class="playfield-note" role="status">{{ translate('outOfSauce') }}</p>
        <Transition name="squeeze">
          <div
            v-if="squeeze"
            class="squeeze-bottle"
            :class="{ 'tilts-left': squeeze.tiltLeft }"
            :style="{ left: squeeze.x + 'px', top: squeeze.y + 'px', '--fill': remaining * 100 + '%' }"
            aria-hidden="true"
          >
            <span class="bottle-body">
              <span class="bottle-fill"></span>
              <span class="bottle-label">Marinara</span>
            </span>
            <span class="bottle-collar"></span>
            <span class="bottle-nozzle"></span>
            <span v-if="remaining > 0" class="bottle-drop"></span>
          </div>
        </Transition>
      </template>
      <p v-if="phase === 'finished' && exportError" class="playfield-note" role="status">
        {{ translate('downloadFailed') }}
      </p>
    </div>

    <div v-if="!loading && !loadError" class="controls">
      <div v-if="phase === 'finished'" class="bar">
        <button type="button" class="pill icon-button" :aria-label="translate('reset')" :title="translate('reset')" :disabled="exporting" @click="startOver">
          <span class="reset-icon" aria-hidden="true">↻</span>
        </button>
        <button
          type="button"
          class="pill icon-button"
          :aria-label="translate('downloadPng')"
          :title="translate('downloadPng')"
          :disabled="exporting"
          :aria-busy="exporting"
          @click="exportImage('download')"
        >
          <svg class="action-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 4v11" />
            <path d="m7 10 5 5 5-5" />
            <path d="M5 19h14" />
          </svg>
        </button>
        <button
          type="button"
          class="pill icon-button share-button"
          :aria-label="translate('shareOnX')"
          :title="translate('shareOnX')"
          :disabled="exporting"
          @click="shareOnX"
        >
          <svg class="x-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M18.9 1.15h3.68l-8.04 9.19L24 22.85h-7.41l-5.8-7.59-6.64 7.59H.47l8.6-9.84L0 1.15h7.59l5.25 6.94 6.06-6.94Zm-1.29 19.5h2.04L6.49 3.24H4.3l13.31 17.41Z" />
          </svg>
        </button>
      </div>
      <div v-if="shareIntent" class="share-fallback" role="status">
        <p>{{ translate('shareDownloaded') }}</p>
        <a :href="shareIntent" class="follow-link" target="_blank" rel="noopener noreferrer">
          {{ translate('shareOnX') }}
        </a>
      </div>
      <div v-if="phase === 'finished' && !shareIntent" class="result-note">
        <p>{{ translate('dragToRotate') }}</p>
        <a :href="FOLLOW_URL" class="follow-link" target="_blank" rel="noopener noreferrer">
          {{ translate('followOnX') }}
        </a>
      </div>
      <div v-if="phase !== 'finished'" class="bar">
        <button v-if="phase === 'ready'" type="button" class="pill primary start" @click="begin">{{ translate('start') }}</button>
        <template v-else>
          <button type="button" class="pill draw-reset" :disabled="!hasDrawing" @click="startOver">{{ translate('reset') }}</button>
          <button type="button" class="pill primary draw-done" :disabled="!hasDrawing" @click="finish">{{ translate('done') }}</button>
        </template>
      </div>
    </div>

  </div>
</template>

<style scoped>
.stage {
  position: relative;
  display: flex;
  flex: 1;
  width: min(100%, calc(var(--stage-height) * 11 / 16));
  min-width: 0;
  min-height: var(--stage-height);
  background: #8d5e40;
}

@media (max-width: 600px) and (orientation: portrait) {
  .stage { width: 100%; }
}

.playfield {
  position: absolute;
  inset: 0;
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
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 2;
  display: grid;
  gap: 10px;
  padding: 12px 14px max(16px, env(safe-area-inset-bottom));
  background: transparent;
  color: #fff8ec;
  text-align: center;
  pointer-events: none;
}

.controls > * { pointer-events: auto; }

.result-note {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: center;
  gap: 6px 10px;
  font-size: 0.92rem;
  font-weight: 700;
  text-shadow: 0 1px 2px rgb(56 37 28 / 45%);
}

.share-fallback {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 6px 10px;
  font-size: 0.875rem;
}

.follow-link {
  display: inline-flex;
  align-items: center;
  min-height: 40px;
  padding: 0 16px;
  border: 1px solid #d7bb9f;
  border-radius: 999px;
  background: #fff8ec;
  color: #38251c;
  font-weight: 700;
  text-decoration: none;
  text-shadow: none;
}

.follow-link:hover { background: #fff; }

.bar {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 8px;
  width: min(100%, 340px);
  justify-self: center;
}

.pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 46px;
  padding: 0 28px;
  border: 1px solid #d7bb9f;
  border-radius: 999px;
  background: #fff8ec;
  color: #38251c;
  font-size: 1.05rem;
  font-weight: 700;
  text-decoration: none;
  white-space: nowrap;
}

.primary {
  min-width: 168px;
  border-color: #a62d20;
  background: #a62d20;
  color: #fff;
}

.draw-reset,
.draw-done {
  flex: 1;
  min-width: 0;
  padding: 0 12px;
}

.draw-done { flex: 1.45; }

.start {
  width: 100%;
  min-width: 0;
  min-height: 48px;
  padding: 0 12px;
  font-size: 1.32rem;
}

.pill:disabled { opacity: 0.55; }

.icon-button {
  flex: 1;
  min-width: 0;
  min-height: 46px;
  padding: 0;
}

.share-button {
  flex: 1.15;
  background: #fff;
  color: #161616;
}

.x-icon {
  width: 24px;
  height: 24px;
  fill: currentColor;
}

.reset-icon {
  font-family: "Segoe UI Symbol", "Arial Unicode MS", sans-serif;
  font-size: 32px;
  line-height: 1;
}

.action-icon {
  width: 30px;
  height: 30px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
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
  background: linear-gradient(90deg, #94221a, #ce492c 42%, #9e2c1a);
}

.bottle-label {
  position: absolute;
  z-index: 1;
  inset: auto 0 34%;
  padding: 3px 0;
  background: #fff0d6;
  color: #652d20;
  font-size: clamp(5px, 1.4vw, 7px);
  font-weight: 700;
  line-height: 1;
  text-align: center;
  text-transform: uppercase;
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
  background: radial-gradient(at 38% 28%, #e16c47, #942b1b 78%);
}

.squeeze-leave-active { transition: opacity 110ms ease-out; }
.squeeze-leave-to { opacity: 0; }

@media (prefers-reduced-motion: reduce) {
  .squeeze-leave-active { transition: none; }
}

.bar :focus-visible,
.controls a:focus-visible {
  outline: 2px solid #fff5e8;
  outline-offset: 3px;
}
</style>
