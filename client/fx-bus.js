// The shared mailbox between the game systems and the online module.
// Offline it does nothing. Online, the host's browser is the referee:
//   - a guest asks for a change with `ask(type, data)`; the host receives it through `on('ask:type')`
//   - the host announces what happened with `tell(type, data)`; every guest receives it through `on(type)`
//   - `tell` also keeps a log so a player who joins late can be caught up
export const bus = {
  online: false, host: false, my: 0, log: [], h: {}, out: null,
  get guest() { return this.online && !this.host; },
  on(t, f) { (this.h[t] ||= []).push(f); },
  fire(t, d, from) { for (const f of this.h[t] || []) f(d, from); },
  ask(t, d = {}) { if (this.online && !this.host) this.out?.({ t: 'w', k: 'ask:' + t, d, to: 'host' }); else this.fire('ask:' + t, d, this.my); },
  // `key` lets a newer message replace an older one in the late-join log (e.g. the stockpile only needs its latest value)
  tell(t, d, keep = true, key = null) {
    if (!this.online || !this.host) return;
    if (keep) this.record(t, d, key);
    this.out?.({ t: 'w', k: t, d, to: 'all', kp: keep ? 1 : 0, key });
  },
  // guests keep the same log, so whoever takes over as host can still catch up late joiners
  record(t, d, key = null) { const e = [t, d, key]; const i = key ? this.log.findIndex((x) => x[2] === key) : -1; if (i >= 0) this.log[i] = e; else this.log.push(e); },
  // fast-changing state (health, progress, bot positions) rides in the host's snapshot instead of as events
  snaps: [],
  reg(k, pack, apply) { this.snaps.push([k, pack, apply]); },
  snapOut() { const o = {}; for (const [k, p] of this.snaps) { const v = p(); if (v !== undefined) o[k] = v; } return o; },
  snapIn(o) { if (o) for (const [k, , a] of this.snaps) if (o[k] !== undefined) a(o[k]); },
  reset() { this.log.length = 0; },
};
