import { JobWorkflowStage, Project } from './crm';

export type AppRoleName =
  | 'admin'
  | 'pm'
  | 'estimator'
  | 'site_lead'
  | 'lbp'
  | 'client';

export type RolePermissions = {
  view_all_projects: boolean;
  create_project: boolean;
  change_stage: boolean;
  manage_members: boolean;
  upload_files: boolean;
  approve_items: boolean;
  manage_roles: boolean;
  manage_learning?: boolean;
};

export type RoleRow = {
  id: string;
  name: AppRoleName;
  permissions: RolePermissions;
  created_at: string;
};

export type ProfileRow = {
  id: string;
  full_name: string;
  email: string;
  avatar_url: string | null;
  role_default: AppRoleName;
  is_active: boolean;
  phone: string | null;
  lbp_number: string | null;
  authority_overrides?: Record<string, unknown> | null;
  last_signed_in_at?: string | null;
  created_at: string;
  updated_at: string;
};

export type StaffInviteRow = {
  id: string;
  email: string;
  full_name: string;
  role_default: AppRoleName;
  phone: string | null;
  lbp_number: string | null;
  invited_by: string | null;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
  accepted_profile_id: string | null;
  revoked_at: string | null;
};

export type ProjectRow = {
  id: string;
  project_number: string;
  name: string;
  client_name: string;
  site_address: string;
  stage: JobWorkflowStage;
  status: Project['status'];
  drive_folder_id: string | null;
  roof_area_m2: number;
  metadata: Record<string, unknown>;
  assigned_profile_id?: string | null;
  assigned_crew_id?: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type CrewRow = {
  id: string;
  name: string;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type CrewMemberRow = {
  crew_id: string;
  profile_id: string;
  added_at: string;
};

export type ProjectMemberRow = {
  id: string;
  project_id: string;
  user_id: string;
  role_id: string;
  added_at: string;
  profile?: Pick<ProfileRow, 'id' | 'full_name' | 'email' | 'avatar_url' | 'role_default'>;
  role?: Pick<RoleRow, 'id' | 'name'>;
};

export type OperationalEventType =
  | 'project_created'
  | 'stage_changed'
  | 'plan_imported'
  | 'aerial_measure_seeded'
  | 'aerial_located'
  | 'aerial_confidence_scored'
  | 'aerial_visual_verified'
  | 'aerial_primary_selected'
  | 'aerial_auto_seeded'
  | 'aerial_typology_chosen'
  | 'aerial_outline_overridden'
  | 'aerial_imported'
  | 'model_saved'
  | 'model_cleared'
  | 'bom_pushed_to_quote'
  | 'order_pack_exported'
  | 'quote_meta_upserted'
  | 'file_uploaded'
  | 'file_deleted'
  | 'drive_folder_linked'
  | 'member_added'
  | 'approval_requested'
  | 'approval_decided'
  | 'note';

export type ProjectEventRow = {
  id: string;
  project_id: string;
  actor_id: string | null;
  type: OperationalEventType | string;
  title: string;
  details: Record<string, unknown>;
  related_file_id: string | null;
  is_client_visible: boolean;
  created_at: string;
  actor?: Pick<ProfileRow, 'id' | 'full_name' | 'email'> | null;
};

export type ApprovalRow = {
  id: string;
  project_id: string;
  type: string;
  status: 'pending' | 'approved' | 'declined';
  requested_by: string | null;
  decided_by: string | null;
  decided_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type QuoteMetaRow = {
  id: string;
  project_id: string;
  quote_number: string;
  status: string;
  version: number;
  total: number;
  drive_pdf_id: string | null;
  created_at: string;
  updated_at: string;
  /** Additive facts from migration 016. Null on old rows. */
  quote_id?: string | null;
  base_quote_number?: string | null;
  client_name?: string | null;
  site_address?: string | null;
  subtotal_ex_gst?: number | null;
  cost_ex_gst?: number | null;
  issue_date?: string | null;
  sent_at?: string | null;
  decided_at?: string | null;
  follow_up_days?: number | null;
  follow_up_due_date?: string | null;
  next_action?: string | null;
  last_contact_at?: string | null;
  client_reply_count?: number | null;
};

export type JobQuoteVersionRow = {
  id: string;
  job_id: string;
  quote_id: string;
  quote_number: string;
  base_quote_number: string | null;
  version: number;
  status: string;
  total_nzd: number;
  payload: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type JobQuoteVersionInsert = {
  id?: string;
  job_id: string;
  quote_id: string;
  quote_number: string;
  base_quote_number?: string | null;
  version?: number;
  status?: string;
  total_nzd?: number;
  payload: Record<string, unknown>;
  created_at?: string;
  updated_at?: string;
};

export type JobLayoutPlanRow = {
  id: string;
  job_id: string;
  plan_id: string;
  revision: string;
  status: string;
  stage: string;
  sheet_count: number;
  roof_area_m2: number | null;
  start_face_code: string | null;
  saved_at: string;
  payload: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type JobLayoutPlanInsert = {
  id?: string;
  job_id: string;
  plan_id: string;
  revision: string;
  status?: string;
  stage?: string;
  sheet_count?: number;
  roof_area_m2?: number | null;
  start_face_code?: string | null;
  saved_at?: string;
  payload: Record<string, unknown>;
  created_at?: string;
  updated_at?: string;
};

export type JobSalesOrderRow = {
  id: string;
  job_id: string;
  order_id: string;
  order_number: string;
  client_name: string | null;
  quote_id: string | null;
  quote_number: string | null;
  status: string;
  order_date: string | null;
  required_date: string | null;
  revision: string | null;
  gst_percent: number;
  subtotal_nzd: number;
  gst_nzd: number;
  total_nzd: number;
  deposit_nzd: number;
  sent_at: string | null;
  accepted_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  payload: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type JobSalesOrderInsert = {
  id?: string;
  job_id: string;
  order_id: string;
  order_number: string;
  client_name?: string | null;
  quote_id?: string | null;
  quote_number?: string | null;
  status?: string;
  order_date?: string | null;
  required_date?: string | null;
  revision?: string | null;
  gst_percent?: number;
  subtotal_nzd?: number;
  gst_nzd?: number;
  total_nzd?: number;
  deposit_nzd?: number;
  sent_at?: string | null;
  accepted_at?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  cancelled_at?: string | null;
  payload: Record<string, unknown>;
  created_at?: string;
  updated_at?: string;
};

export type JobPurchaseOrderRow = {
  id: string;
  job_id: string;
  order_id: string;
  order_number: string;
  supplier: string | null;
  status: string;
  order_date: string | null;
  required_by_date: string | null;
  revision: string | null;
  gst_percent: number;
  subtotal_nzd: number;
  gst_nzd: number;
  total_nzd: number;
  sent_at: string | null;
  received_at: string | null;
  cancelled_at: string | null;
  payload: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type JobPurchaseOrderInsert = {
  id?: string;
  job_id: string;
  order_id: string;
  order_number: string;
  supplier?: string | null;
  status?: string;
  order_date?: string | null;
  required_by_date?: string | null;
  revision?: string | null;
  gst_percent?: number;
  subtotal_nzd?: number;
  gst_nzd?: number;
  total_nzd?: number;
  sent_at?: string | null;
  received_at?: string | null;
  cancelled_at?: string | null;
  payload: Record<string, unknown>;
  created_at?: string;
  updated_at?: string;
};

export type FlashingDrawingSignOffRow = {
  id: string;
  preset_id: string;
  state: 'not_reviewed' | 'approved' | 'rejected';
  comment: string;
  signed_off_by: string;
  signed_off_at: string | null;
  geometry_fingerprint: string;
  created_at: string;
  updated_at: string;
};

export type FlashingDrawingSignOffInsert = {
  id?: string;
  preset_id: string;
  state: 'not_reviewed' | 'approved' | 'rejected';
  comment?: string;
  signed_off_by?: string;
  signed_off_at?: string | null;
  geometry_fingerprint?: string;
  created_at?: string;
  updated_at?: string;
};

export type JobActivityLogRow = {
  id: string;
  job_id: string;
  entry_id: string;
  type: string;
  title: string;
  details: string | null;
  author: string | null;
  entity_id: string | null;
  entity_type: string | null;
  occurred_at: string | null;
  payload: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type JobActivityLogInsert = {
  id?: string;
  job_id: string;
  entry_id: string;
  type?: string;
  title: string;
  details?: string | null;
  author?: string | null;
  entity_id?: string | null;
  entity_type?: string | null;
  occurred_at?: string | null;
  payload: Record<string, unknown>;
  created_at?: string;
  updated_at?: string;
};

export type JobInvoiceRow = {
  id: string;
  job_id: string;
  invoice_id: string;
  invoice_number: string;
  quote_id: string | null;
  quote_version: number | null;
  claim_stage: string | null;
  status: string;
  date_issued: string | null;
  due_date: string | null;
  paid_at: string | null;
  amount_nzd: number;
  gst_nzd: number;
  total_nzd: number;
  payload: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type JobInvoiceInsert = {
  id?: string;
  job_id: string;
  invoice_id: string;
  invoice_number: string;
  quote_id?: string | null;
  quote_version?: number | null;
  claim_stage?: string | null;
  status?: string;
  date_issued?: string | null;
  due_date?: string | null;
  paid_at?: string | null;
  amount_nzd?: number;
  gst_nzd?: number;
  total_nzd?: number;
  payload: Record<string, unknown>;
  created_at?: string;
  updated_at?: string;
};

export type JobSiteSurveyRow = {
  id: string;
  job_id: string;
  record_id: string;
  source_key: string;
  survey_number: string;
  status: string;
  survey_date: string | null;
  surveyor_name: string | null;
  pitch_deg: number | null;
  ridge_length_lm: number | null;
  eaves_length_lm: number | null;
  barge_length_lm: number | null;
  valley_length_lm: number | null;
  pan_tray_count: number | null;
  longest_tray_lm: number | null;
  moisture_content_percent: number | null;
  signed_off: boolean | null;
  payload: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type JobSiteSurveyInsert = {
  id?: string;
  job_id: string;
  record_id: string;
  source_key?: string;
  survey_number?: string;
  status?: string;
  survey_date?: string | null;
  surveyor_name?: string | null;
  pitch_deg?: number | null;
  ridge_length_lm?: number | null;
  eaves_length_lm?: number | null;
  barge_length_lm?: number | null;
  valley_length_lm?: number | null;
  pan_tray_count?: number | null;
  longest_tray_lm?: number | null;
  moisture_content_percent?: number | null;
  signed_off?: boolean | null;
  payload: Record<string, unknown>;
  created_at?: string;
  updated_at?: string;
};

export type McpApiKeyRow = {
  id: string;
  name: string;
  key_prefix: string;
  key_hash: string;
  scopes: string[];
  role_hint: Exclude<AppRoleName, 'client'>;
  created_by: string | null;
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
};

export type ClientQuoteRow = {
  quote_id: string;
  client_token_hash: string;
  manage_token_hash: string;
  payload: Record<string, unknown>;
  status: string;
  published_at: string;
  updated_at: string;
  accepted_at: string | null;
  viewed_at: string | null;
  expires_at: string;
  revoked_at: string | null;
};

export type PricingCatalogueRow = {
  id: string;
  catalogue: Record<string, unknown> | null;
  matrix: Record<string, unknown> | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

export type CompanySettingsRow = {
  id: string;
  version: number;
  settings: Record<string, unknown>;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

export type Database = {
  public: {
    Tables: {
      roles: {
        Row: RoleRow;
        Insert: {
          id?: string;
          name: AppRoleName;
          permissions?: RolePermissions;
          created_at?: string;
        };
        Update: {
          name?: AppRoleName;
          permissions?: RolePermissions;
        };
        Relationships: [];
      };
      profiles: {
        Row: ProfileRow;
        Insert: {
          id: string;
          full_name?: string;
          email: string;
          avatar_url?: string | null;
          role_default?: AppRoleName;
          is_active?: boolean;
          phone?: string | null;
          lbp_number?: string | null;
          authority_overrides?: Record<string, unknown>;
          last_signed_in_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          full_name?: string;
          email?: string;
          avatar_url?: string | null;
          role_default?: AppRoleName;
          is_active?: boolean;
          phone?: string | null;
          lbp_number?: string | null;
          authority_overrides?: Record<string, unknown>;
          last_signed_in_at?: string | null;
        };
        Relationships: [];
      };
      staff_invites: {
        Row: StaffInviteRow;
        Insert: {
          id?: string;
          email: string;
          full_name?: string;
          role_default?: AppRoleName;
          phone?: string | null;
          lbp_number?: string | null;
          invited_by?: string | null;
          created_at?: string;
          expires_at?: string;
          accepted_at?: string | null;
          accepted_profile_id?: string | null;
          revoked_at?: string | null;
        };
        Update: {
          full_name?: string;
          role_default?: AppRoleName;
          phone?: string | null;
          lbp_number?: string | null;
          accepted_at?: string | null;
          accepted_profile_id?: string | null;
          revoked_at?: string | null;
        };
        Relationships: [];
      };
      projects: {
        Row: ProjectRow;
        Insert: {
          id?: string;
          project_number: string;
          name: string;
          client_name: string;
          site_address: string;
          stage?: JobWorkflowStage;
          status?: Project['status'];
          drive_folder_id?: string | null;
          roof_area_m2?: number;
          metadata?: Record<string, unknown>;
          assigned_profile_id?: string | null;
          assigned_crew_id?: string | null;
          created_by?: string | null;
        };
        Update: {
          project_number?: string;
          name?: string;
          client_name?: string;
          site_address?: string;
          stage?: JobWorkflowStage;
          status?: Project['status'];
          drive_folder_id?: string | null;
          roof_area_m2?: number;
          metadata?: Record<string, unknown>;
          assigned_profile_id?: string | null;
          assigned_crew_id?: string | null;
        };
        Relationships: [];
      };
      crews: {
        Row: CrewRow;
        Insert: {
          id?: string;
          name: string;
          is_active?: boolean;
          created_by?: string | null;
        };
        Update: {
          name?: string;
          is_active?: boolean;
        };
        Relationships: [];
      };
      crew_members: {
        Row: CrewMemberRow;
        Insert: {
          crew_id: string;
          profile_id: string;
        };
        Update: {
          profile_id?: string;
        };
        Relationships: [];
      };
      project_members: {
        Row: ProjectMemberRow;
        Insert: {
          id?: string;
          project_id: string;
          user_id: string;
          role_id: string;
        };
        Update: {
          role_id?: string;
        };
        Relationships: [];
      };
      events: {
        Row: ProjectEventRow;
        Insert: {
          id?: string;
          project_id: string;
          actor_id?: string | null;
          type: string;
          title: string;
          details?: Record<string, unknown>;
          related_file_id?: string | null;
          is_client_visible?: boolean;
        };
        Update: {
          title?: string;
          details?: Record<string, unknown>;
          is_client_visible?: boolean;
        };
        Relationships: [];
      };
      approvals: {
        Row: ApprovalRow;
        Insert: {
          id?: string;
          project_id: string;
          type: string;
          status?: 'pending' | 'approved' | 'declined';
          requested_by?: string | null;
          decided_by?: string | null;
          decided_at?: string | null;
          notes?: string | null;
        };
        Update: {
          status?: 'pending' | 'approved' | 'declined';
          decided_by?: string | null;
          decided_at?: string | null;
          notes?: string | null;
        };
        Relationships: [];
      };
      quotes_meta: {
        Row: QuoteMetaRow;
        Insert: {
          id?: string;
          project_id: string;
          quote_number: string;
          status?: string;
          version?: number;
          total?: number;
          drive_pdf_id?: string | null;
          quote_id?: string | null;
          base_quote_number?: string | null;
          client_name?: string | null;
          site_address?: string | null;
          subtotal_ex_gst?: number | null;
          cost_ex_gst?: number | null;
          issue_date?: string | null;
          sent_at?: string | null;
          decided_at?: string | null;
          follow_up_days?: number | null;
          follow_up_due_date?: string | null;
          next_action?: string | null;
          last_contact_at?: string | null;
          client_reply_count?: number;
        };
        Update: {
          status?: string;
          version?: number;
          total?: number;
          drive_pdf_id?: string | null;
          quote_id?: string | null;
          base_quote_number?: string | null;
          client_name?: string | null;
          site_address?: string | null;
          subtotal_ex_gst?: number | null;
          cost_ex_gst?: number | null;
          issue_date?: string | null;
          sent_at?: string | null;
          decided_at?: string | null;
          follow_up_days?: number | null;
          follow_up_due_date?: string | null;
          next_action?: string | null;
          last_contact_at?: string | null;
          client_reply_count?: number;
        };
        Relationships: [];
      };
      job_quote_versions: {
        Row: JobQuoteVersionRow;
        Insert: JobQuoteVersionInsert;
        Update: {
          quote_id?: string;
          quote_number?: string;
          base_quote_number?: string | null;
          version?: number;
          status?: string;
          total_nzd?: number;
          payload?: Record<string, unknown>;
          updated_at?: string;
        };
        Relationships: [];
      };
      job_layout_plans: {
        Row: JobLayoutPlanRow;
        Insert: JobLayoutPlanInsert;
        Update: {
          plan_id?: string;
          revision?: string;
          status?: string;
          stage?: string;
          sheet_count?: number;
          roof_area_m2?: number | null;
          start_face_code?: string | null;
          saved_at?: string;
          payload?: Record<string, unknown>;
          updated_at?: string;
        };
        Relationships: [];
      };
      job_sales_orders: {
        Row: JobSalesOrderRow;
        Insert: JobSalesOrderInsert;
        Update: {
          order_number?: string;
          client_name?: string | null;
          quote_id?: string | null;
          quote_number?: string | null;
          status?: string;
          order_date?: string | null;
          required_date?: string | null;
          revision?: string | null;
          gst_percent?: number;
          subtotal_nzd?: number;
          gst_nzd?: number;
          total_nzd?: number;
          deposit_nzd?: number;
          sent_at?: string | null;
          accepted_at?: string | null;
          started_at?: string | null;
          completed_at?: string | null;
          cancelled_at?: string | null;
          payload?: Record<string, unknown>;
          updated_at?: string;
        };
        Relationships: [];
      };
      job_purchase_orders: {
        Row: JobPurchaseOrderRow;
        Insert: JobPurchaseOrderInsert;
        Update: {
          order_number?: string;
          supplier?: string | null;
          status?: string;
          order_date?: string | null;
          required_by_date?: string | null;
          revision?: string | null;
          gst_percent?: number;
          subtotal_nzd?: number;
          gst_nzd?: number;
          total_nzd?: number;
          sent_at?: string | null;
          received_at?: string | null;
          cancelled_at?: string | null;
          payload?: Record<string, unknown>;
          updated_at?: string;
        };
        Relationships: [];
      };
      flashing_drawing_signoffs: {
        Row: FlashingDrawingSignOffRow;
        Insert: FlashingDrawingSignOffInsert;
        Update: {
          state?: 'not_reviewed' | 'approved' | 'rejected';
          comment?: string;
          signed_off_by?: string;
          signed_off_at?: string | null;
          geometry_fingerprint?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      job_activity_log: {
        Row: JobActivityLogRow;
        Insert: JobActivityLogInsert;
        Update: {
          type?: string;
          title?: string;
          details?: string | null;
          author?: string | null;
          entity_id?: string | null;
          entity_type?: string | null;
          occurred_at?: string | null;
          payload?: Record<string, unknown>;
          updated_at?: string;
        };
        Relationships: [];
      };
      job_invoices: {
        Row: JobInvoiceRow;
        Insert: JobInvoiceInsert;
        Update: {
          invoice_number?: string;
          quote_id?: string | null;
          quote_version?: number | null;
          claim_stage?: string | null;
          status?: string;
          date_issued?: string | null;
          due_date?: string | null;
          paid_at?: string | null;
          amount_nzd?: number;
          gst_nzd?: number;
          total_nzd?: number;
          payload?: Record<string, unknown>;
          updated_at?: string;
        };
        Relationships: [];
      };
      job_site_surveys: {
        Row: JobSiteSurveyRow;
        Insert: JobSiteSurveyInsert;
        Update: {
          source_key?: string;
          survey_number?: string;
          status?: string;
          survey_date?: string | null;
          surveyor_name?: string | null;
          pitch_deg?: number | null;
          ridge_length_lm?: number | null;
          eaves_length_lm?: number | null;
          barge_length_lm?: number | null;
          valley_length_lm?: number | null;
          pan_tray_count?: number | null;
          longest_tray_lm?: number | null;
          moisture_content_percent?: number | null;
          signed_off?: boolean | null;
          payload?: Record<string, unknown>;
          updated_at?: string;
        };
        Relationships: [];
      };
      mcp_api_keys: {
        Row: McpApiKeyRow;
        Insert: {
          id?: string;
          name: string;
          key_prefix: string;
          key_hash: string;
          scopes?: string[];
          role_hint?: Exclude<AppRoleName, 'client'>;
          created_by?: string | null;
          created_at?: string;
          last_used_at?: string | null;
          expires_at?: string | null;
          revoked_at?: string | null;
        };
        Update: {
          name?: string;
          scopes?: string[];
          role_hint?: Exclude<AppRoleName, 'client'>;
          last_used_at?: string | null;
          expires_at?: string | null;
          revoked_at?: string | null;
        };
        Relationships: [];
      };
      company_settings: {
        Row: CompanySettingsRow;
        Insert: {
          id?: string;
          version?: number;
          settings?: Record<string, unknown>;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          version?: number;
          settings?: Record<string, unknown>;
          updated_by?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      client_quotes: {
        Row: ClientQuoteRow;
        Insert: {
          quote_id: string;
          client_token_hash: string;
          manage_token_hash: string;
          payload: Record<string, unknown>;
          status: string;
          published_at?: string;
          updated_at?: string;
          accepted_at?: string | null;
          viewed_at?: string | null;
          expires_at?: string;
          revoked_at?: string | null;
        };
        Update: {
          client_token_hash?: string;
          manage_token_hash?: string;
          payload?: Record<string, unknown>;
          status?: string;
          updated_at?: string;
          accepted_at?: string | null;
          viewed_at?: string | null;
          expires_at?: string;
          revoked_at?: string | null;
        };
        Relationships: [];
      };
      pricing_catalogue: {
        Row: PricingCatalogueRow;
        Insert: {
          id?: string;
          catalogue?: Record<string, unknown> | null;
          matrix?: Record<string, unknown> | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          catalogue?: Record<string, unknown> | null;
          matrix?: Record<string, unknown> | null;
          updated_by?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      staff_jobs_safe: {
        Row: ProjectRow;
        Relationships: [];
      };
    };
    Functions: {
      authority_can: {
        Args: { permission: string };
        Returns: boolean;
      };
      get_staff_invite_prefill: {
        Args: { p_email: string };
        Returns: { full_name: string; role_default: AppRoleName }[];
      };
      claim_staff_invite: {
        Args: Record<string, never>;
        Returns: { claimed: boolean; role_default: AppRoleName | null }[];
      };
      touch_staff_sign_in: {
        Args: Record<string, never>;
        Returns: string | null;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};
