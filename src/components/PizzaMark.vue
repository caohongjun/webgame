<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { paintPizzaIcon } from '../game/paintPizza';

const canvasRef = ref<HTMLCanvasElement | null>(null);

onMounted(() => {
  const canvas = canvasRef.value;
  if (!canvas) return;
  const size = Math.round(96 * Math.min(window.devicePixelRatio || 1, 2));
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  paintPizzaIcon(ctx, size);
});
</script>

<template>
  <canvas ref="canvasRef" class="mark" aria-hidden="true"></canvas>
</template>

<style scoped>
.mark {
  width: 96px;
  height: 96px;
  flex: none;
  display: block;
}
</style>
