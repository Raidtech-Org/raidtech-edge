// Demo stand-in for the built-in System module: a made-up PC with a CPU that moves a bit.
"use strict";

const GB = 1024 ** 3;
const started = Date.now() - (3 * 3600 + 27 * 60) * 1000;
let t = 0;
let ctx;
let timer;

function sample() {
  t++;
  const cpu = Math.round((24 + 9 * Math.sin(t / 2.3) + 6 * Math.sin(t * 1.7) + Math.random() * 4) * 10) / 10;
  return {
    cpu,
    memTotal: 32 * GB,
    memUsed: Math.round((13.4 + 0.3 * Math.sin(t / 3)) * GB),
    uptime: Math.round((Date.now() - started) / 1000),
    hostname: "XENEON-RIG",
  };
}

const mod = {
  info: { id: "system", name: "System", version: "0.1.0" },
  start(c) {
    ctx = c;
  },
  stop() {
    clearInterval(timer);
  },
  onClientsChanged(n) {
    if (n > 0 && !timer) timer = setInterval(() => ctx.broadcast("stats", sample()), 2000);
    else if (n === 0 && timer) {
      clearInterval(timer);
      timer = undefined;
    }
  },
  handle(action) {
    if (action === "stats") return sample();
    return null;
  },
};
module.exports = { default: mod };
