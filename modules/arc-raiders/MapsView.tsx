// Map conditions by map, after the game's destination screen: the maps as labels on a relief (drawn here, not
// the game's map), the conditions in progress beside each with a countdown ring (red near the end), and a cream
// destination card for the chosen map. Its right column shows what comes next, or the ARC met there (arcs.ts): how they move, how
// tough, how many, and, touched, the weak point, detection range and XP.
import { useMemo, useState } from "preact/hooks";
import { arcsOn, MOVES, TOUGHNESS, type ArcHere } from "./arcs.ts";
import { arcPhoto, arcPing, conditionArt, fullMap, mapArt } from "./art.ts";
import { MapViewer } from "./MapViewer.tsx";
import { HUB_HTTP } from "../../apps/widget/src/hub.ts";
import { getLang, tr } from "../../apps/widget/src/i18n.ts";
import { useNav } from "../../apps/widget/src/shell/nav.ts";
import { arcRequest, clock, span } from "./store.ts";
import { favEvent, favMap, isFavorite, type ArcEvent, type ArcState } from "./types.ts";
import { StarIcon, Tag } from "./ui.tsx";

/** Under this, a condition ends soon: its ring turns red, like the game's timers. */
const SOON_MS = 15 * 60_000;
/** Upcoming conditions on the card (it scrolls when they don't fit). */
const NEXT = 10;

/** Countdown ring: the arc left is the time left. */
export function Ring({ e, now }: { e: ArcEvent; now: number }) {
  const left = Math.max(0, Math.min(1, (e.end - now) / Math.max(1, e.end - e.start)));
  const c = 2 * Math.PI * 9;
  return (
    <svg class={`ar-ring${e.end - now < SOON_MS ? " soon" : ""}`} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <circle class="ar-ring-left" cx="12" cy="12" r="9" stroke-dasharray={`${(left * c).toFixed(2)} ${c.toFixed(2)}`} transform="rotate(-90 12 12)" />
    </svg>
  );
}

/** The favorite switch at the end of a condition row (the whole row toggles it): outlined, or dark with a yellow star. */
export const Star = ({ on }: { on: boolean }) => (
  <span class={`ar-star${on ? " on" : ""}`} aria-label={on ? tr("Favorite", "Favori") : tr("Add to favorites", "Mettre en favori")}>
    <StarIcon filled={on} />
  </span>
);

export const Icon =({ e }: { e: ArcEvent }) => (e.icon ? <img src={HUB_HTTP + e.icon} alt="" draggable={false} /> : <b>{e.label.slice(0, 1)}</b>);

/** Contour lines of our own, a few hills around the screen, and a warm glow in the middle. */
export function Relief() {
  const paths = useMemo(() => {
    const hills: [number, number, number][] = [
      [0.18, 0.3, 0.2],
      [0.46, 0.55, 0.26],
      [0.78, 0.22, 0.18],
      [0.68, 0.85, 0.2],
      [0.1, 0.9, 0.16],
    ];
    const out: string[] = [];
    hills.forEach(([cx, cy, r], h) => {
      for (let k = 1; k <= 7; k++) {
        const rr = (r * k) / 7;
        let d = "";
        for (let i = 0; i <= 48; i++) {
          const a = (i / 48) * Math.PI * 2;
          const wobble = 1 + 0.12 * Math.sin(a * 3 + h * 1.7 + k * 0.6) + 0.06 * Math.sin(a * 7 + h);
          const x = (cx + rr * wobble * Math.cos(a) * 1.6) * 1000;
          const y = (cy + rr * wobble * Math.sin(a)) * 1000;
          d += `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
        }
        out.push(d + "Z");
      }
    });
    return out;
  }, []);
  return (
    <svg class="ar-relief" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
      {paths.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}

const say = (t: { en: string; fr: string }) => (getLang() === "fr" ? t.fr : t.en);

/** How many there are on the map: "12 spots", "+6 escorting", or the condition that alone brings them. */
function spawnText({ spawn, boost }: ArcHere) {
  if (spawn.only) return tr("event", "événement");
  const bits: string[] = [];
  if (spawn.sites) bits.push(tr(`${spawn.sites} spots`, `${spawn.sites} points`));
  if (spawn.escort) bits.push(spawn.sites ? `+${spawn.escort} ${tr("escort", "escorte")}` : tr(`${spawn.escort} escorting`, `${spawn.escort} en escorte`));
  if (boost.length) bits.push(tr("more now", "plus nombreux"));
  return bits.join(" · ");
}

/** One ARC of the map: name, how it moves, how tough, how many; touched, its weak point, detection range and XP. */
function ArcRow({ h, open, onPress }: { h: ArcHere; open: boolean; onPress(): void }) {
  const a = h.arc;
  const xp = a.destroyXp ? tr(`${a.destroyXp} XP destroyed · ${a.lootXp} XP looted`, `${a.destroyXp} XP détruit · ${a.lootXp} XP fouillé`) : "";
  const spot = a.spot ? tr(`spots you at ${a.spot} m`, `te repère à ${a.spot} m`) : "";
  const hp = a.hp ? tr(`frame ${a.hp.toLocaleString("en")} HP`, `châssis ${a.hp.toLocaleString("fr")} PV`) : "";
  return (
    <button class={`ar-card-row ar-arc t-${a.tough}${h.boost.length ? " boost" : ""}${open ? " open" : ""}`} aria-expanded={open} onClick={onPress}>
      {/* The silhouette the game shows when you ping it, over a toughness bar (fragile to boss, red from heavy). */}
      <span class="ar-arc-mark" aria-hidden="true">
        <img src={arcPing(a.id)} alt="" draggable={false} />
        <i />
      </span>
      <span class="ar-card-text">
        <strong>{say(a.name)}</strong>
        <small>{[say(MOVES[a.move]), a.move === "boss" ? "" : say(TOUGHNESS[a.tough]), spawnText(h)].filter(Boolean).join(" · ")}</small>
        {open && (
          <span class="ar-arc-more">
            <img class="ar-arc-photo" src={arcPhoto(a.id)} alt="" draggable={false} />
            {a.weakness && <span>{say(a.weakness)}</span>}
            {(hp || spot || xp) && <em>{[hp, spot, xp].filter(Boolean).join(" · ")}</em>}
          </span>
        )}
      </span>
    </button>
  );
}

export function MapsView({ s, now, onHours }: { s: ArcState; now: number; onHours(): void }) {
  const { toast } = useNav();
  const live = (id: string) => s.events.filter((e) => e.mapId === id && e.start <= now && e.end > now);
  const coming = (id: string) => s.events.filter((e) => e.mapId === id && e.start > now);
  const maps = s.maps;
  const first = maps.find((m) => live(m.id).some((e) => isFavorite(s.favorites, e))) ?? maps.find((m) => live(m.id).length) ?? maps[0];
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const sel = maps.find((m) => m.id === picked) ?? first;
  const fail = (err: Error) => toast(err.message, "error");

  const toggleEvent = (e: ArcEvent) => {
    const key = favEvent(e.name);
    const on = !s.favorites.includes(key);
    arcRequest("favorite", { key, on }).then(() => toast(on ? tr(`${e.label}: reminder on`, `${e.label} : rappel activé`) : tr(`${e.label}: reminder off`, `${e.label} : rappel désactivé`)), fail);
  };
  const mapOn = sel ? s.favorites.includes(favMap(sel.id)) : false;
  const toggleMap = () => sel && arcRequest("favorite", { key: favMap(sel.id), on: !mapOn }).catch(fail);

  const now_ = sel ? live(sel.id) : [];
  const next = sel ? coming(sel.id).slice(0, NEXT) : [];
  // The ARC of the map, and the bosses its conditions in progress bring (Matriarch, Harvester's Queen).
  const arcs = sel ? arcsOn(sel.id, now_.map((e) => e.name)) : [];
  const [side, setSide] = useState<"next" | "arc">("next");
  const [arcOpen, setArcOpen] = useState<string | undefined>(undefined);
  const showArc = arcs.length > 0 && (side === "arc" || !next.length);
  const [viewing, setViewing] = useState(false);
  const whole = sel ? fullMap(sel.id) : undefined;
  // The card's picture, like the game's destination screen: the condition on now (a major one first), else the map.
  const art =
    [...now_].sort((a, b) => Number(b.category === "major") - Number(a.category === "major")).map((e) => conditionArt(e.name)).find(Boolean) ??
    (sel ? mapArt(sel.id) : undefined);

  return (
    <div class="ar-maps">
      <Relief />
      <i class="ar-glow" />
      <ul class="ar-dests">
        {maps.map((m) => {
          const cur = live(m.id);
          const nx = coming(m.id)[0];
          // The picked map turns yellow (a star when a favorite is on there); another map with a favorite on now gets
          // the game's hover sheen running round its label.
          const fav = cur.some((e) => isFavorite(s.favorites, e));
          return (
            <li key={m.id}>
              <button class={`ar-dest${sel?.id === m.id ? " on" : ""}${fav ? " fav" : ""}`} onClick={() => setPicked(m.id)}>
                <i class="ar-dest-dot" />
                <span class="ar-dest-name">{m.label}</span>
                {cur.map((e) => (
                  <span key={e.name} class={`ar-dest-cond${isFavorite(s.favorites, e) ? " fav" : ""}`} title={e.label}>
                    <Icon e={e} />
                    <Ring e={e} now={now} />
                  </span>
                ))}
                {fav && sel?.id === m.id && (
                  <span class="ar-dest-fav" aria-label={tr("Favorite on now", "Favori en cours")}>
                    <StarIcon filled />
                  </span>
                )}
                {!cur.length && nx && <small class="ar-dest-next">{tr(`${nx.label} in ${span(nx.start - now)}`, `${nx.label} dans ${span(nx.start - now)}`)}</small>}
              </button>
            </li>
          );
        })}
      </ul>

      {sel && (
        <aside key={sel.id} class="ar-card">
          <div class={`ar-card-top${art ? " art" : ""}`}>
            {art ? <img class="ar-card-art" src={art} alt="" draggable={false} /> : <Relief />}
            {now_.some((e) => e.category === "major") ? <Tag kind="red">{tr("Major condition", "Condition majeure")}</Tag> : now_.length ? <Tag>{tr("Minor condition", "Condition mineure")}</Tag> : <Tag kind="dark">{tr("Quiet", "Calme")}</Tag>}
            <span class="ar-card-icons">
              {now_.map((e) => (
                <Icon key={e.name} e={e} />
              ))}
            </span>
          </div>
          {/* Landscape: the map, what is on and the buttons on the left, what comes next in columns beside. */}
          <div class="ar-card-body">
            <div class="ar-card-main">
            <small class="ar-card-kicker">{tr("Destination", "Destination")}</small>
            <h2>{sel.label}</h2>
            <div class="ar-card-list ar-card-live">
              {now_.length ? (
                now_.map((e) => (
                  <button key={e.name} class="ar-card-row" onClick={() => toggleEvent(e)}>
                    <span class="ar-card-icon">
                      <Icon e={e} />
                    </span>
                    <span class="ar-card-text">
                      <strong>{e.label}</strong>
                      <small>{tr(`ends in ${span(e.end - now)}`, `fin dans ${span(e.end - now)}`)}</small>
                    </span>
                    <Ring e={e} now={now} />
                    <Star on={isFavorite(s.favorites, e)} />
                  </button>
                ))
              ) : (
                <p class="ar-card-empty">{tr("No condition right now.", "Aucune condition en ce moment.")}</p>
              )}
            </div>
            <div class="ar-card-actions">
              {whole ? (
                <button class="ar-pill dark" onClick={() => setViewing(true)}>
                  {tr("See the map", "Voir la carte")}
                </button>
              ) : (
                <button class="ar-pill dark" onClick={onHours}>
                  {tr("List view", "Vue liste")}
                </button>
              )}
              <button class={`ar-pill yellow${mapOn ? " on" : ""}`} onClick={toggleMap}>
                {mapOn ? tr("Reminders on ✓", "Rappels activés ✓") : tr("Remind me on this map", "Rappels sur cette carte")}
              </button>
            </div>
            </div>
            {(next.length > 0 || arcs.length > 0) && (
            <div class="ar-card-next">
              <div class="ar-card-side-tabs" role="tablist">
                {next.length > 0 && (
                  <button role="tab" aria-selected={!showArc} class={!showArc ? "on" : ""} onClick={() => setSide("next")}>
                    {tr("Coming up", "À venir")}
                  </button>
                )}
                {arcs.length > 0 && (
                  <button role="tab" aria-selected={showArc} class={showArc ? "on" : ""} onClick={() => setSide("arc")}>
                    {tr(`ARC here (${arcs.length})`, `ARC ici (${arcs.length})`)}
                  </button>
                )}
              </div>
              {showArc ? (
                <div class="ar-card-list ar-card-nexts ar-arcs">
                  {arcs.map((h) => (
                    <ArcRow key={h.arc.id} h={h} open={arcOpen === h.arc.id} onPress={() => setArcOpen(arcOpen === h.arc.id ? undefined : h.arc.id)} />
                  ))}
                </div>
              ) : (
              <div class="ar-card-list ar-card-nexts">
              {next.map((e) => (
                <button key={`${e.name}${e.start}`} class="ar-card-row next" onClick={() => toggleEvent(e)}>
                  <span class="ar-card-time">{clock(e.start)}</span>
                  <span class="ar-card-icon">
                    <Icon e={e} />
                  </span>
                  <span class="ar-card-text">
                    <strong>{e.label}</strong>
                    <small>{tr(`in ${span(e.start - now)}`, `dans ${span(e.start - now)}`)}</small>
                  </span>
                  <Star on={isFavorite(s.favorites, e)} />
                </button>
              ))}
              </div>
              )}
            </div>
            )}
          </div>
        </aside>
      )}
      {viewing && whole && sel && <MapViewer src={whole} title={sel.label} onClose={() => setViewing(false)} />}
    </div>
  );
}
