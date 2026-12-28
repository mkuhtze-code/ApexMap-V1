import React, { useMemo, useState } from 'react';
import {
  ChevronRight,
  ExternalLink,
  Settings
} from 'lucide-react';
import type { SettingsSectionId } from '../SettingsPage';
import { SearchInput } from '../../ui/primitives';

interface HomeSection {
  id: SettingsSectionId;
  label: string;
  icon: React.FC<{ className?: string }>;
  summary: string;
}

interface SettingsHomeProps {
  sections: HomeSection[];
  isAdmin: boolean;
  onSelect: (id: SettingsSectionId) => void;
  onOpenUsersAdmin?: () => void;
}

interface SearchEntry {
  section: SettingsSectionId;
  title: string;
  keywords: string;
}

const GROUPS: { label: string; hint: string; ids: SettingsSectionId[] }[] = [
  {
    label: 'Tools',
    hint: 'Default parameters for each tool. Tap one tool to open its settings.',
    ids: ['quoting', 'takeoff', 'ordering', 'crm', 'numbering']
  },
  {
    label: 'Business & documents',
    hint: 'Company identity, commercial defaults and delivery.',
    ids: ['business', 'catalogue', 'delivery', 'company', 'flashing_drawings']
  },
  {
    label: 'Jobs & operations',
    hint: 'Pipeline, schedule, roll forming and geometry defaults.',
    ids: ['jobs', 'schedule', 'roll_forming', 'geometry']
  },
  {
    label: 'Your account',
    hint: 'Personal display and contact preferences.',
    ids: ['personal']
  }
];

const SEARCH_INDEX: SearchEntry[] = [
  { section: 'quoting', title: 'Default margin, minimum GP & rounding', keywords: 'quoting pricing margin gp gross profit rounding labour rate gst' },
  { section: 'takeoff', title: 'Waste factor, default profiles & rates', keywords: 'takeoff waste factor default profile material pitch supplier rate' },
  { section: 'ordering', title: 'Lead times, supplier defaults & PO notes', keywords: 'ordering lead time supplier default purchase order po notes delivery' },
  { section: 'crm', title: 'Pipeline stages, follow-up days & sources', keywords: 'crm pipeline stages follow up days lead sources' },
  { section: 'numbering', title: 'Prefixes, next numbers & preview', keywords: 'numbering prefix next number quote job purchase order preview' },
  { section: 'business', title: 'Legal name, NZBN & GST number', keywords: 'legal name nzbn gst number registration tax company details' },
  { section: 'business', title: 'Trading name', keywords: 'trading name company name brand' },
  { section: 'business', title: 'Logo upload & URL', keywords: 'logo brand image upload header pdf' },
  { section: 'business', title: 'Bank account & payment terms', keywords: 'bank account payment reference terms invoice' },
  { section: 'business', title: 'Address, phone & email', keywords: 'address phone email contact details' },
  { section: 'business', title: 'GST rate', keywords: 'gst rate tax 15%' },
  { section: 'business', title: 'Quote validity', keywords: 'quote validity days expiry valid until' },
  { section: 'business', title: 'Default quote terms', keywords: 'quote terms of trade conditions' },
  { section: 'company', title: 'LBP, warranty & regions', keywords: 'lbp licence warranty region wind exposure' },
  { section: 'jobs', title: 'Job stages, job types & columns', keywords: 'jobs pipeline stages columns board' },
  { section: 'schedule', title: 'Working days, hours & crew labels', keywords: 'schedule working days hours crew calendar' },
  { section: 'roll_forming', title: 'Roll forming lead days & run length', keywords: 'roll forming coil lead days run length' },
  { section: 'delivery', title: 'Delivery methods & site access', keywords: 'delivery truck crane access lead days' },
  { section: 'catalogue', title: 'Catalogue, suppliers & freight', keywords: 'catalogue supplier branches freight lead time waste' },
  { section: 'catalogue', title: 'Margins, rounding & quote numbering', keywords: 'margin markup rounding deposit price book quote number po number' },
  { section: 'geometry', title: 'Roof geometry & site defaults', keywords: 'geometry pitch waste wall profile flashing edge protection e2' },
  { section: 'flashing_drawings', title: 'Flashing drawings sign-off', keywords: 'flashing drawings approve reject sign off detail drawing schedule pdf preset' },
  { section: 'personal', title: 'Name, phone & display density', keywords: 'personal profile name phone density pitch' }
];

export const SettingsHome: React.FC<SettingsHomeProps> = ({
  sections,
  isAdmin,
  onSelect,
  onOpenUsersAdmin
}) => {
  const [query, setQuery] = useState('');
  const sectionById = useMemo(() => {
    const map = new Map<SettingsSectionId, HomeSection>();
    sections.forEach((section) => map.set(section.id, section));
    return map;
  }, [sections]);
  const availableIds = useMemo(() => new Set(sections.map((s) => s.id)), [sections]);
  const cleanQuery = query.trim().toLowerCase();
  const results = useMemo(() => {
    if (!cleanQuery) return [];
    const tokens = cleanQuery.split(/\s+/);
    return SEARCH_INDEX.filter((entry) => {
      if (!availableIds.has(entry.section)) return false;
      const haystack = `${entry.title} ${entry.keywords} ${sectionById.get(entry.section)?.label || ''}`.toLowerCase();
      return tokens.every((token) => haystack.includes(token));
    });
  }, [availableIds, cleanQuery, sectionById]);

  return (
    <div className="space-y-4" data-testid="settings-home">
      <div className="bg-surface border border-line rounded-lg p-4 space-y-3">
        <div className="flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-cobalt text-white flex items-center justify-center shrink-0">
            <Settings className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-ink">Settings home</h2>
            <p className="text-xs text-muted mt-0.5">
              Find a setting, check what it changes, then open it. Tool defaults and company settings are edited by Owner / Admin.
            </p>
          </div>
        </div>
        <SearchInput
          value={query}
          onChange={setQuery}
          ariaLabel="Search settings"
          placeholder="Search settings: margin, waste, PO notes, numbering..."
        />
      </div>

      {cleanQuery ? (
        <div className="bg-surface border border-line rounded-lg p-2">
          <div className="px-2 py-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
            {results.length} result{results.length === 1 ? '' : 's'} for “{query.trim()}”
          </div>
          {results.length === 0 ? (
            <div role="status" className="px-3 py-6 text-center text-xs text-muted">
              No setting matches that search. Try GST, waste, supplier or job stages.
            </div>
          ) : (
            <div className="divide-y divide-line">
              {results.map((entry) => {
                const section = sectionById.get(entry.section);
                if (!section) return null;
                const Icon = section.icon;
                return (
                  <button
                    key={`${entry.section}-${entry.title}`}
                    type="button"
                    onClick={() => onSelect(entry.section)}
                    className="w-full min-h-[52px] px-3 py-2.5 rounded-lg flex items-center justify-between gap-3 text-left hover:bg-raised cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className="w-4 h-4 text-muted shrink-0" />
                      <span className="min-w-0">
                        <span className="block text-xs font-semibold text-ink truncate">
                          {entry.title}
                        </span>
                        <span className="block text-xs text-muted truncate">
                          {section.label} · {section.summary}
                        </span>
                      </span>
                    </span>
                    <ChevronRight className="w-4 h-4 text-muted shrink-0" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {GROUPS.map((group) => {
            const groupSections = group.ids
              .map((id) => sectionById.get(id))
              .filter((section): section is HomeSection => Boolean(section));
            if (groupSections.length === 0) return null;
            return (
              <section
                key={group.label}
                className="bg-surface border border-line rounded-lg p-3 sm:p-4 space-y-2.5"
              >
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-ink-2">
                    {group.label}
                  </h3>
                  <p className="text-xs text-muted mt-0.5">{group.hint}</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {groupSections.map((section) => {
                    const Icon = section.icon;
                    return (
                      <button
                        key={section.id}
                        type="button"
                        onClick={() => onSelect(section.id)}
                        className="min-h-[64px] p-3 rounded-lg border border-line bg-raised hover:bg-surface hover:border-line-strong flex items-center justify-between gap-3 text-left cursor-pointer transition-colors"
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span className="w-8 h-8 rounded-lg bg-surface border border-line flex items-center justify-center shrink-0">
                            <Icon className="w-4 h-4 text-muted" />
                          </span>
                          <span className="min-w-0">
                            <span className="block text-xs font-semibold text-ink truncate">
                              {section.label}
                            </span>
                            <span className="block text-xs text-muted truncate tabular-nums">
                              {section.summary}
                            </span>
                          </span>
                        </span>
                        <ChevronRight className="w-4 h-4 text-muted shrink-0" />
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}

          {isAdmin && onOpenUsersAdmin && (
            <section className="bg-surface border border-line rounded-lg p-3 sm:p-4">
              <button
                type="button"
                onClick={onOpenUsersAdmin}
                className="w-full min-h-[52px] flex items-center justify-between gap-3 text-left cursor-pointer"
              >
                <span>
                  <span className="block text-xs font-semibold text-ink">Team</span>
                  <span className="block text-xs text-muted">
                    People, roles, contact details and what each role can see.
                  </span>
                </span>
                <ExternalLink className="w-4 h-4 text-muted shrink-0" />
              </button>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
