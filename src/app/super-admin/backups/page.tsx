"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import DashboardLayout from "@/components/DashboardLayout";
import { Database, Plus, Trash2, Download, Upload, RefreshCw, Calendar, HardDrive, ShieldAlert, CheckCircle2, AlertTriangle, FileJson, Loader2, ArrowLeft, ShieldCheck, HelpCircle, Archive, Search } from 'lucide-react';
import { useNotification } from "@/context/NotificationContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiFetch, API_URL } from "@/lib/api";
import BackupExplorerModal from "@/components/modals/BackupExplorerModal";
import styles from './BackupsPage.module.css';

interface BackupFile {
  name: string;
  size: number;
  createdAt: string;
  version?: string;
  isCloud?: boolean;
  type?: string;
}

function isBundledArchiveBackup(backup: BackupFile) {
  return (
    backup.type === 'ARCHIVE' ||
    backup.name.includes('مجمع') ||
    backup.name.includes('consolidated') ||
    backup.name.startsWith('backup_50_hours') ||
    backup.name.startsWith('all-backups')
  );
}

const isR2Backup = (backup: BackupFile) => backup.type === 'R2_FULL_SYSTEM';

function getDailyBackupDay(filename: string) {
  return (/^backup-daily-(\d{4}-\d{2}-\d{2})\.zip$/.exec(filename)
    ?? /^r2-daily-(\d{4}-\d{2}-\d{2})\.zip\.age$/.exec(filename))?.[1];
}

export default function BackupsPage() {
  const { showToast } = useNotification();
  const { t, language } = useLanguage();
  const [backups, setBackups] = useState<BackupFile[]>([]);
  const [backupList, setBackupList] = useState<'daily' | 'other' | null>(null);
  const archiveBackups = backups.filter(isBundledArchiveBackup);
  const availableBackups = backups.filter(b => !isBundledArchiveBackup(b));
  const dailyBackups = availableBackups
    .filter(backup => getDailyBackupDay(backup.name))
    .sort((a, b) => getDailyBackupDay(b.name)!.localeCompare(getDailyBackupDay(a.name)!)
      || Number(isR2Backup(a)) - Number(isR2Backup(b)));
  const otherBackups = availableBackups.filter(backup => !getDailyBackupDay(backup.name));
  const showingDaily = (backupList ?? (dailyBackups.length > 0 ? 'daily' : 'other')) === 'daily';
  const individualBackups = showingDaily ? dailyBackups : otherBackups;
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState(false);
  const [creating, setCreating] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Easter egg states
  const [secretSequence, setSecretSequence] = useState("");
  const [showSecretInput, setShowSecretInput] = useState(false);
  const [secretInputValue, setSecretInputValue] = useState("");
  const showDeleteButton = secretInputValue.trim().toLowerCase() === "backups";

  // Bulk delete states
  const [selectedBackups, setSelectedBackups] = useState<string[]>([]);

  // Restore confirmation states
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [showDoubleConfirmModal, setShowDoubleConfirmModal] = useState(false);
  const [selectedBackup, setSelectedBackup] = useState<BackupFile | null>(null);
  const [confirmText, setConfirmText] = useState("");

  // Explorer states
  const [isExplorerOpen, setIsExplorerOpen] = useState(false);
  const [explorerTree, setExplorerTree] = useState<any[]>([]);
  const [explorerDetails, setExplorerDetails] = useState<any>(null);
  const [explorerFilename, setExplorerFilename] = useState("");
  const [explorerSource, setExplorerSource] = useState<'local' | 'cloud'>('local');
  const [liveCourses, setLiveCourses] = useState<{ id: string; title: string }[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const listRequest = useRef(0);
  const invalidateList = useCallback(() => { listRequest.current++; }, []);

  const fetchLiveCourses = async () => {
    try {
      const token = localStorage.getItem("super_admin_token") || localStorage.getItem("token");
      const res = await apiFetch(`${API_URL}/courses`, {
        headers: {
          "Authorization": `Bearer ${token}`
        }
      });
      if (res.ok) {
        const data = await res.json();
        setLiveCourses(data.courses || []);
      }
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    fetchLiveCourses();
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      setSecretSequence(prev => {
        const next = (prev + e.key.toLowerCase()).slice(-4);
        if (next === "mina") setShowSecretInput(true);
        return next;
      });
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const fetchBackups = useCallback(async () => {
    const request = ++listRequest.current;
    setLoading(true);
    setListError(false);
    try {
      const res = await apiFetch(`${API_URL}/admin/backup/list`, {
        cache: 'no-store', signal: AbortSignal.timeout(20000)
      });
      if (request !== listRequest.current) return;
      if (res.ok) {
        const data = await res.json();
        // The API returns { backups: [...] } or an array
        const list = Array.isArray(data) ? data : (data.backups || []);
        const mapped: BackupFile[] = list.map((b: any) => ({
          ...b,
          name: b.filename || b.name || "backup.json"
        }));
        setBackups([...new Map(mapped.map(backup => [backup.name, backup])).values()]);

      } else {
        setListError(true);
      }
    } catch (e) {
      console.error(e);
      if (request === listRequest.current) setListError(true);
    } finally {
      if (request === listRequest.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchBackups();
    return invalidateList;
  }, [fetchBackups, invalidateList]);

  const handleCreateBackup = async () => {
    setCreating(true);
    try {
      const token = localStorage.getItem("super_admin_token") || localStorage.getItem("token");
      const res = await apiFetch(`${API_URL}/admin/backup/create`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${token}`
        }
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        const filesCount = Number(data?.localUploadFiles || 0);
        showToast(
          language === 'ar'
            ? (filesCount > 0
                ? `تم عمل نسخة كاملة بالصور بنجاح (${filesCount} صورة/ملف مع قاعدة البيانات)`
                : "تم عمل نسخة كاملة بالصور وقاعدة البيانات بنجاح")
            : (filesCount > 0
                ? `Full backup created with ${filesCount} images and database`
                : "Full backup with images and database created successfully"),
          "success"
        );
        fetchBackups();
      } else {
        const data = await res.json().catch(() => ({}));
        showToast(data.error || (language === 'ar' ? "فشل في إنشاء النسخة الاحتياطية" : "Failed to create backup"), "error");
      }
    } catch (e) {
      console.error(e);
      showToast(language === 'ar' ? "فشل الاتصال بالخادم" : "Server communication failure", "error");
    } finally {
      setCreating(false);
    }
  };

  const handleDownloadBackup = async (filename: string) => {
    try {
      const url = `${API_URL}/admin/backup/download/${encodeURIComponent(filename)}`;
      
      // Programmatic download using <a> tag to bypass browser popup blockers
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", filename);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      showToast(
          language === 'ar' 
            ? `جاري تحميل ملف النسخة الاحتياطية: ${filename}` 
            : `Downloading backup file: ${filename}`, 
          "success"
      );
    } catch (e) {
      console.error(e);
      showToast(language === 'ar' ? "فشل تحميل الملف" : "Failed to download file", "error");
    }
  };

  const handleDownloadAllBackups = async () => {
    try {
      const url = `${API_URL}/admin/backup/download-all`;
      
      const link = document.createElement("a");
      link.href = url;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      showToast(
        language === 'ar' 
          ? "جاري تجهيز وتحميل جميع النسخ في ملف ZIP واحد..." 
          : "Preparing and downloading all backups as a single ZIP file...", 
        "success"
      );
    } catch (e) {
      console.error(e);
      showToast(language === 'ar' ? "فشل تحميل الملفات" : "Failed to download backups", "error");
    }
  };

  const handleDownloadFullWithMedia = async () => {
    try {
      const url = `${API_URL}/admin/backup/download-full-with-media`;
      
      const link = document.createElement("a");
      link.href = url;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      showToast(
        language === 'ar' 
          ? "جاري تجهيز وتحميل النسخة الشاملة مع الصور... قد يستغرق هذا بعض الوقت" 
          : "Preparing and downloading full backup with media... This may take some time", 
        "success"
      );
    } catch (e) {
      console.error(e);
      showToast(language === 'ar' ? "فشل تحميل الملفات" : "Failed to download backup", "error");
    }
  };
  const handleExplore = async (filename: string, source: 'local' | 'cloud' = 'local') => {
    try {
      const token = localStorage.getItem("super_admin_token") || localStorage.getItem("token");
      showToast(language === 'ar' ? "جاري قراءة محتويات النسخة..." : "Reading backup contents...", "success");
      const res = await apiFetch(`${API_URL}/admin/backup/explore`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
        body: JSON.stringify({ filename, source })
      });
      const data = await res.json();
      if (res.ok) {
        setExplorerTree(data.tree);
        setExplorerDetails(data.details || null);
        setExplorerFilename(filename);
        setExplorerSource(source);
        setIsExplorerOpen(true);
      } else {
        showToast(data.error || "Failed to explore backup", "error");
      }
    } catch (e) {
      console.error(e);
      showToast(language === 'ar' ? "فشل الاتصال بالخادم" : "Server error", "error");
    }
  };

  const handleSelectiveRestore = async (selections: any[]) => {
    try {
      const token = localStorage.getItem("super_admin_token") || localStorage.getItem("token");
      const res = await apiFetch(`${API_URL}/admin/backup/selective-restore`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
        body: JSON.stringify({ filename: explorerFilename, source: explorerSource, selections })
      });
      const data = await res.json();
      if (res.ok) {
        const addedCopies = Number(data?.createdAsNewCount || 0);
        const successMsg = addedCopies > 0
          ? (language === 'ar'
              ? `تمت الاستعادة بنجاح (تمت إضافة ${addedCopies} درس بمعرف جديد بجانب الموجود دون استبداله)`
              : `Restored successfully (${addedCopies} lesson(s) added with a new ID alongside existing lessons)`)
          : (language === 'ar' ? "تمت الاستعادة بنجاح!" : "Restored successfully!");
        showToast(successMsg, "success");
        setIsExplorerOpen(false);
      } else {
        showToast(data.error || "Failed to restore", "error");
      }
    } catch (e) {
      console.error(e);
      showToast(language === 'ar' ? "فشل الاتصال بالخادم" : "Server error", "error");
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith('.json') && !lowerName.endsWith('.zip')) {
      showToast(language === 'ar' ? "يجب اختيار ملف JSON أو ZIP فقط" : "Only JSON or ZIP backup files are allowed", "error");
      return;
    }
    const isZip = lowerName.endsWith('.zip');
    const maxBytes = (isZip ? 1024 : 100) * 1024 * 1024;
    if (file.size > maxBytes) {
      showToast(language === 'ar'
        ? (isZip ? 'حجم ملف ZIP يتجاوز الحد المسموح: 1 GiB.' : 'حجم ملف JSON يتجاوز الحد المسموح: 100 MiB.')
        : (isZip ? 'ZIP files must be 1 GiB or smaller.' : 'JSON files must be 100 MiB or smaller.'), 'error');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setUploading(true);
    const formData = new FormData();
    formData.append("file", file);

    try {
      const token = localStorage.getItem("super_admin_token") || localStorage.getItem("token");
      const res = await apiFetch(`${API_URL}/admin/backup/upload`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${token}`
        },
        body: formData
      });

      if (res.ok) {
        showToast(language === 'ar' ? "تم رفع النسخة الاحتياطية بنجاح" : "Backup uploaded successfully", "success");
        fetchBackups();
        // Automatically explore the uploaded file if it's JSON
        if (lowerName.endsWith('.json')) {
          handleExplore(file.name, 'local');
        }
      } else {
        const data = await res.json().catch(() => ({}));
        showToast(res.status === 413
          ? (language === 'ar' ? 'حجم النسخة يتجاوز حد الرفع. الحد: ZIP ‏1 GiB، وJSON ‏100 MiB.' : 'Backup exceeds the upload limit: ZIP 1 GiB; JSON 100 MiB.')
          : data.error || (language === 'ar' ? "فشل رفع النسخة الاحتياطية" : "Failed to upload backup"), "error");
      }
    } catch (e) {
      console.error(e);
      showToast(language === 'ar' ? "فشل الاتصال بالخادم" : "Server communication error", "error");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleSelectAll = () => {
    const deletableBackups = individualBackups.filter(backup => !isR2Backup(backup));
    if (selectedBackups.length === deletableBackups.length) {
      setSelectedBackups([]);
    } else {
      setSelectedBackups(deletableBackups.map(b => b.name));
    }
  };

  const handleSelectOldest = () => {
    const restorableBackups = individualBackups.filter(backup => !isR2Backup(backup) && !backup.name.endsWith('.zip'));
    const sorted = [...restorableBackups].sort((a, b) => {
      const dateA = new Date(a.createdAt || 0).getTime();
      const dateB = new Date(b.createdAt || 0).getTime();
      if (dateA && dateB) return dateA - dateB;
      return a.name.localeCompare(b.name);
    });
    
    const oldest50 = sorted.slice(0, 50).map(b => b.name);
    setSelectedBackups(oldest50);
  };

  const handleBulkDelete = async () => {
    if (selectedBackups.length === 0) return;
    if (!window.confirm(language === 'ar' ? `هل أنت متأكد من حذف ${selectedBackups.length} نسخة نهائياً؟` : `Are you sure you want to permanently delete ${selectedBackups.length} backups?`)) return;

    const token = localStorage.getItem("super_admin_token") || localStorage.getItem("token");
    let successCount = 0;
    
    try {
      await Promise.all(selectedBackups.map(async (filename) => {
        const res = await apiFetch(`${API_URL}/admin/backup/${encodeURIComponent(filename)}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok) successCount++;
      }));
      
      showToast(language === 'ar' ? `تم حذف ${successCount} نسخة بنجاح` : `Successfully deleted ${successCount} backups`, "success");
      setSelectedBackups([]);
      await fetchBackups();
    } catch (e) {
      console.error(e);
      showToast(language === 'ar' ? "خطأ أثناء الحذف المتعدد" : "Error during bulk delete", "error");
    }
  };

  const handleDeleteBackup = async (filename: string) => {
    if (!window.confirm(language === 'ar' ? "هل أنت متأكد من الحذف النهائي؟ لا يمكن التراجع عن هذه الخطوة." : "Are you sure you want to permanently delete this backup?")) return;
    
    try {
      const token = localStorage.getItem("super_admin_token") || localStorage.getItem("token");
      const res = await apiFetch(`${API_URL}/admin/backup/${encodeURIComponent(filename)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        showToast(language === 'ar' ? "تم حذف النسخة بنجاح" : "Backup deleted successfully", "success");
        await fetchBackups();
      } else {
        const data = await res.json();
        showToast(data.error || "فشل الحذف", "error");
      }
    } catch (e) {
      console.error(e);
      showToast("خطأ في الاتصال", "error");
    }
  };

  const startRestoreFlow = (backup: BackupFile) => {
    setSelectedBackup(backup);
    setShowConfirmModal(true);
  };

  const proceedToDoubleConfirm = () => {
    setShowConfirmModal(false);
    setShowDoubleConfirmModal(true);
    setConfirmText("");
  };

  const handleRestoreBackup = async () => {
    if (!selectedBackup) return;
    if (confirmText.toLowerCase() !== "restore") {
      showToast(language === 'ar' ? "الرجاء كتابة كلمة RESTORE للتأكيد" : "Please type RESTORE to confirm", "error");
      return;
    }

    setRestoring(true);
    setShowDoubleConfirmModal(false);

    try {
      const token = localStorage.getItem("super_admin_token") || localStorage.getItem("token");
      const res = await apiFetch(`${API_URL}/admin/backup/restore`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          filename: selectedBackup.name
        })
      });

      if (res.ok) {
        showToast(
          language === 'ar' 
            ? "تمت مزامنة البيانات من النسخة الاحتياطية بنجاح! جاري تحديث الصفحة..." 
            : "Backup data merged successfully! Reloading page...", 
          "success"
        );
        setTimeout(() => {
          window.location.reload();
        }, 3000);
      } else {
        const data = await res.json().catch(() => ({}));
        showToast(data.error || (language === 'ar' ? "فشل استعادة البيانات" : "Failed to restore database"), "error");
      }
    } catch (e) {
      console.error(e);
      showToast(language === 'ar' ? "فشل الاتصال بالخادم" : "Server communication failure", "error");
    } finally {
      setRestoring(false);
      setSelectedBackup(null);
    }
  };

  const formatSize = (bytes: number) => {
    if (!Number.isFinite(bytes) || bytes < 1) return '0 B';
    const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
    const unit = Math.min(Math.floor(Math.log2(bytes) / 10), units.length - 1);
    const size = bytes / 1024 ** unit;
    return size.toLocaleString(language === 'ar' ? 'ar-EG' : 'en-US', { maximumFractionDigits: 2 }) + ' ' + units[unit];
  };

  const formatDate = (dateStr: string) => {
    try {
      const d = new Date(dateStr);
      return d.toLocaleDateString(language === 'ar' ? 'ar-EG' : 'en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      , timeZone: 'Africa/Cairo' });
    } catch {
      return dateStr;
    }
  };

  return (
    <DashboardLayout>
      <div className={`${styles.page} p-6 md:p-10 space-y-10`} dir={language === 'ar' ? 'rtl' : 'ltr'}>
        
        {showSecretInput && (
          <div className="bg-red-50 border border-red-200 rounded-[28px] p-6 flex flex-col md:flex-row items-center gap-4 shadow-sm transition-all duration-500 animate-in fade-in zoom-in">
            <ShieldAlert className="w-10 h-10 text-red-500 shrink-0" />
            <div className="flex-1 space-y-1">
              <h4 className="text-red-800 font-black text-lg">{language === 'ar' ? "وضع الصلاحيات القصوى" : "Super Admin Override"}</h4>
              <p className="text-red-600 text-sm font-bold">
                {language === 'ar' 
                  ? "لقد قمت بتفعيل وضع الصلاحيات القصوى. اكتب كلمة المرور السريّة لتفعيل أزرار الحذف النهائي." 
                  : "You have unlocked the override mode. Enter the secret word to enable permanent deletion."}
              </p>
            </div>
            <input 
              type="password"
              value={secretInputValue}
              onChange={(e) => setSecretInputValue(e.target.value)}
              placeholder={language === 'ar' ? "اكتب هنا..." : "Type here..."}
              className="w-full md:w-64 bg-white border border-red-200 p-4 rounded-2xl text-sm outline-none focus:border-red-500 focus:ring-4 focus:ring-red-200 transition-all font-black text-center shadow-sm"
            />
          </div>
        )}

        {/* Header Block */}
        <div className={`${styles.hero} flex flex-col md:flex-row justify-between items-start md:items-center gap-6 bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 p-8 md:p-12 rounded-[40px] shadow-2xl relative overflow-hidden border border-slate-700/50`}>
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_30%,rgba(99,102,241,0.15),transparent)] pointer-events-none"></div>
          <div className={`${styles.heroCopy} space-y-3 z-10`}>
            <h1 className="text-3xl md:text-4xl font-black text-white flex items-center gap-4">
              <Database className="w-10 h-10 text-indigo-400 animate-pulse" />
              <span>{language === 'ar' ? "النسخ الاحتياطي والاستعادة" : "System Backup & Restore"}</span>
            </h1>
            <p className="text-slate-300 font-bold max-w-xl text-sm leading-relaxed">
              {language === 'ar'
                ? 'تبدأ النسخة التلقائية لقاعدة البيانات الساعة 3 صباحًا بتوقيت القاهرة. تُحفظ نسخة واحدة لكل يوم بدون ملفات الوسائط، وتبقى محفوظة بدون حذف تلقائي.'
                : 'The automatic database backup starts at 3:00 AM Cairo time. It keeps one archive per day without media files. Daily archives do not expire automatically.'}
            </p>
            <p className="text-slate-300 text-xs leading-relaxed">
              {language === 'ar'
                ? 'حد رفع النسخة: ZIP حتى 1 GiB، وJSON حتى 100 MiB. الرفع يحفظ الملف فقط ولا يستعيد البيانات.'
                : 'Upload limit: ZIP up to 1 GiB; JSON up to 100 MiB. Uploading stores the file without restoring data.'}
            </p>
          </div>
          <div className={`${styles.heroActions} flex flex-wrap gap-4 z-10 shrink-0`}>
            <input 
              type="file" 
              ref={fileInputRef} 
              style={{ display: 'none' }} 
              accept=".json,.zip" 
              onChange={handleFileUpload} 
            />
            <button 
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading || creating || restoring}
              className="bg-slate-800/80 hover:bg-slate-700/80 border border-slate-700 text-white font-bold px-6 py-4 rounded-2xl flex items-center gap-3 transition-all cursor-pointer backdrop-blur-md shadow-md text-sm active:scale-95 disabled:opacity-50"
            >
              {uploading ? <Loader2 className="w-5 h-5 animate-spin text-slate-300" /> : <Upload className="w-5 h-5 text-indigo-400" />}
              <span>{language === 'ar' ? "رفع نسخة احتياطية" : "Upload JSON/ZIP Backup"}</span>
            </button>
            <button 
              onClick={handleDownloadFullWithMedia}
              disabled={creating || uploading || restoring}
              className="bg-emerald-600/20 hover:bg-emerald-600 border border-emerald-500/50 hover:border-emerald-500 text-white font-bold px-6 py-4 rounded-2xl flex items-center gap-3 transition-all cursor-pointer backdrop-blur-md shadow-md text-sm active:scale-95 disabled:opacity-50 group"
            >
              <Download className="w-5 h-5 text-emerald-300 group-hover:text-white transition-colors" />
              <span>{language === 'ar' ? "تحميل نسخة شاملة بالصور" : "Download Full Backup (with Images)"}</span>
            </button>
            <button 
              onClick={handleCreateBackup}
              disabled={creating || uploading || restoring}
              className="min-[541px]:col-span-2 justify-center bg-indigo-600 hover:bg-indigo-700 text-white font-black px-6 py-4 rounded-2xl flex items-center gap-3 transition-all cursor-pointer shadow-lg shadow-indigo-500/20 text-sm active:scale-95 disabled:opacity-50"
            >
              {creating ? <Loader2 className="w-5 h-5 animate-spin" /> : <Plus className="w-5 h-5" />}
              <span>{language === 'ar' ? "عمل نسخة كاملة بالصور" : "Create Full Backup (with Images)"}</span>
            </button>
          </div>
        </div>

        {/* Dashboard Grid */}
        <div className={`${styles.workspace} grid grid-cols-1 lg:grid-cols-3 gap-8`}>
          
          {/* Backups List Area */}
          <div className={`${styles.individual} lg:col-span-2 space-y-6`}>
            <div className={`${styles.listHeading} flex justify-between items-center px-2`}>
              <h3 className="text-xl font-black text-slate-800 flex items-center gap-3">
                <HardDrive className="w-6 h-6 text-indigo-600" />
                <span>{language === 'ar' ? "ملفات النسخ المتوفرة" : "Available System Backups"} ({individualBackups.length})</span>
              </h3>
              <div className={`${styles.listTools} flex items-center gap-2`}>
                {showDeleteButton && selectedBackups.length > 0 && (
                  <button
                    onClick={handleBulkDelete}
                    className="bg-red-50 hover:bg-red-600 hover:text-white text-red-500 font-bold px-4 py-2.5 rounded-xl flex items-center gap-2 transition-all cursor-pointer border border-red-100 text-xs shadow-sm animate-in fade-in zoom-in"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>{language === 'ar' ? `حذف (${selectedBackups.length})` : `Delete (${selectedBackups.length})`}</span>
                  </button>
                )}
                {showDeleteButton && (
                  <button
                    onClick={handleSelectOldest}
                    className="bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold px-4 py-2.5 rounded-xl transition-all cursor-pointer border border-slate-200 text-xs shadow-sm"
                    title={language === 'ar' ? "يحدد أقدم 50 نسخة (بدون النسخ المضغوطة)" : "Selects oldest 50 backups (excluding ZIPs)"}
                  >
                    <span>{language === 'ar' ? "تحديد الأقدم (50)" : "Select Oldest (50)"}</span>
                  </button>
                )}
                {showDeleteButton && (
                  <button
                    onClick={handleSelectAll}
                    className="bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold px-4 py-2.5 rounded-xl transition-all cursor-pointer border border-slate-200 text-xs shadow-sm"
                  >
                    <span>{language === 'ar' ? "تحديد الكل" : "Select All"}</span>
                  </button>
                )}
                <button 
                  onClick={fetchBackups} 
                  disabled={loading}
                  aria-label={language === 'ar' ? "تحديث القائمة" : "Refresh List"}
                  className="p-3 text-slate-500 hover:text-indigo-600 hover:bg-slate-100 rounded-xl transition-all cursor-pointer border border-slate-100 bg-white"
                  title={language === 'ar' ? "تحديث القائمة" : "Refresh List"}
                >
                  <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {!loading && !listError && (dailyBackups.length > 0 || otherBackups.length > 0) && (
              <div role="group" aria-label={language === 'ar' ? 'نوع النسخ الاحتياطية' : 'Backup category'} className="flex flex-wrap gap-2">
                {([
                  ['daily', language === 'ar' ? 'النسخ اليومية' : 'Daily backups', dailyBackups.length],
                  ['other', language === 'ar' ? 'النسخ الأخرى' : 'Other backups', otherBackups.length],
                ] as const).map(([category, label, count]) => {
                  const selected = showingDaily === (category === 'daily');
                  return (
                    <button
                      key={category}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => {
                        setBackupList(category);
                        setSelectedBackups([]);
                      }}
                      className={"min-h-11 rounded-xl border px-4 py-2 text-sm font-bold " + (selected
                        ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50')}
                    >
                      {label} ({count})
                    </button>
                  );
                })}
              </div>
            )}

            {listError ? (
              <div role="alert" className={styles.listError}>
                <AlertTriangle size={24} aria-hidden="true"/>
                <p>{language === 'ar' ? 'تعذّر تحميل قائمة النسخ الاحتياطية. تحقق من الاتصال وحاول مرة أخرى.' : 'Unable to load the backup list. Check your connection and try again.'}</p>
                <button type="button" disabled={loading} onClick={() => void fetchBackups()}>{language === 'ar' ? 'إعادة المحاولة' : 'Try again'}</button>
              </div>
            ) : loading ? (
              <div role="status" className={`${styles.state} bg-white rounded-[35px] border border-slate-100 p-24 flex flex-col justify-center items-center gap-4 shadow-sm`}>
                <Loader2 className="w-12 h-12 text-indigo-600 animate-spin" />
                <span className="text-slate-400 font-bold">{language === 'ar' ? "جاري تحميل قائمة النسخ..." : "Fetching backups list..."}</span>
              </div>
            ) : individualBackups.length === 0 && availableBackups.length > 0 ? (
              <p className="rounded-2xl border border-slate-200 bg-white p-5 text-sm font-bold text-slate-600">
                {showingDaily
                  ? (language === 'ar' ? 'لم تُحفظ أي نسخة يومية بعد.' : 'No daily backups have been saved yet.')
                  : (language === 'ar' ? 'لا توجد نسخ أخرى.' : 'No other backups found.')}
              </p>
            ) : individualBackups.length === 0 ? (
              <div className={`${styles.state} bg-white rounded-[35px] border-4 border-dashed border-slate-100 p-24 flex flex-col justify-center items-center text-center gap-6 shadow-sm`}>
                <div className="w-20 h-20 bg-slate-50 rounded-[25px] flex items-center justify-center text-slate-200">
                  <Database className="w-10 h-10" />
                </div>
                <div>
                  <h4 className="text-xl font-black text-slate-800 mb-2">{language === 'ar' ? "لا يوجد أي نسخ احتياطية بعد" : "No backups found"}</h4>
                  <p className="text-slate-400 text-sm font-bold max-w-sm">
                    {language === 'ar' 
                      ? "ابدأ بإنشاء أول نسخة احتياطية لحماية بيانات النظام بالكامل والرجوع إليها عند الحاجة."
                      : "Create your first system checkpoint to safeguard application data and enable secure rollback capability."}
                  </p>
                </div>
                <button 
                  onClick={handleCreateBackup}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white font-black px-8 py-3.5 rounded-2xl flex items-center gap-2.5 transition-all cursor-pointer shadow-md"
                >
                  <Plus className="w-5 h-5" />
                  <span>{language === 'ar' ? "عمل نسخة كاملة بالصور" : "Create Full Backup (with Images)"}</span>
                </button>
              </div>
            ) : (
              <div className={`${styles.fileList} flex flex-col gap-4 max-h-[600px] overflow-y-auto custom-scrollbar pr-2`}>
                {individualBackups.map((backup) => {
                  const isR2 = isR2Backup(backup);
                  return (
                    <div 
                    key={backup.name} 
                    className={`${styles.fileCard} bg-white hover:bg-slate-50/50 border ${selectedBackups.includes(backup.name) ? 'border-red-400 ring-2 ring-red-100' : 'border-slate-100'} rounded-[28px] p-6 flex flex-col gap-4 shadow-sm hover:shadow-md transition-all duration-300 relative`}
                  >
                    <div className={`${styles.fileInfo} flex flex-col sm:flex-row items-start sm:items-center gap-5 w-full`}>
                      {showDeleteButton && !isR2 && (
                        <div className="absolute top-4 right-4 sm:relative sm:top-auto sm:right-auto sm:ml-2">
                          <input 
                            type="checkbox" 
                            className="w-5 h-5 rounded-md border-slate-300 text-red-500 focus:ring-red-500 cursor-pointer accent-red-500"
                            checked={selectedBackups.includes(backup.name)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedBackups(prev => [...prev, backup.name]);
                              } else {
                                setSelectedBackups(prev => prev.filter(name => name !== backup.name));
                              }
                            }}
                          />
                        </div>
                      )}
                      <div className="w-14 h-14 bg-indigo-50 text-indigo-600 rounded-[20px] flex items-center justify-center shrink-0">
                          {isR2 || backup.name.endsWith('.zip') ? <Archive className="w-7 h-7" /> : <FileJson className="w-7 h-7" />}
                      </div>
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <h4 className="text-lg font-black text-slate-800 break-words whitespace-normal" title={backup.name}>{backup.name}</h4>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-400 font-bold text-xs">
                          <span className="flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5" />
                            {formatDate(backup.createdAt)}
                          </span>
                          <span className="flex items-center gap-1.5">
                            <HardDrive className="w-3.5 h-3.5" />
                            {formatSize(backup.size)}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className={`${styles.fileActions} flex items-center gap-3 w-full pt-2`}>
                      {isR2 ? (
                        <div className="flex-1 bg-slate-50 text-slate-600 font-bold px-5 py-3 rounded-xl border border-slate-100 text-sm text-center">
                          {language === 'ar' ? 'نسخة مشفّرة على Cloudflare R2. حمّلها لاستعادتها باستخدام مفتاح age.' : 'Encrypted Cloudflare R2 backup. Download it to restore with your age key.'}
                        </div>
                      ) : (
                        <>
                          <button
                            onClick={() => handleExplore(backup.name, backup.isCloud ? 'cloud' : 'local')}
                            disabled={restoring || uploading || creating}
                            className="flex-1 bg-emerald-50 hover:bg-emerald-600 hover:text-white text-emerald-600 font-black px-5 py-3 rounded-xl transition-all cursor-pointer border border-emerald-100 text-sm active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2"
                          >
                            <Search className="w-4 h-4" />
                            {language === 'ar' ? "تصفح المحتويات" : "Explore Contents"}
                          </button>
                          <button
                            onClick={() => startRestoreFlow(backup)}
                            disabled={restoring}
                            className="flex-1 bg-indigo-50 hover:bg-indigo-600 hover:text-white text-indigo-600 font-black px-5 py-3 rounded-xl transition-all cursor-pointer border border-indigo-100 text-sm active:scale-95 disabled:opacity-50"
                          >
                            {language === 'ar' ? "استعادة شاملة" : "Full Restore"}
                          </button>
                        </>
                      )}
                      <button
                        onClick={() => handleDownloadBackup(backup.name)}
                        aria-label={language === 'ar' ? `تحميل ملف النسخة: ${backup.name}` : `Download file: ${backup.name}`}
                        className="bg-slate-100 hover:bg-indigo-50 hover:text-indigo-600 text-slate-600 p-3.5 rounded-xl transition-all cursor-pointer border border-transparent shrink-0"
                        title={language === 'ar' ? "تحميل ملف النسخة" : "Download File"}
                      >
                        <Download className="w-5 h-5" />
                      </button>
                      {showDeleteButton && !isR2 && (
                        <button
                          onClick={() => handleDeleteBackup(backup.name)}
                          className="bg-red-50 hover:bg-red-600 hover:text-white text-red-500 p-3.5 rounded-xl transition-all cursor-pointer border border-red-100 shrink-0 animate-in fade-in zoom-in"
                          title={language === 'ar' ? "حذف نهائي" : "Delete Permanently"}
                        >
                          <Trash2 className="w-5 h-5" />
                        </button>
                      )}
                    </div>
                  </div>

                )})}
              </div>
            )}
          </div>

          {/* Bundled Archives Area */}
          <div className={`${styles.archives} space-y-6`}>
            <h3 className="text-xl font-black text-slate-800 px-2 flex items-center gap-3">
              <Archive className="w-6 h-6 text-purple-600" />
              <span>{language === 'ar' ? "النسخ المجمعة" : "Bundled Archives"} ({archiveBackups.length})</span>
            </h3>
            <div className={`${styles.archiveBody} bg-gradient-to-b from-purple-50 to-indigo-50 border border-purple-100 rounded-[35px] p-6 shadow-sm min-h-[400px]`}>
              {loading || listError ? <p role="status">{language === 'ar' ? (loading ? 'جارٍ تحميل الأرشيف…' : 'القائمة غير متاحة حاليًا.') : (loading ? 'Loading archives…' : 'The list is currently unavailable.')}</p> : archiveBackups.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center gap-4 text-purple-300 opacity-80 pt-10">
                  <Archive className="w-16 h-16" />
                  <p className="font-bold text-sm text-purple-400">
                    {language === 'ar' ? "لا يوجد أرشيف مجمع حالياً" : "No bundled archives available"}
                  </p>
                </div>
              ) : (
                <div className={`${styles.fileList} flex flex-col gap-4 max-h-[600px] overflow-y-auto custom-scrollbar pr-2`}>
                  {archiveBackups.map((backup) => (
                    <div 
                      key={backup.name} 
                      className={`${styles.fileCard} bg-white hover:bg-purple-50/50 border ${selectedBackups.includes(backup.name) ? 'border-red-400 ring-2 ring-red-100' : 'border-purple-100'} rounded-[24px] p-5 flex flex-col gap-3 shadow-sm transition-all relative`}
                    >
                      <div className="flex items-center gap-3">
                        {showDeleteButton && (
                          <div className="absolute top-4 right-4 sm:relative sm:top-auto sm:right-auto sm:ml-1">
                            <input 
                              type="checkbox" 
                              className="w-5 h-5 rounded-md border-slate-300 text-red-500 focus:ring-red-500 cursor-pointer accent-red-500"
                              checked={selectedBackups.includes(backup.name)}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedBackups(prev => [...prev, backup.name]);
                                } else {
                                  setSelectedBackups(prev => prev.filter(name => name !== backup.name));
                                }
                              }}
                            />
                          </div>
                        )}
                        <div className="w-10 h-10 bg-purple-100 text-purple-600 rounded-xl flex items-center justify-center shrink-0">
                          <Archive className="w-5 h-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <h4 className="text-sm font-black text-slate-800 break-words whitespace-normal" title={backup.name}>{backup.name}</h4>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-400 font-bold text-[10px]">
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          {formatDate(backup.createdAt)}
                        </span>
                        <span className="flex items-center gap-1">
                          <HardDrive className="w-3 h-3" />
                          {formatSize(backup.size)}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 w-full">
                        <button
                          onClick={() => handleDownloadBackup(backup.name)}
                          className="flex-1 bg-purple-100 hover:bg-purple-600 hover:text-white text-purple-600 font-black px-4 py-2.5 rounded-xl transition-all flex items-center justify-center gap-2 text-xs border border-transparent"
                        >
                          <Download className="w-4 h-4" />
                          {language === 'ar' ? "تحميل الأرشيف" : "Download Archive"}
                        </button>
                        {showDeleteButton && (
                          <button
                            onClick={() => handleDeleteBackup(backup.name)}
                            className="bg-red-50 hover:bg-red-600 hover:text-white text-red-500 p-2.5 rounded-xl transition-all cursor-pointer border border-red-100 shrink-0 animate-in fade-in zoom-in"
                            title={language === 'ar' ? "حذف نهائي" : "Delete Permanently"}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 1. First Confirmation Modal */}
        {showConfirmModal && selectedBackup && (
          <div className={`${styles.modalOverlay} fixed inset-0 bg-[#0f0f1d]/70 backdrop-blur-md flex items-center justify-center p-6 z-[100] animate-in fade-in duration-300`}>
            <div className="bg-white rounded-[35px] border border-slate-100 w-full max-w-xl p-8 md:p-10 shadow-2xl relative space-y-8 animate-in zoom-in-95 duration-300">
              <div className="flex items-center gap-4 text-rose-600 bg-rose-50 p-6 rounded-[25px] border border-rose-100">
                <AlertTriangle className="w-10 h-10 shrink-0" />
                <div>
                  <h4 className="text-xl font-black">{language === 'ar' ? "تأكيد استعادة البيانات" : "Restore Database Checkpoint?"}</h4>
                  <p className="text-rose-700/60 font-semibold text-xs mt-1">{language === 'ar' ? "تحذير: هذا الإجراء سيقوم باستبدال قاعدة البيانات الحالية" : "Warning: This action will overwrite active data"}</p>
                </div>
              </div>
              <div className="space-y-4">
                <p className="text-slate-600 font-bold text-sm leading-relaxed">
                  {language === 'ar' 
                    ? `هل أنت متأكد من رغبتك في استعادة قاعدة البيانات بالكامل باستخدام ملف النسخة الاحتياطية:` 
                    : `Are you absolutely sure you want to restore the entire system state using this checkpoint:`}
                </p>
                <div className="bg-slate-50 border border-slate-100 p-4 rounded-xl font-mono text-xs font-bold text-slate-700 break-all select-all">
                  {selectedBackup.name}
                </div>
                <p className="text-slate-400 font-medium text-xs leading-relaxed">
                  {language === 'ar'
                    ? "سيتم دمج السجلات المطابقة وتحديثها بدون حذف الكورسات والدروس الحالية." 
                    : "Matching records will be merged and updated without deleting current courses or lessons."}
                </p>
              </div>
              <div className="flex gap-4 pt-2">
                <button
                  onClick={() => setShowConfirmModal(false)}
                  className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-black py-4 rounded-2xl transition-all cursor-pointer text-sm border border-slate-200/50"
                >
                  {language === 'ar' ? "إلغاء الأمر" : "Cancel"}
                </button>
                <button
                  onClick={proceedToDoubleConfirm}
                  className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white font-black py-4 rounded-2xl transition-all cursor-pointer text-sm shadow-lg shadow-indigo-100"
                >
                  {language === 'ar' ? "متابعة الاستعادة" : "Proceed"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 2. Double Confirmation Modal */}
        {showDoubleConfirmModal && selectedBackup && (
          <div className={`${styles.modalOverlay} fixed inset-0 bg-[#0f0f1d]/85 backdrop-blur-lg flex items-center justify-center p-6 z-[100] animate-in fade-in duration-300`}>
            <div className="bg-white rounded-[35px] border border-rose-200 w-full max-w-xl p-8 md:p-10 shadow-2xl relative space-y-8 animate-in zoom-in-95 duration-300">
              <div className="flex items-center gap-4 text-rose-600 bg-rose-50 p-6 rounded-[25px] border border-rose-100">
                <ShieldAlert className="w-12 h-12 shrink-0 animate-bounce" />
                <div>
                  <h4 className="text-xl font-black">{language === 'ar' ? "حماية أمان مشددة" : "High Security Confirmation Required"}</h4>
                  <p className="text-rose-700/60 font-semibold text-xs mt-1">{language === 'ar' ? "يرجى تأكيد رغبتك النهائية للتطبيق" : "Confirm database wipe & rollback"}</p>
                </div>
              </div>
              <div className="space-y-4">
                <label className="block text-slate-600 font-bold text-sm leading-relaxed">
                  {language === 'ar' 
                    ? `لتأكيد هذه العملية الخطيرة، يرجى كتابة الكلمة "restore" باللغة الإنجليزية في المربع أدناه:` 
                    : `To confirm this destructive action, please type the word "restore" in the box below:`}
                </label>
                <input 
                  type="text" 
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder="restore"
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-6 py-4 font-mono text-center text-lg outline-none focus:border-rose-500 focus:bg-white text-slate-800"
                />
              </div>
              <div className="flex gap-4 pt-2">
                <button
                  onClick={() => setShowDoubleConfirmModal(false)}
                  className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-black py-4 rounded-2xl transition-all cursor-pointer text-sm border border-slate-200/50"
                >
                  {language === 'ar' ? "إلغاء التراجع" : "Cancel Restore"}
                </button>
                <button
                  onClick={handleRestoreBackup}
                  disabled={confirmText.toLowerCase() !== "restore" || restoring}
                  className="flex-1 bg-rose-600 hover:bg-rose-700 disabled:bg-rose-300 text-white font-black py-4 rounded-2xl transition-all cursor-pointer text-sm shadow-lg shadow-rose-100"
                >
                  {restoring ? <Loader2 className="w-5 h-5 animate-spin mx-auto" /> : (language === 'ar' ? "تأكيد واستعادة الآن" : "Yes, Restore Now")}
                </button>
              </div>
            </div>
          </div>
        )}

      </div>

      <BackupExplorerModal
        isOpen={isExplorerOpen}
        onClose={() => setIsExplorerOpen(false)}
        treeData={explorerTree}
        details={explorerDetails}
        filename={explorerFilename}
        source={explorerSource}
        liveCourses={liveCourses}
        language={language as "ar" | "en"}
        onRestore={handleSelectiveRestore}
      />
    </DashboardLayout>
  );
}
