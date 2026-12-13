import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, ChevronRight, RefreshCw, TriangleAlert } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { BottomNav } from "@/components/BottomNav";
import { cn } from "@/lib/utils";

// Building blocks shared by every signed-in page, so they all look and behave the same.

/** Scrollable page column. `nav` adds the bottom navigation and room for it. */
export function Page({ children, nav = true, className }: { children: ReactNode; nav?: boolean; className?: string }) {
  return (
    <div className={cn("whole-container", nav && "pb-28!", className)}>
      {children}
      {nav && <BottomNav />}
    </div>
  );
}

export function BackButton() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(-1)} className="flex items-center gap-1 text-sm text-brand cursor-pointer">
      <ArrowLeft size={16} /> Back
    </button>
  );
}

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  back?: boolean;
  /** Icon button or link on the right */
  action?: ReactNode;
}

export function PageHeader({ title, subtitle, back, action }: PageHeaderProps) {
  return (
    <header className="pb-4">
      {back && <BackButton />}
      <div className={cn("flex items-center justify-between gap-3", back && "mt-3")}>
        <div className="min-w-0">
          <h1 className="text-xl font-semibold leading-tight">{title}</h1>
          {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
        </div>
        {action}
      </div>
    </header>
  );
}

/** Round icon button for a page header (settings, edit, ...) */
export function HeaderIconLink({ to, label, icon: Icon }: { to: string; label: string; icon: LucideIcon }) {
  return (
    <Link
      to={to}
      aria-label={label}
      className="w-10 h-10 shrink-0 rounded-full bg-card border border-border flex items-center justify-center text-foreground!"
    >
      <Icon size={20} />
    </Link>
  );
}

export function LoadingState({ text, className }: { text?: string; className?: string }) {
  return (
    <div role="status" className={cn("mt-16 flex flex-col items-center gap-3 text-muted-foreground", className)}>
      <Spinner className="size-10 text-brand" />
      {text && <p className="text-sm">{text}</p>}
    </div>
  );
}

interface ErrorStateProps {
  message: string;
  onRetry?: () => void;
  icon?: LucideIcon;
  className?: string;
}

export function ErrorState({ message, onRetry, icon: Icon = TriangleAlert, className }: ErrorStateProps) {
  return (
    <div role="alert" className={cn("mt-6 rounded-2xl p-4 bg-muted text-center", className)}>
      <Icon className="mx-auto text-brand" />
      <p className="text-sm mt-2">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 inline-flex items-center gap-1.5 px-4 h-10 rounded-xl bg-brand text-white text-sm font-semibold cursor-pointer"
        >
          <RefreshCw size={15} /> Try again
        </button>
      )}
    </div>
  );
}

/** Section title with an optional "See all" link */
export function SectionHeader({ title, to }: { title: string; to?: string }) {
  return (
    <div className="flex items-center justify-between mt-7 mb-3">
      <h2 className="font-semibold text-base">{title}</h2>
      {to && (
        <Link to={to} className="text-sm text-brand flex items-center">
          See all <ChevronRight size={16} />
        </Link>
      )}
    </div>
  );
}

/** Small uppercase label above a group of cards */
export function SectionLabel({ children }: { children: ReactNode }) {
  return <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mt-7 mb-2 px-1">{children}</h2>;
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn("rounded-2xl bg-card border border-border p-4", className)}>{children}</section>;
}

/** Icon + label + value row inside a Card; put several in a `divide-y` card */
export function InfoRow({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 py-3 first:pt-0 last:pb-0">
      <span className="text-brand mt-0.5 shrink-0">{icon}</span>
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <div className="text-sm font-medium wrap-break-word">{children}</div>
      </div>
    </div>
  );
}

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  text: string;
  action?: ReactNode;
}

export function EmptyState({ icon: Icon, title, text, action }: EmptyStateProps) {
  return (
    <div className="rounded-2xl border-2 border-dashed border-border p-6 flex flex-col items-center text-center">
      <div className="w-14 h-14 rounded-full bg-brand-soft text-brand flex items-center justify-center">
        <Icon size={26} />
      </div>
      <p className="font-semibold mt-3">{title}</p>
      <p className="text-sm text-muted-foreground mt-1">{text}</p>
      {action}
    </div>
  );
}

/** Three label/value columns, e.g. age, gender and blood group */
export function StatGrid({ items }: { items: { label: string; value: ReactNode; tone?: "danger" }[] }) {
  return (
    <div className="grid grid-cols-3 text-center">
      {items.map(({ label, value, tone }) => (
        <div key={label}>
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className={cn("font-semibold text-lg", tone === "danger" && "text-red-600 dark:text-red-400")}>{value}</p>
        </div>
      ))}
    </div>
  );
}
