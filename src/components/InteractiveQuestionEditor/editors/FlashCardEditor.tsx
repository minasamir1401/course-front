"use client";
import React from 'react';
import { flashCards } from '@/lib/interactiveQuestionData';

export default function FlashCardEditor({ question, updateQuestionData, language }: any) {
  const saved = flashCards(question.options);
  const cards = saved.length ? saved : [{front: '', back: ''}];
  const save = (next: typeof cards) => updateQuestionData({cards: next}, next.length === 1 ? next[0].back : '');
  return <div className="space-y-4 w-full" dir={language === 'ar' ? 'rtl' : 'ltr'}>
    {cards.map((card, index) => <fieldset key={index} className="border border-slate-200 rounded-xl p-3 space-y-3">
      <legend>{language === 'ar' ? 'بطاقة' : 'Card'} {index + 1}</legend>
      {(['front', 'back'] as const).map(side => <label key={side} className="block text-sm font-bold">
        {side === 'front' ? (language === 'ar' ? 'الوجه الأمامي (السؤال)' : 'Front (question)') : (language === 'ar' ? 'الوجه الخلفي (الحل)' : 'Back (answer)')}
        <textarea rows={2} className="w-full border border-slate-200 rounded-xl p-3" value={card[side] || ''}
          onChange={event => save(cards.map((entry, i) => i === index ? {...entry, [side]: event.target.value} : entry))}/>
      </label>)}
      {cards.length > 1 && <button type="button" onClick={() => save(cards.filter((_, i) => i !== index))}>{language === 'ar' ? 'حذف البطاقة' : 'Remove card'}</button>}
    </fieldset>)}
    <button type="button" className="rounded-xl px-4 py-2 bg-indigo-600 text-white font-bold" onClick={() => save([...cards, {front: '', back: ''}])}>
      {language === 'ar' ? 'إضافة بطاقة' : 'Add card'}
    </button>
  </div>;
}
