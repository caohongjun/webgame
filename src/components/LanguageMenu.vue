<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { LOCALES, initLocale, languagePreference, locale, setLocale, translate, type LanguagePreference } from '../i18n';

initLocale();

const open = ref(false);
const root = ref<HTMLElement | null>(null);
const currentLabel = computed(() => LOCALES.find((item) => item.id === locale.value)?.label ?? 'English');
const languageOptions = computed(() => [
  { id: 'auto' as const, label: translate('followBrowserLanguage') },
  ...LOCALES,
]);

function toggle() {
  open.value = !open.value;
}

function choose(next: LanguagePreference) {
  setLocale(next);
  open.value = false;
}

function onPointerDown(event: PointerEvent) {
  if (!root.value?.contains(event.target as Node)) open.value = false;
}

function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape') open.value = false;
}

onMounted(() => {
  document.addEventListener('pointerdown', onPointerDown);
  document.addEventListener('keydown', onKey);
});

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onPointerDown);
  document.removeEventListener('keydown', onKey);
});
</script>

<template>
  <div ref="root" class="lang">
    <button
      type="button"
      class="lang-trigger"
      :aria-expanded="open"
      aria-haspopup="listbox"
      :aria-label="translate('language')"
      @click="toggle"
    >
      <span>{{ currentLabel }}</span>
      <svg class="chevron" viewBox="0 0 12 8" aria-hidden="true">
        <path d="M1 1.4 6 6.4 11 1.4" />
      </svg>
    </button>
    <ul v-if="open" class="lang-menu" role="listbox" :aria-label="translate('language')">
      <li v-for="item in languageOptions" :key="item.id">
        <button
          type="button"
          class="lang-option"
          role="option"
          :class="{ selected: item.id === languagePreference }"
          :aria-selected="item.id === languagePreference"
          @click="choose(item.id)"
        >
          <span class="check" aria-hidden="true">{{ item.id === languagePreference ? '✓' : '' }}</span>
          <span>{{ item.label }}</span>
        </button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.lang {
  position: relative;
  display: flex;
  justify-content: flex-end;
}

.lang-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 0 2px 0 8px;
  border: 0;
  background: transparent;
  color: #5d6b7c;
  font-size: 0.95rem;
  font-weight: 560;
}

.lang-trigger:hover { color: #243140; }

.chevron {
  width: 12px;
  height: 8px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.lang-menu {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 8;
  min-width: 168px;
  margin: 0;
  padding: 6px;
  list-style: none;
  border-radius: 14px;
  background: #fff;
  box-shadow: 0 10px 28px rgb(24 36 56 / 18%);
}

.lang-option {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: 40px;
  padding: 0 12px 0 8px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: #1c2430;
  font-size: 1.02rem;
  text-align: left;
}

.lang-option.selected {
  background: #8ec9f8;
}

.check {
  width: 1em;
  font-weight: 700;
  text-align: center;
}

.lang-trigger:focus-visible,
.lang-option:focus-visible {
  outline: 2px solid #1c2430;
  outline-offset: 2px;
}
</style>
