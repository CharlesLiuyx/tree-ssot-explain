import { existsSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

/* ---------- 定位系统 Chrome(不下载浏览器,puppeteer-core 只当遥控器) ---------- */
function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const candidates = [
    '/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/local/bin/google-chrome',
    '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ];
  const hit = candidates.find(existsSync);
  if (!hit) throw new Error('未找到 Chrome/Chromium —— 请安装,或用环境变量 CHROME_PATH 指定可执行文件路径');
  return hit;
}

export function openBrowser({ software = false, deviceScaleFactor = 1 } = {}) {
  return puppeteer.launch({
    executablePath: findChrome(),
    headless: true,
    args: [
      ...(process.getuid?.() === 0 || process.env.CI ? ['--no-sandbox'] : []),
      '--disable-dev-shm-usage',      // CI 的 /dev/shm 常太小
      '--enable-unsafe-swiftshader',  // 无 GPU 时允许使用软件 WebGL
      '--hide-scrollbars',
      ...(software ? ['--use-angle=swiftshader'] : []),
    ],
    defaultViewport: software
      ? { width: 1280, height: 800, deviceScaleFactor }
      : { width: 1440, height: 900, deviceScaleFactor },
  });
}
