import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isPlayerFacing, checkVerified, refusalText } from './doneguard.mjs';

const BIN = path.dirname(fileURLToPath(import.meta.url));

describe('player facing rule (P7-297)', () => {
  it('counts builder tasks of gameplay kinds, and the default kind', () => {
    for (const kind of ['feature', 'bug', 'polish', 'perf', 'mentor', 'art', 'feel', 'logic']) expect(isPlayerFacing({ agent: 'builder', kind }), kind).toBe(true);
    expect(isPlayerFacing({})).toBe(true);
  });
  it('exempts tooling, docs, data, content and the non builder agents', () => {
    for (const kind of ['tooling', 'docs', 'data', 'content']) expect(isPlayerFacing({ agent: 'builder', kind }), kind).toBe(false);
    for (const agent of ['content-writer', 'art-director', 'art-reviewer', 'planner']) expect(isPlayerFacing({ agent, kind: 'feature' }), agent).toBe(false);
  });
});

describe('--verified check', () => {
  it('refuses missing, bare, empty and FAIL values', () => {
    for (const v of [undefined, true, '', '  ', 'FAIL: camera clips']) expect(checkVerified(v).ok, String(v)).toBe(false);
  });
  it('accepts a PASS line and a report file that says PASS', () => {
    expect(checkVerified('Verifier PASS on 251bad7a').ok).toBe(true);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dg-'));
    fs.writeFileSync(path.join(dir, 'ok.md'), 'Verdict: PASS\n');
    fs.writeFileSync(path.join(dir, 'bad.md'), 'Verdict: FAIL\n');
    expect(checkVerified('ok.md', dir)).toEqual({ ok: true, value: 'ok.md' });
    expect(checkVerified('bad.md', dir).ok).toBe(false);
    expect(checkVerified('nope.md', dir).ok).toBe(false);
  });
  it('names the flag in the refusal', () => {
    expect(refusalText({ id: 'P7-1', kind: 'polish' }, { ok: false, why: 'missing' })).toContain('--verified');
  });
});

describe('task.mjs done on a scratch backlog', () => {
  let root;
  const task = (id, kind, agent = 'builder') => ({ id, phase: 'P7', title: id, desc: '', accept: [], deps: [], agent, priority: 3, kind, status: 'doing', attempts: 1, notes: [] });
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'dg-root-'));
    fs.mkdirSync(path.join(root, 'harness', 'state'), { recursive: true });
    const b = { phases: [{ id: 'P7', name: 'x', status: 'active' }], tasks: [task('P7-1', 'polish'), task('P7-2', 'tooling'), task('P7-3', 'feature', 'content-writer'), task('P7-4', 'bug')] };
    fs.writeFileSync(path.join(root, 'harness', 'state', 'backlog.json'), JSON.stringify(b));
    fs.writeFileSync(path.join(root, 'harness', 'state', 'state.json'), '{}');
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
  const run = (...args) => spawnSync(process.execPath, [path.join(BIN, 'task.mjs'), ...args], { env: { ...process.env, NEZUMI_ROOT: root }, encoding: 'utf8' });
  const backlog = () => JSON.parse(fs.readFileSync(path.join(root, 'harness', 'state', 'backlog.json'), 'utf8'));

  it('refuses a player facing task without --verified, and leaves it open', () => {
    const r = run('done', 'P7-1', '--summary', 'looks fine');
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('--verified');
    expect(backlog().tasks[0].status).toBe('doing');
  });
  it('refuses a bare --verified and a non PASS value', () => {
    expect(run('done', 'P7-1', '--summary', 's', '--verified').status).toBe(2);
    expect(run('done', 'P7-1', '--summary', 's', '--verified', 'looks good to me').status).toBe(2);
    expect(backlog().tasks[0].status).toBe('doing');
  });
  it('accepts with a PASS line and records it on the task and in the journal', () => {
    const r = run('done', 'P7-1', '--summary', 'looks fine', '--verified', 'verifier PASS on abc123');
    expect(r.status).toBe(0);
    const t = backlog().tasks[0];
    expect(t.status).toBe('done');
    expect(t.verified).toBe('verifier PASS on abc123');
    expect(fs.readFileSync(path.join(root, 'harness', 'state', 'journal.md'), 'utf8')).toContain('verified: verifier PASS on abc123');
  });
  it('leaves tooling and non builder tasks unaffected', () => {
    expect(run('done', 'P7-2', '--summary', 'ok').status).toBe(0);
    expect(run('done', 'P7-3', '--summary', 'ok').status).toBe(0);
    expect(backlog().tasks[1].verified).toBeUndefined();
  });
  it('fail works without --verified', () => {
    expect(run('fail', 'P7-4', '--reason', 'verifier FAIL').status).toBe(0);
    expect(backlog().tasks[3].status).toBe('todo');
  });
});
