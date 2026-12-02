import { ref } from 'vue';

export const LOCALES = [
  { id: 'ja', label: '日本語' },
  { id: 'en', label: 'English' },
  { id: 'ko', label: '한국어' },
  { id: 'zh-CN', label: '简体中文' },
  { id: 'zh-TW', label: '繁體中文' },
] as const;

export type Locale = (typeof LOCALES)[number]['id'];

const messages = {
  en: {
    language: 'Language',
    start: 'Start',
    reset: 'Reset',
    done: 'Done',
    loading: 'Loading pizza…',
    loadError: 'Pizza didn’t load.',
    retry: 'Retry',
    ketchupRemaining: 'Ketchup remaining {n}%',
    outOfKetchup: 'Out of ketchup',
    downloadFailed: 'Download failed. Try again.',
    downloadPng: 'Download PNG',
    shareOnX: 'Share on X',
    dragToRotate: 'Drag to rotate',
    followOnX: 'Follow on X',
    canvasDrawing: 'Pizza drawing canvas',
    canvasFinished: 'Finished pizza. Use arrow keys to rotate.',
  },
  'zh-CN': {
    language: '语言',
    start: '开始',
    reset: '重置',
    done: '完成',
    loading: '披萨加载中…',
    loadError: '披萨加载失败。',
    retry: '重试',
    ketchupRemaining: '番茄酱剩余 {n}%',
    outOfKetchup: '番茄酱用完了',
    downloadFailed: '下载失败，请再试一次。',
    downloadPng: '下载 PNG',
    shareOnX: '分享到 X',
    dragToRotate: '拖动旋转',
    followOnX: '在 X 上关注',
    canvasDrawing: '披萨绘画画布',
    canvasFinished: '完成的披萨。用方向键旋转。',
  },
  'zh-TW': {
    language: '語言',
    start: '開始',
    reset: '重置',
    done: '完成',
    loading: '披薩載入中…',
    loadError: '披薩載入失敗。',
    retry: '重試',
    ketchupRemaining: '番茄醬剩餘 {n}%',
    outOfKetchup: '番茄醬用完了',
    downloadFailed: '下載失敗，請再試一次。',
    downloadPng: '下載 PNG',
    shareOnX: '分享到 X',
    dragToRotate: '拖曳旋轉',
    followOnX: '在 X 上追蹤',
    canvasDrawing: '披薩繪畫畫布',
    canvasFinished: '完成的披薩。用方向鍵旋轉。',
  },
  ja: {
    language: '言語',
    start: 'スタート',
    reset: 'リセット',
    done: '完成',
    loading: 'ピザを読み込み中…',
    loadError: 'ピザを読み込めませんでした。',
    retry: '再試行',
    ketchupRemaining: 'ケチャップ残り {n}%',
    outOfKetchup: 'ケチャップがなくなりました',
    downloadFailed: 'ダウンロードに失敗しました。もう一度お試しください。',
    downloadPng: 'PNGをダウンロード',
    shareOnX: 'Xでシェア',
    dragToRotate: 'ドラッグして回転',
    followOnX: 'Xでフォロー',
    canvasDrawing: 'ピザのお絵かきキャンバス',
    canvasFinished: '完成したピザ。矢印キーで回転できます。',
  },
  ko: {
    language: '언어',
    start: '시작',
    reset: '다시',
    done: '완료',
    loading: '피자를 불러오는 중…',
    loadError: '피자를 불러오지 못했습니다.',
    retry: '다시 시도',
    ketchupRemaining: '케첩 남음 {n}%',
    outOfKetchup: '케첩을 다 썼어요',
    downloadFailed: '다운로드에 실패했습니다. 다시 시도해 주세요.',
    downloadPng: 'PNG 다운로드',
    shareOnX: 'X에 공유',
    dragToRotate: '드래그해서 회전',
    followOnX: 'X에서 팔로우',
    canvasDrawing: '피자 그림 캔버스',
    canvasFinished: '완성된 피자. 방향키로 회전하세요.',
  },
} satisfies Record<Locale, Record<string, string>>;

export type MessageKey = keyof typeof messages.en;

const STORAGE_KEY = 'pizza-doodle-locale';

export const locale = ref<Locale>('en');
let ready = false;

function isLocale(value: string): value is Locale {
  return LOCALES.some((item) => item.id === value);
}

function htmlLang(value: Locale) {
  if (value === 'zh-CN') return 'zh-Hans';
  if (value === 'zh-TW') return 'zh-Hant';
  return value;
}

function detectLocale(): Locale {
  const list = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const item of list) {
    const value = item.toLowerCase();
    if (value.startsWith('zh')) {
      if (value.includes('tw') || value.includes('hk') || value.includes('mo') || value.includes('hant')) return 'zh-TW';
      return 'zh-CN';
    }
    if (value.startsWith('ja')) return 'ja';
    if (value.startsWith('ko')) return 'ko';
    if (value.startsWith('en')) return 'en';
  }
  return 'en';
}

function readStored(): Locale {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && isLocale(saved)) return saved;
  } catch {
    /* Storage can be blocked. */
  }
  return detectLocale();
}

export function initLocale() {
  if (typeof window === 'undefined' || ready) return;
  ready = true;
  locale.value = readStored();
  document.documentElement.lang = htmlLang(locale.value);
  window.addEventListener('locale-change', (event: Event) => {
    const next = (event as CustomEvent<string>).detail;
    if (!isLocale(next) || next === locale.value) return;
    locale.value = next;
    document.documentElement.lang = htmlLang(next);
  });
}

export function setLocale(next: Locale) {
  initLocale();
  if (next === locale.value) return;
  locale.value = next;
  document.documentElement.lang = htmlLang(next);
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    /* Storage can be blocked. */
  }
  window.dispatchEvent(new CustomEvent('locale-change', { detail: next }));
}

export function translate(key: MessageKey, vars?: Record<string, string | number>) {
  let text: string = messages[locale.value][key] ?? messages.en[key];
  if (!vars) return text;
  for (const [name, value] of Object.entries(vars)) {
    text = text.replaceAll(`{${name}}`, String(value));
  }
  return text;
}
