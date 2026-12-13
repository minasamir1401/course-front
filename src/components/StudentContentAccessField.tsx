"use client";
import { useEffect, useId, useState } from 'react';
import { useLanguage } from '@/contexts/LanguageContext';
import { apiFetch, API_URL } from '@/lib/api';
import { contentGrades, contentKinds, emptyContentScope, scopeKeys, type StudentContentScope } from '@/lib/studentContentScope';

type Item = { id: string; title: string; kind: keyof typeof contentKinds; context?: string };
export default function StudentContentAccessField({ checked, onChange, scope, onScopeChange }: {
  checked: boolean; onChange: (checked: boolean) => void;
  scope: StudentContentScope | null; onScopeChange: (scope: StudentContentScope | null) => void;
}) {
  const { language } = useLanguage();
  const hintId = useId(), ar = language === 'ar';
  const [query, setQuery] = useState(''), [kind, setKind] = useState('all');
  const [items, setItems] = useState<Item[]>([]), [labels, setLabels] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false), [error, setError] = useState(''), [retry, setRetry] = useState(0);
  const selectedKey = JSON.stringify(scope);
  const names: Record<string, string> = ar ? { course: 'مقرر', lesson: 'درس', exam: 'امتحان / واجب', cluster: 'مجموعة مهارات', activity: 'نشاط', competition: 'مسابقة' } : { course: 'Course', lesson: 'Lesson', exam: 'Exam / assignment', cluster: 'Skills group', activity: 'Activity', competition: 'Competition' };
  useEffect(() => {
    if (!checked || !scope) return;
    const abort = new AbortController();
    const token = localStorage.getItem('super_admin_token');
    apiFetch(`${API_URL}/admin/student-content/options?selected=${encodeURIComponent(selectedKey)}`, { signal: abort.signal, headers: { Authorization: `Bearer ${token}` } })
      .then(async res => { if (!res.ok) throw new Error(); return res.json(); })
      .then(data => { if (!abort.signal.aborted) setLabels(previous => ({ ...previous, ...Object.fromEntries(data.items.map((item: Item) => [`${item.kind}:${item.id}`, item.title])) })); })
      .catch(() => { /* Keep selected IDs if catalog labels are temporarily unavailable. */ });
    return () => abort.abort();
  }, [checked, selectedKey]);
  useEffect(() => {
    if (!checked || !scope) return;
    const abort = new AbortController();
    setLoading(true); setError(''); setItems([]);
    const timeout = setTimeout(async () => {
      try {
        const token = localStorage.getItem('super_admin_token');
        const res = await apiFetch(`${API_URL}/admin/student-content/options?${new URLSearchParams({ q: query, kind })}`, { signal: abort.signal, headers: { Authorization: `Bearer ${token}` } });
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (!abort.signal.aborted) { setItems(data.items); setLabels(previous => ({ ...previous, ...Object.fromEntries(data.items.map((item: Item) => [`${item.kind}:${item.id}`, item.title])) })); }
      } catch { if (!abort.signal.aborted) setError(ar ? 'تعذر تحميل المحتوى.' : 'Could not load content.'); }
      finally { if (!abort.signal.aborted) setLoading(false); }
    }, 300);
    return () => { clearTimeout(timeout); abort.abort(); };
  }, [checked, scope !== null, query, kind, retry, ar]);
  const changeList = (key: keyof StudentContentScope, value: string) => {
    const next = scope || emptyContentScope();
    onScopeChange({ ...next, [key]: next[key].includes(value) ? next[key].filter(id => id !== value) : [...next[key], value] });
  };
  return <div className="space-y-4 rounded-xl border border-current/15 p-3 sm:p-4">
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" checked={checked} onChange={event => { onChange(event.target.checked); if (!event.target.checked) onScopeChange(null); }} aria-describedby={hintId} className="mt-0.5 size-4 shrink-0 accent-blue-600" />
      <span className="min-w-0"><span className="block text-sm font-bold">{ar ? 'تفعيل محتوى المدارس لحساب التجربة' : 'Enable school content for a trial account'}</span><span id={hintId} className="mt-1 block text-xs leading-relaxed opacity-85">{ar ? 'اختر كل المحتوى أو حدد الصفوف والعناصر المتاحة. تفعيل حساب موجود يتطلب كلمة مرور جديدة.' : 'Choose all content or select grades and items. Enabling an existing account requires a new password.'}</span></span>
    </label>
    {checked && <>
      <fieldset className="flex flex-wrap gap-4 text-sm"><legend className="sr-only">{ar ? 'نطاق المحتوى' : 'Content scope'}</legend>
        <label className="flex items-center gap-2"><input type="radio" name={`${hintId}-mode`} checked={!scope} onChange={() => onScopeChange(null)} />{ar ? 'كل المحتوى المنشور' : 'All published content'}</label>
        <label className="flex items-center gap-2"><input type="radio" name={`${hintId}-mode`} checked={!!scope} onChange={() => onScopeChange(emptyContentScope())} />{ar ? 'تحديد المحتوى' : 'Select content'}</label>
      </fieldset>
      {scope && <div className="space-y-4">
        <fieldset><legend className="mb-2 text-sm font-bold">{ar ? 'صفوف كاملة' : 'Whole grades'}</legend><div className="grid max-h-40 grid-cols-1 gap-2 overflow-y-auto rounded-lg border border-current/15 p-2 sm:grid-cols-2">{contentGrades.map((grade, index) => <label key={grade} className="flex cursor-pointer items-center gap-2 text-xs leading-5"><input type="checkbox" checked={scope.grades.includes(grade)} onChange={() => changeList('grades', grade)} />{ar ? grade : `Grade ${index + 1}`}</label>)}</div></fieldset>
        <p className="text-xs leading-relaxed opacity-80">{ar ? 'الصف يتيح محتواه الحالي والجديد. إضافة مقرر تتيح دروسه وامتحاناته؛ إضافة درس أو امتحان تتيح العنصر المحدد فقط. الاختيارات تتجمع مع بعضها.' : 'Grades include current and future content. A course includes its lessons and exams; a lesson or exam grants that item only. Selections are combined.'}</p>
        <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[1fr_10rem]"><input aria-label={ar ? 'ابحث باسم المحتوى' : 'Search content by name'} placeholder={ar ? 'اكتب اسم المقرر أو الدرس أو الامتحان…' : 'Course, lesson or exam name…'} value={query} onChange={event => setQuery(event.target.value)} className="min-w-0 rounded-lg border border-slate-300 bg-white p-2.5 text-sm text-slate-800" /><select aria-label={ar ? 'نوع المحتوى' : 'Content type'} value={kind} onChange={event => setKind(event.target.value)} className="min-w-0 rounded-lg border border-slate-300 bg-white p-2.5 text-sm text-slate-800"><option value="all">{ar ? 'كل الأنواع' : 'All types'}</option>{Object.entries(names).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
        <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-current/15 p-2" aria-live="polite">{loading ? <p className="p-2 text-xs">{ar ? 'جاري البحث…' : 'Searching…'}</p> : error ? <p role="alert" className="text-xs">{error} <button type="button" className="underline" onClick={() => setRetry(value => value + 1)}>{ar ? 'إعادة المحاولة' : 'Retry'}</button></p> : !items.length ? <p className="p-2 text-xs">{ar ? 'لا توجد نتائج.' : 'No results.'}</p> : items.map(item => {
          const added = scope[contentKinds[item.kind]].includes(item.id);
          return <button key={`${item.kind}:${item.id}`} type="button" aria-pressed={added} onClick={() => changeList(contentKinds[item.kind], item.id)} className="flex w-full items-center justify-between gap-3 rounded-lg p-2 text-start text-sm hover:bg-blue-500/10"><span className="min-w-0 break-words">{item.title}<small className="block opacity-65">{names[item.kind]}{item.context ? ` · ${item.context}` : ''}</small></span><span className="shrink-0 text-xs font-bold">{added ? (ar ? '✓ مضاف' : '✓ Added') : (ar ? '+ إضافة' : '+ Add')}</span></button>;
        })}</div>
        <div className="flex flex-wrap gap-2" aria-label={ar ? 'المحتوى المختار' : 'Selected content'}>{Object.entries(contentKinds).flatMap(([itemKind, key]) => scope[key].map(id => <button key={`${itemKind}:${id}`} type="button" onClick={() => changeList(key, id)} className="max-w-full break-words rounded-lg bg-blue-500/10 px-2.5 py-1.5 text-xs">{names[itemKind]}: {labels[`${itemKind}:${id}`] || id} <span aria-label={ar ? 'إزالة' : 'Remove'}>×</span></button>))}</div>
        {!scopeKeys.some(key => scope[key].length) && <p className="text-xs font-bold text-rose-500">{ar ? 'اختر صفاً واحداً أو عنصراً واحداً على الأقل قبل الحفظ.' : 'Select at least one grade or item before saving.'}</p>}
      </div>}
    </>}
  </div>;
}
