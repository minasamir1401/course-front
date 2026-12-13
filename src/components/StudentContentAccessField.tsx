import { useId } from 'react';
import { useLanguage } from '@/contexts/LanguageContext';

export default function StudentContentAccessField({ checked, onChange }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const { language } = useLanguage();
  const hintId = useId();
  const ar = language === 'ar';

  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-current/15 p-3">
      <input
        type="checkbox"
        checked={checked}
        onChange={event => onChange(event.target.checked)}
        aria-describedby={hintId}
        className="mt-0.5 size-4 shrink-0 accent-blue-600"
      />
      <span>
        <span className="block text-sm font-bold">{ar ? 'تفعيل محتوى كل المدارس' : 'Enable all-school content'}</span>
        <span id={hintId} className="mt-1 block text-xs leading-relaxed opacity-85">
          {ar ? 'حساب طالب للتجربة يتيح المحتوى المنشور لكل المدارس والصفوف. تفعيل الخيار لحساب موجود يتطلب كلمة مرور جديدة.' : 'A trial student account can access published content across all schools and grades. Enabling this for an existing account requires a new password.'}
        </span>
      </span>
    </label>
  );
}
