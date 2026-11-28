import { translateBatch } from './translationService';
import {
  autoTranslateLessonMetadata,
  autoTranslateQuestionsList,
  autoTranslateSlidesList,
  disambiguateTranslatedOptions,
  extractOptionTextValues,
  hasArabicVisibleText,
  hasMixedArabicHtmlBlocks,
  hasMixedEnglishHtmlBlocks,
  isArabicWithoutEnglish,
  isEmptyOptionsValue,
  isEnglishWithoutArabic,
  optionsHaveArabicText,
  optionsHaveEnglishText,
  optionsValuesEqual,
} from './excelAutoTranslate';
import { translateMetadataFields } from './questionMetadataTranslation';
import { escapeHtmlAttr, extractImageUrls, isSafeImageUrl } from './image-utils';
import {
  cleanVisibleText,
  hasArabicLetters,
  isDefaultSlideTitle,
  isEnglishOnlyText,
} from './slideLanguage';

const ARABIC_LETTER_RE = /[\u0621-\u064A\u0671-\u06D3]/;

const LATIN_LETTER_RE = /[A-Za-z]/;

function rescueMissingImages(sourceHtml: string, translatedHtml: string): string {
  const srcImgs = extractImageUrls(sourceHtml);
  if (!srcImgs.length || !translatedHtml) return translatedHtml;
  const missing = srcImgs.filter((url) => isSafeImageUrl(url) && !translatedHtml.includes(url));
  if (!missing.length) return translatedHtml;
  const tags = missing
    .map(
      (url) =>
        `<p><img loading="lazy" decoding="async" src="${escapeHtmlAttr(url)}" data-align="center" style="max-width: 100%; height: auto; border-radius: 12px; margin: 10px auto; display: block;" /></p>`,
    )
    .join('');
  return `${tags}\n${translatedHtml}`;
}

function tryParseJson(value: unknown): { parsed: any; wasJsonString: boolean } {
  if (typeof value !== 'string') return { parsed: value, wasJsonString: false };
  const trimmed = value.trim();
  if (!trimmed || (!trimmed.startsWith('[') && !trimmed.startsWith('{'))) {
    return { parsed: value, wasJsonString: false };
  }
  try {
    return { parsed: JSON.parse(trimmed), wasJsonString: true };
  } catch {
    return { parsed: value, wasJsonString: false };
  }
}

function collectStringsAny(value: unknown, out: Set<string>, excludeKeys = new Set(['id', 'type', 'label', 'videoUrl', 'image', 'imageUrl', 'iframeUrl', 'materialId', 'ggbBase64', 'perspective'])): void {
  if (typeof value === 'string') {
    if (value.trim()) out.add(value);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((v) => collectStringsAny(v, out, excludeKeys));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (excludeKeys.has(k)) continue;
      collectStringsAny(v, out, excludeKeys);
    }
  }
}

function mapStringsAny(value: unknown, dict: Map<string, string>, excludeKeys = new Set(['id', 'type', 'label', 'videoUrl', 'image', 'imageUrl', 'iframeUrl', 'materialId', 'ggbBase64', 'perspective'])): any {
  if (typeof value === 'string') {
    return dict.get(value) ?? value;
  }
  if (Array.isArray(value)) {
    return value.map((v) => mapStringsAny(v, dict, excludeKeys));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      if (excludeKeys.has(k)) {
        out[k] = v;
      } else {
        out[k] = mapStringsAny(v, dict, excludeKeys);
      }
    }
    return out;
  }
  return value;
}

function collectAnswerKeysAndValues(ans: unknown, out: Set<string>): void {
  if (typeof ans === 'string') {
    if (ans.trim() && !/^[A-F]$/i.test(ans.trim()) && !/^(true|false)$/i.test(ans.trim())) out.add(ans);
  } else if (Array.isArray(ans)) {
    ans.forEach((v) => collectAnswerKeysAndValues(v, out));
  } else if (ans && typeof ans === 'object') {
    for (const [k, v] of Object.entries(ans)) {
      if (k.trim()) out.add(k);
      collectAnswerKeysAndValues(v, out);
    }
  }
}

function mapAnswerWithDict(ans: unknown, dict: Map<string, string>, srcOptsArr?: string[], trOptsArr?: string[]): any {
  const norm = (v: unknown) => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  const findByOptIndex = (raw: string): string | undefined => {
    if (!srcOptsArr?.length || !trOptsArr?.length) return undefined;
    const idx = srcOptsArr.findIndex((o) => norm(o) === norm(raw));
    return idx >= 0 && trOptsArr[idx] ? trOptsArr[idx] : undefined;
  };
  if (typeof ans === 'string') {
    return findByOptIndex(ans) ?? dict.get(ans) ?? ans;
  }
  if (Array.isArray(ans)) {
    return ans.map((v) => (typeof v === 'string' ? (findByOptIndex(v) ?? dict.get(v) ?? v) : v));
  }
  if (ans && typeof ans === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(ans)) {
      const nextK = dict.get(k) ?? k;
      out[nextK] = typeof v === 'string' ? (dict.get(v) ?? v) : mapAnswerWithDict(v, dict);
    }
    return out;
  }
  return ans;
}

async function translateOptionsAndAnswersSingle(
  srcOptsVal: unknown,
  srcAnsVal: unknown,
  srcMultiAns: unknown[] | undefined,
  from: 'ar' | 'en',
  to: 'ar' | 'en',
  itemType = '',
): Promise<{
  options: any;
  correctAnswer: any;
  correctAnswers?: any[];
  changed: boolean;
}> {
  const { parsed: rawOpts, wasJsonString: optsWasJson } = tryParseJson(srcOptsVal);
  const { parsed: rawAns, wasJsonString: ansWasJson } = tryParseJson(srcAnsVal);
  const rewrapOpts = (v: any) => (optsWasJson ? JSON.stringify(v) : v);
  const rewrapAns = (v: any) => (ansWasJson ? JSON.stringify(v) : v);

  if (itemType.toUpperCase() === 'TRUE_FALSE') {
    const tfOpts = to === 'ar' ? ['صحيح', 'خطأ'] : ['True', 'False'];
    const ansLower = String(rawAns ?? '').trim().toLowerCase();
    const canonicalAns = ['true', 'صح', 'صحيح', 'صواب', '1'].includes(ansLower)
      ? 'True'
      : ['false', 'خطأ', 'خاطئ', 'غير صحيح', '0'].includes(ansLower)
        ? 'False'
        : rawAns;
    return {
      options: rewrapOpts(tfOpts),
      correctAnswer: canonicalAns,
      changed: true,
    };
  }

  // Array of string choices (MCQ / MULTI_SELECT)
  if (Array.isArray(rawOpts) && rawOpts.every((v) => typeof v === 'string')) {
    const nonEmptyCount = rawOpts.filter((o) => cleanVisibleText(o).length > 0).length;
    if (nonEmptyCount === 0) {
      return { options: srcOptsVal, correctAnswer: srcAnsVal, correctAnswers: srcMultiAns, changed: false };
    }
    const translatedRaw = await translateBatch(rawOpts, from, to);
    const trOpts = disambiguateTranslatedOptions(rawOpts, translatedRaw);
    const changed = trOpts.some((val, i) => {
      if (val === rawOpts[i]) return false;
      const clean = cleanVisibleText(val);
      return to === 'ar'
        ? (ARABIC_LETTER_RE.test(clean) || !isEnglishOnlyText(val))
        : (LATIN_LETTER_RE.test(clean) || !hasArabicLetters(val));
    });

    const dict = new Map<string, string>();
    rawOpts.forEach((o, i) => {
      if (o && trOpts[i]) dict.set(o, trOpts[i]);
    });

    const nextCorrectAnswer = Array.isArray(rawAns)
      ? rewrapAns(mapAnswerWithDict(rawAns, dict, rawOpts, trOpts))
      : typeof rawAns === 'string' && rawAns.trim()
        ? mapAnswerWithDict(rawAns, dict, rawOpts, trOpts)
        : rawAns;

    const nextCorrectAnswers = Array.isArray(srcMultiAns)
      ? srcMultiAns.map((a) => mapAnswerWithDict(String(a ?? ''), dict, rawOpts, trOpts))
      : undefined;

    return {
      options: rewrapOpts(trOpts),
      correctAnswer: nextCorrectAnswer,
      correctAnswers: nextCorrectAnswers,
      changed,
    };
  }

  // Interactive object/array structures (MATCHING, GROUP_SORTING, DRAG_DROP_FILL, FLASH_CARD, etc.)
  const uniqueStrings = new Set<string>();
  collectStringsAny(rawOpts, uniqueStrings);
  collectAnswerKeysAndValues(rawAns, uniqueStrings);
  if (Array.isArray(srcMultiAns)) {
    srcMultiAns.forEach((v) => collectAnswerKeysAndValues(v, uniqueStrings));
  }

  const stringList = Array.from(uniqueStrings);
  if (stringList.length === 0) {
    return { options: srcOptsVal, correctAnswer: srcAnsVal, correctAnswers: srcMultiAns, changed: false };
  }

  const translatedList = await translateBatch(stringList, from, to);
  const dict = new Map<string, string>();
  let anyChanged = false;
  stringList.forEach((orig, idx) => {
    const out = translatedList[idx] ?? orig;
    dict.set(orig, out);
    if (out !== orig) anyChanged = true;
  });

  const nextOpts = mapStringsAny(rawOpts, dict);
  const nextAns = mapAnswerWithDict(rawAns, dict);
  const nextMulti = Array.isArray(srcMultiAns) ? srcMultiAns.map((v) => mapAnswerWithDict(v, dict)) : undefined;

  return {
    options: rewrapOpts(nextOpts),
    correctAnswer: rewrapAns(nextAns),
    correctAnswers: nextMulti,
    changed: anyChanged,
  };
}

function didTranslationSucceed(source: string, translated: string, to: 'ar' | 'en'): boolean {
  if (!source || !cleanVisibleText(source)) return false;
  if (!translated || !translated.trim()) return false;
  if (translated !== source) {
    return to === 'ar'
      ? (hasArabicLetters(translated) || !isEnglishOnlyText(translated))
      : (LATIN_LETTER_RE.test(cleanVisibleText(translated)) || !hasArabicLetters(translated));
  }
  return to === 'ar'
    ? hasArabicLetters(translated)
    : (LATIN_LETTER_RE.test(cleanVisibleText(translated)) && !hasArabicLetters(translated));
}

function optionsNeedTranslationToArabic(item: any): boolean {
  if (!item || typeof item !== 'object') return false;
  if (optionsHaveArabicText(item.options)) return false;
  return optionsHaveEnglishText(item.options) || optionsHaveEnglishText(item.optionsEn);
}

function optionsNeedTranslationToEnglish(item: any): boolean {
  if (!item || typeof item !== 'object') return false;
  if (!optionsHaveArabicText(item.options)) return false;
  if (isEmptyOptionsValue(item.optionsEn)) return true;
  if (optionsValuesEqual(item.optionsEn, item.options)) return true;
  return optionsHaveArabicText(item.optionsEn) && !optionsHaveEnglishText(item.optionsEn);
}

function hasTextNeedToEnglish(arVal: unknown, enVal: unknown, kind: 'content' | 'metadata' = 'content'): boolean {
  if (hasMixedArabicHtmlBlocks(enVal, kind)) return true;
  const arHas = hasArabicVisibleText(arVal);
  if (arHas) {
    const enStr = String(enVal ?? '').trim();
    const arStr = String(arVal ?? '').trim();
    if (!enStr) return true;
    if (enStr === arStr) return true;
    if (isArabicWithoutEnglish(enVal, kind)) return true;
    return false;
  }
  return !String(arVal ?? '').trim() && isArabicWithoutEnglish(enVal, kind);
}

export function slideNeedsArabicTranslation(slide: any): boolean {
  if (!slide || typeof slide !== 'object') return false;
  const arBody = slide.content || slide.text || '';
  const enBody = slide.contentEn || slide.textEn || '';
  const arTitle = isDefaultSlideTitle(slide.title) ? '' : (slide.title || '');
  const enTitle = isDefaultSlideTitle(slide.titleEn) ? '' : (slide.titleEn || '');

  if (isEnglishWithoutArabic(arBody) || hasMixedEnglishHtmlBlocks(arBody)) return true;
  if (!hasArabicVisibleText(arBody) && isEnglishWithoutArabic(enBody)) return true;
  if (isEnglishWithoutArabic(arTitle) || (!hasArabicVisibleText(arTitle) && isEnglishWithoutArabic(enTitle))) return true;

  for (const field of ['hint', 'explanation', 'tip', 'keyInsight']) {
    const arVal = slide[field] || '';
    const enVal = slide[`${field}En`] || '';
    if (isEnglishWithoutArabic(arVal) || hasMixedEnglishHtmlBlocks(arVal)) return true;
    if (!hasArabicVisibleText(arVal) && isEnglishWithoutArabic(enVal)) return true;
  }

  if (Array.isArray(slide.sections)) {
    for (const sec of slide.sections) {
      const arSec = sec?.content ?? sec?.text ?? '';
      const enSec = sec?.contentEn ?? sec?.textEn ?? '';
      if (isEnglishWithoutArabic(arSec) || hasMixedEnglishHtmlBlocks(arSec)) return true;
      if (!hasArabicVisibleText(arSec) && isEnglishWithoutArabic(enSec)) return true;
    }
  }

  const label = String(slide.label || slide.type || '').toUpperCase();
  if (slide.type === 'QUESTION' && label !== 'TRUE_FALSE') {
    if (optionsNeedTranslationToArabic(slide)) {
      return true;
    }
  }

  for (const mf of ['domain', 'standard', 'indicator', 'learningOutcome', 'skill']) {
    const arMeta = slide[mf] || '';
    const enMeta = slide[`${mf}En`] || '';
    if (isEnglishWithoutArabic(arMeta, 'metadata')) return true;
    if (!hasArabicVisibleText(arMeta) && isEnglishWithoutArabic(enMeta, 'metadata')) return true;
  }

  return false;
}

export function slideNeedsEnglishTranslation(slide: any): boolean {
  if (!slide || typeof slide !== 'object') return false;
  const arBody = slide.content || slide.text || '';
  const enBody = slide.contentEn || slide.textEn || '';
  const arTitle = isDefaultSlideTitle(slide.title) ? '' : (slide.title || '');
  const enTitle = isDefaultSlideTitle(slide.titleEn) ? '' : (slide.titleEn || '');

  if (hasTextNeedToEnglish(arBody, enBody)) return true;
  if (hasTextNeedToEnglish(arTitle, enTitle)) return true;

  for (const field of ['hint', 'explanation', 'tip', 'keyInsight']) {
    if (hasTextNeedToEnglish(slide[field], slide[`${field}En`])) return true;
  }

  if (Array.isArray(slide.sections)) {
    for (const sec of slide.sections) {
      if (hasTextNeedToEnglish(sec?.content ?? sec?.text, sec?.contentEn ?? sec?.textEn)) return true;
    }
  }

  const label = String(slide.label || slide.type || '').toUpperCase();
  if (slide.type === 'QUESTION' && label !== 'TRUE_FALSE') {
    if (optionsNeedTranslationToEnglish(slide)) return true;
  }

  for (const mf of ['domain', 'standard', 'indicator', 'learningOutcome', 'skill']) {
    if (hasTextNeedToEnglish(slide[mf], slide[`${mf}En`], 'metadata')) return true;
  }

  return false;
}

export function slideNeedsAutoTranslation(slide: any): boolean {
  return slideNeedsArabicTranslation(slide) || slideNeedsEnglishTranslation(slide);
}

export function questionNeedsArabicTranslation(q: any): boolean {
  if (!q || typeof q !== 'object') return false;
  const arText = q.text || '';
  const enText = q.textEn || '';
  if (isEnglishWithoutArabic(arText) || hasMixedEnglishHtmlBlocks(arText)) return true;
  if (!hasArabicVisibleText(arText) && isEnglishWithoutArabic(enText)) return true;

  for (const field of ['hint', 'explanation', 'tip', 'keyInsight']) {
    const arVal = q[field] || '';
    const enVal = q[`${field}En`] || '';
    if (isEnglishWithoutArabic(arVal) || hasMixedEnglishHtmlBlocks(arVal)) return true;
    if (!hasArabicVisibleText(arVal) && isEnglishWithoutArabic(enVal)) return true;
  }

  if (Array.isArray(q.sections)) {
    for (const sec of q.sections) {
      const arSec = sec?.content ?? sec?.text ?? '';
      const enSec = sec?.contentEn ?? sec?.textEn ?? '';
      if (isEnglishWithoutArabic(arSec) || hasMixedEnglishHtmlBlocks(arSec)) return true;
      if (!hasArabicVisibleText(arSec) && isEnglishWithoutArabic(enSec)) return true;
    }
  }

  const qType = String(q.type || q.label || '').toUpperCase();
  if (qType !== 'TRUE_FALSE' && qType !== 'TEXT') {
    if (optionsNeedTranslationToArabic(q)) {
      return true;
    }
  }

  return false;
}

export function questionNeedsEnglishTranslation(q: any): boolean {
  if (!q || typeof q !== 'object') return false;
  if (hasTextNeedToEnglish(q.text || '', q.textEn || '')) return true;

  for (const field of ['hint', 'explanation', 'tip', 'keyInsight']) {
    if (hasTextNeedToEnglish(q[field], q[`${field}En`])) return true;
  }

  if (Array.isArray(q.sections)) {
    for (const sec of q.sections) {
      if (hasTextNeedToEnglish(sec?.content ?? sec?.text, sec?.contentEn ?? sec?.textEn)) return true;
    }
  }

  const qType = String(q.type || q.label || '').toUpperCase();
  if (qType !== 'TRUE_FALSE' && qType !== 'TEXT') {
    if (optionsNeedTranslationToEnglish(q)) return true;
  }

  for (const mf of ['course', 'section', 'domain', 'standard', 'learningOutcome', 'indicator', 'skill', 'subskill', 'microSkill', 'errorPattern']) {
    if (hasTextNeedToEnglish(q[mf], q[`${mf}En`], 'metadata')) return true;
  }

  return false;
}

export function questionNeedsAutoTranslation(q: any): boolean {
  return questionNeedsArabicTranslation(q) || questionNeedsEnglishTranslation(q);
}

export function activityNeedsArabicTranslation(activity: any): boolean {
  if (!activity || typeof activity !== 'object') return false;
  const pairs: [string, string, 'content' | 'metadata'][] = [
    ['title', 'titleEn', 'content'],
    ['questionText', 'questionTextEn', 'content'],
    ['explanation', 'explanationEn', 'content'],
    ['hint', 'hintEn', 'content'],
    ['tip', 'tipEn', 'content'],
    ['keyInsight', 'keyInsightEn', 'content'],
    ['standard', 'standardEn', 'metadata'],
    ['indicator', 'indicatorEn', 'metadata'],
    ['learningOutcome', 'learningOutcomeEn', 'metadata'],
    ['skill', 'skillEn', 'metadata'],
  ];
  for (const [arKey, enKey, kind] of pairs) {
    const arVal = activity[arKey] || '';
    const enVal = activity[enKey] || '';
    if (isEnglishWithoutArabic(arVal, kind) || (kind === 'content' && hasMixedEnglishHtmlBlocks(arVal))) return true;
    if (!hasArabicVisibleText(arVal) && isEnglishWithoutArabic(enVal, kind)) return true;
  }
  const type = String(activity.type || '').toUpperCase();
  if (type !== 'TRUE_FALSE') {
    if (optionsNeedTranslationToArabic(activity)) {
      return true;
    }
  }
  return false;
}

export function activityNeedsEnglishTranslation(activity: any): boolean {
  if (!activity || typeof activity !== 'object') return false;
  const pairs: [string, string, 'content' | 'metadata'][] = [
    ['title', 'titleEn', 'content'],
    ['questionText', 'questionTextEn', 'content'],
    ['explanation', 'explanationEn', 'content'],
    ['hint', 'hintEn', 'content'],
    ['tip', 'tipEn', 'content'],
    ['keyInsight', 'keyInsightEn', 'content'],
    ['standard', 'standardEn', 'metadata'],
    ['indicator', 'indicatorEn', 'metadata'],
    ['learningOutcome', 'learningOutcomeEn', 'metadata'],
    ['skill', 'skillEn', 'metadata'],
  ];
  for (const [arKey, enKey, kind] of pairs) {
    if (hasTextNeedToEnglish(activity[arKey], activity[enKey], kind)) return true;
  }
  const type = String(activity.type || '').toUpperCase();
  if (type !== 'TRUE_FALSE') {
    if (optionsNeedTranslationToEnglish(activity)) return true;
  }
  return false;
}

export function activityNeedsAutoTranslation(activity: any): boolean {
  return activityNeedsArabicTranslation(activity) || activityNeedsEnglishTranslation(activity);
}

export function lessonNeedsArabicTranslation(lesson: any): boolean {
  if (!lesson || typeof lesson !== 'object') return false;
  const metaPairs: [string, string, 'content' | 'metadata'][] = [
    ['domain', 'domainEn', 'metadata'],
    ['standards', 'standardsEn', 'metadata'],
    ['indicators', 'indicatorsEn', 'metadata'],
    ['learningOutcomes', 'learningOutcomesEn', 'metadata'],
  ];
  for (const [arKey, enKey, kind] of metaPairs) {
    const arVal = lesson[arKey] || '';
    const enVal = lesson[enKey] || '';
    if (!hasArabicVisibleText(arVal) && isEnglishWithoutArabic(enVal, kind)) return true;
    if (isEnglishWithoutArabic(arVal, kind)) return true;
  }
  if (Array.isArray(lesson.slides) && lesson.slides.some(slideNeedsArabicTranslation)) return true;
  if (Array.isArray(lesson.questions) && lesson.questions.some(questionNeedsArabicTranslation)) return true;
  if (Array.isArray(lesson.assignments) && lesson.assignments.some(questionNeedsArabicTranslation)) return true;
  return false;
}

export function lessonNeedsEnglishTranslation(lesson: any): boolean {
  if (!lesson || typeof lesson !== 'object') return false;
  const metaPairs: [string, string, 'content' | 'metadata'][] = [
    ['domain', 'domainEn', 'metadata'],
    ['standards', 'standardsEn', 'metadata'],
    ['indicators', 'indicatorsEn', 'metadata'],
    ['learningOutcomes', 'learningOutcomesEn', 'metadata'],
  ];
  for (const [arKey, enKey, kind] of metaPairs) {
    if (hasTextNeedToEnglish(lesson[arKey], lesson[enKey], kind)) return true;
  }
  if (Array.isArray(lesson.slides) && lesson.slides.some(slideNeedsEnglishTranslation)) return true;
  if (Array.isArray(lesson.questions) && lesson.questions.some(questionNeedsEnglishTranslation)) return true;
  if (Array.isArray(lesson.assignments) && lesson.assignments.some(questionNeedsEnglishTranslation)) return true;
  return false;
}

export function lessonNeedsAutoTranslation(lesson: any): boolean {
  return lessonNeedsArabicTranslation(lesson) || lessonNeedsEnglishTranslation(lesson);
}

export async function autoTranslateLessonDraftForSave<T extends Record<string, any>>(lesson: T): Promise<T> {
  if (!lesson || typeof lesson !== 'object' || !lessonNeedsAutoTranslation(lesson)) return lesson;

  const sanitizeForSlides = (slides: any[]) =>
    slides.map((slide) => {
      if (!slide || typeof slide !== 'object') return slide;
      const nextSlide = { ...slide };
      // Do not allow default placeholder title to block translating real body language into the other language.
      if (isDefaultSlideTitle(nextSlide.title) && !hasArabicLetters(nextSlide.content || nextSlide.text || '') && isEnglishOnlyText(nextSlide.contentEn || nextSlide.textEn || nextSlide.content || nextSlide.text || '')) {
        nextSlide.title = '';
      }
      if (isDefaultSlideTitle(nextSlide.titleEn) && hasArabicLetters(nextSlide.content || nextSlide.text || '') && !hasArabicLetters(nextSlide.contentEn || nextSlide.textEn || '') && !isDefaultSlideTitle(nextSlide.title)) {
        nextSlide.titleEn = '';
      }
      return nextSlide;
    });

  const [slides, questions, assignments, translatedMeta] = await Promise.all([
    Array.isArray(lesson.slides) && lesson.slides.some(slideNeedsAutoTranslation)
      ? autoTranslateSlidesList(sanitizeForSlides(lesson.slides))
      : Promise.resolve(lesson.slides),
    Array.isArray(lesson.questions) && lesson.questions.some(questionNeedsAutoTranslation)
      ? autoTranslateQuestionsList(lesson.questions)
      : Promise.resolve(lesson.questions),
    Array.isArray(lesson.assignments) && lesson.assignments.some(questionNeedsAutoTranslation)
      ? autoTranslateQuestionsList(lesson.assignments)
      : Promise.resolve(lesson.assignments),
    autoTranslateLessonMetadata({
      domain: lesson.domain,
      domainEn: lesson.domainEn,
      standards: lesson.standards,
      standardsEn: lesson.standardsEn,
      indicators: lesson.indicators,
      indicatorsEn: lesson.indicatorsEn,
      learningOutcomes: lesson.learningOutcomes,
      learningOutcomesEn: lesson.learningOutcomesEn,
    }),
  ]);

  return {
    ...lesson,
    ...(translatedMeta.domain !== undefined ? { domain: translatedMeta.domain } : {}),
    ...(translatedMeta.domainEn !== undefined ? { domainEn: translatedMeta.domainEn } : {}),
    ...(translatedMeta.standards !== undefined ? { standards: translatedMeta.standards } : {}),
    ...(translatedMeta.standardsEn !== undefined ? { standardsEn: translatedMeta.standardsEn } : {}),
    ...(translatedMeta.indicators !== undefined ? { indicators: translatedMeta.indicators } : {}),
    ...(translatedMeta.indicatorsEn !== undefined ? { indicatorsEn: translatedMeta.indicatorsEn } : {}),
    ...(translatedMeta.learningOutcomes !== undefined ? { learningOutcomes: translatedMeta.learningOutcomes } : {}),
    ...(translatedMeta.learningOutcomesEn !== undefined ? { learningOutcomesEn: translatedMeta.learningOutcomesEn } : {}),
    slides,
    questions,
    assignments,
  } as T;
}

export async function translateSingleSlideItem(
  block: any,
  activeLang: 'ar' | 'en',
): Promise<{ updated: any; targetLang: 'ar' | 'en'; changed: boolean; hasTranslatableSource: boolean }> {
  if (!block) return { updated: block, targetLang: activeLang, changed: false, hasTranslatableSource: false };

  // Smart direction recovery: handle English typed in Arabic tab (EN->AR) and Arabic typed in English tab (AR->EN).
  const bodyAr = block.content || block.text || '';
  const bodyEn = block.contentEn || block.textEn || '';
  const nonDefaultTitle = isDefaultSlideTitle(block.title) ? '' : (block.title || '');
  const nonDefaultTitleEn = isDefaultSlideTitle(block.titleEn) ? '' : (block.titleEn || '');
  const isActuallyEnglishInArTab =
    activeLang === 'ar'
    && !hasArabicLetters(bodyAr)
    && !hasArabicLetters(nonDefaultTitle)
    && (isEnglishOnlyText(bodyAr) || isEnglishOnlyText(bodyEn) || isEnglishOnlyText(nonDefaultTitle) || optionsHaveEnglishText(block.options));
  const sectionsList = Array.isArray(block.sections) ? block.sections : [];
  const hasAnyEnInEnFields =
    LATIN_LETTER_RE.test(cleanVisibleText(bodyEn))
    || LATIN_LETTER_RE.test(cleanVisibleText(nonDefaultTitleEn))
    || ['hint', 'explanation', 'tip', 'keyInsight'].some((f) => LATIN_LETTER_RE.test(cleanVisibleText(block[`${f}En`])))
    || sectionsList.some((sec: any) => LATIN_LETTER_RE.test(cleanVisibleText(sec?.contentEn || sec?.textEn)))
    || optionsHaveEnglishText(block.optionsEn);
  const isActuallyArabicInEnTab =
    activeLang === 'en'
    && (
      hasArabicLetters(bodyEn)
      || hasArabicLetters(nonDefaultTitleEn)
      || (!hasAnyEnInEnFields && (hasArabicLetters(bodyAr) || hasArabicLetters(nonDefaultTitle) || optionsHaveArabicText(block.options)))
    );

  const from: 'ar' | 'en' = isActuallyEnglishInArTab ? 'en' : (isActuallyArabicInEnTab ? 'ar' : activeLang);
  const to: 'ar' | 'en' = from === 'ar' ? 'en' : 'ar';

  const srcTitle = from === 'ar'
    ? (nonDefaultTitle || (hasArabicLetters(nonDefaultTitleEn) ? nonDefaultTitleEn : ''))
    : (nonDefaultTitleEn || (isEnglishOnlyText(nonDefaultTitle) ? nonDefaultTitle : ''));
  const srcContent = from === 'ar'
    ? (bodyAr || (hasArabicLetters(bodyEn) ? bodyEn : ''))
    : (bodyEn || (isEnglishOnlyText(bodyAr) ? bodyAr : ''));

  const extraFields = ['hint', 'explanation', 'tip', 'keyInsight'] as const;
  const srcExtras = extraFields.map((f) =>
    from === 'ar'
      ? (block[f] || (hasArabicLetters(block[`${f}En`]) ? block[`${f}En`] : ''))
      : (block[`${f}En`] || (isEnglishOnlyText(block[f]) ? block[f] : '')),
  );

  const srcSections: string[] = sectionsList.map((sec: any) => {
    const arS = String(sec?.content || sec?.text || '');
    const enS = String(sec?.contentEn || sec?.textEn || '');
    return from === 'ar'
      ? (arS || (hasArabicLetters(enS) ? enS : ''))
      : (enS || (isEnglishOnlyText(arS) ? arS : ''));
  });

  const baseTexts = [srcTitle, srcContent, ...srcExtras, ...srcSections];
  const hasAnyBaseSource = baseTexts.some((t) => cleanVisibleText(t).length > 0);
  const srcOpts = from === 'ar'
    ? (!isEmptyOptionsValue(block.options) ? block.options : block.optionsEn)
    : (!isEmptyOptionsValue(block.optionsEn) ? block.optionsEn : block.options);
  const srcAns = from === 'ar'
    ? (block.correctAnswer !== undefined && block.correctAnswer !== null && block.correctAnswer !== '' ? block.correctAnswer : block.correctAnswerEn)
    : (block.correctAnswerEn !== undefined && block.correctAnswerEn !== null && block.correctAnswerEn !== '' ? block.correctAnswerEn : block.correctAnswer);
  const srcMulti = from === 'ar'
    ? (Array.isArray(block.correctAnswers) && block.correctAnswers.length > 0 ? block.correctAnswers : block.correctAnswersEn)
    : (Array.isArray(block.correctAnswersEn) && block.correctAnswersEn.length > 0 ? block.correctAnswersEn : block.correctAnswers);

  const skipOptsTranslation =
    block.type !== 'QUESTION'
    || (to === 'ar' && optionsHaveArabicText(block.options))
    || (to === 'en' && !optionsNeedTranslationToEnglish(block));
  const hasOptionsSource = !skipOptsTranslation && extractOptionTextValues(srcOpts).some((v) => cleanVisibleText(v).length > 0);
  if (!hasAnyBaseSource && !hasOptionsSource) {
    return { updated: block, targetLang: to, changed: false, hasTranslatableSource: false };
  }

  const [baseTranslations, optsResult, metaPatch] = await Promise.all([
    hasAnyBaseSource ? translateBatch(baseTexts, from, to) : Promise.resolve(baseTexts),
    !skipOptsTranslation
      ? translateOptionsAndAnswersSingle(srcOpts, srcAns, srcMulti, from, to, String(block.label || block.type || ''))
      : Promise.resolve({ options: to === 'en' ? block.optionsEn : block.options, correctAnswer: to === 'en' ? block.correctAnswerEn : block.correctAnswer, correctAnswers: to === 'en' ? block.correctAnswersEn : block.correctAnswers, changed: false }),
    translateMetadataFields(block, to).catch(() => ({} as Record<string, string>)),
  ]);

  let cursor = 0;
  const trTitle = baseTranslations[cursor++] || '';
  const trContent = rescueMissingImages(srcContent, baseTranslations[cursor++] || '');
  const trExtras = extraFields.map((_, idx) => rescueMissingImages(srcExtras[idx] || '', baseTranslations[cursor++] || ''));
  const trSections = srcSections.map((srcSec, idx) => rescueMissingImages(srcSec, baseTranslations[cursor + idx] || ''));

  let anyChanged = optsResult.changed || Object.keys(metaPatch).length > 0;
  if (didTranslationSucceed(srcTitle, trTitle, to)) anyChanged = true;
  if (didTranslationSucceed(srcContent, trContent, to)) anyChanged = true;
  srcExtras.forEach((s, i) => { if (didTranslationSucceed(s, trExtras[i], to)) anyChanged = true; });
  srcSections.forEach((s, i) => { if (didTranslationSucceed(s, trSections[i], to)) anyChanged = true; });

  const updated: any = { ...block, ...metaPatch };

  if (to === 'en') {
    if (!hasArabicLetters(updated.title || '') && srcTitle && hasArabicLetters(srcTitle)) updated.title = srcTitle;
    if (!hasArabicLetters(updated.content || updated.text || '') && srcContent && hasArabicLetters(srcContent)) {
      updated.content = srcContent;
      updated.text = srcContent;
    }
    if (trTitle) updated.titleEn = trTitle;
    if (trContent) {
      updated.contentEn = trContent;
      updated.textEn = trContent;
    }
    extraFields.forEach((f, i) => {
      if (!hasArabicLetters(updated[f] || '') && srcExtras[i] && hasArabicLetters(srcExtras[i])) updated[f] = srcExtras[i];
      if (trExtras[i]) updated[`${f}En`] = trExtras[i];
    });
    if (block.type === 'QUESTION' && !skipOptsTranslation) {
      updated.optionsEn = optsResult.options;
      if (optsResult.correctAnswer !== undefined) updated.correctAnswerEn = optsResult.correctAnswer;
      if (optsResult.correctAnswers !== undefined) updated.correctAnswersEn = optsResult.correctAnswers;
    }
    if (sectionsList.length > 0) {
      updated.sections = sectionsList.map((sec: any, i: number) => ({
        ...sec,
        content: (!hasArabicLetters(sec.content || sec.text || '') && srcSections[i] && hasArabicLetters(srcSections[i])) ? srcSections[i] : (sec.content ?? sec.text ?? ''),
        contentEn: trSections[i] || sec.contentEn || sec.content || '',
      }));
    }
  } else {
    if (!updated.titleEn && srcTitle) updated.titleEn = srcTitle;
    if (!updated.contentEn && srcContent) {
      updated.contentEn = srcContent;
      updated.textEn = srcContent;
    }
    extraFields.forEach((f, i) => {
      if (!updated[`${f}En`] && srcExtras[i]) updated[`${f}En`] = srcExtras[i];
    });
    if (trTitle) updated.title = trTitle;
    if (trContent) {
      updated.content = trContent;
      updated.text = trContent;
    }
    extraFields.forEach((f, i) => { if (trExtras[i]) updated[f] = trExtras[i]; });

    if (block.type === 'QUESTION' && !skipOptsTranslation) {
      if (!updated.optionsEn || (Array.isArray(updated.optionsEn) && updated.optionsEn.length === 0)) {
        updated.optionsEn = srcOpts;
      }
      if ((updated.correctAnswerEn === undefined || updated.correctAnswerEn === null || updated.correctAnswerEn === '') && srcAns !== undefined) {
        updated.correctAnswerEn = srcAns;
      }
      if ((!updated.correctAnswersEn || updated.correctAnswersEn.length === 0) && Array.isArray(srcMulti) && srcMulti.length > 0) {
        updated.correctAnswersEn = srcMulti;
      }
      updated.options = optsResult.options;
      if (optsResult.correctAnswer !== undefined) updated.correctAnswer = optsResult.correctAnswer;
      if (optsResult.correctAnswers !== undefined) updated.correctAnswers = optsResult.correctAnswers;
    }

    if (sectionsList.length > 0) {
      updated.sections = sectionsList.map((sec: any, i: number) => ({
        ...sec,
        content: trSections[i] || sec.content || '',
        contentEn: sec.contentEn || srcSections[i] || '',
      }));
    }
  }

  return { updated, targetLang: to, changed: anyChanged, hasTranslatableSource: true };
}

export async function translateSingleQuestionItem(
  question: any,
  activeLang: 'ar' | 'en',
): Promise<{ updated: any; targetLang: 'ar' | 'en'; changed: boolean; hasTranslatableSource: boolean }> {
  if (!question) return { updated: question, targetLang: activeLang, changed: false, hasTranslatableSource: false };

  const textAr = question.text || '';
  const textEn = question.textEn || '';
  const isActuallyEnglishInArTab =
    activeLang === 'ar'
    && !hasArabicLetters(textAr)
    && (isEnglishOnlyText(textAr) || isEnglishOnlyText(textEn) || optionsHaveEnglishText(question.options));
  const sectionsList = Array.isArray(question.sections) ? question.sections : [];
  const hasAnyEnInEnFields =
    LATIN_LETTER_RE.test(cleanVisibleText(textEn))
    || ['explanation', 'hint', 'tip', 'keyInsight'].some((f) => LATIN_LETTER_RE.test(cleanVisibleText(question[`${f}En`])))
    || sectionsList.some((sec: any) => LATIN_LETTER_RE.test(cleanVisibleText(sec?.contentEn || sec?.textEn)))
    || optionsHaveEnglishText(question.optionsEn);
  const isActuallyArabicInEnTab =
    activeLang === 'en'
    && (
      hasArabicLetters(textEn)
      || (!hasAnyEnInEnFields && (hasArabicLetters(textAr) || optionsHaveArabicText(question.options)))
    );

  const from: 'ar' | 'en' = isActuallyEnglishInArTab ? 'en' : (isActuallyArabicInEnTab ? 'ar' : activeLang);
  const to: 'ar' | 'en' = from === 'ar' ? 'en' : 'ar';

  const srcText = from === 'ar'
    ? (textAr || (hasArabicLetters(textEn) ? textEn : ''))
    : (textEn || (isEnglishOnlyText(textAr) ? textAr : ''));
  const extraFields = ['explanation', 'hint', 'tip', 'keyInsight'] as const;
  const srcExtras = extraFields.map((f) =>
    from === 'ar'
      ? (question[f] || (hasArabicLetters(question[`${f}En`]) ? question[`${f}En`] : ''))
      : (question[`${f}En`] || (isEnglishOnlyText(question[f]) ? question[f] : '')),
  );
  const srcSections: string[] = sectionsList.map((sec: any) => {
    const arS = String(sec?.content || sec?.text || '');
    const enS = String(sec?.contentEn || sec?.textEn || '');
    return from === 'ar'
      ? (arS || (hasArabicLetters(enS) ? enS : ''))
      : (enS || (isEnglishOnlyText(arS) ? arS : ''));
  });

  const baseTexts = [srcText, ...srcExtras, ...srcSections];
  const hasAnyBaseSource = baseTexts.some((t) => cleanVisibleText(t).length > 0);
  const srcOpts = from === 'ar'
    ? (!isEmptyOptionsValue(question.options) ? question.options : question.optionsEn)
    : (!isEmptyOptionsValue(question.optionsEn) ? question.optionsEn : question.options);
  const srcAns = from === 'ar'
    ? (question.correctAnswer !== undefined && question.correctAnswer !== null && question.correctAnswer !== '' ? question.correctAnswer : question.correctAnswerEn)
    : (question.correctAnswerEn !== undefined && question.correctAnswerEn !== null && question.correctAnswerEn !== '' ? question.correctAnswerEn : question.correctAnswer);
  const srcMulti = from === 'ar'
    ? (Array.isArray(question.correctAnswers) && question.correctAnswers.length > 0 ? question.correctAnswers : question.correctAnswersEn)
    : (Array.isArray(question.correctAnswersEn) && question.correctAnswersEn.length > 0 ? question.correctAnswersEn : question.correctAnswers);
  const skipOptsTranslation =
    question.type === 'TEXT'
    || (to === 'ar' && optionsHaveArabicText(question.options))
    || (to === 'en' && !optionsNeedTranslationToEnglish(question));
  const hasOptionsSource = !skipOptsTranslation && extractOptionTextValues(srcOpts).some((v) => cleanVisibleText(v).length > 0);

  if (!hasAnyBaseSource && !hasOptionsSource) {
    return { updated: question, targetLang: to, changed: false, hasTranslatableSource: false };
  }

  const [baseTranslations, optsResult, metaPatch] = await Promise.all([
    hasAnyBaseSource ? translateBatch(baseTexts, from, to) : Promise.resolve(baseTexts),
    !skipOptsTranslation
      ? translateOptionsAndAnswersSingle(srcOpts, srcAns, srcMulti, from, to, String(question.type || question.label || ''))
      : Promise.resolve({ options: to === 'en' ? question.optionsEn : question.options, correctAnswer: to === 'en' ? question.correctAnswerEn : question.correctAnswer, correctAnswers: to === 'en' ? question.correctAnswersEn : question.correctAnswers, changed: false }),
    translateMetadataFields(question, to).catch(() => ({} as Record<string, string>)),
  ]);

  let cursor = 0;
  const trText = rescueMissingImages(srcText, baseTranslations[cursor++] || '');
  const trExtras = extraFields.map((_, idx) => rescueMissingImages(srcExtras[idx], baseTranslations[cursor++] || ''));
  const trSections = srcSections.map((s, idx) => rescueMissingImages(s, baseTranslations[cursor + idx] || ''));

  let anyChanged = optsResult.changed || Object.keys(metaPatch).length > 0;
  if (didTranslationSucceed(srcText, trText, to)) anyChanged = true;
  srcExtras.forEach((s, i) => { if (didTranslationSucceed(s, trExtras[i], to)) anyChanged = true; });
  srcSections.forEach((s, i) => { if (didTranslationSucceed(s, trSections[i], to)) anyChanged = true; });

  const updated: any = { ...question, ...metaPatch };
  if (to === 'en') {
    if (!hasArabicLetters(updated.text || '') && srcText && hasArabicLetters(srcText)) updated.text = srcText;
    if (trText) updated.textEn = trText;
    extraFields.forEach((f, i) => {
      if (!hasArabicLetters(updated[f] || '') && srcExtras[i] && hasArabicLetters(srcExtras[i])) updated[f] = srcExtras[i];
      if (trExtras[i]) updated[`${f}En`] = trExtras[i];
    });
    if (!skipOptsTranslation) {
      updated.optionsEn = optsResult.options;
      if (optsResult.correctAnswer !== undefined) updated.correctAnswerEn = optsResult.correctAnswer;
      if (optsResult.correctAnswers !== undefined) updated.correctAnswersEn = optsResult.correctAnswers;
    }
    if (sectionsList.length > 0) {
      updated.sections = sectionsList.map((sec: any, i: number) => ({
        ...sec,
        content: (!hasArabicLetters(sec.content || sec.text || '') && srcSections[i] && hasArabicLetters(srcSections[i])) ? srcSections[i] : (sec.content ?? sec.text ?? ''),
        contentEn: trSections[i] || sec.contentEn || sec.content || '',
      }));
    } else if (trExtras[0]) {
      updated.sections = [{ id: Date.now(), type: 'EXPLANATION', content: srcExtras[0] || '', contentEn: trExtras[0] }];
    }
  } else {
    if (!updated.textEn && srcText) updated.textEn = srcText;
    extraFields.forEach((f, i) => {
      if (!updated[`${f}En`] && srcExtras[i]) updated[`${f}En`] = srcExtras[i];
    });
    if (trText) updated.text = trText;
    extraFields.forEach((f, i) => { if (trExtras[i]) updated[f] = trExtras[i]; });

    if (!skipOptsTranslation) {
      if (!updated.optionsEn || (Array.isArray(updated.optionsEn) && updated.optionsEn.length === 0)) {
        updated.optionsEn = srcOpts;
      }
      if ((updated.correctAnswerEn === undefined || updated.correctAnswerEn === null || updated.correctAnswerEn === '') && srcAns !== undefined) {
        updated.correctAnswerEn = srcAns;
      }
      if ((!updated.correctAnswersEn || updated.correctAnswersEn.length === 0) && Array.isArray(srcMulti) && srcMulti.length > 0) {
        updated.correctAnswersEn = srcMulti;
      }

      updated.options = optsResult.options;
      if (optsResult.correctAnswer !== undefined) updated.correctAnswer = optsResult.correctAnswer;
      if (optsResult.correctAnswers !== undefined) updated.correctAnswers = optsResult.correctAnswers;
    }

    if (sectionsList.length > 0) {
      updated.sections = sectionsList.map((sec: any, i: number) => ({
        ...sec,
        content: trSections[i] || sec.content || '',
        contentEn: sec.contentEn || srcSections[i] || '',
      }));
    } else if (trExtras[0]) {
      updated.sections = [{ id: Date.now(), type: 'EXPLANATION', content: trExtras[0], contentEn: srcExtras[0] || '' }];
    }
  }

  return { updated, targetLang: to, changed: anyChanged, hasTranslatableSource: true };
}

export async function translateSingleActivityItem(
  activity: any,
  activeLang: 'ar' | 'en',
): Promise<{ updated: any; targetLang: 'ar' | 'en'; changed: boolean; hasTranslatableSource: boolean }> {
  if (!activity) return { updated: activity, targetLang: activeLang, changed: false, hasTranslatableSource: false };

  const isActuallyEnglishInArTab =
    activeLang === 'ar'
    && !hasArabicLetters(activity.questionText || '')
    && !hasArabicLetters(activity.title || '')
    && (isEnglishOnlyText(activity.questionText) || isEnglishOnlyText(activity.questionTextEn) || isEnglishOnlyText(activity.title) || isEnglishOnlyText(activity.titleEn));
  const isActuallyArabicInEnTab =
    activeLang === 'en'
    && (
      hasArabicLetters(activity.questionTextEn || '')
      || hasArabicLetters(activity.titleEn || '')
      || (
        !LATIN_LETTER_RE.test(cleanVisibleText(activity.questionTextEn || ''))
        && !LATIN_LETTER_RE.test(cleanVisibleText(activity.titleEn || ''))
        && !['explanation', 'hint', 'tip', 'keyInsight'].some((f) => LATIN_LETTER_RE.test(cleanVisibleText(activity[`${f}En`])))
        && !optionsHaveEnglishText(activity.optionsEn)
        && (hasArabicLetters(activity.questionText || '') || hasArabicLetters(activity.title || '') || optionsHaveArabicText(activity.options))
      )
    );

  const from: 'ar' | 'en' = isActuallyEnglishInArTab ? 'en' : (isActuallyArabicInEnTab ? 'ar' : activeLang);
  const to: 'ar' | 'en' = from === 'ar' ? 'en' : 'ar';

  const textFields = ['title', 'questionText', 'explanation', 'hint', 'tip', 'keyInsight'] as const;
  const srcTexts = textFields.map((f) =>
    from === 'ar'
      ? (activity[f] || (hasArabicLetters(activity[`${f}En`]) ? activity[`${f}En`] : ''))
      : (activity[`${f}En`] || (isEnglishOnlyText(activity[f]) ? activity[f] : '')),
  );

  const hasBaseSource = srcTexts.some((t) => cleanVisibleText(t).length > 0);
  const srcOpts = from === 'ar'
    ? (!isEmptyOptionsValue(activity.options) ? activity.options : activity.optionsEn)
    : (!isEmptyOptionsValue(activity.optionsEn) ? activity.optionsEn : activity.options);
  const srcAns = from === 'ar'
    ? (activity.correctAnswer !== undefined && activity.correctAnswer !== null && activity.correctAnswer !== '' ? activity.correctAnswer : activity.correctAnswerEn)
    : (activity.correctAnswerEn !== undefined && activity.correctAnswerEn !== null && activity.correctAnswerEn !== '' ? activity.correctAnswerEn : activity.correctAnswer);
  const skipOptsTranslation =
    (to === 'ar' && optionsHaveArabicText(activity.options))
    || (to === 'en' && !optionsNeedTranslationToEnglish(activity));
  const hasOptsSource = !skipOptsTranslation && extractOptionTextValues(srcOpts).some((v) => cleanVisibleText(v).length > 0);

  if (!hasBaseSource && !hasOptsSource) {
    return { updated: activity, targetLang: to, changed: false, hasTranslatableSource: false };
  }

  const [trTexts, optsResult, metaPatch] = await Promise.all([
    hasBaseSource ? translateBatch(srcTexts, from, to) : Promise.resolve(srcTexts),
    !skipOptsTranslation
      ? translateOptionsAndAnswersSingle(srcOpts, srcAns, undefined, from, to, String(activity.type || ''))
      : Promise.resolve({ options: to === 'en' ? activity.optionsEn : activity.options, correctAnswer: to === 'en' ? activity.correctAnswerEn : activity.correctAnswer, changed: false }),
    translateMetadataFields(activity, to, ['standard', 'indicator', 'learningOutcome', 'skill']).catch(() => ({} as Record<string, string>)),
  ]);

  const rescued = textFields.map((f, idx) =>
    f === 'questionText' ? rescueMissingImages(srcTexts[idx], trTexts[idx] || '') : (trTexts[idx] || ''),
  );

  let anyChanged = optsResult.changed || Object.keys(metaPatch).length > 0;
  srcTexts.forEach((s, i) => { if (didTranslationSucceed(s, rescued[i], to)) anyChanged = true; });

  const updated: any = { ...activity, ...metaPatch };
  if (to === 'en') {
    textFields.forEach((f, i) => {
      if (!hasArabicLetters(updated[f] || '') && srcTexts[i] && hasArabicLetters(srcTexts[i])) updated[f] = srcTexts[i];
      if (rescued[i]) updated[`${f}En`] = rescued[i];
    });
    if (!skipOptsTranslation) {
      updated.optionsEn = typeof srcOpts === 'string'
        ? (typeof optsResult.options === 'string' ? optsResult.options : JSON.stringify(optsResult.options ?? {}))
        : (typeof optsResult.options === 'string' ? optsResult.options : JSON.stringify(optsResult.options ?? {}));
      if (optsResult.correctAnswer !== undefined) {
        updated.correctAnswerEn = typeof optsResult.correctAnswer === 'string' ? optsResult.correctAnswer : JSON.stringify(optsResult.correctAnswer);
      }
    }
  } else {
    textFields.forEach((f, i) => {
      if (!updated[`${f}En`] && srcTexts[i]) updated[`${f}En`] = srcTexts[i];
      if (rescued[i]) updated[f] = rescued[i];
    });
    if (!skipOptsTranslation) {
      if (!updated.optionsEn && srcOpts !== undefined) {
        updated.optionsEn = typeof srcOpts === 'string' ? srcOpts : JSON.stringify(srcOpts);
      }
      if ((updated.correctAnswerEn === undefined || updated.correctAnswerEn === null || updated.correctAnswerEn === '') && srcAns !== undefined) {
        updated.correctAnswerEn = typeof srcAns === 'string' ? srcAns : JSON.stringify(srcAns);
      }
      updated.options = optsResult.options;
      if (optsResult.correctAnswer !== undefined) updated.correctAnswer = optsResult.correctAnswer;
    }
  }

  return { updated, targetLang: to, changed: anyChanged, hasTranslatableSource: true };
}

function needsMissingArabicFill(arVal: unknown, enVal: unknown, mode: 'content' | 'metadata' = 'content'): boolean {
  const arStr = String(arVal ?? '');
  const enStr = String(enVal ?? '');
  const enClean = cleanVisibleText(enStr);
  const arClean = cleanVisibleText(arStr);
  const enSource = enClean ? enStr : (!hasArabicLetters(arStr) ? arStr : '');
  const enSourceClean = cleanVisibleText(enSource);

  if (!enSourceClean || !isEnglishWithoutArabic(enSource, mode)) {
    return false;
  }
  if (!arClean) {
    return true;
  }
  if (!hasArabicLetters(arStr) && arClean.toLowerCase() === enSourceClean.toLowerCase()) {
    return true;
  }
  return false;
}

function needsMissingEnglishFill(arVal: unknown, enVal: unknown, mode: 'content' | 'metadata' = 'content'): boolean {
  return hasTextNeedToEnglish(arVal, enVal, mode);
}

function normalizeOptsForCompare(opts: unknown): string[] {
  const { parsed } = tryParseJson(opts);
  if (Array.isArray(parsed)) {
    return parsed.map((v) => String(v ?? ''));
  }
  return [];
}

function isTranslatedValueAcceptable(candidate: unknown, sourceVal: unknown, targetLang: 'ar' | 'en' = 'ar', isTrueFalse = false): boolean {
  const str = String(candidate ?? '');
  const clean = cleanVisibleText(str);
  if (!clean) return false;
  if (targetLang === 'ar') {
    if (hasArabicLetters(str)) return true;
    if (isTrueFalse && /^(true|false|صحيح|خطأ)$/i.test(clean)) return true;
    const srcClean = cleanVisibleText(String(sourceVal ?? ''));
    return Boolean(srcClean && clean.toLowerCase() !== srcClean.toLowerCase() && !isEnglishOnlyText(str));
  }
  if (LATIN_LETTER_RE.test(clean) && !hasArabicLetters(str)) return true;
  if (isTrueFalse && /^(true|false)$/i.test(clean)) return true;
  const srcClean = cleanVisibleText(String(sourceVal ?? ''));
  return Boolean(srcClean && clean.toLowerCase() !== srcClean.toLowerCase() && !hasArabicLetters(str));
}

function getFieldForLang(item: any, field: string, targetLang: 'ar' | 'en'): any {
  return targetLang === 'ar' ? item?.[field] : item?.[`${field}En`];
}

function needsFieldFill(arVal: unknown, enVal: unknown, targetLang: 'ar' | 'en', mode: 'content' | 'metadata' = 'content'): boolean {
  return targetLang === 'ar'
    ? needsMissingArabicFill(arVal, enVal, mode)
    : needsMissingEnglishFill(arVal, enVal, mode);
}

function copyLocalizedFieldIfSafe(
  current: any,
  snapshot: any,
  translated: any,
  next: any,
  field: string,
  targetLang: 'ar' | 'en',
  mode: 'content' | 'metadata' = 'content',
): void {
  const enField = `${field}En`;
  const targetField = targetLang === 'ar' ? field : enField;
  const sourceField = targetLang === 'ar' ? enField : field;
  const sourceSnap = snapshot[sourceField] || snapshot[targetField];

  if (targetLang === 'ar') {
    if ((current[enField] === undefined || current[enField] === null || current[enField] === '') && translated[enField]) {
      next[enField] = translated[enField];
    }
  } else {
    if ((!current[field] || !hasArabicLetters(current[field])) && translated[field] && hasArabicLetters(translated[field])) {
      next[field] = translated[field];
    }
  }

  if (
    current[targetField] === snapshot[targetField]
    && needsFieldFill(snapshot[field], snapshot[enField], targetLang, mode)
    && isTranslatedValueAcceptable(translated[targetField], sourceSnap, targetLang, false)
  ) {
    next[targetField] = translated[targetField];
  }
}

function syncLocalizedSections(
  current: any,
  snapshot: any,
  translated: any,
  targetLang: 'ar' | 'en',
): any[] | undefined {
  if (!Array.isArray(current.sections) || !Array.isArray(snapshot.sections) || !Array.isArray(translated.sections)) {
    return current.sections;
  }
  return current.sections.map((curSec: any, idx: number) => {
    const snapSec = snapshot.sections[idx];
    const trSec = translated.sections[idx];
    if (!snapSec || !trSec) return curSec;

    const updatedSec = { ...curSec };
    if (targetLang === 'ar') {
      const curContent = curSec?.content ?? curSec?.text ?? '';
      const snapContent = snapSec?.content ?? snapSec?.text ?? '';
      const enSnapContent = snapSec?.contentEn ?? snapSec?.textEn ?? snapContent;
      const trContent = trSec?.content ?? trSec?.text ?? '';
      if (!updatedSec.contentEn && trSec.contentEn) updatedSec.contentEn = trSec.contentEn;
      if (
        curContent === snapContent
        && needsMissingArabicFill(snapContent, enSnapContent)
        && isTranslatedValueAcceptable(trContent, enSnapContent, 'ar', false)
      ) {
        updatedSec.content = trContent;
        if ('text' in updatedSec) updatedSec.text = trContent;
      }
      return updatedSec;
    }

    const curEn = curSec?.contentEn ?? curSec?.textEn ?? '';
    const snapAr = snapSec?.content ?? snapSec?.text ?? '';
    const snapEn = snapSec?.contentEn ?? snapSec?.textEn ?? '';
    const trEn = trSec?.contentEn ?? trSec?.textEn ?? '';
    if ((!updatedSec.content || !hasArabicLetters(updatedSec.content)) && trSec.content && hasArabicLetters(trSec.content)) {
      updatedSec.content = trSec.content;
      if ('text' in updatedSec) updatedSec.text = trSec.content;
    }
    if (
      curEn === snapEn
      && needsMissingEnglishFill(snapAr, snapEn)
      && isTranslatedValueAcceptable(trEn, snapAr || snapEn, 'en', false)
    ) {
      updatedSec.contentEn = trEn;
      if ('textEn' in updatedSec) updatedSec.textEn = trEn;
    }
    return updatedSec;
  });
}

function syncLocalizedOptionsForPatch(
  current: any,
  snapshot: any,
  translated: any,
  next: any,
  targetLang: 'ar' | 'en',
  isTrueFalse: boolean,
): void {
  if (targetLang === 'ar') {
    if ((!current.optionsEn || (Array.isArray(current.optionsEn) && current.optionsEn.length === 0)) && translated.optionsEn) {
      next.optionsEn = translated.optionsEn;
    }
    if ((current.correctAnswerEn === undefined || current.correctAnswerEn === null || current.correctAnswerEn === '') && translated.correctAnswerEn !== undefined) {
      next.correctAnswerEn = translated.correctAnswerEn;
    }
    if ((!current.correctAnswersEn || current.correctAnswersEn.length === 0) && Array.isArray(translated.correctAnswersEn) && translated.correctAnswersEn.length > 0) {
      next.correctAnswersEn = translated.correctAnswersEn;
    }
    if (JSON.stringify(current.options) !== JSON.stringify(snapshot.options)) return;

    const snapOptsArr = normalizeOptsForCompare(snapshot.options);
    const snapEnOptsArr = normalizeOptsForCompare(snapshot.optionsEn);
    const trOptsArr = normalizeOptsForCompare(translated.options);
    const hasUntranslated =
      snapOptsArr.length > 0 || snapEnOptsArr.length > 0
        ? (snapOptsArr.some((o, i) => needsMissingArabicFill(o, snapEnOptsArr[i] ?? o)) || (snapOptsArr.length === 0 && snapEnOptsArr.length > 0))
        : optionsNeedTranslationToArabic(snapshot);
    const trAcceptable = isTrueFalse
      ? trOptsArr.some((o) => o === 'صحيح' || o === 'خطأ')
      : (trOptsArr.length > 0
        ? trOptsArr.some((o, i) => isTranslatedValueAcceptable(o, snapEnOptsArr[i] ?? snapOptsArr[i], 'ar', false))
        : optionsHaveArabicText(translated.options));

    if (hasUntranslated && trAcceptable) {
      next.options = translated.options;
      if (current.correctAnswer === snapshot.correctAnswer && translated.correctAnswer !== undefined) {
        if (isTrueFalse || hasArabicLetters(String(translated.correctAnswer ?? '')) || !hasArabicLetters(String(snapshot.correctAnswer ?? ''))) {
          next.correctAnswer = translated.correctAnswer;
        }
      }
      if (JSON.stringify(current.correctAnswers) === JSON.stringify(snapshot.correctAnswers) && Array.isArray(translated.correctAnswers)) {
        next.correctAnswers = translated.correctAnswers;
      }
    }
    return;
  }

  if (JSON.stringify(current.optionsEn ?? null) !== JSON.stringify(snapshot.optionsEn ?? null)) return;
  if (!optionsNeedTranslationToEnglish(snapshot)) return;
  const trOptsArr = normalizeOptsForCompare(translated.optionsEn);
  const snapOptsArr = normalizeOptsForCompare(snapshot.options);
  const trAcceptable = isTrueFalse
    ? trOptsArr.some((o) => /^(true|false)$/i.test(cleanVisibleText(o)))
    : (trOptsArr.length > 0
      ? trOptsArr.some((o, i) => isTranslatedValueAcceptable(o, snapOptsArr[i] ?? '', 'en', false))
      : optionsHaveEnglishText(translated.optionsEn));
  if (trAcceptable) {
    next.optionsEn = translated.optionsEn;
    if (
      (current.correctAnswerEn ?? '') === (snapshot.correctAnswerEn ?? '')
      && translated.correctAnswerEn !== undefined
    ) {
      next.correctAnswerEn = translated.correctAnswerEn;
    }
    if (
      JSON.stringify(current.correctAnswersEn ?? null) === JSON.stringify(snapshot.correctAnswersEn ?? null)
      && Array.isArray(translated.correctAnswersEn)
    ) {
      next.correctAnswersEn = translated.correctAnswersEn;
    }
  }
}

export function questionNeedsTabAutoTranslate(q: any, targetLang: 'ar' | 'en' = 'ar'): boolean {
  if (!q || typeof q !== 'object') return false;
  if (targetLang === 'en') {
    return questionNeedsEnglishTranslation(q);
  }
  if (needsMissingArabicFill(q.text, q.textEn)) return true;

  for (const field of ['explanation', 'hint', 'tip', 'keyInsight'] as const) {
    if (needsMissingArabicFill(q[field], q[`${field}En`])) return true;
  }

  if (Array.isArray(q.sections)) {
    for (const sec of q.sections) {
      if (needsMissingArabicFill(sec?.content ?? sec?.text, sec?.contentEn ?? sec?.textEn)) {
        return true;
      }
    }
  }

  const qType = String(q.type || q.label || '').toUpperCase();
  if (qType !== 'TRUE_FALSE' && qType !== 'TEXT') {
    if (optionsNeedTranslationToArabic(q)) return true;
  }

  return false;
}

export function mergeSafeTranslatedQuestionPatch(current: any, snapshot: any, translated: any, targetLang: 'ar' | 'en' = 'ar'): any {
  if (!current || !snapshot || !translated) return current;
  const next: any = { ...current };
  const qType = String(current.type || snapshot.type || current.label || '').toUpperCase();
  const isTrueFalse = qType === 'TRUE_FALSE';

  for (const field of ['text', 'explanation', 'hint', 'tip', 'keyInsight']) {
    copyLocalizedFieldIfSafe(current, snapshot, translated, next, field, targetLang);
  }
  for (const mf of ['course', 'section', 'domain', 'standard', 'learningOutcome', 'indicator', 'skill', 'subskill', 'microSkill', 'errorPattern']) {
    copyLocalizedFieldIfSafe(current, snapshot, translated, next, mf, targetLang, 'metadata');
  }

  next.sections = syncLocalizedSections(current, snapshot, translated, targetLang);
  if (qType !== 'TEXT') {
    syncLocalizedOptionsForPatch(current, snapshot, translated, next, targetLang, isTrueFalse);
  }

  return next;
}

export function mergeSafeArabicQuestionPatch(current: any, snapshot: any, translated: any): any {
  return mergeSafeTranslatedQuestionPatch(current, snapshot, translated, 'ar');
}

export function slideNeedsTabAutoTranslate(slide: any, targetLang: 'ar' | 'en' = 'ar'): boolean {
  if (!slide || typeof slide !== 'object') return false;
  if (targetLang === 'en') {
    return slideNeedsEnglishTranslation(slide);
  }
  const arBody = slide.content ?? slide.text ?? '';
  const enBody = slide.contentEn ?? slide.textEn ?? '';
  if (needsMissingArabicFill(arBody, enBody)) return true;

  const arTitle = isDefaultSlideTitle(slide.title) ? '' : (slide.title || '');
  const enTitle = isDefaultSlideTitle(slide.titleEn) ? '' : (slide.titleEn || '');
  if (needsMissingArabicFill(arTitle, enTitle)) return true;

  for (const field of ['explanation', 'hint', 'tip', 'keyInsight'] as const) {
    if (needsMissingArabicFill(slide[field], slide[`${field}En`])) return true;
  }

  if (Array.isArray(slide.sections)) {
    for (const sec of slide.sections) {
      if (needsMissingArabicFill(sec?.content ?? sec?.text, sec?.contentEn ?? sec?.textEn)) {
        return true;
      }
    }
  }

  const label = String(slide.label || slide.type || '').toUpperCase();
  if (slide.type === 'QUESTION' && label !== 'TRUE_FALSE') {
    if (optionsNeedTranslationToArabic(slide)) return true;
  }

  return false;
}

export function mergeSafeTranslatedSlidePatch(current: any, snapshot: any, translated: any, targetLang: 'ar' | 'en' = 'ar'): any {
  if (!current || !snapshot || !translated) return current;
  const next: any = { ...current };

  const curBody = getFieldForLang(current, 'content', targetLang) ?? getFieldForLang(current, 'text', targetLang) ?? '';
  const snapBodyAr = snapshot.content ?? snapshot.text ?? '';
  const snapBodyEn = snapshot.contentEn ?? snapshot.textEn ?? '';
  const snapTargetBody = targetLang === 'ar' ? snapBodyAr : snapBodyEn;
  const trBody = targetLang === 'ar'
    ? (translated.content ?? translated.text ?? '')
    : (translated.contentEn ?? translated.textEn ?? '');
  if (targetLang === 'ar') {
    if (!current.contentEn && translated.contentEn) next.contentEn = translated.contentEn;
    if (!current.textEn && translated.textEn) next.textEn = translated.textEn;
  } else {
    if ((!current.content || !hasArabicLetters(current.content)) && translated.content && hasArabicLetters(translated.content)) {
      next.content = translated.content;
      next.text = translated.text ?? translated.content;
    }
  }
  if (
    curBody === snapTargetBody
    && needsFieldFill(snapBodyAr, snapBodyEn, targetLang)
    && isTranslatedValueAcceptable(trBody, targetLang === 'ar' ? (snapBodyEn || snapBodyAr) : (snapBodyAr || snapBodyEn), targetLang, false)
  ) {
    if (targetLang === 'ar') {
      next.content = trBody;
      next.text = trBody;
    } else {
      next.contentEn = trBody;
      next.textEn = trBody;
    }
  }

  const curTitle = (targetLang === 'ar' ? current.title : current.titleEn) ?? '';
  const snapTitleRaw = (targetLang === 'ar' ? snapshot.title : snapshot.titleEn) ?? '';
  const snapArTitleEff = isDefaultSlideTitle(snapshot.title) ? '' : (snapshot.title ?? '');
  const snapEnTitleEff = isDefaultSlideTitle(snapshot.titleEn) ? '' : (snapshot.titleEn ?? '');
  const trTitleVal = targetLang === 'ar' ? translated.title : translated.titleEn;
  if (targetLang === 'ar') {
    if (!current.titleEn && translated.titleEn) next.titleEn = translated.titleEn;
  } else if ((!current.title || !hasArabicLetters(current.title)) && translated.title && hasArabicLetters(translated.title)) {
    next.title = translated.title;
  }
  if (
    curTitle === snapTitleRaw
    && needsFieldFill(snapArTitleEff, snapEnTitleEff, targetLang)
    && isTranslatedValueAcceptable(trTitleVal, targetLang === 'ar' ? (snapEnTitleEff || snapArTitleEff) : (snapArTitleEff || snapEnTitleEff), targetLang, false)
  ) {
    if (targetLang === 'ar') next.title = trTitleVal;
    else next.titleEn = trTitleVal;
  }

  for (const field of ['explanation', 'hint', 'tip', 'keyInsight']) {
    copyLocalizedFieldIfSafe(current, snapshot, translated, next, field, targetLang);
  }
  for (const mf of ['domain', 'standard', 'learningOutcome', 'indicator', 'skill']) {
    copyLocalizedFieldIfSafe(current, snapshot, translated, next, mf, targetLang, 'metadata');
  }

  next.sections = syncLocalizedSections(current, snapshot, translated, targetLang);

  if (current.type === 'QUESTION') {
    const isTrueFalse = String(current.label || current.type || '').toUpperCase() === 'TRUE_FALSE';
    syncLocalizedOptionsForPatch(current, snapshot, translated, next, targetLang, isTrueFalse);
  }

  return next;
}

export function mergeSafeArabicSlidePatch(current: any, snapshot: any, translated: any): any {
  return mergeSafeTranslatedSlidePatch(current, snapshot, translated, 'ar');
}

export function activityNeedsTabAutoTranslate(activity: any, targetLang: 'ar' | 'en' = 'ar'): boolean {
  return targetLang === 'ar'
    ? activityNeedsArabicTranslation(activity)
    : activityNeedsEnglishTranslation(activity);
}

export function mergeSafeTranslatedActivityPatch(current: any, snapshot: any, translated: any, targetLang: 'ar' | 'en' = 'ar'): any {
  if (!current || !snapshot || !translated) return current;
  const next: any = { ...current };

  for (const field of ['title', 'questionText', 'explanation', 'hint', 'tip', 'keyInsight']) {
    copyLocalizedFieldIfSafe(current, snapshot, translated, next, field, targetLang);
  }
  for (const mf of ['standard', 'indicator', 'learningOutcome', 'skill']) {
    copyLocalizedFieldIfSafe(current, snapshot, translated, next, mf, targetLang, 'metadata');
  }
  const isTrueFalse = String(current.type || snapshot.type || '').toUpperCase() === 'TRUE_FALSE';
  syncLocalizedOptionsForPatch(current, snapshot, translated, next, targetLang, isTrueFalse);

  return next;
}

export async function autoTranslateQuestionForSave<T extends Record<string, any>>(question: T): Promise<T> {
  if (!question || typeof question !== 'object' || !questionNeedsAutoTranslation(question)) {
    return question;
  }
  let working: any = { ...question };
  if (questionNeedsArabicTranslation(working)) {
    const snap = working;
    const res = await translateSingleQuestionItem(snap, 'en');
    working = mergeSafeTranslatedQuestionPatch(snap, snap, res.updated, 'ar');
    if ((!Array.isArray(working.sections) || working.sections.length === 0) && Array.isArray(res.updated?.sections) && res.updated.sections.length > 0) {
      working.sections = res.updated.sections;
    }
  }
  if (questionNeedsEnglishTranslation(working)) {
    const snap = working;
    const res = await translateSingleQuestionItem(snap, 'ar');
    working = mergeSafeTranslatedQuestionPatch(snap, snap, res.updated, 'en');
    if ((!Array.isArray(working.sections) || working.sections.length === 0) && Array.isArray(res.updated?.sections) && res.updated.sections.length > 0) {
      working.sections = res.updated.sections;
    }
  }
  return working as T;
}

export async function autoTranslateActivityForSave<T extends Record<string, any>>(activity: T): Promise<T> {
  if (!activity || typeof activity !== 'object' || !activityNeedsAutoTranslation(activity)) {
    return activity;
  }
  let working: any = { ...activity };
  if (activityNeedsArabicTranslation(working)) {
    const snap = working;
    const res = await translateSingleActivityItem(snap, 'en');
    working = mergeSafeTranslatedActivityPatch(snap, snap, res.updated, 'ar');
  }
  if (activityNeedsEnglishTranslation(working)) {
    const snap = working;
    const res = await translateSingleActivityItem(snap, 'ar');
    working = mergeSafeTranslatedActivityPatch(snap, snap, res.updated, 'en');
  }
  return working as T;
}
