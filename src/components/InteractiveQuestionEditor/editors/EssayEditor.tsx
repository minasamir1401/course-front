"use client";
import React from 'react';

export default function EssayEditor({question, updateQuestionData, language}: any) {
  const label = language === 'ar' ? 'الإجابة النموذجية' : 'Reference answer';
  return <label className="block space-y-2 text-sm font-bold text-slate-700" dir={language === 'ar' ? 'rtl' : 'ltr'}>
    <span>{label}</span>
    <textarea aria-label={label} rows={5} maxLength={10000}
      value={question.correctAnswer || ''} onChange={event => updateQuestionData({}, event.target.value)}
      className="block w-full rounded-xl border border-slate-300 bg-white p-3 text-base leading-relaxed" />
  </label>;
}
