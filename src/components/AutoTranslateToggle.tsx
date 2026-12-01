"use client";

import React, { useEffect, useState } from "react";
import { Languages } from "lucide-react";
import {
  AUTO_TRANSLATE_EVENT,
  AUTO_TRANSLATE_STORAGE_KEY,
  getAutoTranslateEnabled,
  setAutoTranslateEnabled,
} from "@/lib/autoTranslatePreference";

export function useAutoTranslatePreference(): [boolean, (next: boolean) => void] {
  const [enabled, setEnabled] = useState<boolean>(() => getAutoTranslateEnabled());

  useEffect(() => {
    setEnabled(getAutoTranslateEnabled());

    const handleCustom = (event: Event) => {
      const detail = (event as CustomEvent<boolean>).detail;
      setEnabled(typeof detail === "boolean" ? detail : getAutoTranslateEnabled());
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === AUTO_TRANSLATE_STORAGE_KEY) {
        setEnabled(getAutoTranslateEnabled());
      }
    };

    window.addEventListener(AUTO_TRANSLATE_EVENT, handleCustom);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(AUTO_TRANSLATE_EVENT, handleCustom);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const update = (next: boolean) => {
    setAutoTranslateEnabled(next);
    setEnabled(Boolean(next));
  };

  return [enabled, update];
}

interface AutoTranslateToggleProps {
  language: string;
  className?: string;
  compact?: boolean;
}

export const AutoTranslateToggle: React.FC<AutoTranslateToggleProps> = ({
  language,
  className = "",
  compact = false,
}) => {
  const [enabled, setEnabled] = useAutoTranslatePreference();
  const isAr = language === "ar";

  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      onClick={() => {
        if (!enabled && !window.confirm(isAr
          ? "تفعيل الترجمة سيرسل النص، بما فيه أسئلة الامتحان وإجاباتها، إلى Google، وقد يُرسل إلى MyMemory كخدمة بديلة عند تعذّر الترجمة. ده بيحصل أثناء التعديل والحفظ والاستيراد. هل تريد التفعيل؟"
          : "Enabling translation sends text, including exam questions and answers, to Google and may send it to MyMemory as a fallback. This applies while editing, saving, and importing. Enable it?")) return;
        setEnabled(!enabled);
      }}
      title={
        isAr
          ? "عند التفعيل، يُرسل النص إلى Google للترجمة، وقد يُرسل إلى MyMemory كبديل. يشمل أسئلة الامتحان وإجاباتها أثناء التعديل والحفظ والاستيراد. متوقفة افتراضيًا."
          : "When enabled, text is sent to Google Translate and may be sent to MyMemory as a fallback, including exam questions and answers while editing, saving, and importing. Off by default."
      }
      className={`inline-flex items-center gap-2 rounded-xl border font-black transition-all cursor-pointer select-none shadow-xs ${
        compact ? "px-3 py-1.5 text-[11px]" : "px-3.5 py-2 text-xs"
      } ${
        enabled
          ? "bg-indigo-50 border-indigo-200 text-indigo-800 hover:bg-indigo-100"
          : "bg-slate-100 border-slate-200 text-slate-600 hover:bg-slate-200/70"
      } ${className}`}
    >
      <Languages className={`w-3.5 h-3.5 shrink-0 ${enabled ? "text-indigo-600" : "text-slate-400"}`} />
      <span className="whitespace-nowrap">
        {isAr ? "الترجمة الخارجية (عربي ⇄ إنجليزي)" : "External Translation (AR ⇄ EN)"}
      </span>
      <span
        className={`px-2 py-0.5 rounded-lg text-[10px] font-black transition-colors ${
          enabled
            ? "bg-indigo-600 text-white"
            : "bg-slate-300 text-slate-700"
        }`}
      >
        {isAr ? (enabled ? "مفعّل" : "متوقف") : enabled ? "ON" : "OFF"}
      </span>
    </button>
  );
};

export default AutoTranslateToggle;
