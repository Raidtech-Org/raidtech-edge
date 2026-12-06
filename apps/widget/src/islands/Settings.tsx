/** The Edge Islands' card in the control panel: how they behave, which Edges show one, and the recent pop-ups. */
import type { ComponentChildren } from "preact";
import type { IslandSettings } from "@raidtech/protocol";
import { useAllAddons } from "../addons.ts";
import { locale, tr } from "../i18n.ts";
import { useModules } from "../modules/registry.ts";
import { useNav } from "../shell/nav.ts";
import { LeadingDot } from "./Host.tsx";
import { clearRecentIslands, saveIslandSettings, useIslandStore } from "./store.ts";

function Toggle({ on, label, onChange }: { on: boolean; label: string; onChange(on: boolean): void }) {
  return (
    <button class={`cp-switch${on ? " on" : ""}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}>
      <span />
    </button>
  );
}

function Row({ title, desc, children }: { title: string; desc?: string; children: ComponentChildren }) {
  return (
    <div class="cp-row">
      <div class="cp-row-text">
        <strong>{title}</strong>
        {desc && <small>{desc}</small>}
      </div>
      {children}
    </div>
  );
}

export function IslandSettingsCard({ onClose }: { onClose(): void }) {
  const { settings: s, recent } = useIslandStore();
  const { all } = useModules();
  const addons = useAllAddons();
  const { toast } = useNav();
  const set = (patch: Partial<IslandSettings>) => saveIslandSettings(patch).catch((e: Error) => toast(e.message, "error"));
  const sources = [
    ...all.filter((m) => m.useIsland || m.Island).map((m) => ({ id: m.id, name: m.name })),
    ...addons.filter((a) => a.useIsland).map((a) => ({ id: a.id, name: a.tab.label() })),
  ];
  const time = (at: number) => new Date(at).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

  return (
    <section class="cp-card cp-settings cp-islands">
      <h3>Edge Islands</h3>
      <Row
        title={tr("Turn on Edge Island", "Activer Edge Island")}
        desc={tr(
          "Islands sit at the top and slide away from buttons and text. As many as fit show side by side, compact; the others wait as small dots.",
          "Les Islands se placent en haut et s'écartent des boutons et du texte. Autant que possible s'affichent côte à côte, compactes ; les autres attendent en petites pastilles.",
        )}
      >
        <Toggle on={s.enabled} label={tr("Turn on Edge Island", "Activer Edge Island")} onChange={(enabled) => set({ enabled })} />
      </Row>
      <Row title={tr("Animations", "Animations")} desc={tr("Lite mode turns them off too.", "Le mode léger les coupe aussi.")}>
        <Toggle on={s.animations} label={tr("Animations", "Animations")} onChange={(animations) => set({ animations })} />
      </Row>
      <Row
        title={tr("Quiet while playing", "Calme pendant le jeu")}
        desc={tr("While a game runs, only calls, alerts and the game's own islands show.", "Pendant un jeu, seuls les appels, les alertes et les Islands du jeu s'affichent.")}
      >
        <Toggle on={s.quietInGame} label={tr("Quiet while playing", "Calme pendant le jeu")} onChange={(quietInGame) => set({ quietInGame })} />
      </Row>
      {sources.map((m) => (
        <Row key={m.id} title={m.name} desc={tr("Shows its island", "Affiche son Island")}>
          <Toggle
            on={!s.muted.includes(m.id)}
            label={m.name}
            onChange={(on) => set({ muted: on ? s.muted.filter((x) => x !== m.id) : [...s.muted, m.id] })}
          />
        </Row>
      ))}

      <div class="cp-islands-recent-head">
        <h3>{tr("Recent", "Récentes")}</h3>
        {recent.length > 0 && (
          <button class="hub-panel-btn" onClick={clearRecentIslands}>
            {tr("Clear", "Effacer")}
          </button>
        )}
      </div>
      {recent.length === 0 ? (
        <p class="cp-islands-empty">{tr("The pop-ups that went by show here.", "Les pop-ups passées s'affichent ici.")}</p>
      ) : (
        <ul class="cp-islands-recent">
          {recent.map((r) => (
            <li key={r.id}>
              <button
                onClick={() => {
                  onClose();
                  r.open();
                }}
              >
                <span class="cp-islands-pic">
                  <LeadingDot l={r.leading} />
                </span>
                <span class="cp-islands-text">
                  <strong>{r.title}</strong>
                  {r.subtitle && <small>{r.subtitle}</small>}
                </span>
                <time>{time(r.at)}</time>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
