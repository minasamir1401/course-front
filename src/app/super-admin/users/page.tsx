"use client";
import AdminFormOverlay from '@/components/AdminFormOverlay';
import DirectoryPager from '@/components/DirectoryPager';
import { hasContentSelection, type StudentContentScope } from '@/lib/studentContentScope';
import StudentContentAccessField from '@/components/StudentContentAccessField';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';


import { apiFetch, API_URL } from '@/lib/api';
import React, { useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Users, Plus, Search, Shield, ShieldAlert, User, Trash2, Key, X, GraduationCap, School, Sparkles, Edit, Copy, Download, RefreshCw } from 'lucide-react';
import Link from "next/link";
import DashboardLayout from "@/components/DashboardLayout";
import { useNotification } from "@/context/NotificationContext";
import { Suspense } from 'react';
import { startImpersonation } from '@/lib/auth';
import { useLanguage } from "@/contexts/LanguageContext";

type UserRole = 'SCHOOL_ADMIN' | 'TEACHER' | 'STUDENT' | 'SUPER_ADMIN' | 'EXAM_SUPERVISOR';
const emptyUserForm = { name: '', username: '', password: '', schoolId: '', role: 'SCHOOL_ADMIN' as UserRole, grade: '', allStudentContent: false, unrestrictedTrial: false, studentContentScope: null as StudentContentScope | null };

export default function UsersManagement() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="animate-spin w-12 h-12 border-4 border-indigo-600 border-t-transparent rounded-full"></div>
      </div>
    }>
      <UsersManagementContent />
    </Suspense>
  );
}

function UsersManagementContent() {
  const router = useRouter();
  const { showToast, confirm } = useNotification();
  const { t, language } = useLanguage();
  const [users, setUsers] = useState<any[]>([]);
  const [schools, setSchools] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const search = useDebouncedValue(searchTerm);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, totalPages: 1 });
  const [listError, setListError] = useState('');
  const requestRef = React.useRef<AbortController | null>(null);
  const [activeTab, setActiveTab] = useState<UserRole | 'ALL' | 'EXPOSED_RESET'>('ALL');
  const [selectedSchool, setSelectedSchool] = useState<string>("ALL");
  const [selectedGrade, setSelectedGrade] = useState<string>("ALL");
  const [adminRole, setAdminRole] = useState<string | null>(null);
  const [currentAdminId, setCurrentAdminId] = useState<string | null>(null);
  const [selectedUsers, setSelectedUsers] = useState<string[]>([]);
  const [exposedAccounts, setExposedAccounts] = useState<any[]>([]);
  const [exposedSummary, setExposedSummary] = useState<{
    total: number;
    byRole: Record<string, number>;
    byState?: Record<string, number>;
    adminsAffected: number;
    superAdminsAffected: number;
    schoolAdminsAffected: number;
  }>({ total: 0, byRole: {}, adminsAffected: 0, superAdminsAffected: 0, schoolAdminsAffected: 0 });
  const exposedLabel = (state: unknown) => {
    if (state === 'BACKUP_ID') return language === 'ar' ? 'المعرّف موجود في النسخة المكشوفة' : 'Account ID found in exposed backup';
    if (state === 'EXPOSED_HASH') return language === 'ar' ? 'هاش كلمة المرور مكشوف' : 'Known exposed password hash';
    return language === 'ar' ? 'يلزم إعادة تعيين كلمة المرور' : 'Password reset required';
  };
  const [resetModalUser, setResetModalUser] = useState<any>(null);
  const [resetPasswordInput, setResetPasswordInput] = useState("");
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [generatedCredential, setGeneratedCredential] = useState<{ username: string; password: string } | null>(null);
  const [bulkCredentials, setBulkCredentials] = useState<any[] | null>(null);

  useEffect(() => {
    try {
      const storedUser = JSON.parse(localStorage.getItem('super_admin_user') || 'null');
      setAdminRole(storedUser?.role || localStorage.getItem('admin_role'));
      setCurrentAdminId(storedUser?.id || null);
    } catch {
      setAdminRole(localStorage.getItem('admin_role'));
    }
  }, []);

  // Modal states
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formData, setFormData] = useState(emptyUserForm);
  const requiresSchool = formData.role !== 'SUPER_ADMIN' && !(formData.role === 'STUDENT' && formData.allStudentContent);

  const searchParams = useSearchParams();
  const roleParam = searchParams.get('role');

  useEffect(() => {
    const token = localStorage.getItem("super_admin_token");
    if (!token) {
      router.push("/super-admin/login");
      return;
    }
    
    if (roleParam) {
      setActiveTab(roleParam as any);
    } else {
      setActiveTab('ALL');
    }

    fetchData();
  }, [router, roleParam]);

  useEffect(() => { setPage(1); }, [search, activeTab, selectedSchool, selectedGrade]);
  useEffect(() => {
    if (activeTab === 'EXPOSED_RESET') {
      void fetchExposedAccounts();
      return;
    }
    void fetchData();
    return () => requestRef.current?.abort();
  }, [page, search, activeTab, selectedSchool, selectedGrade]);
  useEffect(() => { void fetchExposedAccounts(); }, []);

  useEffect(() => { setSelectedUsers([]); }, [page, search, activeTab, selectedSchool, selectedGrade]);

  const fetchExposedAccounts = async () => {
    const token = localStorage.getItem("super_admin_token");
    if (!token) return;
    try {
      const res = await apiFetch(`${API_URL}/admin/users/exposed-reset?includeHashes=true`, {
        headers: { "Authorization": `Bearer ${token}` },
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await res.json();
      setExposedAccounts(Array.isArray(data.accounts) ? data.accounts : []);
      if (data.summary) setExposedSummary(data.summary);
    } catch {
      // Ignore transient summary errors on main directory load
    }
  };

  const fetchData = async () => {
    setListError('');
    requestRef.current?.abort();
    const currentRequest = new AbortController(); requestRef.current = currentRequest;
    const roleFilter = activeTab === 'ALL' || activeTab === 'EXPOSED_RESET' ? '' : activeTab;
    const directoryQuery = new URLSearchParams({ excludeSuperAdmin: 'true', page: String(page), limit: '25', search, role: roleFilter, schoolId: selectedSchool === 'ALL' ? '' : selectedSchool, grade: selectedGrade === 'ALL' ? '' : selectedGrade });
    setIsLoading(true);
    const token = localStorage.getItem("super_admin_token");
    try {
      const [usersRes, schoolsRes] = await Promise.all([
        apiFetch(API_URL + "/admin/users?" + directoryQuery, { headers: { "Authorization": `Bearer ${token}` }, signal: currentRequest.signal }),
        apiFetch(API_URL + "/admin/schools", { headers: { "Authorization": `Bearer ${token}` } })
      ]);

      if (!usersRes.ok) throw new Error('Could not load directory');
      if (usersRes.ok) {
        const data = await usersRes.json();
        if (currentRequest.signal.aborted) return;
        setUsers(data.users || []); setPagination(data.pagination);
      }
      if (schoolsRes.ok) {
        const data = await schoolsRes.json();
        setSchools(Array.isArray(data) ? data : (data.schools || []));
      }
    } catch (error) {
      if (!currentRequest.signal.aborted) setListError(language === 'ar' ? 'تعذر تحميل القائمة. أعد المحاولة.' : 'Could not load directory. Please retry.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.schoolId && requiresSchool) {
      showToast(t('usersPage.selectSchoolError') || 'Please select a school', 'error');
      return;
    }

    setIsSubmitting(true);
    const token = localStorage.getItem("super_admin_token");
    try {
      const res = await apiFetch(API_URL + "/admin/users", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({ ...formData, schoolId: formData.schoolId || null })
      });

      if (res.ok) {
        setIsModalOpen(false);
        setFormData(emptyUserForm);
        fetchData();
        showToast(t('usersPage.createSuccess') || 'User created successfully', 'success');
      } else {
        const data = await res.json();
        showToast(data.error || t('usersPage.createFail') || 'Failed to create user', 'error');
      }
    } catch (error) {
      showToast(t('usersPage.connError') || 'Connection error', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const [editModalOpen, setEditModalOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<any>(null);

  const openEditModal = (user: any) => {
    setSelectedUser(user);
    setFormData({
      name: user.name,
      username: user.username,
      password: "", // Leave empty unless changing
      schoolId: user.schoolId || "",
      role: user.role,
      grade: user.grade || "",
      allStudentContent: user.allStudentContent === true, unrestrictedTrial: user.unrestrictedTrial === true, studentContentScope: user.studentContentScope ?? null
    });
    setEditModalOpen(true);
  };

  const handleEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser) return;
    if (!formData.schoolId && requiresSchool) {
      showToast(t('usersPage.selectSchoolError') || 'Please select a school', 'error');
      return;
    }

    setIsSubmitting(true);
    const token = localStorage.getItem("super_admin_token");
    try {
      const payload: any = { ...formData, schoolId: formData.schoolId || null };
      if (!payload.password) delete payload.password; // Don't send empty password

      const res = await apiFetch(`${API_URL}/admin/users/${selectedUser.id}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        setEditModalOpen(false);
        fetchData();
        void fetchExposedAccounts();
        showToast(language === 'ar' ? 'تم تحديث المستخدم بنجاح' : 'User updated successfully', 'success');
      } else {
        const data = await res.json();
        showToast(data.error || (language === 'ar' ? 'فشل تحديث المستخدم' : 'Failed to update user'), 'error');
      }
    } catch (error) {
      showToast(t('usersPage.connError') || 'Connection error', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const openResetModal = (user: any) => {
    setResetModalUser(user);
    setResetPasswordInput("");
    setGeneratedCredential(null);
  };

  const handleResetExposedPassword = async (generate: boolean) => {
    if (!resetModalUser) return;
    if (!generate) {
      const minLen = resetModalUser.role === 'SUPER_ADMIN' ? 16 : 8;
      if (resetPasswordInput.length < minLen) {
        showToast(
          language === 'ar'
            ? `كلمة المرور يجب أن لا تقل عن ${minLen} حرفاً`
            : `Password must be at least ${minLen} characters`,
          'error'
        );
        return;
      }
    }
    setResetSubmitting(true);
    const token = localStorage.getItem("super_admin_token");
    try {
      const res = await apiFetch(`${API_URL}/admin/users/${resetModalUser.id}/reset-exposed-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify(generate ? { generate: true } : { password: resetPasswordInput }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || (language === 'ar' ? 'فشل إعادة تعيين كلمة المرور' : 'Failed to reset password'), 'error');
        return;
      }
      if (data.temporaryPassword) {
        setGeneratedCredential({ username: resetModalUser.username, password: data.temporaryPassword });
      } else {
        setResetModalUser(null);
      }
      showToast(language === 'ar' ? 'تم إعادة تعيين كلمة المرور بنجاح' : 'Password reset successfully', 'success');
      await Promise.all([fetchExposedAccounts(), activeTab !== 'EXPOSED_RESET' ? fetchData() : Promise.resolve()]);
    } catch {
      showToast(t('usersPage.connError') || 'Connection error', 'error');
    } finally {
      setResetSubmitting(false);
    }
  };

  const handleBulkResetExposed = async () => {
    const eligibleIds = filteredUsers
      .filter((u: any) => selectedUsers.includes(u.id) && u.id !== currentAdminId && u.role !== 'SUPER_ADMIN'
        && (activeTab === 'EXPOSED_RESET' ? u.bulkEligible !== false : u.exposedResetRequired || u.exposedCredentialDetected))
      .map((u: any) => u.id);
    if (eligibleIds.length === 0) return;

    const confirmed = await confirm(
      language === 'ar' ? 'تأكيد إعادة تعيين كلمات المرور' : 'Confirm Bulk Password Reset',
      language === 'ar'
        ? `سيتم توليد كلمة مرور عشوائية جديدة لـ ${eligibleIds.length} حساب وتعطيل الجلسات القديمة. متابعة؟`
        : `Generate unique random replacement passwords for ${eligibleIds.length} account(s)?`
    );
    if (!confirmed) return;

    const token = localStorage.getItem("super_admin_token");
    setResetSubmitting(true);
    try {
      const res = await apiFetch(`${API_URL}/admin/users/exposed-reset/bulk`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ userIds: eligibleIds }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || (language === 'ar' ? 'فشل إعادة التعيين الجماعي' : 'Bulk reset failed'), 'error');
        return;
      }
      setBulkCredentials(Array.isArray(data.credentials) ? data.credentials : []);
      setSelectedUsers([]);
      showToast(
        language === 'ar' ? `تم إعادة تعيين ${data.resetCount} حساب بنجاح` : `Reset ${data.resetCount} accounts`,
        'success'
      );
      await Promise.all([fetchExposedAccounts(), activeTab !== 'EXPOSED_RESET' ? fetchData() : Promise.resolve()]);
    } catch {
      showToast(t('usersPage.connError') || 'Connection error', 'error');
    } finally {
      setResetSubmitting(false);
    }
  };

  const downloadAffectedList = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      summary: exposedSummary,
      accounts: exposedAccounts.map(({ name, username, role, schoolName, resetState }) => ({ name, username, role, schoolName, resetState })),
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `exposed-reset-accounts-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const downloadResetResults = (rows: any[]) => {
    const accounts = rows.map(({ name, username, role, schoolName }) => ({ name, username, role, schoolName }));
    const url = URL.createObjectURL(new Blob([JSON.stringify({ generatedAt: new Date().toISOString(), accounts }, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `reset-results-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const copyTemporaryPassword = async (password: string) => {
    try {
      await navigator.clipboard.writeText(password);
      showToast(language === 'ar' ? 'اتنسخت كلمة المرور' : 'Password copied', 'success');
    } catch {
      showToast(language === 'ar' ? 'تعذّر النسخ للحافظة' : 'Could not copy the password', 'error');
    }
  };

  const handleSelectUser = (id: string) => {
    setSelectedUsers(prev => 
      prev.includes(id) ? prev.filter(userId => userId !== id) : [...prev, id]
    );
  };

  const isUserSelectable = (u: any) => (
    u.role !== 'SUPER_ADMIN' && (activeTab !== 'EXPOSED_RESET' || (u.id !== currentAdminId && u.bulkEligible !== false))
  );

  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      setSelectedUsers(filteredUsers.filter(isUserSelectable).map((u: any) => u.id));
    } else {
      setSelectedUsers([]);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedUsers.length === 0) return;
    const confirmed = await confirm(
      language === 'ar' ? 'تأكيد الحذف الجماعي' : 'Confirm Bulk Delete',
      language === 'ar' ? `هل أنت متأكد من حذف ${selectedUsers.length} مستخدم؟` : `Are you sure you want to delete ${selectedUsers.length} users?`
    );
    if (!confirmed) return;

    const token = localStorage.getItem("super_admin_token");
    try {
      await Promise.all(selectedUsers.map(id => 
        apiFetch(`${API_URL}/admin/users/${id}`, {
          method: "DELETE",
          headers: { "Authorization": `Bearer ${token}` }
        })
      ));
      
      setUsers(users.filter(u => !selectedUsers.includes(u.id)));
      setSelectedUsers([]);
      showToast(language === 'ar' ? 'تم حذف المستخدمين بنجاح' : 'Users deleted successfully', 'success');
    } catch (error) {
      showToast(t('usersPage.connError') || 'Connection error', 'error');
    }
  };

  const handleDeleteUser = async (id: string) => {
    const confirmed = await confirm(
      language === 'ar' ? 'تأكيد الحذف' : 'Confirm Delete',
      t('usersPage.deleteConfirm') || 'Are you sure you want to delete this user?'
    );
    
    if (!confirmed) return;

    const token = localStorage.getItem("super_admin_token");
    try {
      const res = await apiFetch(`${API_URL}/admin/users/${id}`, {
        method: "DELETE",
        headers: { "Authorization": `Bearer ${token}` }
      });

      if (res.ok) {
        setUsers(users.filter(u => u.id !== id));
        showToast(t('usersPage.deleteSuccess') || 'Deleted successfully', 'success');
      } else {
        const data = await res.json();
        showToast(data.error || t('usersPage.deleteFail') || 'Failed to delete', 'error');
      }
    } catch (error) {
      showToast(t('usersPage.connError') || 'Connection error', 'error');
    }
  };

  const handleImpersonate = async (user: any) => {
    const token = localStorage.getItem("super_admin_token");
    
    try {
      const res = await apiFetch(`${API_URL}/admin/impersonate/${user.id}`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${token}`,
          "Content-Type": "application/json"
        }
      });

      if (res.ok) {
        const data = await res.json();
        
        // Use the centralized helper to handle token switching
        startImpersonation(data.user, user.role);
        
        // Show success toast with dynamic template
        showToast(
          language === 'ar' 
            ? `تم تسجيل الدخول بنجاح كـ ${user.name}` 
            : `Successfully logged in as ${user.name}`, 
          'success'
        );

        // Redirect
        if (user.role === 'STUDENT') {
          router.push("/dashboard");
        } else if (user.role === 'SCHOOL_ADMIN' || user.role === 'TEACHER') {
          router.push("/school-admin");
        }
      } else {
        showToast(t('usersPage.impersonateFail') || 'Login failed', 'error');
      }
    } catch (error) {
      showToast(t('usersPage.connError') || 'Connection error', 'error');
    }
  };

  const sourceList = activeTab === 'EXPOSED_RESET' ? exposedAccounts : users;
  const filteredUsers = sourceList.filter((u: any) => {
    if (activeTab !== 'EXPOSED_RESET' && u.role === 'SUPER_ADMIN') return false;
    const q = searchTerm.toLowerCase();
    const matchesSearch = !q ||
      String(u.name || '').toLowerCase().includes(q) ||
      String(u.username || '').toLowerCase().includes(q) ||
      String(u.email || '').toLowerCase().includes(q);
    const matchesTab = activeTab === 'ALL' || activeTab === 'EXPOSED_RESET' || u.role === activeTab;
    const matchesSchool = selectedSchool === 'ALL' || u.schoolId === selectedSchool;
    const matchesGrade = selectedGrade === 'ALL' || u.grade === selectedGrade;
    
    return matchesSearch && matchesTab && matchesSchool && matchesGrade;
  });

  const GRADES = [
    "الصف الأول الابتدائي", "الصف الثاني الابتدائي", "الصف الثالث الابتدائي",
    "الصف الرابع الابتدائي", "الصف الخامس الابتدائي", "الصف السادس الابتدائي",
    "الصف الأول الإعدادي", "الصف الثاني الإعدادي", "الصف الثالث الإعدادي",
    "الصف الأول الثانوي", "الصف الثاني الثانوي", "الصف الثالث الثانوي"
  ];

  const getGradeName = (grade: string) => {
    if (language === 'ar') return grade;
    const translations: { [key: string]: string } = {
      "الصف الأول الابتدائي": "1st Elementary",
      "الصف الثاني الابتدائي": "2nd Elementary",
      "الصف الثالث الابتدائي": "3rd Elementary",
      "الصف الرابع الابتدائي": "4th Elementary",
      "الصف الخامس الابتدائي": "5th Elementary",
      "الصف السادس الابتدائي": "6th Elementary",
      "الصف الأول الإعدادي": "1st Middle School",
      "الصف الثاني الإعدادي": "2nd Middle School",
      "الصف الثالث الإعدادي": "3rd Middle School",
      "الصف الأول الثانوي": "1st High School",
      "الصف الثاني الثانوي": "2nd High School",
      "الصف الثالث الثانوي": "3rd High School"
    };
    return translations[grade] || grade;
  };

  const tabs = [
    { id: 'ALL', label: t('usersPage.all'), icon: Users },
    { id: 'SCHOOL_ADMIN', label: t('usersPage.schoolAdmins'), icon: Shield },
    { id: 'TEACHER', label: t('usersPage.teachers'), icon: User },
    { id: 'STUDENT', label: t('usersPage.students'), icon: GraduationCap },
    {
      id: 'EXPOSED_RESET',
      label: language === 'ar'
        ? `يلزم إعادة التعيين (${exposedSummary.total})`
        : `Reset Required (${exposedSummary.total})`,
      icon: ShieldAlert,
    },
  ];

  return (
    <DashboardLayout>
      <div className="min-w-0 space-y-10 text-slate-800" dir={language === 'ar' ? 'rtl' : 'ltr'}>
        
        {/* Header */}
        <div className="relative overflow-hidden rounded-[32px] bg-white border border-slate-100 shadow-sm p-8 sm:p-12">
          <div className="relative z-10 flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
            <div className="flex items-center gap-6">
              <div className="w-16 h-16 rounded-[20px] bg-gradient-to-br from-indigo-600 via-blue-600 to-indigo-700 flex items-center justify-center shadow-xl shadow-indigo-600/10">
                <Users className="w-8 h-8 text-white" />
              </div>
              <div>
                <h1 className="text-2xl sm:text-3.5xl font-black text-slate-900 tracking-tight mb-2">{t('usersPage.title')}</h1>
                <p className="text-slate-400 text-sm sm:text-base font-medium">{t('usersPage.subtitle')}</p>
              </div>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 w-full md:w-auto">
              {selectedUsers.length > 0 && (activeTab === 'EXPOSED_RESET' || filteredUsers.some((u: any) => selectedUsers.includes(u.id) && (u.exposedResetRequired || u.exposedCredentialDetected))) && (
                <button
                  onClick={() => void handleBulkResetExposed()}
                  disabled={resetSubmitting}
                  className="bg-amber-600 hover:bg-amber-700 text-white px-6 py-3 rounded-2xl font-bold flex items-center justify-center gap-2 transition-all shadow-xl shadow-amber-600/20 disabled:opacity-50 text-sm sm:text-base cursor-pointer"
                >
                  <RefreshCw className="w-5 h-5" />
                  {language === 'ar' ? `إعادة تعيين كلمات مرور المحددين (${selectedUsers.length})` : `Bulk Reset Passwords (${selectedUsers.length})`}
                </button>
              )}
              {selectedUsers.length > 0 && adminRole === 'SUPER_ADMIN' && activeTab !== 'EXPOSED_RESET' && (
                <button
                  onClick={handleBulkDelete}
                  className="bg-rose-500 hover:bg-rose-600 text-white px-6 py-3 rounded-2xl font-bold flex items-center justify-center gap-2 transition-all shadow-xl shadow-rose-500/20 hover:scale-105 active:scale-95 text-sm sm:text-base cursor-pointer"
                >
                  <Trash2 className="w-5 h-5" />
                  {language === 'ar' ? `حذف المحددين (${selectedUsers.length})` : `Delete Selected (${selectedUsers.length})`}
                </button>
              )}
              <button
                onClick={() => { setFormData(emptyUserForm); setIsModalOpen(true); }}
                className="bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-3 rounded-2xl font-bold flex items-center justify-center gap-2 transition-all shadow-xl shadow-indigo-600/10 hover:scale-105 active:scale-95 text-sm sm:text-base cursor-pointer w-full sm:w-auto"
              >
                <Plus className="w-5 h-5" />
                {t('usersPage.addUser')}
              </button>
            </div>
          </div>

          {/* Decorative Glowing Elements */}
          <div className="absolute top-0 right-0 w-full h-full opacity-10 pointer-events-none">
            <div className="absolute top-[-10%] right-[-10%] w-[40%] h-[60%] bg-purple-600 blur-[120px] rounded-full"></div>
            <div className="absolute bottom-[-10%] left-[-10%] w-[30%] h-[50%] bg-blue-600 blur-[100px] rounded-full"></div>
          </div>
        </div>



        {/* Exposed Credentials Alert Banner */}
        {exposedSummary.total > 0 && (
          <div className="rounded-3xl border border-amber-200 bg-amber-50/90 p-5 sm:p-6 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h2 className="text-base sm:text-lg font-black text-amber-950">
                  {language === 'ar'
                    ? `${exposedSummary.total} حساب محتاج إعادة تعيين كلمة المرور`
                    : `${exposedSummary.total} account(s) need a password reset`}
                </h2>
                <p className="text-xs sm:text-sm font-bold text-amber-900">
                  {language === 'ar'
                    ? `الأدمنز المتأثرون: ${exposedSummary.adminsAffected} (سوبر أدمن: ${exposedSummary.superAdminsAffected} | مدير مدرسة: ${exposedSummary.schoolAdminsAffected})`
                    : `Affected admins: ${exposedSummary.adminsAffected} (Super Admin: ${exposedSummary.superAdminsAffected} | School Admin: ${exposedSummary.schoolAdminsAffected})`}
                </p>
                <p className="text-xs text-amber-800 font-medium">
                  {Object.entries(exposedSummary.byRole).map(([r, count]) => `${r}: ${count}`).join(' | ')}
                </p>
                {exposedSummary.byState && <p className="text-xs font-semibold text-rose-700">
                  {Object.entries(exposedSummary.byState).map(([state, count]) => exposedLabel(state) + ' · ' + count).join('  |  ')}
                </p>}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('EXPOSED_RESET')}
                className="px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-black transition-all cursor-pointer"
              >
                {language === 'ar' ? 'عرض الحسابات المتأثرة' : 'Review Affected Accounts'}
              </button>
              <button
                type="button"
                onClick={downloadAffectedList}
                className="px-4 py-2.5 rounded-xl bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 text-xs sm:text-sm font-bold flex items-center gap-2 transition-all cursor-pointer"
              >
                <Download className="w-4 h-4" />
                {language === 'ar' ? 'تنزيل القائمة' : 'Download List'}
              </button>
            </div>
          </div>
        )}

        {/* Tabs & Filters */}
        <div className="space-y-6">
          {/* Tabs */}
          <div className="flex flex-wrap gap-2 mb-2 bg-slate-100 p-1.5 rounded-2xl w-fit border border-slate-200/50">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id as any)}
                  className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all ${
                    activeTab === tab.id 
                      ? "bg-white text-slate-950 shadow-sm" 
                      : "text-slate-500 hover:text-slate-900 hover:bg-white/50"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Filters Row */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-6 relative group">
              <Search className={`absolute ${language === 'ar' ? 'right-4' : 'left-4'} top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400 group-focus-within:text-indigo-600 transition-colors`} />
              <input
                type="text"
                placeholder={t('usersPage.searchPlaceholder')}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className={`w-full bg-white border border-slate-200 rounded-2xl py-3.5 ${language === 'ar' ? 'pr-12 pl-4' : 'pl-12 pr-4'} outline-none focus:bg-white focus:ring-4 focus:ring-indigo-100 focus:border-indigo-500 transition-all text-slate-900 font-medium shadow-sm`}
              />
            </div>

            <div className="md:col-span-3">
              <select
                value={selectedSchool}
                onChange={(e) => setSelectedSchool(e.target.value)}
                className="w-full bg-white border border-slate-200 rounded-2xl py-3.5 px-4 outline-none focus:ring-4 focus:ring-indigo-100 focus:border-indigo-500 transition-all text-slate-800 font-bold shadow-sm"
              >
                <option value="ALL">{t('usersPage.allSchools')}</option>
                {schools.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>

            {(activeTab === 'STUDENT' || activeTab === 'ALL') && (
              <div className="md:col-span-3">
                <select
                  value={selectedGrade}
                  onChange={(e) => setSelectedGrade(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-2xl py-3.5 px-4 outline-none focus:ring-4 focus:ring-indigo-100 focus:border-indigo-500 transition-all text-slate-800 font-bold shadow-sm"
                >
                  <option value="ALL">{language === 'ar' ? 'جميع الصفوف الدراسية' : 'All Grades'}</option>
                  <optgroup label={language === 'ar' ? "المرحلة الابتدائية" : "Elementary Stage"}>
                    {GRADES.slice(0, 6).map(g => <option key={g} value={g}>{getGradeName(g)}</option>)}
                  </optgroup>
                  <optgroup label={language === 'ar' ? "المرحلة الإعدادية" : "Middle School Stage"}>
                    {GRADES.slice(6, 9).map(g => <option key={g} value={g}>{getGradeName(g)}</option>)}
                  </optgroup>
                  <optgroup label={language === 'ar' ? "المرحلة الثانوية" : "High School Stage"}>
                    {GRADES.slice(9, 12).map(g => <option key={g} value={g}>{getGradeName(g)}</option>)}
                  </optgroup>
                </select>
              </div>
            )}
          </div>
        </div>

        {/* Add User Modal */}
        {isModalOpen && (
          <AdminFormOverlay onClose={() => setIsModalOpen(false)}>
              <div className="flex justify-between items-center mb-6">
                <h3 className="text-xl font-black text-slate-900">{t('usersPage.addModalTitle')}</h3>
                <button aria-label={language === 'ar' ? 'إغلاق' : 'Close'} onClick={() => setIsModalOpen(false)} className="w-10 h-10 rounded-full bg-slate-50 flex items-center justify-center text-slate-400 hover:text-slate-600 transition-colors"><X className="w-5 h-5" /></button>
              </div>
              <form onSubmit={handleAddUser} className="space-y-5" style={{ textAlign: language === 'ar' ? 'right' : 'left' }}>
                <div>
                  <label className="block text-sm font-bold text-slate-500 mb-2">{t('usersPage.fullName')}</label>
                  <input
                    type="text" required
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-slate-800 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-50 transition-all"
                    placeholder={language === 'ar' ? "مثال: أحمد محمد" : "e.g. John Doe"}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-bold text-slate-500 mb-2">{t('usersPage.username')}</label>
                    <input
                      type="text" required
                      value={formData.username}
                      onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-slate-800 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-50 transition-all"
                      placeholder="username"
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-bold text-slate-500 mb-2">{t('usersPage.password')}</label>
                    <input
                      type="text" required
                      value={formData.password}
                      onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-slate-800 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-50 transition-all"
                      placeholder="Password@123"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-bold text-slate-500 mb-2">{t('usersPage.role')}</label>
                  <select
                    value={formData.role}
                    onChange={(e) => setFormData({ ...formData, role: e.target.value as UserRole, allStudentContent: false, unrestrictedTrial: false, studentContentScope: null as StudentContentScope | null })}
                    className="w-full bg-white border border-slate-200 rounded-xl py-3 px-4 text-slate-800 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-50 transition-all"
                  >
                    <option value="SCHOOL_ADMIN">{t('usersPage.schoolAdmin')}</option>
                    <option value="TEACHER">{t('usersPage.teacher')}</option>
                    <option value="STUDENT">{t('usersPage.student')}</option>
                    <option value="EXAM_SUPERVISOR">{t('usersPage.examSupervisor')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-bold text-slate-500 mb-2">{t('usersPage.school')}</label>
                  <select
                    required={requiresSchool}
                    aria-label={t('usersPage.school')}
                    value={formData.schoolId}
                    onChange={(e) => setFormData({ ...formData, schoolId: e.target.value })}
                    className="w-full bg-white border border-slate-200 rounded-xl py-3 px-4 text-slate-800 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-50 transition-all"
                  >
                    <option value="">{t('usersPage.selectSchool')}</option>
                    {schools.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
                {formData.role === 'STUDENT' && (
                  <div>
                    <label className="block text-sm font-bold text-slate-500 mb-2">{t('usersPage.grade')}</label>
                    <select
                      value={formData.grade}
                      onChange={(e) => setFormData({ ...formData, grade: e.target.value })}
                      className="w-full bg-white border border-slate-200 rounded-xl py-3 px-4 text-slate-800 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-50 transition-all"
                    >
                      <option value="">{t('usersPage.selectGrade')}</option>
                      <optgroup label={language === 'ar' ? "المرحلة الابتدائية" : "Elementary Stage"}>
                        {GRADES.slice(0, 6).map(g => <option key={g} value={g}>{getGradeName(g)}</option>)}
                      </optgroup>
                      <optgroup label={language === 'ar' ? "المرحلة الإعدادية" : "Middle School Stage"}>
                        {GRADES.slice(6, 9).map(g => <option key={g} value={g}>{getGradeName(g)}</option>)}
                      </optgroup>
                      <optgroup label={language === 'ar' ? "المرحلة الثانوية" : "High School Stage"}>
                        {GRADES.slice(9, 12).map(g => <option key={g} value={g}>{getGradeName(g)}</option>)}
                      </optgroup>
                    </select>
                  </div>
                )}
                {(['STUDENT', 'TEACHER', 'SCHOOL_ADMIN'] as string[]).includes(formData.role) && <StudentContentAccessField unrestrictedTrial={formData.unrestrictedTrial} onUnrestrictedTrialChange={enabled => setFormData(current => ({ ...current, unrestrictedTrial: enabled }))} audience={formData.role as 'STUDENT' | 'TEACHER' | 'SCHOOL_ADMIN'} schoolId={formData.schoolId} defaultGrade={formData.grade} checked={formData.allStudentContent} scope={formData.studentContentScope} onScopeChange={studentContentScope => setFormData(current => ({ ...current, studentContentScope }))} onChange={checked => setFormData(current => ({ ...current, allStudentContent: checked, unrestrictedTrial: checked ? current.unrestrictedTrial : false }))} />}
                <button
                  disabled={isSubmitting || (formData.allStudentContent && !!formData.studentContentScope && !hasContentSelection(formData.studentContentScope))}
                  className="w-full bg-indigo-600 text-white font-black py-4 rounded-xl mt-6 transition-all hover:bg-indigo-700 disabled:opacity-50 shadow-xl shadow-indigo-600/10 active:scale-95"
                >
                  {isSubmitting ? t('usersPage.creatingBtn') : t('usersPage.createBtn')}
                </button>
              </form>
          </AdminFormOverlay>
        )}

        {/* Users Table / Grid (Highly Responsive) */}
        {isLoading ? (
          <div className="flex justify-center py-20">
            <div className="animate-spin w-12 h-12 border-4 border-indigo-600 border-t-transparent rounded-full"></div>
          </div>
        ) : (
          <>
            {/* Desktop Table View */}
            <div className="hidden lg:block min-w-0 max-w-full bg-white rounded-3xl border border-slate-100 overflow-hidden shadow-sm">
              <div className="overflow-x-auto">
                <table className={`w-full min-w-[1080px] ${language === 'ar' ? 'text-right' : 'text-left'}`}>
                  <thead>
                    <tr className="text-slate-400 text-xs font-bold uppercase tracking-wider bg-slate-50/50 border-b border-slate-100">
                      <th className="px-4 py-5 whitespace-nowrap w-10 text-center">
                        <input 
                          type="checkbox" 
                          className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600 cursor-pointer"
                          checked={filteredUsers.filter(isUserSelectable).length > 0 && selectedUsers.length === filteredUsers.filter(isUserSelectable).length}
                          onChange={handleSelectAll}
                        />
                      </th>
                      <th className="px-4 py-5 whitespace-nowrap">{t('usersPage.userHeader')}</th>
                      <th className="px-4 py-5 whitespace-nowrap">{t('usersPage.loginCredentials')}</th>
                      <th className="px-4 py-5 whitespace-nowrap">{t('usersPage.roleHeader')}</th>
                      <th className="px-4 py-5 whitespace-nowrap">{t('usersPage.schoolGrade')}</th>
                      <th className="px-4 py-5 whitespace-nowrap text-center">{t('usersPage.actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredUsers.map((user: any) => {
                      const isExposed = Boolean(user.exposedResetRequired || user.exposedCredentialDetected || activeTab === 'EXPOSED_RESET');
                      return (
                      <tr key={user.id} className="hover:bg-slate-50/50 transition-all group">
                        <td className="px-4 py-5 whitespace-nowrap text-center">
                          {isUserSelectable(user) && (
                            <input 
                              type="checkbox" 
                              className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600 cursor-pointer"
                              checked={selectedUsers.includes(user.id)}
                              onChange={() => handleSelectUser(user.id)}
                            />
                          )}
                        </td>
                        <td className="px-4 py-5 whitespace-nowrap">
                          <div className="flex items-center gap-4">
                            <div className="w-12 h-12 shrink-0 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 font-black text-lg group-hover:scale-105 transition-all">
                              {user.name?.charAt(0) || "U"}
                            </div>
                            <div>
                              <p className="max-w-[240px] truncate font-bold text-slate-800 text-base">{user.name}</p>
                              <p className="max-w-[240px] truncate text-xs text-slate-400 font-medium font-mono" dir="ltr">@{user.username}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-5 whitespace-nowrap">
                          {isExposed ? (
                            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-black">
                              <ShieldAlert className="w-4 h-4 shrink-0" />
                              <span>
                                {exposedLabel(user.resetState)}
                              </span>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2">
                              <Key className="w-4 h-4 text-amber-500/70" />
                              <span className="font-mono text-slate-700 bg-amber-500/5 px-3 py-1.5 rounded-lg border border-amber-500/10 text-xs">
                                {user.plainPassword || "********"}
                              </span>
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-5 whitespace-nowrap">
                          <span className={`px-3 py-1.5 rounded-xl text-[10px] font-black border tracking-wider ${
                              user.role === 'SUPER_ADMIN' ? 'bg-rose-50 text-rose-600 border-rose-100' :
                              user.role === 'SCHOOL_ADMIN' ? 'bg-blue-50 text-blue-600 border-blue-100' : 
                              user.role === 'TEACHER' ? 'bg-emerald-50 text-emerald-600 border-emerald-100' :
                              user.role === 'STUDENT' ? 'bg-purple-50 text-purple-600 border-purple-100' :
                              'bg-slate-50 text-slate-600 border-slate-100'
                            }`}>
                            {user.role}
                          </span>
                        </td>
                        <td className="px-4 py-5 whitespace-nowrap">
                          <div className="flex flex-col gap-1">
                            <div className="flex items-center gap-2 text-slate-700 text-sm font-bold">
                              <School className="w-4 h-4 text-slate-400" />
                              {user.school?.name || t('usersPage.publicPlatform')}
                            </div>
                            {user.grade && (
                              <div className="flex items-center gap-2 text-slate-400 text-xs font-semibold">
                                <GraduationCap className="w-4 h-4 text-slate-400" />
                                {getGradeName(user.grade)}
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-5 whitespace-nowrap">
                          <div className="flex items-center justify-center gap-3">
                            {isExposed ? (
                              user.id !== currentAdminId ? (
                                <button
                                  onClick={() => openResetModal(user)}
                                  className="flex items-center gap-2 bg-amber-600 hover:bg-amber-700 text-white px-4 py-2.5 rounded-2xl text-xs font-black transition-all shadow-lg shadow-amber-600/10 active:scale-95 cursor-pointer"
                                >
                                  <Key className="w-4 h-4" />
                                  <span>{language === 'ar' ? 'إعادة تعيين كلمة المرور' : 'Reset Password'}</span>
                                </button>
                              ) : (
                                <span className="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-500 text-xs font-bold">
                                  {language === 'ar' ? 'الجلسة الحالية' : 'Current Session'}
                                </span>
                              )
                            ) : (
                              <button 
                                onClick={() => handleImpersonate(user)}
                                className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-2xl text-xs font-black transition-all shadow-lg shadow-indigo-600/10 active:scale-95 group/btn cursor-pointer"
                                title="Login as User"
                              >
                                <Sparkles className="w-4 h-4 group-hover/btn:animate-pulse" />
                                <span>{t('usersPage.directLogin')}</span>
                              </button>
                            )}
                            <button 
                              onClick={() => openEditModal(user)}
                              className="w-10 h-10 rounded-xl bg-slate-50 hover:bg-indigo-50 flex items-center justify-center text-slate-400 hover:text-indigo-600 transition-all border border-slate-100 cursor-pointer"
                              title={language === 'ar' ? 'تعديل' : 'Edit'}
                            >
                              <Edit className="w-4 h-4" />
                            </button>
                            {adminRole === 'SUPER_ADMIN' && user.role !== 'SUPER_ADMIN' && activeTab !== 'EXPOSED_RESET' && (
                              <button 
                                onClick={() => handleDeleteUser(user.id)}
                                className="w-10 h-10 rounded-xl bg-slate-50 hover:bg-rose-50 flex items-center justify-center text-slate-400 hover:text-rose-600 transition-all border border-slate-100 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Mobile / Tablet Responsive Cards View */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 lg:hidden">
              {filteredUsers.map((user: any) => {
                const isExposed = Boolean(user.exposedResetRequired || user.exposedCredentialDetected || activeTab === 'EXPOSED_RESET');
                return (
                <div key={user.id} className="bg-white p-5 sm:p-6 rounded-[24px] border border-slate-100 shadow-sm flex flex-col justify-between gap-4">
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      {isUserSelectable(user) && (
                        <input 
                          type="checkbox" 
                          className="w-5 h-5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600 cursor-pointer"
                          checked={selectedUsers.includes(user.id)}
                          onChange={() => handleSelectUser(user.id)}
                        />
                      )}
                      <div className="w-12 h-12 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 font-black text-lg">
                        {user.name?.charAt(0) || "U"}
                      </div>
                      <div>
                        <h4 className="font-bold text-slate-800 text-base">{user.name}</h4>
                        <p className="text-xs text-slate-400 font-mono" dir="ltr">@{user.username}</p>
                      </div>
                    </div>
                    <span className={`px-2.5 py-1 rounded-lg text-[9px] font-black border tracking-wider ${
                        user.role === 'SUPER_ADMIN' ? 'bg-rose-50 text-rose-600 border-rose-100' :
                        user.role === 'SCHOOL_ADMIN' ? 'bg-blue-50 text-blue-600 border-blue-100' : 
                        user.role === 'TEACHER' ? 'bg-emerald-50 text-emerald-600 border-emerald-100' :
                        user.role === 'STUDENT' ? 'bg-purple-50 text-purple-600 border-purple-100' :
                        'bg-slate-50 text-slate-600 border-slate-100'
                      }`}>
                      {user.role}
                    </span>
                  </div>

                  <div className="space-y-3 py-3 border-y border-slate-50 text-start" style={{ textAlign: language === 'ar' ? 'right' : 'left' }}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-400 font-bold">{language === 'ar' ? 'كلمة المرور' : 'Password'}</span>
                      {isExposed ? (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-50 border border-rose-200 text-rose-700 font-black">
                          <ShieldAlert className="w-3.5 h-3.5" />
                          {exposedLabel(user.resetState)}
                        </span>
                      ) : (
                        <span className="font-mono text-slate-700 bg-amber-500/5 px-2 py-1 rounded border border-amber-500/10 font-bold">
                          {user.plainPassword || "********"}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-400 font-bold">{language === 'ar' ? 'المدرسة' : 'School'}</span>
                      <span className="font-bold text-slate-700">{user.school?.name || t('usersPage.publicPlatform')}</span>
                    </div>
                    {user.grade && (
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-400 font-bold">{language === 'ar' ? 'الصف' : 'Grade'}</span>
                        <span className="font-bold text-slate-700">{getGradeName(user.grade)}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button 
                      onClick={() => openEditModal(user)}
                      className="w-10 h-10 rounded-xl bg-slate-50 flex items-center justify-center text-slate-400 hover:bg-indigo-50 hover:text-indigo-600 transition-all cursor-pointer"
                      title={language === 'ar' ? 'تعديل' : 'Edit'}
                    >
                      <Edit className="w-4 h-4" />
                    </button>
                    {isExposed ? (
                      user.id !== currentAdminId ? (
                        <button
                          onClick={() => openResetModal(user)}
                          className="flex-1 flex items-center justify-center gap-2 bg-amber-600 hover:bg-amber-700 text-white py-3 rounded-xl text-xs font-black transition-all shadow-md shadow-amber-600/10 cursor-pointer"
                        >
                          <Key className="w-3.5 h-3.5" />
                          <span>{language === 'ar' ? 'إعادة تعيين كلمة المرور' : 'Reset Password'}</span>
                        </button>
                      ) : (
                        <span className="flex-1 text-center py-3 rounded-xl bg-slate-100 text-slate-500 text-xs font-bold">
                          {language === 'ar' ? 'الجلسة الحالية' : 'Current Session'}
                        </span>
                      )
                    ) : (
                      <button 
                        onClick={() => handleImpersonate(user)}
                        className="flex-1 flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white py-3 rounded-xl text-xs font-black transition-all shadow-md shadow-indigo-600/10 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5 animate-pulse" />
                        <span>{t('usersPage.directLogin')}</span>
                      </button>
                    )}
                    {user.role !== 'SUPER_ADMIN' && activeTab !== 'EXPOSED_RESET' && (
                      <button 
                        onClick={() => handleDeleteUser(user.id)}
                        className="w-10 h-10 rounded-xl bg-rose-50 flex items-center justify-center text-rose-600 hover:bg-rose-500 hover:text-white transition-all cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
                );
              })}
            </div>

            {filteredUsers.length === 0 && (
              <div className="text-center py-20 text-slate-400 bg-white rounded-3xl border border-slate-100 shadow-sm">
                <Users className="w-12 h-12 mx-auto mb-4 opacity-20" />
                <p className="font-bold">{t('usersPage.noUsersFound')}</p>
              </div>
            )}
          </>
        )}

        {/* Edit User Modal */}
        {editModalOpen && (
          <AdminFormOverlay onClose={() => setEditModalOpen(false)}>
              <div className="flex justify-between items-center mb-6">
                <h3 className="text-xl font-black text-slate-900">{language === 'ar' ? 'تعديل بيانات المستخدم' : 'Edit User Data'}</h3>
                <button aria-label={language === 'ar' ? 'إغلاق' : 'Close'} onClick={() => setEditModalOpen(false)} className="w-10 h-10 rounded-full bg-slate-50 flex items-center justify-center text-slate-400 hover:text-slate-600 transition-colors"><X className="w-5 h-5" /></button>
              </div>
              <form onSubmit={handleEditUser} className="space-y-5" style={{ textAlign: language === 'ar' ? 'right' : 'left' }}>
                <div>
                  <label className="block text-sm font-bold text-slate-500 mb-2">{t('usersPage.fullName')}</label>
                  <input
                    type="text" required
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-slate-800 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-50 transition-all"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-bold text-slate-500 mb-2">{t('usersPage.username')}</label>
                    <input
                      type="text" required
                      value={formData.username}
                      onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-slate-800 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-50 transition-all"
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-bold text-slate-500 mb-2">
                      {t('usersPage.password')}
                      <span className="text-[10px] text-slate-400 font-normal ml-2 mr-2">
                        ({language === 'ar' ? 'اختياري' : 'Optional'})
                      </span>
                    </label>
                    <input
                      type="text"
                      value={formData.password}
                      onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-slate-800 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-50 transition-all"
                      placeholder="********"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-bold text-slate-500 mb-2">{t('usersPage.role')}</label>
                  <select
                    value={formData.role}
                    onChange={(e) => setFormData({ ...formData, role: e.target.value as UserRole, allStudentContent: false, unrestrictedTrial: false, studentContentScope: null as StudentContentScope | null })}
                    className="w-full bg-white border border-slate-200 rounded-xl py-3 px-4 text-slate-800 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-50 transition-all"
                  >
                    <option value="SCHOOL_ADMIN">{t('usersPage.schoolAdmin')}</option>
                    <option value="TEACHER">{t('usersPage.teacher')}</option>
                    <option value="STUDENT">{t('usersPage.student')}</option>
                    <option value="EXAM_SUPERVISOR">{t('usersPage.examSupervisor')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-bold text-slate-500 mb-2">{t('usersPage.school')}</label>
                  <select
                    required={requiresSchool}
                    aria-label={t('usersPage.school')}
                    value={formData.schoolId}
                    onChange={(e) => setFormData({ ...formData, schoolId: e.target.value })}
                    className="w-full bg-white border border-slate-200 rounded-xl py-3 px-4 text-slate-800 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-50 transition-all"
                  >
                    <option value="">{t('usersPage.selectSchool')}</option>
                    {schools.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
                {formData.role === 'STUDENT' && (
                  <div>
                    <label className="block text-sm font-bold text-slate-500 mb-2">{t('usersPage.grade')}</label>
                    <select
                      value={formData.grade}
                      onChange={(e) => setFormData({ ...formData, grade: e.target.value })}
                      className="w-full bg-white border border-slate-200 rounded-xl py-3 px-4 text-slate-800 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-50 transition-all"
                    >
                      <option value="">{t('usersPage.selectGrade')}</option>
                      {GRADES.map(g => <option key={g} value={g}>{getGradeName(g)}</option>)}
                    </select>
                  </div>
                )}
                {(['STUDENT', 'TEACHER', 'SCHOOL_ADMIN'] as string[]).includes(formData.role) && <StudentContentAccessField unrestrictedTrial={formData.unrestrictedTrial} onUnrestrictedTrialChange={enabled => setFormData(current => ({ ...current, unrestrictedTrial: enabled }))} audience={formData.role as 'STUDENT' | 'TEACHER' | 'SCHOOL_ADMIN'} schoolId={formData.schoolId} defaultGrade={formData.grade} checked={formData.allStudentContent} scope={formData.studentContentScope} onScopeChange={studentContentScope => setFormData(current => ({ ...current, studentContentScope }))} onChange={checked => setFormData(current => ({ ...current, allStudentContent: checked, unrestrictedTrial: checked ? current.unrestrictedTrial : false }))} />}
                <button
                  disabled={isSubmitting || (formData.allStudentContent && !!formData.studentContentScope && !hasContentSelection(formData.studentContentScope))}
                  className="w-full bg-indigo-600 text-white font-black py-4 rounded-xl mt-6 transition-all hover:bg-indigo-700 disabled:opacity-50 shadow-xl shadow-indigo-600/10 active:scale-95"
                >
                  {isSubmitting ? (language === 'ar' ? 'جاري الحفظ...' : 'Saving...') : (language === 'ar' ? 'حفظ التعديلات' : 'Save Changes')}
                </button>
              </form>
          </AdminFormOverlay>
        )}

        {/* Single User Exposed Password Reset Modal */}
        {resetModalUser && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
            <div className="bg-white border border-slate-100 w-full max-w-lg rounded-3xl p-6 sm:p-8 shadow-2xl overflow-y-auto max-h-[90vh]">
              <div className="flex justify-between items-center mb-6">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
                    <ShieldAlert className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-lg font-black text-slate-900">
                      {language === 'ar' ? 'إعادة تعيين كلمة المرور' : 'Reset Exposed Password'}
                    </h3>
                    <p className="text-xs text-slate-500 font-mono" dir="ltr">
                      {resetModalUser.name} (@{resetModalUser.username}) - {resetModalUser.role}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => {
                    setResetModalUser(null);
                    setGeneratedCredential(null);
                  }}
                  className="w-10 h-10 rounded-full bg-slate-50 flex items-center justify-center text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {!generatedCredential ? (
                <div className="space-y-5" style={{ textAlign: language === 'ar' ? 'right' : 'left' }}>
                  <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-semibold leading-relaxed">
                    {language === 'ar'
                      ? `يتطلب هذا الحساب (${resetModalUser.role}) إعادة تعيين كلمة المرور بحد أدنى ${resetModalUser.role === 'SUPER_ADMIN' ? 16 : 8} حرفاً (وحد أقصى 72 بايت). يتم إبطال علامة القفل تلقائياً بعد الحفظ.`
                      : `This ${resetModalUser.role} account requires a replacement password of at least ${resetModalUser.role === 'SUPER_ADMIN' ? 16 : 8} characters (max 72 bytes).`}
                  </div>

                  <div>
                    <label className="block text-sm font-bold text-slate-600 mb-2">
                      {language === 'ar' ? 'كلمة مرور جديدة يدوياً' : 'New Custom Password'}
                    </label>
                    <input
                      type="text"
                      value={resetPasswordInput}
                      onChange={(e) => setResetPasswordInput(e.target.value)}
                      dir="ltr"
                      placeholder={resetModalUser.role === 'SUPER_ADMIN' ? 'Min 16 characters' : 'Min 8 characters'}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-slate-800 font-mono outline-none focus:border-amber-500 focus:ring-4 focus:ring-amber-50 transition-all"
                    />
                  </div>

                  <div className="flex flex-col sm:flex-row gap-3 pt-2">
                    <button
                      type="button"
                      disabled={resetSubmitting || !resetPasswordInput}
                      onClick={() => void handleResetExposedPassword(false)}
                      className="flex-1 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-black py-3.5 px-4 rounded-xl transition-all cursor-pointer"
                    >
                      {resetSubmitting
                        ? (language === 'ar' ? 'جاري التنفيذ...' : 'Applying...')
                        : (language === 'ar' ? 'حفظ كلمة المرور اليدوية' : 'Save Custom Password')}
                    </button>
                    <button
                      type="button"
                      disabled={resetSubmitting}
                      onClick={() => void handleResetExposedPassword(true)}
                      className="flex-1 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-black py-3.5 px-4 rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer"
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>{language === 'ar' ? 'توليد كلمة مرور عشوائية' : 'Generate Strong Random'}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-5" style={{ textAlign: language === 'ar' ? 'right' : 'left' }}>
                  <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-bold">
                    {language === 'ar'
                      ? 'تم تعيين كلمة المرور المؤقتة بنجاح. انسخها الآن لأنها تظهر لمرة واحدة فقط ولن يتم تخزينها بنص واضح.'
                      : 'Temporary password assigned. Copy it now; it is shown only once and is not stored in plaintext.'}
                  </div>
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 font-mono text-sm" dir="ltr">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">username:</span>
                      <span className="font-bold text-slate-900">{generatedCredential.username}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">password:</span>
                      <span className="font-black text-indigo-700 select-all break-all">{generatedCredential.password}</span>
                    </div>
                  </div>
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => void copyTemporaryPassword(generatedCredential.password)}
                      className="flex-1 bg-slate-900 hover:bg-slate-800 text-white font-bold py-3 rounded-xl flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Copy className="w-4 h-4" />
                      <span>{language === 'ar' ? 'نسخ كلمة المرور' : 'Copy password'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setResetModalUser(null);
                        setGeneratedCredential(null);
                      }}
                      className="px-6 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-3 rounded-xl cursor-pointer"
                    >
                      {language === 'ar' ? 'إغلاق' : 'Close'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Bulk Reset One-Time Credentials Modal */}
        {bulkCredentials && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
            <div className="bg-white border border-slate-100 w-full max-w-2xl rounded-3xl p-6 sm:p-8 shadow-2xl overflow-y-auto max-h-[90vh]">
              <div className="flex justify-between items-center mb-6">
                <div>
                  <h3 className="text-xl font-black text-slate-900">
                    {language === 'ar' ? 'بيانات إعادة التعيين الجماعي (لمرة واحدة)' : 'Bulk Reset Credentials (One-Time View)'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">
                    {language === 'ar'
                      ? 'انسخ كلمة المرور لكل حساب قبل إغلاق النافذة. كلمات المرور المؤقتة بتظهر هنا مرة واحدة.'
                      : 'Copy each temporary password before closing. This is the only time they are shown.'}
                  </p>
                </div>
                <button
                  onClick={() => setBulkCredentials(null)}
                  className="w-10 h-10 rounded-full bg-slate-50 flex items-center justify-center text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-2xl mb-5 max-h-80">
                <table className="w-full text-xs text-left" dir="ltr">
                  <thead className="bg-slate-50 text-slate-500 font-bold uppercase border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">Username</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">School</th>
                      <th className="px-4 py-3">Temporary Password</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {bulkCredentials.map((row: any) => (
                      <tr key={row.id}>
                        <td className="px-4 py-2.5 font-bold text-slate-800">{row.username}</td>
                        <td className="px-4 py-2.5 text-slate-600">{row.role}</td>
                        <td className="px-4 py-2.5 text-slate-600">{row.schoolName || '-'}</td>
                        <td className="px-4 py-2.5">
                          <button type="button" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2 py-1.5 font-semibold text-indigo-700 hover:bg-indigo-50"
                            onClick={() => void copyTemporaryPassword(row.temporaryPassword)}>
                            <Copy className="size-3.5" aria-hidden="true" />
                            {language === 'ar' ? 'نسخ كلمة المرور' : 'Copy password'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap gap-3 justify-end">
                <button
                  type="button"
                  onClick={() => downloadResetResults(bulkCredentials)}
                  className="bg-amber-600 hover:bg-amber-700 text-white font-bold py-3 px-5 rounded-xl flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>{language === 'ar' ? 'تنزيل النتائج بدون كلمات مرور' : 'Download results without passwords'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBulkCredentials(null)}
                  className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-3 px-5 rounded-xl cursor-pointer"
                >
                  {language === 'ar' ? 'إغلاق' : 'Close'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
      {listError && <div role="alert" className="report-error">{listError}<button className="underline ms-3" onClick={() => fetchData()}>{language === 'ar' ? 'إعادة المحاولة' : 'Retry'}</button></div>}
      {activeTab !== 'EXPOSED_RESET' && (
        <DirectoryPager page={page} total={pagination.total} pages={pagination.totalPages} onPage={setPage} loading={isLoading} />
      )}
    </DashboardLayout>
  );
}
