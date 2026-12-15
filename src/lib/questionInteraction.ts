import {flashCards, interactiveOptions, interactiveQuestionType, usableInteractiveOptions, usesChoiceList} from './interactiveQuestionData';
import {normalizeQuestionOptions} from './questionOptions';

export function normalizeLessonQuestion(question: any) {
  const type = interactiveQuestionType(question);
  const options = (value: any) => usesChoiceList(type) ? normalizeQuestionOptions(value, []) : interactiveOptions(value);
  return {...question, type, options: options(question.options), optionsEn: options(question.optionsEn)};
}

export function flashCardReviewProgress(question: any, answer: any, language = 'ar') {
  const type = interactiveQuestionType(question);
  const preferred = language === 'en' ? question?.optionsEn : question?.options;
  const fallback = language === 'en' ? question?.options : question?.optionsEn;
  const options = usableInteractiveOptions(preferred, 'FLASH_CARD') ? preferred : fallback;
  const total = type === 'FLASH_CARD' ? flashCards(options).length : 0;
  const indices = interactiveOptions(answer)?.reviewed;
  const reviewed = Array.isArray(indices)
    ? new Set(indices.filter((index: any) => Number.isInteger(index) && index >= 0 && index < total)).size
    : total === 1 && typeof answer === 'string' && answer.trim() ? 1 : 0;
  return {total, reviewed, complete: total > 0 && reviewed === total};
}

export function canConfirmQuestion(question: any, answer: any, language = 'ar'): boolean {
  if (interactiveQuestionType(question) === 'FLASH_CARD') return flashCardReviewProgress(question, answer, language).complete;
  return typeof answer === 'string' ? !!answer.trim() : answer === 0 || !!answer;
}

export function questionConfirmLabel(question: any, language = 'ar'): string {
  if (interactiveQuestionType(question) === 'FLASH_CARD') return language === 'ar' ? 'إنهاء المراجعة' : 'Finish Review';
  return language === 'ar' ? 'تأكيد الإجابة' : 'Confirm Answer';
}
