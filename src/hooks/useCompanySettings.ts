import { useEffect, useState } from 'react';
import {
  COMPANY_SETTINGS_EVENT,
  CompanySettings,
  loadCompanySettings,
  readCachedCompanySettings
} from '../lib/companySettings';
import { useAuth } from '../contexts/AuthContext';
import { setCommercialSettings } from '../lib/commercial';
import { getEffectiveCommercialSettings, getToolSettings } from '../lib/toolSettings';
import {
  loadUserPreferences,
  USER_PREFERENCES_EVENT,
  UserPreferences
} from '../lib/userPreferences';

export function useCompanySettings(): CompanySettings {
  const { isAuthReady, supabaseConfigured, supabaseUser } = useAuth();
  const [settings, setSettings] = useState<CompanySettings>(() => {
    const initial = readCachedCompanySettings();
    setCommercialSettings(getEffectiveCommercialSettings(initial.commercial, getToolSettings(initial)));
    return initial;
  });

  // Keep the quoting helpers (GST, validity, numbering) in step with the active settings.
  useEffect(() => {
    setCommercialSettings(getEffectiveCommercialSettings(settings.commercial, getToolSettings(settings)));
  }, [settings]);

  useEffect(() => {
    const onUpdated = (e: Event) => {
      const detail = (e as CustomEvent<CompanySettings>).detail;
      if (detail) {
        setSettings(detail);
      } else {
        setSettings(readCachedCompanySettings());
      }
    };
    window.addEventListener(COMPANY_SETTINGS_EVENT, onUpdated);
    return () => window.removeEventListener(COMPANY_SETTINGS_EVENT, onUpdated);
  }, []);

  useEffect(() => {
    if (!isAuthReady || !supabaseConfigured || !supabaseUser) return;
    let cancelled = false;
    loadCompanySettings({ hasSupabaseSession: true }).then((res) => {
      if (!cancelled) {
        setSettings(res.settings);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isAuthReady, supabaseConfigured, supabaseUser]);

  return settings;
}

export function useUserPreferences(): UserPreferences {
  const { supabaseUser, profile } = useAuth();
  const userId = supabaseUser?.id || profile?.id || 'local-operator';
  const [prefs, setPrefs] = useState<UserPreferences>(() => loadUserPreferences(userId));

  useEffect(() => {
    setPrefs(loadUserPreferences(userId));
  }, [userId]);

  useEffect(() => {
    const onUpdated = () => {
      setPrefs(loadUserPreferences(userId));
    };
    window.addEventListener(USER_PREFERENCES_EVENT, onUpdated);
    return () => window.removeEventListener(USER_PREFERENCES_EVENT, onUpdated);
  }, [userId]);

  return prefs;
}
