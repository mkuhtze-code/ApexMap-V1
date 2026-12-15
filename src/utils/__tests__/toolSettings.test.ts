import assert from 'node:assert/strict';
import { DEFAULT_COMMERCIAL_SETTINGS } from '../../lib/commercial';
import { getDefaults, normalizeCompanySettings } from '../../lib/companySettings';
import {
  buildNumberingPreview,
  DEFAULT_TOOL_SETTINGS,
  getCrmFollowUpDays,
  getEffectiveCommercialSettings,
  getTakeoffWastePercent,
  getToolSettings,
  normalizeToolSettings,
  validateToolSettings
} from '../../lib/toolSettings';

// 1. Old saved company settings with no toolSettings key load safe defaults.
const defaults = getDefaults();
assert.equal(defaults.toolSettings.quoting.minimumGpPercent, 15);
assert.equal(defaults.toolSettings.quoting.labourRatePerHour, 85);
assert.equal(defaults.toolSettings.quoting.gstEnabled, true);
assert.equal(defaults.toolSettings.takeoff.wasteFactorPercent, 5);
assert.equal(defaults.toolSettings.crm.followUpDays, 3);
assert.ok(defaults.toolSettings.crm.sources.length > 0);
const oldSettings = normalizeCompanySettings({ commercial: { gstPercent: 15 } });
assert.equal(oldSettings.toolSettings.takeoff.wasteFactorPercent, 5);
assert.equal(getTakeoffWastePercent(oldSettings), 5);
assert.equal(getCrmFollowUpDays(oldSettings), 3);
assert.deepEqual(getToolSettings({}), DEFAULT_TOOL_SETTINGS);

// 2. Bad or missing values clamp back to safe ranges.
const normalized = normalizeToolSettings({
  quoting: { minimumGpPercent: 140, labourRatePerHour: -20, gstEnabled: false },
  takeoff: { wasteFactorPercent: 90 },
  ordering: { poNotes: '   ' },
  crm: { followUpDays: 0, sources: [] },
  numbering: { jobPrefix: '', jobNext: 0, poPrefix: '   ', poNext: -4, soPrefix: '', soNext: 0, invoicePrefix: '  ', invoiceNext: 0, variationPrefix: '', variationNext: 0 }
});
assert.equal(normalized.quoting.minimumGpPercent, 95);
assert.equal(normalized.quoting.labourRatePerHour, 0);
assert.equal(normalized.quoting.gstEnabled, false);
assert.equal(normalized.takeoff.wasteFactorPercent, 50);
assert.equal(normalized.ordering.poNotes, DEFAULT_TOOL_SETTINGS.ordering.poNotes);
assert.equal(normalized.crm.followUpDays, 1);
assert.deepEqual(normalized.crm.sources, DEFAULT_TOOL_SETTINGS.crm.sources);
assert.equal(normalized.numbering.jobPrefix, DEFAULT_TOOL_SETTINGS.numbering.jobPrefix);
assert.equal(normalized.numbering.jobNext, 1);
assert.equal(normalized.numbering.poPrefix, DEFAULT_TOOL_SETTINGS.numbering.poPrefix);
assert.equal(normalized.numbering.poNext, 1);
assert.equal(normalized.numbering.soPrefix, DEFAULT_TOOL_SETTINGS.numbering.soPrefix);
assert.equal(normalized.numbering.soNext, 1);
assert.equal(normalized.numbering.invoicePrefix, DEFAULT_TOOL_SETTINGS.numbering.invoicePrefix);
assert.equal(normalized.numbering.invoiceNext, 1);
assert.equal(normalized.numbering.variationPrefix, DEFAULT_TOOL_SETTINGS.numbering.variationPrefix);
assert.equal(normalized.numbering.variationNext, 1);

// 3. GST off passes 0 into the same commercial helper without changing the saved rate.
const off = getEffectiveCommercialSettings(DEFAULT_COMMERCIAL_SETTINGS, {
  ...DEFAULT_TOOL_SETTINGS,
  quoting: { ...DEFAULT_TOOL_SETTINGS.quoting, gstEnabled: false }
});
assert.equal(off.gstPercent, 0);
assert.equal(DEFAULT_COMMERCIAL_SETTINGS.gstPercent, 15);
const on = getEffectiveCommercialSettings(DEFAULT_COMMERCIAL_SETTINGS, DEFAULT_TOOL_SETTINGS);
assert.equal(on.gstPercent, 15);

// 4. Preview shows the next quote, job and purchase order numbers.
const preview = buildNumberingPreview(
  { ...DEFAULT_COMMERCIAL_SETTINGS, quoteNumberPrefix: 'QT-', quoteNumberNext: 1042 },
  {
    ...DEFAULT_TOOL_SETTINGS,
    numbering: { ...DEFAULT_TOOL_SETTINGS.numbering, jobPrefix: 'ARCH-2026-', jobNext: 104, poPrefix: 'PO-', poNext: 88, soPrefix: 'SO-', soNext: 55, invoicePrefix: 'INV-', invoiceNext: 77, variationPrefix: 'VO-', variationNext: 44 }
  }
);
assert.deepEqual(
  preview.map((row) => row.value),
  ['QT-1042', 'ARCH-2026-104', 'PO-88', 'SO-55', 'INV-77', 'VO-44']
);

// 5. Validation catches bad tool values.
const errors = validateToolSettings({
  ...DEFAULT_TOOL_SETTINGS,
  quoting: { ...DEFAULT_TOOL_SETTINGS.quoting, minimumGpPercent: 100 },
  crm: { ...DEFAULT_TOOL_SETTINGS.crm, followUpDays: 0, sources: [] },
  numbering: { ...DEFAULT_TOOL_SETTINGS.numbering, jobPrefix: ' ', soPrefix: '', variationPrefix: '' }
});
assert.ok(errors.some((error) => error.includes('Minimum GP')));
assert.ok(errors.some((error) => error.includes('Follow-up days')));
assert.ok(errors.some((error) => error.includes('lead source')));
assert.ok(errors.some((error) => error.includes('Job number prefix')));
assert.ok(errors.some((error) => error.includes('Sales order prefix')));
assert.ok(errors.some((error) => error.includes('Variation prefix')));
assert.deepEqual(validateToolSettings(DEFAULT_TOOL_SETTINGS), []);

console.log('toolSettings tests passed');
