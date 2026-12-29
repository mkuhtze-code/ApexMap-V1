import { JobSignal } from '../../ops/signals';
import { SignalMetaItem } from './SignalNodeRow';

function formatQuoteStatusText(status?: JobSignal['quoteStatus']): string | null {
  if (!status || status === 'none') return null;
  switch (status) {
    case 'accepted':
      return 'Quote accepted';
    case 'viewed_by_client':
    case 'viewed':
      return 'Quote viewed';
    case 'sent':
      return 'Quote sent';
    case 'expired':
      return 'Quote expired';
    case 'draft':
      return 'Quote draft';
    case 'declined':
      return 'Quote declined';
    default:
      return null;
  }
}

export function buildJobSignalMetaItems(signal: JobSignal): SignalMetaItem[] {
  const totalConflicts =
    signal.geometryConflictCount + signal.flashingConflictCount;
  const quoteText = formatQuoteStatusText(signal.quoteStatus);
  const items: SignalMetaItem[] = [];

  if (totalConflicts > 0 || signal.completenessBlockerCount > 0) {
    const parts: string[] = [];
    if (totalConflicts > 0) {
      parts.push(`${totalConflicts} conflict${totalConflicts === 1 ? '' : 's'}`);
    }
    if (signal.completenessBlockerCount > 0) {
      parts.push(
        `${signal.completenessBlockerCount} blocker${
          signal.completenessBlockerCount === 1 ? '' : 's'
        }`
      );
    }
    items.push({
      key: 'conflicts',
      text: parts.join(' · '),
      tone: 'danger',
      mono: true
    });
  }

  const geometryParts = [
    signal.areaM2 > 0 ? `${signal.areaM2} m²` : null,
    signal.pitchDeg > 0 ? `${signal.pitchDeg} °` : null
  ].filter(Boolean);
  if (geometryParts.length > 0) {
    items.push({
      key: 'geometry',
      text: geometryParts.join(' · '),
      mono: true
    });
  }

  if (quoteText) {
    items.push({
      key: 'quote',
      text: quoteText
    });
  }

  if (signal.deliveryLabel) {
    items.push({
      key: 'delivery',
      text: signal.logisticsFlags.missingSiteAccessNote
        ? `${signal.deliveryLabel} (no access note)`
        : signal.deliveryLabel,
      tone: signal.logisticsFlags.missingSiteAccessNote
        ? 'danger'
        : signal.logisticsFlags.requiresCrane
        ? 'accent'
        : 'default'
    });
  }

  if (signal.timeSummaryLabel) {
    items.push({
      key: 'time_summary',
      text: signal.timeSummaryLabel,
      tone:
        signal.timeSeverity === 'overdue'
          ? 'danger'
          : signal.timeSeverity === 'due_soon'
          ? 'accent'
          : 'positive',
      mono: true
    });
  }

  if (signal.scheduleLabel) {
    items.push({
      key: 'schedule',
      text: signal.scheduleLabel,
      tone: 'positive',
      hiddenOnMobile: Boolean(signal.timeSummaryLabel)
    });
  }

  return items;
}
