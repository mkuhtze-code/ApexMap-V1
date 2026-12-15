import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { createCrew, fetchCrews } from '../lib/teamsRepository';
import type { CrewRecord } from '../lib/teamTypes';

export function useCrews() {
  const { supabaseUser, isLocalFallbackMode, profile } = useAuth();
  const hasSupabaseSession = Boolean(supabaseUser && !isLocalFallbackMode);
  const actorId = supabaseUser?.id || profile?.id || null;
  const [crews, setCrews] = useState<CrewRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    const list = await fetchCrews({ hasSupabaseSession });
    setCrews(list);
    setLoading(false);
  }, [hasSupabaseSession]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const addCrew = useCallback(
    async (name: string, memberIds: string[]) => {
      const res = await createCrew({
        name,
        memberIds,
        actorId,
        hasSupabaseSession
      });
      if (res.ok && res.crew) {
        setCrews((prev) => [...prev, res.crew!].sort((a, b) => a.name.localeCompare(b.name)));
      }
      return res;
    },
    [actorId, hasSupabaseSession]
  );

  return { crews, loading, reload, addCrew };
}
