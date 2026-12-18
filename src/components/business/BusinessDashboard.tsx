import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChevronRight, RefreshCw } from 'lucide-react';
import type { Project, Quote } from '../../types/crm';
import {
  BottomSheet,
  Button,
  Card,
  EmptyState,
  PageHeader,
  StatusChip
} from '../../ui/primitives';
import { UI_FOCUS_RING } from '../../ui/tokens';
import { useAuth } from '../../contexts/AuthContext';
import { useCompanySettings } from '../../hooks/useCompanySettings';
import { canViewBusinessReports } from '../../lib/authority';
import {
  fetchHomeDashboard,
  fillQuoteFacts,
  readCachedHomeDashboard,
  writeCachedHomeDashboard
} from '../../lib/homeDashboardApi';
import { formatCompactNZD } from '../../utils/dashboardReport';
import { formatNZD } from '../../utils/formatters';
import type {
  HomeCardBase,
  HomeDashboard,
  HomeRow,
  HomeSource,
  HomeValueCard
} from '../../utils/homeDashboard';

interface Props {
  quotes: Quote[];
  projects: Project[];
  onOpenJob: (projectId: string) => void;
  onOpenQuote?: (quoteId: string) => void;
}

type CardKey =
  | 'pipeline'
  | 'won'
  | 'invoiced'
  | 'grossProfit'
  | 'onSiteThisWeek'
  | 'startingSoon'
  | 'overdue'
  | 'belowMinimumGp'
  | 'quotesWaiting'
  | 'followUps'
  | 'posAwaiting'
  | 'posLate'
  | 'salesAwaiting'
  | 'variationsApproved'
  | 'gpTrend';

interface SheetRow {
  key: string;
  title: string;
  subtitle?: string;
  detail: string;
  right?: string;
  rightSub?: string;
  tone?: HomeRow['tone'];
  target?: { projectId?: string; quoteId?: string };
}

interface DetailSection {
  label?: string;
  rows: SheetRow[];
  empty?: string;
}

interface DetailSpec {
  title: string;
  valueLine: string;
  meaning: string;
  note?: string;
  empty: string;
  sections: DetailSection[];
}

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

function sourceLabel(source: HomeSource): string {
  if (source === 'stored') return 'Live from saved records on the server';
  if (source === 'device') return 'Built on the server from this device’s data';
  return 'Demo numbers';
}

function formatAsAt(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  return date.toLocaleString('en-NZ', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit'
  });
}

function rowRight(row: HomeRow): { right?: string; rightSub?: string } {
  if (row.kind === 'quote' && typeof row.days === 'number') {
    return {
      right: row.days === 0 ? 'Today' : `${row.days}d`,
      ...(row.valueExGst !== undefined ? { rightSub: formatNZD(row.valueExGst) } : {})
    };
  }
  if (row.kind === 'sales_order' && typeof row.days === 'number') {
    return {
      right: `${row.days}d`,
      ...(row.valueExGst !== undefined ? { rightSub: formatNZD(row.valueExGst) } : {})
    };
  }
  if (row.kind === 'job' && typeof row.gpPercent === 'number') {
    return {
      right: `${Math.round(row.gpPercent * 10) / 10}% GP`,
      ...(row.valueExGst !== undefined ? { rightSub: formatNZD(row.valueExGst) } : {})
    };
  }
  if (row.kind === 'job' && typeof row.days === 'number') {
    return { right: `${row.days}d late` };
  }
  if (row.valueExGst !== undefined) return { right: formatNZD(row.valueExGst) };
  return {};
}

function sheetRowFromHomeRow(row: HomeRow): SheetRow {
  const target: SheetRow['target'] =
    row.kind === 'quote' && row.quoteId
      ? { quoteId: row.quoteId, ...(row.projectId ? { projectId: row.projectId } : {}) }
      : row.projectId
        ? { projectId: row.projectId }
        : row.quoteId
          ? { quoteId: row.quoteId }
          : undefined;
  return {
    key: row.key,
    title: row.title,
    subtitle: row.subtitle,
    detail: row.detail,
    ...rowRight(row),
    ...(row.tone ? { tone: row.tone } : {}),
    ...(target ? { target } : {})
  };
}

function listDetail(
  title: string,
  card: HomeCardBase,
  valueLine: string,
  options?: { note?: string; meaningSuffix?: string; emptyLabel?: string }
): DetailSpec {
  return {
    title,
    valueLine,
    meaning: options?.meaningSuffix ? `${card.meaning} ${options.meaningSuffix}` : card.meaning,
    ...(options?.note ? { note: options.note } : {}),
    empty: card.empty,
    sections: [
      {
        ...(options?.emptyLabel ? { label: options.emptyLabel } : {}),
        rows: card.rows.map(sheetRowFromHomeRow),
        empty: card.empty
      }
    ]
  };
}

function valueCardDetail(
  title: string,
  card: HomeValueCard,
  valueLine: string,
  emptyLabel: string
): DetailSpec {
  return {
    title,
    valueLine,
    meaning: card.meaning,
    empty: card.empty,
    sections: [
      {
        label: emptyLabel,
        rows: card.rows.map(sheetRowFromHomeRow),
        empty: card.empty
      }
    ]
  };
}

function buildDetail(key: CardKey, d: HomeDashboard): DetailSpec {
  switch (key) {
    case 'pipeline':
      return {
        title: 'Pipeline',
        valueLine: `${formatNZD(d.pipeline.valueExGst)} · ${plural(d.pipeline.count, 'quote')} out`,
        meaning: `${d.pipeline.meaning} Sell is the quote plus approved variations.`,
        empty: d.pipeline.empty,
        sections: d.pipeline.stages.map((stage) => ({
          label: `${stage.label} · ${plural(stage.count, 'quote')} · ${formatNZD(stage.valueExGst)}`,
          rows: stage.rows.map(sheetRowFromHomeRow),
          empty: `No ${stage.label.toLowerCase()} quotes.`
        }))
      };
    case 'won':
      return listDetail(
        'Won this month',
        d.won,
        `${formatNZD(d.won.valueExGst)} · ${plural(d.won.count, 'win')}`,
        {
          note: `${d.won.comparison} Last month: ${formatNZD(d.won.previousValueExGst)} (${plural(d.won.previousCount, 'win')}).`,
          meaningSuffix: 'Value is the quote plus approved variations.',
          emptyLabel: 'Accepted this month'
        }
      );
    case 'invoiced':
      return listDetail(
        'Invoiced this month',
        d.invoiced,
        `${formatNZD(d.invoiced.valueExGst)} · ${plural(d.invoiced.count, 'invoice')}`,
        {
          note: `${d.invoiced.comparison} Last month: ${formatNZD(d.invoiced.previousValueExGst)} (${plural(d.invoiced.previousCount, 'invoice')}).`,
          emptyLabel: 'Issued this month'
        }
      );
    case 'grossProfit':
      return listDetail(
        'Gross profit this month',
        d.grossProfit,
        `${formatNZD(d.grossProfit.valueExGst)}${
          d.grossProfit.percent !== null && d.grossProfit.percent !== undefined
            ? ` · ${d.grossProfit.percent}% GP`
            : ''
        } · ${plural(d.grossProfit.count, 'job')}`,
        {
          note: `${d.grossProfit.comparison} Last month: ${formatNZD(d.grossProfit.previousValueExGst)}${
            d.grossProfit.previousPercent !== null && d.grossProfit.previousPercent !== undefined
              ? ` (${d.grossProfit.previousPercent}% GP)`
              : ''
          }. Same numbers as the job cost report.`,
          emptyLabel: 'Jobs with activity this month'
        }
      );
    case 'onSiteThisWeek':
      return listDetail(
        'Jobs on site this week',
        d.onSiteThisWeek,
        plural(d.onSiteThisWeek.count, 'job'),
        { emptyLabel: 'On site this week' }
      );
    case 'startingSoon':
      return listDetail(
        'Jobs starting in the next 14 days',
        d.startingSoon,
        plural(d.startingSoon.count, 'job'),
        { emptyLabel: 'Starting in the next 14 days' }
      );
    case 'overdue':
      return listDetail('Jobs overdue', d.overdue, plural(d.overdue.count, 'job'), {
        emptyLabel: 'Past target completion date'
      });
    case 'belowMinimumGp':
      return listDetail(
        'Jobs below minimum GP',
        d.belowMinimumGp,
        `${plural(d.belowMinimumGp.count, 'job')} · minimum ${d.belowMinimumGp.minimumGpPercent}%`,
        { emptyLabel: `Below the ${d.belowMinimumGp.minimumGpPercent}% minimum` }
      );
    case 'quotesWaiting':
      return valueCardDetail(
        'Quotes waiting on the client',
        d.quotesWaiting,
        `${formatNZD(d.quotesWaiting.valueExGst)} · ${plural(d.quotesWaiting.count, 'quote')}`,
        'Waiting on the client'
      );
    case 'followUps':
      return {
        title: 'Follow-ups',
        valueLine: `${plural(d.followUps.today.count, 'follow-up')} today · ${d.followUps.thisWeek.count} this week`,
        meaning: d.followUps.meaning,
        empty: d.followUps.empty,
        sections: [
          {
            label: `Due today · ${d.followUps.today.count}`,
            rows: d.followUps.today.rows.map(sheetRowFromHomeRow),
            empty: 'No follow-ups due today.'
          },
          {
            label: `Due this week · ${d.followUps.thisWeek.count}`,
            rows: d.followUps.thisWeek.rows.map(sheetRowFromHomeRow),
            empty: 'No follow-ups later this week.'
          }
        ]
      };
    case 'posAwaiting':
      return valueCardDetail(
        'POs awaiting receipt',
        d.posAwaiting,
        `${formatNZD(d.posAwaiting.valueExGst)} · ${plural(d.posAwaiting.count, 'PO')}`,
        'Awaiting receipt'
      );
    case 'posLate':
      return valueCardDetail(
        'POs past required-by date',
        d.posLate,
        `${formatNZD(d.posLate.valueExGst)} · ${plural(d.posLate.count, 'PO')}`,
        'Past required-by date'
      );
    case 'salesAwaiting':
      return valueCardDetail(
        'Sales orders awaiting the client',
        d.salesAwaiting,
        `${formatNZD(d.salesAwaiting.valueExGst)} · ${plural(d.salesAwaiting.count, 'sales order')}`,
        'Awaiting the client'
      );
    case 'variationsApproved':
      return valueCardDetail(
        'Approved variations this month',
        d.variationsApproved,
        `${formatNZD(d.variationsApproved.valueExGst)} · ${plural(d.variationsApproved.count, 'variation')}`,
        'Approved this month'
      );
    case 'gpTrend': {
      const months = d.gpTrend.months || [];
      return {
        title: 'Gross profit trend',
        valueLine: `Last 6 months · ex GST`,
        meaning: `${d.gpTrend.meaning} Same numbers as the job cost report.`,
        empty: d.gpTrend.empty,
        sections: [
          {
            label: 'Month by month',
            rows: d.gpTrend.hasActivity
              ? months.map((month) => ({
                  key: `trend-${month.key}`,
                  title: `${month.label} ${month.year}`,
                  detail: `${plural(month.jobCount, 'job')}${
                    month.gpPercent !== null && month.gpPercent !== undefined
                      ? ` · ${month.gpPercent}% GP`
                      : ''
                  }`,
                  right: formatNZD(month.gpExGst)
                }))
              : [],
            empty: d.gpTrend.empty
          }
        ]
      };
    }
  }
}

function PreviewRow({
  row,
  onOpenRow
}: {
  row: HomeRow;
  onOpenRow: (row: HomeRow) => void;
}) {
  const right = rowRight(row);
  const target =
    row.kind === 'quote' && row.quoteId
      ? row.quoteId
      : row.projectId || row.quoteId;
  return (
    <button
      type="button"
      onClick={() => onOpenRow(row)}
      disabled={!target}
      data-testid={`home-preview-${row.key}`}
      className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-md bg-raised px-2.5 py-2 text-left transition-colors hover:bg-sunken ${UI_FOCUS_RING} ${
        target ? 'cursor-pointer' : 'cursor-default'
      }`}
    >
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5">
          {row.tone === 'warning' ? (
            <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning" />
          ) : null}
          <span className="block truncate text-xs font-semibold leading-4 text-ink">
            {row.title}
          </span>
        </span>
        {row.subtitle ? (
          <span className="block truncate text-xs leading-4 text-muted">{row.subtitle}</span>
        ) : null}
      </span>
      <span className="flex shrink-0 items-center gap-1 text-right">
        <span>
          {right.right && (
            <span className="block font-mono text-xs font-semibold leading-4 tabular-nums text-ink">
              {right.right}
            </span>
          )}
          {right.rightSub && (
            <span className="block font-mono text-xs leading-4 tabular-nums text-muted">
              {right.rightSub}
            </span>
          )}
        </span>
        {target ? <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted" /> : null}
      </span>
    </button>
  );
}

function ShortListCard({
  cardKey,
  title,
  meaning,
  empty,
  count,
  primary,
  secondary,
  previewRows,
  incomplete,
  onOpenAll,
  onOpenRow
}: {
  cardKey: CardKey;
  title: string;
  meaning: string;
  empty: string;
  count: number;
  primary: string;
  secondary: string;
  previewRows: HomeRow[];
  incomplete?: boolean;
  onOpenAll: () => void;
  onOpenRow: (row: HomeRow) => void;
}) {
  const shown = previewRows.slice(0, 2);
  return (
    <div data-testid={`home-card-${cardKey}`} className="px-3 py-3 md:px-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={onOpenAll}
            data-testid={`home-open-${cardKey}`}
            className={`text-left text-sm font-semibold leading-5 text-ink hover:text-cobalt ${UI_FOCUS_RING}`}
          >
            {title}
          </button>
          <p className="mt-0.5 text-xs leading-4 text-muted">{meaning}</p>
        </div>
        <span className="shrink-0 text-right">
          <span className="block font-mono text-sm font-medium leading-5 tabular-nums text-ink">
            {primary}
          </span>
          <span className="block text-xs leading-4 text-muted">{secondary}</span>
        </span>
      </div>
      {incomplete ? (
        <p className="mt-1.5 text-xs font-medium leading-4 text-warning">
          May be incomplete: quote data missing.
        </p>
      ) : null}
      {count === 0 ? (
        <p className="mt-2 rounded-md bg-raised px-2.5 py-2 text-xs leading-4 text-muted">
          {empty}
        </p>
      ) : (
        <div className="mt-2 space-y-1.5">
          {shown.map((row) => (
            <PreviewRow key={row.key} row={row} onOpenRow={onOpenRow} />
          ))}
          {count > shown.length ? (
            <button
              type="button"
              onClick={onOpenAll}
              className={`w-full rounded-md px-2 py-1.5 text-left text-xs font-semibold text-cobalt hover:underline ${UI_FOCUS_RING}`}
            >
              See all {count} →
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}

function MoneyTile({
  cardKey,
  label,
  value,
  percentLine,
  subLine,
  meaning,
  empty,
  count,
  incomplete,
  onOpen
}: {
  cardKey: CardKey;
  label: string;
  value: string;
  percentLine?: string;
  subLine?: string;
  meaning: string;
  empty: string;
  count: number;
  incomplete?: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      data-testid={`home-card-${cardKey}`}
      className={`flex min-h-[44px] flex-col gap-1 rounded-lg border border-line bg-surface p-3 text-left transition-colors hover:border-line-strong md:p-4 ${UI_FOCUS_RING}`}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase leading-4 tracking-wide text-muted md:text-[11px]">
          {label}
        </span>
        <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted" />
      </span>
      <span className="break-words font-mono text-xl font-medium leading-7 tabular-nums text-ink md:text-2xl md:leading-7">
        {value}
      </span>
      {percentLine ? (
        <span className="text-xs font-semibold leading-4 text-ink-2">{percentLine}</span>
      ) : null}
      {subLine ? <span className="text-xs leading-4 text-muted">{subLine}</span> : null}
      <span className="mt-0.5 text-xs leading-4 text-muted">{meaning}</span>
      {count === 0 ? (
        <span className="mt-0.5 text-xs font-medium leading-4 text-warning">{empty}</span>
      ) : null}
      {incomplete ? (
        <span className="mt-1 inline-flex">
          <StatusChip tone="due">May be incomplete</StatusChip>
        </span>
      ) : null}
    </button>
  );
}

function GpTrendCard({
  dashboard,
  onOpen
}: {
  dashboard: HomeDashboard;
  onOpen: () => void;
}) {
  const trend = dashboard.gpTrend;
  const months = trend.months || [];
  const hasNegative = months.some((month) => month.gpExGst < 0);
  return (
    <Card data-testid="home-card-gpTrend">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold leading-5 text-ink">Gross profit trend</h2>
          <p className="mt-0.5 text-xs leading-4 text-muted">{trend.meaning}</p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={onOpen}
          data-testid="home-open-gpTrend"
          className="shrink-0"
        >
          See months
          <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
        </Button>
      </div>
      {!trend.hasActivity ? (
        <p className="mt-3 rounded-md bg-raised px-3 py-2 text-xs leading-4 text-muted">
          {trend.empty}
        </p>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-6 items-end gap-1" data-testid="home-gp-trend-bars">
            {months.map((month) => {
              const barStyle = {
                height: `${Math.max(month.gpExGst === 0 ? 0 : 6, month.barPercent)}%`
              };
              const label = `${month.label} ${month.year}: ${formatNZD(month.gpExGst)}${
                month.gpPercent !== null && month.gpPercent !== undefined
                  ? `, ${month.gpPercent}% gross profit`
                  : ''
              }, ${plural(month.jobCount, 'job')}`;
              return (
                <div
                  key={month.key}
                  className="flex min-w-0 flex-col items-center"
                  role="img"
                  aria-label={label}
                  title={label}
                >
                  {hasNegative ? (
                    <div className="flex w-full flex-col">
                      <div className="flex h-8 w-full items-end justify-center border-b border-line">
                        {!month.negative && month.gpExGst !== 0 && (
                          <div className="w-4 rounded-t bg-cobalt sm:w-5" style={barStyle} />
                        )}
                      </div>
                      <div className="flex h-8 w-full items-start justify-center">
                        {month.negative && (
                          <div className="w-4 rounded-b bg-danger sm:w-5" style={barStyle} />
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="flex h-16 w-full items-end justify-center border-b border-line">
                      {month.gpExGst !== 0 && (
                        <div
                          className={`w-4 rounded-t sm:w-5 ${
                            month.negative ? 'bg-danger' : 'bg-cobalt'
                          }`}
                          style={barStyle}
                        />
                      )}
                    </div>
                  )}
                  <span className="mt-1 text-xs font-semibold leading-4 text-ink-2">
                    {month.label}
                  </span>
                  <span className="mt-0.5 w-full truncate text-center font-mono text-xs leading-4 tabular-nums text-muted">
                    {month.gpExGst === 0 && month.jobCount === 0
                      ? '—'
                      : formatCompactNZD(month.gpExGst)}
                  </span>
                </div>
              );
            })}
          </div>
          {hasNegative ? (
            <p className="mt-2 text-xs leading-4 text-muted">
              Cobalt bars are profit above the line. Red bars are a loss below it.
            </p>
          ) : null}
        </>
      )}
    </Card>
  );
}

export const BusinessDashboard: React.FC<Props> = ({
  quotes,
  projects,
  onOpenJob,
  onOpenQuote
}) => {
  const { activeRole, supabaseUser, isLocalFallbackMode } = useAuth();
  const settings = useCompanySettings();
  const hasAccess = canViewBusinessReports(activeRole);
  const isDeviceMode = !(supabaseUser && !isLocalFallbackMode);

  const [dashboard, setDashboard] = useState<HomeDashboard | null>(() =>
    readCachedHomeDashboard()
  );
  const [loading, setLoading] = useState(() => !readCachedHomeDashboard());
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [usingCache, setUsingCache] = useState(false);
  const [openCard, setOpenCard] = useState<CardKey | null>(null);
  const [fillBusy, setFillBusy] = useState(false);
  const [fillMessage, setFillMessage] = useState('');
  const [fillError, setFillError] = useState('');
  const requestIdRef = useRef(0);

  const load = useCallback(
    async (manual = false) => {
      if (!hasAccess) return;
      const requestId = ++requestIdRef.current;
      if (manual) setRefreshing(true);
      try {
        const result = await fetchHomeDashboard({
          mode: isDeviceMode ? 'device' : 'stored',
          ...(isDeviceMode ? { projects, quotes, settings } : {})
        });
        if (requestId !== requestIdRef.current) return;
        setDashboard(result.dashboard);
        writeCachedHomeDashboard(result.dashboard);
        setError('');
        setUsingCache(false);
      } catch (err) {
        if (requestId !== requestIdRef.current) return;
        setError(
          err instanceof Error ? err.message : 'Business could not be loaded.'
        );
        setUsingCache(Boolean(readCachedHomeDashboard()));
      } finally {
        if (requestId === requestIdRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [hasAccess, isDeviceMode, projects, quotes, settings]
  );

  const handleFillQuoteFacts = async () => {
    setFillBusy(true);
    setFillError('');
    setFillMessage('');
    try {
      const result = await fillQuoteFacts();
      setFillMessage(
        `Filled ${result.filled} quote${result.filled === 1 ? '' : 's'}.${
          result.failed > 0 ? ` ${result.failed} failed.` : ''
        }`
      );
      await load();
    } catch (err) {
      setFillError(
        err instanceof Error ? err.message : 'The quote facts could not be filled.'
      );
    } finally {
      setFillBusy(false);
    }
  };

  useEffect(() => {
    if (hasAccess) void load();
  }, [hasAccess, load]);

  useEffect(() => {
    if (!hasAccess) return;
    const onFocus = () => {
      void load();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [hasAccess, load]);

  const detail = useMemo(
    () => (openCard && dashboard ? buildDetail(openCard, dashboard) : null),
    [openCard, dashboard]
  );
  const detailRowCount = useMemo(
    () =>
      detail ? detail.sections.reduce((total, section) => total + section.rows.length, 0) : 0,
    [detail]
  );

  if (!hasAccess) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto bg-paper">
        <div className="mx-auto max-w-2xl px-3 py-4 sm:px-4 md:px-6 md:py-6">
          <Card className="text-sm text-ink-2">
            Business reports are available to staff roles only.
          </Card>
        </div>
      </div>
    );
  }

  const refreshButton = (
    <Button
      variant="secondary"
      size="sm"
      onClick={() => void load(true)}
      disabled={refreshing}
      data-testid="home-refresh"
      aria-label="Refresh business dashboard"
      className="shrink-0"
    >
      <RefreshCw
        aria-hidden="true"
        className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
      />
      Refresh
    </Button>
  );

  if (loading && !dashboard) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto bg-paper">
        <div className="mx-auto w-full max-w-5xl px-3 py-4 sm:px-4 md:px-6 md:py-6">
          <Card padded={false} className="p-5 text-center" data-testid="home-loading">
            <RefreshCw aria-hidden="true" className="mx-auto h-5 w-5 animate-spin text-muted" />
            <p className="mt-2 text-sm font-semibold text-ink">
              Building your business numbers on the server…
            </p>
            <p className="mt-1 text-xs text-muted">Live quotes, jobs, POs and GP.</p>
          </Card>
        </div>
      </div>
    );
  }

  if (!dashboard) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto bg-paper">
        <div className="mx-auto w-full max-w-5xl px-3 py-4 sm:px-4 md:px-6 md:py-6">
          <Card padded={false} className="p-5 text-center" data-testid="home-error">
            <AlertTriangle aria-hidden="true" className="mx-auto h-5 w-5 text-danger" />
            <p className="mt-2 text-sm font-semibold text-ink">Business could not be loaded.</p>
            <p className="mt-1 text-xs text-muted">
              {error || 'Check your connection and try again.'}
            </p>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void load(true)}
              className="mt-3"
            >
              Try again
            </Button>
          </Card>
        </div>
      </div>
    );
  }

  const openQuoteOrJob = (quoteId: string, projectId?: string) => {
    setOpenCard(null);
    const quoteKnown = quotes.some((quote) => quote.id === quoteId);
    if (onOpenQuote && (quoteKnown || !projectId)) {
      onOpenQuote(quoteId);
      return;
    }
    if (projectId) onOpenJob(projectId);
  };

  const quoteFacts = dashboard.quoteFacts;
  const incomplete = Boolean(quoteFacts && quoteFacts.missing > 0);
  const isAdmin = activeRole === 'admin';

  const openRow = (row: HomeRow) => {
    if (row.kind === 'quote' && row.quoteId) {
      openQuoteOrJob(row.quoteId, row.projectId);
      return;
    }
    if (row.projectId) {
      setOpenCard(null);
      onOpenJob(row.projectId);
      return;
    }
    if (row.quoteId && onOpenQuote) {
      setOpenCard(null);
      onOpenQuote(row.quoteId);
    }
  };

  const openTarget = (target: { projectId?: string; quoteId?: string }) => {
    if (target.quoteId) {
      openQuoteOrJob(target.quoteId, target.projectId);
      return;
    }
    setOpenCard(null);
    if (target.projectId) onOpenJob(target.projectId);
  };

  const sentStage = dashboard.pipeline.stages.find((stage) => stage.key === 'sent');
  const viewedStage = dashboard.pipeline.stages.find((stage) => stage.key === 'viewed');
  const pipelineCount = dashboard.pipeline.count;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-paper" data-testid="home-dashboard">
      <div className="mx-auto w-full max-w-5xl space-y-4 px-3 pb-16 pt-4 sm:px-4 md:space-y-6 md:px-6 md:pt-6">
        <PageHeader
          title="Business"
          description={`As at ${formatAsAt(dashboard.asAt)} · ${sourceLabel(dashboard.source)} · all money ex GST${dashboard.gstPercent ? ` (GST ${dashboard.gstPercent}%)` : ''}`}
          actions={refreshButton}
        />

        {error && usingCache ? (
          <div
            className="flex items-start gap-2.5 rounded-lg border border-line bg-surface px-3 py-2.5"
            data-testid="home-offline-banner"
          >
            <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <div className="min-w-0 flex-1 space-y-1">
              <StatusChip tone="due">Offline</StatusChip>
              <p className="text-xs leading-4 text-ink-2">
                Showing the last saved numbers from this device. Refresh when you have a
                connection.
                {error ? ` (${error})` : ''}
              </p>
            </div>
          </div>
        ) : null}

        {dashboard.notes.length > 0 && !incomplete ? (
          <div
            className="flex items-start gap-2.5 rounded-lg border border-line bg-surface px-3 py-2.5"
            data-testid="home-notes"
          >
            <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <div className="min-w-0 flex-1 space-y-1">
              <StatusChip tone="due">Note</StatusChip>
              {dashboard.notes.map((note) => (
                <p key={note} className="text-xs leading-4 text-ink-2">
                  {note}
                </p>
              ))}
            </div>
          </div>
        ) : null}

        {quoteFacts && quoteFacts.missing > 0 ? (
          <div
            className="flex items-start gap-2.5 rounded-lg border border-line bg-surface px-3 py-3"
            data-testid="home-quote-facts-note"
          >
            <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <div className="min-w-0 flex-1 space-y-2">
              <StatusChip tone="due">Quote data missing</StatusChip>
              <p className="text-sm font-semibold leading-5 text-ink">Some quote data is missing</p>
              <p className="text-xs leading-4 text-ink-2">
                {quoteFacts.missing} quote{quoteFacts.missing === 1 ? '' : 's'}{' '}
                {quoteFacts.missing === 1 ? 'was' : 'were'} saved before quote facts were added.
                A $0 in Pipeline, Won or Gross profit may be missing data, not a real zero.
              </p>
              {quoteFacts.fillable > 0 && isAdmin ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => void handleFillQuoteFacts()}
                  disabled={fillBusy}
                  data-testid="home-fill-quote-facts"
                >
                  {fillBusy
                    ? 'Filling…'
                    : `Fill ${quoteFacts.fillable} quote fact${
                        quoteFacts.fillable === 1 ? '' : 's'
                      }`}
                </Button>
              ) : null}
              {quoteFacts.fillable > 0 && !isAdmin ? (
                <p className="text-xs leading-4 text-ink-2">Ask an admin to fill them.</p>
              ) : null}
              {quoteFacts.unfillable > 0 ? (
                <p className="text-xs leading-4 text-ink-2">
                  {quoteFacts.unfillable} cannot be filled from saved data. Open and save each
                  quote once.
                </p>
              ) : null}
              {fillError ? (
                <p className="text-xs font-semibold leading-4 text-danger">{fillError}</p>
              ) : null}
            </div>
          </div>
        ) : null}

        {fillMessage ? (
          <div
            className="flex items-start gap-2.5 rounded-lg border border-line bg-surface px-3 py-2.5"
            data-testid="home-fill-result"
          >
            <div className="min-w-0 flex-1 space-y-1">
              <StatusChip tone="done">Done</StatusChip>
              <p className="text-xs font-semibold leading-4 text-ink-2">{fillMessage}</p>
            </div>
          </div>
        ) : null}

        {/* Money at the top */}
        <section aria-label="Money this month" className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
          <MoneyTile
            cardKey="pipeline"
            label="Pipeline"
            value={formatNZD(dashboard.pipeline.valueExGst)}
            subLine={
              pipelineCount > 0
                ? `${plural(pipelineCount, 'quote')} out · ${sentStage?.count || 0} sent · ${
                    viewedStage?.count || 0
                  } viewed`
                : undefined
            }
            meaning={dashboard.pipeline.meaning}
            empty={dashboard.pipeline.empty}
            count={pipelineCount}
            incomplete={incomplete}
            onOpen={() => setOpenCard('pipeline')}
          />
          <MoneyTile
            cardKey="won"
            label="Won this month"
            value={formatNZD(dashboard.won.valueExGst)}
            subLine={`${plural(dashboard.won.count, 'win')} · ${dashboard.won.comparison}`}
            meaning={dashboard.won.meaning}
            empty={dashboard.won.empty}
            count={dashboard.won.count}
            incomplete={incomplete}
            onOpen={() => setOpenCard('won')}
          />
          <MoneyTile
            cardKey="invoiced"
            label="Invoiced this month"
            value={formatNZD(dashboard.invoiced.valueExGst)}
            subLine={`${plural(dashboard.invoiced.count, 'invoice')} · ${dashboard.invoiced.comparison}`}
            meaning={dashboard.invoiced.meaning}
            empty={dashboard.invoiced.empty}
            count={dashboard.invoiced.count}
            onOpen={() => setOpenCard('invoiced')}
          />
          <MoneyTile
            cardKey="grossProfit"
            label="Gross profit this month"
            value={formatNZD(dashboard.grossProfit.valueExGst)}
            percentLine={
              dashboard.grossProfit.percent !== null &&
              dashboard.grossProfit.percent !== undefined
                ? `${dashboard.grossProfit.percent}% gross profit`
                : dashboard.grossProfit.count > 0
                  ? 'No sell value yet'
                  : undefined
            }
            subLine={`${plural(dashboard.grossProfit.count, 'job')} · ${dashboard.grossProfit.comparison}`}
            meaning={dashboard.grossProfit.meaning}
            empty={dashboard.grossProfit.empty}
            count={dashboard.grossProfit.count}
            incomplete={incomplete}
            onOpen={() => setOpenCard('grossProfit')}
          />
        </section>

        {/* Work in hand */}
        <Card padded={false}>
          <h2 className="border-b border-line px-3 py-3 text-sm font-semibold leading-5 text-ink md:px-4">
            Work in hand
          </h2>
          <div className="divide-y divide-line">
            <ShortListCard
              cardKey="onSiteThisWeek"
              title="On site this week"
              meaning={dashboard.onSiteThisWeek.meaning}
              empty={dashboard.onSiteThisWeek.empty}
              count={dashboard.onSiteThisWeek.count}
              primary={String(dashboard.onSiteThisWeek.count)}
              secondary={dashboard.onSiteThisWeek.count === 1 ? 'job' : 'jobs'}
              previewRows={dashboard.onSiteThisWeek.rows}
              onOpenAll={() => setOpenCard('onSiteThisWeek')}
              onOpenRow={openRow}
            />
            <ShortListCard
              cardKey="startingSoon"
              title="Starting in the next 14 days"
              meaning={dashboard.startingSoon.meaning}
              empty={dashboard.startingSoon.empty}
              count={dashboard.startingSoon.count}
              primary={String(dashboard.startingSoon.count)}
              secondary={dashboard.startingSoon.count === 1 ? 'job' : 'jobs'}
              previewRows={dashboard.startingSoon.rows}
              onOpenAll={() => setOpenCard('startingSoon')}
              onOpenRow={openRow}
            />
            <ShortListCard
              cardKey="overdue"
              title="Overdue"
              meaning={dashboard.overdue.meaning}
              empty={dashboard.overdue.empty}
              count={dashboard.overdue.count}
              primary={String(dashboard.overdue.count)}
              secondary={dashboard.overdue.count === 1 ? 'job' : 'jobs'}
              previewRows={dashboard.overdue.rows}
              onOpenAll={() => setOpenCard('overdue')}
              onOpenRow={openRow}
            />
            <ShortListCard
              cardKey="belowMinimumGp"
              title="Below minimum GP"
              meaning={dashboard.belowMinimumGp.meaning}
              empty={dashboard.belowMinimumGp.empty}
              count={dashboard.belowMinimumGp.count}
              primary={String(dashboard.belowMinimumGp.count)}
              secondary={dashboard.belowMinimumGp.count === 1 ? 'job' : 'jobs'}
              previewRows={dashboard.belowMinimumGp.rows}
              incomplete={incomplete}
              onOpenAll={() => setOpenCard('belowMinimumGp')}
              onOpenRow={openRow}
            />
          </div>
        </Card>

        {/* Quotes and follow-ups */}
        <Card padded={false}>
          <h2 className="border-b border-line px-3 py-3 text-sm font-semibold leading-5 text-ink md:px-4">
            Quotes &amp; follow-ups
          </h2>
          <div className="divide-y divide-line">
            <ShortListCard
              cardKey="quotesWaiting"
              title="Waiting on the client"
              meaning={dashboard.quotesWaiting.meaning}
              empty={dashboard.quotesWaiting.empty}
              count={dashboard.quotesWaiting.count}
              primary={formatNZD(dashboard.quotesWaiting.valueExGst)}
              secondary={plural(dashboard.quotesWaiting.count, 'quote')}
              previewRows={dashboard.quotesWaiting.rows}
              incomplete={incomplete}
              onOpenAll={() => setOpenCard('quotesWaiting')}
              onOpenRow={openRow}
            />
            <ShortListCard
              cardKey="followUps"
              title="Follow-ups"
              meaning={dashboard.followUps.meaning}
              empty={dashboard.followUps.empty}
              count={dashboard.followUps.count}
              primary={String(dashboard.followUps.count)}
              secondary={`${dashboard.followUps.today.count} today · ${dashboard.followUps.thisWeek.count} this week`}
              previewRows={[
                ...dashboard.followUps.today.rows,
                ...dashboard.followUps.thisWeek.rows
              ]}
              incomplete={incomplete}
              onOpenAll={() => setOpenCard('followUps')}
              onOpenRow={openRow}
            />
          </div>
        </Card>

        {/* Purchasing */}
        <Card padded={false}>
          <h2 className="border-b border-line px-3 py-3 text-sm font-semibold leading-5 text-ink md:px-4">
            Purchasing
          </h2>
          <div className="divide-y divide-line">
            <ShortListCard
              cardKey="posAwaiting"
              title="POs awaiting receipt"
              meaning={dashboard.posAwaiting.meaning}
              empty={dashboard.posAwaiting.empty}
              count={dashboard.posAwaiting.count}
              primary={formatNZD(dashboard.posAwaiting.valueExGst)}
              secondary={plural(dashboard.posAwaiting.count, 'PO')}
              previewRows={dashboard.posAwaiting.rows}
              onOpenAll={() => setOpenCard('posAwaiting')}
              onOpenRow={openRow}
            />
            <ShortListCard
              cardKey="posLate"
              title="POs past required-by date"
              meaning={dashboard.posLate.meaning}
              empty={dashboard.posLate.empty}
              count={dashboard.posLate.count}
              primary={formatNZD(dashboard.posLate.valueExGst)}
              secondary={plural(dashboard.posLate.count, 'PO')}
              previewRows={dashboard.posLate.rows}
              onOpenAll={() => setOpenCard('posLate')}
              onOpenRow={openRow}
            />
          </div>
        </Card>

        {/* Sales */}
        <Card padded={false}>
          <h2 className="border-b border-line px-3 py-3 text-sm font-semibold leading-5 text-ink md:px-4">
            Sales
          </h2>
          <div className="divide-y divide-line">
            <ShortListCard
              cardKey="salesAwaiting"
              title="Sales orders awaiting the client"
              meaning={dashboard.salesAwaiting.meaning}
              empty={dashboard.salesAwaiting.empty}
              count={dashboard.salesAwaiting.count}
              primary={formatNZD(dashboard.salesAwaiting.valueExGst)}
              secondary={plural(dashboard.salesAwaiting.count, 'order')}
              previewRows={dashboard.salesAwaiting.rows}
              onOpenAll={() => setOpenCard('salesAwaiting')}
              onOpenRow={openRow}
            />
            <ShortListCard
              cardKey="variationsApproved"
              title="Approved variations this month"
              meaning={dashboard.variationsApproved.meaning}
              empty={dashboard.variationsApproved.empty}
              count={dashboard.variationsApproved.count}
              primary={formatNZD(dashboard.variationsApproved.valueExGst)}
              secondary={plural(dashboard.variationsApproved.count, 'variation')}
              previewRows={dashboard.variationsApproved.rows}
              onOpenAll={() => setOpenCard('variationsApproved')}
              onOpenRow={openRow}
            />
          </div>
        </Card>

        {/* GP trend */}
        <GpTrendCard dashboard={dashboard} onOpen={() => setOpenCard('gpTrend')} />

        {refreshing ? (
          <p className="text-center text-xs text-muted" data-testid="home-updating">
            Updating…
          </p>
        ) : null}
      </div>

      {openCard && detail ? (
        <BottomSheet
          open
          onClose={() => setOpenCard(null)}
          title={detail.title}
          description={detail.valueLine}
        >
          <div data-testid="home-detail-sheet" className="space-y-4">
            <p className="text-xs leading-4 text-ink-2">{detail.meaning}</p>
            {detail.note ? (
              <p className="rounded-md bg-raised px-3 py-2 text-xs leading-4 text-ink-2">
                {detail.note}
              </p>
            ) : null}
            {detailRowCount === 0 ? (
              <EmptyState title={detail.empty} />
            ) : (
              detail.sections.map((section, index) => (
                <section key={section.label || `section-${index}`} className="space-y-2">
                  {section.label ? (
                    <h3 className="text-xs font-semibold uppercase leading-4 tracking-wide text-muted md:text-[11px]">
                      {section.label}
                    </h3>
                  ) : null}
                  {section.rows.length === 0 ? (
                    <p className="text-xs leading-4 text-muted">{section.empty}</p>
                  ) : (
                    <div className="space-y-1.5">
                      {section.rows.map((row) => (
                        <button
                          key={row.key}
                          type="button"
                          disabled={!row.target}
                          onClick={() => row.target && openTarget(row.target)}
                          data-testid={`home-detail-row-${row.key}`}
                          className={`flex min-h-[44px] w-full items-start justify-between gap-3 rounded-md border bg-surface p-3 text-left transition-colors ${
                            row.tone === 'warning' ? 'border-warning/40' : 'border-line'
                          } ${
                            row.target ? 'cursor-pointer hover:bg-raised' : 'cursor-default'
                          } ${UI_FOCUS_RING}`}
                        >
                          <span className="min-w-0 flex-1">
                            <span className="flex min-w-0 items-center gap-1.5">
                              {row.tone === 'warning' ? (
                                <span
                                  aria-hidden="true"
                                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning"
                                />
                              ) : null}
                              <span className="block text-xs font-semibold leading-4 text-ink">
                                {row.title}
                              </span>
                            </span>
                            {row.subtitle ? (
                              <span className="mt-0.5 block break-words text-xs leading-4 text-muted">
                                {row.subtitle}
                              </span>
                            ) : null}
                            <span className="mt-1 block text-xs leading-4 text-ink-2">
                              {row.detail}
                            </span>
                          </span>
                          <span className="shrink-0 text-right">
                            {row.right ? (
                              <span className="block font-mono text-xs font-semibold leading-4 tabular-nums text-ink">
                                {row.right}
                              </span>
                            ) : null}
                            {row.rightSub ? (
                              <span className="block font-mono text-xs leading-4 tabular-nums text-muted">
                                {row.rightSub}
                              </span>
                            ) : null}
                            {row.target ? (
                              <ChevronRight
                                aria-hidden="true"
                                className="ml-auto mt-1 h-3.5 w-3.5 text-muted"
                              />
                            ) : null}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              ))
            )}
            <Button
              variant="secondary"
              onClick={() => setOpenCard(null)}
              data-testid="home-detail-close"
              className="w-full sm:w-auto"
            >
              Close
            </Button>
          </div>
        </BottomSheet>
      ) : null}
    </div>
  );
};
