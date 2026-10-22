import * as THREE from 'three';

/**
 * `city` (P4-021, the rooftops in the night rain): the city's glow on the low clouds all round the horizon (warm amber, like
 * the night backdrop) with a pink neon patch and a small cyan one, so wet roofs mirror the city and the neon, not a cyan
 * strip (the `neon` kind's) across every puddle.
 */
export type EnvKind = 'neon' | 'overcast' | 'interior' | 'lantern' | 'city';

/**
 * Small procedural environment scenes baked through PMREM. The neon one is a dark navy dome with a few HDR colour
 * patches (cyan, magenta, sodium) so wet surfaces mirror signs even where no sign is in view. The overcast one is a
 * pale grey dome for day and flashback. The interior one is a dim neutral room with two long fluorescent strips overhead,
 * for kitchens and other windowless rooms where steel must not mirror street neon. The lantern one (P2-072) is the den: a
 * dim warm vault with a few sodium and lantern red glows, so its damp floor never mirrors cyan and magenta street neon.
 */
export function buildEnvironment(renderer: THREE.WebGLRenderer, kind: EnvKind): THREE.Texture {
  const scene = new THREE.Scene();
  const kit = bakerFor(renderer);
  const dome = new THREE.Mesh(kit.domeGeo, kit.dome);
  kit.dome.uniforms['top']?.value.set(kind === 'neon' ? 0x070a12 : kind === 'interior' ? 0x1c2128 : kind === 'lantern' ? 0x15110e : kind === 'city' ? 0x0a0c14 : 0xb3bcc6);
  kit.dome.uniforms['bottom']?.value.set(kind === 'neon' ? 0x0e1420 : kind === 'interior' ? 0x2a2c30 : kind === 'lantern' ? 0x221b15 : kind === 'city' ? 0x1a1618 : 0x6b7077);
  scene.add(dome);
  if (kind === 'neon') {
    const patch = (hex: number, power: number, w: number, h: number, pos: [number, number, number]): void => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(power), side: THREE.DoubleSide }));
      m.position.set(...pos);
      m.lookAt(0, 0, 0);
      scene.add(m);
    };
    patch(0x2ee6d6, 3.5, 7, 3, [9, 3, -4]);
    patch(0xff3d8b, 3.5, 6, 2.5, [-8, 4, -7]);
    patch(0xff9e3d, 7, 4, 4, [-3, 11, 5]);
    patch(0x2ee6d6, 3, 9, 1.2, [2, 2.5, 12]);
    patch(0xff3d8b, 3, 4, 3, [11, 5, 6]);
  } else if (kind === 'interior') {
    const strip = (hex: number, power: number, w: number, h: number, pos: [number, number, number]): void => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(power), side: THREE.DoubleSide }));
      m.position.set(...pos);
      m.lookAt(0, 0, 0);
      scene.add(m);
    };
    strip(0xdce8ff, 4.5, 9, 0.9, [-1, 11, -2]);
    strip(0xdce8ff, 4, 9, 0.9, [2, 11, 4]);
    strip(0xffc890, 1.6, 5, 2, [-10, 2, 3]);
  } else if (kind === 'city') {
    const glow = (hex: number, power: number, w: number, h: number, pos: [number, number, number]): void => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(power), side: THREE.DoubleSide }));
      m.position.set(...pos);
      m.lookAt(0, 0, 0);
      scene.add(m);
    };
    // The city's glow under the clouds, low all round (four wide bands), the neon: a pink patch and a small cyan one.
    glow(0xd8946a, 0.42, 14, 2.2, [0, 2.2, 12]);
    glow(0xd0a080, 0.36, 14, 2.2, [0, 2.2, -12]);
    glow(0xc89070, 0.32, 14, 2.2, [12, 2.2, 0]);
    glow(0xd8946a, 0.4, 14, 2.2, [-12, 2.2, 0]);
    glow(0xff3d8b, 2.0, 4, 2, [-8, 3.5, -7]);
    glow(0xff3d8b, 1.6, 3, 2, [9, 4, 6]);
    glow(0x2ee6d6, 1.3, 2.5, 1.2, [7, 3, -9]);
  } else if (kind === 'lantern') {
    const glow = (hex: number, power: number, w: number, h: number, pos: [number, number, number]): void => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(power), side: THREE.DoubleSide }));
      m.position.set(...pos);
      m.lookAt(0, 0, 0);
      scene.add(m);
    };
    glow(0xff9e3d, 2.2, 3, 3, [-4, 7, 2]);
    glow(0xff9e3d, 1.8, 2.5, 2.5, [5, 6, -3]);
    glow(0xe2382b, 1.2, 2, 1.5, [1, 3, 9]);
    glow(0xd9b98a, 0.9, 8, 1, [0, 12, 0]);
  } else {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xf2f5f8).multiplyScalar(1.4), side: THREE.DoubleSide }));
    m.position.set(0, 12, 0);
    m.lookAt(0, 0, 0);
    scene.add(m);
  }
  const rt = kit.pmrem.fromScene(scene, 0.03);
  // The generator's ping pong target (6 MB at this size) gives its memory back; three makes it again on the next bake.
  (kit.pmrem as unknown as { _pingPongRenderTarget?: THREE.WebGLRenderTarget | null })._pingPongRenderTarget?.dispose();
  // The patches' materials stay alive with the kit: their programs (the cube render's) are kept for the next bake.
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m !== dome && m.isMesh) {
      m.geometry.dispose();
      kit.held.push(m.material as THREE.Material);
    }
  });
  return rt.texture;
}

/**
 * P7-098: one PMREM generator and dome per renderer, kept for the page. A bake with a fresh generator compiled and
 * linked its blur, filter and cube programs and the dome's again (the first frame of every new environment kind waited
 * on those links: 15 ms idle, 45 to 95 ms under load, in a connector trip's start); kept, a later kind only renders.
 */
interface EnvBaker {
  pmrem: THREE.PMREMGenerator;
  dome: THREE.ShaderMaterial;
  domeGeo: THREE.SphereGeometry;
  /** Materials of the last bakes' patches, kept so their programs stay (a few per kind). */
  held: THREE.Material[];
}
const bakers = new WeakMap<THREE.WebGLRenderer, EnvBaker>();
function bakerFor(renderer: THREE.WebGLRenderer): EnvBaker {
  let k = bakers.get(renderer);
  if (k) {
    // Only the newest patch materials need to stay: one of each program is enough.
    for (const m of k.held.splice(0, Math.max(0, k.held.length - 4))) m.dispose();
    return k;
  }
  k = {
    pmrem: new THREE.PMREMGenerator(renderer),
    dome: new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { top: { value: new THREE.Color() }, bottom: { value: new THREE.Color() } },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);}',
      fragmentShader: 'varying vec3 vP; uniform vec3 top; uniform vec3 bottom; void main(){ float t = smoothstep(-0.4,0.9,normalize(vP).y); gl_FragColor = vec4(mix(bottom, top, t),1.0);}',
    }),
    domeGeo: new THREE.SphereGeometry(20, 32, 16),
    held: [],
  };
  bakers.set(renderer, k);
  return k;
}
