/**
 * One-command Pages deploy: find a working transport, push HEAD to main, wait
 * for the live bundle to change, then run the real-URL acceptance.
 *
 *   node scripts/deploy-pages.mjs           # dry run: report transport and divergence
 *   node scripts/deploy-pages.mjs --push    # push, wait, verify
 *
 * GitHub is unreachable directly from this machine; the local Clash proxy is
 * used when present. Nothing here stores credentials: it relies on the system
 * credential manager (or an already-authorised git remote).
 */
import { spawnSync } from 'node:child_process';
import net from 'node:net';

const URL_BASE = 'https://longmiki.github.io/Catena/';
const PROXY_PORTS = [7897, 7890, 1080, 10808, 2080];
const shouldPush = process.argv.includes('--push');

function tcpOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    const finish = (value) => { socket.destroy(); resolve(value); };
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
    socket.setTimeout(1200, () => finish(false));
  });
}

function gitVia(proxy, args, options) {
  const prefix = proxy === 'direct' ? ['-c', 'core.safecrlf=false'] : ['-c', `http.proxy=${proxy}`, '-c', 'core.safecrlf=false'];
  return spawnSync('git', [...prefix, ...args], options?.capture ? { encoding: 'utf8' } : { stdio: 'inherit' });
}

async function findTransport() {
  if (process.env.HTTPS_PROXY) {
    const check = gitVia(process.env.HTTPS_PROXY, ['ls-remote', '--heads', 'origin', 'main'], { capture: true });
    if (check.status === 0) return process.env.HTTPS_PROXY;
  }
  for (const port of PROXY_PORTS) {
    if (!(await tcpOpen(port))) continue;
    const proxy = `http://127.0.0.1:${port}`;
    const check = gitVia(proxy, ['ls-remote', '--heads', 'origin', 'main'], { capture: true });
    if (check.status === 0) return proxy;
  }
  const direct = spawnSync('git', ['ls-remote', '--heads', 'origin', 'main'], { encoding: 'utf8' });
  return direct.status === 0 ? 'direct' : null;
}

function curl(proxy, url) {
  const args = ['-sS', '-m', '30'];
  if (proxy !== 'direct') args.push('-x', proxy);
  return spawnSync('curl.exe', [...args, url], { encoding: 'utf8' });
}

function liveAsset(proxy) {
  const page = curl(proxy, URL_BASE);
  if (page.status !== 0) return null;
  const match = page.stdout.match(/assets\/index-[A-Za-z0-9_-]+\.js/);
  return match ? match[0] : null;
}

async function waitForDeploy(proxy, before) {
  console.log(`waiting for the live bundle to change (was ${before ?? 'unknown'})…`);
  const deadline = Date.now() + 8 * 60 * 1000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 20_000));
    const now = liveAsset(proxy);
    if (now && now !== before) {
      console.log(`live bundle changed: ${before ?? '?'} → ${now}`);
      return true;
    }
    console.log(`  still ${now ?? 'unreachable'} …`);
  }
  return false;
}

const proxy = await findTransport();
if (!proxy) {
  console.error('No transport to github.com: start the local proxy (127.0.0.1:7897) or set HTTPS_PROXY.');
  process.exit(2);
}
console.log(`transport: ${proxy}`);

const fetch = gitVia(proxy, ['fetch', 'origin', 'main'], { capture: true });
if (fetch.status !== 0) {
  console.error(fetch.stderr || 'fetch failed');
  process.exit(2);
}
const ahead = Number(spawnSync('git', ['rev-list', '--count', 'origin/main..HEAD'], { encoding: 'utf8' }).stdout.trim());
console.log(`commits ahead of origin/main: ${ahead}`);
if (ahead === 0) {
  console.log('nothing to deploy; main already contains HEAD.');
  process.exit(0);
}
if (!shouldPush) {
  console.log('dry run. re-run with --push to deploy.');
  process.exit(0);
}

const before = liveAsset(proxy);
const push = gitVia(proxy, ['push', 'origin', 'HEAD:main'], {});
if (push.status !== 0) {
  console.error('push failed');
  process.exit(1);
}
if (!(await waitForDeploy(proxy, before))) {
  console.error('the live bundle did not change within 8 minutes; check the Actions run.');
  process.exit(1);
}
const verify = spawnSync(process.execPath, ['scripts/check-pages.mjs', URL_BASE], { stdio: 'inherit' });
process.exit(verify.status ?? 1);
