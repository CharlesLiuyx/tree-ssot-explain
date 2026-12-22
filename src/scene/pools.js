// 实例化池:节点球 / 根环描边 / 叶描边 / TDD 护壳 / 多义性光环 / 发光点(SDD 脉冲 + 引力粒子)/ SDD 根环。
// 按可见性和投影尺寸分配槽位。静止时使用原始细分,负载过高时优先简化远处的小球。
// 节点的颜色 / 自发光强度 / 透明度走 per-instance 属性(aColor / aExtra),由着色器补丁读取。

import * as THREE from 'three';
import { GOLD, GREEN, RED } from '../config.js';
import { GRAVITY } from '../data/gravity.js';
import { makeInstances, makeRingInstances } from '../core/three-utils.js';
import { allNodes, nodeWorld, pulses } from '../core/registry.js';
import { stratOn } from '../core/state.js';
import { scene, camera, renderer } from './context.js';
import { addDetailLevels } from './detail.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _s = new THREE.Vector3(), _p = new THREE.Vector3(), _p2 = new THREE.Vector3(), _col = new THREE.Color();
const Q_ID = new THREE.Quaternion();
const Q_X90 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
const AXIS_Y = new THREE.Vector3(0, 1, 0);

/* 把「每帧 rotateOnAxis(axis, speed*.016*fk)」的累计角速度换算为绝对时间角速度(rad/s) */
const SPIN = .96;

function instanced(geo, mat, count, renderOrder) {
  const m = makeInstances(geo, mat, count, renderOrder);
  scene.add(m);
  return m;
}

/* ===== 节点球池 ===== */
let nodePools;

function makeNodeMaterial(surface) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .35, metalness: .15, transparent: true, ...surface });
  mat.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', 'attribute vec3 aColor;\nattribute vec2 aExtra;\nvarying vec3 vAColor;\nvarying vec2 vAExtra;\n#include <common>')
      .replace('#include <begin_vertex>', 'vAColor = aColor;\nvAExtra = aExtra;\n#include <begin_vertex>');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', 'varying vec3 vAColor;\nvarying vec2 vAExtra;\n#include <common>')
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse * vAColor, opacity * vAExtra.y );')
      .replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = vAColor * vAExtra.x;');
  };
  mat.customProgramCacheKey = () => 'node-pool';
  return mat;
}

// 每个细分级别一个实例池,共用材质。逻辑节点保存外观,换槽时一起搬到新位置。
const nodeMaterial = makeNodeMaterial();
export function nodePool(parent, count, width, height, surface) {
  const geo = new THREE.SphereGeometry(1, width, height);
  const mesh = makeInstances(geo, surface ? makeNodeMaterial(surface) : nodeMaterial, count, 1);
  parent.add(mesh);
  const color = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const extra = new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aColor', color);
  geo.setAttribute('aExtra', extra);
  mesh.count = 0;
  return { mesh, color, extra, used: 0 };
}

function writeColor(n) {
  _col.setHex(n.color);
  n.pool.color.setXYZ(n.idx, _col.r, _col.g, _col.b);
  n.pool.color.needsUpdate = true;
}

export function setNodeColor(n, hex) {
  if (n.color === hex) return;
  n.color = hex;
  if (n.pool) writeColor(n);
}
export function setNodeEmissive(n, k) {
  if (n.emissiveK === k) return;
  n.emissiveK = k;
  if (!n.pool) return;
  n.pool.extra.setX(n.idx, k);
  n.pool.extra.needsUpdate = true;
}
export function setNodeOpacity(n, op) {
  if (n.opacity === op) return;
  n.opacity = op;
  if (!n.pool) return;
  n.pool.extra.setY(n.idx, op);
  n.pool.extra.needsUpdate = true;
}

const frustum = new THREE.Frustum(), bounds = new THREE.Sphere();
const vp = new THREE.Matrix4(), previousVP = new THREE.Matrix4();
let previousLevel = -1, previousHeight = 0;

function syncNodes(moved, level) {
  camera.updateMatrixWorld();
  vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const height = renderer.domElement.height;
  if (!moved && level === previousLevel && previousHeight === height && previousVP.equals(vp)) return;
  previousLevel = level;
  previousHeight = height;
  previousVP.copy(vp);
  frustum.setFromProjectionMatrix(vp);
  const focal = height * camera.projectionMatrix.elements[5] / 2;
  const view = camera.matrixWorldInverse.elements;
  for (const pool of nodePools) pool.used = 0;
  for (const n of allNodes) {
    const p = nodeWorld(n, bounds.center);
    // 包含描边、护壳及最外侧光环,视口边缘不会突然缺一截。
    bounds.radius = n.viewRadius;
    if (!frustum.intersectsSphere(bounds)) {
      if (n.pool && n.rimOn) rimsDirty = true;
      n.pool = null;
      continue;
    }
    const depth = -(view[2] * p.x + view[6] * p.y + view[10] * p.z + view[14]);
    const pixels = n.radius * focal / Math.max(depth, .1);
    const pool = level >= 2 && pixels < 6 ? nodePools[2] :
      level > 0 && pixels < 14 ? nodePools[1] : nodePools[0];
    const idx = pool.used++;
    const changed = n.pool !== pool || n.idx !== idx;
    if (changed) {
      if (!n.pool && n.rimOn) rimsDirty = true;
      n.pool = pool; n.idx = idx;
      writeColor(n);
      pool.extra.setXY(idx, n.emissiveK, n.opacity);
      pool.extra.needsUpdate = true;
    }
    if (changed || moved) {
      _m.makeScale(n.radius, n.radius, n.radius).setPosition(p);
      pool.mesh.setMatrixAt(idx, _m);
      pool.mesh.instanceMatrix.needsUpdate = true;
    }
  }
  for (const pool of nodePools) {
    pool.mesh.count = pool.used;
    pool.mesh.visible = pool.used > 0;
  }
}

/* ===== 描边 / 护壳 / 光环 / 根环 ===== */
const rootRims = [], leafRims = [], shells = [];
let rootRimMesh = null, leafRimMesh = null, shellMesh = null, ringMesh = null;
let haloMat = null, haloScaleK = 1;
const halos = [];
let haloMesh;
const rings = [];     // {grp,y}
let ringsOn = false, shellsOn = false;

export function addRimSlot(n) {
  if (n.level === 0) { n.rimIdx = rootRims.length; rootRims.push(n); }
  else { n.rimIdx = leafRims.length; leafRims.push(n); }
  n.rimOn = true;
}
export function addShellSlot(n, axis) {
  n.shellIdx = shells.length; n.shellAxis = axis; shells.push(n); n.shellOn = false;
}
export function addHaloSlot(n, j, q0, axis, speed) {
  const slot = { n, q0, axis, speed, radius: Math.fround(.95 + j * .32), on: false };
  n.haloSlots.push(slot);
  halos.push(slot);
}
export function addRingSlot(grp, y) { rings.push({ grp, y }); }
export function setRingsVisible(v) { ringsOn = v; }
export function setShellsVisible(v) { shellsOn = v; }
export function setHaloStyle(scaleK, opacity) { haloScaleK = scaleK; if (haloMat) haloMat.opacity = opacity; }

/* 引力粒子先写入,SDD 脉冲接着写。只上传和绘制当帧实际点亮的部分。 */
export const DOTS_PER_PAIR = 4;
let dotMesh, dotCount = 0;

export function emitDot(pos, radius, color, alpha) {
  _m.makeScale(radius, radius, radius).setPosition(pos);
  dotMesh.setMatrixAt(dotCount, _m);
  dotMesh.setColorAt(dotCount++, _col.copy(color).multiplyScalar(alpha));
}

// 容量按最大场景预留,只把实际用到的连续前缀交给 WebGL。
function uploadPrefix(attr, count) {
  if (!count) return;
  attr.clearUpdateRanges();
  if (count < attr.count) attr.addUpdateRange(0, count * attr.itemSize);
  attr.needsUpdate = true;
}

function uploadDots() {
  dotMesh.visible = dotCount > 0;
  dotMesh.count = dotCount;
  if (!dotCount) return;
  uploadPrefix(dotMesh.instanceMatrix, dotCount);
  uploadPrefix(dotMesh.instanceColor, dotCount);
  dotCount = 0;
}

const gold = new THREE.Color(GOLD);

/* ===== 构建(在全部登记完成后调用一次) ===== */
export function buildPools() {
  const count = allNodes.length;
  for (const n of allNodes)
    n.viewRadius = Math.max(n.radius * 1.95, (n.haloSlots.at(-1)?.radius ?? 0) + .04);
  nodePools = [nodePool(scene, count, 18, 12), nodePool(scene, count, 10, 7), nodePool(scene, count, 6, 4)];

  rootRimMesh = instanced(new THREE.SphereGeometry(1, 12, 9),
    new THREE.MeshBasicMaterial({ color: GOLD, wireframe: true, transparent: true, opacity: .4 }), rootRims.length, 2);
  leafRimMesh = instanced(new THREE.SphereGeometry(1, 10, 8),
    new THREE.MeshBasicMaterial({ color: GREEN, wireframe: true, transparent: true, opacity: .24 }), leafRims.length, 2);
  shellMesh = instanced(new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshBasicMaterial({ color: GREEN, wireframe: true, transparent: true, opacity: .5 }), shells.length, 2);

  haloMat = new THREE.MeshBasicMaterial({ color: RED, transparent: true, opacity: .55, blending: THREE.AdditiveBlending, depthWrite: false });
  haloMesh = makeRingInstances(haloMat, halos.length, .035, 40, Math.PI * 2, 4);
  scene.add(haloMesh);

  ringMesh = instanced(new THREE.TorusGeometry(2.1, .05, 8, 48),
    new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity: .7, blending: THREE.AdditiveBlending, depthWrite: false }), rings.length, 4);

  dotMesh = instanced(new THREE.SphereGeometry(1, 8, 6),
    new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    pulses.length + GRAVITY.length * DOTS_PER_PAIR, 5);
  dotMesh.setColorAt(0, gold); // 首次写入时 three 才会创建 instanceColor,预编译前需就绪
  dotMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);

  addDetailLevels(rootRimMesh, new THREE.SphereGeometry(1, 9, 6), new THREE.SphereGeometry(1, 6, 4));
  addDetailLevels(leafRimMesh, new THREE.SphereGeometry(1, 7, 5), new THREE.SphereGeometry(1, 4, 3));
  addDetailLevels(shellMesh, shellMesh.geometry, new THREE.IcosahedronGeometry(1, 0));
  addDetailLevels(haloMesh, new THREE.TorusGeometry(1, .035, 4, 24), new THREE.TorusGeometry(1, .035, 3, 12));
  addDetailLevels(dotMesh, new THREE.SphereGeometry(1, 6, 4), new THREE.SphereGeometry(1, 5, 3));
  addDetailLevels(ringMesh, new THREE.TorusGeometry(2.1, .05, 5, 32), new THREE.TorusGeometry(2.1, .05, 3, 20));

  // 初始全部隐藏:count=0,首帧 updatePools 会按可见性打包填充
  dotMesh.count = 0; ringMesh.count = 0; shellMesh.count = 0;
  rootRimMesh.count = 0; leafRimMesh.count = 0;
  haloMesh.count = 0;
}

/* ===== 每帧更新(moved = 节点/树发生位移,需重同步所有跟随位置) =====
   自旋/开关类装饰每次都整池重写,因此按「可见实例排前面 + mesh.count 截断」紧凑打包:
   隐藏实例完全不进顶点管线(弱 GPU / 软渲染下这是省顶点算力的关键)。 */
let rimsDirty = true;
export function setRimVisible(n, visible) {
  if (n.rimOn === visible) return;
  n.rimOn = visible;
  rimsDirty = true;
}

export function updatePools(t, moved, level) {
  syncNodes(moved, level);

  // 根环描边:自旋 → 每帧重组(仅 16 个)
  let w = 0;
  _q.setFromAxisAngle(AXIS_Y, t * .25 * SPIN);
  for (const n of rootRims) {
    if (!n.pool || !n.rimOn) continue;
    _m.compose(nodeWorld(n, _p), _q, _s.setScalar(n.radius * 1.45));
    rootRimMesh.setMatrixAt(w++, _m);
  }
  rootRimMesh.count = w;
  rootRimMesh.visible = w > 0;
  uploadPrefix(rootRimMesh.instanceMatrix, w);

  // 叶描边:不自旋 → 只在位移/外观变化时重组
  if (moved || rimsDirty) {
    w = 0;
    for (const n of leafRims) {
      if (!n.pool || !n.rimOn) continue;
      _m.compose(nodeWorld(n, _p), Q_ID, _s.setScalar(n.radius * 1.42));
      leafRimMesh.setMatrixAt(w++, _m);
    }
    leafRimMesh.count = w;
    leafRimMesh.visible = w > 0;
    uploadPrefix(leafRimMesh.instanceMatrix, w);
    rimsDirty = false;
  }

  // TDD 护壳:开启时自旋
  shellMesh.visible = shellsOn;
  if (shellsOn) {
    w = 0;
    for (const n of shells) {
      if (!n.pool || !n.shellOn) continue;
      _q.setFromAxisAngle(n.shellAxis, t * .35 * SPIN);
      _m.compose(nodeWorld(n, _p), _q, _s.setScalar(n.radius * 1.95));
      shellMesh.setMatrixAt(w++, _m);
    }
    shellMesh.count = w;
    uploadPrefix(shellMesh.instanceMatrix, w);
  }

  // 视口裁剪或案例揭示可能改变光环槽位,自旋只需上传矩阵。
  w = 0;
  let radiiChanged = false;
  const radii = haloMesh.geometry.attributes.aRadius;
  for (const slot of halos) {
    if (!slot.n.pool || !slot.on) continue;
    _q2.setFromAxisAngle(slot.axis, t * slot.speed * SPIN);
    _q.multiplyQuaternions(slot.q0, _q2);
    _m.compose(nodeWorld(slot.n, _p), _q, _s.setScalar(haloScaleK));
    if (radii.getX(w) !== slot.radius) { radii.setX(w, slot.radius); radiiChanged = true; }
    haloMesh.setMatrixAt(w++, _m);
  }
  haloMesh.count = w;
  haloMesh.visible = w > 0;
  uploadPrefix(haloMesh.instanceMatrix, w);
  if (radiiChanged) uploadPrefix(radii, w);

  // SDD 根环:呼吸缩放
  ringMesh.visible = ringsOn;
  if (ringsOn) {
    const k = 1 + .18 * Math.sin(t * 2.4);
    rings.forEach((r, i) => {
      _p.copy(r.grp.position); _p.y += r.y;
      _m.compose(_p, Q_X90, _s.setScalar(k));
      ringMesh.setMatrixAt(i, _m);
    });
    ringMesh.count = rings.length;
    ringMesh.instanceMatrix.needsUpdate = true;
  }

  // SDD 脉冲:沿树边流动(端点实时读取,跟随引力形变)
  const sdd = stratOn('sdd');
  if (sdd) {
    for (const pu of pulses) {
      const k = (t * .3 + pu.phase) % 1;
      nodeWorld(pu.e.na, _p).lerp(nodeWorld(pu.e.nb, _p2), k);
      emitDot(_p, .14, gold, .9 * Math.sin(k * Math.PI));
    }
  }
  uploadDots();
}
