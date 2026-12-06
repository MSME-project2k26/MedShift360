// Date and label formatting shared by the booking, emergency and staff screens

/** "5 min ago" / "2 h ago" / "3 Mar" */
export function timeAgo(iso: string) {
  const seconds = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

/** "6 Dec, 3:45 pm" */
export function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

/** "2026-12-06" -> "Sun, 6 Dec" */
export function formatDate(date: string) {
  return new Date(`${date}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
}

/** Emergency priority chip colours (1 = critical) */
export const PRIORITY_STYLES: Record<number, string> = {
  1: "bg-red-600 text-white",
  2: "bg-orange-500 text-white",
  3: "bg-amber-400 text-amber-950",
  4: "bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100",
};
