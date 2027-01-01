// Small UI building blocks shared by all pages.
import { useEffect, useRef, useState, forwardRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Search, ChevronDown, Loader2, CheckCircle2, AlertTriangle, Info, Inbox, Menu } from 'lucide-react';

export function cx(...parts) {
  return parts.filter(Boolean).join(' ');
}

export function Spinner({ className = 'size-4' }) {
  return <Loader2 className={cx('animate-spin', className)} aria-hidden />;
}

export function PageHeader({ title, subtitle, actions, icon: Icon, children }) {
  return (
    <div className="page-header mb-6 flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:flex-wrap sm:items-end">
      <div className="min-w-0 flex-1">
        <h1 className="flex items-center gap-2.5 text-2xl font-semibold text-brand-950 dark:text-white sm:text-[28px]">
          {Icon ? <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-700 text-white shadow-sm dark:bg-brand-500 dark:text-brand-950"><Icon className="size-5" /></span> : null}
          <span className="min-w-0 truncate whitespace-normal sm:whitespace-nowrap">{title}</span>
        </h1>
        {subtitle ? <p className="mt-1.5 text-sm text-zinc-500 dark:text-zinc-400">{subtitle}</p> : null}
        {children}
      </div>
      {actions ? <div className="page-header-actions flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function Card({ className = '', children, as: Tag = 'div', ...rest }) {
  return <Tag className={cx('card', className)} {...rest}>{children}</Tag>;
}

export function CardHeader({ title, subtitle, actions, className = '' }) {
  return (
    <div className={cx('card-header flex flex-wrap items-start justify-between gap-3 border-b border-cream-300/80 px-5 py-4 dark:border-zinc-800', className)}>
      <div className="min-w-0">
        <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">{title}</h2>
        {subtitle ? <p className="mt-0.5 text-[13px] text-zinc-500 dark:text-zinc-400">{subtitle}</p> : null}
      </div>
      {actions ? <div className="card-header-actions flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function EmptyState({ icon: Icon = Inbox, title = 'Nothing here yet', hint, action, className = '' }) {
  return (
    <div className={cx('flex flex-col items-center justify-center px-6 py-12 text-center', className)}>
      <div className="mb-3 flex size-14 items-center justify-center rounded-2xl bg-cream-200 text-brand-700 dark:bg-zinc-800 dark:text-brand-300">
        <Icon className="size-7" />
      </div>
      <p className="text-base font-semibold text-zinc-800 dark:text-zinc-100">{title}</p>
      {hint ? <p className="mt-1 max-w-sm text-sm text-zinc-500 dark:text-zinc-400">{hint}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

const chipTones = {
  green: 'bg-brand-100 text-brand-800 dark:bg-brand-500/15 dark:text-brand-300',
  gold: 'bg-gold-100 text-gold-800 dark:bg-gold-500/15 dark:text-gold-300',
  red: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300',
  blue: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300',
  zinc: 'bg-zinc-200/80 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
  purple: 'bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-300',
};

export function Chip({ tone = 'zinc', children, className = '', icon: Icon }) {
  return (
    <span className={cx('chip', chipTones[tone] || chipTones.zinc, className)}>
      {Icon ? <Icon className="size-3.5" /> : null}
      {children}
    </span>
  );
}

/** Field wrapper: label + control + optional hint/error. */
export function Field({ label, hint, error, children, className = '', required }) {
  return (
    <label className={cx('block min-w-0', className)}>
      {label ? <span className="label">{label}{required ? <span className="text-red-500"> *</span> : null}</span> : null}
      {children}
      {error ? <span className="mt-1 block text-xs font-medium text-red-600 dark:text-red-400">{error}</span> : null}
      {hint && !error ? <span className="mt-1 block text-xs text-zinc-500 dark:text-zinc-400">{hint}</span> : null}
    </label>
  );
}

export const Input = forwardRef(function Input({ className = '', invalid, ...rest }, ref) {
  return <input ref={ref} className={cx('input', invalid && 'border-red-400 focus:border-red-500 focus:ring-red-500/25', className)} {...rest} />;
});

export const Select = forwardRef(function Select({ className = '', children, ...rest }, ref) {
  return (
    <div className="relative min-w-0">
      <select ref={ref} className={cx('input appearance-none pr-9', className)} {...rest}>{children}</select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
    </div>
  );
});

export const Textarea = forwardRef(function Textarea({ className = '', rows = 3, ...rest }, ref) {
  return <textarea ref={ref} rows={rows} className={cx('input leading-relaxed', className)} {...rest} />;
});

export function SearchInput({ value, onChange, placeholder = 'Search…', className = '' }) {
  return (
    <div className={cx('relative min-w-0', className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="input pl-9"
      />
    </div>
  );
}

/** Toggle switch. */
export function Switch({ checked, onChange, label, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50',
        checked ? 'bg-brand-600 dark:bg-brand-500' : 'bg-zinc-300 dark:bg-zinc-700',
      )}
    >
      <span className={cx('inline-block size-5 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-[22px]' : 'translate-x-0.5')} />
    </button>
  );
}

export function Checkbox({ checked, onChange, label, className = '' }) {
  return (
    <label className={cx('inline-flex items-center gap-2 cursor-pointer select-none', className)}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 rounded border-zinc-300 accent-brand-700 dark:accent-brand-400" />
      {label ? <span className="text-sm">{label}</span> : null}
    </label>
  );
}

/** Accessible modal dialog. */
export function Modal({ open, onClose, title, subtitle, children, footer, size = 'md', dismissible = true }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape' && dismissible) onClose?.(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [open, onClose, dismissible]);
  if (!open) return null;
  const widths = { sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl', full: 'max-w-6xl' };
  return createPortal(
    <div className="mobile-modal-overlay fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : 'Dialog'}>
      <div className="absolute inset-0 bg-brand-950/50 backdrop-blur-[2px] animate-fade-in" onClick={dismissible ? onClose : undefined} />
      <div className={cx('mobile-modal relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-pop animate-slide-up sm:rounded-3xl dark:bg-zinc-900 dark:ring-1 dark:ring-zinc-800', widths[size])}>
        {(title || dismissible) ? (
          <div className="mobile-modal-header flex items-start justify-between gap-3 border-b border-cream-300/80 px-5 py-4 dark:border-zinc-800">
            <div className="min-w-0">
              {title ? <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">{title}</h2> : null}
              {subtitle ? <p className="mt-0.5 text-sm text-zinc-500 dark:text-zinc-400">{subtitle}</p> : null}
            </div>
            {dismissible ? (
              <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer" aria-label="Close">
                <X className="size-5" />
              </button>
            ) : null}
          </div>
        ) : null}
        <div className="mobile-modal-body overflow-y-auto px-5 py-4">{children}</div>
        {footer ? <div className="mobile-modal-footer flex flex-wrap items-center justify-end gap-2 border-t border-cream-300/80 bg-cream-50 px-5 py-3.5 dark:border-zinc-800 dark:bg-zinc-950/40">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

export function ConfirmDialog({ open, title, message, confirmLabel = 'Confirm', tone = 'danger', onConfirm, onClose, busy }) {
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm"
      footer={<>
        <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className={tone === 'danger' ? 'btn-danger' : 'btn-primary'} onClick={onConfirm} disabled={busy}>
          {busy ? <Spinner /> : null}{confirmLabel}
        </button>
      </>}>
      <p className="text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">{message}</p>
    </Modal>
  );
}

/** Inline status banner. */
const bannerTones = {
  success: 'border-brand-200 bg-brand-50 text-brand-900 dark:border-brand-500/30 dark:bg-brand-500/10 dark:text-brand-200',
  warning: 'border-gold-200 bg-gold-50 text-gold-900 dark:border-gold-500/30 dark:bg-gold-500/10 dark:text-gold-200',
  danger: 'border-red-200 bg-red-50 text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200',
  info: 'border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200',
};
const bannerIcons = { success: CheckCircle2, warning: AlertTriangle, danger: AlertTriangle, info: Info };

export function Banner({ tone = 'info', title, children, action, icon, className = '' }) {
  const Icon = icon || bannerIcons[tone] || Info;
  return (
    <div className={cx('app-banner flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm', bannerTones[tone], className)} role={tone === 'danger' ? 'alert' : 'status'}>
      <Icon className="mt-0.5 size-[18px] shrink-0" />
      <div className="min-w-0 flex-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className={cx('leading-relaxed', title && 'mt-0.5 opacity-90')}>{children}</div> : null}
      </div>
      {action ? <div className="banner-action shrink-0">{action}</div> : null}
    </div>
  );
}

/** Tabs (simple pill row). */
export function Tabs({ tabs, value, onChange, className = '' }) {
  return (
    <div className={cx('app-tabs flex gap-1 overflow-x-auto rounded-xl bg-cream-200/80 p-1 dark:bg-zinc-900', className)} role="tablist">
      {tabs.map((tab) => {
        const active = tab.id === value;
        return (
          <button key={tab.id} type="button" role="tab" aria-selected={active}
            onClick={() => onChange(tab.id)}
            className={cx(
              'flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition cursor-pointer',
              active ? 'bg-white text-brand-900 shadow-sm dark:bg-zinc-700 dark:text-white' : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100',
            )}>
            {tab.icon ? <tab.icon className="size-4" /> : null}
            {tab.label}
            {tab.count !== undefined ? <span className={cx('ml-0.5 rounded-full px-1.5 text-[11px] font-semibold', active ? 'bg-brand-100 text-brand-800 dark:bg-brand-500/20 dark:text-brand-200' : 'bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400')}>{tab.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

/** Simple toast system. */
const toastListeners = new Set();
let toasts = [];
let nextToastId = 1;

export function toast(message, tone = 'success', duration = 3200) {
  const id = nextToastId++;
  toasts = [...toasts, { id, message, tone }];
  for (const fn of toastListeners) fn(toasts);
  setTimeout(() => {
    toasts = toasts.filter((t) => t.id !== id);
    for (const fn of toastListeners) fn(toasts);
  }, duration);
}

export function Toaster() {
  const [items, setItems] = useState(toasts);
  useEffect(() => {
    toastListeners.add(setItems);
    return () => toastListeners.delete(setItems);
  }, []);
  if (items.length === 0) return null;
  const tones = {
    success: 'bg-brand-800 text-white dark:bg-brand-600',
    error: 'bg-red-600 text-white',
    info: 'bg-zinc-900 text-white dark:bg-zinc-700',
  };
  return createPortal(
    <div className="app-toaster pointer-events-none fixed inset-x-0 bottom-20 z-[70] flex flex-col items-center gap-2 px-4 sm:bottom-6">
      {items.map((t) => (
        <div key={t.id} className={cx('pointer-events-auto flex max-w-md items-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-medium shadow-pop animate-slide-up sm:rounded-full', tones[t.tone] || tones.success)} role="status">
          {t.tone === 'error' ? <AlertTriangle className="size-4 shrink-0" /> : <CheckCircle2 className="size-4 shrink-0" />}
          {t.message}
        </div>
      ))}
    </div>,
    document.body,
  );
}

/** Small labelled stat tile. */
export function Stat({ label, value, sub, icon: Icon, tone = 'green' }) {
  const tones = {
    green: 'bg-brand-700 text-white dark:bg-brand-500 dark:text-brand-950',
    gold: 'bg-gold-400 text-brand-950',
    blue: 'bg-sky-600 text-white',
    zinc: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200',
    red: 'bg-red-600 text-white',
  };
  return (
    <Card className="stat flex items-center gap-4 p-4">
      {Icon ? <div className={cx('flex size-11 shrink-0 items-center justify-center rounded-xl', tones[tone])}><Icon className="size-5" /></div> : null}
      <div className="min-w-0 flex-1">
        <p className="truncate text-[12px] font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">{label}</p>
        <p className="stat-value text-xl font-bold text-zinc-900 dark:text-zinc-50 tabular-nums">{value}</p>
        {sub ? <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">{sub}</p> : null}
      </div>
    </Card>
  );
}

/** Dropdown menu button (click to open, closes on outside click). */
export function MenuButton({ label, icon: Icon = Menu, children, align = 'right', className = '', ariaLabel }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);
  return (
    <div className="relative shrink-0" ref={ref}>
      <button type="button" className={cx('btn-secondary btn-sm', className)} onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} aria-label={ariaLabel}>
        {Icon ? <Icon className="size-4" /> : null}{label}
      </button>
      {open ? (
        <div role="menu" className={cx('absolute z-30 mt-1.5 max-h-[70dvh] min-w-48 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl border border-cream-300 bg-white p-1.5 shadow-pop animate-fade-in dark:border-zinc-700 dark:bg-zinc-900', align === 'right' ? 'right-0' : 'left-0')}>
          {typeof children === 'function' ? children(() => setOpen(false)) : children}
        </div>
      ) : null}
    </div>
  );
}

export function MenuItem({ icon: Icon, children, onClick, tone = 'default' }) {
  return (
    <button type="button" role="menuitem" onClick={onClick}
      className={cx('flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm cursor-pointer',
        tone === 'danger' ? 'text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10' : 'text-zinc-700 hover:bg-cream-200 dark:text-zinc-200 dark:hover:bg-zinc-800')}>
      {Icon ? <Icon className="size-4" /> : null}{children}
    </button>
  );
}
