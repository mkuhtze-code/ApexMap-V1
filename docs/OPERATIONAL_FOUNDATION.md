# ApexMap Operational Foundation (Phase 1)

Phase 1 introduces a durable hybrid architecture while preserving all existing ExactRoofing, Plan Triage, Flashing Workshop, and Quote Builder capabilities:

- **Supabase** stores operational records: `profiles`, `roles`, `projects`, `project_members`, `events`, `approvals`, and `quotes_meta`.
- **Google Drive** remains the company document source of truth (`Archtech / Jobs / <ProjectNumber> – <ClientName> – <SiteAddress>`).

---

## 1. Supabase Setup

1. Create a Supabase project (or open an existing one).
2. Open the **SQL Editor** and run `supabase/migrations/001_operational_foundation.sql`.
   - This creates the 7 tables, seeds the 6 roles (`admin`, `pm`, `estimator`, `site_lead`, `lbp`, `client`), adds an `auth.users -> public.profiles` trigger, and enables Row Level Security (RLS).
3. In **Authentication → Providers**, enable **Google** if you want staff to authenticate with Supabase using Google.
4. To promote the first operator to `admin`, run in the SQL Editor after their first sign-in:
   ```sql
   update public.profiles
   set role_default = 'admin'
   where lower(email) = 'you@company.co.nz';
   ```
5. Copy `.env.example` to `.env` (or configure secrets) and set:
   ```bash
   VITE_SUPABASE_URL="https://YOUR-PROJECT.supabase.co"
   VITE_SUPABASE_ANON_KEY="YOUR_SUPABASE_ANON_KEY"
   ```
   > Never place `SUPABASE_SERVICE_ROLE_KEY` in any `VITE_*` client variable.

---

## 2. Google Drive Integration

1. Use the **Sign in with Google** button in the Top Bar or inside a project's **Job Files & Team** panel.
2. Access tokens are kept **in memory only** (cleared on sign-out or reload).
3. When creating a new job (or linking an existing project), ApexMap creates:
   `Archtech / Jobs / <ProjectNumber> – <ClientName> – <SiteAddress>`
   and stores `drive_folder_id` on `projects`.
4. Inside **Projects → Drawings & Site Photos** (and the **Drive Job Files** panel), staff can list folder contents, upload plans/photos/docs, open or download files, and remove files with explicit confirmation.

---

## 3. Graceful Local Dev Fallback

If `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` are not configured yet (or the user has not signed in to Supabase), the app falls back gracefully to local demo records so ExactRoofing, Plan Triage, and UI workflows continue working without crashes.
