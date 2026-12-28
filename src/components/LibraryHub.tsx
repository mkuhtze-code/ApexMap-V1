import React, { useState, useEffect } from 'react';
import { ArrowLeft, BookOpen, PenTool, ClipboardList, Boxes, Send, Layers, FileCheck } from 'lucide-react';
import {
  AccessoryStock,
  CoilStock,
  EmailAutomationRule,
  Lead,
  MasterPricingCatalogue,
  OutboxEmail,
  Project
} from '../types/crm';
import { PricingCatalogueManager } from './PricingCatalogueManager';
import { FlashingWorkshop } from './FlashingWorkshop';
import { FlashingDrawingsPage } from './FlashingDrawingsPage';
import { InventoryManager } from './InventoryManager';
import { EmailAutomations } from './EmailAutomations';
import { WallProfileLibraryManager } from './exactroofing/WallProfileLibraryManager';
import { PageHeader, Tabs } from '../ui/primitives';

export type LibrarySubTab =
  | 'catalogue'
  | 'wall_profiles'
  | 'flashing_library'
  | 'flashing_orders'
  | 'flashing_drawings'
  | 'inventory'
  | 'automations';

interface Props {
  initialSection?: LibrarySubTab;
  catalogue: MasterPricingCatalogue;
  onUpdateCatalogue: (updated: MasterPricingCatalogue) => void;
  projects: Project[];
  activeMemberName: string;
  coils: CoilStock[];
  accessories: AccessoryStock[];
  onUpdateCoil: (updated: CoilStock) => void;
  onAddCoil: (newCoil: CoilStock) => void;
  onUpdateAccessory: (updated: AccessoryStock) => void;
  emailRules: EmailAutomationRule[];
  outbox: OutboxEmail[];
  leads: Lead[];
  onUpdateRule: (updated: EmailAutomationRule) => void;
  onSendManualEmail: (email: OutboxEmail) => void;
  onSectionChange?: (section: LibrarySubTab) => void;
  onBackToJob?: () => void;
}

const SECTIONS: { key: LibrarySubTab; label: string; icon: React.FC<{ className?: string }> }[] = [
  { key: 'catalogue', label: 'Price Book', icon: BookOpen },
  { key: 'wall_profiles', label: 'Suppliers & Profiles', icon: Layers },
  { key: 'flashing_library', label: 'Flashing Workshop', icon: PenTool },
  { key: 'flashing_orders', label: 'Flashing Orders', icon: ClipboardList },
  { key: 'flashing_drawings', label: 'Flashing Drawings', icon: FileCheck },
  { key: 'inventory', label: 'Inventory & Coils', icon: Boxes },
  { key: 'automations', label: 'Automations', icon: Send }
];

export const LibraryHub: React.FC<Props> = ({
  initialSection = 'catalogue',
  catalogue,
  onUpdateCatalogue,
  projects,
  activeMemberName,
  coils,
  accessories,
  onUpdateCoil,
  onAddCoil,
  onUpdateAccessory,
  emailRules,
  outbox,
  leads,
  onUpdateRule,
  onSendManualEmail,
  onSectionChange,
  onBackToJob
}) => {
  const [section, setSection] = useState<LibrarySubTab>(initialSection);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  const handleSelect = (next: LibrarySubTab) => {
    setSection(next);
    onSectionChange?.(next);
  };

  return (
    <div
      className="mx-auto max-w-6xl space-y-4 pb-16 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_summary]:min-h-11 max-lg:[&_summary]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11 max-lg:[&_textarea]:min-w-11 sm:pb-8"
      data-testid="library-hub"
    >
      <div className="space-y-3">
        {onBackToJob && (
          <button
            type="button"
            onClick={onBackToJob}
            className="inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-muted hover:text-ink md:min-h-0 cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Job</span>
          </button>
        )}
        <PageHeader
          title="Library & Setup"
          description="Master pricing rates, suppliers and profiles, flashing library, coil stock, and client email templates."
        />
        <Tabs
          label="Library sections"
          value={section}
          onChange={(id) => handleSelect(id as LibrarySubTab)}
          items={SECTIONS.map((item) => {
            const Icon = item.icon;
            return {
              id: item.key,
              label: item.label,
              icon: <Icon className="h-4 w-4" />
            };
          })}
        />
      </div>

      {section === 'catalogue' && (
        <PricingCatalogueManager
          catalogue={catalogue}
          onUpdateCatalogue={onUpdateCatalogue}
        />
      )}

      {section === 'wall_profiles' && (
        <WallProfileLibraryManager catalogue={catalogue} onUpdateCatalogue={onUpdateCatalogue} />
      )}

      {(section === 'flashing_library' || section === 'flashing_orders') && (
        <FlashingWorkshop
          view={section === 'flashing_orders' ? 'orders' : 'library'}
          onChangeView={(view) =>
            handleSelect(view === 'orders' ? 'flashing_orders' : 'flashing_library')
          }
          projects={projects}
          activeMemberName={activeMemberName}
        />
      )}

      {section === 'flashing_drawings' && (
        <FlashingDrawingsPage activeMemberName={activeMemberName} embedded />
      )}

      {section === 'inventory' && (
        <InventoryManager
          coils={coils}
          accessories={accessories}
          projects={projects}
          onUpdateCoil={onUpdateCoil}
          onAddCoil={onAddCoil}
          onUpdateAccessory={onUpdateAccessory}
        />
      )}

      {section === 'automations' && (
        <EmailAutomations
          rules={emailRules}
          outbox={outbox}
          leads={leads}
          onUpdateRule={onUpdateRule}
          onSendManualEmail={onSendManualEmail}
        />
      )}
    </div>
  );
};
