<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { PizzaScene } from '../game/scene';

const canvasRef = ref<HTMLCanvasElement | null>(null);
const dialogRef = ref<HTMLDialogElement | null>(null);
const started = ref(false);
const hasInk = ref(false);
const canUndo = ref(false);
const saving = ref(false);
const loadError = ref(false);
const message = ref('');
const previewUrl = ref('');

let scene: PizzaScene | null = null;

function releasePreview() {
  if (!previewUrl.value) return;
  URL.revokeObjectURL(previewUrl.value);
  previewUrl.value = '';
}

function mountScene() {
  const canvas = canvasRef.value;
  if (!canvas) throw new Error('Missing canvas');
  if (new URLSearchParams(window.location.search).get('pizza') === 'fail') {
    throw new Error('Pizza failed to load');
  }
  scene?.destroy();
  scene = new PizzaScene(canvas, (ink) => {
    hasInk.value = ink;
    canUndo.value = scene?.canUndo ?? ink;
  });
  scene.mount();
  loadError.value = false;
}

function retry() {
  message.value = '';
  try {
    mountScene();
    if (started.value) scene?.start();
  } catch {
    loadError.value = true;
  }
}

function begin() {
  scene?.start();
  started.value = true;
}

function undo() {
  if (!scene || saving.value || !scene.canUndo) return;
  scene.undo();
  canUndo.value = scene.canUndo;
  message.value = '';
}

function startOver() {
  if (!scene || saving.value || !hasInk.value) return;
  scene.clear();
  canUndo.value = false;
  message.value = '';
  const dialog = dialogRef.value;
  if (dialog?.open) dialog.close();
  else releasePreview();
}

function download(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'pizza-doodle.png';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function openPreview(blob: Blob) {
  const dialog = dialogRef.value;
  if (dialog?.open) dialog.close();
  else releasePreview();
  previewUrl.value = URL.createObjectURL(blob);
  await nextTick();
  dialogRef.value?.showModal();
}

function closePreview() {
  dialogRef.value?.close();
}

async function onSave() {
  if (!scene || saving.value || !hasInk.value) return;
  saving.value = true;
  message.value = '';
  try {
    if (new URLSearchParams(window.location.search).get('save') === 'fail') {
      throw new Error('Save failed');
    }
    const blob = await scene.exportPng();
    const file = new File([blob], 'pizza-doodle.png', { type: 'image/png' });
    const desktop = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (
      !desktop &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [file] })
    ) {
      try {
        await navigator.share({ files: [file], title: 'Pizza Doodle' });
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        await openPreview(blob);
      }
    } else if (!desktop) {
      await openPreview(blob);
    } else {
      download(blob);
    }
  } catch {
    message.value = 'Couldn’t save the image. Try again.';
  } finally {
    saving.value = false;
  }
}

onMounted(() => {
  try {
    mountScene();
  } catch {
    loadError.value = true;
  }
});

onBeforeUnmount(() => {
  scene?.destroy();
  scene = null;
  releasePreview();
});
</script>

<template>
  <div class="stage">
    <canvas ref="canvasRef" aria-label="Pizza drawing canvas"></canvas>
    <div v-if="loadError" class="pie-error">
      <p>Couldn’t load the pizza. Try again.</p>
      <button type="button" class="pill" @click="retry">Retry</button>
    </div>
    <template v-else>
      <p v-if="started" class="hint" :class="{ 'is-faded': hasInk }" :aria-hidden="hasInk || undefined">
        Drag to draw
      </p>
      <div class="bar">
        <button v-if="!started" type="button" class="pill wide" @click="begin">START</button>
        <template v-else>
          <button type="button" class="pill round" aria-label="Undo" :disabled="!canUndo || saving" @click="undo">
            ↺
          </button>
          <button type="button" class="pill round" aria-label="Start over" :disabled="!hasInk || saving" @click="startOver">
            ↻
          </button>
          <button
            type="button"
            class="pill wide"
            :disabled="!hasInk || saving"
            :aria-busy="saving"
            @click="onSave"
          >
            {{ saving ? 'Saving…' : 'Save image' }}
          </button>
        </template>
      </div>
      <p class="live" role="status" aria-live="polite">{{ message }}</p>
    </template>
    <dialog ref="dialogRef" class="preview" aria-label="Saved image preview" @close="releasePreview">
      <img v-if="previewUrl" :src="previewUrl" alt="Your pizza drawing" draggable="false" />
      <p>Long-press the image to save it.</p>
      <button type="button" class="pill wide" @click="closePreview">Close</button>
    </dialog>
  </div>
</template>

<style scoped>
.stage {
  position: relative;
  flex: 1;
  min-height: 0;
  background: #8d5e40;
}

canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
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
  color: #161616;
}

.hint {
  position: absolute;
  top: 14px;
  left: 0;
  right: 0;
  text-align: center;
  color: #fff;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.45);
  pointer-events: none;
  transition: opacity 0.3s ease;
}

.hint.is-faded { opacity: 0; }

.bar {
  position: absolute;
  left: 0;
  right: 0;
  bottom: max(16px, env(safe-area-inset-bottom));
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 10px;
  padding: 0 16px;
}

.pill {
  min-height: 52px;
  border-radius: 999px;
  border: 2px solid #1c2430;
  background: #fff;
  color: #1c2430;
  font-weight: 700;
}

.wide { min-width: 168px; padding: 0 26px; }

.round {
  width: 52px;
  padding: 0;
  font-size: 1.35rem;
  line-height: 1;
}

.pill:disabled {
  opacity: 0.45;
}

.pill:focus-visible {
  outline: 3px solid #fff;
  outline-offset: 3px;
}

.pill:active:not(:disabled) { transform: translateY(1px); }

.live {
  position: absolute;
  left: 16px;
  right: 16px;
  bottom: max(76px, calc(env(safe-area-inset-bottom) + 60px));
  min-height: 1.3em;
  text-align: center;
  color: #fff;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.45);
}

.preview {
  border: 0;
  padding: 16px;
  width: min(420px, calc(100vw - 32px));
  border-radius: 18px;
  background: #fff;
  color: #161616;
}

.preview img {
  display: block;
  width: 100%;
  height: auto;
  border-radius: 12px;
}

.preview p {
  margin: 12px 0;
  text-align: center;
  color: #555;
}

.preview .wide { width: 100%; }
</style>

<style>
dialog.preview::backdrop {
  background: rgba(0, 0, 0, 0.55);
}
</style>
