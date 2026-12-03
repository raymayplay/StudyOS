import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";

export function Screen({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return <div className="tabbar-space mx-auto min-h-full max-w-xl">
    <header className="safe-top sticky top-0 z-20 bg-bg/85 px-5 backdrop-blur-xl">
      <div className="flex items-end justify-between pb-2 pt-4">
        <h1 className="text-[32px] font-bold tracking-tight">{title}</h1>
        {action}
      </div>
    </header>
    <div className="space-y-5 px-4 pb-4">{children}</div>
  </div>;
}

export function Section({ title, action, children }: { title?: string; action?: ReactNode; children: ReactNode }) {
  return <section>
    {(title || action) && <div className="mb-1.5 flex items-center justify-between px-2">
      {title && <h2 className="text-[13px] font-semibold uppercase tracking-wide text-muted">{title}</h2>}
      {action}
    </div>}
    <div className="overflow-hidden rounded-2xl bg-surface">{children}</div>
  </section>;
}

export function Row({ children, onClick, className = "" }: { children: ReactNode; onClick?: () => void; className?: string }) {
  const classes = `flex w-full items-center gap-3 border-b border-line px-4 py-3 text-left last:border-b-0 ${onClick ? "active:bg-surface-2" : ""} ${className}`;
  return onClick ? <button type="button" onClick={onClick} className={classes}>{children}</button> : <div className={classes}>{children}</div>;
}

export function Empty({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action?: ReactNode }) {
  return <div className="px-6 py-8 text-center">
    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">{icon}</div>
    <p className="mt-3 font-semibold">{title}</p>
    <p className="mt-1 text-sm text-muted">{text}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>;
}

export function Button({ children, onClick, kind = "primary", type = "button", disabled, className = "" }: { children: ReactNode; onClick?: () => void; kind?: "primary" | "soft" | "plain" | "danger"; type?: "button" | "submit"; disabled?: boolean; className?: string }) {
  const styles = {
    primary: "bg-accent text-white dark:text-[#05070f]",
    soft: "bg-accent-soft text-accent",
    plain: "text-accent",
    danger: "bg-danger/12 text-danger",
  }[kind];
  return <button type={type} onClick={onClick} disabled={disabled} className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[15px] font-semibold transition active:scale-[0.98] disabled:opacity-40 ${styles} ${className}`}>{children}</button>;
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return <label className="block">
    <span className="mb-1 block px-1 text-[13px] font-medium text-muted">{label}</span>
    {children}
    {hint && <span className="mt-1 block px-1 text-xs text-muted">{hint}</span>}
  </label>;
}

export const inputClass = "w-full rounded-xl border border-line bg-surface px-3.5 py-3 outline-none focus:border-accent";

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return <div className="fixed inset-0 z-50 flex items-end justify-center" role="dialog" aria-label={title}>
    <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/40" />
    <div className="sheet-in safe-bottom relative max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-bg">
      <div className="sticky top-0 z-10 flex items-center justify-between bg-bg px-5 pb-2 pt-4">
        <h2 className="text-lg font-semibold">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-full bg-surface-2 p-1.5 text-muted"><X className="h-4 w-4" /></button>
      </div>
      <div className="space-y-4 px-5 pb-6">{children}</div>
    </div>
  </div>;
}

const hues = [262, 199, 160, 38, 340, 174, 220];
export function Avatar({ name, seed, size = 44 }: { name: string; seed: string; size?: number }) {
  const hue = hues[[...seed].reduce((sum, char) => sum + char.charCodeAt(0), 0) % hues.length];
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "?";
  return <span aria-hidden className="inline-flex shrink-0 items-center justify-center rounded-full font-bold" style={{ width: size, height: size, fontSize: size * 0.38, background: `hsl(${hue} 70% 55% / 0.18)`, color: `hsl(${hue} 65% 50%)` }}>{initials}</span>;
}

export function Badge({ count }: { count: number }) {
  if (count <= 0) return null;
  return <span className="min-w-5 rounded-full bg-danger px-1.5 text-center text-[11px] font-bold leading-5 text-white">{count > 99 ? "99+" : count}</span>;
}

export function Toast({ text, action, onAction }: { text: string; action?: string; onAction?: () => void }) {
  return <div className="above-tabbar fixed inset-x-4 z-40 mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl bg-ink px-4 py-3 text-sm text-bg shadow-xl">
    <span>{text}</span>
    {action && <button type="button" onClick={onAction} className="font-semibold text-accent">{action}</button>}
  </div>;
}
