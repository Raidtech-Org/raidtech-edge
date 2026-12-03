import { useEffect, useState } from "preact/hooks";
import { SYSTEM_ID, type SystemStats } from "@raidtech/protocol";
import { useHubEvent, useHubStatus } from "../../hooks.ts";
import { hub } from "../../hub.ts";
import { tr } from "../../i18n.ts";

const GB = 1024 ** 3;

export function useSystemStats() {
  const status = useHubStatus();
  const pushed = useHubEvent<SystemStats>(SYSTEM_ID, "stats");
  const [initial, setInitial] = useState<SystemStats>();
  useEffect(() => {
    if (status === "online") hub.request<SystemStats>(SYSTEM_ID, "stats").then(setInitial, () => {});
  }, [status]);
  return pushed ?? initial;
}

function Ring({ value, label, detail }: { value: number; label: string; detail: string }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value));
  return (
    <div class="ring">
      <svg viewBox="0 0 120 120">
        <circle cx="60" cy="60" r={r} class="ring-track" />
        <circle cx="60" cy="60" r={r} class="ring-value" stroke-dasharray={`${(v / 100) * c} ${c}`} />
      </svg>
      <div class="ring-text">
        <strong>{Math.round(v)}%</strong>
        <span>{label}</span>
      </div>
      <div class="ring-detail">{detail}</div>
    </div>
  );
}

function formatUptime(s: number) {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d} ${tr("d", "j")} ${h} h` : `${h} h ${m} min`;
}

export function SystemView() {
  const stats = useSystemStats();
  if (!stats) return <div class="empty">{tr("Loading…", "Chargement…")}</div>;
  const memPct = (stats.memUsed / stats.memTotal) * 100;
  return (
    <div class="system">
      <Ring value={stats.cpu} label="CPU" detail={tr("Processor", "Processeur")} />
      <Ring value={memPct} label="RAM" detail={`${(stats.memUsed / GB).toFixed(1)} / ${(stats.memTotal / GB).toFixed(0)} ${tr("GB", "Go")}`} />
      <div class="system-info">
        <div>
          <span>{tr("Computer", "Machine")}</span>
          <strong>{stats.hostname}</strong>
        </div>
        <div>
          <span>{tr("Up for", "Allumé depuis")}</span>
          <strong>{formatUptime(stats.uptime)}</strong>
        </div>
      </div>
    </div>
  );
}
