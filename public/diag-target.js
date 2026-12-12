const FPS = 144;
// rAF timestamps can alternate between 6.9 and 7.0 ms on a 144 Hz display.
const FRAME_LIMIT = 1000 / FPS + 0.1;

export function meets144(t) {
  return t.frames > 0 && t.elapsedMs > 0 && t.battleActive && !t.invalid && !t.hiddenFrames &&
    t.frames * 1000 >= FPS * t.elapsedMs && t.frameMs.p99 > 0 &&
    t.frameMs.p99 <= FRAME_LIMIT && t.hitches100 === 0;
}

export function assess4k144(game, system, interrupted) {
  const ultra = game.tiers.filter((t) => t.id === 'ultra');
  const reasons = [];
  if (interrupted || ultra.some((t) => t.invalid || t.hiddenFrames)) reasons.push('The test was interrupted.');
  if (!(system?.refresh?.hz > 0 && 1000 / system.refresh.hz <= FRAME_LIMIT))
    reasons.push(`Browser refresh: ${system?.refresh?.hz ?? 'unknown'} Hz. Select 144 Hz or higher in display settings.`);
  if (system?.screen?.physicalWidth !== 3840 || system?.screen?.physicalHeight !== 2160)
    reasons.push('The display was not measured at 3840 x 2160.');
  if (!ultra.some((t) => !t.worstCase) || !ultra.some((t) => t.worstCase) || game.stress?.towersAdded !== 16)
    reasons.push('Both Ultra crowd tests and the 16-tower setup are required.');
  for (const t of ultra) {
    const name = t.worstCase ? 'Max crowd' : 'Standard crowd';
    if (!t.battleActive || !(t.frames > 0 && t.elapsedMs > 0)) reasons.push(`${name}: no complete active battle sample.`);
    if (t.spawned !== (t.worstCase ? 600 : 220)) reasons.push(`${name}: incomplete starting crowd.`);
    if (!t.native4k) reasons.push(`${name}: rendered at ${t.canvas?.width ?? '?'} x ${t.canvas?.height ?? '?'}, or resized during the sample. Use full screen.`);
  }
  const status = reasons.length ? 'unverified' : ultra.every(meets144) ? 'passed' : 'missed';
  return { status, reasons, fps: FPS, frameBudgetMs: 1000 / FPS };
}
