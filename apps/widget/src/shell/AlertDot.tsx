/** Calls a module's alert hook in its own component, so hooks stay stable per module. */
export function AlertDot({ use }: { use: () => boolean }) {
  return use() ? <span class="alert-dot" /> : null;
}
