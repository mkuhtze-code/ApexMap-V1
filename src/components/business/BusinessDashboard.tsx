import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChevronRight, RefreshCw, X } from 'lucide-react';
import type { Project, Quote } from '../../types/crm';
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
      className={`w-full text-left flex items-center justify-between gap-2 rounded-lg border px-2 py-1.5 transition-colors ${
        row.tone === 'warning'
          ? 'border-amber-200 bg-amber-50/60 hover:bg-amber-50'
          : 'border-slate-100 bg-slate-50/70 hover:bg-slate-100'
      } ${target ? 'cursor-pointer' : 'cursor-default'}`}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[11px] font-semibold text-slate-900">
          {row.title}
        </span>
        <span className="block truncate text-[10px] text-slate-500">{row.subtitle}</span>
      </span>
      <span className="shrink-0 flex items-center gap-0.5 text-right">
        <span>
          {right.right && (
            <span className="block text-[10px] font-semibold tabular-nums text-slate-700">
              {right.right}
            </span>
          )}
          {right.rightSub && (
            <span className="block text-[9px] tabular-nums text-slate-500">
              {right.rightSub}
            </span>
          )}
        </span>
        {target && <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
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
    <div
      data-testid={`home-card-${cardKey}`}
      className="px-3 py-2.5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={onOpenAll}
            data-testid={`home-open-${cardKey}`}
            className="text-left text-sm font-semibold leading-tight text-slate-900 hover:underline"
          >
            {title}
          </button>
          <p className="mt-0.5 text-[10px] leading-snug text-slate-500">{meaning}</p>
        </div>
        <span className="shrink-0 text-right">
          <span className="block text-sm font-bold leading-tight tabular-nums text-slate-900">
            {primary}
          </span>
          <span className="block text-[10px] leading-tight text-slate-500">{secondary}</span>
        </span>
      </div>
      {incomplete && (
        <p className="mt-1 text-[10px] leading-snug font-medium text-amber-700">
          May be incomplete: quote data missing.
        </p>
      )}
      {count === 0 ? (
        <p className="mt-1.5 rounded-lg border border-dashed border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] leading-snug text-slate-500">
          {empty}
        </p>
      ) : (
        <div className="mt-1.5 space-y-1">
          {shown.map((row) => (
            <PreviewRow key={row.key} row={row} onOpenRow={onOpenRow} />
          ))}
          {count > shown.length && (
            <button
              type="button"
              onClick={onOpenAll}
              className="w-full px-2 py-1 text-left text-[11px] font-semibold text-slate-600 hover:text-slate-900"
            >
              See all {count} →
            </button>
          )}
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
      className="text-left rounded-xl border border-slate-200 bg-white p-3 flex flex-col gap-0.5 hover:border-slate-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
    >
      <span className="flex items-center justify-between gap-1">
        <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
          {label}
        </span>
        <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
      </span>
      <span className="text-[19px] leading-tight font-bold tabular-nums text-slate-900 break-words">
        {value}
      </span>
      {percentLine && (
        <span className="text-[11px] font-semibold leading-snug text-slate-700">
          {percentLine}
        </span>
      )}
      {subLine && <span className="text-[11px] leading-snug text-slate-600">{subLine}</span>}
      <span className="mt-0.5 text-[10px] leading-snug text-slate-500">{meaning}</span>
      {count === 0 && (
        <span className="mt-0.5 text-[10px] leading-snug font-medium text-amber-700">
          {empty}
        </span>
      )}
      {incomplete && (
        <span className="mt-0.5 text-[10px] leading-snug font-medium text-amber-700">
          May be incomplete: quote data missing.
        </span>
      )}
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
    <section
      data-testid="home-card-gpTrend"
      className="rounded-xl border border-slate-200 bg-white px-3 py-2.5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900">Gross profit trend</h2>
          <p className="mt-0.5 text-[10px] leading-snug text-slate-500">{trend.meaning}</p>
        </div>
        <button
          type="button"
          onClick={onOpen}
          data-testid="home-open-gpTrend"
          className="shrink-0 inline-flex items-center gap-0.5 rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-50"
        >
          See months
          <ChevronRight className="w-3 h-3" />
        </button>
      </div>
      {!trend.hasActivity ? (
        <p className="mt-2 rounded-lg border border-dashed border-slate-200 bg-slate-50 px-2 py-2 text-[11px] leading-snug text-slate-500">
          {trend.empty}
        </p>
      ) : (
        <>
          <div className="mt-2 grid grid-cols-6 gap-1 items-end" data-testid="home-gp-trend-bars">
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
                  className="flex flex-col items-center min-w-0"
                  role="img"
                  aria-label={label}
                  title={label}
                >
                  {hasNegative ? (
                    <div className="w-full flex flex-col">
                      <div className="h-8 w-full flex items-end justify-center border-b border-slate-200">
                        {!month.negative && month.gpExGst !== 0 && (
                          <div
                            className="w-4 sm:w-5 rounded-t bg-emerald-500"
                            style={barStyle}
                          />
                        )}
                      </div>
                      <div className="h-8 w-full flex items-start justify-center">
                        {month.negative && (
                          <div className="w-4 sm:w-5 rounded-b bg-rose-400" style={barStyle} />
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="h-16 w-full flex items-end justify-center border-b border-slate-200">
                      {month.gpExGst !== 0 && (
                        <div
                          className={`w-4 sm:w-5 rounded-t ${
                            month.negative ? 'bg-rose-400' : 'bg-emerald-500'
                          }`}
                          style={barStyle}
                        />
                      )}
                    </div>
                  )}
                  <span className="mt-1 text-[10px] font-semibold leading-none text-slate-600">
                    {month.label}
                  </span>
                  <span className="mt-0.5 w-full truncate text-center text-[9px] leading-none tabular-nums text-slate-500">
                    {month.gpExGst === 0 && month.jobCount === 0
                      ? '—'
                      : formatCompactNZD(month.gpExGst)}
                  </span>
                </div>
              );
            })}
          </div>
          {hasNegative && (
            <p className="mt-1.5 text-[9px] text-slate-400">
              Green bars are profit above the line, red bars are a loss below it.
            </p>
          )}
        </>
      )}
    </section>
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
          err instanceof Error ? err.message : 'The home dashboard could not be loaded.'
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

  useEffect(() => {
    if (!openCard) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenCard(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openCard]);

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
      <div className="mx-auto max-w-2xl p-4">
        <div className="rounded-lg border border-line bg-surface p-4 text-sm text-ink-2">
          Business reports are available to staff roles only.
        </div>
      </div>
    );
  }

  const refreshButton = (
    <button
      type="button"
      onClick={() => void load(true)}
      disabled={refreshing}
      data-testid="home-refresh"
      aria-label="Refresh home dashboard"
      className="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
    >
      <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
      Refresh
    </button>
  );

  if (loading && !dashboard) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50">
        <div className="mx-auto w-full max-w-3xl px-3 py-4 sm:px-5">
          <div
            className="rounded-xl border border-slate-200 bg-white p-5 text-center"
            data-testid="home-loading"
          >
            <RefreshCw className="w-5 h-5 mx-auto text-slate-400 animate-spin" />
            <p className="mt-2 text-sm font-semibold text-slate-700">
              Building your morning numbers on the server…
            </p>
            <p className="mt-1 text-xs text-slate-500">Live quotes, jobs, POs and GP.</p>
          </div>
        </div>
      </div>
    );
  }

  if (!dashboard) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50">
        <div className="mx-auto w-full max-w-3xl px-3 py-4 sm:px-5">
          <div
            className="rounded-xl border border-rose-200 bg-white p-5 text-center"
            data-testid="home-error"
          >
            <AlertTriangle className="w-5 h-5 mx-auto text-rose-500" />
            <p className="mt-2 text-sm font-semibold text-slate-800">
              The home dashboard could not be loaded.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {error || 'Check your connection and try again.'}
            </p>
            <button
              type="button"
              onClick={() => void load(true)}
              className="mt-3 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Try again
            </button>
          </div>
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
    <div
      className="min-h-0 flex-1 overflow-y-auto bg-slate-50"
      data-testid="home-dashboard"
    >
      <div className="mx-auto w-full max-w-3xl px-3 pb-16 pt-3 sm:px-5 sm:pt-5 space-y-2.5">
        <header className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              Home
            </h1>
            <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
              As at {formatAsAt(dashboard.asAt)} · {sourceLabel(dashboard.source)} · all money
              ex GST{dashboard.gstPercent ? ` (GST ${dashboard.gstPercent}%)` : ''}
            </p>
          </div>
          {refreshButton}
        </header>

        {error && usingCache && (
          <div
            className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-snug text-amber-800"
            data-testid="home-offline-banner"
          >
            Showing the last saved numbers from this device. Refresh when you have a connection.
            {error ? ` (${error})` : ''}
          </div>
        )}

        {dashboard.notes.length > 0 && !incomplete && (
          <div
            className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-snug text-amber-800 space-y-1"
            data-testid="home-notes"
          >
            {dashboard.notes.map((note) => (
              <p key={note}>{note}</p>
            ))}
          </div>
        )}

        {quoteFacts && quoteFacts.missing > 0 && (
          <div
            className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-[11px] leading-snug text-amber-900 space-y-1.5"
            data-testid="home-quote-facts-note"
          >
            <p className="font-bold">Some quote data is missing</p>
            <p>
              {quoteFacts.missing} quote{quoteFacts.missing === 1 ? '' : 's'}{' '}
              {quoteFacts.missing === 1 ? 'was' : 'were'} saved before quote facts were
              added. A $0 in Pipeline, Won or Gross profit may be missing data, not a real
              zero.
            </p>
            {quoteFacts.fillable > 0 && isAdmin && (
              <button
                type="button"
                onClick={() => void handleFillQuoteFacts()}
                disabled={fillBusy}
                data-testid="home-fill-quote-facts"
                className="rounded-lg border border-amber-400 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
              >
                {fillBusy
                  ? 'Filling…'
                  : `Fill ${quoteFacts.fillable} quote fact${
                      quoteFacts.fillable === 1 ? '' : 's'
                    }`}
              </button>
            )}
            {quoteFacts.fillable > 0 && !isAdmin && (
              <p>Ask an admin to fill them.</p>
            )}
            {quoteFacts.unfillable > 0 && (
              <p>
                {quoteFacts.unfillable} cannot be filled from saved data. Open and save
                each quote once.
              </p>
            )}
            {fillError && <p className="font-semibold text-rose-700">{fillError}</p>}
          </div>
        )}

        {fillMessage && (
          <div
            className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-semibold text-emerald-800"
            data-testid="home-fill-result"
          >
            {fillMessage}
          </div>
        )}

        {/* Money at the top */}
        <section aria-label="Money this month" className="grid grid-cols-2 gap-2">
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
        <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <h2 className="px-3 pt-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Work in hand
          </h2>
          <div className="divide-y divide-slate-100">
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
        </section>

        {/* Quotes and follow-ups */}
        <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <h2 className="px-3 pt-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Quotes &amp; follow-ups
          </h2>
          <div className="divide-y divide-slate-100">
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
        </section>

        {/* Purchasing */}
        <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <h2 className="px-3 pt-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Purchasing
          </h2>
          <div className="divide-y divide-slate-100">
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
        </section>

        {/* Sales */}
        <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <h2 className="px-3 pt-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Sales
          </h2>
          <div className="divide-y divide-slate-100">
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
        </section>

        {/* GP trend */}
        <GpTrendCard dashboard={dashboard} onOpen={() => setOpenCard('gpTrend')} />

        {refreshing && (
          <p className="text-center text-[10px] text-slate-400" data-testid="home-updating">
            Updating…
          </p>
        )}
      </div>

      {openCard && detail && (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4"
          onClick={() => setOpenCard(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={detail.title}
            data-testid="home-detail-sheet"
            className="w-full sm:max-w-lg max-h-[88dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-slate-100 bg-white px-4 py-3">
              <div className="min-w-0">
                <h2 className="text-base font-bold leading-tight text-slate-900">
                  {detail.title}
                </h2>
                <p className="mt-0.5 text-[11px] font-medium text-slate-600">
                  {detail.valueLine}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpenCard(null)}
                data-testid="home-detail-close"
                aria-label="Close list"
                className="shrink-0 rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-4 py-3 space-y-3">
              <p className="text-xs leading-snug text-slate-600">{detail.meaning}</p>
              {detail.note && (
                <p className="rounded-lg bg-slate-50 px-2.5 py-2 text-[11px] leading-snug text-slate-600">
                  {detail.note}
                </p>
              )}
              {detailRowCount === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-4 text-xs leading-snug text-slate-500">
                  {detail.empty}
                </p>
              ) : (
                detail.sections.map((section, index) => (
                  <div key={section.label || `section-${index}`}>
                    {section.label && (
                      <h3 className="mb-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                        {section.label}
                      </h3>
                    )}
                    {section.rows.length === 0 ? (
                      <p className="text-[11px] text-slate-500">{section.empty}</p>
                    ) : (
                      <div className="space-y-1.5">
                        {section.rows.map((row) => (
                          <button
                            key={row.key}
                            type="button"
                            disabled={!row.target}
                            onClick={() => row.target && openTarget(row.target)}
                            data-testid={`home-detail-row-${row.key}`}
                            className={`w-full text-left rounded-xl border p-2.5 flex items-start justify-between gap-2 ${
                              row.tone === 'warning'
                                ? 'border-amber-200 bg-amber-50/50'
                                : 'border-slate-200 bg-white'
                            } ${row.target ? 'hover:bg-slate-50 cursor-pointer' : 'cursor-default'}`}
                          >
                            <span className="min-w-0 flex-1">
                              <span className="block text-xs font-semibold leading-snug text-slate-900">
                                {row.title}
                              </span>
                              {row.subtitle && (
                                <span className="block text-[11px] leading-snug text-slate-500 break-words">
                                  {row.subtitle}
                                </span>
                              )}
                              <span className="mt-0.5 block text-[11px] leading-snug text-slate-600">
                                {row.detail}
                              </span>
                            </span>
                            <span className="shrink-0 text-right">
                              {row.right && (
                                <span className="block text-[11px] font-bold tabular-nums text-slate-900">
                                  {row.right}
                                </span>
                              )}
                              {row.rightSub && (
                                <span className="block text-[10px] tabular-nums text-slate-500">
                                  {row.rightSub}
                                </span>
                              )}
                              {row.target && (
                                <ChevronRight className="w-3.5 h-3.5 text-slate-400 ml-auto mt-1" />
                              )}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
