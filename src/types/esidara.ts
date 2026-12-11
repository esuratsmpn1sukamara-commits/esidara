export type RoleCode =
  | 'super_admin'
  | 'admin_tu'
  | 'operator_tu'
  | 'kepala_sekolah'
  | 'viewer';

export type MenuKey =
  | 'dashboard'
  | 'incoming_letters'
  | 'outgoing_letters'
  | 'letter_agendas'
  | 'archive_incoming'
  | 'archive_outgoing'
  | 'search_tracking'
  | 'reports'
  | 'users'
  | 'school_settings'
  | 'logo_settings'
  | 'login_slides'
  | 'system_settings'
  | 'activity_logs';

export type PermissionAction =
  | 'view'
  | 'create'
  | 'edit'
  | 'delete'
  | 'print'
  | 'download';

export interface PermissionMatrixEntry {
  permission_id: number;
  menu_key: MenuKey;
  menu_label: string;
  can_view: boolean;
  can_create: boolean;
  can_edit: boolean;
  can_delete: boolean;
  can_print: boolean;
  can_download: boolean;
}

export interface RoleRecord {
  id: number;
  code: RoleCode;
  name: string;
  description: string;
  is_system: number;
  permissions?: PermissionMatrixEntry[];
}

export interface UserProfile {
  id: number;
  email: string;
  full_name: string;
  nip: string;
  position: string;
  phone: string;
  role_id: number;
  role_code: RoleCode;
  role_name: string;
  is_active: number;
  is_primary_super_admin: number;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuthSession {
  token: string;
  user: UserProfile;
  permissions: Record<MenuKey, {
    view: boolean;
    create: boolean;
    edit: boolean;
    delete: boolean;
    print: boolean;
    download: boolean;
  }>;
}

export interface SchoolSettings {
  id: number;
  school_name: string;
  npsn: string;
  address: string;
  village: string;
  district: string;
  regency: string;
  province: string;
  postal_code: string;
  phone: string;
  email: string;
  website: string;
  principal_name: string;
  principal_nip: string;
  updated_at: string;
}

export interface AppSettings {
  id: number;
  app_name: string;
  app_subtitle: string;
  logo_kabupaten_url: string;
  logo_kabupaten_size: number;
  logo_kabupaten_position: 'left' | 'center' | 'right';
  logo_school_url: string;
  logo_school_size: number;
  logo_school_position: 'left' | 'center' | 'right';
  logo_app_url: string;
  logo_app_size: number;
  logo_app_position: 'left' | 'center' | 'right';
  agenda_in_format: string;
  agenda_out_format: string;
  outgoing_number_format: string;
  max_upload_mb: number;
  allowed_mime_types: string;
  login_left_mode: 'shadow_slide' | 'classic';
  login_slide_interval: number;
  login_shadow_style: 'soft' | 'medium' | 'deep';
  updated_at: string;
}

export interface LoginSlide {
  id: number;
  title: string;
  caption: string;
  image_url: string;
  file_path: string | null;
  sort_order: number;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export interface LetterCategory {
  id: number;
  code: string;
  name: string;
  classification_code: string;
  description: string;
  is_active: number;
  created_at: string;
}

export interface IncomingLetter {
  id: number;
  letter_number: string;
  agenda_number: string;
  letter_date: string;
  received_date: string;
  sender: string;
  subject: string;
  category_id: number | null;
  category_code?: string;
  category_name?: string;
  classification_code?: string;
  disposition: string;
  priority: 'biasa' | 'penting' | 'segera' | 'rahasia';
  status: 'diterima' | 'diproses' | 'diarsipkan';
  notes: string;
  file_path: string | null;
  file_name: string | null;
  file_mime: string | null;
  file_size: number | null;
  archive_id?: number | null;
  archive_code?: string | null;
  cabinet_location?: string | null;
  shelf_location?: string | null;
  folder_box?: string | null;
  created_by: number | null;
  created_by_name?: string | null;
  created_at: string;
  updated_at: string;
}

export interface OutgoingLetter {
  id: number;
  letter_number: string;
  agenda_number: string;
  letter_date: string;
  recipient: string;
  subject: string;
  category_id: number | null;
  category_code?: string;
  category_name?: string;
  classification_code?: string;
  signer_name: string;
  priority: 'biasa' | 'penting' | 'segera' | 'rahasia';
  status: 'konsep' | 'terkirim' | 'diarsipkan';
  notes: string;
  file_path: string | null;
  file_name: string | null;
  file_mime: string | null;
  file_size: number | null;
  archive_id?: number | null;
  archive_code?: string | null;
  cabinet_location?: string | null;
  shelf_location?: string | null;
  folder_box?: string | null;
  created_by: number | null;
  created_by_name?: string | null;
  created_at: string;
  updated_at: string;
}

export interface LetterAgenda {
  id: number;
  letter_type: 'incoming' | 'outgoing';
  letter_id: number;
  agenda_number: string;
  letter_number: string;
  recorded_date: string;
  letter_date: string;
  party: string;
  subject: string;
  category_id: number | null;
  category_name?: string;
  category_code?: string;
  file_name?: string | null;
  archive_code?: string | null;
  created_at: string;
}

export interface DocumentArchive {
  id: number;
  archive_code: string;
  letter_type: 'incoming' | 'outgoing';
  letter_id: number;
  letter_number: string;
  agenda_number: string;
  letter_date: string;
  party: string;
  subject: string;
  category_id: number | null;
  category_code?: string;
  category_name?: string;
  classification_code: string;
  cabinet_location: string;
  shelf_location: string;
  folder_box: string;
  retention_years: number;
  file_path: string | null;
  file_name: string | null;
  file_mime: string | null;
  file_size: number | null;
  notes: string;
  archived_by: number | null;
  archived_by_name?: string | null;
  archived_at: string;
  updated_at: string;
}

export interface ActivityLog {
  id: number;
  user_id: number | null;
  user_name: string;
  user_role: string;
  action: string;
  module: string;
  entity_id: string | null;
  description: string;
  ip_address: string | null;
  created_at: string;
}

export interface DashboardSummary {
  totals: {
    incoming_letters: number;
    outgoing_letters: number;
    archive_incoming: number;
    archive_outgoing: number;
    this_month_incoming: number;
    this_month_outgoing: number;
    this_year_incoming: number;
    this_year_outgoing: number;
  };
  monthly_stats: Array<{
    month: string;
    label: string;
    incoming: number;
    outgoing: number;
  }>;
  yearly_stats: Array<{
    year: string;
    incoming: number;
    outgoing: number;
  }>;
  recent_activities: ActivityLog[];
  recent_documents: Array<{
    id: number;
    letter_type: 'incoming' | 'outgoing';
    letter_number: string;
    agenda_number: string;
    letter_date: string;
    party: string;
    subject: string;
    category_name: string;
    file_name: string | null;
    archive_code: string | null;
    created_at: string;
  }>;
}
