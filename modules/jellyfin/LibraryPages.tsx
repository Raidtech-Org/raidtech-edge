// What to watch: the home page (what was started, the next episodes, what is new), a library or a search as a grid, and
// the page of one film, series, album or collection.
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { tr } from "../../apps/widget/src/i18n.ts";
import { CheckIcon, PlayIcon, PlusIcon, SearchIcon, ShuffleIcon } from "../../apps/widget/src/icons.tsx";
import { useNav } from "../../apps/widget/src/shell/nav.ts";
import { HeartIcon } from "./glyphs.tsx";
import { clock, jfRequest, loadHome, mark, pic, play, useHome } from "./store.ts";
import type { JfDetail, JfItem, JfLibrary, JfPage, JfPlayMode, JfSort } from "./types.ts";

type Open = (i: JfItem) => void;

/** Plays it and says where; Now playing comes by itself when the player starts. */
function usePlay(onPlayed: () => void) {
  const { toast } = useNav();
  const [busy, setBusy] = useState(false);
  const start = (i: Pick<JfItem, "id">, mode: JfPlayMode) => {
    setBusy(true);
    play(i, mode)
      .then(
        (r) => {
          if (mode === "next" || mode === "last") toast(tr(`Added to the queue on ${r.player}`, `Ajouté à la file sur ${r.player}`));
          else onPlayed();
        },
        (e: Error) => toast(e.message, "error"),
      )
      .finally(() => setBusy(false));
  };
  return { start, busy };
}

function Picture({ src, title }: { src: string | undefined; title: string }) {
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [src]);
  return src && !bad ? <img src={src} alt="" loading="lazy" onError={() => setBad(true)} /> : <span class="jf-card-letter">{[...title.trim()][0]?.toUpperCase() ?? "?"}</span>;
}

function Card({ i, wide, open, onPlay }: { i: JfItem; wide?: boolean; open: Open; onPlay?: () => void }) {
  return (
    <div class={`jf-card${wide ? " wide" : i.square ? " square" : ""}`}>
      <button class="jf-card-open" onClick={() => open(i)}>
        <span class="jf-card-pic">
          <Picture src={pic(wide ? (i.thumb ?? i.poster) : i.poster)} title={i.title} />
          {i.progress > 0 && <i class="jf-card-bar" style={{ "--p": `${i.progress * 100}%` }} />}
          {i.unplayed ? <b class="jf-card-count">{i.unplayed}</b> : i.played ? <b class="jf-card-count seen" role="img" aria-label={tr("Watched", "Vu")}><CheckIcon /></b> : null}
        </span>
        <strong>{i.title}</strong>
        <small>{i.subtitle ?? "\u00a0"}</small>
      </button>
      {onPlay && (
        <button class="jf-card-play" onClick={onPlay} aria-label={tr(`Play ${i.title}`, `Lire ${i.title}`)}>
          <PlayIcon />
        </button>
      )}
    </div>
  );
}

function Row({ title, children }: { title: string; children: ComponentChildren }) {
  return (
    <section class="jf-row">
      <h2>{title}</h2>
      <div class="jf-row-items">{children}</div>
    </section>
  );
}

export function HomePage({ open, onPlayed, idle }: { open: Open; onPlayed(): void; idle?: string }) {
  const { home, error } = useHome();
  const { start } = usePlay(onPlayed);
  useEffect(() => loadHome(), []);
  if (!home)
    return error ? (
      <div class="jf-empty">
        <strong>{error}</strong>
        <button class="jf-btn" onClick={() => loadHome(0)}>
          {tr("Try again", "Réessayer")}
        </button>
      </div>
    ) : (
      <div class="jf-empty">{tr("Reading your library…", "Lecture de ta bibliothèque…")}</div>
    );
  const none = !home.resume.length && !home.nextUp.length && !home.latest.length;
  return (
    <div class="jf-scroll">
      {idle && <p class="jf-idle">{idle}</p>}
      {none && <div class="jf-empty">{tr("Nothing here yet: add films or series to your Jellyfin server", "Rien pour l'instant : ajoute des films ou des séries à ton serveur Jellyfin")}</div>}
      <div class="jf-rows-top">
        {home.resume.length > 0 && (
          <Row title={tr("Continue watching", "Reprendre")}>
            {home.resume.map((i) => (
              <Card key={i.id} i={i} wide open={open} onPlay={() => start(i, "resume")} />
            ))}
          </Row>
        )}
        {home.nextUp.length > 0 && (
          <Row title={tr("Next up", "À suivre")}>
            {home.nextUp.map((i) => (
              <Card key={i.id} i={i} wide open={open} onPlay={() => start(i, "resume")} />
            ))}
          </Row>
        )}
      </div>
      {home.latest.map((l) => (
        <Row key={l.library.id} title={tr(`New in ${l.library.name}`, `Nouveau dans ${l.library.name}`)}>
          {l.items.map((i) => (
            <Card key={i.id} i={i} open={open} />
          ))}
        </Row>
      ))}
    </div>
  );
}

/** Where the library page was, kept while the Edge runs. */
let last: { library?: string; sort: JfSort; unplayed: boolean; search: string } = { sort: "name", unplayed: false, search: "" };

export function BrowsePage({ open }: { open: Open }) {
  const { home, error: homeError } = useHome();
  const [q, setQ] = useState(last);
  const [typed, setTyped] = useState(last.search);
  const [page, setPage] = useState<JfPage>();
  const [error, setError] = useState<string>();
  const [more, setMore] = useState(false);
  const round = useRef(0);
  useEffect(() => loadHome(), []);
  const libraries = home?.libraries ?? [];
  const library: JfLibrary | undefined = libraries.find((l) => l.id === q.library) ?? libraries[0];
  const change = (patch: Partial<typeof last>) => {
    last = { ...q, ...patch };
    setQ(last);
  };
  // Typing: search once it stops.
  useEffect(() => {
    if (typed === q.search) return;
    const t = setTimeout(() => change({ search: typed }), 350);
    return () => clearTimeout(t);
  }, [typed, q]);

  const ask = (start: number) => jfRequest<JfPage>("browse", q.search.trim() ? { search: q.search, start } : { library: library!.id, type: library!.type, sort: q.sort, unplayed: q.unplayed, start });
  const load = () => {
    if (!library && !q.search.trim()) return;
    const mine = ++round.current;
    setPage(undefined);
    setError(undefined);
    ask(0).then(
      (p) => mine === round.current && setPage(p),
      (e: Error) => mine === round.current && setError(e.message),
    );
  };
  useEffect(load, [library?.id, q.sort, q.unplayed, q.search]);

  const next = () => {
    if (!page || more || page.items.length >= page.total) return;
    const mine = round.current;
    setMore(true);
    ask(page.items.length)
      .then(
        // An empty answer ends the list, whatever the total said.
        (p) => mine === round.current && setPage({ ...page, items: [...page.items, ...p.items], total: p.items.length ? p.total : page.items.length }),
        () => {},
      )
      .finally(() => setMore(false));
  };

  const sorts: [JfSort, string][] = [
    ["name", tr("A-Z", "A-Z")],
    ["added", tr("Newest", "Récents")],
    ["year", tr("Year", "Année")],
    ["rating", tr("Rating", "Note")],
  ];
  return (
    <div class="jf-browse">
      <div class="jf-filters">
        <div class="jf-seg" role="tablist" aria-label={tr("Libraries", "Bibliothèques")}>
          {libraries.map((l) => (
            <button
              key={l.id}
              role="tab"
              aria-selected={!q.search && l.id === library?.id}
              class={!q.search && l.id === library?.id ? "on" : ""}
              onClick={() => {
                setTyped("");
                change({ library: l.id, search: "" });
              }}
            >
              {l.name}
            </button>
          ))}
        </div>
        {!q.search && (
          <>
            <div class="jf-seg" role="radiogroup" aria-label={tr("Order", "Ordre")}>
              {sorts.map(([k, label]) => (
                <button key={k} role="radio" aria-checked={q.sort === k} class={q.sort === k ? "on" : ""} onClick={() => change({ sort: k })}>
                  {label}
                </button>
              ))}
            </div>
            <button class={`jf-chip${q.unplayed ? " on" : ""}`} aria-pressed={q.unplayed} onClick={() => change({ unplayed: !q.unplayed })}>
              {tr("Not watched", "Non vus")}
            </button>
          </>
        )}
        <label class="jf-search">
          <SearchIcon />
          <input type="search" value={typed} placeholder={tr("Search", "Rechercher")} aria-label={tr("Search the library", "Rechercher dans la bibliothèque")} onInput={(e) => setTyped(e.currentTarget.value)} />
        </label>
      </div>
      {error || (homeError && !home) ? (
        <div class="jf-empty">
          <strong>{error ?? homeError}</strong>
          <button class="jf-btn" onClick={() => (home ? load() : loadHome(0))}>
            {tr("Try again", "Réessayer")}
          </button>
        </div>
      ) : !page ? (
        <div class="jf-empty">{home && !library ? tr("No library to show on this account", "Aucune bibliothèque sur ce compte") : tr("Reading your library…", "Lecture de ta bibliothèque…")}</div>
      ) : !page.items.length ? (
        <div class="jf-empty">{q.search ? tr(`Nothing found for "${q.search}"`, `Rien trouvé pour « ${q.search} »`) : tr("Nothing here", "Rien ici")}</div>
      ) : (
        <div
          class="jf-grid"
          onScroll={(e) => {
            const el = e.currentTarget;
            if (el.scrollTop + el.clientHeight * 2 > el.scrollHeight) next();
          }}
        >
          {page.items.map((i) => (
            <Card key={i.id} i={i} open={open} />
          ))}
          {page.items.length < page.total && (
            <button class="jf-btn jf-more" disabled={more} onClick={next}>
              {tr(`Show more (${page.total - page.items.length} left)`, `En voir plus (encore ${page.total - page.items.length})`)}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function DetailPage({ item, open, onPlayed, hasPlayer }: { item: JfItem; open: Open; onPlayed(): void; hasPlayer: boolean }) {
  const { toast } = useNav();
  const [d, setD] = useState<JfDetail>();
  const [error, setError] = useState<string>();
  const { start, busy } = usePlay(onPlayed);
  const round = useRef(0);
  const load = (season?: string) => {
    const mine = ++round.current;
    setError(undefined);
    jfRequest<JfDetail>("detail", { id: item.id, season }).then(
      (x) => mine === round.current && setD(x),
      (e: Error) => mine === round.current && setError(e.message),
    );
  };
  useEffect(() => {
    setD(undefined);
    load();
  }, [item.id]);

  const x: JfItem & Partial<JfDetail> = d ?? item;
  const toggle = (what: "played" | "favorite") => {
    const value = !x[what];
    mark(x, what, value).then(
      // A series watched changes every episode: read it again.
      () => (what === "played" && d?.children ? load(d.season) : setD((c) => c && { ...c, [what]: value, ...(what === "played" ? { resumeAt: 0, progress: 0 } : {}) })),
      (e: Error) => toast(e.message, "error"),
    );
  };
  // What the main button starts: a series starts its next episode, a film where it was left.
  const what: JfItem | undefined = d?.next ?? d;
  const resumes = (d?.next?.progress ?? 0) > 0 || (d?.resumeAt ?? 0) > 0;
  const group = d?.kind === "album" || d?.kind === "folder" || d?.kind === "artist" || d?.kind === "series";
  const songs = d?.kind === "album";
  const label = !d
    ? tr("Play", "Lecture")
    : d.next
      ? resumes
        ? tr(`Resume ${code(d.next)}`, `Reprendre ${code(d.next)}`)
        : tr(`Play ${code(d.next)}`, `Lire ${code(d.next)}`)
      : resumes
        ? tr(`Resume at ${clock(d.resumeAt)}`, `Reprendre à ${clock(d.resumeAt)}`)
        : tr("Play", "Lecture");
  return (
    <div class={`jf-detail${d?.children?.length ? "" : " alone"}`}>
      <div class={`jf-detail-poster${x.square ? " square" : ""}`}>
        <Picture src={pic(x.poster)} title={x.title} />
      </div>
      <div class="jf-detail-main">
        <h1>{x.title}</h1>
        <p class="jf-facts">{[...(x.kind === "episode" || x.kind === "album" || x.kind === "song" ? [x.subtitle] : []), ...(d?.facts ?? []), ...(d?.genres ?? [])].filter(Boolean).join(" · ") || "\u00a0"}</p>
        {error ? <p class="jf-problem" role="alert">{error}</p> : <p class="jf-overview">{d?.overview}</p>}
        <div class="jf-actions">
          <button class="jf-btn primary" disabled={!what || busy || !hasPlayer} onClick={() => what && start(what, resumes ? "resume" : "start")}>
            <PlayIcon />
            {label}
          </button>
          {resumes && what && (
            <button class="jf-btn" disabled={busy || !hasPlayer} onClick={() => start(what, "start")}>
              {tr("From the start", "Depuis le début")}
            </button>
          )}
          {group && (
            <button class="jf-btn icon" disabled={busy || !hasPlayer} onClick={() => start(x, "shuffle")} aria-label={tr("Shuffle", "Lecture aléatoire")}>
              <ShuffleIcon />
            </button>
          )}
          <button class="jf-btn icon" disabled={!what || busy || !hasPlayer} onClick={() => what && start(what, "last")} aria-label={tr("Add to the queue", "Ajouter à la file")}>
            <PlusIcon />
          </button>
          <button class={`jf-btn icon${x.played ? " on" : ""}`} disabled={!d} aria-pressed={x.played} onClick={() => toggle("played")} aria-label={tr("Watched", "Vu")}>
            <CheckIcon />
          </button>
          <button class={`jf-btn icon${x.favorite ? " on" : ""}`} disabled={!d} aria-pressed={x.favorite} onClick={() => toggle("favorite")} aria-label={tr("Favorite", "Favori")}>
            <HeartIcon filled={x.favorite} />
          </button>
        </div>
        {!hasPlayer && <p class="jf-soft">{tr("Open a Jellyfin app on the screen you want to watch on: it shows up here", "Ouvre une app Jellyfin sur l'écran où tu veux regarder : elle apparaît ici")}</p>}
      </div>
      {!!d?.children?.length && (
        <div class="jf-detail-list">
          {(d.seasons?.length ?? 0) > 1 && (
            <div class="jf-seg jf-seasons" role="tablist" aria-label={tr("Seasons", "Saisons")}>
              {d.seasons!.map((s) => (
                <button key={s.id} role="tab" aria-selected={s.id === d.season} class={s.id === d.season ? "on" : ""} onClick={() => load(s.id)}>
                  {s.title}
                </button>
              ))}
            </div>
          )}
          <ol class="jf-list">
            {d.children.map((c, n) => (
              <li key={c.id}>
                <button class="jf-line" onClick={() => (songs ? start(c, "start") : open(c))} disabled={songs && (busy || !hasPlayer)}>
                  {songs ? (
                    <span class="jf-line-n">{n + 1}</span>
                  ) : (
                    <span class="jf-line-pic">
                      <Picture src={pic(c.thumb ?? c.poster)} title={c.title} />
                      {c.progress > 0 && <i class="jf-card-bar" style={{ "--p": `${c.progress * 100}%` }} />}
                    </span>
                  )}
                  <span class="jf-line-text">
                    <strong>{c.title}</strong>
                    {!songs && <small>{c.kind === "episode" ? code(c) : c.subtitle}</small>}
                  </span>
                  {c.played && !songs && (
                    <span class="jf-line-seen" role="img" aria-label={tr("Watched", "Vu")}>
                      <CheckIcon />
                    </span>
                  )}
                </button>
                {!songs && (c.kind === "episode" || c.kind === "movie") && (
                  <button class="jf-key small" disabled={busy || !hasPlayer} onClick={() => start(c, "resume")} aria-label={tr(`Play ${c.title}`, `Lire ${c.title}`)}>
                    <PlayIcon />
                  </button>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

/** "S2 E4" out of an episode's second line ("The Long Night · S2 E4"). */
const code = (i: JfItem) => i.subtitle?.split(" · ").at(-1) ?? i.title;
