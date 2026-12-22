// 语义熵仪表组件:右上角实时仪表。熵 = f(阶段, 已揭示交织数, 策略开关)。
// 只有目标改变才启动独立的 DOM 动画。数值收敛后停止,不维持 WebGL 重绘。

import { mount, $ } from './dom.js';
import { L } from '../i18n/index.js';
import { TANGLES } from '../data/tangles.js';
import { STRAT_FACTORS } from '../data/strategies.js';
import { state } from '../core/state.js';
import { expK } from '../core/three-utils.js';

export const meterEl = mount(`
<div id="meter">
  <div class="m-title">${L.ui.meter.title}</div>
  <div class="m-row"><span id="entropy-val">0%</span><span id="entropy-zone"></span></div>
  <div class="bar"><div id="entropy-fill"></div><i style="left:30%"></i><i style="left:65%"></i></div>
  <div class="zones"><span class="z-ok">${L.ui.meter.scaleOk}</span><span class="z-mid">${L.ui.meter.scaleMid}</span><span class="z-bad">${L.ui.meter.scaleBad}</span></div>
</div>`);

let entropyTarget = 0, entropyShown = -1, lastZone = '';
const elFill = $('entropy-fill'), elZone = $('entropy-zone'), elVal = $('entropy-val');
let frameId = null, lastTime = 0, lastPercent = -1;

function calcEntropy() {
  const s = state.stage;
  if (s === 0) return 72;
  if (s === 1) return 8;
  if (s === 2) return 20;
  if (s === 3) return 26 + 62 * (state.revealed / TANGLES.length);
  if (s === 4) return 88;
  if (s === 5) return 94;
  if (s === 6) return 100;
  let e = 100;
  for (const [k, f] of Object.entries(STRAT_FACTORS)) if (state.strat[k]) e *= f;
  return e;
}

export function updateEntropy() {
  entropyTarget = calcEntropy();
  if (entropyShown < 0) {
    entropyShown = entropyTarget;
    paintEntropy();
  } else if (frameId === null && entropyShown !== entropyTarget && state.stage !== 9) {
    lastTime = performance.now();
    frameId = requestAnimationFrame(stepEntropy);
  }
}

function stepEntropy(timestamp) {
  const dt = Math.max(0, timestamp - lastTime) / 1000;
  lastTime = timestamp;
  entropyShown += (entropyTarget - entropyShown) * expK(dt, 3.7);
  if (Math.abs(entropyTarget - entropyShown) < .15) entropyShown = entropyTarget;
  paintEntropy();
  frameId = entropyShown === entropyTarget ? null : requestAnimationFrame(stepEntropy);
}

function paintEntropy() {
  const percent = Math.round(entropyShown);
  if (percent !== lastPercent) {
    elVal.textContent = percent + '%';
    lastPercent = percent;
  }
  elFill.style.transform = 'scaleX(' + Math.max(.02, entropyShown / 100) + ')';
  const zone = entropyShown < 30 ? 'ok' : entropyShown < 65 ? 'mid' : 'bad';
  if (zone !== lastZone) { // 区间文案/配色只在跨区时写
    lastZone = zone;
    const [txt, color] = zone === 'ok' ? [L.ui.meter.zoneOk, '#5dd39e'] : zone === 'mid' ? [L.ui.meter.zoneMid, '#ffb84d'] : [L.ui.meter.zoneBad, '#ff4d6d'];
    elZone.textContent = txt; elZone.style.color = color; elVal.style.color = color;
    elFill.style.background = `linear-gradient(90deg,#5dd39e,${color})`;
  }
}

/* 树之树(STEP 9)看的是生长顺序,不看熵——整表隐藏 */
export function setMeterVisible(v) {
  meterEl.style.display = v ? 'block' : 'none';
  if (!v && frameId !== null) {
    cancelAnimationFrame(frameId);
    frameId = null;
  }
}
