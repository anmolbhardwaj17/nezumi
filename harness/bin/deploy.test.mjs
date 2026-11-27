import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  parseDeployArgs, deployArgs, deployCommandLine, isLoggedIn, shipProblems, dirStats, ensureLoginNotice, main,
  NOT_LOGGED_IN_LINE, NOTICE_TEXT,
} from './deploy.mjs';

describe('deploy script (P7-199)', () => {
  it('parses flags and defaults', () => {
    expect(parseDeployArgs([]).opts).toEqual({ dryRun: false, skipBuild: false, worker: 'nezumi', domain: 'nezumi.anmolbhardwaj.com' });
    expect(parseDeployArgs(['--dry-run', '--skip-build']).opts).toMatchObject({ dryRun: true, skipBuild: true });
    expect(parseDeployArgs(['--name', 'nezumi-test', '--domain=beta.example.com']).opts).toMatchObject({ worker: 'nezumi-test', domain: 'beta.example.com' });
  });
  it('rejects unknown flags, stray words and unsafe names; --help exits 0', () => {
    expect(parseDeployArgs(['--dry-runn']).exit).toBe(2);
    expect(parseDeployArgs(['now']).exit).toBe(2);
    expect(parseDeployArgs(['--name', 'a b; rm']).exit).toBe(2);
    expect(parseDeployArgs(['--domain', '$(x)']).exit).toBe(2);
    expect(parseDeployArgs(['--help']).exit).toBe(0);
  });
  it('builds the exact Worker deploy command, always --autoconfig=false, and deploys dist-ship, never dist (P7-420)', () => {
    const line = deployCommandLine({ worker: 'nezumi', domain: 'nezumi.anmolbhardwaj.com' });
    expect(line).toBe('npx --no-install wrangler deploy --name nezumi --assets dist-ship --compatibility-date 2026-11-01 --autoconfig=false --domain nezumi.anmolbhardwaj.com');
    expect(deployArgs({ worker: 'w', domain: 'a.b' })).toContain('--autoconfig=false');
    expect(line).not.toMatch(/ pages /);
    expect(line).not.toMatch(/ dist( |$)/);
  });
  it('reads whoami output; unknown, offline and not logged in all count as not logged in', () => {
    expect(isLoggedIn({ status: 0, output: 'You are logged in with an OAuth Token, associated with the email a@b.c!' })).toBe(true);
    expect(isLoggedIn({ status: 0, output: 'You are not authenticated. Please run `wrangler login`.' })).toBe(false);
    expect(isLoggedIn({ status: 1, output: 'Not logged in. Your auth token has expired' })).toBe(false);
    expect(isLoggedIn({ status: 1, output: 'You are logged in' })).toBe(false);
    expect(isLoggedIn({ status: 0, output: '' })).toBe(false);
    expect(isLoggedIn({ status: 1, output: 'fetch failed ENOTFOUND api.cloudflare.com' })).toBe(false);
  });
  it('refuses a folder that is not the ship build', () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-test-'));
    fs.writeFileSync(path.join(d, 'index.html'), '<html></html>');
    expect(shipProblems(d, dirStats(d)).join(' ')).toMatch(/sw\.js is missing/);
    fs.writeFileSync(path.join(d, 'sw.js'), '//');
    const st = dirStats(d);
    expect(st.files).toBe(3 - 1);
    expect(shipProblems(d, st)).toEqual([]);
    expect(shipProblems(d, { ...st, files: 20001 }).join(' ')).toMatch(/over the Workers assets limit/);
  });
  it('not logged in: prints one plain line, adds one notice once, exits 0, never builds or deploys', () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-test-'));
    const noticeFile = path.join(d, 'notices.jsonl');
    const lines = [];
    let built = false;
    const deps = { log: (l) => lines.push(l), checkLogin: () => false, noticeFile, build: () => ((built = true), true) };
    expect(main([], deps)).toBe(0);
    expect(main([], deps)).toBe(0);
    expect(lines).toEqual([NOT_LOGGED_IN_LINE, NOT_LOGGED_IN_LINE]);
    expect(built).toBe(false);
    const rows = fs.readFileSync(noticeFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ text: NOTICE_TEXT, resolved: false });
    expect(ensureLoginNotice(rows).added).toBe(false);
  });
  it('dry run does not check the login', () => {
    const lines = [];
    const deps = { log: (l) => lines.push(l), checkLogin: () => { throw new Error('whoami must not run'); } };
    expect(main(['--dry-run', '--skip-build'], deps)).toBeLessThanOrEqual(1);
    expect(lines.join('\n')).toMatch(/dry run|does not exist/);
  });
});
