// Injected before the widget loads: answers the "update" module itself, so the demo can show a whole
// hub update (check, release notes, download, restart) without a real release. The version survives
// the reload in sessionStorage. window.__demoHello() plays the restarted hub's hello.
(() => {
  const FROM = "0.16.25";
  const TO = "0.16.26";
  const ver = () => sessionStorage.getItem("demo-ver") || FROM;
  const NOTES = [{ version: TO, en: "### What's new\n- Styles in the Store: a shape, a material and an effect for the Edge Islands\n- Install a style, then tap Activate\n- Small fixes" }];
  let st = { current: ver(), available: false, canInstall: true, phase: "idle" };
  if (ver() === TO) st = { ...st, latest: TO, checkedAt: Date.now() };
  let sock;

  const Real = window.WebSocket;
  class DemoSocket extends Real {
    constructor(...a) {
      super(...a);
      sock = this;
    }
    set onmessage(fn) {
      super.onmessage = (ev) => {
        let m;
        try { m = JSON.parse(ev.data); } catch { return fn(ev); }
        if (m.t === "hello") { m.hubVersion = ver(); return fn({ data: JSON.stringify(m) }); }
        if (m.t === "evt" && m.module === "update") return;
        fn(ev);
      };
      this._fn = fn;
    }
    get onmessage() { return this._fn; }
    send(d) {
      let m;
      try { m = JSON.parse(d); } catch { return super.send(d); }
      if (m.module !== "update") return super.send(d);
      setTimeout(() => {
        this._fn({ data: JSON.stringify({ t: "res", id: m.id, ok: true, data: m.action === "install" ? null : st }) });
        if (m.action === "check") check();
        if (m.action === "install") install();
      }, 60);
    }
  }
  window.WebSocket = DemoSocket;

  const emit = () => sock && sock._fn && sock._fn({ data: JSON.stringify({ t: "evt", module: "update", event: "state", payload: st }) });
  const set = (p) => { st = { ...st, ...p }; emit(); };

  function check() {
    set({ phase: "checking" });
    setTimeout(() => (ver() === TO ? set({ phase: "idle", latest: TO, checkedAt: Date.now() }) : set({ phase: "idle", latest: TO, available: true, checkedAt: Date.now(), notes: NOTES })), 1400);
  }
  function install() {
    const t0 = Date.now();
    set({ phase: "downloading", progress: 0 });
    const tick = setInterval(() => {
      const p = Math.min(1, (Date.now() - t0) / 3200);
      set({ progress: p });
      if (p >= 1) {
        clearInterval(tick);
        set({ phase: "installing" });
        setTimeout(() => {
          sessionStorage.setItem("demo-ver", TO);
          // The restarted hub greets with its new version: the widget reloads on it.
          sock._fn({ data: JSON.stringify({ t: "hello", hubVersion: TO, lang: document.documentElement.lang || "en", modules: [] }) });
        }, 1800);
      }
    }, 120);
  }

  document.addEventListener("DOMContentLoaded", () => {
    const s = document.createElement("style");
    s.textContent = "*{cursor:none!important}";
    document.head.appendChild(s);
  });
})();
