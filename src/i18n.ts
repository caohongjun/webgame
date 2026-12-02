import { ref } from 'vue';

export const LOCALES = [
  { id: 'ja', label: '日本語' },
  { id: 'en', label: 'English' },
  { id: 'ko', label: '한국어' },
  { id: 'zh-CN', label: '简体中文' },
  { id: 'zh-TW', label: '繁體中文' },
] as const;

export type Locale = (typeof LOCALES)[number]['id'];
export type LanguagePreference = Locale | 'auto';

const messages = {
  en: {
    language: 'Language',
    followBrowserLanguage: 'Browser default',
    start: 'Start',
    reset: 'Reset',
    done: 'Done',
    loading: 'Loading pizza…',
    loadError: 'Pizza didn’t load.',
    retry: 'Retry',
    sauceRemaining: 'Marinara sauce remaining {n}%',
    outOfSauce: 'Out of marinara sauce',
    downloadFailed: 'Download failed. Try again.',
    downloadPng: 'Download PNG',
    shareDownloaded: 'Image downloaded. Attach it to your post.',
    shareOnX: 'Share on X',
    dragToRotate: 'Drag to rotate',
    followOnX: 'Follow on X',
    canvasDrawing: 'Pizza drawing canvas. Draw with marinara sauce.',
    canvasFinished: 'Finished pizza. Use arrow keys to rotate.',
  },
  'zh-CN': {
    language: '语言',
    followBrowserLanguage: '跟随浏览器',
    start: '开始',
    reset: '重置',
    done: '完成',
    loading: '披萨加载中…',
    loadError: '披萨加载失败。',
    retry: '重试',
    sauceRemaining: '意式番茄蘸酱剩余 {n}%',
    outOfSauce: '意式番茄蘸酱用完了',
    downloadFailed: '下载失败，请再试一次。',
    downloadPng: '下载 PNG',
    shareDownloaded: '图片已下载，可添加到帖子。',
    shareOnX: '分享到 X',
    dragToRotate: '拖动旋转',
    followOnX: '在 X 上关注',
    canvasDrawing: '披萨绘画画布。使用意式番茄蘸酱绘画。',
    canvasFinished: '完成的披萨。用方向键旋转。',
  },
  'zh-TW': {
    language: '語言',
    followBrowserLanguage: '跟隨瀏覽器',
    start: '開始',
    reset: '重置',
    done: '完成',
    loading: '披薩載入中…',
    loadError: '披薩載入失敗。',
    retry: '重試',
    sauceRemaining: '義式番茄沾醬剩餘 {n}%',
    outOfSauce: '義式番茄沾醬用完了',
    downloadFailed: '下載失敗，請再試一次。',
    downloadPng: '下載 PNG',
    shareDownloaded: '圖片已下載，可附加到貼文。',
    shareOnX: '分享到 X',
    dragToRotate: '拖曳旋轉',
    followOnX: '在 X 上追蹤',
    canvasDrawing: '披薩繪畫畫布。使用義式番茄沾醬繪畫。',
    canvasFinished: '完成的披薩。用方向鍵旋轉。',
  },
  ja: {
    language: '言語',
    followBrowserLanguage: 'ブラウザーの既定',
    start: 'スタート',
    reset: 'リセット',
    done: '完成',
    loading: 'ピザを読み込み中…',
    loadError: 'ピザを読み込めませんでした。',
    retry: '再試行',
    sauceRemaining: 'マリナーラソース残り {n}%',
    outOfSauce: 'マリナーラソースがなくなりました',
    downloadFailed: 'ダウンロードに失敗しました。もう一度お試しください。',
    downloadPng: 'PNGをダウンロード',
    shareDownloaded: '画像をダウンロードしました。投稿に添付できます。',
    shareOnX: 'Xでシェア',
    dragToRotate: 'ドラッグして回転',
    followOnX: 'Xでフォロー',
    canvasDrawing: 'マリナーラソースで描くピザのキャンバス',
    canvasFinished: '完成したピザ。矢印キーで回転できます。',
  },
  ko: {
    language: '언어',
    followBrowserLanguage: '브라우저 기본 언어',
    start: '시작',
    reset: '다시',
    done: '완료',
    loading: '피자를 불러오는 중…',
    loadError: '피자를 불러오지 못했습니다.',
    retry: '다시 시도',
    sauceRemaining: '마리나라 소스 남음 {n}%',
    outOfSauce: '마리나라 소스를 다 썼어요',
    downloadFailed: '다운로드에 실패했습니다. 다시 시도해 주세요.',
    downloadPng: 'PNG 다운로드',
    shareDownloaded: '이미지를 다운로드했어요. 게시물에 첨부할 수 있어요.',
    shareOnX: 'X에 공유',
    dragToRotate: '드래그해서 회전',
    followOnX: 'X에서 팔로우',
    canvasDrawing: '마리나라 소스로 그리는 피자 캔버스',
    canvasFinished: '완성된 피자. 방향키로 회전하세요.',
  },
} satisfies Record<Locale, Record<string, string>>;

export type MessageKey = keyof typeof messages.en;

const STORAGE_KEY = 'pizza-doodle-locale';

export const locale = ref<Locale>('en');
export const languagePreference = ref<LanguagePreference>('auto');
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
    const [language, ...tags] = item.toLowerCase().split('-');
    if (language === 'zh') {
      if (tags.includes('hans')) return 'zh-CN';
      return tags.some((tag) => ['hant', 'tw', 'hk', 'mo'].includes(tag)) ? 'zh-TW' : 'zh-CN';
    }
    if (language === 'ja' || language === 'ko' || language === 'en') return language;
  }
  return 'en';
}

function readPreference(): LanguagePreference {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && isLocale(saved)) return saved;
  } catch {
    /* Storage can be blocked. */
  }
  return 'auto';
}

function applyLanguagePreference(preference: LanguagePreference) {
  languagePreference.value = preference;
  locale.value = preference === 'auto' ? detectLocale() : preference;
  document.documentElement.lang = htmlLang(locale.value);
}

export function initLocale() {
  if (typeof window === 'undefined' || ready) return;
  ready = true;
  applyLanguagePreference(readPreference());
  window.addEventListener('languagechange', () => {
    if (languagePreference.value === 'auto') applyLanguagePreference('auto');
  });
  window.addEventListener('locale-change', (event: Event) => {
    const next = (event as CustomEvent<string>).detail;
    if (next === languagePreference.value || (next !== 'auto' && !isLocale(next))) return;
    applyLanguagePreference(next);
  });
}

export function setLocale(next: LanguagePreference) {
  initLocale();
  if (next === languagePreference.value) return;
  applyLanguagePreference(next);
  try {
    if (next === 'auto') localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, next);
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
