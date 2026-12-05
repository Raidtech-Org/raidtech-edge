// The one launch path (the sheet's Play and every Play of the views): a toast when the game starts, "bring to
// front" when it already runs, busy while the hub answers, errors as a toast (useAct).
import { useState } from "preact/hooks";
import { tr } from "../../apps/widget/src/i18n.ts";
import { useNav } from "../../apps/widget/src/shell/nav.ts";
import { useAct, useRunning } from "./store.ts";
import type { GameView } from "./types.ts";

export function usePlay(): { play(game: GameView): void; busy: boolean } {
  const act = useAct();
  const { toast } = useNav();
  const running = useRunning();
  const [busy, setBusy] = useState(false);
  const play = (game: GameView) => {
    setBusy(true);
    if (running?.id !== game.id) toast(tr(`Starting ${game.name}…`, `Lancement de ${game.name}…`));
    void act("launch", { id: game.id }).finally(() => setBusy(false));
  };
  return { play, busy };
}
