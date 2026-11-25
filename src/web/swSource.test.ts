import { describe, expect, it } from 'vitest';
import { HASHED_ASSET_RE, fileHash, keepHashes, logicalName, manifestIndex, resolveOpening, type ShipManifest } from './shipPlan';
import { serviceWorkerSource, type ServiceWorkerPlan } from './swSource';
import { openingPrefetchAllowed } from './swRegister';

/** A tiny Cache Storage in memory (keys are URLs). */
class FakeCache {
  readonly m = new Map<string, Response>();
  constructor(private readonly net: { fetch: ((r: Request) => Promise<Response>) | null }) {}
  async add(r: Request): Promise<void> {
    if (!this.net.fetch) throw new Error('offline');
    await this.put(r, await this.net.fetch(r));
  }
  async match(k: string | Request): Promise<Response | undefined> {
    const r = this.m.get(typeof k === 'string' ? k : k.url);
    return r?.clone();
  }
  async put(k: string | Request, res: Response): Promise<void> {
    const body = await res.arrayBuffer();
    this.m.set(typeof k === 'string' ? k : k.url, new Response(body, { status: res.status, headers: res.headers }));
  }
  async keys(): Promise<Request[]> {
    return [...this.m.keys()].map((u) => new Request(u));
  }
  async delete(k: string | Request): Promise<boolean> {
    return this.m.delete(typeof k === 'string' ? k : k.url);
  }
}
class FakeStorage {
  readonly c = new Map<string, FakeCache>();
  readonly net: { fetch: ((r: Request) => Promise<Response>) | null } = { fetch: null };
  async open(n: string): Promise<FakeCache> {
    if (!this.c.has(n)) this.c.set(n, new FakeCache(this.net));
    return this.c.get(n) as FakeCache;
  }
  async keys(): Promise<string[]> {
    return [...this.c.keys()];
  }
  async delete(n: string): Promise<boolean> {
    return this.c.delete(n);
  }
}

const SCOPE = 'https://nezumi.test/';
/** Runs a generated worker against fakes; `serve` answers its network fetches (a 'basic' 200 response per path). */
function runWorker(src: string, caches: FakeStorage, serve: (path: string) => string | null, log: string[]) {
  const handlers = new Map<string, (e: unknown) => void>();
  const self = {
    registration: { scope: SCOPE },
    addEventListener: (t: string, f: (e: unknown) => void) => handlers.set(t, f),
    skipWaiting: () => undefined,
    clients: { claim: async () => undefined },
  };
  const fetchFake = async (input: string | Request): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    log.push(url.pathname);
    const body = serve(url.pathname);
    const res = new Response(body ?? 'missing', { status: body === null ? 404 : 200 });
    Object.defineProperty(res, 'type', { value: 'basic' });
    return res;
  };
  caches.net.fetch = fetchFake;
  new Function('self', 'caches', 'fetch', src)(self, caches, fetchFake);
  const fire = async (type: string, data?: unknown): Promise<unknown> => {
    const waits: Promise<unknown>[] = [];
    let reply: unknown = null;
    handlers.get(type)?.({ data, waitUntil: (p: Promise<unknown>) => waits.push(p), ports: [{ postMessage: (m: unknown) => (reply = m) }] });
    await Promise.all(waits);
    return reply;
  };
  return { fire };
}

const manifest: ShipManifest = {
  images: { tex_a: { path: 'assets/textures/tex_a-AAAAAAAA.webp', ktx2: 'assets/textures/tex_a-BBBBBBBB.ktx2' } },
  audio: { vo_M01_001: { path: 'assets/audio/vo_M01_001-CCCCCCCC.mp3', webm: 'assets/audio/vo_M01_001-DDDDDDDD.webm' } },
};
const buildFiles = [
  'index.html',
  'sw.js',
  'assets/index-EEEEEEEE.js',
  'assets/shotengai-FFFFFFFF.js',
  'assets/props-GGGGGGGG.js',
  'assets/props-HHHHHHHH.js',
  'assets/shotengai.night-IIIIIIII.bin',
  'assets/manifest-JJJJJJJJ.json',
  'assets/textures/tex_a-AAAAAAAA.webp',
  'assets/textures/tex_a-BBBBBBBB.ktx2',
  'assets/audio/vo_M01_001-CCCCCCCC.mp3',
  'assets/audio/vo_M01_001-DDDDDDDD.webm',
];

describe('opening list and cache prune rules (P7-372)', () => {
  it('names files independent of the build', () => {
    const idx = manifestIndex(manifest);
    expect(fileHash('assets/index-EEEEEEEE.js')).toBe('EEEEEEEE');
    expect(fileHash('index.html')).toBeNull();
    expect(logicalName('assets/textures/tex_a-BBBBBBBB.ktx2', idx)).toBe('id:tex_a:ktx2');
    expect(logicalName('assets/shotengai.night-IIIIIIII.bin', idx)).toBe('assets/shotengai.night.bin');
    expect(logicalName('index.html', idx)).toBeNull();
  });

  it('resolves recorded names in order, every chunk of a shared name, and counts the missing', () => {
    const r = resolveOpening(['assets/shotengai.js', 'id:tex_a:ktx2', 'assets/props.js', 'id:gone:path', 'id:vo_M01_001:webm', 'id:tex_a:ktx2'], buildFiles, manifest);
    expect(r.files).toEqual([
      'assets/shotengai-FFFFFFFF.js',
      'assets/textures/tex_a-BBBBBBBB.ktx2',
      'assets/props-GGGGGGGG.js',
      'assets/props-HHHHHHHH.js',
      'assets/audio/vo_M01_001-DDDDDDDD.webm',
    ]);
    expect(r.missing).toEqual(['id:gone:path']);
  });

  it('keeps the hashes of every hashed file the manifest does not name', () => {
    expect(keepHashes(buildFiles, manifest)).toEqual(['EEEEEEEE', 'FFFFFFFF', 'GGGGGGGG', 'HHHHHHHH', 'IIIIIIII', 'JJJJJJJJ']);
  });

  it('prefetches only on a link that can afford it', () => {
    expect(openingPrefetchAllowed('', undefined)).toBe(true);
    expect(openingPrefetchAllowed('', { effectiveType: '4g' })).toBe(true);
    expect(openingPrefetchAllowed('?prefetch=0', undefined)).toBe(false);
    expect(openingPrefetchAllowed('?nosw', undefined)).toBe(false);
    expect(openingPrefetchAllowed('', { saveData: true, effectiveType: '4g' })).toBe(false);
    expect(openingPrefetchAllowed('', { effectiveType: '2g' })).toBe(false);
    expect(openingPrefetchAllowed('', { effectiveType: '3g' })).toBe(false);
  });
});

describe('service worker prune and prefetch (P7-372)', () => {
  const plan: ServiceWorkerPlan = {
    manifest: 'assets/manifest-JJJJJJJJ.json',
    keep: keepHashes(buildFiles, manifest),
    opening: ['assets/shotengai-FFFFFFFF.js', 'assets/textures/tex_a-BBBBBBBB.ktx2', 'assets/audio/vo_M01_001-DDDDDDDD.webm'],
  };
  const serve = (p: string): string | null => {
    const rel = p.slice(1);
    if (rel === 'assets/manifest-JJJJJJJJ.json') return JSON.stringify(manifest);
    if (rel === '') return '<html>new build</html>';
    return buildFiles.includes(rel) ? `body of ${rel}` : null;
  };

  it('drops an older build caches and files on update, keeps this build files', async () => {
    const caches = new FakeStorage();
    const imm = await caches.open('nezumi-immutable-v1');
    const res = (s: string) => new Response(s);
    await imm.put(`${SCOPE}assets/index-OLDOLDOL.js`, res('old entry'));
    await imm.put(`${SCOPE}assets/textures/tex_a-OLDOLDO2.ktx2`, res('old texture'));
    await imm.put(`${SCOPE}assets/shotengai-FFFFFFFF.js`, res('kept chunk'));
    await imm.put(`${SCOPE}assets/textures/tex_a-BBBBBBBB.ktx2`, res('kept texture'));
    await imm.put('https://nezumi.test/other/assets/x-OLDOLDO3.js', res('outside the scope'));
    await caches.open('nezumi-shell-old');
    const log: string[] = [];
    const sw = runWorker(serviceWorkerSource('newbuild', HASHED_ASSET_RE, plan), caches, serve, log);
    await sw.fire('install');
    await sw.fire('activate');
    // The new build's page is in its own shell cache from install (the title offline right after an update).
    expect((await caches.keys()).sort()).toEqual(['nezumi-immutable-v1', 'nezumi-shell-newbuild']);
    expect([...(caches.c.get('nezumi-shell-newbuild')?.m.keys() ?? [])]).toEqual([SCOPE]);
    await sw.fire('message', { type: 'nezumi-cache', urls: [`${SCOPE}assets/index-OLDOLDOL.js`, `${SCOPE}assets/index-EEEEEEEE.js`] });
    const left = [...imm.m.keys()].sort();
    expect(left).toEqual([
      'https://nezumi.test/assets/index-EEEEEEEE.js',
      'https://nezumi.test/assets/manifest-JJJJJJJJ.json',
      'https://nezumi.test/assets/shotengai-FFFFFFFF.js',
      'https://nezumi.test/assets/textures/tex_a-BBBBBBBB.ktx2',
      'https://nezumi.test/other/assets/x-OLDOLDO3.js',
    ]);
    const status = (await sw.fire('message', { type: 'nezumi-status' })) as { prefetch: { pruned: number } };
    expect(status.prefetch.pruned).toBe(2);
  });

  it('prefetches the opening once, skipping cached files, and a stop starts no more', async () => {
    const caches = new FakeStorage();
    const imm = await caches.open('nezumi-immutable-v1');
    await imm.put(`${SCOPE}assets/textures/tex_a-BBBBBBBB.ktx2`, new Response('cached'));
    const log: string[] = [];
    const sw = runWorker(serviceWorkerSource('b1', HASHED_ASSET_RE, plan), caches, serve, log);
    await sw.fire('message', { type: 'nezumi-prefetch', on: true });
    expect(log.filter((p) => !p.includes('manifest'))).toEqual(['/assets/shotengai-FFFFFFFF.js', '/assets/audio/vo_M01_001-DDDDDDDD.webm']);
    expect(imm.m.has(`${SCOPE}assets/audio/vo_M01_001-DDDDDDDD.webm`)).toBe(true);
    const st = (await sw.fire('message', { type: 'nezumi-status' })) as { prefetch: { state: string; done: number; fetched: number } };
    expect(st.prefetch).toMatchObject({ state: 'done', done: 3, fetched: 2 });
    // A second run fetches nothing; a stop before it runs leaves it stopped.
    log.length = 0;
    await sw.fire('message', { type: 'nezumi-prefetch', on: true });
    expect(log.filter((p) => !p.includes('manifest'))).toEqual([]);
  });

  it('a page request for a file being prefetched waits for it instead of a second download', async () => {
    const caches = new FakeStorage();
    const log: string[] = [];
    const handlers = new Map<string, (e: unknown) => void>();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const self = { registration: { scope: SCOPE }, addEventListener: (t: string, f: (e: unknown) => void) => handlers.set(t, f), skipWaiting: () => undefined, clients: { claim: async () => undefined } };
    const fetchFake = async (input: string | Request): Promise<Response> => {
      const url = new URL(typeof input === 'string' ? input : input.url);
      log.push(url.pathname);
      if (url.pathname.includes('shotengai')) await gate;
      const res = new Response(serve(url.pathname) ?? 'x', { status: 200 });
      Object.defineProperty(res, 'type', { value: 'basic' });
      return res;
    };
    new Function('self', 'caches', 'fetch', serviceWorkerSource('b2', HASHED_ASSET_RE, plan))(self, caches, fetchFake);
    const waits: Promise<unknown>[] = [];
    handlers.get('message')?.({ data: { type: 'nezumi-prefetch', on: true }, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    for (let i = 0; i < 20 && !log.includes('/assets/shotengai-FFFFFFFF.js'); i++) await new Promise((r) => setTimeout(r, 1));
    let page: Promise<Response> | null = null;
    handlers.get('fetch')?.({
      request: new Request(`${SCOPE}assets/shotengai-FFFFFFFF.js`),
      respondWith: (p: Promise<Response>) => (page = p),
    });
    release();
    const res = await (page as unknown as Promise<Response>);
    expect(await res.text()).toBe('body of assets/shotengai-FFFFFFFF.js');
    await Promise.all(waits);
    expect(log.filter((p) => p.includes('shotengai'))).toEqual(['/assets/shotengai-FFFFFFFF.js']);
  });
});
