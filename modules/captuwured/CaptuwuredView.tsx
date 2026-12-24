// Edge side of Captuwured: what it does now, its buttons, and the latest captures.
import type { ComponentChildren } from "preact";
import { useCallback, useEffect, useReducer, useRef, useState } from "preact/hooks";
import { tr, useLang } from "../../apps/widget/src/i18n.ts";
import { useNav } from "../../apps/widget/src/shell/nav.ts";
import "./captuwured.css";
import { CaptureSheet, CaptureTile } from "./Capture.tsx";
import { AlertIcon, CaptuwuredIcon, ClipIcon, DoneIcon, EnlargeIcon, ShotIcon, StartIcon, StopIcon } from "./icons.tsx";
import { order, useCaptuwured, useStrays } from "./store.ts";
import type { Capture, LinkState, Status } from "./types.ts";
import { buttonState, kept, type Phase, type Presses } from "./viewlogic.ts";

const HOLD_MS = 700;

/** Draws again a few times a second while a button has something to say, which ends with time. */
function useClock(on: boolean) {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => tick(undefined), 200);
    return () => clearInterval(t);
  }, [on]);
}

function headline(s: Status | null): { tone: "on" | "off" | "bad"; title: string; line: string } {
  if (s?.error) return { tone: "bad", title: tr("Captuwured can't record", "Captuwured ne peut pas enregistrer"), line: s.error };
  if (!s?.running) return { tone: "off", title: tr("Captuwured is starting", "Captuwured démarre"), line: "" };
  if (s.recording)
    return {
      tone: "on",
      title: s.game ?? tr("Main screen", "Écran principal"),
      line: s.seconds ? tr(`Keeps the last ${kept(s.seconds, tr)}`, `Garde les ${kept(s.seconds, tr)} qui précèdent`) : tr("Recording", "Enregistrement en cours"),
    };
  if (s.game) return { tone: "off", title: s.game, line: tr("Not recording", "Pas d'enregistrement en cours") };
  return { tone: "off", title: tr("No game running", "Aucun jeu lancé"), line: tr("Not recording", "Pas d'enregistrement en cours") };
}

function Face({ phase, icon, label, line }: { phase: Phase; icon: ComponentChildren; label: string; line?: string }) {
  return (
    <>
      <span class="cu-act-icon">{phase === "saved" ? <DoneIcon /> : phase === "failed" || phase === "silent" ? <AlertIcon /> : icon}</span>
      <span class="cu-act-text" aria-live="polite">
        <b>{label}</b>
        {line ? <small>{line}</small> : null}
      </span>
    </>
  );
}

function phaseLine(phase: Phase, message: string | undefined, working: string, rest?: string): string | undefined {
  if (phase === "working") return working;
  if (phase === "saved") return tr("Saved", "Enregistré");
  if (phase === "failed") return message;
  if (phase === "silent") return tr("No answer", "Pas de réponse");
  return rest;
}

function Action({ presses, button, icon, label, class: cls = "" }: { presses: Presses; button: "clip" | "screenshot"; icon: ComponentChildren; label: string; class?: string }) {
  const { phase, message } = buttonState(presses[button], Date.now());
  return (
    <button class={`cu-act ${cls}`} data-phase={phase} disabled={phase === "working"} onClick={() => order(button)}>
      <Face phase={phase} icon={icon} label={label} line={phaseLine(phase, message, tr("Saving…", "Enregistrement…"))} />
    </button>
  );
}

/** The enlarged screenshots (hotsampling): the game's window grows for a moment, so there is nothing to enlarge without a game. */
function Enlarged({ presses, factors, game }: { presses: Presses; factors: number[]; game: boolean }) {
  const { factor, plain } = presses.hotsample;
  const { phase, message } = buttonState(presses.hotsample, Date.now());
  const line =
    phase === "saved" && plain
      ? tr("Saved, but the game stayed at its size", "Enregistrée, mais le jeu est resté à sa taille")
      : phaseLine(phase, message, tr("Saving…", "Enregistrement…"), game ? tr("Larger than the screen", "Plus grande que l'écran") : tr("Needs a game running", "Il faut un jeu lancé"));
  return (
    <div class="cu-act cu-enlarged" role="group" aria-label={tr("Enlarged screenshot", "Capture agrandie")} data-phase={phase}>
      <div class="cu-enlarged-head">
        <Face phase={plain && phase === "saved" ? "idle" : phase} icon={<EnlargeIcon />} label={tr("Enlarged", "Agrandie")} line={line} />
      </div>
      <div class="cu-factors">
        {factors.map((f) => (
          <button
            key={f}
            class={`cu-factor${phase !== "idle" && f === factor ? " on" : ""}`}
            disabled={!game || phase === "working"}
            aria-label={tr(`Enlarged screenshot, ${f} times`, `Capture agrandie ${f} fois`)}
            onClick={() => order("hotsample", { factor: f })}
          >
            ×{f}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Stopping loses what is kept: it takes a hold, which shows. From the keyboard, a key press, as the islands' buttons. */
function Stop({ phase, message }: { phase: Phase; message?: string }) {
  const timer = useRef<number>();
  const [holding, setHolding] = useState(false);
  useEffect(() => () => clearTimeout(timer.current), []);
  const stop = () => phase !== "working" && order("recording", { on: false });
  const end = () => {
    clearTimeout(timer.current);
    setHolding(false);
  };
  return (
    <button
      class={`cu-act cu-hold${holding ? " holding" : ""}`}
      data-phase={phase}
      disabled={phase === "working"}
      style={{ "--cu-hold": `${HOLD_MS}ms` }}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (e.button) return;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* a pointer the browser does not know (synthetic): the hold still works */
        }
        end();
        setHolding(true);
        timer.current = window.setTimeout(() => {
          setHolding(false);
          stop();
        }, HOLD_MS);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !e.repeat && stop()}
    >
      <Face phase={phase} icon={<StopIcon />} label={tr("Stop", "Arrêter")} line={phaseLine(phase, message, tr("Stopping…", "Arrêt…"), tr("Hold to stop", "Reste appuyé"))} />
    </button>
  );
}

function Recording({ presses, on }: { presses: Presses; on: boolean }) {
  const { phase, message } = buttonState(presses.recording, Date.now());
  if (on) return <Stop key="stop" phase={phase} message={message} />;
  return (
    <button key="start" class="cu-act" data-phase={phase} disabled={phase === "working"} onClick={() => order("recording", { on: true })}>
      <Face phase={phase} icon={<StartIcon />} label={tr("Start", "Lancer")} line={phaseLine(phase, message, tr("Starting…", "Lancement…"), tr("Recording", "L'enregistrement"))} />
    </button>
  );
}

function Closed({ link }: { link: Exclude<LinkState, "open"> }) {
  return (
    <div class="cu-closed">
      <span class="cu-mark">
        <CaptuwuredIcon />
      </span>
      {link === "closed" ? (
        <>
          <h1>{tr("Captuwured is not running", "Captuwured n'est pas lancé")}</h1>
          <p>
            {tr(
              "Start it on the PC, this screen follows by itself. Already running? Update it, then check that Control from other devices is on in its Settings, under General.",
              "Lance-le sur le PC, cet écran suivra tout seul. Déjà lancé ? Mets-le à jour, puis vérifie que Contrôle depuis d'autres appareils est activé dans ses Réglages, page Général.",
            )}
          </p>
        </>
      ) : (
        <>
          <h1>{tr("This Edge needs an update", "Cet Edge a besoin d'une mise à jour")}</h1>
          <p>{tr("Captuwured on this PC is newer than this Edge.", "Le Captuwured de ce PC est plus récent que cet Edge.")}</p>
        </>
      )}
    </div>
  );
}

export function CaptuwuredView() {
  useLang();
  const { toast } = useNav();
  const { state, presses } = useCaptuwured();
  // The capture itself: it stays on screen when a newer one pushes it out of the latest.
  const [capture, setCapture] = useState<Capture>();
  useStrays(useCallback((message: string) => toast(message, "error"), []));
  const now = Date.now();
  useClock(Object.values(presses).some((p) => buttonState(p, now).phase !== "idle"));
  const open = state?.link === "open";
  useEffect(() => {
    if (!open) setCapture(undefined);
  }, [open]);

  if (!state) return <div class="cu-view" />;
  if (state.link !== "open")
    return (
      <div class="cu-view">
        <Closed link={state.link} />
      </div>
    );

  const head = headline(state.status);
  return (
    <div class="cu-view">
      <div class="cu-page" inert={!!capture}>
        <header class="cu-head" data-tone={head.tone}>
          <span class="cu-mark">
            <CaptuwuredIcon />
          </span>
          <div>
            <h1>{head.title}</h1>
            {head.line ? (
              <p>
                <i class="cu-dot" />
                {head.line}
              </p>
            ) : null}
          </div>
        </header>
        <div class={`cu-acts${state.factors.length ? " cu-acts-4" : ""}`}>
          <Action presses={presses} button="clip" icon={<ClipIcon />} label={tr("Clip", "Clip")} class="cu-main" />
          <Action presses={presses} button="screenshot" icon={<ShotIcon />} label={tr("Screenshot", "Capture")} />
          {state.factors.length ? <Enlarged presses={presses} factors={state.factors} game={!!state.status?.game} /> : null}
          <Recording presses={presses} on={!!state.status?.recording} />
        </div>
        <section class="cu-latest" aria-label={tr("Latest captures", "Dernières captures")}>
          {state.recent.length ? (
            <div class="cu-row">
              {state.recent.map((c) => (
                <CaptureTile key={c.media} capture={c} onOpen={() => setCapture(c)} />
              ))}
            </div>
          ) : (
            <p class="cu-none">{tr("Your latest clips and screenshots will show here", "Tes derniers clips et captures s'afficheront ici")}</p>
          )}
        </section>
      </div>
      {capture ? <CaptureSheet key={capture.media} capture={capture} onClose={() => setCapture(undefined)} /> : null}
    </div>
  );
}
