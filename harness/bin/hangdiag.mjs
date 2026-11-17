// P7-340: what a frozen page was doing. When a scenario's page stops answering (the watchdog ended it, or its script step
// says "the page never answered"), this lists the browser's processes (CDP SystemInfo.getProcessInfo: type, pid, CPU seconds)
// and, on macOS, takes a 2 s native stack sample (`/usr/bin/sample`) of every renderer and the GPU process into
// harness/reports/hang/<scenario>/. A renderer whose main thread waits in a GPU command buffer call, a sync IPC or a lock
// shows there, which no page side log can say. Never throws; bounded to about 20 s.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { within } from './scenariowatch.mjs';

/**
 * A page session with the debugger already on (NEZUMI_JSSTACK=1, verify arms every scenario page): Debugger.enable is not
 * served while the main thread spins, but Debugger.pause is (on a V8 interrupt), so only an armed page gives a stack of a
 * busy loop. Off by default (the debugger keeps every script source). Null when it cannot attach.
 */
export async function armJsStack(page) {
  const cdp = await within(4000, () => page.context().newCDPSession(page), null);
  if (!cdp) return null;
  const on = await within(4000, () => cdp.send('Debugger.enable').then(() => true), false);
  return on ? cdp : null;
}

/**
 * The page's JS stack right now: CDP Debugger.pause interrupts even a busy loop (the inspector runs on a V8 interrupt), so a
 * renderer at 100% CPU in a script or game loop shows the function, the bundle line and column and the code around it.
 * `[{fn, at, code}]` (top frames) or null. Bounded to about 10 s; resumes and detaches after.
 */
export async function jsStack(page, frames = 12, armed = null) {
  let cdp = armed;
  try {
    if (!cdp) {
      cdp = await within(4000, () => page.context().newCDPSession(page), null);
      if (!cdp) return null;
      await within(4000, () => cdp.send('Debugger.enable'), null);
    }
    const paused = new Promise((r) => cdp.once('Debugger.paused', r));
    await within(2000, () => cdp.send('Debugger.pause'), null);
    const ev = await within(5000, () => paused, null);
    if (!ev) return null;
    const out = [];
    for (const f of ev.callFrames.slice(0, frames)) {
      const loc = f.location;
      const url = f.url || '';
      let code = '';
      const src = await within(2000, () => cdp.send('Debugger.getScriptSource', { scriptId: loc.scriptId }), null);
      if (src && src.scriptSource) {
        const line = src.scriptSource.split('\n')[loc.lineNumber] || '';
        const c = loc.columnNumber || 0;
        code = line.slice(Math.max(0, c - 100), c + 140);
      }
      out.push({ fn: f.functionName || '(anonymous)', at: `${url.split('/').pop()}:${loc.lineNumber + 1}:${(loc.columnNumber || 0) + 1}`, code });
    }
    await within(2000, () => cdp.send('Debugger.resume'), null);
    return out;
  } catch {
    return null;
  } finally {
    if (cdp && cdp !== armed) within(2000, () => cdp.detach());
  }
}

/** `{ procs: [{type, pid, cpuSec, pcpu}], samples: [file], dir, js }` or `{ error }`. `page`: also its JS stack. */
export async function hangDiag(browser, reportsDir, name, page = null, armed = null) {
  try {
    const js = page ? await jsStack(page, 12, armed) : null;
    const info = await within(5000, async () => {
      const s = await browser.newBrowserCDPSession();
      try { return await s.send('SystemInfo.getProcessInfo'); } finally { s.detach().catch(() => {}); }
    }, null);
    const list = (info && info.processInfo) || [];
    const procs = list.map((p) => ({ type: p.type, pid: p.id, cpuSec: Math.round(p.cpuTime * 10) / 10 }));
    for (const p of procs) {
      const ps = spawnSync('ps', ['-o', 'pcpu=,state=,rss=', '-p', String(p.pid)], { encoding: 'utf8', timeout: 3000 });
      const [pcpu, state, rss] = String(ps.stdout || '').trim().split(/\s+/);
      p.pcpu = Number(pcpu);
      p.state = state || '?';
      p.rssMB = Math.round(Number(rss) / 1024);
    }
    const dir = path.join(reportsDir, 'hang', String(name).replace(/[^a-zA-Z0-9_.#-]/g, '_'));
    const samples = [];
    if (process.platform === 'darwin' && fs.existsSync('/usr/bin/sample')) {
      fs.mkdirSync(dir, { recursive: true });
      const targets = procs.filter((p) => /^(renderer|gpu|browser)$/i.test(String(p.type)));
      await Promise.all(targets.map((p) => new Promise((resolve) => {
        const file = path.join(dir, `${String(p.type).toLowerCase()}-${p.pid}.txt`);
        const c = spawn('/usr/bin/sample', [String(p.pid), '2', '-file', file], { stdio: 'ignore' });
        const kill = setTimeout(() => c.kill('SIGKILL'), 15000);
        c.on('exit', () => { clearTimeout(kill); if (fs.existsSync(file)) samples.push(path.relative(path.dirname(reportsDir), file)); resolve(); });
        c.on('error', () => { clearTimeout(kill); resolve(); });
      })));
      fs.writeFileSync(path.join(dir, 'procs.json'), JSON.stringify({ at: new Date().toISOString(), procs, js }, null, 1));
    }
    return { procs, samples, dir, js };
  } catch (e) {
    return { error: String(e && e.message ? e.message : e).split('\n')[0] };
  }
}

/** One line for a log: `renderer 1234 0.0% S 81.2 s, gpu 1200 3.1% S 40.0 s`. */
export function procsLine(d) {
  if (!d || d.error) return d ? `process info failed: ${d.error}` : 'no process info';
  const procs = d.procs.filter((p) => /^(browser|renderer|gpu)$/i.test(String(p.type))).map((p) => `${p.type} ${p.pid} ${Number.isFinite(p.pcpu) ? p.pcpu : '?'}% ${p.state} ${p.cpuSec} s ${p.rssMB} MB`).join(', ');
  const top = d.js && d.js.length ? `; JS stack: ${d.js.slice(0, 4).map((f) => `${f.fn} ${f.at}`).join(' < ')}` : '';
  return procs + top;
}
