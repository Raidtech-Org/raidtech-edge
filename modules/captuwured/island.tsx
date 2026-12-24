import { tr } from "../../apps/widget/src/i18n.ts";
import type { IslandSpec } from "../../apps/widget/src/modules/types.ts";
import { AlertIcon } from "./icons.tsx";
import { pictureUrl, useNotice } from "./store.ts";
import { islandFor } from "./viewlogic.ts";

/** For 5 s: a clip or a screenshot saved, with its picture, or why one was not. */
export const useCaptuwuredIsland = (): IslandSpec | null =>
  islandFor(useNotice(), { tr, picture: (capture) => pictureUrl("thumb", capture), icon: AlertIcon });
