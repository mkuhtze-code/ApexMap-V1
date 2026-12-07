import assert from 'node:assert/strict';
import {
  getActiveJobTypes,
  getDefaultDeliveryMethod,
  getDefaults,
  getDeliveryEtaLabel,
  getEnabledDeliveryMethods,
  getVisibleBoardStages,
  normalizeCompanySettings,
  readCachedCompanySettings,
  resolveCompanyDefaultPitchDeg,
  saveCompanySettings,
  validateCompanySettings
} from '../../lib/companySettings';
import { canAccessSettings, canManageCompanySettings } from '../../lib/authority';
import {
  DEFAULT_USER_PREFERENCES,
  hasCustomUserPreferences,
  saveUserPreferences
} from '../../lib/userPreferences';

// Lightweight in-memory localStorage mock for pure Node tsx test execution
const memStorage = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (key: string) => memStorage.get(key) ?? null,
  setItem: (key: string, val: string) => {
    memStorage.set(key, String(val));
  },
  removeItem: (key: string) => {
    memStorage.delete(key);
  },
  clear: () => {
    memStorage.clear();
  },
  key: (idx: number) => Array.from(memStorage.keys())[idx] ?? null,
  get length() {
    return memStorage.size;
  }
};

async function runCompanySettingsTests() {
  memStorage.clear();

  // 1. Defaults are valid
  const defaults = getDefaults();
  const baseValidation = validateCompanySettings(defaults);
  assert.equal(baseValidation.ok, true, baseValidation.errors.join('; '));
  assert.equal(baseValidation.errors.length, 0);

  // 2. Partial deep-merge preserves sibling sections and nested keys
  const merged = normalizeCompanySettings({
    rollForming: { defaultLeadDays: 6 },
    schedule: { dayEnd: '18:00' }
  });
  assert.equal(merged.rollForming.defaultLeadDays, 6);
  assert.equal(merged.rollForming.maxRunLengthM, defaults.rollForming.maxRunLengthM);
  assert.equal(merged.schedule.dayEnd, '18:00');
  assert.equal(merged.schedule.dayStart, defaults.schedule.dayStart);
  assert.equal(merged.schedule.workingDays.mon, true);
  assert.equal(merged.companyProfile.tradeName, defaults.companyProfile.tradeName);

  // 3. Validation rejections
  assert.equal(
    validateCompanySettings(
      normalizeCompanySettings({ geometryDefaults: { defaultPitchDeg: 0.5 } })
    ).ok,
    false,
    'Pitch below 1 degree should fail validation'
  );
  assert.equal(
    validateCompanySettings(
      normalizeCompanySettings({ geometryDefaults: { defaultPitchDeg: 70 } })
    ).ok,
    false,
    'Pitch above 65 degrees should fail validation'
  );

  assert.equal(
    validateCompanySettings({
      ...defaults,
      delivery: {
        ...defaults.delivery,
        methods: defaults.delivery.methods.map((m) => ({ ...m, enabled: false }))
      }
    }).ok,
    false,
    'Zero enabled delivery methods should fail validation'
  );

  assert.equal(
    validateCompanySettings({
      ...defaults,
      delivery: {
        ...defaults.delivery,
        defaultMethodId: 'other' // disabled in defaults
      }
    }).ok,
    false,
    'Default delivery method pointing to disabled method should fail validation'
  );

  assert.equal(
    validateCompanySettings({
      ...defaults,
      delivery: {
        ...defaults.delivery,
        defaultMethodId: 'nonexistent_method'
      }
    }).ok,
    false,
    'Default delivery method pointing to nonexistent method should fail validation'
  );

  assert.equal(
    validateCompanySettings({
      ...defaults,
      schedule: {
        ...defaults.schedule,
        workingDays: {
          mon: false,
          tue: false,
          wed: false,
          thu: false,
          fri: false,
          sat: false,
          sun: false
        }
      }
    }).ok,
    false,
    'Zero working days should fail validation'
  );

  assert.equal(
    validateCompanySettings({
      ...defaults,
      schedule: {
        ...defaults.schedule,
        dayStart: '17:00',
        dayEnd: '07:00'
      }
    }).ok,
    false,
    'dayStart >= dayEnd should fail validation'
  );

  assert.equal(
    validateCompanySettings({
      ...defaults,
      jobsPipeline: {
        ...defaults.jobsPipeline,
        visibleBoardColumns: []
      }
    }).ok,
    false,
    'Zero visible board columns should fail validation'
  );

  assert.equal(
    validateCompanySettings({
      ...defaults,
      jobsPipeline: {
        ...defaults.jobsPipeline,
        jobTypes: defaults.jobsPipeline.jobTypes.map((jt) => ({ ...jt, active: false }))
      }
    }).ok,
    false,
    'Zero active job types should fail validation'
  );

  assert.equal(
    validateCompanySettings({
      ...defaults,
      companyProfile: {
        ...defaults.companyProfile,
        tradeName: '   '
      }
    }).ok,
    false,
    'Empty tradeName should fail validation'
  );

  // 4. Authority helpers & role enforcement on saveCompanySettings
  assert.equal(canManageCompanySettings('admin'), true);
  assert.equal(canManageCompanySettings('estimator'), false);
  assert.equal(canManageCompanySettings('pm'), false);
  assert.equal(canManageCompanySettings('site_lead'), false);
  assert.equal(canManageCompanySettings('client'), false);

  assert.equal(canAccessSettings('admin'), true);
  assert.equal(canAccessSettings('estimator'), true);
  assert.equal(canAccessSettings('pm'), true);
  assert.equal(canAccessSettings('site_lead'), true);
  assert.equal(canAccessSettings('client'), false);

  for (const role of ['estimator', 'pm', 'site_lead'] as const) {
    const denied = await saveCompanySettings(
      { companyProfile: { tradeName: 'Unauthorized Edit' } },
      { actorRole: role, hasSupabaseSession: false }
    );
    assert.equal(denied.ok, false, `Role ${role} should be rejected`);
  }

  // Admin save persists to localStorage and leaves sibling values intact
  const saved = await saveCompanySettings(
    {
      companyProfile: { tradeName: 'Kiwi Metal Roofing Ltd', defaultRegion: 'Waikato / Hamilton' },
      geometryDefaults: { defaultPitchDeg: 18 },
      rollForming: { requireRollFormDateBeforeOrderLock: true, maxRunLengthM: 14 }
    },
    { actorRole: 'admin', hasSupabaseSession: false }
  );
  assert.equal(saved.ok, true);
  assert.equal(saved.source, 'local');

  const cached = readCachedCompanySettings();
  assert.equal(cached.companyProfile.tradeName, 'Kiwi Metal Roofing Ltd');
  assert.equal(cached.companyProfile.defaultRegion, 'Waikato / Hamilton');
  assert.equal(cached.geometryDefaults.defaultPitchDeg, 18);
  assert.equal(cached.rollForming.requireRollFormDateBeforeOrderLock, true);
  assert.equal(cached.rollForming.maxRunLengthM, 14);

  // 5. Consumer selector helpers
  const configured = normalizeCompanySettings({
    jobsPipeline: {
      visibleBoardColumns: ['enquiry_measure', 'quoting', 'active_onsite'],
      jobTypes: [
        { id: 'new_roof', label: 'New roof', category: 'New Residential Build', active: true },
        { id: 'repair', label: 'Repair', category: 'Repairs & Maintenance', active: false }
      ]
    },
    delivery: {
      defaultMethodId: 'hiab',
      methods: defaults.delivery.methods.map((m) =>
        m.id === 'standard_truck' ? { ...m, enabled: false } : m
      )
    }
  });

  const activeTypes = getActiveJobTypes(configured);
  assert.equal(activeTypes.length, 1);
  assert.equal(activeTypes[0].id, 'new_roof');

  const visibleCols = getVisibleBoardStages(configured);
  assert.deepEqual(visibleCols, ['enquiry_measure', 'quoting', 'active_onsite']);

  const enabledDelivery = getEnabledDeliveryMethods(configured);
  assert.equal(enabledDelivery.some((m) => m.id === 'standard_truck'), false);
  const defMethod = getDefaultDeliveryMethod(configured);
  assert.equal(defMethod.id, 'hiab');
  assert.equal(
    getDeliveryEtaLabel({ defaultLeadDays: 0, orderUrgency: 'Foreman Branch Collection', label: 'Pickup' }),
    'Same Day Collection'
  );
  assert.equal(
    getDeliveryEtaLabel({ defaultLeadDays: 1, orderUrgency: 'Urgent Same-Day HIAB', label: 'HIAB' }),
    'Next-Day / Priority HIAB'
  );
  assert.equal(
    getDeliveryEtaLabel({ defaultLeadDays: 3, orderUrgency: 'Standard Delivery', label: 'Truck' }),
    '3 business days'
  );

  // 6. Pitch fallback and user preference customization check
  assert.equal(hasCustomUserPreferences('user-fresh'), false);
  saveUserPreferences('user-fresh', { defaultPitchDeg: 12 });
  assert.equal(hasCustomUserPreferences('user-fresh'), true);
  assert.equal(DEFAULT_USER_PREFERENCES.defaultPitchDeg, 15);
  assert.equal(
    resolveCompanyDefaultPitchDeg(DEFAULT_USER_PREFERENCES, cached, 22.5),
    18
  );

  console.log('CompanySettings tests passed.');
}

runCompanySettingsTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
