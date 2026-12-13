'use client';
import { useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useModalFocus } from '@/hooks/useModalFocus';
import { useLanguage } from '@/contexts/LanguageContext';

export default function AdminFormOverlay({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const container = useRef<HTMLDivElement>(null);
  const { language } = useLanguage();
  useModalFocus(true, container, onClose);
  return createPortal(
    <div dir={language === 'ar' ? 'rtl' : 'ltr'} className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-sm sm:p-6">
      <div ref={container} role="dialog" aria-modal="true" tabIndex={-1} aria-label={language === 'ar' ? 'بيانات المستخدم' : 'User details'} className="max-h-[calc(100dvh-1.5rem)] w-full max-w-2xl min-w-0 overflow-y-auto overscroll-contain rounded-2xl border border-slate-100 bg-white p-4 text-slate-800 shadow-2xl sm:max-h-[calc(100dvh-3rem)] sm:rounded-3xl sm:p-7">{children}</div>
    </div>, document.body
  );
}
