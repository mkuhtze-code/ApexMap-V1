import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Bell,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  Hammer,
  Percent,
  TrendingUp,
  Users
} from 'lucide-react';
import type { Lead, Project, Quote, TeamMember } from '../../types/crm';
import type { OperationPulse } from '../../ops/signals';
import { useAuth } from '../../contexts/AuthContext';
import { useCompanySettings } from '../../hooks/useCompanySettings';
import { useCrews } from '../../hooks/useCrews';
import { fetchTeamDirectory } from '../../lib/teamsRepository';
import type { DirectoryPerson } from '../../lib/teamTypes';
import { buildWhoIsOnWhat, formatShortDate } from '../../lib/jobAssignments';
import { canViewBusinessReports } from '../../lib/authority';
import { canViewCosts } from '../../lib/teamAuthority';
import {
  buildDashboardReport,
  DASHBOARD_PERIOD_LABELS,
  formatCompactNZD,
  type DashboardPeriod,
  type DashboardReport
} from '../../utils/dashboardReport';
import { formatNZD } from '../../utils/formatters';

interface Props {
  quotes: Quote[];
  projects: Project[];
  leads: Lead[];
  teamMembers: TeamMember[];
  pulse: OperationPulse;
  onOpenJob?: (projectId: string) => void;
}

type CardId =
  | 'pipeline'
  | 'won'
  | 'gpBooked'
  | 'quotesOut'
  | 'jobsInProgress'
  | 'gpForecast'
  | 'followUps'
  | 'winRate';

const PERIODS: DashboardPeriod[] = ['this_month', 'last_30_days', 'this_quarter', 'this_year'];

function statusLabel(status: Quote['status']): string {
  switch (status) {
    case 'sent':
      return 'Sent';
    case 'viewed':
    case 'viewed_by_client':
      return 'Viewed';
    case 'accepted':
      return 'Accepted';
    case 'declined':
      return 'Declined';
    case 'expired':
      return 'Expired';
    case 'superseded':
      return 'Superseded';
    case 'cancelled':
      return 'Cancelled';
    default:
      return 'Draft';
  }
}

function EmptyLine({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-line bg-paper px-3 py-4 text-xs text-muted">
      {children}
    </div>
  );
}

function DetailRow({
  title,
  detail,
  amount,
  meta,
  action,
  onAction
}: {
  title: string;
  detail: string;
  amount?: number;
  meta?: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-line/70 py-2.5 last:border-b-0">
      <div className="min-w-0">
        <div className="text-xs font-semibold text-ink truncate">{title}</div>
        <div className="text-[11px] text-muted truncate">{detail}</div>
        {meta && <div className="text-[11px] text-ink-2 mt-0.5">{meta}</div>}
      </div>
      <div className="text-right shrink-0">
        {typeof amount === 'number' && (
          <div className="font-mono text-xs font-semibold tabular-nums text-ink">
            {formatNZD(amount)}
          </div>
        )}
        {action && onAction && (
          <button
            type="button"
            onClick={onAction}
            className="mt-1 inline-flex min-h-[32px] items-center gap-1 rounded border border-line bg-surface px-2 text-[11px] font-semibold text-ink-2 hover:text-ink cursor-pointer"
          >
            {action}
            <ArrowRight className="h-3 w-3" />
          </button>
        )}
      </div>
    </div>
  );
}

function HeadlineCard({
  label,
  value,
  sub,
  onClick,
  expanded
}: {
  label: string;
  value: string;
  sub: string;
  onClick: () => void;
  expanded: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={expanded}
      className={`min-h-[86px] rounded-lg border p-2.5 text-left transition-colors cursor-pointer ${
        expanded
          ? 'border-cobalt bg-cobalt-tint'
          : 'border-line bg-surface hover:border-line-strong'
      }`}
    >
      <div className="text-[10px] font-semibold uppercase tracking-wider text-muted truncate">
        {label}
      </div>
      <div className="mt-1 font-mono text-lg font-bold leading-none tabular-nums text-ink">
        {value}
      </div>
      <div className="mt-1 text-[10px] leading-snug text-muted line-clamp-2">{sub}</div>
    </button>
  );
}

function MetricCard({
  icon: Icon,
  label,
  primary,
  secondary,
  onClick,
  expanded
}: {
  icon: React.FC<{ className?: string }>;
  label: string;
  primary: string;
  secondary: string;
  onClick: () => void;
  expanded: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={expanded}
      className={`min-h-[58px] w-full rounded-lg border px-3 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
        expanded
          ? 'border-cobalt bg-cobalt-tint'
          : 'border-line bg-surface hover:border-line-strong'
      }`}
    >
      <span className="flex min-w-0 items-center gap-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-line bg-paper">
          <Icon className="h-4 w-4 text-cobalt" />
        </span>
        <span className="min-w-0">
          <span className="block text-xs font-semibold text-ink truncate">{label}</span>
          <span className="block text-[11px] text-muted truncate">{secondary}</span>
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        <span className="font-mono text-xs font-semibold tabular-nums text-ink">{primary}</span>
        {expanded ? (
          <ChevronUp className="h-4 w-4 text-muted" />
        ) : (
          <ChevronDown className="h-4 w-4 text-muted" />
        )}
      </span>
    </button>
  );
}

function DetailPanel({
  card,
  report,
  showGp,
  onClose,
  onOpenJob
}: {
  card: CardId;
  report: DashboardReport;
  showGp: boolean;
  onClose: () => void;
  onOpenJob?: (projectId: string) => void;
}) {
  const title: Record<CardId, string> = {
    pipeline: 'Pipeline detail',
    won: 'Won this period',
    gpBooked: 'GP booked detail',
    quotesOut: 'Quotes out & waiting',
    jobsInProgress: 'Jobs in progress',
    gpForecast: 'GP forecast detail',
    followUps: 'Follow-ups due',
    winRate: 'Win rate & days to accept'
  };

  return (
    <section className="rounded-lg border border-line bg-surface p-3 sm:p-4 space-y-2">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-bold text-ink">{title[card]}</h2>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[32px] rounded border border-line px-2 text-[11px] font-semibold text-muted hover:text-ink cursor-pointer"
        >
          Close
        </button>
      </div>

      {card === 'pipeline' && (
        <div className="space-y-2">
          {report.pipeline.quoteRows.length === 0 && report.pipeline.leadRows.length === 0 ? (
            <EmptyLine>Nothing open yet. Sent quotes and unlinked open leads appear here.</EmptyLine>
          ) : (
            <>
              {report.pipeline.quoteRows.map((row) => (
                <DetailRow
                  key={row.id}
                  title={row.quoteNumber}
                  detail={`${row.clientName} · ${row.siteAddress}`}
                  amount={row.amountExGst}
                  meta={statusLabel(row.status)}
                />
              ))}
              {report.pipeline.leadRows.map((row) => (
                <DetailRow
                  key={row.id}
                  title={row.clientName}
                  detail={row.projectAddress}
                  amount={row.estimatedValueExGst}
                  meta={`Lead · ${row.stage.replace(/_/g, ' ')}`}
                />
              ))}
            </>
          )}
        </div>
      )}

      {card === 'won' && (
        <div className="space-y-2">
          {report.won.rows.length === 0 ? (
            <EmptyLine>No wins yet in this period. Accepted quotes appear here.</EmptyLine>
          ) : (
            report.won.rows.map((row) => (
              <DetailRow
                key={row.id}
                title={row.quoteNumber}
                detail={`${row.clientName} · ${row.siteAddress}`}
                amount={row.amountExGst}
                meta={`Accepted · ${statusLabel(row.status)}`}
              />
            ))
          )}
        </div>
      )}

      {card === 'gpBooked' && showGp && (
        <div className="space-y-2">
          {report.gpBooked.rows.length === 0 ? (
            <EmptyLine>No booked GP yet. Accepted quotes with a saved cost appear here.</EmptyLine>
          ) : (
            report.gpBooked.rows.map((row) => (
              <DetailRow
                key={row.id}
                title={row.quoteNumber}
                detail={`${row.clientName} · ${row.siteAddress}`}
                amount={row.gpExGst ?? row.amountExGst}
                meta="Quoted GP ex GST"
              />
            ))
          )}
          {report.gpBooked.missingCostCount > 0 && (
            <div className="text-[11px] text-warning">
              {report.gpBooked.missingCostCount} accepted quote
              {report.gpBooked.missingCostCount === 1 ? '' : 's'} have no saved cost. They are
              excluded from GP booked, not guessed.
            </div>
          )}
        </div>
      )}

      {card === 'quotesOut' && (
        <div className="space-y-2">
          {report.quotesOut.rows.length === 0 ? (
            <EmptyLine>No quotes out. Sent and viewed quotes appear here.</EmptyLine>
          ) : (
            report.quotesOut.rows.map((row) => (
              <DetailRow
                key={row.id}
                title={row.quoteNumber}
                detail={`${row.clientName} · ${row.siteAddress}`}
                amount={row.amountExGst}
                meta={[
                  statusLabel(row.status),
                  row.daysOverdue && row.daysOverdue > 0
                    ? `Follow-up ${row.daysOverdue}d overdue`
                    : row.followUpDueDate
                      ? `Follow-up ${row.followUpDueDate}`
                      : ''
                ]
                  .filter(Boolean)
                  .join(' · ')}
              />
            ))
          )}
        </div>
      )}

      {card === 'jobsInProgress' && (
        <div className="space-y-2">
          {report.jobsInProgress.rows.length === 0 ? (
            <EmptyLine>No jobs on site. Active and QA jobs appear here.</EmptyLine>
          ) : (
            report.jobsInProgress.rows.map((row) => (
              <DetailRow
                key={row.id}
                title={row.projectNumber}
                detail={`${row.clientName} · ${row.siteAddress}`}
                amount={row.valueExGst}
                meta={row.stage.replace(/_/g, ' ')}
                action={onOpenJob ? 'Open job' : undefined}
                onAction={onOpenJob ? () => onOpenJob(row.id) : undefined}
              />
            ))
          )}
        </div>
      )}

      {card === 'gpForecast' && showGp && (
        <div className="space-y-2 text-xs text-ink-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="rounded-lg border border-line bg-paper p-2.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                In hand
              </div>
              <div className="mt-1 font-mono text-sm font-bold tabular-nums text-ink">
                {formatNZD(report.gpForecast.inHandExGst)}
              </div>
              <div className="mt-0.5 text-[11px] text-muted">
                Quoted GP on {report.gpForecast.activeJobCount} active accepted job
                {report.gpForecast.activeJobCount === 1 ? '' : 's'}.
              </div>
            </div>
            <div className="rounded-lg border border-line bg-paper p-2.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                Pipeline
              </div>
              <div className="mt-1 font-mono text-sm font-bold tabular-nums text-ink">
                {formatNZD(
                  report.gpForecast.winRateUsed === null
                    ? report.gpForecast.pipelineUnweightedExGst
                    : report.gpForecast.pipelineWeightedExGst
                )}
              </div>
              <div className="mt-0.5 text-[11px] text-muted">
                {report.gpForecast.winRateUsed === null
                  ? `Unweighted quoted GP on ${report.gpForecast.openQuoteCount} open quote${report.gpForecast.openQuoteCount === 1 ? '' : 's'}. No decisions yet, so no weighting is invented.`
                  : `Quoted GP on open quotes × ${Math.round(report.gpForecast.winRateUsed * 100)}% win rate.`}
              </div>
            </div>
          </div>
          <div className="text-[11px] text-muted">
            Forecast = in hand + pipeline. Quoted GP only, not actual cost. Missing cost is excluded.
          </div>
        </div>
      )}

      {card === 'followUps' && (
        <div className="space-y-2">
          {report.followUps.rows.length === 0 ? (
            <EmptyLine>Nothing due. Quiet quotes, overdue jobs and overdue leads appear here.</EmptyLine>
          ) : (
            report.followUps.rows.map((row) => (
              <DetailRow
                key={`${row.kind}-${row.id}`}
                title={`${row.kind === 'quote' ? 'Quote' : row.kind === 'job' ? 'Job' : 'Lead'} · ${row.label}`}
                detail={row.detail}
                amount={row.amountExGst}
                meta={row.nextAction}
                action={row.kind === 'job' && onOpenJob ? 'Open job' : undefined}
                onAction={row.kind === 'job' && onOpenJob ? () => onOpenJob(row.id) : undefined}
              />
            ))
          )}
        </div>
      )}

      {card === 'winRate' && (
        <div className="space-y-2 text-xs text-ink-2">
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg border border-line bg-paper p-2.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                Win rate
              </div>
              <div className="mt-1 font-mono text-sm font-bold tabular-nums text-ink">
                {report.winRate.rate === null
                  ? 'No decisions yet'
                  : `${Math.round(report.winRate.rate * 100)}%`}
              </div>
              <div className="mt-0.5 text-[11px] text-muted">
                {report.winRate.decisions === 0
                  ? 'Accepted and declined quotes in this period.'
                  : `${report.winRate.accepted} accepted / ${report.winRate.decisions} decisions`}
              </div>
            </div>
            <div className="rounded-lg border border-line bg-paper p-2.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                Average days to accept
              </div>
              <div className="mt-1 font-mono text-sm font-bold tabular-nums text-ink">
                {report.daysToAccept.averageDays === null
                  ? 'Not enough data yet'
                  : `${report.daysToAccept.averageDays} days`}
              </div>
              <div className="mt-0.5 text-[11px] text-muted">
                {report.daysToAccept.acceptedCount} accepted quote
                {report.daysToAccept.acceptedCount === 1 ? '' : 's'} in this period.
              </div>
            </div>
          </div>
          {report.daysToAccept.missingDateCount > 0 && (
            <div className="text-[11px] text-warning">
              {report.daysToAccept.missingDateCount} accepted quote
              {report.daysToAccept.missingDateCount === 1 ? '' : 's'} have no sent or issue date.
              They are excluded from the average, not guessed.
            </div>
          )}
          {report.winRate.missingDecisionDateCount > 0 && (
            <div className="text-[11px] text-warning">
              {report.winRate.missingDecisionDateCount} decided quote
              {report.winRate.missingDecisionDateCount === 1 ? '' : 's'} have no decision date and
              are excluded from this period.
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export const BusinessDashboard: React.FC<Props> = ({
  quotes,
  projects,
  leads,
  teamMembers,
  pulse,
  onOpenJob
}) => {
  const { activeRole, authorityOverrides, supabaseUser, isLocalFallbackMode } = useAuth();
  const hasSupabaseSession = Boolean(supabaseUser && !isLocalFallbackMode);
  const companySettings = useCompanySettings();
  const { crews } = useCrews();
  const [directory, setDirectory] = useState<DirectoryPerson[]>([]);
  const [period, setPeriod] = useState<DashboardPeriod>('this_month');
  const [openCard, setOpenCard] = useState<CardId | null>(null);
  const [asAt] = useState(() => new Date().toISOString());
  const [online, setOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );

  useEffect(() => {
    let cancelled = false;
    fetchTeamDirectory({ hasSupabaseSession, localTeamMembers: teamMembers }).then((list) => {
      if (!cancelled) setDirectory(list);
    });
    return () => {
      cancelled = true;
    };
  }, [hasSupabaseSession, teamMembers]);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const report = useMemo(
    () =>
      buildDashboardReport({
        quotes,
        projects,
        leads,
        pulse,
        now: asAt,
        period
      }),
    [quotes, projects, leads, pulse, asAt, period]
  );

  if (!canViewBusinessReports(activeRole)) {
    return (
      <div className="mx-auto max-w-2xl p-4">
        <div className="rounded-lg border border-line bg-surface p-4 text-sm text-ink-2">
          Business reports are available to staff roles only.
        </div>
      </div>
    );
  }

  const showGp = canViewCosts(activeRole, authorityOverrides);
  const whoIsOnWhat = buildWhoIsOnWhat(projects, directory, crews, asAt.slice(0, 10));
  const asAtLabel = new Date(asAt).toLocaleTimeString('en-NZ', {
    hour: '2-digit',
    minute: '2-digit'
  });
  const toggle = (card: CardId) => setOpenCard((current) => (current === card ? null : card));
  const winRateLabel =
    report.winRate.rate === null ? 'No decisions' : `${Math.round(report.winRate.rate * 100)}%`;
  const avgDaysLabel =
    report.daysToAccept.averageDays === null
      ? 'No data'
      : `${report.daysToAccept.averageDays}d`;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-paper">
      <div className="mx-auto w-full max-w-[1200px] px-3 pb-16 pt-4 sm:px-5 sm:pt-6 space-y-3">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-ink">Business</h1>
            <p className="mt-0.5 text-xs text-muted">
              Money view from real quotes and jobs. Ex GST unless labelled. GST{' '}
              {companySettings.commercial.gstPercent}% from company settings.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="business-period">
              Reporting period
            </label>
            <select
              id="business-period"
              value={period}
              onChange={(event) => setPeriod(event.target.value as DashboardPeriod)}
              className="min-h-[40px] rounded-lg border border-line bg-surface px-2.5 text-xs font-semibold text-ink cursor-pointer focus:outline-none focus:border-cobalt"
            >
              {PERIODS.map((value) => (
                <option key={value} value={value}>
                  {DASHBOARD_PERIOD_LABELS[value]}
                </option>
              ))}
            </select>
            <span className="font-mono text-[11px] tabular-nums text-muted">as at {asAtLabel}</span>
          </div>
        </header>

        {!online && (
          <div className="rounded-lg border border-warning/40 bg-warning-tint px-3 py-2 text-xs text-warning">
            Offline: numbers from this device, as at {asAtLabel}.
          </div>
        )}

        <div className={`grid gap-2 ${showGp ? 'grid-cols-3' : 'grid-cols-2'}`}>
          <HeadlineCard
            label="Pipeline"
            value={formatCompactNZD(report.pipeline.valueExGst)}
            sub={
              report.pipeline.openQuoteCount + report.pipeline.openLeadCount === 0
                ? 'Nothing open yet'
                : `${report.pipeline.openQuoteCount} quote${report.pipeline.openQuoteCount === 1 ? '' : 's'} · ${report.pipeline.openLeadCount} lead${report.pipeline.openLeadCount === 1 ? '' : 's'}`
            }
            onClick={() => toggle('pipeline')}
            expanded={openCard === 'pipeline'}
          />
          <HeadlineCard
            label="Won this mo."
            value={formatCompactNZD(report.won.valueExGst)}
            sub={
              report.won.count === 0
                ? 'No wins yet this period'
                : `${report.won.count} accepted quote${report.won.count === 1 ? '' : 's'}`
            }
            onClick={() => toggle('won')}
            expanded={openCard === 'won'}
          />
          {showGp && (
            <HeadlineCard
              label="GP booked"
              value={formatCompactNZD(report.gpBooked.valueExGst)}
              sub={
                report.gpBooked.knownCostCount === 0
                  ? 'No booked GP yet'
                  : `${report.gpBooked.knownCostCount} costed${report.gpBooked.missingCostCount > 0 ? ` · ${report.gpBooked.missingCostCount} cost pending` : ''}`
              }
              onClick={() => toggle('gpBooked')}
              expanded={openCard === 'gpBooked'}
            />
          )}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <MetricCard
            icon={FileText}
            label="Quotes out & waiting"
            primary={`${report.quotesOut.count} out · ${formatCompactNZD(report.quotesOut.valueExGst)}`}
            secondary={
              report.quotesOut.count === 0
                ? 'No quotes out'
                : report.quotesOut.waitingCount === 0
                  ? 'All answered or not due'
                  : `${report.quotesOut.waitingCount} need follow-up`
            }
            onClick={() => toggle('quotesOut')}
            expanded={openCard === 'quotesOut'}
          />
          <MetricCard
            icon={Hammer}
            label="Jobs in progress"
            primary={`${report.jobsInProgress.count} jobs · ${formatCompactNZD(report.jobsInProgress.valueExGst)}`}
            secondary={
              report.jobsInProgress.count === 0
                ? 'No jobs on site'
                : 'Active and QA jobs'
            }
            onClick={() => toggle('jobsInProgress')}
            expanded={openCard === 'jobsInProgress'}
          />
          {showGp && (
            <MetricCard
              icon={TrendingUp}
              label="GP forecast"
              primary={formatCompactNZD(report.gpForecast.valueExGst)}
              secondary={
                report.gpForecast.activeJobCount + report.gpForecast.openQuoteCount === 0
                  ? 'No forecast yet'
                  : `In hand ${formatCompactNZD(report.gpForecast.inHandExGst)} · pipeline ${
                      report.gpForecast.winRateUsed === null
                        ? 'unweighted'
                        : `${Math.round(report.gpForecast.winRateUsed * 100)}% weighted`
                    }`
              }
              onClick={() => toggle('gpForecast')}
              expanded={openCard === 'gpForecast'}
            />
          )}
          <MetricCard
            icon={Bell}
            label="Follow-ups due"
            primary={`${report.followUps.total} due`}
            secondary={
              report.followUps.total === 0
                ? 'Nothing due'
                : `${report.followUps.quoteCount} quote${report.followUps.quoteCount === 1 ? '' : 's'} · ${report.followUps.jobCount} job${report.followUps.jobCount === 1 ? '' : 's'} · ${report.followUps.leadCount} lead${report.followUps.leadCount === 1 ? '' : 's'}`
            }
            onClick={() => toggle('followUps')}
            expanded={openCard === 'followUps'}
          />
          <MetricCard
            icon={Percent}
            label="Win rate · Days"
            primary={`${winRateLabel} · ${avgDaysLabel}`}
            secondary={
              report.winRate.decisions === 0
                ? 'No decisions yet'
                : `${report.winRate.accepted}/${report.winRate.decisions} decisions · ${
                    report.daysToAccept.averageDays === null
                      ? 'not enough dates'
                      : `${report.daysToAccept.averageDays} days to accept`
                  }`
            }
            onClick={() => toggle('winRate')}
            expanded={openCard === 'winRate'}
          />
        </div>

        <section className="rounded-lg border border-line bg-surface p-3 sm:p-4 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-line bg-paper">
                <Users className="h-4 w-4 text-cobalt" />
              </span>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-ink">Who is on what</h2>
                <p className="text-[11px] text-muted">Open jobs by person or crew.</p>
              </div>
            </div>
            {whoIsOnWhat.length > 0 && (
              <span className="font-mono text-[11px] tabular-nums text-muted shrink-0">
                {whoIsOnWhat.reduce((sum, row) => sum + row.jobCount, 0)} jobs
              </span>
            )}
          </div>
          {whoIsOnWhat.length === 0 ? (
            <div className="rounded-lg border border-dashed border-line bg-paper px-3 py-3 text-[11px] text-muted">
              No jobs assigned yet. Open a job and use Assign to.
            </div>
          ) : (
            <div className="divide-y divide-line">
              {whoIsOnWhat.map((row) => (
                <button
                  key={`${row.kind}:${row.id}`}
                  type="button"
                  onClick={() => row.jobs[0] && onOpenJob?.(row.jobs[0].id)}
                  className="w-full min-h-[48px] py-2 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-raised/60 rounded-md px-1 -mx-1"
                >
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-ink truncate">{row.name}</span>
                    <span className="block text-[11px] text-muted truncate">{row.detail}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-[11px] font-semibold text-ink tabular-nums">
                      {row.jobCount} {row.jobCount === 1 ? 'job' : 'jobs'}
                    </span>
                    <span className="block text-[10px] text-muted">
                      {row.nextDate ? `Next ${formatShortDate(row.nextDate)}` : 'No date'}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        {openCard && (
          <DetailPanel
            card={openCard}
            report={report}
            showGp={showGp}
            onClose={() => setOpenCard(null)}
            onOpenJob={onOpenJob}
          />
        )}

        <div className="flex items-center gap-1.5 text-[11px] text-muted">
          <Clock className="h-3 w-3 shrink-0" />
          <span>
            {report.periodLabel}: {report.periodStart} to {report.periodEnd}. Quoted GP only; actual
            cost is not mixed in.
          </span>
        </div>
      </div>
    </div>
  );
};
