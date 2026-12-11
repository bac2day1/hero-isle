// Opt-in only: measure the real match without changing resolution, FX or the game clock.
const panel = document.createElement('div');
panel.style.cssText = 'position:fixed;right:10px;bottom:40px;z-index:100;max-width:min(310px,90vw);border-radius:8px;background:#102238;color:#fff;padding:6px 9px;font:13px/1.5 system-ui';
const button = document.createElement('button'), result = document.createElement('output');
button.textContent = 'Measure 60 seconds';
result.style.display = 'block';
panel.append(button, result);
document.body.append(panel);

button.onclick = () => {
  const game = window.__combat, gfx = window.__gfx, canvas = document.querySelector('#stage canvas');
  if (!game?.on || !gfx || !canvas) { result.textContent = 'Start a battle first.'; return; }
  button.disabled = true;
  const gaps = [], issues = new Set();
  let start, last, nextCheck = 0, peak = 0, minSeats = 8, maxPing = 0;
  const visibility = () => { if (document.hidden) issues.add('tab hidden'); };
  const lost = () => issues.add('graphics context lost');
  document.addEventListener('visibilitychange', visibility);
  canvas.addEventListener('webglcontextlost', lost);
  visibility();
  const check = () => {
    const info = gfx.info(), net = window.__net?.state;
    if (info.q !== 'ultra' || info.rt[0] !== 3840 || info.rt[1] !== 2160) issues.add('not 3840 x 2160 Ultra');
    const seats = net?.dedicated && net.netMode === 'lan' && net.phase === 'run' && !net.reconnecting && !game.run.over
      ? game.players.filter((p) => net.players.some((s) => !s.away && s.id === p.nid)).length : 0;
    minSeats = Math.min(minSeats, seats);
    if (seats !== 8) issues.add('not eight active LAN seats');
    maxPing = Math.max(maxPing, net?.ping || 0);
    peak = Math.max(peak, game.state.live);
    return info;
  };
  const tick = (t) => {
    start ??= t;
    if (last !== undefined) gaps.push(t - last);
    last = t;
    if (t >= nextCheck) {
      check(); nextCheck = t + 1000;
      button.textContent = `Measuring: ${Math.max(0, Math.ceil((60000 - t + start) / 1000))}s`;
    }
    if (t - start < 60000) { requestAnimationFrame(tick); return; }
    const info = check();
    document.removeEventListener('visibilitychange', visibility);
    canvas.removeEventListener('webglcontextlost', lost);
    gaps.sort((a, b) => a - b);
    const avg = 1000 * gaps.length / (t - start), p99 = gaps[Math.ceil(gaps.length * 0.99) - 1], worst = gaps.at(-1);
    const summary = `${avg.toFixed(1)} fps | 99% within ${p99.toFixed(2)} ms | worst ${worst.toFixed(1)} ms`;
    const details = [
      'Hero Isle - local frame capture', summary,
      `${info.rt[0]} x ${info.rt[1]}, ${info.q}; ${info.gpu}`,
      `${gaps.length} intervals in ${((t - start) / 1000).toFixed(1)}s; ${gaps.filter((v) => v > 50).length} over 50 ms`,
      `Minimum active LAN seats ${minSeats}; peak sampled live mobs ${peak}; highest sampled ping ${maxPing} ms`,
      `Conditions: ${[...issues].join('; ') || '8 LAN seats, Ultra 4K, visible'}`,
      'Browser animation intervals, not a physical display scanout test. Inspect tearing and blackouts on-screen.',
    ];
    const a = document.createElement('a');
    a.textContent = 'Save this sample'; a.style.color = '#a8e8ff';
    a.href = 'data:text/plain;charset=utf-8,' + encodeURIComponent(details.join('\n'));
    a.download = 'hero-isle-frame-sample.txt';
    result.replaceChildren(`${summary}. ${[...issues].join('; ')} `, a);
    button.textContent = 'Measure another minute'; button.disabled = false;
  };
  result.textContent = 'Keep the battle visible. No quality settings are changed.';
  requestAnimationFrame(tick);
};
