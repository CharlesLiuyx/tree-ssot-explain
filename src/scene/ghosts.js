// 幽灵根系统:仓库边界大环 + 每树虚线小环(可自成仓库) + 环外幽灵根与虚线;
// 「显式化」开启后幽灵根被收编进边界(虚线变实线、青转金),被牵住的节点停止闪烁。
// 全部虚线/实线共用一份端点缓冲,每段独立计算虚线起点。

import * as THREE from 'three';
import { GOLD, GHOSTC, BOUNDARY_CENTER } from '../config.js';
import { GHOSTS } from '../data/ghosts.js';
import { nodesById, trees, nodeWorld } from '../core/registry.js';
import { state, stratOn, runtime } from '../core/state.js';
import { V3, expK, statik, makeInstances, makeRingInstances, makeSegments, setSegment, syncSegments } from '../core/three-utils.js';
import { addDetailLevels } from './detail.js';
import { setNodeEmissive } from './pools.js';
import { Label } from './labels.js';
import { scene } from './context.js';
import { L } from '../i18n/index.js';

export const boundaryCenter = V3(...BOUNDARY_CENTER);
const ghostGroup = new THREE.Group(); ghostGroup.position.copy(boundaryCenter); scene.add(ghostGroup);

// 仓库边界:圆环之内 = AI 能读到的全部文本
const boundaryRing = new THREE.Mesh(new THREE.TorusGeometry(94, .16, 8, 160),
  new THREE.MeshBasicMaterial({ color: GHOSTC, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
boundaryRing.rotation.x = Math.PI / 2; boundaryRing.position.y = .2; boundaryRing.visible = false;
ghostGroup.add(boundaryRing);
addDetailLevels(boundaryRing, new THREE.TorusGeometry(94, .16, 5, 128), new THREE.TorusGeometry(94, .16, 4, 96));

let bLab, trLab, treeRings, treeDiscs;
const SEGMENTS = 22;
const ringMat = new THREE.MeshBasicMaterial({ color: GHOSTC, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
const discMat = new THREE.MeshBasicMaterial({ color: GHOSTC, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });

// 整片森林共用一组虚线弧段和一组圆盘。半径受最近邻限制,避免两个仓库重叠。
function buildTreeRings() {
  const step = Math.PI * 2 / SEGMENTS;
  treeRings = makeRingInstances(ringMat, trees.length * SEGMENTS, .18, 8, step * .66);
  addDetailLevels(treeRings, new THREE.TorusGeometry(1, .18, 4, 4, step * .66), new THREE.TorusGeometry(1, .18, 3, 1, step * .66));
  treeDiscs = makeInstances(new THREE.CircleGeometry(1, 40), discMat, trees.length);
  scene.add(treeRings, treeDiscs);
  const flat = new THREE.Matrix4().makeRotationX(Math.PI / 2);
  const m = new THREE.Matrix4();
  trees.forEach((tr, i) => {
    let extent = 0, near = Infinity;
    for (const n of tr.nodes) extent = Math.max(extent, Math.hypot(n.anchor.x, n.anchor.z));
    for (const o of trees) if (o !== tr)
      near = Math.min(near, Math.hypot(o.def.pos[0] - tr.def.pos[0], o.def.pos[2] - tr.def.pos[2]));
    const r = Math.min(extent + 1.2, near / 2 - .3);
    for (let j = 0; j < SEGMENTS; j++) {
      const slot = i * SEGMENTS + j;
      treeRings.geometry.attributes.aRadius.setX(slot, r);
      treeRings.setMatrixAt(slot, m.makeRotationZ(j * step).premultiply(flat));
    }
    treeDiscs.setMatrixAt(i, m.makeScale(r - .4, r - .4, 1).premultiply(flat));
  });
  syncTreeRings();
}

// 分层动画只有平移,复用初始旋转和缩放。只在树真的移动时更新两份矩阵。
function syncTreeRings() {
  const rings = treeRings.instanceMatrix, discs = treeDiscs.instanceMatrix;
  let changed = false;
  for (let i = 0; i < trees.length; i++) {
    const { x, y, z } = trees[i].group.position;
    const offset = i * 16 + 12;
    if (discs.array[offset] === Math.fround(x) && discs.array[offset + 1] === Math.fround(y + .2) && discs.array[offset + 2] === Math.fround(z)) continue;
    changed = true;
    discs.array[offset] = x; discs.array[offset + 1] = y + .2; discs.array[offset + 2] = z;
    for (let j = 0; j < SEGMENTS; j++) {
      const k = (i * SEGMENTS + j) * 16 + 12;
      rings.array[k] = x; rings.array[k + 1] = y + .2; rings.array[k + 2] = z;
    }
  }
  if (changed) rings.needsUpdate = discs.needsUpdate = true;
}

const lineCount = GHOSTS.reduce((n, g) => n + g.t.length, 0);
const dashed = makeSegments(lineCount, new THREE.LineDashedMaterial({
  color: GHOSTC, transparent: true, dashSize: 1.2, gapSize: .8, depthWrite: false,
}));
const solid = new THREE.LineSegments(dashed.geometry, new THREE.LineBasicMaterial({ color: GOLD, transparent: true, depthWrite: false }));
solid.frustumCulled = false;
solid.renderOrder = dashed.renderOrder;
const collected = new THREE.Vector3(), target = new THREE.Vector3();

// 幽灵根只在位置和闪烁幅度上不同。外壳和内核各绘制一次。
const wireGeo = new THREE.IcosahedronGeometry(2.6, 1);
const wireColor = new THREE.InstancedBufferAttribute(new Float32Array(GHOSTS.length * 4), 4)
  .setUsage(THREE.DynamicDrawUsage);
wireGeo.setAttribute('color', wireColor);
const wires = makeInstances(wireGeo, new THREE.MeshBasicMaterial({
  vertexColors: true, wireframe: true, transparent: true, depthWrite: false,
}), GHOSTS.length, 2);
const cores = makeInstances(new THREE.IcosahedronGeometry(1.1, 0), new THREE.MeshBasicMaterial({
  transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
}), GHOSTS.length, 2);
const axis = V3(.2, 1, .3).normalize(), rotation = new THREE.Matrix4(), positionMatrix = new THREE.Matrix4();
export const ghostsVisible = () => wires.visible;

export function pulseGhosts(pulse) {
  if (wires.visible) for (const g of GHOSTS)
    wireColor.setW(g.idx, Math.min(1, wireColor.getW(g.idx) + .3 * pulse));
  solid.material.opacity = Math.min(1, solid.material.opacity + .35 * pulse);
}

export function buildGhosts() {
  const bEl = document.createElement('div'); bEl.className = 'glabel';
  bEl.innerHTML = L.ui.scene.boundaryLabel;
  bLab = new Label(bEl); bLab.position.set(0, 2.4, 86); bLab.visible = false;
  ghostGroup.add(bLab);

  buildTreeRings();
  const trEl = document.createElement('div'); trEl.className = 'glabel';
  trEl.innerHTML = L.ui.scene.treeRingLabel;
  trLab = new Label(trEl); trLab.position.set(0, 1.6, treeRings.geometry.attributes.aRadius.getX(SEGMENTS) + 1.4); trLab.visible = false;
  trees[1].group.add(trLab);

  dashed.visible = solid.visible = false;
  ghostGroup.add(dashed, statik(solid));
  wires.visible = cores.visible = false;
  ghostGroup.add(wires, cores);
  GHOSTS.forEach((g, i) => {
    g.idx = i;
    g.targets = g.t.map(id => {
      const n = nodesById.get(id);
      if (!n) throw new Error('GHOST 目标不存在: ' + id);
      n.ghost = g; return n;
    });
    g.center = new THREE.Vector3();
    const el = document.createElement('div'); el.className = 'glabel';
    el.innerHTML = L.ui.scene.ghostLabel(g.n);
    g.label = new Label(el); g.label.position.set(0, 4.2, 0); g.label.visible = false;
    ghostGroup.add(g.label);
  });
}

let blend = 0, ghostCollect = 0, layerBlend = 0;
function approach(value, target, k) {
  const next = value + (target - value) * k;
  return Math.abs(next - target) < .001 ? target : next;
}

/* 每帧:边界环/树环淡入淡出,幽灵根漂浮或被收编,虚线端点跟随节点 */
export function updateGhosts(t, dt) {
  const stage = state.stage;
  const show = stage === 0 || (stage >= 5 && stage !== 9);
  const faint = stage === 0 ? .45 : 1;
  const dim = stage === 6 ? .15 : 1;
  // 渐变速率:淡入淡出(kFade)要跟得上 150ms 的切步转场;位移类(kMove:收编/分层撑大)稍缓仍有过程感
  const kFade = expK(dt, 8), kMove = expK(dt, 6.5);
  const collectTarget = stratOn('explicit') ? 1 : 0;
  const layerTarget = stratOn('layer') ? 1 : 0;
  const fadeTarget = show ? 1 : 0;
  ghostCollect = approach(ghostCollect, collectTarget, kMove);
  layerBlend = approach(layerBlend, layerTarget, kMove);
  const ghostLayerK = 1 + .45 * layerBlend, ringScaleK = 1 + .62 * layerBlend;
  boundaryRing.scale.setScalar(ringScaleK);
  const ringTarget = (show ? 1 : 0) * faint * dim * .32;
  boundaryRing.material.opacity = approach(boundaryRing.material.opacity, ringTarget, kFade);
  boundaryRing.visible = boundaryRing.material.opacity > .01;
  bLab.visible = show && stage >= 5 && dim === 1;
  bLab.position.set(0, 2.4, 86 * ringScaleK);
  // 树环:分层开启时树被压进层间(墙与接口环接管边界感),树环随之淡出
  const treeTarget = (show ? 1 : 0) * faint * dim * .42 * (1 - layerBlend);
  ringMat.opacity = approach(ringMat.opacity, treeTarget, kFade);
  discMat.opacity = ringMat.opacity * .18;
  const treeRingVis = ringMat.opacity > .01;
  if (treeRingVis && (runtime.linkDirty || !treeRings.visible)) syncTreeRings();
  treeRings.visible = treeDiscs.visible = treeRingVis;
  trLab.visible = show && stage >= 5 && dim === 1 && layerBlend < .5;
  blend = approach(blend, fadeTarget, kFade);
  const on = blend > .02, op = blend * faint * dim;
  dashed.visible = on && ghostCollect < .999;
  solid.visible = on && ghostCollect > .02;
  dashed.material.opacity = .5 * op * (1 - ghostCollect);
  solid.material.opacity = .55 * op * ghostCollect;
  wires.visible = cores.visible = on;
  const col = ghostCollect > .5 ? GOLD : GHOSTC;
  wires.material.color.setHex(col); cores.material.color.setHex(col);
  cores.material.opacity = .5 * op;
  rotation.makeRotationAxis(axis, t * .288);
  let segment = 0;
  for (const g of GHOSTS) {
    g.label.visible = blend > .5 && show && stage >= 5 && dim === 1;
    if (!on) continue;
    // 位置:游离在边界外 ←→(显式化后)被收编进边界内
    g.center.set(g.pos[0] * ghostLayerK, g.pos[1], g.pos[2] * ghostLayerK);
    collected.set(g.pos[0] * ghostLayerK * .42, 13, g.pos[2] * ghostLayerK * .42);
    g.center.lerp(collected, ghostCollect);
    g.center.y += Math.sin(t * .8 + g.idx * 1.9) * .9;
    g.label.position.copy(g.center);
    g.label.position.y += 4.2;
    wires.setMatrixAt(g.idx, rotation.setPosition(g.center));
    cores.setMatrixAt(g.idx, positionMatrix.setPosition(g.center));
    wireColor.setXYZW(g.idx, 1, 1, 1, (.42 + .2 * Math.sin(t * 2.2 + g.idx) + ghostCollect * .2) * op);
    for (let i = 0; i < g.targets.length; i++) {
      const n = g.targets[i];
      setSegment(dashed, segment++, g.center, nodeWorld(n, target).sub(ghostGroup.position));
      if (runtime.hovered === n) continue;
      const flicker = show && stage >= 5 && stage !== 6 && ghostCollect < .5;
      setNodeEmissive(n, flicker ? .38 + .5 * Math.abs(Math.sin(t * 5 + g.idx * 2 + i * 1.3)) : .38);
    }
  }
  if (on) {
    syncSegments(dashed);
    wireColor.needsUpdate = true;
    wires.instanceMatrix.needsUpdate = cores.instanceMatrix.needsUpdate = true;
  }
  return blend !== fadeTarget || ghostCollect !== collectTarget || layerBlend !== layerTarget ||
    boundaryRing.material.opacity !== ringTarget || ringMat.opacity !== treeTarget;
}
