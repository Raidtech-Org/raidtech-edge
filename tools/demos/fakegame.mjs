// Stand-in for ARC Raiders' Stream Deck pipe: a scripted raid for the demo.
// Pipe \\.\pipe\arc-raiders-demo; scripted moments over HTTP: GET http://localhost:47841/<name>.
import http from "node:http";
import net from "node:net";

const PIPE = "\\\\.\\pipe\\arc-raiders-demo";
const ID = { health: 1, shield: 2, flashlight: 3, stamina: 4, encumbrance: 5, facing: 6, ammo: 7, ammoReserve: 8, inMatch: 9, playerStatus: 0x0b, pingAudience: 0x0c, emoteLoudness: 0x0d, partyVoice: 0x0e, partyOpen: 0x0f, proximityVoice: 0x10, proximityOpen: 0x11, cameraActive: 0x12, hud: 0x18 };
const WIDE = new Set(["ammo", "ammoReserve"]);
const EMOTES = ["DontShoot_00", "Sorry_00", "No_00", "CantHearYou_00", "JustStop_00", "Greet_00", "Yes_00", "Thanks_00"];

const s = { health: 100, shield: 100, flashlight: 0, stamina: 100, encumbrance: 44, facing: 40, ammo: 30, ammoReserve: 210, inMatch: 1, playerStatus: 1, pingAudience: 0, emoteLoudness: 0, partyVoice: 3, partyOpen: 0, proximityVoice: 3, proximityOpen: 0, cameraActive: 0, hud: 0 };
const clients = new Set();

const frame = (k) => (WIDE.has(k) ? Buffer.from([4, 3, ID[k], s[k] & 0xff, s[k] >> 8]) : Buffer.from([3, 2, ID[k], s[k]]));
function set(k, v) {
  v = Math.round(v);
  if (s[k] === v) return;
  s[k] = v;
  for (const c of clients) c.write(frame(k));
}

net.createServer((c) => {
  clients.add(c);
  for (const k of Object.keys(ID)) c.write(frame(k));
  EMOTES.forEach((e, i) => { const b = Buffer.from(e); c.write(Buffer.concat([Buffer.from([6, b.length + 1, i]), b])); });
  let buf = Buffer.alloc(0);
  c.on("data", (d) => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 2 && buf.length >= 2 + buf[1]) {
      const [type, , a, b] = buf;
      if (type === 1 && b === 1 && a === 0x02) set("flashlight", s.flashlight ? 0 : 1);
      if (type === 1 && a === 0x06) set("partyVoice", b ? 4 : 3);
      if (type === 1 && a === 0x07) set("proximityVoice", b ? 4 : 3);
      if (type === 1 && b === 1 && a === 0x0c) set("hud", (s.hud + 1) % 4);
      buf = buf.subarray(2 + buf[1]);
    }
  });
  c.on("close", () => clients.delete(c));
  c.on("error", () => {});
}).listen(PIPE);

// Running around: stamina drains in sprints and comes back, the heading turns.
let sprint = false, t = 0;
setInterval(() => {
  t++;
  if (t % 40 === 0) sprint = !sprint;
  set("stamina", Math.max(8, Math.min(100, s.stamina + (sprint ? -3.2 : 4))));
  set("facing", (s.facing + (sprint ? 1 : 3)) % 256);
}, 80);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function ramp(k, to, ms, steps = 12) {
  const from = s[k];
  for (let i = 1; i <= steps; i++) { set(k, from + ((to - from) * i) / steps); await sleep(ms / steps); }
}
const moments = {
  async fire() {
    for (const burst of [4, 3, 2]) {
      for (let i = 0; i < burst; i++) { set("ammo", s.ammo - 1); await sleep(110); }
      await sleep(380);
    }
  },
  async hit() {
    await ramp("shield", 55, 500, 6);
    await sleep(250);
    await ramp("shield", 12, 400, 5);
    await ramp("health", 72, 450, 6);
  },
  async reload() {
    await sleep(900);
    const need = 30 - s.ammo;
    set("ammoReserve", s.ammoReserve - need);
    set("ammo", 30);
  },
  async heal() {
    await ramp("shield", 100, 1600, 16);
  },
};

http.createServer((req, res) => {
  const m = moments[req.url.slice(1)];
  if (m) m();
  res.writeHead(m ? 200 : 404, { "access-control-allow-origin": "*" });
  res.end(m ? "ok" : "unknown");
}).listen(47841, () => console.log("fake game ready"));
