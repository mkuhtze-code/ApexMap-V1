import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Search,
  X
} from 'lucide-react';
import { UI_ELEVATION, UI_FOCUS_RING, UI_STATUS, UiStatusTone } from './tokens';

/** Join class names and drop empty values. */
export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

const CONTROL_FOCUS =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt focus-visible:ring-offset-2 focus-visible:ring-offset-paper';

/* ------------------------------------------------------------------ */
/* Buttons                                                             */
/* ------------------------------------------------------------------ */

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'link';
export type ButtonSize = 'sm' | 'md' | 'lg';

const BUTTON_BASE =
  'inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap font-semibold transition-colors active:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-busy:cursor-wait';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'border border-transparent bg-cobalt text-white hover:bg-cobalt-hover',
  secondary: 'border border-line-strong bg-surface text-ink hover:bg-raised active:bg-sunken',
  ghost: 'border border-transparent bg-transparent text-ink-2 hover:bg-raised hover:text-ink active:bg-sunken',
  danger: 'border border-danger/40 bg-surface text-danger hover:bg-danger-tint active:bg-danger-tint',
  link: 'border border-transparent bg-transparent px-0 text-cobalt hover:underline'
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'min-h-11 rounded-md px-3 text-xs md:min-h-8 md:px-2.5',
  md: 'min-h-11 rounded-md px-3.5 text-sm md:min-h-9 md:px-3',
  lg: 'min-h-12 rounded-md px-4 text-sm'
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
  const sizing = variant === 'link' ? 'min-h-11 text-sm md:min-h-0' : BUTTON_SIZES[size];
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
  loading?: boolean;
  loadingLabel?: string;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'primary',
    size = 'md',
    fullWidth = false,
    loading = false,
    loadingLabel,
    className,
    type = 'button',
    disabled,
    children,
    ...rest
  },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonVariants({ variant, size, fullWidth, className })}
      {...rest}
    >
      {loading ? (
        <Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 animate-spin" />
      ) : null}
      {loading && loadingLabel ? loadingLabel : children}
    </button>
  );
});

export interface IconButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'title'> {
  label: string;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'ghost' | 'secondary';
  loading?: boolean;
}

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  {
    label,
    size = 'md',
    variant = 'ghost',
    loading = false,
    className,
    type = 'button',
    children,
    disabled,
    ...rest
  },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors active:bg-sunken disabled:pointer-events-none disabled:opacity-50',
        variant === 'secondary'
          ? 'border border-line-strong bg-surface text-ink hover:bg-raised'
          : 'text-ink-2 hover:bg-raised hover:text-ink',
        size === 'sm'
          ? 'h-11 w-11 md:h-8 md:w-8'
          : size === 'lg'
            ? 'h-12 w-12'
            : 'h-11 w-11 md:h-9 md:w-9',
        UI_FOCUS_RING,
        className
      )}
      {...rest}
    >
      {loading ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : children}
    </button>
  );
});

/* ------------------------------------------------------------------ */
/* Cards, panels and page headers                                      */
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

export interface PanelProps extends React.HTMLAttributes<HTMLDivElement> {
  padded?: boolean;
}

/** A slightly larger group than a Card. Same light surface, same hairline. */
export const Panel: React.FC<PanelProps> = ({ padded = true, className, ...rest }) => (
  <section
    className={cn(
      'rounded-xl border border-line bg-surface shadow-none',
      padded && 'p-4 md:p-5',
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
      'flex flex-wrap items-start justify-between gap-x-3 gap-y-2',
      className
    )}
  >
    <div className="min-w-0 flex-1 basis-40">
      <h1 className="text-[22px] font-bold leading-7 text-ink md:text-2xl md:leading-[30px]">
        {title}
      </h1>
      {description ? (
        <p className="mt-1 text-[13px] leading-[18px] text-muted">{description}</p>
      ) : null}
    </div>
    {actions ? (
      <div className="flex min-w-0 max-w-full shrink-0 flex-wrap items-center justify-end gap-2">
        {actions}
      </div>
    ) : null}
  </header>
);

/* ------------------------------------------------------------------ */
/* Status, chips, badges and pills                                     */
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

const TONE_TEXT: Record<UiStatusTone, string> = {
  neutral: 'text-ink-2',
  blocked: 'text-danger',
  due: 'text-warning',
  done: 'text-success',
  info: 'text-cobalt'
};

const TONE_ACTIVE: Record<UiStatusTone, string> = {
  neutral: 'border-line-strong bg-sunken text-ink',
  blocked: 'border-danger/40 bg-danger-tint text-danger',
  due: 'border-warning/40 bg-warning-tint text-warning',
  done: 'border-success/40 bg-success-tint text-success',
  info: 'border-cobalt bg-cobalt-tint text-cobalt'
};

export interface ChipProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  tone?: UiStatusTone;
  selected?: boolean;
  icon?: React.ReactNode;
  children: React.ReactNode;
}

/** Compact filter/status chip. Interactive chips keep a 44px phone target. */
export const Chip: React.FC<ChipProps> = ({
  tone = 'neutral',
  selected = false,
  icon,
  className,
  children,
  onClick,
  type = 'button',
  ...rest
}) => {
  const classes = cn(
    'inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors md:min-h-8 md:min-w-0',
    selected
      ? TONE_ACTIVE[tone]
      : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:bg-raised hover:text-ink',
    onClick && UI_FOCUS_RING,
    className
  );
  if (onClick) {
    return (
      <button type={type} onClick={onClick} aria-pressed={selected} className={classes} {...rest}>
        {icon}
        {children}
      </button>
    );
  }
  return (
    <span className={classes}>
      {icon}
      {children}
    </span>
  );
};

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: UiStatusTone;
}

export const Badge: React.FC<BadgeProps> = ({ tone = 'neutral', className, children, ...rest }) => (
  <span
    className={cn(
      'inline-flex min-h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold leading-[14px] tabular-nums',
      UI_STATUS[tone].chip,
      className
    )}
    {...rest}
  >
    {children}
  </span>
);

export interface PillProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: UiStatusTone;
  showDot?: boolean;
}

export const Pill: React.FC<PillProps> = ({
  tone = 'neutral',
  showDot = false,
  className,
  children,
  ...rest
}) => (
  <span
    className={cn(
      'inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-xs font-semibold leading-4',
      TONE_TEXT[tone],
      className
    )}
    {...rest}
  >
    {showDot ? (
      <span aria-hidden="true" className={cn('h-1.5 w-1.5 rounded-full', UI_STATUS[tone].dot)} />
    ) : null}
    {children}
  </span>
);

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
/* Tooltip                                                             */
/* ------------------------------------------------------------------ */

export interface TooltipProps {
  content: React.ReactNode;
  children: React.ReactNode;
  side?: 'top' | 'bottom';
  className?: string;
}

/** Quiet hover/focus hint. Not a substitute for a visible label on phone. */
export const Tooltip: React.FC<TooltipProps> = ({
  content,
  children,
  side = 'top',
  className
}) => {
  const id = useId();
  return (
    <span
      className={cn('ui-tooltip group relative inline-flex', className)}
      tabIndex={0}
      aria-describedby={id}
    >
      {children}
      <span
        id={id}
        role="tooltip"
        className={cn(
          'ui-tooltip__bubble pointer-events-none absolute left-1/2 z-50 w-max max-w-[220px] -translate-x-1/2 rounded-md border border-line bg-ink px-2 py-1 text-xs font-medium leading-4 text-white opacity-0 shadow-none transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100',
          side === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
        )}
      >
        {content}
      </span>
    </span>
  );
};

/* ------------------------------------------------------------------ */
/* Action menu (portal, fixed, collision-safe at 360px)                */
/* ------------------------------------------------------------------ */

export interface ActionMenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  hint?: string;
  badge?: number;
  divider?: boolean;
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
  header?: React.ReactNode;
  triggerClassName?: string;
  showChevron?: boolean;
  iconOnly?: boolean;
  align?: 'start' | 'end';
  menuWidth?: number;
}

/** One secondary button that opens a short list of related actions. */
export const ActionMenu: React.FC<ActionMenuProps> = ({
  label,
  items,
  variant = 'secondary',
  size = 'md',
  className,
  menuLabel,
  icon,
  header,
  triggerClassName,
  showChevron = true,
  iconOnly = false,
  align = 'end',
  menuWidth = 240
}) => {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [position, setPosition] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const focusTrigger = useCallback((restore: boolean) => {
    if (restore) triggerRef.current?.focus();
  }, []);

  const close = useCallback(
    (restoreFocus = true) => {
      setOpen(false);
      setActiveIndex(-1);
      if (restoreFocus) requestAnimationFrame(() => focusTrigger(true));
    },
    [focusTrigger]
  );

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const gap = 4;
    const margin = 8;
    const width = Math.min(menuWidth, window.innerWidth - margin * 2);
    const preferredLeft = align === 'start' ? rect.left : rect.right - width;
    const left = Math.max(margin, Math.min(preferredLeft, window.innerWidth - margin - width));
    const below = Math.max(0, window.innerHeight - rect.bottom - margin - gap);
    const above = Math.max(0, rect.top - margin - gap);
    const placeAbove = below < 180 && above > below;
    let maxHeight: number;
    let top: number;
    if (placeAbove) {
      maxHeight = Math.min(360, Math.max(80, above));
      top = Math.max(margin, rect.top - gap - maxHeight);
      if (top === margin) maxHeight = Math.max(60, rect.top - gap - margin);
    } else {
      top = rect.bottom + gap;
      const spaceToEdge = Math.max(60, window.innerHeight - top - margin);
      maxHeight = Math.min(360, Math.max(80, Math.min(below || spaceToEdge, spaceToEdge)));
    }
    setPosition({ top, left, width, maxHeight });
  }, [align, menuWidth]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const onReflow = () => updatePosition();
    window.addEventListener('resize', onReflow);
    window.addEventListener('scroll', onReflow, true);
    return () => {
      window.removeEventListener('resize', onReflow);
      window.removeEventListener('scroll', onReflow, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      close(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close(true);
      }
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('touchstart', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('touchstart', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close]);

  useEffect(() => {
    if (!open) return;
    const menu = menuRef.current;
    if (!menu) return;
    const buttons = Array.from(
      menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])')
    );
    const target = buttons[activeIndex] ?? buttons[0];
    if (target) target.focus();
    else menu.focus();
  }, [open, activeIndex, position]);

  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const menu = menuRef.current;
    if (!menu) return;
    const buttons = Array.from(
      menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])')
    );
    if (buttons.length === 0) return;
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((current + 1) % buttons.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((current - 1 + buttons.length) % buttons.length);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(buttons.length - 1);
    } else if (event.key === 'Tab') {
      close(false);
    }
  };

  const trigger = iconOnly ? (
    <IconButton
      ref={triggerRef}
      label={label}
      size="sm"
      variant="ghost"
      onClick={() => setOpen((value) => !value)}
      aria-haspopup="menu"
      aria-expanded={open}
      aria-controls={open ? menuId : undefined}
      className={triggerClassName}
    >
      {icon}
    </IconButton>
  ) : (
    <Button
      ref={triggerRef}
      variant={variant}
      size={size}
      aria-haspopup="menu"
      aria-expanded={open}
      aria-controls={open ? menuId : undefined}
      onClick={() => setOpen((value) => !value)}
      className={cn(className, triggerClassName)}
    >
      {icon}
      <span>{label}</span>
      {showChevron ? <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0" /> : null}
    </Button>
  );

  return (
    <>
      {trigger}
      {open
        ? createPortal(
            <div
              ref={menuRef}
              id={menuId}
              role="menu"
              aria-label={menuLabel || label}
              tabIndex={-1}
              onKeyDown={onMenuKeyDown}
              style={{
                position: 'fixed',
                top: position?.top ?? 0,
                left: position?.left ?? 8,
                width: position?.width ?? menuWidth,
                maxHeight: position?.maxHeight ?? 320,
                visibility: position ? 'visible' : 'hidden'
              }}
              className={cn(
                'z-50 overflow-y-auto overscroll-contain rounded-lg border border-line bg-surface py-1 text-left outline-none',
                UI_ELEVATION.overlay
              )}
            >
              {header ? (
                <div className="border-b border-line px-3 py-2 text-xs text-muted">{header}</div>
              ) : null}
              {items.map((item, index) => (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  tabIndex={-1}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => {
                    close(false);
                    item.onSelect();
                  }}
                  className={cn(
                    'flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 px-3 text-left text-sm text-ink transition-colors hover:bg-raised focus-visible:bg-raised focus-visible:outline-none md:min-h-9',
                    item.divider && 'mt-1 border-t border-line pt-1',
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
                  {item.badge ? (
                    <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-warning">
                      {item.badge}
                    </span>
                  ) : item.hint ? (
                    <span className="shrink-0 font-mono text-xs text-muted">{item.hint}</span>
                  ) : null}
                </button>
              ))}
            </div>,
            document.body
          )
        : null}
    </>
  );
};

/* ------------------------------------------------------------------ */
/* Tabs and segmented control                                          */
/* ------------------------------------------------------------------ */

export interface TabItem {
  id: string;
  label: React.ReactNode;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  disabled?: boolean;
}

export interface TabsProps {
  items: TabItem[];
  value: string;
  onChange: (id: string) => void;
  label: string;
  className?: string;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
}

export const Tabs: React.FC<TabsProps> = ({
  items,
  value,
  onChange,
  label,
  className,
  size = 'md',
  fullWidth = false
}) => {
  const baseId = useId();
  const move = (direction: 1 | -1) => {
    const enabled = items.filter((item) => !item.disabled);
    if (enabled.length === 0) return;
    const current = enabled.findIndex((item) => item.id === value);
    const next = enabled[(current + direction + enabled.length) % enabled.length];
    onChange(next.id);
  };
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn(
        'flex items-stretch gap-1 overflow-x-auto border-b border-line',
        fullWidth && 'w-full',
        className
      )}
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          move(1);
        } else if (event.key === 'ArrowLeft') {
          event.preventDefault();
          move(-1);
        }
      }}
    >
      {items.map((item) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            id={`${baseId}-${item.id}`}
            type="button"
            role="tab"
            aria-selected={active}
            aria-controls={`${baseId}-${item.id}-panel`}
            tabIndex={active ? 0 : -1}
            disabled={item.disabled}
            onClick={() => onChange(item.id)}
            className={cn(
              'relative inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap border-b-2 px-3 font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50',
              size === 'sm' ? 'min-h-11 text-xs md:min-h-8' : 'min-h-11 text-sm md:min-h-10',
              fullWidth && 'flex-1',
              active
                ? 'border-cobalt text-cobalt'
                : 'border-transparent text-ink-2 hover:border-line-strong hover:text-ink',
              UI_FOCUS_RING
            )}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.badge ? <Badge>{item.badge}</Badge> : null}
          </button>
        );
      })}
    </div>
  );
};

export interface SegmentedOption {
  id: string;
  label: React.ReactNode;
  icon?: React.ReactNode;
  disabled?: boolean;
}

export interface SegmentedControlProps {
  options: SegmentedOption[];
  value: string;
  onChange: (id: string) => void;
  label: string;
  className?: string;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
}

export const SegmentedControl: React.FC<SegmentedControlProps> = ({
  options,
  value,
  onChange,
  label,
  className,
  size = 'md',
  fullWidth = false
}) => (
  <div
    role="group"
    aria-label={label}
    className={cn(
      'inline-flex items-center gap-0.5 rounded-md border border-line bg-surface p-0.5',
      fullWidth && 'flex w-full',
      className
    )}
  >
    {options.map((option) => {
      const active = option.id === value;
      return (
        <button
          key={option.id}
          type="button"
          aria-pressed={active}
          disabled={option.disabled}
          onClick={() => onChange(option.id)}
          className={cn(
            'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded px-2.5 font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50',
                          'min-h-11 min-w-11 text-xs md:min-w-0',
              size === 'sm' ? 'md:min-h-7' : 'md:min-h-8',
            fullWidth && 'flex-1',
            active
              ? 'bg-cobalt-tint text-cobalt'
              : 'text-ink-2 hover:bg-raised hover:text-ink',
            UI_FOCUS_RING
          )}
        >
          {option.icon}
          <span className="truncate">{option.label}</span>
        </button>
      );
    })}
  </div>
);

/* ------------------------------------------------------------------ */
/* Forms                                                               */
/* ------------------------------------------------------------------ */

const INPUT_CLASS =
  'flex min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-sm leading-5 text-ink placeholder:text-muted transition-colors hover:border-ink-2/50 focus:border-cobalt focus:outline-none focus:ring-2 focus:ring-cobalt/30 disabled:cursor-not-allowed disabled:bg-sunken disabled:text-muted read-only:bg-raised md:min-h-10';

const INVALID_CLASS = 'border-danger focus:border-danger focus:ring-danger/20';

export interface FieldProps {
  label: React.ReactNode;
  htmlFor?: string;
  hint?: React.ReactNode;
  error?: string;
  required?: boolean;
  optional?: boolean;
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
  optional = false,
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
        {optional ? <span className="ml-1 font-normal text-muted">(optional)</span> : null}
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

export interface SearchInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> {
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  className?: string;
  inputClassName?: string;
}

/** Shared search field with a 44px phone clear button. */
export const SearchInput = React.forwardRef<HTMLInputElement, SearchInputProps>(
  function SearchInput(
    { value, onChange, ariaLabel, className, inputClassName, placeholder, ...rest },
    ref
  ) {
    return (
      <div className={cn('relative min-w-0', className)}>
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
        />
        <Input
          ref={ref}
          type="search"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-label={ariaLabel}
          placeholder={placeholder}
          className={cn(
            'pl-9 pr-11 text-sm [&::-webkit-search-cancel-button]:hidden',
            inputClassName
          )}
          {...rest}
        />
        {value ? (
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label="Clear search"
            title="Clear search"
            className="absolute right-0 top-0 inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-md text-muted transition-colors hover:bg-raised hover:text-ink active:bg-sunken md:h-10 md:w-10"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        ) : null}
      </div>
    );
  }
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
        'min-h-[88px] w-full rounded-md border border-line-strong bg-surface px-3 py-2.5 text-sm leading-5 text-ink placeholder:text-muted transition-colors hover:border-ink-2/50 focus:border-cobalt focus:outline-none focus:ring-2 focus:ring-cobalt/30 disabled:cursor-not-allowed disabled:bg-sunken disabled:text-muted read-only:bg-raised',
        invalid && INVALID_CLASS,
        className
      )}
    />
  );
});

export interface CheckboxProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: React.ReactNode;
  description?: React.ReactNode;
  invalid?: boolean;
}

export const Checkbox = React.forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { label, description, className, id, invalid, disabled, ...rest },
  ref
) {
  const autoId = useId();
  const inputId = id || autoId;
  const box = (
    <span className="relative flex min-h-11 min-w-11 shrink-0 items-center justify-center md:min-h-0 md:min-w-0">
      <input
        ref={ref}
        id={inputId}
        type="checkbox"
        disabled={disabled}
        aria-invalid={invalid || undefined}
        className="peer sr-only"
        {...rest}
      />
      <span
        aria-hidden="true"
        className={cn(
          'flex h-5 w-5 items-center justify-center rounded border border-line-strong bg-surface text-white transition-colors [&>svg]:hidden peer-checked:border-cobalt peer-checked:bg-cobalt peer-checked:[&>svg]:block peer-focus-visible:ring-2 peer-focus-visible:ring-cobalt peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-paper peer-disabled:opacity-50',
          invalid && 'border-danger'
        )}
      >
        <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
      </span>
    </span>
  );
  if (!label && !description) {
    return <span className={cn('inline-flex', className)}>{box}</span>;
  }
  return (
    <label
      htmlFor={inputId}
      className={cn(
        'flex min-h-11 cursor-pointer items-start gap-2.5 py-1 text-sm text-ink',
        disabled && 'cursor-not-allowed opacity-60',
        className
      )}
    >
      {box}
      <span className="min-w-0 pt-2.5 md:pt-0.5">
        {label ? <span className="block font-medium leading-5">{label}</span> : null}
        {description ? <span className="mt-0.5 block text-xs leading-4 text-muted">{description}</span> : null}
      </span>
    </label>
  );
});

export interface SwitchProps {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  label?: React.ReactNode;
  description?: React.ReactNode;
  disabled?: boolean;
  id?: string;
  className?: string;
  'aria-label'?: string;
}

export const Switch: React.FC<SwitchProps> = ({
  checked,
  defaultChecked = false,
  onCheckedChange,
  label,
  description,
  disabled = false,
  id,
  className,
  'aria-label': ariaLabel
}) => {
  const [internal, setInternal] = useState(defaultChecked);
  const isControlled = checked !== undefined;
  const value = isControlled ? Boolean(checked) : internal;
  const toggle = () => {
    if (disabled) return;
    const next = !value;
    if (!isControlled) setInternal(next);
    onCheckedChange?.(next);
  };
  const control = (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={value}
      aria-label={label ? undefined : ariaLabel}
      disabled={disabled}
      onClick={toggle}
      className={cn(
        'inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-start rounded-md disabled:cursor-not-allowed disabled:opacity-50 md:min-h-0 md:min-w-0 md:py-1',
        UI_FOCUS_RING
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'relative flex h-6 w-10 items-center rounded-full border transition-colors',
          value ? 'border-cobalt bg-cobalt' : 'border-line-strong bg-sunken'
        )}
      >
        <span
          className={cn(
            'absolute left-0.5 h-5 w-5 rounded-full bg-surface shadow-none transition-transform',
            value && 'translate-x-4'
          )}
        />
      </span>
    </button>
  );
  if (!label && !description) return <span className={className}>{control}</span>;
  return (
    <div className={cn('flex items-start gap-2.5', className)}>
      {control}
      <div className="min-w-0 pt-2.5 md:pt-0.5">
        {label ? (
          <label htmlFor={id} className="block cursor-pointer text-sm font-medium leading-5 text-ink">
            {label}
          </label>
        ) : null}
        {description ? <p className="mt-0.5 text-xs leading-4 text-muted">{description}</p> : null}
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Tables and list rows                                                */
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

export interface TableRowProps extends React.HTMLAttributes<HTMLTableRowElement> {
  selected?: boolean;
}

export const TableRow: React.FC<TableRowProps> = ({
  selected = false,
  className,
  ...rest
}) => (
  <tr
    aria-selected={selected || undefined}
    className={cn(
      'transition-colors hover:bg-raised',
      selected && 'bg-cobalt-tint hover:bg-cobalt-tint',
      className
    )}
    {...rest}
  />
);

export interface ListRowProps extends React.HTMLAttributes<HTMLDivElement> {
  selected?: boolean;
  disabled?: boolean;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
}

/** One tappable list row. Keeps a 44px minimum target on phone. */
export const ListRow: React.FC<ListRowProps> = ({
  selected = false,
  disabled = false,
  leading,
  trailing,
  className,
  children,
  onClick,
  onKeyDown,
  ...rest
}) => {
  const interactive = Boolean(onClick);
  return (
    <div
      role={interactive ? 'button' : undefined}
      tabIndex={interactive && !disabled ? 0 : undefined}
      aria-disabled={disabled || undefined}
      aria-pressed={interactive ? selected : undefined}
      onClick={disabled ? undefined : onClick}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (interactive && !disabled && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault();
          onClick?.(event as unknown as React.MouseEvent<HTMLDivElement>);
        }
      }}
      className={cn(
        'flex min-h-11 w-full items-center gap-3 rounded-md border border-transparent px-3 py-2 text-left text-sm text-ink transition-colors hover:bg-raised active:bg-sunken md:min-h-10',
        selected && 'border-line bg-cobalt-tint hover:bg-cobalt-tint',
        interactive && 'cursor-pointer',
        interactive && !disabled && UI_FOCUS_RING,
        disabled && 'pointer-events-none opacity-50',
        className
      )}
      {...rest}
    >
      {leading ? <span className="shrink-0">{leading}</span> : null}
      <span className="min-w-0 flex-1">{children}</span>
      {trailing ? <span className="shrink-0">{trailing}</span> : null}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Pagination                                                          */
/* ------------------------------------------------------------------ */

export interface PaginationProps {
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
  className?: string;
  label?: string;
}

export const Pagination: React.FC<PaginationProps> = ({
  page,
  pageCount,
  onPageChange,
  className,
  label = 'Pagination'
}) => {
  if (pageCount <= 1) return null;
  const current = Math.min(Math.max(page, 1), pageCount);
  const windowPages = new Set<number>([1, pageCount, current]);
  if (current > 1) windowPages.add(current - 1);
  if (current < pageCount) windowPages.add(current + 1);
  const pages = Array.from(windowPages).sort((a, b) => a - b);
  const items: Array<number | 'gap'> = [];
  pages.forEach((value, index) => {
    if (index > 0 && value - pages[index - 1] > 1) items.push('gap');
    items.push(value);
  });
  return (
    <nav aria-label={label} className={cn('flex flex-wrap items-center justify-center gap-1', className)}>
      <IconButton
        label="Previous page"
        size="sm"
        variant="secondary"
        disabled={current <= 1}
        onClick={() => onPageChange(current - 1)}
      >
        <ChevronLeft aria-hidden="true" className="h-4 w-4" />
      </IconButton>
      <div className="flex items-center gap-1">
        {items.map((item, index) =>
          item === 'gap' ? (
            <span key={`gap-${index}`} aria-hidden="true" className="px-1 text-xs text-muted">
              …
            </span>
          ) : (
            <button
              key={item}
              type="button"
              aria-label={`Page ${item}`}
              aria-current={item === current ? 'page' : undefined}
              onClick={() => onPageChange(item)}
              className={cn(
                'inline-flex h-11 min-w-11 cursor-pointer items-center justify-center rounded-md border px-2 text-sm font-semibold tabular-nums transition-colors md:h-9 md:min-w-9',
                item === current
                  ? 'border-cobalt bg-cobalt-tint text-cobalt'
                  : 'border-line bg-surface text-ink-2 hover:bg-raised hover:text-ink',
                UI_FOCUS_RING
              )}
            >
              {item}
            </button>
          )
        )}
      </div>
      <IconButton
        label="Next page"
        size="sm"
        variant="secondary"
        disabled={current >= pageCount}
        onClick={() => onPageChange(current + 1)}
      >
        <ChevronRight aria-hidden="true" className="h-4 w-4" />
      </IconButton>
    </nav>
  );
};

/* ------------------------------------------------------------------ */
/* Empty state and skeleton                                            */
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

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  label?: string;
}

export const Skeleton: React.FC<SkeletonProps> = ({ className, label, ...rest }) => (
  <div
    role={label ? 'status' : undefined}
    aria-label={label}
    aria-hidden={label ? undefined : true}
    className={cn('animate-pulse rounded-md bg-sunken', className)}
    {...rest}
  />
);

/* ------------------------------------------------------------------ */
/* Dialogs: shared focus trap, scroll lock, Escape and focus return    */
/* ------------------------------------------------------------------ */

let openDialogCount = 0;
let previousBodyOverflow = '';

function lockBodyScroll(): void {
  if (openDialogCount === 0) {
    previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  openDialogCount += 1;
}

function unlockBodyScroll(): void {
  openDialogCount = Math.max(0, openDialogCount - 1);
  if (openDialogCount === 0) {
    document.body.style.overflow = previousBodyOverflow;
  }
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])'
].join(',');

function getFocusable(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((el) => {
    if (el.hasAttribute('aria-hidden')) return false;
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  });
}

function useDialogBehavior(
  open: boolean,
  onClose: () => void,
  panelRef: React.RefObject<HTMLDivElement | null>,
  onBackdropClick = true
) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const focusables = getFocusable(panel);
    const initialTarget = focusables[0] ?? panel;
    // Let the portal paint before moving focus.
    const focusTimer = window.setTimeout(() => initialTarget?.focus(), 0);

    lockBodyScroll();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = getFocusable(panelRef.current);
      if (items.length === 0) {
        event.preventDefault();
        panelRef.current?.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (event.shiftKey) {
        if (active === first || !panelRef.current?.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !panelRef.current?.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    const onPopState = () => {
      onCloseRef.current();
    };

    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('popstate', onPopState);

    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('popstate', onPopState);
      unlockBodyScroll();
      if (previouslyFocused && document.contains(previouslyFocused)) {
        previouslyFocused.focus();
      }
    };
  }, [open, panelRef, onBackdropClick]);
}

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
  useDialogBehavior(open, onClose, panelRef);

  if (!open) return null;

  return createPortal(
    <div className="ui-overlay-root flex items-end justify-center md:items-center md:p-4">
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
          'relative z-10 flex max-h-full w-full flex-col overflow-hidden rounded-t-xl border border-line bg-surface text-ink outline-none md:max-h-[85dvh] md:rounded-xl max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11',
          UI_ELEVATION.overlay,
          MODAL_SIZES[size],
          className
        )}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-4 py-3">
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
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">
          {children}
        </div>
      </div>
    </div>,
    document.body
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
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  useDialogBehavior(open, onClose, panelRef);

  if (!open) return null;

  return createPortal(
    <div className="ui-overlay-root flex items-end justify-center">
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
          'relative z-10 flex max-h-full w-full flex-col overflow-hidden rounded-t-xl border-t border-line bg-surface text-ink outline-none',
          UI_ELEVATION.overlay,
          className
        )}
      >
        <div aria-hidden="true" className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-line-strong" />
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-4 pb-3 pt-2.5">
          <div className="min-w-0">
            <h2 id={titleId} className="text-sm font-semibold leading-5 text-ink">
              {title || 'Options'}
            </h2>
            {description ? (
              <p id={descriptionId} className="mt-0.5 text-xs leading-4 text-muted">
                {description}
              </p>
            ) : null}
          </div>
          <IconButton label="Close menu" size="sm" onClick={onClose} className="-mr-1.5 -mt-0.5">
            <X aria-hidden="true" className="h-4 w-4" />
          </IconButton>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 pt-3">
          <div className="space-y-4">{children}</div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  side?: 'left' | 'right';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

const DRAWER_SIZES: Record<NonNullable<DrawerProps['size']>, string> = {
  sm: 'md:max-w-xs',
  md: 'md:max-w-md',
  lg: 'md:max-w-lg'
};

export const Drawer: React.FC<DrawerProps> = ({
  open,
  onClose,
  title,
  description,
  side = 'right',
  size = 'md',
  className,
  footer,
  children
}) => {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  useDialogBehavior(open, onClose, panelRef);

  if (!open) return null;

  return createPortal(
    <div
      className={cn(
        'ui-overlay-root flex',
        side === 'right' ? 'justify-end' : 'justify-start'
      )}
    >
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
          'relative z-10 flex h-full w-full flex-col bg-surface text-ink outline-none',
          side === 'right' ? 'border-l border-line' : 'border-r border-line',
          UI_ELEVATION.overlay,
          DRAWER_SIZES[size],
          className
        )}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-4 py-3">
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
          <IconButton label="Close drawer" size="sm" onClick={onClose} className="-mr-1.5 -mt-0.5">
            <X aria-hidden="true" className="h-4 w-4" />
          </IconButton>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">
          {children}
        </div>
        {footer ? (
          <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-line px-4 py-3 sm:flex-row sm:justify-end">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body
  );
};

/* ------------------------------------------------------------------ */
/* Toast                                                               */
/* ------------------------------------------------------------------ */

export interface ToastProps {
  open: boolean;
  message: React.ReactNode;
  tone?: UiStatusTone;
  onClose?: () => void;
  action?: React.ReactNode;
  duration?: number;
  className?: string;
}

export const Toast: React.FC<ToastProps> = ({
  open,
  message,
  tone = 'neutral',
  onClose,
  action,
  duration = 4000,
  className
}) => {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open || !onCloseRef.current || duration <= 0) return;
    const timer = window.setTimeout(() => onCloseRef.current?.(), duration);
    return () => window.clearTimeout(timer);
  }, [open, duration]);

  if (!open) return null;
  return createPortal(
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'ui-toast flex w-[calc(100vw-24px)] max-w-md items-center gap-3 rounded-lg border border-line bg-surface px-3 py-2.5 text-sm text-ink',
        UI_ELEVATION.overlay,
        className
      )}
    >
      <span
        aria-hidden="true"
        className={cn('h-2 w-2 shrink-0 rounded-full', UI_STATUS[tone].dot)}
      />
      <div className="min-w-0 flex-1">{message}</div>
      {action ? <div className="shrink-0">{action}</div> : null}
      {onClose ? (
        <IconButton label="Dismiss notification" size="sm" onClick={onClose} className="-my-1 -mr-1">
          <X aria-hidden="true" className="h-4 w-4" />
        </IconButton>
      ) : null}
    </div>,
    document.body
  );
};
