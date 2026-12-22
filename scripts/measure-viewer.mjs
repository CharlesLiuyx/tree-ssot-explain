#!/usr/bin/env node
// 在同一 Chrome 中逐个打开本地单文件。只比较相同设备、窗口与渲染模式下的结果。
// node scripts/measure-viewer.mjs [--software] [before.html] [index-embedded.html]
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { openBrowser } from './browser.mjs';
import { waitForStill } from './check-viewer.mjs';

const software = process.argv.includes('--software');
const files = process.argv.slice(2).filter(a => !a.startsWith('--'));
if (!files.length) {
  await import('./build-embedded.mjs');
  files.push('index-embedded.html');
}

function summarize(rows) {
  if (rows.length < 2) throw new Error('渲染帧采样不足');
  const percentile = (a, q) => +a.sort((x, y) => x - y)[Math.floor((a.length - 1) * q)].toFixed(2);
  return {
    fps: +((rows.length - 1) * 1000 / (rows.at(-1).at - rows[0].at)).toFixed(1),
    frameGapP95ms: percentile(rows.slice(1).map((row, i) => row.at - rows[i].at), .95),
    callbackP95ms: percentile(rows.map(row => row.work), .95),
    callsMedian: percentile(rows.map(row => row.calls), .5),
    dprMedian: percentile(rows.map(row => row.dpr), .5),
  };
}

async function measure(browser, file) {
  const page = await browser.newPage();
  try {
    await page.evaluateOnNewDocument(() => {
      // 在测试页计时,不向产品代码注入统计逻辑。只记录实际提交 WebGL 帧的回调。
      const raf = window.requestAnimationFrame.bind(window);
      const probe = window.probe = { raf, enabled: false, callbacks: 0, draws: [] };
      window.requestAnimationFrame = fn => raf(time => {
        if (!probe.enabled) return fn(time);
        probe.callbacks++;
        const r = window.__three.renderer, frame = r.info.render.frame;
        const at = performance.now();
        fn(time);
        if (r.info.render.frame !== frame) probe.draws.push({
          at, work: performance.now() - at, calls: r.info.render.calls, dpr: r.getPixelRatio(),
        });
      });
    });
    const url = pathToFileURL(resolve(file));
    url.searchParams.set('lang', 'zh');
    await page.goto(url.href);
    await page.waitForFunction(() => window.__booted === true);
    await waitForStill(page);
    const result = await page.evaluate(async () => {
      const r = window.__three.renderer, gl = r.getContext(), probe = window.probe;
      const sleep = ms => new Promise(ok => setTimeout(ok, ms));
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      const initial = { calls: r.info.render.calls, triangles: r.info.render.triangles, dpr: r.getPixelRatio() };
      probe.enabled = true;
      await sleep(500);
      const idle = { callbacks: probe.callbacks, frames: probe.draws.length };
      const panel = document.querySelector('#panel');
      for (let i = 0; i < 30; i++) {
        await new Promise(probe.raf);
        panel.dispatchEvent(new PointerEvent('pointermove', {
          pointerType: 'mouse', bubbles: true, clientX: 80 + i * 2, clientY: 160 + i,
        }));
      }
      await sleep(300);
      const panelFrames = probe.draws.length - idle.frames;
      const toggle = document.querySelector('#rotate-toggle');
      toggle.click();
      await sleep(1000); // 留出进入自转、适应负载的时间
      probe.draws.length = 0;
      await sleep(4000);
      probe.enabled = false;
      toggle.click();
      return { gpu, width: innerWidth, height: innerHeight, initial, idle, panelFrames, spin: probe.draws };
    });
    await waitForStill(page);
    await page.mouse.move(730, 350);
    await page.mouse.down();
    await page.evaluate(() => { window.probe.draws.length = 0; window.probe.enabled = true; });
    await page.mouse.move(980, 470, { steps: 58 });
    await page.mouse.move(730, 350, { steps: 58 });
    await page.mouse.up();
    const drag = await page.evaluate(() => { window.probe.enabled = false; return window.probe.draws; });
    await waitForStill(page);
    const restoredDpr = await page.evaluate(() => window.__three.renderer.getPixelRatio());
    console.log(JSON.stringify({ file, ...result, spin: summarize(result.spin), drag: summarize(drag), restoredDpr }, null, 2));
  } finally {
    await page.close();
  }
}

const browser = await openBrowser({ software, deviceScaleFactor: software ? 1 : 2 });
try {
  for (const file of files) await measure(browser, file);
} finally {
  await browser.close();
}
