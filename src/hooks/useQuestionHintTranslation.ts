import { useEffect, useRef } from 'react';
import { translateText } from '@/lib/translationService';
import { getAutoTranslateEnabled } from '@/lib/autoTranslatePreference';

/** Hints can be added after translating the prompt; fill missing Arabic or English hint bidirectionally. */
export function useQuestionHintTranslation(
  question: any, setQuestion: (update: (previous: any) => any) => void,
  activeLanguage: 'ar' | 'en', translatingQuestion: boolean,
) {
  const id = question?.id;
  const hint = question?.hint;
  const hintEn = question?.hintEn;
  const previousContext = useRef<{ id: any; language: string; translating: boolean } | null>(null);
  useEffect(() => {
    const previous = previousContext.current;
    const enteringLang = !previous || previous.id !== id || previous.language !== activeLanguage
      || (previous.translating && !translatingQuestion);
    previousContext.current = { id, language: activeLanguage, translating: translatingQuestion };
    if (!getAutoTranslateEnabled() || !enteringLang || translatingQuestion) return;
    const visibleText = (html: string) => html.replace(/<[^>]*>/g, '').replace(/&[^;]+;/g, ' ');
    const arText = visibleText(hint || '').trim();
    const enText = visibleText(hintEn || '').trim();
    let cancelled = false;

    if (
      activeLanguage === 'ar'
      && hintEn
      && !/[\u0600-\u06ff]/.test(arText)
      && /[a-z]/i.test(enText)
      && (!arText || enText.toLowerCase().startsWith(arText.toLowerCase()))
    ) {
      void translateText(hintEn, 'en', 'ar').then(translated => {
        if (cancelled || !/[\u0600-\u06ff]/.test(visibleText(translated))) return;
        setQuestion(previousQ => previousQ?.id === id && previousQ.hintEn === hintEn && previousQ.hint === hint
          ? { ...previousQ, hint: translated } : previousQ);
      }).catch(error => console.error('Hint translation failed:', error));
    } else if (
      activeLanguage === 'en'
      && hint
      && /[\u0600-\u06ff]/.test(arText)
      && !/[a-z]/i.test(enText)
      && (!enText || arText.toLowerCase().startsWith(enText.toLowerCase()))
    ) {
      void translateText(hint, 'ar', 'en').then(translated => {
        if (cancelled || !/[a-z]/i.test(visibleText(translated))) return;
        setQuestion(previousQ => previousQ?.id === id && previousQ.hintEn === hintEn && previousQ.hint === hint
          ? { ...previousQ, hintEn: translated } : previousQ);
      }).catch(error => console.error('Hint translation failed:', error));
    }

    return () => { cancelled = true; };
  }, [id, hint, hintEn, activeLanguage, translatingQuestion, setQuestion]);
}
