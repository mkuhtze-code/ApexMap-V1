import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button, Card, Skeleton } from './primitives';

/**
 * Shared loading and error states for staff screens. The skeleton keeps the
 * same page frame and row rhythm as the loaded screen so nothing jumps.
 */
export const ScreenSkeleton: React.FC<{
  label?: string;
  rows?: number;
  withHeader?: boolean;
  className?: string;
}> = ({ label = 'Loading screen', rows = 4, withHeader = true, className }) => (
  <div className={className ?? 'app-page'} role="status" aria-live="polite" aria-label={label}>
    {withHeader ? (
      <div className="mb-5 flex items-start justify-between gap-3">
        <div className="space-y-2">
          <Skeleton className="h-7 w-36" />
          <Skeleton className="h-4 w-64 max-w-[70vw]" />
        </div>
        <Skeleton className="h-10 w-24" />
      </div>
    ) : null}
    <div className="space-y-3">
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-11 w-full sm:max-w-sm" />
    </div>
    <div className="mt-5 space-y-3">
      {Array.from({ length: rows }).map((_, index) => (
        <Card key={index} className="flex items-center gap-3">
          <Skeleton className="h-10 w-10 shrink-0" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3 w-1/2" />
          </div>
          <Skeleton className="hidden h-8 w-20 shrink-0 sm:block" />
        </Card>
      ))}
    </div>
  </div>
);

export const ScreenErrorState: React.FC<{
  title?: string;
  message?: string;
  onRetry: () => void;
  className?: string;
}> = ({
  title = 'This screen could not load',
  message = 'Try again. Your saved data is safe.',
  onRetry,
  className
}) => (
  <div className={className ?? 'app-page'}>
    <div
      role="alert"
      className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4 text-sm text-ink sm:flex-row sm:items-center sm:justify-between"
    >
      <span className="flex min-w-0 items-start gap-2">
        <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
        <span className="min-w-0">
          <span className="block font-semibold">{title}</span>
          <span className="mt-0.5 block text-xs text-muted">{message}</span>
        </span>
      </span>
      <Button variant="secondary" size="sm" onClick={onRetry} className="shrink-0">
        <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
        <span>Retry</span>
      </Button>
    </div>
  </div>
);

interface BoundaryProps {
  children: React.ReactNode;
  label?: string;
}

interface BoundaryState {
  hasError: boolean;
}

/** Catches a screen render failure and offers a plain retry. */
export class ScreenBoundary extends React.Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { hasError: false };

  static getDerivedStateFromError(): BoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error): void {
    console.error('Screen failed to render', this.props.label || '', error);
  }

  retry = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (this.state.hasError) {
      return (
        <ScreenErrorState
          title={`${this.props.label || 'This screen'} could not load`}
          onRetry={this.retry}
        />
      );
    }
    return this.props.children;
  }
}
