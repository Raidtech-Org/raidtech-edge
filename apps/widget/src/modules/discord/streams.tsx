import { tr } from "../../i18n.ts";
import { LiveIcon } from "../../icons.tsx";
import { useNav } from "../../shell/nav.ts";
import { useDiscordCall } from "./parts.tsx";

/**
 * Header key, in a call: opens the call in Discord on the PC, where its streams are watched
 * (Discord gives apps neither the streams' picture nor who streams).
 */
export function StreamsButton({ channelId }: { channelId: string }) {
  const call = useDiscordCall();
  const { toast } = useNav();
  return (
    <button
      class="dc-head-btn"
      aria-label={tr("Watch the streams in Discord", "Regarder les streams dans Discord")}
      onClick={() =>
        call("open-in-discord", { channelId }, 10_000).then(
          () => toast(tr("Discord is open on the call: click a stream to watch it", "Discord est ouvert sur l'appel : clique sur un stream pour le regarder")),
          () => {},
        )
      }
    >
      <LiveIcon />
    </button>
  );
}
