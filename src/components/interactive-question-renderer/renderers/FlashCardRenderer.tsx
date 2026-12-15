"use client";

import React, { useState } from "react";
import { parseJson, translateText } from "../utils";
import { flashCards } from "@/lib/interactiveQuestionData";
import HtmlRenderer from "../../HtmlRenderer";
import { flashCardReviewProgress } from '@/lib/questionInteraction';

export default function FlashCardRenderer({ question, value, onChange, language }: any) {
  const cards = flashCards(question.options);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);

  const index = Math.min(currentIdx, Math.max(0, cards.length - 1));
  const currentCard = cards[index] || { front: "", back: "" };
  const progress = flashCardReviewProgress({...question, type: 'FLASH_CARD'}, value, language);

  const goNext = () => {
    setCurrentIdx(i => Math.min(i + 1, cards.length - 1));
    setIsFlipped(false);
  };
  const goPrev = () => {
    setCurrentIdx(Math.max(index - 1, 0));
    setIsFlipped(false);
  };

  return (
    <div className={`space-y-6 w-full max-w-full ${language === 'ar' ? 'text-right' : 'text-left'}`} dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <h4 className="text-lg font-black text-slate-800 text-center">{translateText(question.title, language)}</h4>
      <p className="text-sm text-slate-600 text-center">{language === 'ar'
        ? 'اقلب كل بطاقة لقراءة الوجه الخلفي. لا تحتاج إلى كتابة إجابة.'
        : 'Flip each card to read the back. No written answer is needed.'}</p>
      <p role="status" aria-live="polite" className="text-sm font-bold text-center text-indigo-700">
        {language === 'ar' ? `تمت مراجعة ${progress.reviewed} من ${progress.total} بطاقات` : `${progress.reviewed} of ${progress.total} cards reviewed`}
      </p>

      {/* Card Navigator */}
      {cards.length > 1 && (
        <div className="flex items-center justify-center gap-3">
          <button type="button" aria-label={language === 'ar' ? 'البطاقة السابقة' : 'Previous card'} onClick={goPrev} disabled={index === 0}
            className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center font-black text-slate-600 disabled:opacity-30 disabled:cursor-not-allowed transition-all">
            {language === 'ar' ? '›' : '‹'}
          </button>
          <span className="text-xs font-black text-slate-500">{index + 1} / {cards.length}</span>
          <button type="button" aria-label={language === 'ar' ? 'البطاقة التالية' : 'Next card'} onClick={goNext} disabled={index === cards.length - 1}
            className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center font-black text-slate-600 disabled:opacity-30 disabled:cursor-not-allowed transition-all">
            {language === 'ar' ? '‹' : '›'}
          </button>
        </div>
      )}

      {/* Flip Card */}
      <div className="flex justify-center py-4">
        <button
          type="button"
          onClick={() => {
            const nextFlipped = !isFlipped;
            setIsFlipped(nextFlipped);
            if (onChange && nextFlipped) {
              const reviewed = parseJson(value, {}).reviewed;
              onChange(cards.length === 1 ? translateText(currentCard.back, language) || "FLIPPED" : JSON.stringify({reviewed: [...new Set([...(Array.isArray(reviewed) ? reviewed : []), index])]}));
            }
          }}
          className={`w-80 max-w-full min-h-48 rounded-3xl border-2 p-6 flex flex-col justify-center items-center text-center cursor-pointer transition-all duration-500 relative shadow-md animate-pop-in ${
            isFlipped ? "bg-slate-950 border-slate-950 text-white" : "bg-white border-slate-250 text-slate-800"
          }`}
        >
          <span className="absolute top-3 text-[9px] font-black uppercase tracking-widest opacity-40">
            {isFlipped ? (language === 'ar' ? 'الجهة الخلفية' : 'Back') : (language === 'ar' ? 'الجهة الأمامية' : 'Front')}
          </span>
          <HtmlRenderer tag="span" className="text-base font-black leading-relaxed break-words" html={translateText(isFlipped ? currentCard.back : currentCard.front, language)} />
          <span className="absolute bottom-3 text-[10px] text-slate-400 font-bold uppercase tracking-wider">
            {language === "ar" ? "اضغط لقلب البطاقة" : "Click to flip"}
          </span>
        </button>
      </div>
    </div>
  );
}
