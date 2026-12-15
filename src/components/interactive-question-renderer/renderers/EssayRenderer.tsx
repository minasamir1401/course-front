"use client";

import React from 'react';

export default function EssayRenderer({value, onChange, language}: any) {
  const text = typeof value === 'string' ? value : '';
  const label = language === 'ar' ? 'إجابتك المقالية' : 'Your essay answer';
  return <div className="w-full space-y-3" dir={language === 'ar' ? 'rtl' : 'ltr'}>
    <label className="block text-sm font-bold text-slate-700">
      <span>{label}</span>
      <textarea aria-label={label} rows={8} maxLength={10000} value={text}
        onChange={event => onChange(event.target.value)}
        placeholder={language === 'ar' ? 'اكتب إجابتك هنا…' : 'Write your answer here…'}
        className="mt-2 block w-full min-w-0 resize-y rounded-2xl border border-slate-300 bg-white p-4 text-base leading-relaxed text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200" />
    </label>
    <p className="text-xs text-slate-500" dir="ltr">{text.length} / 10000</p>
  </div>;
}
