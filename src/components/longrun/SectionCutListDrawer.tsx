import React, { useState } from 'react';
import { GroupedCutListItem, SectionEngineStats } from '../../types/sections';
import {
  buildSectionCutPackCopyText,
  buildSectionCutPackCsv
} from '../../utils/cutPack';
import {
  ActionMenu,
  Button,
  Modal,
  Table,
  TableFrame,
  Td,
  Th
} from '../../ui/primitives';
import { Check, Copy, FileSpreadsheet, Printer } from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  cutList: GroupedCutListItem[];
  stats: SectionEngineStats;
  projectName?: string;
}

export const SectionCutListDrawer: React.FC<Props> = ({
  isOpen,
  onClose,
  cutList,
  stats,
  projectName = 'Residential Roofing Project'
}) => {
  const [copiedNotice, setCopiedNotice] = useState(false);

  const handleExportCsv = () => {
    const csvContent = 'data:text/csv;charset=utf-8,' + encodeURI(buildSectionCutPackCsv(cutList));
    const link = document.createElement('a');
    link.setAttribute('href', csvContent);
    link.setAttribute(
      'download',
      `ApexMap_Grouped_CutList_${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleCopy = () => {
    const text = buildSectionCutPackCopyText(cutList, projectName, stats);
    try {
      void navigator.clipboard?.writeText(text);
    } catch {
      // Clipboard can be blocked; CSV and Print still work.
    }
    setCopiedNotice(true);
    setTimeout(() => setCopiedNotice(false), 3000);
  };

  const handlePrint = () => {
    window.print();
  };

  const facts = [
    { label: 'Ordered sheets', value: String(stats.totalSheetsOrdered) },
    { label: 'Steel saved', value: `+${stats.metresSaved} m` },
    { label: 'Utilisation', value: `${stats.utilisationPercent}%` },
    { label: 'Cost recovery', value: `$${stats.estimatedValueNZD}` }
  ];

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      title="Cut pack · Roll-former schedule"
      description={`${projectName} · sections grouped for coil optimisation`}
      size="lg"
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted">Grouped section cut list for the roll-former.</p>
          <ActionMenu
            label="Export"
            size="sm"
            menuLabel="Cut pack export actions"
            items={[
              {
                id: 'print',
                label: 'Print cut pack',
                icon: <Printer className="h-4 w-4" />,
                onSelect: handlePrint
              },
              {
                id: 'copy',
                label: copiedNotice ? 'Copied cut pack' : 'Copy cut pack',
                icon: copiedNotice ? (
                  <Check className="h-4 w-4 text-success" />
                ) : (
                  <Copy className="h-4 w-4" />
                ),
                onSelect: handleCopy
              },
              {
                id: 'csv',
                label: 'Download CSV',
                icon: <FileSpreadsheet className="h-4 w-4" />,
                onSelect: handleExportCsv
              }
            ]}
          />
        </div>

        <div className="grid grid-cols-2 gap-2 rounded-lg border border-line bg-raised p-3 text-xs sm:grid-cols-4">
          {facts.map((fact) => (
            <div key={fact.label}>
              <div className="text-muted">{fact.label}</div>
              <div className="font-mono text-base font-medium tabular-nums text-ink">
                {fact.value}
              </div>
            </div>
          ))}
        </div>

        <TableFrame>
          <Table>
            <thead>
              <tr>
                <Th>Section</Th>
                <Th align="right">Order blank</Th>
                <Th align="center">Sheets</Th>
                <Th align="center">Offcut source</Th>
                <Th>Crew notes</Th>
              </tr>
            </thead>
            <tbody>
              {cutList.map((item) => (
                <tr key={item.sectionId} className="hover:bg-raised">
                  <Td className="font-semibold">{item.sectionLabel}</Td>
                  <Td align="right" className="font-semibold">
                    {item.orderLengthM > 0 ? `${item.orderLengthM.toFixed(3)} m` : 'Offcut (0 m)'}
                  </Td>
                  <Td align="center">{item.sheetCountOrdered}</Td>
                  <Td align="center">
                    {item.reusedFromOffcuts > 0
                      ? `+${item.reusedFromOffcuts} reused`
                      : 'Mill direct'}
                  </Td>
                  <Td className="text-ink-2">{item.notes}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </TableFrame>

        <p className="rounded-lg border border-line bg-raised p-3 text-xs leading-4 text-ink-2">
          Sections are the primary unit for the crew. Order quantities reflect full coil blanks with
          zero surplus ordered for receiving hip zones.
        </p>

        <div className="flex justify-end border-t border-line pt-3">
          <Button onClick={onClose}>Done</Button>
        </div>
      </div>
    </Modal>
  );
};
