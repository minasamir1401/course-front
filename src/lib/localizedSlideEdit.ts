import { syncRichTextFormatting } from './bilingualRichText';
import { cleanVisibleText, hasArabicLetters, isEnglishOnlyText } from './slideLanguage';

/** Keep the edited source before automatic translation can reuse an older counterpart. */
export function localizedSlideEdit(
  ar: string,
  en: string,
  value: string,
  language: 'ar' | 'en',
  autoTranslate: boolean,
  richText = true,
): { ar: string; en: string } {
  if (autoTranslate && ((language === 'ar' && isEnglishOnlyText(value)) ||
    (language === 'en' && hasArabicLetters(value) && !/[a-zA-Z]/.test(cleanVisibleText(value))))) {
    return { ar: value, en: value };
  }
  if (language === 'en') {
    const mirror = !autoTranslate && (!ar || (!hasArabicLetters(ar) && ar === en));
    return { ar: mirror ? value : richText && hasArabicLetters(ar) ? syncRichTextFormatting(en, value, ar) : ar, en: value };
  }
  return { ar: value, en: richText && en ? syncRichTextFormatting(ar, value, en) : en };
}
