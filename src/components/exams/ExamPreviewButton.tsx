"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import { X } from "lucide-react";

const TakeExamPlayer = dynamic(() => import("@/app/exams/[id]/TakeExamPlayer"));

type Props = {
  examId: string;
  subExamId: string;
  language: string;
  className: string;
  children: ReactNode;
};

export default function ExamPreviewButton({ examId, subExamId, language, className, children }: Props) {
  const ar = language === "ar";
  const label = ar ? "معاينة الاختبار" : "Preview exam";
  const closeLabel = ar ? "إغلاق المعاينة" : "Close preview";
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closePreview = () => dialogRef.current?.close();

  useEffect(() => {
    if (!open) return;
    dialogRef.current?.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = overflow; };
  }, [open]);

  return <>
    <button ref={triggerRef} type="button" title={label} aria-label={label} aria-haspopup="dialog"
      disabled={!examId || !subExamId} className={className} onClick={() => setOpen(true)}>{children}</button>
    {open && createPortal(<dialog ref={dialogRef} aria-label={label} dir={ar ? "rtl" : "ltr"}
      className="fixed inset-0 m-auto h-[96dvh] max-h-none w-[min(96vw,90rem)] max-w-none overflow-auto overscroll-contain rounded-2xl bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/60"
      onSubmit={(event) => event.stopPropagation()}
      onClose={() => { setOpen(false); triggerRef.current?.focus(); }}>
      <header className="sticky top-0 z-50 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-3">
        <strong>{label}</strong>
        <button type="button" onClick={closePreview} className="inline-flex items-center gap-2 rounded-xl bg-slate-100 px-3 py-2 font-semibold">
          <X size={18} aria-hidden="true" />{closeLabel}
        </button>
      </header>
      <TakeExamPlayer id={examId} subExamId={subExamId} isPreviewMode onClosePreview={closePreview} />
    </dialog>, document.body)}
  </>;
}
