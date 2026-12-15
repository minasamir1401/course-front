export function interactiveOptions(value: any): any {
  if (typeof value !== 'string') return value && typeof value === 'object' ? value : {};
  try { const parsed = JSON.parse(value); return parsed && typeof parsed === 'object' ? parsed : {}; } catch { return {}; }
}

/** Recognize older interactive questions accidentally persisted as MCQ. */
export function interactiveQuestionType(question: any): string {
  const type = question?.type === 'QUESTION' && question.label ? question.label : question?.type || 'MCQ';
  if (type !== 'MCQ') return type;
  for (const value of [question?.options, question?.optionsEn]) {
    const options = interactiveOptions(value);
    if (Array.isArray(options)) continue;
    if (typeof options.equation === 'string' && options.equation.trim()) return 'MATH_EQUATION';
    if (Array.isArray(options.items) && (options.leftGroup || options.rightGroup || options.leftCategory || options.rightCategory)) return 'SWIPE_SORT';
    if (Array.isArray(options.cards) && options.cards.some((card: any) => card && 'front' in card && 'back' in card)) return 'FLASH_CARD';
    if ('front' in options && 'back' in options) return 'FLASH_CARD';
  }
  return type;
}

export function usesChoiceList(type: string): boolean {
  return ['MCQ', 'TRUE_FALSE', 'MULTI_SELECT'].includes(type);
}

export function flashCards(value: any): { front: any; back: any }[] {
  const options = interactiveOptions(value);
  const cards = Array.isArray(options) ? options : Array.isArray(options?.cards) && options.cards.length ? options.cards : [options];
  return cards.filter((card: any) => card && typeof card === 'object' && ('front' in card || 'back' in card))
    .map((card: any) => ({front: card.front ?? '', back: card.back ?? ''}));
}

export function swipeSortOptions(value: any) {
  const options = interactiveOptions(value);
  const entries = Array.isArray(options) ? options : options.items ?? options.choices ?? [];
  return {
    leftGroup: options.leftGroup || options.leftCategory || 'Left',
    rightGroup: options.rightGroup || options.rightCategory || 'Right',
    items: Array.isArray(entries) ? entries.map((item: any) => typeof item === 'string' ? item : String(item?.text ?? item?.label ?? '')).filter(Boolean) : [],
  };
}

export function mathEquation(value: any, language = 'ar'): string {
  const options = interactiveOptions(value);
  const equation = options.equation ?? (Array.isArray(options) ? options[0] : options.choices?.[0]);
  return String(equation && typeof equation === 'object' ? equation[language] ?? equation.ar ?? equation.en ?? '' : equation ?? '');
}

export function usableInteractiveOptions(value: any, type: string): boolean {
  if (type === 'FLASH_CARD') return flashCards(value).some(card => card.front || card.back);
  if (type === 'SWIPE_SORT') return swipeSortOptions(value).items.length > 0;
  if (type === 'MATH_EQUATION') return !!mathEquation(value).trim();
  const parsed = interactiveOptions(value);
  return Array.isArray(parsed) ? parsed.some(Boolean) : Object.keys(parsed).length > 0;
}

function mathText(value: any): string {
  return String(value ?? '').replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ')
    .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x660)).replace(/−/g, '-')
    .replace(/\\(?:\(|\)|\[|\])|\$/g, '').replace(/\\(?:displaystyle|textstyle|Large|large|huge|small|left|right)\b/g, '')
    .replace(/\\(?:dfrac|tfrac|frac)\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '($1)/($2)')
    .replace(/[{}\s]/g, '').replace(/^x=/i, '');
}

export function mathAnswersEqual(answer: any, expected: any): boolean {
  const actual = mathText(answer), correct = mathText(expected);
  if (!actual || !correct) return false;
  const numeric = (text: string): number | undefined => {
    if (text.length > 512) return undefined;
    const unwrap = (value: string) => {
      while (value.startsWith('(') && value.endsWith(')')) {
        let depth = 0, outer = true;
        for (let i = 0; i < value.length - 1; i++) { if (value[i] === '(') depth++; if (value[i] === ')') depth--; if (!depth) { outer = false; break; } }
        if (!outer) break;
        value = value.slice(1, -1);
      }
      return value;
    };
    const atom = (value: string) => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(unwrap(value)) ? Number(unwrap(value)) : undefined;
    const simple = unwrap(text), number = atom(simple);
    if (number !== undefined) return number;
    const fraction = simple.split('/');
    if (fraction.length === 2) {
      const numerator = atom(fraction[0]), denominator = atom(fraction[1]);
      if (numerator !== undefined && denominator !== undefined && denominator !== 0) return numerator / denominator;
    }
  };
  const a = numeric(actual), b = numeric(correct);
  return a !== undefined && b !== undefined && Number.isFinite(a) && Number.isFinite(b)
    ? Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)) : actual === correct;
}

export function flashCardAnswerCorrect(question: any, answer: any): boolean {
  const primary = flashCards(question.options);
  const cards = primary.length ? primary : flashCards(question.optionsEn);
  if (cards.length > 1) {
    const reviewed = interactiveOptions(answer)?.reviewed;
    return Array.isArray(reviewed) && cards.every((_, index) => reviewed.includes(index));
  }
  const clean = (value: any) => String(value ?? '').replace(/<[^>]*>/g, '').trim().toLowerCase();
  const expected = [question.correctAnswer, question.correctAnswerEn, cards[0]?.back, flashCards(question.optionsEn)[0]?.back].filter(value => clean(value));
  return expected.some(value => clean(value) === clean(answer));
}

export function swipeSortAnswerCorrect(question: any, answer: any): boolean {
  const selected = interactiveOptions(answer);
  if (Array.isArray(selected)) return false;
  const ar = swipeSortOptions(question.options).items, en = swipeSortOptions(question.optionsEn).items;
  return [question.correctAnswer, question.correctAnswerEn].some(value => {
    const expected = interactiveOptions(value), keys = Object.keys(expected);
    if (Array.isArray(expected) || !keys.length || keys.length !== Object.keys(selected).length) return false;
    return keys.every(key => {
      const index = ar.indexOf(key) >= 0 ? ar.indexOf(key) : en.indexOf(key);
      const actual = Object.prototype.hasOwnProperty.call(selected, key) ? selected[key]
        : index >= 0 ? selected[ar[index]] ?? selected[en[index]] : undefined;
      return ['left', 'right'].includes(expected[key]) && actual === expected[key];
    });
  });
}
