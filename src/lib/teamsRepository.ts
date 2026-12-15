import { TeamMember } from '../types/crm';
import { AppRoleName } from '../types/database';
import { mapTeamRoleToAppRole } from './adminUsers';
import { isSupabaseConfigured, supabase } from './supabase';
import type { CrewRecord, DirectoryPerson } from './teamTypes';

const LOCAL_CREWS_KEY = 'archtech_crews_v1';

export function readLocalCrews(): CrewRecord[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LOCAL_CREWS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.id === 'string' && typeof item.name === 'string')
      .map((item) => ({
        id: String(item.id),
        name: String(item.name),
        memberIds: Array.isArray(item.memberIds) ? item.memberIds.map(String) : [],
        isActive: item.isActive !== false,
        createdAt: String(item.createdAt || new Date().toISOString())
      }));
  } catch {
    return [];
  }
}

function writeLocalCrews(crews: CrewRecord[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(LOCAL_CREWS_KEY, JSON.stringify(crews));
  } catch {
    // ignore storage quota
  }
}

function localTeamDirectory(teamMembers: TeamMember[]): DirectoryPerson[] {
  return teamMembers.map((member) => ({
    id: member.id,
    fullName: member.name,
    email: member.email,
    role: mapTeamRoleToAppRole(member.role),
    isActive: member.activeOnSite !== false,
    phone: member.phone || undefined
  }));
}

/**
 * Staff list for assignment controls. Admin sees every profile through RLS.
 * If the live query is not available, the local team directory is used.
 */
export async function fetchTeamDirectory(opts: {
  hasSupabaseSession: boolean;
  localTeamMembers: TeamMember[];
}): Promise<DirectoryPerson[]> {
  if (isSupabaseConfigured && supabase && opts.hasSupabaseSession) {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, email, role_default, is_active, phone')
      .order('full_name', { ascending: true });
    if (!error && data && data.length > 0) {
      return data.map((row) => ({
        id: row.id,
        fullName: row.full_name || row.email.split('@')[0],
        email: row.email,
        role: row.role_default as AppRoleName,
        isActive: row.is_active,
        phone: row.phone || undefined
      }));
    }
  }
  return localTeamDirectory(opts.localTeamMembers);
}

export async function fetchCrews(opts: {
  hasSupabaseSession: boolean;
}): Promise<CrewRecord[]> {
  if (isSupabaseConfigured && supabase && opts.hasSupabaseSession) {
    const { data, error } = await supabase
      .from('crews')
      .select('id, name, is_active, created_at')
      .eq('is_active', true)
      .order('name', { ascending: true });
    if (!error && data) {
      const { data: memberRows } = await supabase
        .from('crew_members')
        .select('crew_id, profile_id');
      const membersByCrew = new Map<string, string[]>();
      for (const row of memberRows || []) {
        const list = membersByCrew.get(row.crew_id) || [];
        list.push(row.profile_id);
        membersByCrew.set(row.crew_id, list);
      }
      return data.map((row) => ({
        id: row.id,
        name: row.name,
        memberIds: membersByCrew.get(row.id) || [],
        isActive: row.is_active !== false,
        createdAt: row.created_at
      }));
    }
  }
  return readLocalCrews();
}

export async function createCrew(opts: {
  name: string;
  memberIds: string[];
  actorId?: string | null;
  hasSupabaseSession: boolean;
}): Promise<{ ok: boolean; crew?: CrewRecord; error?: string }> {
  const name = opts.name.trim();
  const memberIds = Array.from(new Set(opts.memberIds.filter(Boolean)));
  if (!name) return { ok: false, error: 'Give the crew a name.' };
  if (name.length > 60) return { ok: false, error: 'Crew name is too long.' };
  if (memberIds.length === 0) return { ok: false, error: 'Pick at least one person for the crew.' };

  if (isSupabaseConfigured && supabase && opts.hasSupabaseSession) {
    const { data, error } = await supabase
      .from('crews')
      .insert({ name, is_active: true, created_by: opts.actorId || null })
      .select('id, name, is_active, created_at')
      .single();
    if (error || !data) {
      return { ok: false, error: error?.message || 'Unable to create the crew.' };
    }
    const { error: memberError } = await supabase.from('crew_members').insert(
      memberIds.map((profileId) => ({ crew_id: data.id, profile_id: profileId }))
    );
    if (memberError) {
      return { ok: false, error: memberError.message };
    }
    return {
      ok: true,
      crew: {
        id: data.id,
        name: data.name,
        memberIds,
        isActive: data.is_active !== false,
        createdAt: data.created_at
      }
    };
  }

  const existing = readLocalCrews();
  if (existing.some((crew) => crew.name.toLowerCase() === name.toLowerCase())) {
    return { ok: false, error: `A crew named "${name}" already exists.` };
  }
  const crew: CrewRecord = {
    id: `crew-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    memberIds,
    isActive: true,
    createdAt: new Date().toISOString()
  };
  writeLocalCrews([...existing, crew]);
  return { ok: true, crew };
}

export async function updateCrew(opts: {
  id: string;
  name: string;
  memberIds: string[];
  hasSupabaseSession: boolean;
}): Promise<{ ok: boolean; crew?: CrewRecord; error?: string }> {
  const name = opts.name.trim();
  const memberIds = Array.from(new Set(opts.memberIds.filter(Boolean)));
  if (!name) return { ok: false, error: 'Give the crew a name.' };
  if (name.length > 60) return { ok: false, error: 'Crew name is too long.' };
  if (memberIds.length === 0) return { ok: false, error: 'Pick at least one person for the crew.' };

  if (isSupabaseConfigured && supabase && opts.hasSupabaseSession) {
    const { data, error } = await supabase
      .from('crews')
      .update({ name })
      .eq('id', opts.id)
      .select('id, name, is_active, created_at')
      .single();
    if (error || !data) {
      return { ok: false, error: error?.message || 'Unable to rename the crew.' };
    }
    const { error: removeError } = await supabase
      .from('crew_members')
      .delete()
      .eq('crew_id', opts.id);
    if (removeError) return { ok: false, error: removeError.message };
    const { error: insertError } = await supabase.from('crew_members').insert(
      memberIds.map((profileId) => ({ crew_id: opts.id, profile_id: profileId }))
    );
    if (insertError) return { ok: false, error: insertError.message };
    return {
      ok: true,
      crew: {
        id: data.id,
        name: data.name,
        memberIds,
        isActive: data.is_active !== false,
        createdAt: data.created_at
      }
    };
  }

  const existing = readLocalCrews();
  if (existing.some((crew) => crew.id !== opts.id && crew.name.toLowerCase() === name.toLowerCase())) {
    return { ok: false, error: `A crew named "${name}" already exists.` };
  }
  const current = existing.find((crew) => crew.id === opts.id);
  if (!current) return { ok: false, error: 'That crew no longer exists.' };
  const next: CrewRecord = { ...current, name, memberIds };
  writeLocalCrews(existing.map((crew) => (crew.id === opts.id ? next : crew)));
  return { ok: true, crew: next };
}

export async function deleteCrew(opts: {
  id: string;
  hasSupabaseSession: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  if (isSupabaseConfigured && supabase && opts.hasSupabaseSession) {
    const { error } = await supabase.from('crews').delete().eq('id', opts.id);
    if (error) return { ok: false, error: error.message || 'Unable to remove the crew.' };
    return { ok: true };
  }
  const existing = readLocalCrews();
  if (!existing.some((crew) => crew.id === opts.id)) {
    return { ok: false, error: 'That crew no longer exists.' };
  }
  writeLocalCrews(existing.filter((crew) => crew.id !== opts.id));
  return { ok: true };
}
