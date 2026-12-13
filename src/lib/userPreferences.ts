export interface UserPreferences {
  uiDensity: 'comfortable' | 'compact';
  defaultPitchDeg: number;
  pitchUnit: 'deg' | 'slope_ratio';
  emailApprovalAlerts: boolean;
  siteUpdateAlerts: boolean;
  flashingWorkshopAlerts: boolean;
  phone: string;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  uiDensity: 'comfortable',
  defaultPitchDeg: 15,
  pitchUnit: 'deg',
  emailApprovalAlerts: true,
  siteUpdateAlerts: true,
  flashingWorkshopAlerts: true,
  phone: ''
};

export const USER_PREFERENCES_EVENT = 'archtech-user-prefs-updated';

function storageKey(userId?: string | null): string {
  const cleanId = (userId || 'local-operator').trim() || 'local-operator';
  return `archtech_user_prefs_${cleanId}`;
}

export function hasCustomUserPreferences(userId?: string | null): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    return Boolean(localStorage.getItem(storageKey(userId)));
  } catch {
    return false;
  }
}

export function loadUserPreferences(userId?: string | null): UserPreferences {
  if (typeof localStorage === 'undefined') {
    return { ...DEFAULT_USER_PREFERENCES };
  }
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (!raw) return { ...DEFAULT_USER_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    const pitchNum = Number(parsed.defaultPitchDeg);
    return {
      uiDensity: parsed.uiDensity === 'compact' ? 'compact' : 'comfortable',
      defaultPitchDeg:
        Number.isFinite(pitchNum) && pitchNum >= 1 && pitchNum <= 65
          ? pitchNum
          : DEFAULT_USER_PREFERENCES.defaultPitchDeg,
      pitchUnit: parsed.pitchUnit === 'slope_ratio' ? 'slope_ratio' : 'deg',
      emailApprovalAlerts:
        typeof parsed.emailApprovalAlerts === 'boolean'
          ? parsed.emailApprovalAlerts
          : DEFAULT_USER_PREFERENCES.emailApprovalAlerts,
      siteUpdateAlerts:
        typeof parsed.siteUpdateAlerts === 'boolean'
          ? parsed.siteUpdateAlerts
          : DEFAULT_USER_PREFERENCES.siteUpdateAlerts,
      flashingWorkshopAlerts:
        typeof parsed.flashingWorkshopAlerts === 'boolean'
          ? parsed.flashingWorkshopAlerts
          : DEFAULT_USER_PREFERENCES.flashingWorkshopAlerts,
      phone: typeof parsed.phone === 'string' ? parsed.phone : ''
    };
  } catch {
    return { ...DEFAULT_USER_PREFERENCES };
  }
}

export function saveUserPreferences(
  userId: string | null | undefined,
  updates: Partial<UserPreferences>
): UserPreferences {
  const current = loadUserPreferences(userId);
  const next: UserPreferences = {
    ...current,
    ...updates
  };
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(storageKey(userId), JSON.stringify(next));
    } catch {
      // ignore quota errors cleanly
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent(USER_PREFERENCES_EVENT, { detail: next }));
    } catch {
      // ignore custom event failures
    }
  }
  return next;
}
