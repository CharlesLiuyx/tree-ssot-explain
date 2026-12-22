// 引力对的光束、气泡和气泡线框各用一个实例池。移动时同步位置,
// 静止时只更新呼吸透明度与粒子。共域气泡的强度由法则聚光叠加。

import * as THREE from 'three';
import { GOLD, MAGENTA } from '../config.js';
import { GRAVITY, GRAVITY_KINDS } from '../data/gravity.js';
import { nodesById, nodeWorld } from '../core/registry.js';
import { state, stratOn, runtime } from '../core/state.js';
import { makeInstances, setCylinder, expK } from '../core/three-utils.js';
import { emitDot, DOTS_PER_PAIR, setNodeEmissive } from './pools.js';
import { addDetailLevels } from './detail.js';
import { Label } from './labels.js';
import { scene } from './context.js';
import { L } from '../i18n/index.js';

const cylinder = new THREE.Object3D();
const center = new THREE.Matrix4();
const particle = new THREE.Vector3(), start = new THREE.Vector3(), end = new THREE.Vector3();
const magenta = new THREE.Color(MAGENTA);
const beamColors = new THREE.InstancedBufferAttribute(new Float32Array(GRAVITY.length * 4), 4)
  .setUsage(THREE.DynamicDrawUsage);
const beamGeo = new THREE.CylinderGeometry(.14, .14, 1, 6, 1, true);
beamGeo.setAttribute('color', beamColors);
export const beams = makeInstances(beamGeo, new THREE.MeshBasicMaterial({
  vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
}), GRAVITY.length, 2);
const bubbles = makeInstances(new THREE.SphereGeometry(2.6, 20, 14),
  new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, depthWrite: false }), GRAVITY.length, 2);
const outlines = makeInstances(new THREE.SphereGeometry(2.62, 14, 10),
  new THREE.MeshBasicMaterial({ color: GOLD, wireframe: true, transparent: true, depthWrite: false }), GRAVITY.length, 2);
outlines.instanceMatrix = bubbles.instanceMatrix;
addDetailLevels(bubbles, new THREE.SphereGeometry(2.6, 14, 10), new THREE.SphereGeometry(2.6, 10, 7));
addDetailLevels(outlines, new THREE.SphereGeometry(2.62, 10, 7), new THREE.SphereGeometry(2.62, 7, 5));

let fuseBlend = 0, lastApplied = -1, lastHl = -1;
let hlLabel, hlEl, hlShown = -1;

export function registerGravity() {
  GRAVITY.forEach((g, i) => {
    g.idx = i;
    g.na = nodesById.get(g.a); g.nb = nodesById.get(g.b);
    if (!g.na || !g.nb) throw new Error('GRAVITY 节点不存在: ' + g.a + ' / ' + g.b);
    if (g.na.gravity || g.nb.gravity) throw new Error('GRAVITY 节点重复登记: ' + g.a + ' / ' + g.b);
    g.aName = g.na.name; g.bName = g.nb.name;
    g.na.gravity = g; g.nb.gravity = g;
    g.midpoint = new THREE.Vector3();
  });
  hlEl = document.createElement('div'); hlEl.className = 'gravlabel';
  hlLabel = new Label(hlEl);
  beams.visible = bubbles.visible = outlines.visible = hlLabel.visible = false;
  scene.add(beams, bubbles, outlines, hlLabel);
}

export function pulseBubbles(pulse) {
  bubbles.material.opacity += .10 * pulse;
  outlines.material.opacity += .30 * pulse;
}

function syncPositions(applied, hlIdx) {
  for (const g of GRAVITY) {
    start.copy(g.na.anchor).add(g.na.grp.position);
    end.copy(g.nb.anchor).add(g.nb.grp.position);
    const mid = g.midpoint.addVectors(start, end).multiplyScalar(.5);
    if (applied === 0) {
      g.na.pos.copy(g.na.anchor); g.nb.pos.copy(g.nb.anchor);
    } else {
      start.lerp(mid, applied); end.lerp(mid, applied);
      g.na.pos.copy(start).sub(g.na.grp.position);
      g.nb.pos.copy(end).sub(g.nb.grp.position);
    }
    setCylinder(cylinder, start, end);
    if (g.idx === hlIdx) {
      cylinder.scale.x = cylinder.scale.z = 2.1;
      cylinder.updateMatrix();
    }
    beams.setMatrixAt(g.idx, cylinder.matrix);
    bubbles.setMatrixAt(g.idx, center.makeTranslation(mid.x, mid.y, mid.z));
  }
  beams.instanceMatrix.needsUpdate = true;
  bubbles.instanceMatrix.needsUpdate = true;
}

export function updateGravity(time, dt) {
  const fuseTarget = stratOn('fusion') ? 1 : 0;
  fuseBlend += (fuseTarget - fuseBlend) * expK(dt, 7.5);
  if (Math.abs(fuseTarget - fuseBlend) < .002) fuseBlend = fuseTarget;
  const applied = runtime.gravityPull * (.72 + .26 * fuseBlend);
  const hlIdx = state.stage === 4 ? runtime.highlightGravity : -1;
  const highlightChanged = lastHl !== hlIdx;
  if (highlightChanged && lastHl >= 0) {
    for (const n of [GRAVITY[lastHl].na, GRAVITY[lastHl].nb])
      if (runtime.hovered !== n) setNodeEmissive(n, .38);
  }
  lastHl = hlIdx;

  // 分层时两棵树的锚点也会移动,即使引力系数不变仍需拉伸枝干。
  if (applied !== lastApplied) runtime.linkDirty = true;
  if (runtime.linkDirty || highlightChanged) syncPositions(applied, hlIdx);
  lastApplied = applied;
  beams.visible = runtime.gravityPull > .03;
  bubbles.visible = outlines.visible = fuseBlend > .03 && runtime.gravityPull > .4;
  hlLabel.visible = hlIdx >= 0 && beams.visible;
  if (!beams.visible) return fuseBlend !== fuseTarget;

  const dimmed = state.stage === 6, soft = state.stage === 5;
  beams.material.color.setHex(fuseBlend > .5 ? GOLD : MAGENTA);
  bubbles.material.opacity = .09 * fuseBlend;
  outlines.material.opacity = .24 * fuseBlend;
  for (const g of GRAVITY) {
    const hl = g.idx === hlIdx;
    const wave = Math.sin(time * 3 + g.idx * 1.7);
    const opacity = dimmed ? .07
      : fuseBlend > .5 ? .3
      : soft ? .16 + .06 * wave
      : hl ? .78 + .18 * Math.sin(time * 5)
      : hlIdx >= 0 ? .2 + .08 * wave
      : .38 + .18 * wave;
    beamColors.setXYZW(g.idx, 1, 1, 1, opacity);
    if (hl) {
      const e = .38 + .9 * (.5 + .5 * Math.sin(time * 4.2));
      if (runtime.hovered !== g.na) setNodeEmissive(g.na, e);
      if (runtime.hovered !== g.nb) setNodeEmissive(g.nb, e);
    }
    if (dimmed || fuseBlend >= .6) continue;
    nodeWorld(g.na, start); nodeWorld(g.nb, end);
    const intensity = hl ? 1 : soft ? .35 : hlIdx >= 0 ? .5 : .85;
    for (let p = 0; p < DOTS_PER_PAIR; p++) {
      const k = (time * .45 + p / DOTS_PER_PAIR + g.idx * .13) % 1;
      particle.lerpVectors(p % 2 ? start : end, g.midpoint, k);
      emitDot(particle, .13, magenta, intensity * (1 - k * .6));
    }
  }
  beamColors.needsUpdate = true;
  if (hlLabel.visible) {
    const g = GRAVITY[hlIdx];
    if (hlShown !== hlIdx) {
      hlShown = hlIdx;
      hlEl.innerHTML = L.ui.scene.gravNameplate(g.aName, g.bName, GRAVITY_KINDS[g.kind]);
    }
    hlLabel.position.copy(g.midpoint);
    hlLabel.position.y += 2.6;
  }
  return fuseBlend !== fuseTarget;
}
