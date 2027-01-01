/** CDP 共享驱动：启动 headless Chrome + WebSocket 指挥。 */
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';

const CHROME = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
].find(existsSync);
export const PORT = Number(process.env.CANVAS_TEST_PORT || 9333);

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function getWsUrl() {
  for (let i = 0; i < 20; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(300);
  }
  throw new Error('Chrome CDP not reachable');
}

export class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.eventHandlers = new Map();
    ws.addEventListener('close', () => {
      this.pending.forEach(({ reject }) => reject(new Error('CDP connection closed')));
      this.pending.clear();
    });
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
      } else if (msg.method) {
        const h = this.eventHandlers.get(msg.method);
        if (h) h(msg.params);
      }
    });
  }
  on(method, fn) {
    this.eventHandlers.set(method, fn);
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('CDP timeout ' + method + ' ' + (params.expression || '').slice(0,80)));
      }, 15000);
      this.pending.set(id, {
        resolve: r => { clearTimeout(timer); resolve(r) },
        reject: e => { clearTimeout(timer); reject(e) },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (r.exceptionDetails) {
      throw new Error(r.exceptionDetails.text + ' ' + (r.result?.description ?? ''));
    }
    return r.result.value;
  }
  async screenshot(path) {
    mkdirSync('tests/shots', { recursive: true });
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(path, Buffer.from(r.data, 'base64'));
  }
  async mouse(type, x, y, opts = {}) {
    await this.send('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      button: opts.button ?? 'left',
      buttons: opts.buttons ?? (type === 'mouseReleased' ? 0 : 1),
      clickCount: opts.clickCount ?? 0,
      modifiers: opts.modifiers ?? 0,
      deltaX: opts.deltaX ?? 0,
      deltaY: opts.deltaY ?? 0,
    });
  }
  async click(x, y) {
    await this.mouse('mouseMoved', x, y);
    await this.mouse('mousePressed', x, y, { clickCount: 1 });
    await sleep(30);
    await this.mouse('mouseReleased', x, y, { clickCount: 1 });
  }
  async dblclick(x, y) {
    await this.click(x, y);
    await sleep(60);
    await this.mouse('mousePressed', x, y, { clickCount: 2 });
    await sleep(30);
    await this.mouse('mouseReleased', x, y, { clickCount: 2 });
  }
  async drag(x1, y1, x2, y2, steps = 12) {
    await this.mouse('mouseMoved', x1, y1);
    await this.mouse('mousePressed', x1, y1, { clickCount: 1 });
    for (let i = 1; i <= steps; i++) {
      await this.mouse('mouseMoved', x1 + ((x2 - x1) * i) / steps, y1 + ((y2 - y1) * i) / steps);
      await sleep(12);
    }
    await this.mouse('mouseReleased', x2, y2, { clickCount: 1 });
  }
  async wheel(x, y, deltaX, deltaY, modifiers = 0) {
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x,
      y,
      button: 'none',
      buttons: 0,
      deltaX,
      deltaY,
      modifiers,
    });
  }
  async key(type, key, code, modifiers = 0) {
    await this.send('Input.dispatchKeyEvent', {
      type,
      key,
      code,
      modifiers,
    });
  }
  async type(text) {
    await this.send('Input.insertText', { text });
  }
}

export async function launchChrome() {
  return spawn(CHROME, [
    '--headless=new',
    '--incognito', // 各测试使用独立的本地画布库，同一测试内仍可刷新验证恢复。
    '--disable-gpu',
    `--remote-debugging-port=${PORT}`,
    '--window-size=1400,900',
    '--user-data-dir=' + process.env.TEMP + '\\cdp-chrome-profile-'+PORT,
    'about:blank',
  ], { stdio: 'ignore' });
}

export async function connect() {
  const ws = new WebSocket(await getWsUrl());
  await new Promise((r) => ws.addEventListener('open', r));
  const cdp = new CDP(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  return cdp;
}

/**
 * 强制全新加载：先跳 about:blank 再跳目标 URL。
 * 直接 navigate 到相同 URL 不会刷新，会带着上一轮的残留状态跑测试。
 */
export async function freshNavigate(cdp, url, waitMs = 1800) {
  await cdp.send('Page.navigate', { url: 'about:blank' });
  await sleep(400);
  await cdp.send('Page.navigate', { url });
  await sleep(waitMs);
}

export function check(results, name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}

export function summarize(results) {
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  return failed.length === 0;
}
