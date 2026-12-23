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
    <div className="space-y-6">
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            {onBackToJob && (
              <button
                type="button"
                onClick={onBackToJob}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 mb-1 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Job</span>
              </button>
            )}
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              Library &amp; Setup
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Master pricing rates, suppliers and profiles, flashing library, coil stock, and client email templates.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto">
          {SECTIONS.map((item) => {
            const Icon = item.icon;
            const active = section === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleSelect(item.key)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-slate-900 text-slate-900'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-slate-900' : 'text-slate-400'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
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
