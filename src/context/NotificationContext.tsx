"use client";
import { useModalFocus } from "@/hooks/useModalFocus";
import { useLanguage } from "@/contexts/LanguageContext";

import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import { CheckCircle2, XCircle, AlertCircle, X, WifiOff, ServerCrash } from 'lucide-react';
import { offlineSync, captureOfflineOwner, type OfflineOwner } from '@/lib/offlineSync';

type ToastType = 'success' | 'error' | 'info';

interface Toast {
  id: string;
  message: string;
  type: ToastType;
}

interface NotificationContextType {
  showToast: (message: string, type?: ToastType) => void;
  confirm: (title: string, message: string) => Promise<boolean>;
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

const NON_QUEUEABLE_SUBSTRINGS = [
  '/auth/',
  '/analytics',
  '/health',
  '/logs',
  '/track',
  '/translate',
  '/notifications',
  '/ai',
  '/chat',
  '/media',
  '/upload',
  '/export',
  '/import',
  '/search',
  '/session',
  '/stats',
  '/ping',
];

const QUEUEABLE_PREFIXES = [
  '/api/courses',
  '/api/lessons',
  '/api/exams',
  '/api/questions',
  '/api/drafts',
  '/api/quizzes',
  '/api/assignments',
];

const isQueueableRequest = (url: string, method: string): boolean => {
  if (!['POST', 'PUT', 'PATCH'].includes(method)) return false;

  try {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
    const parsed = new URL(url, origin);
    const pathname = parsed.pathname;

    for (const ignored of NON_QUEUEABLE_SUBSTRINGS) {
      if (pathname.includes(ignored)) return false;
    }

    return QUEUEABLE_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  } catch {
    return false;
  }
};

const queueFailedWrite = async (input: RequestInfo | URL, init: RequestInit | undefined, url: string, owner: OfflineOwner | null) => {
  if (!owner || !owner.userId) return;

  const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
  if (!isQueueableRequest(url, method)) return;

  let body = typeof init?.body === 'string' ? init.body : '';
  if (!body && input instanceof Request) {
    try {
      body = await input.clone().text();
    } catch {
      return;
    }
  }
  if (!body) return;

  const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
  const savedHeaders: Record<string, string> = {};
  headers.forEach((value, key) => {
    savedHeaders[key] = value;
  });

  await offlineSync.enqueue({
    owner,
    url,
    method,
    headers: savedHeaders,
    body,
    label: `Pending ${method} ${new URL(url, window.location.origin).pathname}`,
  });
};

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const { language } = useLanguage();
  const modalRef = useRef<HTMLDivElement>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [confirmState, setConfirmState] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    resolve: (value: boolean) => void;
  } | null>(null);

  const [isOnline, setIsOnline] = useState(true);
  const [isBackendDown, setIsBackendDown] = useState(false);
  const backendDownRef = useRef(false);
  const consecutive502Ref = useRef(0);
  // Deduplication: track active toast messages to prevent spam
  const activeToastMessages = useRef<Set<string>>(new Set());

  const removeToast = useCallback((id: string, message: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    activeToastMessages.current.delete(message);
  }, []);

  const showToast = useCallback((message: string, type: ToastType = 'info') => {
    // Deduplicate: don't show the same message twice at the same time
    if (activeToastMessages.current.has(message)) return;
    activeToastMessages.current.add(message);

    const id = Math.random().toString(36).substring(2, 9);
    setToasts((prev) => [...prev, { id, message, type }]);

    // Auto remove after 5 seconds
    const timeoutId = setTimeout(() => {
      removeToast(id, message);
    }, 5000);

    return () => clearTimeout(timeoutId);
  }, [removeToast]);

  const confirm = useCallback((title: string, message: string) => {
    return new Promise<boolean>((resolve) => {
      setConfirmState({ isOpen: true, title, message, resolve });
    });
  }, []);

  const handleConfirm = (value: boolean) => {
    if (confirmState) {
      confirmState.resolve(value);
      setConfirmState(null);
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;

    setIsOnline(navigator.onLine);

    const handleOnline = () => {
      setIsOnline(true);
      showToast(
        localStorage.getItem('lms_lang') === 'en'
          ? 'Back online. Connection restored.'
          : 'تم استعادة الاتصال بالإنترنت بنجاح.',
        'success'
      );
    };

    const handleOffline = () => {
      setIsOnline(false);
      showToast(
        localStorage.getItem('language') === 'en'
          ? 'You are offline. Please check your network.'
          : 'تنبيه: أنت غير متصل بالإنترنت حالياً.',
        'error'
      );
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    if (!navigator.onLine) {
      showToast(
        localStorage.getItem('language') === 'en'
          ? 'Warning: You are currently offline. Edits may not be saved.'
          : 'تنبيه: أنت غير متصل بالإنترنت حالياً. قد لا يتم حفظ تعديلاتك.',
        'error'
      );
    }

    const originalFetch = window.fetch;
    window.fetch = async function (input, init) {
      const urlStr = typeof input === 'string' ? input : (input instanceof URL ? input.toString() : input.url);
      const isApiCall = urlStr.includes('/api/');
      const requestMethod = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
      const requestHeaders = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
      const owner = captureOfflineOwner(requestHeaders);
      const queueInput = input instanceof Request ? input.clone() : input;
      const queueFailure = async () => {
        if (requestHeaders.has('X-Offline-User-Id') || requestHeaders.has('X-Offline-Queue-Managed')) return;
        try {
          await queueFailedWrite(queueInput, init, urlStr, owner);
        } catch {
          showToast(localStorage.getItem('language') === 'en'
            ? 'Changes could not be saved locally. Keep this page open and download pending changes.'
            : 'تعذر حفظ التغييرات محلياً. لا تغلق الصفحة ونزّل نسخة من التغييرات.', 'error');
        }
      };

      if (!navigator.onLine && isApiCall) {
        await queueFailure();
        showToast(
          localStorage.getItem('language') === 'en'
            ? 'Offline mode: Cannot save or upload data.'
            : 'وضع عدم الاتصال: لا يمكن حفظ أو رفع البيانات حالياً.',
          'error'
        );
        throw new TypeError('Failed to fetch (offline)');
      }

      try {
        const response = await originalFetch(input, init);

        // A structured AI provider failure means our backend answered. It must
        // not label the whole site offline or imply edits need to be queued.
        let handledAiFailure = false;
        if (isApiCall && !response.ok && /\/api\/ai(?:\/|$)/.test(urlStr)) {
          try { const payload = await response.clone().json(); handledAiFailure = typeof payload.code === 'string' && /^(?:AI_|SPEECH_)/.test(payload.code); } catch { /* A real proxy outage is still handled below. */ }
        }

        // Only API failures indicate backend availability. A missing image, video, or
        // other static asset must not make the entire application look offline.
        if (isApiCall && response.status >= 500 && !handledAiFailure) {
          await queueFailure();
          if (response.status === 502 || response.status === 503 || response.status === 504) {
            consecutive502Ref.current++;
            if (consecutive502Ref.current >= 2 && !backendDownRef.current) {
            // Backend persistently down → show sticky banner
            backendDownRef.current = true;
            setIsBackendDown(true);
            } else if (consecutive502Ref.current === 1) {
            // First failure → toast only
            showToast(
              localStorage.getItem('language') === 'en'
                ? 'Server unreachable. Pending changes may require review.'
                : 'تعذّر الوصول للخادم. قد تحتاج التغييرات المعلقة إلى مراجعة.',
              'error'
            );
            }
          }
        } else if (isApiCall) {
          if (response.ok && offlineSync.getPending().length > 0) {
            void offlineSync.flush();
          }
          // Successful API call → reset backend-down state
          if (consecutive502Ref.current > 0 || backendDownRef.current) {
            consecutive502Ref.current = 0;
            if (backendDownRef.current) {
              backendDownRef.current = false;
              setIsBackendDown(false);
              showToast(
                localStorage.getItem('language') === 'en'
                  ? 'Server connection restored'
                  : 'تم استعادة الاتصال بالخادم بنجاح',
                'success'
              );
            }
          }
        }

        // Show server error messages for 4xx errors (not 502+)
        const isLessonProgressSave = requestMethod === 'POST' && /\/api\/progress\/lesson\/[^/?#]+(?:[?#]|$)/.test(urlStr)
          && requestHeaders.has('X-Offline-Queue-Managed');
        const isSilentBackgroundCheck = urlStr.includes('/api/notifications') || urlStr.includes('/api/learning/activity') || isLessonProgressSave;
        if (!response.ok && response.status >= 400 && response.status < 502 && isApiCall && !handledAiFailure && !isSilentBackgroundCheck) {
          const cloned = response.clone();
          try {
            const errorJson = await cloned.json();
            const serverErrorMessage = errorJson?.error || errorJson?.message || errorJson?.details;
            if (serverErrorMessage) {
              showToast(
                localStorage.getItem('language') === 'ar' || !localStorage.getItem('language')
                  ? `خطأ: ${serverErrorMessage}`
                  : `Error: ${serverErrorMessage}`,
                'error'
              );
            }
          } catch {}
        }

        return response;
      } catch (error: any) {
        const errMessage = error?.message || '';
        if (isApiCall && (
          errMessage.includes('Failed to fetch') ||
          errMessage.includes('NetworkError') ||
          errMessage.includes('Failed to reach backend')
        )) {
          await queueFailure();
          consecutive502Ref.current++;
          if (consecutive502Ref.current >= 2 && !backendDownRef.current) {
            backendDownRef.current = true;
            setIsBackendDown(true);
          } else {
            showToast(
              localStorage.getItem('language') === 'en'
                ? 'Connection lost. Check your network.'
                : 'فشل الاتصال: تعذّر الوصول للخادم.',
              'error'
            );
          }
        }
        throw error;
      }
    };

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.fetch = originalFetch;
    };
  }, [showToast]);

  // Periodic health check probe when backend is reported down to auto-recover immediately
  useEffect(() => {
    if (!isBackendDown) return;

    let isCancelled = false;
    const interval = setInterval(async () => {
      try {
        const res = await fetch('/api/health', { cache: 'no-store' });
        if (res.ok && !isCancelled) {
          setIsBackendDown(false);
          backendDownRef.current = false;
          consecutive502Ref.current = 0;
          showToast(
            localStorage.getItem('language') === 'en'
              ? 'Server connection restored'
              : 'تم استعادة الاتصال بالخادم بنجاح',
            'success'
          );
        }
      } catch {}
    }, 3000);

    return () => {
      isCancelled = true;
      clearInterval(interval);
    };
  }, [isBackendDown, showToast]);

  return (
    <NotificationContext.Provider value={{ showToast, confirm }}>
      {/* Backend Down Banner */}
      {isBackendDown && (
        <div className="fixed top-0 left-0 right-0 z-[10002] bg-gradient-to-r from-red-700/98 via-rose-700/98 to-red-700/98 backdrop-blur-md text-white shadow-2xl border-b border-red-400/20 animate-in slide-in-from-top duration-300">
          <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between gap-4" dir="rtl">
            <div className="flex items-center gap-3">
              <span className="flex h-3 w-3 relative flex-shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-200 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3 w-3 bg-red-200"></span>
              </span>
              <ServerCrash className="w-5 h-5 flex-shrink-0" />
              <p className="font-bold text-sm md:text-base leading-relaxed">
                {typeof window !== 'undefined' && localStorage.getItem('language') === 'en'
                  ? 'Backend server is down or unreachable. Some features may not work. Please wait or contact support.'
                  : 'خادم المنصة لا يستجيب حالياً. بعض الميزات قد لا تعمل. يرجى الانتظار أو التواصل مع الدعم.'}
              </p>
            </div>
            <button
              onClick={() => {
                setIsBackendDown(false);
                backendDownRef.current = false;
                consecutive502Ref.current = 0;
              }}
              className="px-4 py-1.5 bg-white/15 hover:bg-white/25 rounded-xl text-xs font-black transition-all border border-white/10 flex-shrink-0"
            >
              {typeof window !== 'undefined' && localStorage.getItem('language') === 'en' ? 'Dismiss' : 'إغلاق'}
            </button>
          </div>
        </div>
      )}

      {/* 🟠 Offline Banner */}
      {!isOnline && (
        <div className={`fixed top-0 left-0 right-0 z-[10001] bg-gradient-to-r from-amber-600/95 via-rose-600/95 to-amber-600/95 backdrop-blur-md text-white shadow-lg border-b border-white/10 animate-in slide-in-from-top duration-300 ${isBackendDown ? 'mt-12' : ''}`}>
          <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between gap-4 text-right" dir="rtl">
            <div className="flex items-center gap-3">
              <span className="flex h-3 w-3 relative">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3 w-3 bg-white"></span>
              </span>
              <WifiOff className="w-5 h-5 flex-shrink-0" />
              <p className="font-bold text-sm md:text-base leading-relaxed">
                {typeof window !== 'undefined' && localStorage.getItem('language') === 'en'
                  ? 'Offline Mode: You are not connected to the internet. Please check connection to prevent losing your progress.'
                  : 'وضع عدم الاتصال: أنت غير متصل بالإنترنت حالياً. يرجى التأكد من الاتصال لتفادي فقدان التعديلات.'}
              </p>
            </div>
            <button
              onClick={() => {
                if (typeof window !== 'undefined') {
                  setIsOnline(navigator.onLine);
                }
              }}
              className="px-4 py-1.5 bg-white/15 hover:bg-white/25 rounded-xl text-xs font-black transition-all border border-white/10"
            >
              {typeof window !== 'undefined' && localStorage.getItem('language') === 'en' ? 'Retry Connection' : 'إعادة محاولة الاتصال'}
            </button>
          </div>
        </div>
      )}

      {children}

      {/* Toast Container */}
      <div aria-live="polite" aria-atomic="false" className="fixed bottom-24 sm:bottom-6 start-3 sm:start-6 z-[9999] flex flex-col gap-3 max-w-md w-[calc(100%-1.5rem)] pointer-events-none">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`
              pointer-events-auto
              flex items-center justify-between gap-4 p-4 rounded-2xl border backdrop-blur-xl shadow-2xl animate-in slide-in-from-left duration-300
              ${toast.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : ''}
              ${toast.type === 'error' ? 'bg-rose-50 border-rose-200 text-rose-800' : ''}
              ${toast.type === 'info' ? 'bg-sky-50 border-sky-200 text-sky-800' : ''}
            `}
          >
            <div className="flex items-center gap-3">
              {toast.type === 'success' && <CheckCircle2 className="w-5 h-5 flex-shrink-0" />}
              {toast.type === 'error' && <XCircle className="w-5 h-5 flex-shrink-0" />}
              {toast.type === 'info' && <AlertCircle className="w-5 h-5 flex-shrink-0" />}
              <p className="font-bold text-sm leading-tight">{toast.message}</p>
            </div>
            <button
              aria-label={language === "ar" ? "إغلاق الإشعار" : "Dismiss notification"}
              onClick={() => removeToast(toast.id, toast.message)}
              className="p-1 hover:bg-white/5 rounded-lg transition-colors"
            >
              <X className="w-4 h-4 opacity-50 hover:opacity-100" />
            </button>
          </div>
        ))}
      </div>

      {/* Confirmation Modal */}
      {confirmState && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 rtl" dir="rtl">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm animate-in fade-in duration-300" onClick={() => handleConfirm(false)}></div>
          <div ref={modalRef} role="dialog" aria-modal="true" aria-labelledby="global-confirm-title" aria-describedby="global-confirm-message" tabIndex={-1} className="relative bg-white border border-slate-200 w-full max-w-md rounded-[32px] p-8 shadow-2xl animate-in zoom-in-95 duration-300">
            <div className="w-16 h-16 bg-red-500/10 text-red-500 rounded-2xl flex items-center justify-center mb-6">
              <AlertCircle className="w-8 h-8" />
            </div>
            <h3 id="global-confirm-title" className="text-2xl font-black text-slate-900 mb-2">{confirmState.title}</h3>
            <p id="global-confirm-message" className="text-slate-600 font-medium leading-relaxed mb-8">
              {confirmState.message}
            </p>
            <div className="grid grid-cols-2 gap-4">
              <button
                onClick={() => handleConfirm(false)}
                className="report-secondary"
              >
                إلغاء
              </button>
              <button
                onClick={() => handleConfirm(true)}
                className="py-4 rounded-2xl font-bold text-white bg-red-600 hover:bg-red-700 transition-all shadow-xl shadow-red-900/20"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}
    </NotificationContext.Provider>
  );
}

export function useNotification() {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error('useNotification must be used within a NotificationProvider');
  }
  return context;
}
