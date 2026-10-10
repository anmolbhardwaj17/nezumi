// P2-027, after den_shop_wardrobe.js and a page reload: the save kept the purchase and what Haru wears (10 cheese, the
// sunglasses owned and on the eyes), and in gameplay (M01, Haru off his nest, a still camera in front of him) he wears them
// (playerInfo and shot shop_gameplay_sunglasses). Page-side: the body of an async function.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
try {
  const sv = D.mission('save');
  note(`after reload: cheese ${sv.cheese}, owned ${JSON.stringify(sv.cosmetics.owned)}, equipped ${JSON.stringify(sv.cosmetics.equipped)}`);
  if (sv.cheese !== 10) return fail(`cheese after reload ${sv.cheese}`);
  if (!sv.cosmetics.owned.includes('sunglasses')) return fail('the sunglasses are not owned after a reload');
  if (sv.cosmetics.equipped.eyes !== 'sunglasses') return fail('the sunglasses are not worn after a reload');
  await D.startMission('M01');
  await S.until('M01 running', () => D.mission('state').status === 'running', 20);
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 5);
  const info = D.region('playerInfo');
  note(`M01: cosmetics on the rat ${JSON.stringify(info.cosmetics)}`);
  if (info.cosmetics.eyes !== 'sunglasses') return fail(`in gameplay the rat does not wear the sunglasses (${JSON.stringify(info.cosmetics)})`);
  // Haru gets off his nest (a short walk, input only), then a still camera in front of him shows his face in play: the
  // follow camera sits behind him, where the lenses do not show.
  for (let i = 0; i < 30; i++) {
    D.mission('skipDialogue');
    await S.frames(2);
  }
  D.input('move', [0, 1]);
  await S.waitSim(0.7);
  D.input('move', [0, 0]);
  await S.until('Haru standing still on the floor', () => D.state().player.grounded && D.state().player.ratState === 'idle', 4);
  await S.waitSim(0.6);
  const p = D.state().player;
  const yaw = p.yaw - 0.3;
  D.hud(false);
  D.setCamera({ pos: [p.pos[0] + Math.sin(yaw) * 0.42, p.pos[1] + 0.13, p.pos[2] + Math.cos(yaw) * 0.42], target: [p.pos[0], p.pos[1] + 0.05, p.pos[2]] });
  await S.frames(2);
  note(`gameplay shot: rat at ${p.pos.map((n) => +n.toFixed(2))} yaw ${p.yaw.toFixed(2)}, mission ${D.mission('state').status}, cosmetics ${JSON.stringify(D.region('playerInfo').cosmetics)}`);
  if (D.region('playerInfo').cosmetics.eyes !== 'sunglasses') return fail('the sunglasses came off in play');
  await S.shot('shop_gameplay_sunglasses');
  D.hud(true);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
