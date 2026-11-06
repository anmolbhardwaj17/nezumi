// P6-017 M43 close-ups at rat height for the art reviewer (page side: the body of an async function; lockstep): frosted glass, brushed
// steel, a cage tag, a floor drain, fur tufts. Staging: the staff are taken out, the gas clock held safe, the rat placed, a fixed lens.
const D = window.__nezumi.debug;
const S = window.__sim;
const P = Math.PI;
const M = () => D.mission('state');
const until = (what, fn, simSec = 20) => S.until(what, fn, simSec);
const log = [];
  // Close-ups at rat height of the surfaces the art reviewer checks (the follow camera; staff out, the clock held safe).
  for (const id of ['kujo_lab_n', 'kujo_hood', 'kujo_aisle', 'kujo_north']) D.region('aiRemove', { id });
  await until('the duct step', () => {
    D.mission('skipDialogue');
    return M().objective?.id === 'm43_duct';
  }, 30);
  D.region('gasCycle', { seek: 'safe', id: 'gas_south', at: 0.1, hold: true });
  D.region('aiCones', { on: false });
  // [name, the rat's feet, a rat height lens, what it looks at]
  const shots = [
    ['m43_beat5_close_frosted', [12.7, 0, 3.5], [11.5, 0.16, 3.42], [12.4, 0.3, 3.06]],
    ['m43_beat5_close_steel', [9.75, 0, 4.2], [9.72, 0.14, 4.0], [10.2, 0.45, 4.5]],
    ['m43_beat5_close_tag', [17.75, 0, 3.25], [17.5, 0.22, 3.42], [18.0, 0.38, 2.95]],
    ['m43_beat5_close_drain', [19.75, 0, 4.5], [19.5, 0.16, 4.5], [20.1, 0, 4.5]],
    ['m43_beat5_close_tufts', [17.05, 0, 3.3], [16.75, 0.14, 3.42], [17.3, 0, 3.1]],
  ];
  for (const [name, feet, lens, at] of shots) {
    D.region('cameraPlace', { feet, yaw: P / 2, pitch: 0.1 });
    await S.frames(10);
    D.setCamera({ pos: lens, target: at });
    await S.frames(10);
    // A staged jump passes the steps, and Ginko's next line waits for a free stage: clear for a moment, not for one frame.
    let clear = 0;
    await until('no line up for a moment', () => {
      D.mission('skipDialogue');
      const b = document.querySelector('.subtitle-box');
      clear = !b || b.hidden || b.getBoundingClientRect().height < 2 ? clear + 1 : 0;
      return clear >= 30;
    }, 8);
    await S.shot(name);
  }
return { ok: true, log };
