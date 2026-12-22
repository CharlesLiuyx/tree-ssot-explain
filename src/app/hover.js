// 悬停系统:解析拾取节点/纠缠线/引力束/幽灵根/元节点,推送详情到 tooltip 组件。
// 全部用「射线×球 / 射线×线段」解析求交(不再对数百个网格做三角形遍历);
// 仅在鼠标移动后才重新拾取;鼠标悬在 UI 面板上时让位给名词解释。

import * as THREE from 'three';
import { GRAVITY } from '../data/gravity.js';
import { GHOSTS } from '../data/ghosts.js';
import { allNodes, nodeWorld } from '../core/registry.js';
import { state, runtime } from '../core/state.js';
import { raySphereT } from '../core/three-utils.js';
import { camera, renderer } from '../scene/context.js';
import { pickTangle } from '../scene/tangles.js';
import { setNodeEmissive } from '../scene/pools.js';
import { platNodes, platformGroup } from '../scene/platform.js';
import { metaItems, metaGroup } from '../scene/meta-tree.js';
import { beams } from '../scene/gravity.js';
import { boundaryCenter, ghostsVisible } from '../scene/ghosts.js';
import { showTooltip, hideTooltip } from '../ui/tooltip.js';
import { nodeInfoHTML, tangleInfoHTML, gravityInfoHTML, ghostInfoHTML, metaInfoHTML } from '../ui/node-info.js';

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2(-2, -2); // 初始在视锥外:鼠标未动时不凭空触发悬停
let pending = false, overCanvas = false;
let requestPick;

// 只在画布内拾取,同一帧合并多次移动。拖动时让位于相机,离开画布时清除一次。
export function initHover(schedule) {
  requestPick = schedule;
  const canvas = renderer.domElement;
  canvas.addEventListener('pointermove', e => {
    if (e.buttons || e.pointerType === 'touch') return;
    pointer.x = (e.clientX / innerWidth) * 2 - 1;
    pointer.y = -(e.clientY / innerHeight) * 2 + 1;
    overCanvas = pending = true;
    requestPick();
  });
  for (const type of ['pointerdown', 'pointerleave', 'pointercancel', 'wheel'])
    canvas.addEventListener(type, clearHover, { passive: true });
  addEventListener('blur', clearHover);
}

export function clearHover() {
  overCanvas = false;
  pending = !!runtime.hovered;
  if (pending) requestPick();
}

function unhover() {
  const h = runtime.hovered;
  if (!h) return;
  if (runtime.hoveredKind === 'node') setNodeEmissive(h, h.platform ? .35 : .38);
  runtime.hovered = null; runtime.hoveredKind = '';
  hideTooltip();
}

const _c = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _onRay = new THREE.Vector3();
const LINE_TH = 1.0; // 幽灵根虚线的拾取半径(与旧版 raycaster.params.Line.threshold 一致)

/* 返回值表示是否需要重绘 3D。纯文字提示只改 DOM。 */
export function doHover() {
  if (!pending) return false;
  pending = false;
  const wasNode = runtime.hoveredKind === 'node';
  if (!overCanvas) {
    unhover();
    return wasNode;
  }
  raycaster.setFromCamera(pointer, camera);
  const ray = raycaster.ray;
  let kind = '', data = null, bestT = Infinity;
  const take = (t, k, d) => { if (t >= 0 && t < bestT) { bestT = t; kind = k; data = d; } };

  // 节点球(树之树阶段让位给元节点)
  if (state.stage !== 9) {
    for (const n of allNodes) take(raySphereT(ray, nodeWorld(n, _c), n.radius), 'node', n);
    if (platformGroup.visible)
      for (const n of Object.values(platNodes))
        take(raySphereT(ray, nodeWorld(n, _c), n.radius * platformGroup.scale.x), 'node', n);
  } else {
    for (const it of metaItems) {
      if (!it.size) continue;
      _c.copy(it.pos).add(metaGroup.position);
      take(raySphereT(ray, _c, it.size), 'meta', it.meta);
    }
  }
  // 纠缠管(射线-折线段距离)
  const tg = pickTangle(ray);
  if (tg) take(tg.t, 'tangle', tg.tangle);
  // 引力束(线段)
  if (beams.visible) for (const g of GRAVITY) {
    nodeWorld(g.na, _a); nodeWorld(g.nb, _b);
    if (ray.distanceSqToSegment(_a, _b, _onRay) < .45 * .45) take(_onRay.distanceTo(ray.origin), 'gravity', g);
  }
  // 幽灵根(球壳 + 虚线)
  if (ghostsVisible()) for (const g of GHOSTS) {
    _c.copy(g.center).add(boundaryCenter);
    take(raySphereT(ray, _c, 2.6), 'ghost', g);
    for (const n of g.targets) {
      nodeWorld(n, _b);
      if (ray.distanceSqToSegment(_c, _b, _onRay) < LINE_TH * LINE_TH) take(_onRay.distanceTo(ray.origin), 'ghost', g);
    }
  }

  if (runtime.hovered === data) return false;
  unhover();
  if (data) {
    runtime.hovered = data; runtime.hoveredKind = kind;
    if (kind === 'node') {
      setNodeEmissive(data, 1.0);
      showTooltip(nodeInfoHTML(data));
    } else if (kind === 'meta') showTooltip(metaInfoHTML(data));
    else if (kind === 'tangle') showTooltip(tangleInfoHTML(data));
    else if (kind === 'gravity') showTooltip(gravityInfoHTML(data));
    else if (kind === 'ghost') showTooltip(ghostInfoHTML(data));
  }
  return wasNode || kind === 'node';
}
