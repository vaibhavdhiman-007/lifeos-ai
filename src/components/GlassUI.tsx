import React from 'react';

type BadgeTone = 'violet' | 'blue' | 'cyan' | 'emerald' | 'amber' | 'rose';

const TONE_CLASSES: Record<BadgeTone, string> = {
  violet:
    'bg-gradient-to-br from-violet-500/35 via-indigo-500/25 to-purple-500/20 border-violet-300/35 text-violet-200 shadow-[0_0_24px_rgba(139,92,246,0.32)] dark:text-violet-100',
  blue:
    'bg-gradient-to-br from-blue-500/35 via-indigo-500/25 to-sky-500/20 border-blue-300/35 text-blue-100 shadow-[0_0_24px_rgba(59,130,246,0.3)]',
  cyan:
    'bg-gradient-to-br from-cyan-400/35 via-sky-500/25 to-blue-500/20 border-cyan-300/35 text-cyan-100 shadow-[0_0_24px_rgba(34,211,238,0.3)]',
  emerald:
    'bg-gradient-to-br from-emerald-500/35 via-teal-500/25 to-cyan-500/20 border-emerald-300/35 text-emerald-100 shadow-[0_0_22px_rgba(16,185,129,0.28)]',
  amber:
    'bg-gradient-to-br from-amber-500/35 via-orange-500/20 to-yellow-500/15 border-amber-300/35 text-amber-100 shadow-[0_0_22px_rgba(245,158,11,0.25)]',
  rose:
    'bg-gradient-to-br from-rose-500/35 via-pink-500/20 to-red-500/15 border-rose-300/35 text-rose-100 shadow-[0_0_22px_rgba(244,63,94,0.25)]',
};

const LIGHT_TONE_CLASSES: Record<BadgeTone, string> = {
  violet: 'text-violet-700 dark:text-violet-100',
  blue: 'text-blue-700 dark:text-blue-100',
  cyan: 'text-cyan-700 dark:text-cyan-100',
  emerald: 'text-emerald-700 dark:text-emerald-100',
  amber: 'text-amber-700 dark:text-amber-100',
  rose: 'text-rose-700 dark:text-rose-100',
};

const CARD_WASH: Record<BadgeTone, string> = {
  violet: 'from-violet-500/14 via-transparent to-transparent',
  blue: 'from-blue-500/14 via-transparent to-transparent',
  cyan: 'from-cyan-400/14 via-transparent to-transparent',
  emerald: 'from-emerald-500/12 via-transparent to-transparent',
  amber: 'from-amber-500/12 via-transparent to-transparent',
  rose: 'from-rose-500/12 via-transparent to-transparent',
};

export const GlassIconBadge: React.FC<{
  icon: React.ComponentType<{ className?: string }>;
  tone?: BadgeTone;
  size?: 'sm' | 'md' | 'lg';
}> = ({ icon: Icon, tone = 'violet', size = 'md' }) => {
  const sizeCls =
    size === 'sm' ? 'w-9 h-9 rounded-xl' : size === 'lg' ? 'w-12 h-12 rounded-2xl' : 'w-11 h-11 rounded-full';
  const iconCls = size === 'sm' ? 'w-4 h-4' : 'w-5 h-5';
  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 border ${sizeCls} ${TONE_CLASSES[tone]} ${LIGHT_TONE_CLASSES[tone]}`}
    >
      <Icon className={iconCls} />
    </span>
  );
};

export const GlassStatCard: React.FC<{
  label: string;
  value: string | number;
  detail?: string;
  detailTone?: 'positive' | 'warning' | 'neutral';
  icon: React.ComponentType<{ className?: string }>;
  tone?: BadgeTone;
  loading?: boolean;
  onClick?: () => void;
}> = ({
  label,
  value,
  detail,
  detailTone = 'neutral',
  icon,
  tone = 'violet',
  loading = false,
  onClick,
}) => {
  const detailCls =
    detailTone === 'positive'
      ? 'text-emerald-600 dark:text-emerald-300'
      : detailTone === 'warning'
      ? 'text-amber-600 dark:text-amber-300'
      : 'text-muted';

  const body = (
    <>
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${CARD_WASH[tone]}`}
      />
      <div className="relative flex items-center gap-4">
        <GlassIconBadge icon={icon} tone={tone} size="md" />
        <div className="min-w-0 flex-1 text-left">
          <p className="text-xs font-medium text-muted truncate">{label}</p>
          {loading ? (
            <div className="os-skeleton h-8 w-20 mt-1.5" />
          ) : (
            <p className="font-display text-2xl sm:text-3xl font-bold tabular-nums tracking-tight leading-tight mt-0.5">
              {value}
            </p>
          )}
          {detail && !loading && (
            <p className={`text-xs mt-1 truncate font-medium ${detailCls}`}>{detail}</p>
          )}
        </div>
      </div>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="os-stat-card p-5 w-full cursor-pointer text-left"
      >
        {body}
      </button>
    );
  }
  return <div className="os-stat-card p-5">{body}</div>;
};

export const PageHeader: React.FC<{
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}> = ({ title, subtitle, actions }) => (
  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
    <div className="min-w-0">
      <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">{title}</h1>
      {subtitle && <p className="text-sm text-muted mt-1 max-w-2xl">{subtitle}</p>}
    </div>
    {actions && <div className="flex items-center gap-2.5 shrink-0 flex-wrap">{actions}</div>}
  </div>
);

export const SkeletonRows: React.FC<{ rows?: number }> = ({ rows = 4 }) => (
  <div className="space-y-3" aria-busy="true" aria-label="Loading">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="os-skeleton h-12 w-full" />
    ))}
  </div>
);

export const RouteSkeleton: React.FC = () => (
  <div className="space-y-6 os-page-enter" aria-busy="true" aria-label="Loading page">
    <div className="space-y-2">
      <div className="os-skeleton h-8 w-56" />
      <div className="os-skeleton h-4 w-80 max-w-full" />
    </div>
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      <div className="os-skeleton h-28 rounded-[20px]" />
      <div className="os-skeleton h-28 rounded-[20px]" />
      <div className="os-skeleton h-28 rounded-[20px]" />
      <div className="os-skeleton h-28 rounded-[20px]" />
    </div>
    <div className="grid lg:grid-cols-12 gap-5">
      <div className="lg:col-span-7 os-skeleton h-72 rounded-[20px]" />
      <div className="lg:col-span-5 os-skeleton h-72 rounded-[20px]" />
    </div>
  </div>
);

export const EmptyGlassState: React.FC<{
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon: Icon, title, description, action }) => (
  <div className="py-12 px-6 text-center flex flex-col items-center gap-3">
    <GlassIconBadge icon={Icon} tone="violet" size="lg" />
    <div className="space-y-1 max-w-sm">
      <p className="font-display text-sm font-semibold">{title}</p>
      <p className="text-xs text-muted leading-relaxed">{description}</p>
    </div>
    {action && <div className="pt-1">{action}</div>}
  </div>
);
