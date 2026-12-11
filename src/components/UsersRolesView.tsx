import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Edit3,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  Save,
  Shield,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatDateTimeID } from '../lib/exportEngine.ts';
import type { PermissionMatrixEntry, RoleRecord, UserProfile } from '../types/esidara.ts';

interface UsersRolesViewProps {
  currentUser: UserProfile;
  onRefreshSessionPermissions: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export function UsersRolesView({
  currentUser,
  onRefreshSessionPermissions,
  onNotify,
}: UsersRolesViewProps) {
  const [tab, setTab] = useState<'users' | 'permissions'>('users');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [roles, setRoles] = useState<RoleRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // User modal state
  const [showUserModal, setShowUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [uEmail, setUEmail] = useState('');
  const [uName, setUName] = useState('');
  const [uNip, setUNip] = useState('');
  const [uPosition, setUPosition] = useState('');
  const [uPhone, setUPhone] = useState('');
  const [uRoleId, setURoleId] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [uActive, setUActive] = useState(true);
  const [saving, setSaving] = useState(false);

  // Reset password modal
  const [resetTarget, setResetTarget] = useState<UserProfile | null>(null);
  const [resetPwd, setResetPwd] = useState('');

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<UserProfile | null>(null);

  // Permission matrix state
  const [selectedRoleId, setSelectedRoleId] = useState<number | null>(null);
  const selectedRoleIdRef = useRef<number | null>(null);
  const [matrixDraft, setMatrixDraft] = useState<PermissionMatrixEntry[]>([]);

  useEffect(() => {
    selectedRoleIdRef.current = selectedRoleId;
  }, [selectedRoleId]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [uRes, rRes] = await Promise.all([
        apiRequest<{ users: UserProfile[] }>('/api/users'),
        apiRequest<{ roles: RoleRecord[] }>('/api/roles'),
      ]);
      setUsers(uRes.users);
      setRoles(rRes.roles);
      if (rRes.roles.length > 0) {
        const chosen =
          rRes.roles.find((r) => r.id === selectedRoleIdRef.current) || rRes.roles[0];
        selectedRoleIdRef.current = chosen.id;
        setSelectedRoleId(chosen.id);
        setMatrixDraft(chosen.permissions || []);
      }
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal memuat data pengguna.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSelectRoleTab = (role: RoleRecord) => {
    setSelectedRoleId(role.id);
    setMatrixDraft(role.permissions || []);
  };

  const openCreateUser = () => {
    setEditingUser(null);
    setUEmail('');
    setUName('');
    setUNip('');
    setUPosition('');
    setUPhone('');
    setURoleId(String(roles.find((r) => r.code === 'operator_tu')?.id || roles[0]?.id || ''));
    setUPassword('');
    setUActive(true);
    setShowUserModal(true);
  };

  const openEditUser = (u: UserProfile) => {
    setEditingUser(u);
    setUEmail(u.email);
    setUName(u.full_name);
    setUNip(u.nip || '');
    setUPosition(u.position || '');
    setUPhone(u.phone || '');
    setURoleId(String(u.role_id));
    setUPassword('');
    setUActive(Boolean(u.is_active));
    setShowUserModal(true);
  };

  const handleSaveUser = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingUser) {
        await apiRequest(`/api/users/${editingUser.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            email: uEmail,
            full_name: uName,
            nip: uNip,
            position: uPosition,
            phone: uPhone,
            role_id: Number(uRoleId),
            is_active: uActive,
          }),
        });
        onNotify(`Akun ${uName} berhasil diperbarui.`);
      } else {
        await apiRequest('/api/users', {
          method: 'POST',
          body: JSON.stringify({
            email: uEmail,
            full_name: uName,
            nip: uNip,
            position: uPosition,
            phone: uPhone,
            role_id: Number(uRoleId),
            password: uPassword,
            is_active: uActive,
          }),
        });
        onNotify(`Pengguna baru ${uName} berhasil dibuat.`);
      }
      setShowUserModal(false);
      await loadData();
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyimpan pengguna.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setSaving(true);
    try {
      await apiRequest(`/api/users/${resetTarget.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ new_password: resetPwd }),
      });
      onNotify(`Password untuk ${resetTarget.full_name} berhasil direset.`);
      setResetTarget(null);
      setResetPwd('');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal mereset password.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDeleteUser = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await apiRequest(`/api/users/${deleteTarget.id}`, { method: 'DELETE' });
      onNotify(`Akun ${deleteTarget.full_name} berhasil dihapus.`);
      setDeleteTarget(null);
      await loadData();
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal menghapus pengguna.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleMatrixCell = (
    permId: number,
    field: 'can_view' | 'can_create' | 'can_edit' | 'can_delete' | 'can_print' | 'can_download'
  ) => {
    setMatrixDraft((prev) =>
      prev.map((row) =>
        row.permission_id === permId ? { ...row, [field]: !row[field] } : row
      )
    );
  };

  const handleSavePermissions = async () => {
    if (!selectedRoleId) return;
    setSaving(true);
    try {
      await apiRequest(`/api/roles/${selectedRoleId}/permissions`, {
        method: 'PUT',
        body: JSON.stringify({ permissions: matrixDraft }),
      });
      onNotify('Matriks hak akses role berhasil disimpan dan langsung berlaku di server.');
      await loadData();
      await onRefreshSessionPermissions();
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyimpan hak akses.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const activeRole = roles.find((r) => r.id === selectedRoleId);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#0B2A5B]">Manajemen Pengguna & Hak Akses</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Kelola akun pegawai, peran sistem, reset password, serta matriks hak akses per menu di server.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="inline-flex items-center p-1 bg-[#EFF6FF] rounded-xl">
            <button
              type="button"
              onClick={() => setTab('users')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                tab === 'users' ? 'bg-white text-[#0B3B8C] shadow-xs' : 'text-slate-600'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Daftar Akun
            </button>
            <button
              type="button"
              onClick={() => setTab('permissions')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                tab === 'permissions' ? 'bg-white text-[#0B3B8C] shadow-xs' : 'text-slate-600'
              }`}
            >
              <Shield className="w-3.5 h-3.5" />
              Hak Akses Role
            </button>
          </div>

          {tab === 'users' && (
            <button
              type="button"
              onClick={openCreateUser}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0B3B8C] hover:bg-[#082D6B] rounded-xl esidara-btn-shadow cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah Pengguna
            </button>
          )}
        </div>
      </div>

      {tab === 'users' ? (
        <div className="esidara-card rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F8FBFF] border-b border-[#E6EEF8] text-[11px] font-semibold text-slate-500">
                  <th className="py-3.5 px-5">Nama & Email</th>
                  <th className="py-3.5 px-4">NIP & Jabatan</th>
                  <th className="py-3.5 px-4">Role</th>
                  <th className="py-3.5 px-4">Status & Login Terakhir</th>
                  <th className="py-3.5 px-5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF4FA] text-xs">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-slate-400">
                      Memuat daftar akun...
                    </td>
                  </tr>
                ) : (
                  users.map((u) => (
                    <tr key={u.id} className="hover:bg-[#F8FBFF]">
                      <td className="py-3.5 px-5 align-top">
                        <div className="font-semibold text-[#0F2442] flex items-center gap-1.5">
                          {u.full_name}
                          {u.is_primary_super_admin === 1 && (
                            <span title="Akun Super Admin Utama Dilindungi">
                              <Lock className="w-3.5 h-3.5 text-[#0B3B8C]" />
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{u.email}</div>
                      </td>
                      <td className="py-3.5 px-4 align-top">
                        <div className="font-mono-num text-[#0F2442]">{u.nip || '-'}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{u.position || '-'}</div>
                      </td>
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <span className="font-semibold text-[#0B3B8C]">{u.role_name}</span>
                        {u.is_primary_super_admin === 1 && (
                          <div className="text-[11px] text-slate-500 mt-0.5">Super Admin Utama</div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <div
                          className={`font-semibold ${
                            u.is_active ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          {u.is_active ? 'Aktif' : 'Nonaktif'}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                          {u.last_login_at ? formatDateTimeID(u.last_login_at) : 'Belum pernah login'}
                        </div>
                      </td>
                      <td className="py-3.5 px-5 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditUser(u)}
                            title="Edit Pengguna"
                            className="p-1.5 text-slate-600 hover:text-[#0B3B8C] hover:bg-[#EFF6FF] rounded-lg cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          {(u.is_primary_super_admin === 0 || u.id === currentUser.id) && (
                            <button
                              type="button"
                              onClick={() => {
                                setResetTarget(u);
                                setResetPwd('');
                              }}
                              title="Reset Password"
                              className="p-1.5 text-slate-600 hover:text-[#0284C7] hover:bg-[#E0F2FE] rounded-lg cursor-pointer"
                            >
                              <KeyRound className="w-4 h-4" />
                            </button>
                          )}
                          {u.is_primary_super_admin === 0 && u.id !== currentUser.id && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(u)}
                              title="Hapus Pengguna"
                              className="p-1.5 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="esidara-card rounded-2xl p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-4 border-b border-[#E6EEF8]">
            <div className="flex flex-wrap items-center gap-1.5">
              {roles.map((role) => (
                <button
                  key={role.id}
                  type="button"
                  onClick={() => handleSelectRoleTab(role)}
                  className={`px-3.5 py-2 text-xs font-semibold rounded-xl transition-colors cursor-pointer ${
                    selectedRoleId === role.id
                      ? 'bg-[#0B3B8C] text-white'
                      : 'bg-[#F0F7FF] text-[#0B2A5B] hover:bg-[#DBEAFE]'
                  }`}
                >
                  {role.name}
                </button>
              ))}
            </div>

            {currentUser.role_code === 'super_admin' && (
              <button
                type="button"
                disabled={saving}
                onClick={handleSavePermissions}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0B3B8C] hover:bg-[#082D6B] rounded-xl disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Simpan Hak Akses
              </button>
            )}
          </div>

          {activeRole && (
            <p className="text-xs text-slate-600">
              <strong>{activeRole.name}:</strong> {activeRole.description}
            </p>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F8FBFF] border-b border-[#E6EEF8] text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-4">Modul / Menu</th>
                  <th className="py-3 px-3 text-center">Lihat</th>
                  <th className="py-3 px-3 text-center">Tambah</th>
                  <th className="py-3 px-3 text-center">Edit</th>
                  <th className="py-3 px-3 text-center">Hapus</th>
                  <th className="py-3 px-3 text-center">Cetak</th>
                  <th className="py-3 px-3 text-center">Download</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF4FA]">
                {matrixDraft.map((row) => {
                  const isSuperAdminOnlyMenu = row.menu_key === 'login_slides';
                  const lockedForSuperAdmin =
                    activeRole?.code === 'super_admin' &&
                    (row.menu_key === 'users' ||
                      row.menu_key === 'dashboard' ||
                      row.menu_key === 'system_settings' ||
                      isSuperAdminOnlyMenu);
                  const lockedForOtherRole =
                    activeRole?.code !== 'super_admin' && isSuperAdminOnlyMenu;
                  const locked = lockedForSuperAdmin || lockedForOtherRole;
                  return (
                    <tr key={row.permission_id} className="hover:bg-[#F8FBFF]">
                      <td className="py-3 px-4 font-medium text-[#0F2442]">
                        {row.menu_label}
                        {lockedForSuperAdmin && (
                          <span className="ml-2 text-[11px] text-slate-400">(Terkunci)</span>
                        )}
                        {lockedForOtherRole && (
                          <span className="ml-2 text-[11px] text-slate-400">(Khusus Super Admin)</span>
                        )}
                      </td>
                      {(
                        [
                          'can_view',
                          'can_create',
                          'can_edit',
                          'can_delete',
                          'can_print',
                          'can_download',
                        ] as const
                      ).map((field) => (
                        <td key={field} className="py-3 px-3 text-center">
                          <input
                            type="checkbox"
                            disabled={locked || currentUser.role_code !== 'super_admin'}
                            checked={row[field]}
                            onChange={() => toggleMatrixCell(row.permission_id, field)}
                            className="w-4 h-4 rounded accent-[#0B3B8C] cursor-pointer disabled:opacity-50"
                          />
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit User Modal */}
      {showUserModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B2A5B]/45 p-4 no-print">
          <div className="bg-white rounded-2xl border border-[#DCE8F5] shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E6EEF8] bg-[#F8FBFF]">
              <h3 className="text-base font-bold text-[#0B2A5B]">
                {editingUser ? 'Edit Akun Pengguna' : 'Tambah Pengguna Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setShowUserModal(false)}
                className="p-2 text-slate-500 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveUser} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                    Nama Lengkap <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={uName}
                    onChange={(e) => setUName(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                    Email Login <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="email"
                    required
                    value={uEmail}
                    onChange={(e) => setUEmail(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#0F2442] mb-1">NIP</label>
                  <input
                    type="text"
                    value={uNip}
                    onChange={(e) => setUNip(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono-num border border-[#D4E3F3] rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F2442] mb-1">Jabatan</label>
                  <input
                    type="text"
                    value={uPosition}
                    onChange={(e) => setUPosition(e.target.value)}
                    placeholder="Contoh: Staf Tata Usaha"
                    className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                    Role Pengguna <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={uRoleId}
                    disabled={editingUser?.is_primary_super_admin === 1}
                    onChange={(e) => setURoleId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white disabled:bg-slate-100"
                  >
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F2442] mb-1">No. Telepon</label>
                  <input
                    type="text"
                    value={uPhone}
                    onChange={(e) => setUPhone(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl"
                  />
                </div>
              </div>

              {!editingUser && (
                <div>
                  <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                    Password Awal <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={uPassword}
                    onChange={(e) => setUPassword(e.target.value)}
                    placeholder="Minimal 8 karakter"
                    className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl"
                  />
                </div>
              )}

              <label className="flex items-center gap-2 text-xs text-[#0F2442] cursor-pointer">
                <input
                  type="checkbox"
                  disabled={editingUser?.is_primary_super_admin === 1}
                  checked={uActive}
                  onChange={(e) => setUActive(e.target.checked)}
                  className="w-4 h-4 accent-[#0B3B8C]"
                />
                Akun aktif dan diizinkan masuk ke aplikasi
              </label>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E6EEF8]">
                <button
                  type="button"
                  onClick={() => setShowUserModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0B3B8C] hover:bg-[#082D6B] rounded-xl disabled:opacity-60 cursor-pointer"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {editingUser ? 'Simpan Perubahan' : 'Buat Akun'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B2A5B]/45 p-4 no-print">
          <div className="bg-white rounded-2xl border border-[#DCE8F5] shadow-2xl w-full max-w-md p-6">
            <h3 className="text-base font-bold text-[#0B2A5B]">Reset Password Pengguna</h3>
            <p className="text-xs text-slate-500 mt-1">
              Tetapkan password baru untuk <strong>{resetTarget.full_name}</strong> ({resetTarget.email}).
            </p>
            <form onSubmit={handleResetPassword} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                  Password Baru (Minimal 8 karakter)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={resetPwd}
                  onChange={(e) => setResetPwd(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#0B3B8C] hover:bg-[#082D6B] rounded-xl disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Password Baru'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete User Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B2A5B]/45 p-4 no-print">
          <div className="bg-white rounded-2xl border border-[#DCE8F5] shadow-2xl w-full max-w-md p-6">
            <h3 className="text-base font-bold text-[#0B2A5B]">Hapus Akun Pengguna?</h3>
            <p className="text-xs text-slate-600 mt-2 leading-relaxed">
              Akun <strong>{deleteTarget.full_name}</strong> ({deleteTarget.email}) akan dihapus secara permanen dan tidak lagi dapat mengakses sistem.
            </p>
            <div className="flex items-center justify-end gap-2 mt-6">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleConfirmDeleteUser}
                className="px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Menghapus...' : 'Ya, Hapus Akun'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
