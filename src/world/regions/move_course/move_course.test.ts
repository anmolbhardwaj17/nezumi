import { describe, expect, it, vi } from 'vitest';
import { QUALITY_PRESETS } from '../../../render/quality';
import type { BoxColliderDesc } from '../../../physics/colliders';
import { moveCourse } from './index';
import { PROOF_ANCHORS, SLALOM, SNAG, SNAG_ANCHORS, STATIONS, STATION_GROUPS, type Vec3 } from './layout';

// Heavy builds (rat meshes, whole regions): 3 to 4 s alone, slower when the suite runs beside a verify build.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/** TECH.md "How it is measured": the stations the course must have (ids in layout.ts; a group counts for its members). */
const TECH_STATIONS = [
  'run_lane', 'jump_wall', 'step_boxes', 'gap_set', 'drop_tower', 'ledges', 'chimney', 'single_wall', 'wire', 'rope', 'chopstick', 'pipe',
  'pole', 'broom', 'towel', 'cord', 'gutter', 'rail', 'launcher', 'landing_pads', 'look_up', 'slalom',
];

function inside(p: Vec3, c: BoxColliderDesc, margin = 0): boolean {
  if (c.rot) return false; // tilted plates: checked by eye in the shots
  return Math.abs(p[0] - c.pos[0]) < c.half[0] + margin && Math.abs(p[1] - c.pos[1]) < c.half[1] + margin && Math.abs(p[2] - c.pos[2]) < c.half[2] + margin;
}

describe('move_course', () => {
  it('has every station TECH.md lists', () => {
    const ids = new Set(STATIONS.map((s) => s.id));
    for (const id of TECH_STATIONS) {
      const members = STATION_GROUPS[id] ?? [id];
      for (const m of members) expect(ids.has(m), `${id}: ${m}`).toBe(true);
    }
    expect(new Set(STATIONS.map((s) => s.id)).size).toBe(STATIONS.length);
  });

  it('builds in Node with an anchor and two camera poses per station, no camera inside a box, every anchor standing on a top', async () => {
    const built = await moveCourse.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'clear', era: 'present' });
    try {
      const boxes = built.colliders.filter((c): c is BoxColliderDesc => c.shape === 'box');
      for (const st of STATIONS) {
        const a = built.anchors[`s_${st.id}`];
        expect(a, st.id).toBeDefined();
        for (const pose of ['side', 'three_quarter']) {
          const p = built.cameraPoses[`${st.id}_${pose}`];
          expect(p, `${st.id}_${pose}`).toBeDefined();
          const hit = boxes.find((c) => inside(p!.pos, c, 0.04));
          expect(hit?.tag ?? null, `${st.id}_${pose} camera inside ${hit?.tag}`).toBeNull();
        }
        // The feet stand on a box top (within 1 mm) or on a round bar (balance lines start on platforms).
        const [x, y, z] = st.anchor.pos;
        const support = boxes.find((c) => !c.rot && Math.abs(x - c.pos[0]) <= c.half[0] && Math.abs(z - c.pos[2]) <= c.half[2] && Math.abs(c.pos[1] + c.half[1] - y) < 0.001);
        expect(support?.tag ?? null, `${st.id} anchor has nothing under it`).not.toBeNull();
        // And nothing solid at the rat's body (5 cm up).
        const blocked = boxes.find((c) => inside([x, y + 0.05, z], c));
        expect(blocked?.tag ?? null, `${st.id} anchor is inside ${blocked?.tag}`).toBeNull();
      }
      expect(built.anchors['start']).toBeDefined();
      expect(built.cameraPoses['default']).toBeUndefined(); // a default pose would take the camera from the follow rig
      expect(built.climbables?.map((c) => c.id)).toEqual(['towel']);
      // P2-062: the pole and the broom handle are poles (radius 8 to 50 mm), each on its own collider.
      expect(built.poles?.map((p) => p.id)).toEqual(['pole', 'broom']);
      for (const p of built.poles ?? []) expect(p.radius).toBeGreaterThanOrEqual(0.008), expect(p.radius).toBeLessThanOrEqual(0.05);
      // Ten pendant lamps since P2-059 (two over the open follow floor at the south end), eleven since P2-065 (full light on the
      // look up shelf); a debug hall, not a story region.
      expect(built.practicals.filter((p) => p.light).length).toBeLessThanOrEqual(11);
      // P2-107 slalom: posts 1.2 to 1.6 m apart on one line, each a cylinder collider, and nothing else solid in the weave
      // strip (0.7 m either side of the line, from the start to 2 m past the last post) but the floor.
      const gaps = SLALOM.posts.slice(1).map((x, i) => x - (SLALOM.posts[i] as number));
      for (const g of gaps) expect(g).toBeGreaterThanOrEqual(1.2), expect(g).toBeLessThanOrEqual(1.6);
      const posts = built.colliders.filter((c) => c.tag?.startsWith('slalom_post_'));
      expect(posts.map((c) => c.shape)).toEqual(SLALOM.posts.map(() => 'cylinder'));
      const x0 = SLALOM.start[0];
      const x1 = (SLALOM.posts[SLALOM.posts.length - 1] as number) + 2;
      const inStrip = boxes.filter((c) => c.tag !== 'floor' && c.pos[0] + c.half[0] > x0 && c.pos[0] - c.half[0] < x1 && Math.abs(c.pos[2] - SLALOM.z) < c.half[2] + 0.7 && c.pos[1] + c.half[1] > 0.001);
      expect(inStrip.map((c) => c.tag ?? 'untagged')).toEqual([]);
      for (const [name, a] of Object.entries(PROOF_ANCHORS)) {
        expect(built.anchors[name], name).toBeDefined();
        const blocked = boxes.find((c) => c.tag !== 'floor' && inside([a.pos[0], a.pos[1] + 0.05, a.pos[2]], c, 0.1));
        expect(blocked?.tag ?? null, `${name} is within 0.1 m of ${blocked?.tag}`).toBeNull();
      }
      // P2-089 snag lane: one collider per obstacle (round is a cylinder), each start anchor `runup` m west on the lane with
      // nothing solid on the run line between it and the obstacle.
      for (const it of SNAG.items) {
        const c = built.colliders.filter((d) => d.tag === it.id);
        expect(c.map((d) => d.shape), it.id).toEqual([it.shape === 'round' ? 'cylinder' : 'box']);
        expect(built.anchors[`s_${it.id}`], it.id).toBeDefined();
        const a = SNAG_ANCHORS[`s_${it.id}`]!;
        const onLine = boxes.filter((b) => b.tag !== 'floor' && b.tag !== it.id && b.pos[1] + b.half[1] > 0.001 && b.pos[0] + b.half[0] > a.pos[0] - 0.1 && b.pos[0] - b.half[0] < it.x + 0.8 && Math.abs(b.pos[2] - SNAG.z) < b.half[2] + 0.15);
        expect(onLine.map((b) => b.tag ?? 'untagged'), it.id).toEqual([]);
      }
      const info = built.debugCommand?.('courseInfo', {}) as { stations: unknown[] };
      expect(info.stations.length).toBe(STATIONS.length);
    } finally {
      built.dispose();
    }
  });
});
