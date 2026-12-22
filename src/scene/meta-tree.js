// 树之树系统(STEP 9):每棵树坍缩成一个元节点,按「从谁的痛点里长出来」连成更大的树;
// 金色序号 = 生长次序;虚线垂向下方森林里这棵树的真身。切路径(runtime.metaPathIdx)后重新生长。
// 生长必须点击 ▶ 才开始(runtime.metaPlaying):进入本步时静止在 0,长完自动停(onMetaDone 通知面板),
// 暂停/长完后场景可休眠(metaActive 供主循环判定)。
// 生长速度可调(runtime.metaSpeed,面板滑杆):播放头按倍速逐帧累加,中途调速不跳变。

import * as THREE from 'three';
import { GOLD, lvlOf } from '../config.js';
import { META_PATHS } from '../data/meta-paths.js';
import { treeById } from '../core/registry.js';
import { runtime } from '../core/state.js';
import { easeOut } from '../core/tween.js';
import { V3, makeInstances, setCylinder, makeSegments, setSegment, syncSegments } from '../core/three-utils.js';
import { nodePool } from './pools.js';
import { Label } from './labels.js';
import { scene } from './context.js';
import { boundaryCenter } from './ghosts.js';
import { L } from '../i18n/index.js';

export const metaGroup = new THREE.Group();
metaGroup.position.copy(boundaryCenter); metaGroup.visible = false; scene.add(metaGroup);

export const metaItems = [];
let metaEl = 0;   // 生长播放头(秒,1× 基准时间轴)
let metaEnd = 0;  // 全部长完的时刻(1× 基准;含最后一球冒出)
const META_STEP = .36, META_GROW = .31; // 1× 基准节奏(默认即比旧版快一倍,更爽快;0.5× 可回到旧节奏)
const META_TAIL = .6; // 长完后的收尾余量:让最后的标签/呼吸安定一拍再休眠

let onMetaDone = null; // 生长播放完毕的回调(director 装配为面板播放按钮复位)
export function setOnMetaDone(fn) { onMetaDone = fn; }

/* 是否需要主循环持续渲染:仅「可见且正在生长」;暂停/长完即可休眠(空闲零 CPU) */
export const metaActive = () => metaGroup.visible && runtime.metaPlaying;
export const metaFinished = () => metaEl >= metaEnd;
export function rewindMeta() { metaEl = 0; } // 重播:播放头归零(几何复用,不必重建)

// 不同路径的节点数可不同。首次进入时按最长路径预分配,切换时只改布局和标签。
const labels = [];
const cylinder = new THREE.Object3D(), matrix = new THREE.Matrix4();
const dropPoint = new THREE.Vector3(), branchEnd = new THREE.Vector3();
let orbs, branches, drops, rim, path;
function createPools() {
  const count = Math.max(...META_PATHS.map(p => p.seq.length));
  orbs = nodePool(metaGroup, count, 24, 18);
  branches = makeInstances(new THREE.CylinderGeometry(.2, .2, 1, 6, 1, true),
    new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity: .4 }), count - 1);
  rim = new THREE.Mesh(new THREE.SphereGeometry(3.9, 14, 10),
    new THREE.MeshBasicMaterial({ color: GOLD, wireframe: true, transparent: true, opacity: .4 }));
  rim.renderOrder = 2;
  drops = makeSegments(count, new THREE.LineDashedMaterial({
    vertexColors: true, transparent: true, dashSize: 1.6, gapSize: 1.3, depthWrite: false,
  }));
  metaGroup.add(branches, rim, drops);
  for (let i = 0; i < count; i++) {
    const el = document.createElement('div');
    el.className = 'mlabel';
    const lab = new Label(el);
    labels.push(lab);
    metaGroup.add(lab);
  }
}

export function buildMetaTree() {
  if (!orbs) createPools();
  rewindMeta();
  const P = META_PATHS[runtime.metaPathIdx];
  if (P === path) return;
  path = P;
  metaItems.length = 0;
  for (const label of labels) label.visible = false;
  const kids = {}, depth = {};
  P.seq.forEach(s => { kids[s.t] = []; });
  P.seq.forEach(s => { if (s.p) kids[s.p].push(s.t); depth[s.t] = s.p ? depth[s.p] + 1 : 0; });
  // 叶序定 x:整棵元树自然摊开
  const xs = {}; let leaf = 0;
  (function place(id) {
    const c = kids[id];
    if (!c.length) { xs[id] = leaf++; return; }
    c.forEach(place);
    xs[id] = (xs[c[0]] + xs[c[c.length - 1]]) / 2;
  })(P.seq[0].t);
  const W = 18, DY = 11.5, Y0 = 24;
  const posOf = id => V3((xs[id] - (leaf - 1) / 2) * W, Y0 + depth[id] * DY, 0);
  const { color } = drops.geometry.attributes;
  P.seq.forEach((s, i) => {
    const tr = treeById[s.t], pos = posOf(s.t), lab = labels[i];
    const { r, g, b } = new THREE.Color(tr.def.color);
    orbs.color.setXYZ(i, r, g, b);
    color.setXYZW(i * 2, r, g, b, 0);
    color.setXYZW(i * 2 + 1, r, g, b, 0);
    lab.element.innerHTML = `<span style="color:#${tr.def.color.toString(16).padStart(6, '0')}"><span class="seq">${i + 1}</span>${tr.def.short}</span>` +
      (s.p ? '' : `<span class="mroot">${L.ui.scene.metaRootBadge}</span>`);
    const meta = { seq: s, idx: i, def: tr.def, parentDef: s.p ? treeById[s.p].def : null };
    metaItems.push({ i, tr, lab, meta, pos, parent: s.p ? posOf(s.p) : null, size: 0,
      radius: tr.def.kind === 'biz' ? 3 : 2.5, rootY: lvlOf(tr.def.kind, 0).y, at: .18 + i * META_STEP });
  });
  orbs.color.needsUpdate = true;
  metaEnd = .18 + (P.seq.length - 1) * META_STEP + META_GROW + META_TAIL;
  syncDrops();
}

// 垂线两端只有切换路径或下方森林移动才变化。平时仅上传每条线的透明度。
function syncDrops() {
  for (const m of metaItems) {
    const { x, z } = m.tr.group.position;
    dropPoint.set(x, m.rootY, z).sub(metaGroup.position);
    setSegment(drops, m.i, m.pos, dropPoint);
  }
  syncSegments(drops);
}

/* 每帧:按拓扑序逐个「长出」——先从父节点把枝长过来,长到了球再冒出来。
   播放头只在 metaPlaying 时按 runtime.metaSpeed 倍速累加(而非按绝对时刻换算),滑杆中途调速也平滑;
   长完自动停播并通知面板——此后场景休眠,悬停唤醒时静态帧照常渲染。 */
export function updateMeta(t, dt) {
  if (!metaGroup.visible) return;
  if (runtime.metaPlaying) {
    metaEl += dt * runtime.metaSpeed;
    if (metaEl >= metaEnd) { runtime.metaPlaying = false; onMetaDone && onMetaDone(); }
  }
  if (runtime.linkDirty) syncDrops();
  let nodes = 0, edges = 0, lines = 0;
  const { color } = drops.geometry.attributes;
  rim.visible = false;
  for (const m of metaItems) {
    const k = Math.min(1, Math.max(0, (metaEl - m.at) / META_GROW));
    if (m.parent && k > 0) {
      const progress = easeOut(Math.min(1, k / .62));
      if (m.progress !== progress) {
        m.progress = progress;
        setCylinder(cylinder, m.parent, branchEnd.lerpVectors(m.parent, m.pos, progress));
        branches.setMatrixAt(edges, cylinder.matrix);
        branches.instanceMatrix.needsUpdate = true;
      }
      edges++;
    }
    const ok = m.parent ? Math.max(0, (k - .55) / .45) : k;
    m.lab.visible = ok > .72;
    if (!ok) { m.size = 0; continue; }
    const scale = .01 + easeOut(ok) * .99;
    if (m.size !== m.radius * scale) {
      m.size = m.radius * scale;
      orbs.mesh.setMatrixAt(m.i, matrix.makeScale(m.size, m.size, m.size).setPosition(m.pos));
      orbs.mesh.instanceMatrix.needsUpdate = true;
      m.lab.position.copy(m.pos);
      m.lab.position.y += (m.radius + 1.6) * scale;
    }
    orbs.extra.setXY(m.i, .45 + .18 * Math.sin(t * 2.1 + m.i * .8) + .6 * (1 - k), 1);
    nodes++;
    if (!m.parent) {
      rim.visible = true;
      rim.position.copy(m.pos);
      rim.scale.setScalar(scale);
      rim.rotation.y = t * .5;
    }
    if (ok > .4) {
      const alpha = .2 * ((ok - .4) / .6) * (.7 + .3 * Math.sin(t * 1.6 + m.i));
      color.setW(m.i * 2, alpha);
      color.setW(m.i * 2 + 1, alpha);
      lines++;
    }
  }
  orbs.mesh.count = nodes;
  orbs.mesh.visible = nodes > 0;
  if (nodes) orbs.extra.needsUpdate = true;
  branches.count = edges;
  branches.visible = edges > 0;
  drops.geometry.setDrawRange(0, lines * 2);
  drops.visible = lines > 0;
  if (lines) color.needsUpdate = true;
}
