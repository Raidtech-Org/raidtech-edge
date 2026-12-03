import type { ModuleAlert } from "../modules/types.ts";

/**
 * Calls a module's alert hook in its own component, so hooks stay stable per module.
 * A plain red dot, or a red badge with an icon (e.g. Discord: mic or sound cut).
 */
export function AlertDot({ use }: { use: () => ModuleAlert }) {
  const alert = use();
  if (!alert) return null;
  if (alert === true) return <span class="alert-dot" />;
  const Icon = alert.icon;
  return (
    <span class="alert-dot with-icon" key={alert.key} aria-label={alert.label}>
      <Icon />
    </span>
  );
}
