// A new consent version requires an explicit choice after the provider disclosure.
export const AUTO_TRANSLATE_STORAGE_KEY = 'klevro_auto_translate_manual_v2';
export const AUTO_TRANSLATE_EVENT = 'klevro:auto-translate-change';

export function getAutoTranslateEnabled(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    const raw = window.localStorage.getItem(AUTO_TRANSLATE_STORAGE_KEY);
    return raw === 'true';
  } catch {
    return false;
  }
}

export function setAutoTranslateEnabled(enabled: boolean): void {
  const next = Boolean(enabled);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(AUTO_TRANSLATE_STORAGE_KEY, next ? 'true' : 'false');
    }
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent(AUTO_TRANSLATE_EVENT, { detail: next }));
    }
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}
