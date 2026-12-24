import { randomUUID } from "node:crypto";
import fsp from "node:fs/promises";

/** Replaces `file` in one step: a crash or a power cut leaves the old content or the new one, never half of it. */
export async function writeWhole(file: string, text: string) {
  const tmp = `${file}.${randomUUID().slice(0, 8)}.tmp`;
  try {
    await fsp.writeFile(tmp, text, "utf8");
    await fsp.rename(tmp, file);
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}

/**
 * Saves a file whose content changes often: one write at a time, and calls made while one waits
 * share it (`text` is read when the write starts, so the last state always ends on disk).
 */
export function createSaver(file: string, text: () => string, onError: (err: Error) => void) {
  let last = Promise.resolve();
  let waiting = false;
  return () => {
    if (waiting) return last;
    waiting = true;
    last = last.then(async () => {
      waiting = false;
      try {
        await writeWhole(file, text());
      } catch (err) {
        onError(err as Error);
      }
    });
    return last;
  };
}
