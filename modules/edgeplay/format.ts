// EdgePlay's numbers and dates as text. Pure (no Preact, no widget import): the hub's tests import it as is,
// so the language comes in as an argument.

export type Lang = "en" | "fr";

const DAY_MS = 86_400_000;
const pad2 = (n: number) => String(n).padStart(2, "0");

/** Playtime: "12 min", "3 h 05". */
export function formatDuration(min: number): string {
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${pad2(m % 60)}`;
}

/** Session clock: "0:07", "59:59", "1:12:05". */
export function formatClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s % 60)}` : `${m}:${pad2(s % 60)}`;
}

/** Size on disk, in binary units like Windows and Steam show it: "70.9 GB" / "70,9 Go", "512 MB" / "512 Mo". */
export function formatSize(bytes: number, lang: Lang): string {
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) {
    const n = gb.toFixed(1);
    return lang === "fr" ? `${n.replace(".", ",")} Go` : `${n} GB`;
  }
  const mb = Math.round(Math.max(0, bytes) / 1024 ** 2);
  return lang === "fr" ? `${mb} Mo` : `${mb} MB`;
}

/** How long ago, in whole days elapsed: "Today", "Yesterday", "3 days ago", "2 weeks ago", "2 months ago", "1 year ago". */
export function formatAgo(ms: number, now: number, lang: Lang): string {
  const days = Math.floor(Math.max(0, now - ms) / DAY_MS);
  const fr = lang === "fr";
  if (days === 0) return fr ? "Aujourd'hui" : "Today";
  if (days === 1) return fr ? "Hier" : "Yesterday";
  const ago = (n: number, en: string, frUnit: string) =>
    fr ? `Il y a ${n} ${frUnit}` : `${n} ${en}${n > 1 ? "s" : ""} ago`;
  if (days < 14) return ago(days, "day", "jours");
  if (days < 60) return ago(Math.floor(days / 7), "week", "semaines");
  if (days < 365) return ago(Math.floor(days / 30), "month", "mois");
  const years = Math.floor(days / 365);
  return ago(years, "year", years > 1 ? "ans" : "an");
}
