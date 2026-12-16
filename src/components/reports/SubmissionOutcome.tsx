"use client";
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { CheckCircle2, BookOpen } from 'lucide-react';
import { formatEgyptDateTime } from '@/lib/egyptTime';
const Confetti = dynamic(() => import('react-confetti'), { ssr: false });

export default function SubmissionOutcome({ submission, language }: { submission: any; language: string }) {
  const ar = language === 'ar', frozen = submission.historicalSnapshot === true;
  const [celebrate, setCelebrate] = useState(() => !submission.isPreview && frozen && submission.passed === true && typeof window !== 'undefined'
    && !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const txt = (a: string, e: string) => ar ? a : e;
  return <section className="bg-white border border-slate-200 rounded-[30px] p-6 shadow-sm mb-6" aria-label={txt('حالة النتيجة', 'Result status')}>
    {submission.isPractice && <p role="status" className="mb-3 rounded-xl bg-amber-50 p-3 text-sm font-bold text-amber-900">{txt('محاولة تجريبية — محفوظة في حسابك ولا تدخل ترتيب الطلاب أو نتائجهم الفعلية.', 'Practice attempt — saved to your account and excluded from real student results and rankings.')}</p>}
    {celebrate && <Confetti recycle={false} numberOfPieces={180} gravity={0.15} style={{ position: 'fixed', pointerEvents: 'none', zIndex: 60 }} onConfettiComplete={() => setCelebrate(false)} />}
    <div className="flex items-center gap-3 font-black text-lg text-slate-800">{submission.passed ? <CheckCircle2 className="text-emerald-700" /> : <BookOpen className="text-indigo-700" />}
      {frozen && typeof submission.passed === 'boolean' ? submission.passed ? txt('اجتزت الامتحان، أحسنت!', 'You passed. Well done!') : txt('راجع إجاباتك واستعد للخطوة التالية', 'Review your answers and prepare for your next step') : txt('الدرجة المسجلة', 'Recorded grade')}
    </div>
    <p className="text-sm text-slate-600 mt-3">{submission.isPreview ? txt('وقت المعاينة:', 'Preview generated:') : txt('موعد التسليم:', 'Submitted:')} {formatEgyptDateTime(submission.createdAt, language)}</p>
    {frozen && <p className="text-sm text-slate-600 mt-2">{submission.isPreview ? txt('حد النجاح:', 'Pass threshold:') : txt('حد النجاح وقت التسليم:', 'Pass threshold at submission:')} {submission.exam?.passingScore ?? '—'}% · {txt('الإجابات الصحيحة:', 'Correct answers:')} {submission.correctAnswers ?? '—'} / {submission.totalQuestions ?? '—'}</p>}
    {!frozen && <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-2xl p-4 mt-4">{txt('سجل قديم: نعرض الدرجة المحفوظة. لا تتوفر نسخة مؤكدة من الأسئلة وحد النجاح وقت التسليم، ولا يُعاد تصحيح النتيجة عند فتحها.', 'Legacy record: the saved grade is displayed. Original questions and the pass threshold were not captured; opening this result does not regrade it.')}</p>}
  </section>;
}
