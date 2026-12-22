// 按需调度:同一帧内的输入合并处理。相机、播放和过渡全部停止后不再请求 rAF。
// 拾取可以单独唤醒,只有节点高亮发生变化才重绘。仪表有独立的 DOM 动画。

import { renderer, scene, camera, controls, setWakeHandler, effectActive, gestureActive, stepControls, prepareCanvas } from '../scene/context.js';
import { FramePacing } from '../core/frame-pacing.js';
import { tweens, stepTweens } from '../core/tween.js';
import { runtime } from '../core/state.js';
import { syncBranches } from '../scene/trees.js';
import { updateDetail } from '../scene/detail.js';
import { updatePools } from '../scene/pools.js';
import { updateGravity } from '../scene/gravity.js';
import { updateGhosts } from '../scene/ghosts.js';
import { updateLawFx } from '../scene/law-fx.js';
import { updateMeta, metaActive } from '../scene/meta-tree.js';
import { updatePlatform } from '../scene/platform.js';
import { updateTangles } from '../scene/tangles.js';
import { updateCollapse } from '../scene/collapse.js';
import { radar } from '../scene/strategies-fx.js';
import { renderLabels } from '../scene/labels.js';
import { stepPlayback } from './director.js';
import { doHover } from './hover.js';

const pacing = new FramePacing();
let frameId = null, dirty = true, running = false, moving = false, contextLost = false;
let previous = 0, elapsed = 0;

export function scheduleFrame() {
  if (frameId === null && !document.hidden && !contextLost) frameId = requestAnimationFrame(animate);
}

function invalidate() {
  dirty = true;
  scheduleFrame();
}

function animate(timestamp) {
  frameId = null;
  if (document.hidden || contextLost) return;
  const start = performance.now();
  const hoverChanged = doHover();
  if (!dirty && !running) {
    if (hoverChanged) renderer.render(scene, camera);
    return;
  }

  const gesturing = gestureActive(start);
  const smooth = gesturing || moving || controls.autoRotate || tweens.size > 0;
  if (!pacing.shouldRender(timestamp, smooth, !running)) {
    scheduleFrame();
    return;
  }
  dirty = false;
  // 装饰和播放头只按实际播放时间推进,唤醒时不补算休眠期间的位移。
  const dt = running ? Math.max(0, Math.min(.1, (timestamp - previous) / 1000)) : 1 / 60;
  elapsed += dt;
  previous = timestamp;
  stepTweens();
  const playing = stepPlayback(dt);
  const pulling = updateGravity(elapsed, dt);
  const fading = updateGhosts(elapsed, dt);
  const pulsing = updateLawFx(elapsed);
  updateMeta(elapsed, dt);
  const moved = runtime.linkDirty;
  if (moved) { syncBranches(); runtime.linkDirty = false; }
  moving = stepControls(dt);

  updatePlatform(elapsed);
  if (radar.visible) radar.rotation.z = elapsed * .5;
  updateCollapse(elapsed);

  running = gesturing || controls.autoRotate || moving || tweens.size > 0 || pulling || fading || pulsing ||
    playing || metaActive() || effectActive(start);
  const level = running ? pacing.level : 0;
  prepareCanvas(pacing.pixelRatio(devicePixelRatio, running));
  const detail = updateDetail(level, camera.position.distanceTo(controls.target));
  updateTangles(elapsed, moved || runtime.platformDirty, detail);
  runtime.platformDirty = false;
  updatePools(elapsed, moved, level);
  renderer.render(scene, camera);
  renderLabels(camera);
  if (running) {
    pacing.record(performance.now() - start);
    scheduleFrame();
  } else {
    pacing.reset();
  }
}

function suspend() {
  if (frameId !== null) cancelAnimationFrame(frameId);
  frameId = null;
  running = false;
  pacing.reset();
}

export function startLoop() {
  setWakeHandler(invalidate);
  document.addEventListener('visibilitychange', () => document.hidden ? suspend() : invalidate());
  renderer.domElement.addEventListener('webglcontextlost', () => { contextLost = true; suspend(); });
  renderer.domElement.addEventListener('webglcontextrestored', () => { contextLost = false; invalidate(); });
  animate(performance.now());
}
