// P4-022 noise probe: the rat walks (full stick, no sneak, no sprint) along the open gravel, the sando's stone and the
// priest house's tiled stoop; the player's step noise:emit radii are read per surface (steady steps: the loudest third
// of each walk, after the run up) and quoted with their ratio to the tile walk. Page-side script (async function body),
// lockstep. The setup takes the priest out and puts the rat at each walk's start with cameraPlace; the walk itself is
// debug.input only. FAILS unless the steps' surfaces are gravel, concrete (stone) and tile, gravel is x1.8 of the tile
// walk and stone x0.8 (both within 3 percent), and the tile walk is the TECH.md 1.4 m (within 5 percent).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const player = () => D.state().player;
const pos = () => player().pos;
const camYaw = () => D.region('cameraYaw');
const stick = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  return [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]];
};
const steadyOf = (radii) => {
  const s = [...radii].sort((a, b) => b - a);
  const top = s.slice(0, Math.max(1, Math.ceil(s.length / 3)));
  return top.reduce((a, b) => a + b, 0) / top.length;
};
/** Walks east along z from x0 to x1 (the run up before `from`), returns the player's step radii on `surface` past `from`. */
const walk = async (name, start, from, x1, surface) => {
  D.region('cameraPlace', { feet: start, yaw: Math.PI / 2, pitch: 0.15 });
  await S.waitSim(0.6);
  const t0 = S.clock().t;
  const z = start[2];
  for (let i = 0; i < 1200; i++) {
    const p = pos();
    if (p[0] >= x1) break;
    D.input('sneak', false);
    D.input('sprint', false);
    const s = stick(1, (z - p[2]) * 3);
    D.input('move', s);
    await S.frames(1);
  }
  D.input('move', [0, 0]);
  await S.waitSim(0.4);
  const steps = D.events().filter((e) => e.type === 'noise:emit' && e.t >= t0 && (!e.data.source || e.data.source === 'player') && e.data.kind === 'step' && e.data.pos[0] >= from);
  const on = steps.filter((e) => e.data.surface === surface);
  const other = steps.filter((e) => e.data.surface !== surface).map((e) => `${e.data.surface}@${e.data.pos[0].toFixed(2)}`);
  const radii = on.map((e) => e.data.radius);
  const steady = radii.length ? steadyOf(radii) : 0;
  log.push(`${name}: ${on.length} steps on ${surface} (others ${other.join(' ') || 'none'}), radii ${radii.map((r) => r.toFixed(3)).join(' ')}, steady ${steady.toFixed(3)} m, speed ${player().speed?.toFixed?.(2) ?? '-'}`);
  return { n: on.length, steady, other };
};
try {
  D.timeScale(1);
  if (D.state().region !== 'inari_shrine') return { ok: false, reason: 'region is not inari_shrine', log };
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  D.region('aiRemove', { id: 'priest' });
  await S.waitSim(0.3);
  const gravel = await walk('gravel (north strip)', [9.0, 0, 8.65], 10.0, 12.5, 'gravel');
  const stone = await walk('stone (the east sando)', [15.75, 0.015, 5.0], 16.6, 19.6, 'concrete');
  const tile = await walk("tile (the priest house's stoop)", [15.3, 0, 9.05], 16.3, 17.5, 'tile');
  const bad = [];
  for (const [k, r] of Object.entries({ gravel, stone, tile })) if (r.n < 3) bad.push(`${k}: only ${r.n} steps on its surface`);
  const TILE_WALK = 1.4;
  const gR = gravel.steady / tile.steady;
  const sR = stone.steady / tile.steady;
  if (Math.abs(tile.steady / TILE_WALK - 1) > 0.05) bad.push(`tile walk ${tile.steady.toFixed(3)} m, not 1.4 m`);
  if (Math.abs(gR / 1.8 - 1) > 0.03) bad.push(`gravel x${gR.toFixed(3)} of tile, not x1.8`);
  if (Math.abs(sR / 0.8 - 1) > 0.03) bad.push(`stone x${sR.toFixed(3)} of tile, not x0.8`);
  const summary = {
    gravel: +gravel.steady.toFixed(3),
    stone: +stone.steady.toFixed(3),
    tile: +tile.steady.toFixed(3),
    gravelVsTile: +gR.toFixed(3),
    stoneVsTile: +sR.toFixed(3),
    priestHearsGravelWalk: +(gravel.steady * 1.25).toFixed(2),
  };
  log.push(`walk steps: gravel ${summary.gravel} m (x${summary.gravelVsTile} of tile), stone ${summary.stone} m (x${summary.stoneVsTile}), tile ${summary.tile} m; the priest (ears x1.25) hears a gravel walk ${summary.priestHearsGravelWalk} m off`);
  return { ok: bad.length === 0, reason: bad.join('; '), log, summary };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
