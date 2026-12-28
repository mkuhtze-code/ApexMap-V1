import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, PenTool, RotateCcw, ShieldAlert, WifiOff, XCircle } from 'lucide-react';
import type { FlashingProfile } from '../types/crm';
import { DEFAULT_ARCHITECTURAL_PROFILES } from '../utils/sheetMetalGeometry';
import {
  loadFlashingDrawingSignOffs,
  reviewFlashingDrawing,
  type FlashingDrawingSignOffMap
} from '../utils/flashingDrawings';
import {
  loadSharedFlashingDrawingSignOffs,
  saveSharedFlashingDrawingDecision
} from '../lib/flashingDrawingSignOffs';
import { supabase } from '../lib/supabase';
import { FlashingDrawingSvg } from './FlashingDrawingSvg';
import { Button, EmptyState } from '../ui/primitives';

interface Props {
  activeMemberName: string;
  /** Optional compact header when embedded in the back office. */
  embedded?: boolean;
}

const LIBRARY_STORAGE_KEY = 'archtech_flashing_library';

function readStoredLibrary(): FlashingProfile[] {
  try {
    const raw = localStorage.getItem(LIBRARY_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as FlashingProfile[]) : [];
  } catch {
    return [];
  }
}

function formatReviewedAt(value: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('en-NZ', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export const FlashingDrawingsPage: React.FC<Props> = ({ activeMemberName, embedded = false }) => {
  const profiles = useMemo<FlashingProfile[]>(() => {
    const byId = new Map<string, FlashingProfile>();
    DEFAULT_ARCHITECTURAL_PROFILES.forEach((profile) => byId.set(profile.id, profile));
    // Future supplier profiles saved in the flashing library get a drawing too.
    readStoredLibrary().forEach((profile) => {
      if (profile?.id && profile.segments?.length && !byId.has(profile.id)) {
        byId.set(profile.id, profile);
      }
    });
    return Array.from(byId.values());
  }, []);

  const [signOffs, setSignOffs] = useState<FlashingDrawingSignOffMap>(() =>
    loadFlashingDrawingSignOffs()
  );
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [tableAvailable, setTableAvailable] = useState<boolean>(true);
  const [localOnlyProfileIds, setLocalOnlyProfileIds] = useState<string[]>([]);
  const [signOffNotice, setSignOffNotice] = useState<string>('');
  const [savingProfileId, setSavingProfileId] = useState<string>('');
  const [loadingShared, setLoadingShared] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoadingShared(true);
    loadSharedFlashingDrawingSignOffs(supabase)
      .then((result) => {
        if (cancelled) return;
        setSignOffs(result.signOffs);
        setTableAvailable(result.tableAvailable);
        setLocalOnlyProfileIds(result.localOnlyProfileIds);
        setSignOffNotice('');
      })
      .catch(() => {
        if (cancelled) return;
        setTableAvailable(false);
        setSignOffNotice('Shared sign-offs could not be loaded. Showing the copy on this device.');
      })
      .finally(() => {
        if (!cancelled) setLoadingShared(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const reviews = useMemo(
    () =>
      profiles.map((profile) => ({
        profile,
        review: reviewFlashingDrawing(profile, signOffs)
      })),
    [profiles, signOffs]
  );

  const approvedCount = reviews.filter((item) => item.review.status === 'approved').length;
  const rejectedCount = reviews.filter((item) => item.review.status === 'rejected').length;
  const waitingCount = reviews.length - approvedCount;

  const decide = async (
    profile: FlashingProfile,
    status: 'approved' | 'rejected',
    currentComment: string
  ) => {
    const comment = (drafts[profile.id] ?? currentComment).trim();
    setSavingProfileId(profile.id);
    try {
      const result = await saveSharedFlashingDrawingDecision(supabase, profile, signOffs, {
        status,
        comment,
        reviewedBy: activeMemberName || 'Owner'
      });
      setSignOffs(result.signOffs);
      setTableAvailable(result.tableAvailable);
      setDrafts((prev) => ({ ...prev, [profile.id]: comment }));
      setLocalOnlyProfileIds((prev) => {
        if (result.savedToTable) return prev.filter((id) => id !== profile.id);
        return prev.includes(profile.id) ? prev : [...prev, profile.id];
      });
      setSignOffNotice(
        result.savedToTable
          ? ''
          : result.error ||
              'This sign-off is only on this device. The shared sign-off table could not be written.'
      );
    } finally {
      setSavingProfileId('');
    }
  };

  return (
    <div
      className="space-y-4 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_summary]:min-h-11 max-lg:[&_summary]:min-w-11 max-lg:[&_textarea]:min-h-11 max-lg:[&_textarea]:min-w-11"
      data-testid="flashing-drawings-page"
    >
      <div className="rounded-lg border border-line bg-surface p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            {!embedded && (
              <div className="mb-1 inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
                <PenTool className="h-3.5 w-3.5" /> Flashing drawings
              </div>
            )}
            <h1 className="text-lg font-bold tracking-tight text-ink sm:text-xl">
              Flashing drawings
            </h1>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted">
              Review each maker detail drawing. Approve it to use it in the flashing schedule and
              PDF. Reject it to keep it out. A geometry change sends a drawing back to not
              reviewed.
            </p>
          </div>
          <div className="grid shrink-0 grid-cols-3 gap-2 text-center">
            <div className="rounded-lg border border-line bg-paper px-3 py-2">
              <div className="font-mono text-lg font-bold tabular-nums text-warning">
                {waitingCount}
              </div>
              <div className="text-xs font-semibold uppercase tracking-wide text-muted">
                Waiting
              </div>
            </div>
            <div className="rounded-lg border border-line bg-paper px-3 py-2">
              <div className="font-mono text-lg font-bold tabular-nums text-success">
                {approvedCount}
              </div>
              <div className="text-xs font-semibold uppercase tracking-wide text-muted">
                Approved
              </div>
            </div>
            <div className="rounded-lg border border-line bg-paper px-3 py-2">
              <div className="font-mono text-lg font-bold tabular-nums text-danger">
                {rejectedCount}
              </div>
              <div className="text-xs font-semibold uppercase tracking-wide text-muted">
                Rejected
              </div>
            </div>
          </div>
        </div>
        <p className="mt-3 rounded-lg border border-line bg-paper px-3 py-2 text-xs leading-relaxed text-muted">
          {profiles.length} drawings are read from the saved flashing presets and profile geometry.
          Every drawing is a clean vector profile section, to a stated scale, with millimetre
          dimensions. No images or photos.
        </p>
        {!tableAvailable && (
          <div
            className="mt-3 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-tint px-3 py-2 text-xs font-semibold leading-relaxed text-warning"
            data-testid="flashing-signoff-local-only"
          >
            <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Sign-off is only on this device. The shared sign-off table is not available yet.
              Approved drawings on this device still print here, but other devices will not see
              them until the table is ready.
            </span>
          </div>
        )}
        {tableAvailable && localOnlyProfileIds.length > 0 && (
          <div
            className="mt-3 rounded-lg border border-warning/30 bg-warning-tint px-3 py-2 text-xs font-semibold leading-relaxed text-warning"
            data-testid="flashing-signoff-local-records"
          >
            {localOnlyProfileIds.length} sign-off{localOnlyProfileIds.length === 1 ? ' is' : 's are'}{' '}
            only on this device. They were kept from the browser copy. Approve or reject again to
            share them with every device.
          </div>
        )}
        {signOffNotice && tableAvailable === false && (
          <p role="alert" className="mt-2 text-xs font-semibold text-warning">{signOffNotice}</p>
        )}
        {signOffNotice && tableAvailable === true && (
          <p role="alert" className="mt-2 text-xs font-semibold text-warning">{signOffNotice}</p>
        )}
      </div>

      {loadingShared && (
        <div role="status" className="rounded-lg border border-line bg-surface px-3 py-2 text-xs text-muted">
          Checking shared sign-offs…
        </div>
      )}
      {!loadingShared && reviews.length === 0 && (
        <EmptyState
          title="No flashing drawings yet"
          description="Add a profile in the flashing library, then come back here to approve its drawing."
        />
      )}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {reviews.map(({ profile, review }) => {
          const commentValue = drafts[profile.id] ?? review.comment;
          const status = review.status;
          const statusClass =
            status === 'approved'
              ? 'border-success/30 bg-success-tint text-success'
              : status === 'rejected'
              ? 'border-danger/30 bg-danger-tint text-danger'
              : 'border-line bg-raised text-muted';
          const StatusIcon =
            status === 'approved' ? CheckCircle2 : status === 'rejected' ? XCircle : ShieldAlert;
          return (
            <article
              key={profile.id}
              className="rounded-lg border border-line bg-surface p-3 sm:p-4"
              data-testid={`flashing-drawing-${profile.id}`}
            >
              <FlashingDrawingSvg profile={profile} />

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold ${statusClass}`}
                  data-testid={`flashing-drawing-status-${profile.id}`}
                >
                  <StatusIcon className="h-3.5 w-3.5" />
                  {status === 'not reviewed'
                    ? 'Not reviewed'
                    : status === 'approved'
                    ? 'Approved'
                    : 'Rejected'}
                </span>
                {review.reviewedBy && status !== 'not reviewed' && (
                  <span className="text-xs text-muted">
                    {review.status === 'approved' ? 'Approved' : 'Rejected'} by{' '}
                    <strong className="font-semibold text-ink-2">{review.reviewedBy}</strong>
                    {review.reviewedAt ? ` · ${formatReviewedAt(review.reviewedAt)}` : ''}
                  </span>
                )}
              </div>

              {review.geometryChanged && (
                <p
                  className="mt-2 flex items-start gap-1.5 rounded-lg border border-warning/30 bg-warning-tint px-2.5 py-2 text-xs font-semibold leading-relaxed text-warning"
                  data-testid={`flashing-drawing-geometry-changed-${profile.id}`}
                >
                  <RotateCcw className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  Geometry changed since the last sign-off. This drawing is back to not reviewed.
                  Approve it again to use the new shape.
                </p>
              )}

              {review.comment && (
                <p className="mt-2 rounded-lg border border-line bg-paper px-2.5 py-2 text-xs leading-relaxed text-ink-2">
                  <span className="font-semibold">Last comment:</span> {review.comment}
                </p>
              )}

              <label className="mt-3 block text-xs font-semibold text-ink-2">
                Comment
                <textarea
                  value={commentValue}
                  onChange={(event) =>
                    setDrafts((prev) => ({ ...prev, [profile.id]: event.target.value }))
                  }
                  rows={2}
                  placeholder="Add a note for the owner record (optional)"
                  className="mt-1 min-h-11 w-full resize-y rounded-lg border border-line bg-paper px-3 py-2 text-xs text-ink placeholder:text-muted focus:border-cobalt focus:outline-none"
                  data-testid={`flashing-drawing-comment-${profile.id}`}
                />
              </label>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="primary"
                  onClick={() => void decide(profile, 'approved', review.comment)}
                  disabled={savingProfileId === profile.id}
                  data-testid={`flashing-drawing-approve-${profile.id}`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Approve
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void decide(profile, 'rejected', review.comment)}
                  disabled={savingProfileId === profile.id}
                  className="border-danger/40 text-danger hover:bg-danger-tint"
                  data-testid={`flashing-drawing-reject-${profile.id}`}
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Reject
                </Button>
                <span className="ml-auto text-xs text-muted">
                  Signed as {activeMemberName || 'Owner'}
                </span>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};
