import * as THREE from 'three';

export type EnvKind = 'neon' | 'overcast' | 'interior' | 'lantern';

/**
 * Small procedural environment scenes baked through PMREM. The neon one is a dark navy dome with a few HDR colour
 * patches (cyan, magenta, sodium) so wet surfaces mirror signs even where no sign is in view. The overcast one is a
 * pale grey dome for day and flashback. The interior one is a dim neutral room with two long fluorescent strips overhead,
 * for kitchens and other windowless rooms where steel must not mirror street neon. The lantern one (P2-072) is the den: a
 * dim warm vault with a few sodium and lantern red glows, so its damp floor never mirrors cyan and magenta street neon.
 */
export function buildEnvironment(renderer: THREE.WebGLRenderer, kind: EnvKind): THREE.Texture {
  const scene = new THREE.Scene();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(20, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        top: { value: new THREE.Color(kind === 'neon' ? 0x070a12 : kind === 'interior' ? 0x1c2128 : kind === 'lantern' ? 0x15110e : 0xb3bcc6) },
        bottom: { value: new THREE.Color(kind === 'neon' ? 0x0e1420 : kind === 'interior' ? 0x2a2c30 : kind === 'lantern' ? 0x221b15 : 0x6b7077) },
      },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);}',
      fragmentShader: 'varying vec3 vP; uniform vec3 top; uniform vec3 bottom; void main(){ float t = smoothstep(-0.4,0.9,normalize(vP).y); gl_FragColor = vec4(mix(bottom, top, t),1.0);}',
    }),
  );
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
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(scene, 0.03);
  pmrem.dispose();
  dome.geometry.dispose();
  (dome.material as THREE.Material).dispose();
  return rt.texture;
}
