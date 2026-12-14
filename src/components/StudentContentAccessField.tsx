"use client";
import { useEffect, useId, useRef, useState } from 'react';
import { useLanguage } from '@/contexts/LanguageContext';
import { apiFetch, API_URL } from '@/lib/api';
import { contentGrades, contentKinds, excludedKinds, emptyContentScope, normalizeContentScope, hasContentSelection, type StudentContentScope } from '@/lib/studentContentScope';

type Item = { id: string; title: string; kind: keyof typeof contentKinds; context?: string; included: boolean | null; parentId?: string; blockedByParent?: boolean };
export default function StudentContentAccessField({ checked, onChange, scope, onScopeChange, schoolId = '', defaultGrade = '', audience = 'STUDENT', unrestrictedTrial = false, onUnrestrictedTrialChange }: {
  checked: boolean; onChange: (checked: boolean) => void;
  scope: StudentContentScope | null; onScopeChange: (scope: StudentContentScope | null) => void;
  unrestrictedTrial?: boolean; onUnrestrictedTrialChange?: (enabled: boolean) => void;
  schoolId?: string; defaultGrade?: string; audience?: 'STUDENT' | 'TEACHER' | 'SCHOOL_ADMIN';
}) {
  const { language } = useLanguage(), hintId = useId(), ar = language === 'ar';
  const txt = (a: string, e: string) => ar ? a : e;
  const [query, setQuery] = useState(''), [kind, setKind] = useState('all'), [page, setPage] = useState(1);
  const [items, setItems] = useState<Item[]>([]), [labels, setLabels] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false), [error, setError] = useState(''), [retry, setRetry] = useState(0), [hasMore, setHasMore] = useState(false);
  const current = scope ? normalizeContentScope(scope) : { ...emptyContentScope(), allContent: true };
  const staff = audience !== 'STUDENT';
  const schoolFilter = staff ? current.schoolIds[0] || '' : schoolId || current.schoolIds[0] || '';
  const [sourceSchools, setSourceSchools] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    if (!staff) return;
    const abort = new AbortController();
    apiFetch(`${API_URL}/auth/schools`, { signal: abort.signal }).then(response => response.ok ? response.json() : []).then(data => { if (!abort.signal.aborted) setSourceSchools(Array.isArray(data) ? data : []); }).catch(() => {});
    return () => abort.abort();
  }, [staff]);
  const selectedKey = JSON.stringify(current);
  const previousSchool = useRef(schoolId);
  const names: Record<string, string> = ar
    ? { course: 'مقرر', lesson: 'درس', exam: 'امتحان / واجب', cluster: 'مجموعة مهارات', activity: 'نشاط', competition: 'مسابقة' }
    : { course: 'Course', lesson: 'Lesson', exam: 'Exam / assignment', cluster: 'Skills group', activity: 'Activity', competition: 'Competition' };

  useEffect(() => {
    const changed = previousSchool.current !== schoolId;
    previousSchool.current = schoolId;
    if (staff || !checked || (!schoolId && !changed)) return;
    const ids = schoolId ? [schoolId] : [];
    if (JSON.stringify(current.schoolIds) !== JSON.stringify(ids)) onScopeChange({ ...current, schoolIds: ids });
    setPage(1);
  }, [checked, schoolId]);

  useEffect(() => {
    if (!checked) return;
    const abort = new AbortController();
    apiFetch(`${API_URL}/admin/student-content/options`, {
      method: 'POST', signal: abort.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('super_admin_token')}` },
      body: JSON.stringify({ selected: current }),
    }).then(async response => { if (!response.ok) throw new Error(); return response.json(); })
      .then(data => { if (!abort.signal.aborted) setLabels(previous => ({ ...previous, ...Object.fromEntries(data.items.map((item: Item) => [`${item.kind}:${item.id}`, item.title])) })); })
      .catch(() => { /* Keep IDs when catalog labels are temporarily unavailable. */ });
    return () => abort.abort();
  }, [checked, selectedKey]);

  useEffect(() => {
    if (!checked) return;
    const abort = new AbortController();
    setLoading(true); setError('');
    const timeout = setTimeout(async () => {
      try {
        const response = await apiFetch(`${API_URL}/admin/student-content/options`, {
          method: 'POST', signal: abort.signal,
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('super_admin_token')}` },
          body: JSON.stringify({ includeHiddenLessons: unrestrictedTrial, q: query, kind, page, schoolId: schoolFilter, grades: current.grades, scope: { ...current, schoolIds: schoolFilter ? [schoolFilter] : [] } }),
        });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!abort.signal.aborted) {
          setItems(data.items); setHasMore(data.hasMore);
          setLabels(previous => ({ ...previous, ...Object.fromEntries(data.items.map((item: Item) => [`${item.kind}:${item.id}`, item.title])) }));
        }
      } catch { if (!abort.signal.aborted) { setItems([]); setError(txt('تعذر تحميل المحتوى.', 'Could not load content.')); } }
      finally { if (!abort.signal.aborted) setLoading(false); }
    }, 300);
    return () => { clearTimeout(timeout); abort.abort(); };
  }, [checked, selectedKey, schoolFilter, query, kind, page, retry, ar, unrestrictedTrial]);

  const changeGrade = (grade: string) => {
    setPage(1);
    onScopeChange({ ...current, courseIds: [], lessonIds: [], examIds: [], clusterIds: [], activityIds: [], competitionIds: [], allContent: false, grades: current.grades.includes(grade) ? current.grades.filter(value => value !== grade) : [...current.grades, grade] });
  };
  const setIncluded = (item: Item, include: boolean) => {
    const key = contentKinds[item.kind], except = excludedKinds[item.kind];
    const next = { ...current, [key]: include ? [...new Set([...current[key], item.id])] : current[key].filter(id => id !== item.id),
      [except]: include ? current[except].filter(id => id !== item.id) : [...new Set([...current[except], item.id])] };
    onScopeChange(next);
  };
  const includeAll = () => onScopeChange({ ...emptyContentScope(), schoolIds: schoolFilter ? [schoolFilter] : [], grades: current.grades, allContent: !current.grades.length });

  return <div className="space-y-4 rounded-xl border border-current/15 p-3 sm:p-4">
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" checked={checked} onChange={event => {
        onChange(event.target.checked);
        onScopeChange(event.target.checked ? { ...emptyContentScope(), schoolIds: schoolId ? [schoolId] : [], grades: defaultGrade ? [defaultGrade] : [], allContent: !defaultGrade } : null);
      }} aria-describedby={hintId} className="mt-0.5 size-4 shrink-0 accent-blue-600" />
      <span className="min-w-0"><span className="block text-sm font-bold">{staff ? audience === 'TEACHER' ? txt('تفعيل المحتوى المعروض لحساب المدرس', 'Enable selected content for this teacher') : txt('تفعيل المحتوى المعروض لحساب مدير المدرسة', 'Enable selected content for this school administrator') : txt('تفعيل محتوى المدارس لحساب التجربة', 'Enable school content for a trial account')}</span><span id={hintId} className="mt-1 block text-xs leading-relaxed opacity-85">{staff ? txt('اختر المحتوى المتاح لهذا الحساب للعرض والتجربة. تفعيل حساب موجود يتطلب كلمة مرور جديدة.', 'Choose content this account can view and preview. Enabling an existing account requires a new password.') : txt('اختر المحتوى المتاح للطالب. تفعيل حساب موجود يتطلب كلمة مرور جديدة.', 'Choose student content. Enabling an existing account requires a new password.')}</span></span>
    </label>
    {checked && <>
      {!staff && onUnrestrictedTrialChange && <label className="flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-slate-800"><input type="checkbox" checked={unrestrictedTrial} onChange={event => onUnrestrictedTrialChange(event.target.checked)} className="mt-1 size-4 shrink-0" /><span><strong className="block text-sm">{txt('فتح جميع القيود لحساب التجربة', 'Unlock all restrictions for this trial account')}</strong><span className="mt-1 block text-xs leading-relaxed">{txt('يفتح المحتوى المختار دون قيود المواعيد أو كلمة مرور الاختبار أو عدد المحاولات، ويعرض نتيجة تجربته وإجاباته كاملة. المحاولات تجريبية ولا تدخل نتائج الطلاب أو ترتيبهم. تفعيل حساب موجود يتطلب كلمة مرور جديدة.', 'Opens selected content without dates, exam passwords or attempt limits and shows full feedback. Practice attempts are excluded from real student results and rankings. Enabling an existing account requires a new password.')}</span></span></label>}
      {staff && <label className="block space-y-2 text-sm font-bold"><span>{txt('مصدر المحتوى', 'Content source')}</span><select aria-label={txt('مصدر المحتوى', 'Content source')} className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-slate-800" value={schoolFilter} onChange={event => { onScopeChange({ ...current, schoolIds: event.target.value ? [event.target.value] : [] }); setPage(1); }}><option value="">{txt('كل المدارس', 'All schools')}</option>{sourceSchools.map(source => <option key={source.id} value={source.id}>{source.name}</option>)}</select></label>}
      <p className="rounded-lg bg-blue-500/10 p-2.5 text-xs font-bold">{schoolFilter ? txt('المحتوى مفلتر بالمدرسة المختارة.', 'Content is filtered to the selected school.') : txt('لم تُحدد مدرسة: المحتوى من جميع المدارس.', 'No school selected: content from all schools.')}</p>
      <fieldset className="flex flex-wrap gap-4 text-sm"><legend className="sr-only">{txt('نطاق المحتوى', 'Content scope')}</legend>
        <label className="flex items-center gap-2"><input type="radio" name={`${hintId}-mode`} checked={current.allContent} onChange={() => { onScopeChange({ ...current, allContent: true, grades: [] }); setPage(1); }} />{schoolFilter ? txt('كل محتوى المدرسة', 'All school content') : txt('كل المحتوى المنشور', 'All published content')}</label>
        <label className="flex items-center gap-2"><input type="radio" name={`${hintId}-mode`} checked={!current.allContent} onChange={() => { onScopeChange({ ...current, allContent: false, grades: current.grades.length ? current.grades : defaultGrade ? [defaultGrade] : [] }); setPage(1); }} />{txt('تحديد الصفوف والمحتوى', 'Select grades and content')}</label>
      </fieldset>
      <fieldset><legend className="mb-2 text-sm font-bold">{txt('الصفوف التي يظهر محتواها', 'Grades to include')}</legend>
        <div className="grid max-h-40 grid-cols-1 gap-2 overflow-y-auto rounded-lg border border-current/15 p-2 sm:grid-cols-2">
          {contentGrades.map((grade, index) => <label key={grade} className="flex cursor-pointer items-center gap-2 text-xs leading-5"><input type="checkbox" checked={current.grades.includes(grade)} onChange={() => changeGrade(grade)} />{ar ? grade : `Grade ${index + 1}`}</label>)}
        </div>
      </fieldset>
      <p className="text-xs leading-relaxed opacity-80">{txt('اختيار الصف يتيح محتواه الحالي والجديد داخل المدرسة المختارة تلقائيًا. استخدم «إزالة من العرض» لاستبعاد ما لا تريده. استبعاد مقرر يخفي دروسه وامتحاناته أيضًا.', 'Grades automatically include current and future content within the selected school. Remove items to exclude them. Removing a course also hides its lessons and exams.')}</p>
      <button type="button" onClick={includeAll} className="w-full rounded-lg bg-blue-600 px-3 py-2.5 text-sm font-bold text-white">{current.grades.length ? txt('إضافة كل محتوى الصفوف المختارة', 'Include all content for selected grades') : schoolFilter ? txt('إضافة كل محتوى المدرسة', 'Include all school content') : txt('إضافة كل المحتوى المنشور', 'Include all published content')}</button>
      <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[1fr_10rem]">
        <input aria-label={txt('ابحث باسم المحتوى', 'Search content by name')} placeholder={txt('اكتب اسم المقرر أو الدرس أو الامتحان…', 'Course, lesson or exam name…')} value={query} onChange={event => { setQuery(event.target.value); setPage(1); }} className="min-w-0 rounded-lg border border-slate-300 bg-white p-2.5 text-sm text-slate-800" />
        <select aria-label={txt('نوع المحتوى', 'Content type')} value={kind} onChange={event => { setKind(event.target.value); setPage(1); }} className="min-w-0 rounded-lg border border-slate-300 bg-white p-2.5 text-sm text-slate-800"><option value="all">{txt('كل الأنواع', 'All types')}</option>{Object.entries(names).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
      </div>
      <div className="max-h-64 space-y-1 overflow-y-auto rounded-lg border border-current/15 p-2" aria-live="polite">
        {loading ? <p className="p-2 text-xs">{txt('جاري البحث…', 'Searching…')}</p> : error ? <p role="alert" className="text-xs">{error} <button type="button" className="underline" onClick={() => setRetry(value => value + 1)}>{txt('إعادة المحاولة', 'Retry')}</button></p> : !items.length ? <p className="p-2 text-xs">{txt('لا يوجد محتوى مطابق للمدرسة والصفوف المختارة.', 'No content matches the selected school and grades.')}</p> : items.map(item => <div key={`${item.kind}:${item.id}`} className="flex items-center justify-between gap-3 rounded-lg p-2 text-sm">
          <span className="min-w-0 break-words">{item.title}<small className="block opacity-65">{names[item.kind]}{item.context ? ` · ${item.context}` : ''}</small></span>
          <button type="button" disabled={item.blockedByParent} onClick={() => setIncluded(item, !item.included)} aria-label={`${item.included ? txt('إزالة من العرض', 'Remove from view') : txt('إضافة', 'Add')}: ${item.title}`} className={`shrink-0 rounded-lg px-2 py-2 text-xs font-bold disabled:opacity-50 ${item.included ? 'bg-rose-500/10 text-rose-600' : 'bg-blue-500/10 text-blue-600'}`}>{item.blockedByParent ? txt('أعد المحتوى الرئيسي أولًا', 'Restore parent content first') : item.included ? txt('✓ مضاف · إزالة من العرض', '✓ Included · Remove') : txt('+ إضافة', '+ Add')}</button>
        </div>)}
      </div>
      <div className="flex items-center justify-between gap-3 text-xs"><button type="button" disabled={loading || page === 1} onClick={() => setPage(value => value - 1)} className="rounded-lg border px-3 py-2 disabled:opacity-40">{txt('السابق', 'Previous')}</button><span>{txt('صفحة', 'Page')} {page}</span><button type="button" disabled={loading || !hasMore} onClick={() => setPage(value => value + 1)} className="rounded-lg border px-3 py-2 disabled:opacity-40">{txt('التالي', 'Next')}</button></div>
      <div className="space-y-2" aria-label={txt('المحتوى المستبعد', 'Excluded content')}>
        {Object.entries(excludedKinds).flatMap(([itemKind, key]) => current[key].map(id => <div key={`${itemKind}:${id}`} className="flex items-center justify-between gap-3 rounded-lg bg-rose-500/10 p-2 text-xs"><span className="min-w-0 break-words">{names[itemKind]}: {labels[`${itemKind}:${id}`] || id}</span><button type="button" onClick={() => onScopeChange({ ...current, [key]: current[key].filter(value => value !== id) })} className="shrink-0 font-bold underline">{txt('إعادة إلى العرض', 'Restore')}</button></div>))}
      </div>
      {!hasContentSelection(scope) && <p className="text-xs font-bold text-rose-500">{txt('اختر صفًا أو أضف محتوى قبل الحفظ.', 'Choose a grade or content before saving.')}</p>}
    </>}
  </div>;
}
