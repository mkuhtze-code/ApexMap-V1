import type { CompanySettings } from './companySettings';
import type { CommercialSettings } from './commercial';
import type { OffcutConfig } from '../types/offcutPlan';
import { DEFAULT_OFFCUT_CONFIG, normalizeOffcutConfig, validateOffcutConfig } from '../utils/offcutPlan/config';

/**
 * Per-tool defaults stored inside the existing company_settings JSONB row.
 * All values are additive. A missing section or key loads with the safe default.
 */
export interface ToolSettings {
  quoting: {
    minimumGpPercent: number;
    labourRatePerHour: number;
    gstEnabled: boolean;
  };
  takeoff: {
    wasteFactorPercent: number;
  };
  ordering: {
    poNotes: string;
  };
  crm: {
    followUpDays: number;
    sources: string[];
  };
  numbering: {
    jobPrefix: string;
    jobNext: number;
    poPrefix: string;
    poNext: number;
    soPrefix: string;
    soNext: number;
    invoicePrefix: string;
    invoiceNext: number;
    variationPrefix: string;
    variationNext: number;
  };
  /** Shared offcut sheet plan settings (roof, walls and flat stock). */
  offcut: OffcutConfig;
}

export const DEFAULT_TOOL_SETTINGS: ToolSettings = {
  quoting: {
    minimumGpPercent: 15,
    labourRatePerHour: 85,
    gstEnabled: true
  },
  takeoff: {
    wasteFactorPercent: 5
  },
  ordering: {
    poNotes: 'Confirm site access, delivery date and crane or HIAB needs before ordering.'
  },
  crm: {
    followUpDays: 3,
    sources: ['Referral', 'Repeat client', 'Architect', 'Builder', 'Website', 'Walk-in']
  },
  numbering: {
    jobPrefix: 'ARCH-',
    jobNext: 1000,
    poPrefix: 'PO-',
    poNext: 1000,
    soPrefix: 'SO-',
    soNext: 1000,
    invoicePrefix: 'INV-',
    invoiceNext: 1000,
    variationPrefix: 'VO-',
    variationNext: 1000
  },
  offcut: DEFAULT_OFFCUT_CONFIG
};

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function cleanText(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function cleanPrefix(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const clean = value.trim();
  return clean ? clean.slice(0, 16) : fallback;
}

function cleanSources(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return [...fallback];
  const list = Array.from(
    new Set(
      value
        .map((item) => String(item).trim())
        .filter(Boolean)
        .slice(0, 30)
    )
  );
  return list.length > 0 ? list : [...fallback];
}

export function normalizeToolSettings(input?: unknown): ToolSettings {
  const raw = (input && typeof input === 'object' ? input : {}) as Partial<ToolSettings>;
  const quoting = (raw.quoting || {}) as Partial<ToolSettings['quoting']>;
  const takeoff = (raw.takeoff || {}) as Partial<ToolSettings['takeoff']>;
  const ordering = (raw.ordering || {}) as Partial<ToolSettings['ordering']>;
  const crm = (raw.crm || {}) as Partial<ToolSettings['crm']>;
  const numbering = (raw.numbering || {}) as Partial<ToolSettings['numbering']>;
  const offcut = raw.offcut;

  return {
    quoting: {
      minimumGpPercent: Math.round(
        clampNumber(
          quoting.minimumGpPercent,
          DEFAULT_TOOL_SETTINGS.quoting.minimumGpPercent,
          0,
          95
        ) * 10
      ) / 10,
      labourRatePerHour: Math.round(
        clampNumber(
          quoting.labourRatePerHour,
          DEFAULT_TOOL_SETTINGS.quoting.labourRatePerHour,
          0,
          1000
        ) * 100
      ) / 100,
      gstEnabled:
        typeof quoting.gstEnabled === 'boolean'
          ? quoting.gstEnabled
          : DEFAULT_TOOL_SETTINGS.quoting.gstEnabled
    },
    takeoff: {
      wasteFactorPercent: Math.round(
        clampNumber(
          takeoff.wasteFactorPercent,
          DEFAULT_TOOL_SETTINGS.takeoff.wasteFactorPercent,
          0,
          50
        ) * 10
      ) / 10
    },
    ordering: {
      poNotes: cleanText(ordering.poNotes, DEFAULT_TOOL_SETTINGS.ordering.poNotes).slice(0, 1000)
    },
    crm: {
      followUpDays: Math.round(
        clampNumber(
          crm.followUpDays,
          DEFAULT_TOOL_SETTINGS.crm.followUpDays,
          1,
          60
        )
      ),
      sources: cleanSources(crm.sources, DEFAULT_TOOL_SETTINGS.crm.sources)
    },
    numbering: {
      jobPrefix: cleanPrefix(numbering.jobPrefix, DEFAULT_TOOL_SETTINGS.numbering.jobPrefix),
      jobNext: Math.round(
        clampNumber(numbering.jobNext, DEFAULT_TOOL_SETTINGS.numbering.jobNext, 1, 999999)
      ),
      poPrefix: cleanPrefix(numbering.poPrefix, DEFAULT_TOOL_SETTINGS.numbering.poPrefix),
      poNext: Math.round(
        clampNumber(numbering.poNext, DEFAULT_TOOL_SETTINGS.numbering.poNext, 1, 999999)
      ),
      soPrefix: cleanPrefix(numbering.soPrefix, DEFAULT_TOOL_SETTINGS.numbering.soPrefix),
      soNext: Math.round(
        clampNumber(numbering.soNext, DEFAULT_TOOL_SETTINGS.numbering.soNext, 1, 999999)
      ),
      invoicePrefix: cleanPrefix(
        numbering.invoicePrefix,
        DEFAULT_TOOL_SETTINGS.numbering.invoicePrefix
      ),
      invoiceNext: Math.round(
        clampNumber(numbering.invoiceNext, DEFAULT_TOOL_SETTINGS.numbering.invoiceNext, 1, 999999)
      ),
      variationPrefix: cleanPrefix(
        numbering.variationPrefix,
        DEFAULT_TOOL_SETTINGS.numbering.variationPrefix
      ),
      variationNext: Math.round(
        clampNumber(
          numbering.variationNext,
          DEFAULT_TOOL_SETTINGS.numbering.variationNext,
          1,
          999999
        )
      )
    },
    offcut: normalizeOffcutConfig(offcut)
  };
}

/** Additive read: old saved company settings have no toolSettings key yet. */
export function getToolSettings(settings?: Partial<CompanySettings> | null): ToolSettings {
  return normalizeToolSettings(settings?.toolSettings);
}

/**
 * Existing commercial helpers read GST percent. When GST is switched off for
 * quoting, pass 0 to those same helpers without changing any pricing formula.
 */
export function getEffectiveCommercialSettings(
  commercial: CommercialSettings,
  tools: ToolSettings
): CommercialSettings {
  return {
    ...commercial,
    gstPercent: tools.quoting.gstEnabled ? commercial.gstPercent : 0
  };
}

export function getTakeoffWastePercent(settings?: Partial<CompanySettings> | null): number {
  return getToolSettings(settings).takeoff.wasteFactorPercent;
}

export function getCrmFollowUpDays(settings?: Partial<CompanySettings> | null): number {
  return getToolSettings(settings).crm.followUpDays;
}

export interface NumberingPreviewRow {
  key: 'quote' | 'job' | 'po' | 'so' | 'invoice' | 'variation';
  label: string;
  value: string;
}

/** Read-only preview of the next number for each document type. */
export function buildNumberingPreview(
  commercial: CommercialSettings,
  tools: ToolSettings
): NumberingPreviewRow[] {
  return [
    {
      key: 'quote',
      label: 'Next quote',
      value: `${commercial.quoteNumberPrefix}${commercial.quoteNumberNext}`
    },
    {
      key: 'job',
      label: 'Next job',
      value: `${tools.numbering.jobPrefix}${tools.numbering.jobNext}`
    },
    {
      key: 'po',
      label: 'Next purchase order',
      value: `${tools.numbering.poPrefix}${tools.numbering.poNext}`
    },
    {
      key: 'so',
      label: 'Next sales order',
      value: `${tools.numbering.soPrefix}${tools.numbering.soNext}`
    },
    {
      key: 'invoice',
      label: 'Next invoice',
      value: `${tools.numbering.invoicePrefix}${tools.numbering.invoiceNext}`
    },
    {
      key: 'variation',
      label: 'Next variation',
      value: `${tools.numbering.variationPrefix}${tools.numbering.variationNext}`
    }
  ];
}

/** One-line validation for tool settings. Returns an empty list when valid. */
export function validateToolSettings(tools: ToolSettings): string[] {
  const errors: string[] = [];
  if (!Number.isFinite(tools.quoting.minimumGpPercent) || tools.quoting.minimumGpPercent < 0 || tools.quoting.minimumGpPercent >= 100) {
    errors.push('Minimum GP must be between 0% and 99%.');
  }
  if (!Number.isFinite(tools.quoting.labourRatePerHour) || tools.quoting.labourRatePerHour < 0) {
    errors.push('Labour rate cannot be negative.');
  }
  if (!Number.isFinite(tools.takeoff.wasteFactorPercent) || tools.takeoff.wasteFactorPercent < 0 || tools.takeoff.wasteFactorPercent > 50) {
    errors.push('Waste factor must be between 0% and 50%.');
  }
  if (!Number.isFinite(tools.crm.followUpDays) || tools.crm.followUpDays < 1 || tools.crm.followUpDays > 60) {
    errors.push('Follow-up days must be between 1 and 60.');
  }
  if (tools.crm.sources.length === 0) {
    errors.push('Keep at least one lead source.');
  }
  if (!tools.numbering.jobPrefix.trim()) errors.push('Job number prefix is required.');
  if (!tools.numbering.poPrefix.trim()) errors.push('Purchase order prefix is required.');
  if (!tools.numbering.soPrefix.trim()) errors.push('Sales order prefix is required.');
  if (!tools.numbering.invoicePrefix.trim()) errors.push('Invoice prefix is required.');
  if (!tools.numbering.variationPrefix.trim()) errors.push('Variation prefix is required.');
  if (!Number.isFinite(tools.numbering.jobNext) || tools.numbering.jobNext < 1) {
    errors.push('Next job number must be 1 or higher.');
  }
  if (!Number.isFinite(tools.numbering.poNext) || tools.numbering.poNext < 1) {
    errors.push('Next purchase order number must be 1 or higher.');
  }
  if (!Number.isFinite(tools.numbering.soNext) || tools.numbering.soNext < 1) {
    errors.push('Next sales order number must be 1 or higher.');
  }
  if (!Number.isFinite(tools.numbering.invoiceNext) || tools.numbering.invoiceNext < 1) {
    errors.push('Next invoice number must be 1 or higher.');
  }
  if (!Number.isFinite(tools.numbering.variationNext) || tools.numbering.variationNext < 1) {
    errors.push('Next variation number must be 1 or higher.');
  }
  errors.push(...validateOffcutConfig(tools.offcut));
  return errors;
}
