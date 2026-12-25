import * as React from 'react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg' | 'touch';
}

/**
 * Zero-animation commercial enterprise button with explicit focus rings
 * and optional touch-friendly height for POS terminals.
 */
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'primary', size = 'md', type = 'button', ...props }, ref) => {
    const variants: Record<NonNullable<ButtonProps['variant']>, string> = {
      primary:
        'bg-slate-900 text-white hover:bg-slate-800 border border-slate-900 disabled:bg-slate-400 disabled:border-slate-400',
      secondary:
        'bg-blue-700 text-white hover:bg-blue-800 border border-blue-700 disabled:bg-blue-300',
      outline:
        'bg-white text-slate-800 hover:bg-slate-50 border border-slate-300 disabled:text-slate-400',
      danger:
        'bg-red-700 text-white hover:bg-red-800 border border-red-700 disabled:bg-red-300',
      ghost:
        'bg-transparent text-slate-700 hover:bg-slate-100 border border-transparent disabled:text-slate-400',
    };
    const sizes: Record<NonNullable<ButtonProps['size']>, string> = {
      sm: 'h-8 px-2.5 text-xs font-medium',
      md: 'h-9 px-3.5 text-sm font-medium',
      lg: 'h-10 px-4 text-sm font-semibold',
      touch: 'h-12 px-4 text-sm font-semibold',
    };
    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          'inline-flex items-center justify-center gap-1.5 rounded cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-1 disabled:cursor-not-allowed',
          variants[variant],
          sizes[size],
          className,
        )}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  error?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, error, ...props }, ref) => (
    <input
      ref={ref}
      aria-invalid={error ? true : undefined}
      className={cn(
        'h-9 w-full rounded border bg-white px-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 disabled:bg-slate-100 disabled:text-slate-500',
        error ? 'border-red-600' : 'border-slate-300',
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = 'Input';

export interface LabelProps extends React.LabelHTMLAttributes<HTMLLabelElement> {
  required?: boolean;
}

export function Label({ className, children, required, ...props }: LabelProps): React.JSX.Element {
  return (
    <label
      className={cn('block text-xs font-semibold text-slate-700 mb-1', className)}
      {...props}
    >
      {children}
      {required ? <span className="text-red-600 ml-0.5">*</span> : null}
    </label>
  );
}

export interface SearchInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'defaultValue' | 'type' | 'value'> {
  id: string;
  label: string;
  value: string;
  onClear?: () => void;
}

export const SearchInput = React.forwardRef<HTMLInputElement, SearchInputProps>(
  ({ id, label, value, onClear, className, ...props }, ref) => (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-2">
        <Input
          {...props}
          ref={ref}
          id={id}
          type="search"
          value={value}
          className={className}
        />
        {onClear && value ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-label={`Clear ${label}`}
            onClick={onClear}
          >
            Clear
          </Button>
        ) : null}
      </div>
    </div>
  ),
);
SearchInput.displayName = 'SearchInput';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info';
}

export function Badge({ className, tone = 'neutral', ...props }: BadgeProps): React.JSX.Element {
  const tones: Record<NonNullable<BadgeProps['tone']>, string> = {
    neutral: 'bg-slate-100 text-slate-700 border-slate-200',
    success: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    warning: 'bg-amber-50 text-amber-800 border-amber-200',
    danger: 'bg-red-50 text-red-800 border-red-200',
    info: 'bg-blue-50 text-blue-800 border-blue-200',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center rounded border px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}

export function Card({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element {
  return (
    <div
      className={cn('rounded border border-slate-200 bg-white', className)}
      {...props}
    />
  );
}

export function CardHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element {
  return (
    <div
      className={cn(
        'flex items-center justify-between border-b border-slate-200 px-4 py-2.5',
        className,
      )}
      {...props}
    />
  );
}

export function CardTitle({
  className,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement>): React.JSX.Element {
  return (
    <h2
      className={cn('text-sm font-semibold text-slate-900', className)}
      {...props}
    />
  );
}

export function CardContent({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element {
  return <div className={cn('p-4', className)} {...props} />;
}

export interface AlertProps extends React.HTMLAttributes<HTMLDivElement> {
  tone?: 'info' | 'warning' | 'danger' | 'success';
  title?: string;
}

export function Alert({
  className,
  tone = 'info',
  title,
  children,
  ...props
}: AlertProps): React.JSX.Element {
  const styles: Record<NonNullable<AlertProps['tone']>, string> = {
    info: 'border-blue-200 bg-blue-50 text-blue-900',
    warning: 'border-amber-300 bg-amber-50 text-amber-950',
    danger: 'border-red-300 bg-red-50 text-red-900',
    success: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  };
  return (
    <div
      role="alert"
      className={cn('rounded border px-3 py-2.5 text-sm', styles[tone], className)}
      {...props}
    >
      {title ? <div className="font-semibold mb-0.5">{title}</div> : null}
      <div>{children}</div>
    </div>
  );
}

export function DataTable({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className={cn('w-full overflow-x-auto border border-slate-200 rounded bg-white', className)}>
      <table className="w-full border-collapse text-left text-sm">{children}</table>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="flex flex-col items-center justify-center border border-dashed border-slate-300 rounded bg-slate-50 px-6 py-10 text-center">
      <div className="text-sm font-semibold text-slate-800">{title}</div>
      <div className="mt-1 max-w-md text-xs text-slate-600">{description}</div>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}): React.JSX.Element {
  return (
    <Alert tone="danger" title={title}>
      <p>{description}</p>
      {action ? <div className="mt-3">{action}</div> : null}
    </Alert>
  );
}

export function Pagination({
  page,
  pageCount,
  onPageChange,
  ariaLabel = 'Pagination',
}: {
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
  ariaLabel?: string;
}): React.JSX.Element | null {
  if (!Number.isInteger(pageCount) || pageCount < 2) return null;
  const currentPage = Number.isInteger(page) ? Math.min(Math.max(page, 1), pageCount) : 1;

  return (
    <nav
      className="flex flex-wrap items-center justify-between gap-2"
      aria-label={ariaLabel}
    >
      <Button
        size="sm"
        variant="outline"
        disabled={currentPage <= 1}
        onClick={() => onPageChange(currentPage - 1)}
      >
        Previous
      </Button>
      <p className="text-xs text-slate-600" aria-live="polite">
        Page {currentPage} of {pageCount}
      </p>
      <Button
        size="sm"
        variant="outline"
        disabled={currentPage >= pageCount}
        onClick={() => onPageChange(currentPage + 1)}
      >
        Next
      </Button>
    </nav>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  maxWidthClass = 'max-w-lg',
  closeDisabled = false,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidthClass?: string;
  closeDisabled?: boolean;
}): React.JSX.Element | null {
  const dialogRef = React.useRef<HTMLDivElement>(null);
  const titleId = React.useId();

  React.useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement;
    dialogRef.current?.focus();
    return () => {
      if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus();
    };
  }, [open]);

  if (!open) return null;

  function handleDialogKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'Escape') {
      if (!closeDisabled) onClose();
      return;
    }
    if (event.key !== 'Tab') return;

    const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    if (!focusable?.length) {
      event.preventDefault();
      dialogRef.current?.focus();
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialogRef.current)) {
      event.preventDefault();
      first?.focus();
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
      ref={dialogRef}
      onKeyDown={handleDialogKeyDown}
    >
      <div className={cn('w-full rounded border border-slate-300 bg-white', maxWidthClass)}>
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <h3 id={titleId} className="text-sm font-semibold text-slate-900">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            disabled={closeDisabled}
            className="rounded px-2 py-0.5 text-sm text-slate-600 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Esc
          </button>
        </div>
        <div className="max-h-[75vh] overflow-y-auto p-4">{children}</div>
        {footer ? (
          <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}
