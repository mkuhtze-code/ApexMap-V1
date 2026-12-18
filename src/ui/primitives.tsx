import React, { useEffect, useId, useRef } from 'react';
import { AlertTriangle, ChevronDown, X } from 'lucide-react';
import { UI_ELEVATION, UI_FOCUS_RING, UI_STATUS, UiStatusTone } from './tokens';

/** Join class names and drop empty values. */
export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/* ------------------------------------------------------------------ */
/* Buttons                                                             */
/* ------------------------------------------------------------------ */

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'link';
export type ButtonSize = 'sm' | 'md' | 'lg';

const BUTTON_BASE =
  'inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'border border-transparent bg-cobalt text-white hover:bg-cobalt-hover',
  secondary: 'border border-line-strong bg-surface text-ink hover:bg-raised',
  ghost: 'border border-transparent bg-transparent text-ink-2 hover:bg-raised hover:text-ink',
  danger: 'border border-danger/40 bg-surface text-danger hover:bg-danger-tint',
  link: 'border border-transparent bg-transparent px-0 text-cobalt hover:underline'
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'h-11 rounded-md px-3 text-xs md:h-8 md:px-2.5',
  md: 'h-11 rounded-md px-3.5 text-sm md:h-9 md:px-3',
  lg: 'h-12 rounded-md px-4 text-sm'
};

export function buttonVariants({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  className
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
} = {}): string {
  const sizing = variant === 'link' ? 'h-auto text-sm' : BUTTON_SIZES[size];
  return cn(
    BUTTON_BASE,
    BUTTON_VARIANTS[variant],
    sizing,
    fullWidth && 'w-full',
    UI_FOCUS_RING,
    className
  );
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  className,
  type = 'button',
  ...rest
}) => (
  <button
    type={type}
    className={buttonVariants({ variant, size, fullWidth, className })}
    {...rest}
  />
);

export interface IconButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'title'> {
  label: string;
  size?: 'sm' | 'md';
}

export const IconButton: React.FC<IconButtonProps> = ({
  label,
  size = 'md',
  className,
  type = 'button',
  children,
  ...rest
}) => (
  <button
    type={type}
    aria-label={label}
    title={label}
    className={cn(
      'inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-2 transition-colors hover:bg-raised hover:text-ink disabled:pointer-events-none disabled:opacity-50',
      size === 'sm' ? 'h-11 w-11 md:h-8 md:w-8' : 'h-11 w-11 md:h-9 md:w-9',
      UI_FOCUS_RING,
      className
    )}
    {...rest}
  >
    {children}
  </button>
);

/* ------------------------------------------------------------------ */
/* Cards and page headers                                              */
/* ------------------------------------------------------------------ */

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  padded?: boolean;
}

export const Card: React.FC<CardProps> = ({ padded = true, className, ...rest }) => (
  <div
    className={cn(
      'rounded-lg border border-line bg-surface shadow-none',
      padded && 'p-3 md:p-4',
      className
    )}
    {...rest}
  />
);

export interface CardHeaderProps {
  title: React.ReactNode;
  meta?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

export const CardHeader: React.FC<CardHeaderProps> = ({ title, meta, action, className }) => (
  <div
    className={cn(
      'mb-3 flex items-start justify-between gap-3 border-b border-line pb-3',
      className
    )}
  >
    <div className="min-w-0">
      <h3 className="text-sm font-semibold leading-5 text-ink">{title}</h3>
      {meta ? <div className="mt-0.5 text-xs leading-4 text-muted">{meta}</div> : null}
    </div>
    {action ? <div className="shrink-0">{action}</div> : null}
  </div>
);

export interface PageHeaderProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  description,
  actions,
  className
}) => (
  <header
    className={cn(
      'flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between',
      className
    )}
  >
    <div className="min-w-0">
      <h1 className="text-[22px] font-bold leading-7 text-ink md:text-2xl md:leading-[30px]">
        {title}
      </h1>
      {description ? (
        <p className="mt-1 text-[13px] leading-[18px] text-muted">{description}</p>
      ) : null}
    </div>
    {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
  </header>
);

/* ------------------------------------------------------------------ */
/* Status chip                                                         */
/* ------------------------------------------------------------------ */

export interface StatusChipProps {
  tone?: UiStatusTone;
  children: React.ReactNode;
  showDot?: boolean;
  className?: string;
}

export const StatusChip: React.FC<StatusChipProps> = ({
  tone = 'neutral',
  children,
  showDot = true,
  className
}) => {
  const style = UI_STATUS[tone];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 text-[11px] font-semibold leading-[14px]',
        style.chip,
        className
      )}
    >
      {showDot ? (
        <span aria-hidden="true" className={cn('h-1.5 w-1.5 shrink-0 rounded-full', style.dot)} />
      ) : null}
      {children}
    </span>
  );
};

/* ------------------------------------------------------------------ */
/* Source stamp and check summary                                      */
/* ------------------------------------------------------------------ */

export interface SourceStampProps {
  children: React.ReactNode;
  className?: string;
  title?: string;
}

/** One calm line that says where the numbers came from and when. */
export const SourceStamp: React.FC<SourceStampProps> = ({
  children,
  className,
  title
}) => (
  <p className={cn('text-xs leading-4 text-muted', className)} title={title}>
    {children}
  </p>
);

export interface CheckSummaryItem {
  id: string;
  message: React.ReactNode;
  action?: React.ReactNode;
}

export interface CheckSummaryProps {
  title: string;
  description?: string;
  items: CheckSummaryItem[];
  tone?: 'danger' | 'warning';
  footer?: React.ReactNode;
  className?: string;
}

/** One blocker summary with a reason per item and an optional fix action. */
export const CheckSummary: React.FC<CheckSummaryProps> = ({
  title,
  description,
  items,
  tone = 'danger',
  footer,
  className
}) => {
  if (items.length === 0) return null;
  const toneClass =
    tone === 'warning'
      ? 'border-warning/30 bg-warning-tint'
      : 'border-danger/30 bg-danger-tint';
  const textTone = tone === 'warning' ? 'text-warning' : 'text-danger';
  return (
    <section
      role="status"
      aria-label={title}
      className={cn('rounded-lg border p-3 md:p-4', toneClass, className)}
    >
      <div className="flex items-start gap-2">
        <AlertTriangle aria-hidden="true" className={cn('mt-0.5 h-4 w-4 shrink-0', textTone)} />
        <div className="min-w-0">
          <h2 className={cn('text-sm font-semibold leading-5', textTone)}>{title}</h2>
          {description ? (
            <p className="mt-0.5 text-[13px] leading-[18px] text-ink-2">{description}</p>
          ) : null}
        </div>
      </div>
      <ul className="mt-2.5 space-y-2 border-t border-line/70 pt-2.5">
        {items.map((item) => (
          <li
            key={item.id}
            className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3"
          >
            <span className="min-w-0 text-[13px] leading-[18px] text-ink">{item.message}</span>
            {item.action ? <div className="shrink-0">{item.action}</div> : null}
          </li>
        ))}
      </ul>
      {footer ? <div className="mt-2.5">{footer}</div> : null}
    </section>
  );
};

/* ------------------------------------------------------------------ */
/* Action menu                                                         */
/* ------------------------------------------------------------------ */

export interface ActionMenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  hint?: string;
  onSelect: () => void;
  disabled?: boolean;
}

export interface ActionMenuProps {
  label: string;
  items: ActionMenuItem[];
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  menuLabel?: string;
  icon?: React.ReactNode;
}

/** One secondary button that opens a short list of related actions. */
export const ActionMenu: React.FC<ActionMenuProps> = ({
  label,
  items,
  variant = 'secondary',
  size = 'md',
  className,
  menuLabel,
  icon
}) => {
  const [open, setOpen] = React.useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('touchstart', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('touchstart', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={cn('relative inline-block', className)}>
      <Button
        variant={variant}
        size={size}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={className ? 'w-full' : undefined}
      >
        {icon}
        <span>{label}</span>
        <ChevronDown aria-hidden="true" className="h-4 w-4" />
      </Button>
      {open ? (
        <div
          role="menu"
          aria-label={menuLabel || label}
          className={cn(
            'absolute right-0 z-30 mt-1 w-60 max-w-[calc(100vw-24px)] rounded-lg border border-line bg-surface py-1 text-left',
            UI_ELEVATION.overlay
          )}
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
              className={cn(
                'flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 px-3 text-left text-sm text-ink hover:bg-raised focus-visible:bg-raised focus-visible:outline-none md:min-h-9',
                item.disabled && 'pointer-events-none opacity-50'
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                {item.icon ? (
                  <span aria-hidden="true" className="shrink-0 text-ink-2">
                    {item.icon}
                  </span>
                ) : null}
                <span className="truncate">{item.label}</span>
              </span>
              {item.hint ? (
                <span className="shrink-0 font-mono text-xs text-muted">{item.hint}</span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Forms                                                               */
/* ------------------------------------------------------------------ */

const INPUT_CLASS =
  'flex h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-sm leading-5 text-ink placeholder:text-muted transition-colors focus:border-cobalt focus:outline-none focus:ring-2 focus:ring-brand/30 disabled:cursor-not-allowed disabled:bg-sunken disabled:text-muted md:h-10';

const INVALID_CLASS = 'border-danger focus:border-danger focus:ring-danger/20';

export interface FieldProps {
  label: React.ReactNode;
  htmlFor?: string;
  hint?: React.ReactNode;
  error?: string;
  required?: boolean;
  labelAction?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

export const Field: React.FC<FieldProps> = ({
  label,
  htmlFor,
  hint,
  error,
  required = false,
  labelAction,
  className,
  children
}) => (
  <div className={cn('min-w-0', className)}>
    <div className="mb-1.5 flex items-center justify-between gap-2">
      <label htmlFor={htmlFor} className="text-xs font-semibold leading-4 text-ink-2">
        {label}
        {required ? (
          <span aria-hidden="true" className="ml-0.5 text-danger">
            *
          </span>
        ) : null}
      </label>
      {labelAction ? <div className="shrink-0">{labelAction}</div> : null}
    </div>
    {children}
    {error ? (
      <p role="alert" className="mt-1.5 text-xs leading-4 text-danger">
        {error}
      </p>
    ) : hint ? (
      <p className="mt-1.5 text-xs leading-4 text-muted">{hint}</p>
    ) : null}
  </div>
);

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, invalid, 'aria-invalid': ariaInvalid, ...rest },
  ref
) {
  return (
    <input
      ref={ref}
      {...rest}
      aria-invalid={invalid ? true : ariaInvalid}
      className={cn(INPUT_CLASS, invalid && INVALID_CLASS, className)}
    />
  );
});

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  invalid?: boolean;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { className, invalid, 'aria-invalid': ariaInvalid, children, ...rest },
  ref
) {
  return (
    <select
      ref={ref}
      {...rest}
      aria-invalid={invalid ? true : ariaInvalid}
      className={cn(INPUT_CLASS, 'cursor-pointer pr-8', invalid && INVALID_CLASS, className)}
    >
      {children}
    </select>
  );
});

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { className, invalid, 'aria-invalid': ariaInvalid, rows = 3, ...rest },
  ref
) {
  return (
    <textarea
      ref={ref}
      rows={rows}
      {...rest}
      aria-invalid={invalid ? true : ariaInvalid}
      className={cn(
        'min-h-[88px] w-full rounded-md border border-line-strong bg-surface px-3 py-2.5 text-sm leading-5 text-ink placeholder:text-muted transition-colors focus:border-cobalt focus:outline-none focus:ring-2 focus:ring-brand/30 disabled:cursor-not-allowed disabled:bg-sunken disabled:text-muted',
        invalid && INVALID_CLASS,
        className
      )}
    />
  );
});

/* ------------------------------------------------------------------ */
/* Tables                                                              */
/* ------------------------------------------------------------------ */

type CellAlign = 'left' | 'right' | 'center';

export const TableFrame: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  ...rest
}) => (
  <div
    className={cn('overflow-x-auto rounded-lg border border-line bg-surface', className)}
    {...rest}
  />
);

export const Table: React.FC<React.TableHTMLAttributes<HTMLTableElement>> = ({
  className,
  ...rest
}) => (
  <table
    className={cn('w-full border-collapse text-left text-[13px] leading-[18px]', className)}
    {...rest}
  />
);

export interface ThProps extends React.ThHTMLAttributes<HTMLTableCellElement> {
  align?: CellAlign;
}

export const Th: React.FC<ThProps> = ({ align = 'left', className, scope = 'col', ...rest }) => (
  <th
    scope={scope}
    className={cn(
      'sticky top-0 z-10 whitespace-nowrap border-b border-line bg-raised px-3 py-2 text-[11px] font-semibold uppercase leading-[14px] tracking-wide text-muted',
      align === 'right' && 'text-right',
      align === 'center' && 'text-center',
      className
    )}
    {...rest}
  />
);

export interface TdProps extends React.TdHTMLAttributes<HTMLTableCellElement> {
  align?: CellAlign;
}

export const Td: React.FC<TdProps> = ({ align = 'left', className, ...rest }) => (
  <td
    className={cn(
      'border-b border-line px-3 py-2.5 align-middle text-[13px] leading-[18px] text-ink last:border-b-0',
      align === 'right' && 'text-right font-mono tabular-nums',
      align === 'center' && 'text-center',
      className
    )}
    {...rest}
  />
);

/* ------------------------------------------------------------------ */
/* Empty state                                                         */
/* ------------------------------------------------------------------ */

export interface EmptyStateProps {
  title: string;
  description?: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  description,
  action,
  icon,
  className
}) => (
  <div
    className={cn(
      'flex flex-col items-center justify-center rounded-lg border border-dashed border-line-strong bg-surface px-4 py-8 text-center',
      className
    )}
  >
    {icon ? (
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-sunken text-muted">
        {icon}
      </div>
    ) : null}
    <h3 className="text-sm font-semibold leading-5 text-ink">{title}</h3>
    {description ? (
      <p className="mt-1 max-w-sm text-[13px] leading-[18px] text-muted">{description}</p>
    ) : null}
    {action ? <div className="mt-4">{action}</div> : null}
  </div>
);

/* ------------------------------------------------------------------ */
/* Modal and bottom sheet                                              */
/* ------------------------------------------------------------------ */

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  children: React.ReactNode;
}

const MODAL_SIZES: Record<NonNullable<ModalProps['size']>, string> = {
  sm: 'md:max-w-sm',
  md: 'md:max-w-lg',
  lg: 'md:max-w-2xl'
};

export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  title,
  description,
  icon,
  size = 'md',
  className,
  children
}) => {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center md:items-center md:p-4">
      <div
        aria-hidden="true"
        className={cn('absolute inset-0', UI_ELEVATION.scrim)}
        onClick={onClose}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        className={cn(
          'relative z-10 flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-xl border border-line bg-surface text-ink outline-none md:max-h-[85dvh] md:rounded-xl',
          UI_ELEVATION.overlay,
          MODAL_SIZES[size],
          className
        )}
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
          <div className="flex min-w-0 items-start gap-2.5">
            {icon ? <span className="mt-0.5 shrink-0">{icon}</span> : null}
            <div className="min-w-0">
              <h2 id={titleId} className="text-sm font-semibold leading-5 text-ink">
                {title}
              </h2>
              {description ? (
                <p id={descriptionId} className="mt-0.5 text-xs leading-4 text-muted">
                  {description}
                </p>
              ) : null}
            </div>
          </div>
          <IconButton label="Close" size="sm" onClick={onClose} className="-mr-1.5 -mt-0.5">
            <X aria-hidden="true" className="h-4 w-4" />
          </IconButton>
        </div>
        <div className="min-h-0 overflow-y-auto px-4 py-4 pb-[max(16px,env(safe-area-inset-bottom))] md:pb-4">
          {children}
        </div>
      </div>
    </div>
  );
};

export const ModalFooter: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  ...rest
}) => (
  <div
    className={cn(
      'mt-4 flex flex-col-reverse gap-2 border-t border-line pt-3 sm:flex-row sm:justify-end',
      className
    )}
    {...rest}
  />
);

export interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  description?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

export const BottomSheet: React.FC<BottomSheetProps> = ({
  open,
  onClose,
  title,
  description,
  className,
  children
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <div
        aria-hidden="true"
        className={cn('absolute inset-0', UI_ELEVATION.scrim)}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : 'More options'}
        className={cn(
          'relative z-10 max-h-[85dvh] w-full overflow-y-auto overscroll-contain rounded-t-xl border-t border-line bg-surface px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-3 text-ink',
          UI_ELEVATION.overlay,
          className
        )}
      >
        <div aria-hidden="true" className="mx-auto mb-3 h-1 w-10 rounded-full bg-line-strong" />
        {title ? (
          <div className="mb-3 flex items-start justify-between gap-3 border-b border-line pb-3">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold leading-5 text-ink">{title}</h2>
              {description ? (
                <p className="mt-0.5 text-xs leading-4 text-muted">{description}</p>
              ) : null}
            </div>
            <IconButton label="Close menu" size="sm" onClick={onClose} className="-mr-1.5 -mt-0.5">
              <X aria-hidden="true" className="h-4 w-4" />
            </IconButton>
          </div>
        ) : null}
        <div className="space-y-4">{children}</div>
      </div>
    </div>
  );
};
