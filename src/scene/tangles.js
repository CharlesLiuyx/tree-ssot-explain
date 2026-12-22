// 偶然交织系统:把 TANGLES 登记到节点上(多义性光环),并按当前策略重建纠缠线——
// 纠缠中(红)/ 已契约化走层间接口(琥珀)/ 循环中消解(灰)/ 已平台化改挂平台服务(金)。
//
// 性能核心:纠缠管几何全部预分配在两个大缓冲里(additive 池 + normal 池),
// 重建 = 就地重写顶点/顶点色 + drawRange,不再逐帧 new TubeGeometry / dispose(迁移动画不卡顿的关键)。

import * as THREE from 'three';
import { GOLD, RED, AMBER, GREY, WALL_XS, FOCUS_ID } from '../config.js';
import { TANGLES } from '../data/tangles.js';
import { nodesById, allNodes, nodeWorld } from '../core/registry.js';
import { state, stratOn, runtime } from '../core/state.js';
import { V3, rng } from '../core/three-utils.js';
import { addHaloSlot } from './pools.js';
import { scene } from './context.js';
import { platNodes } from './platform.js';

/* 登记交织关系 + 给被焊住的节点长出多义性光环(电子轨道隐喻:每一条交织 = 多出一个含义) */
export function registerTangles() {
  TANGLES.forEach((t, i) => {
    t.idx = i;
    t.aNode = nodesById.get(t.a); t.bNode = nodesById.get(t.b);
    if (!t.aNode || !t.bNode) throw new Error('TANGLE 节点不存在: ' + t.a + ' / ' + t.b);
    t.aName = t.aNode.name; t.bName = t.bNode.name;
    t.aNode.tangles.push(t); t.bNode.tangles.push(t);
    t.revealedNow = false;
  });
  const _e = new THREE.Euler();
  for (const n of allNodes) {
    n.tangles.forEach((t, j) => {
      const q0 = new THREE.Quaternion().setFromEuler(_e.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI));
      const axis = V3(rng() - .5, rng() - .5, rng() - .5).normalize();
      addHaloSlot(n, j, q0, axis, .5 + rng() * .6);
    });
  }
}

/* 只有叙事、策略或揭示进度会改变分类。动画帧只关心端点。 */
let routesDirty = true;
export function refreshTangleFlags() {
  const show = state.stage === 0 || (state.stage >= 3 && state.stage !== 9);
  const platform = stratOn('platform'), layer = stratOn('layer');
  const loops = stratOn('loops') && !platform && !layer;
  const counts = runtime.tangleCounts;
  counts.red = counts.amber = counts.grey = counts.plat = 0;
  for (const t of TANGLES) {
    t.revealedNow = show && (state.stage !== 3 || t.idx < state.revealed);
    t.resolvedByLoops = loops && t.idx % 3 === 0;
    t.route = platform ? 'plat' : layer ? 'amber' : t.resolvedByLoops ? 'grey' : 'red';
    if (t.revealedNow) counts[t.route]++;
  }
  routesDirty = true;
}

/* ===== 预分配管道池 ===== */
const SEG = 40, RING = 6, VPT = (SEG + 1) * RING, IPT = SEG * RING * 6; // 每管顶点数 / 索引数

// 三档索引共用完整的顶点和拾取样本。最低档减少远处细管的截面边数,保留端点。
function makeTubeIndex(cap, step, radial = 1) {
  const indices = new (cap * VPT > 65535 ? Uint32Array : Uint16Array)(cap * IPT / (step * radial));
  let o = 0;
  for (let k = 0; k < cap; k++) {
    for (let i = 0; i < SEG; i += step) for (let j = 0; j < RING; j += radial) {
      const offset = k * VPT + i * RING;
      const a = offset + j, d = offset + (j + radial) % RING;
      const b = a + step * RING, c = d + step * RING;
      indices[o++] = a; indices[o++] = b; indices[o++] = d;
      indices[o++] = b; indices[o++] = c; indices[o++] = d;
    }
  }
  return new THREE.BufferAttribute(indices, 1);
}

function makePool(cap, blending) {
  const geo = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(new Float32Array(cap * VPT * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const col = new THREE.BufferAttribute(new Float32Array(cap * VPT * 4), 4).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', pos);
  geo.setAttribute('color', col);
  const indices = [makeTubeIndex(cap, 1), makeTubeIndex(cap, 2), makeTubeIndex(cap, 4, 2)];
  geo.setIndex(indices[0]);
  geo.setDrawRange(0, 0);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, blending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
  }));
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 3;
  scene.add(mesh);
  // 槽位与缓冲区一一对应。揭示进度回退再向前时,相同曲线无需重新生成。
  const slots = Array.from({ length: cap }, (_, index) => ({
    index, a: new THREE.Vector3(), b: new THREE.Vector3(), bounds: new THREE.Box3(),
    samples: new Float32Array((SEG + 1) * 3), tangle: null, style: null, alpha: 0,
  }));
  return { mesh, geo, pos, col, slots, indices, used: 0 };
}

let poolAdd, poolNorm, pools, detail = 0;
export function buildTanglePool() {
  poolAdd = makePool(TANGLES.length * 2, THREE.AdditiveBlending);  // 平台化模式每条 2 根金管
  poolNorm = makePool(TANGLES.length, THREE.NormalBlending);       // Loops 消解的灰管
  pools = [poolAdd, poolNorm];
}

/* 曲线采样(世界坐标)写进 samples(Float32Array (SEG+1)*3),供扫掠与悬停拾取共用 */
const _p = new THREE.Vector3();
function sampleCurve(curve, samples) {
  for (let i = 0; i <= SEG; i++) {
    curve.getPoint(i / SEG, _p);
    samples[i * 3] = _p.x; samples[i * 3 + 1] = _p.y; samples[i * 3 + 2] = _p.z;
  }
}

/* 圆截面只计算一次。沿每个采样点的切向量平行传输法线,避免扭转。 */
const cos = new Float64Array(RING), sin = new Float64Array(RING);
for (let i = 0; i < RING; i++) {
  cos[i] = Math.cos(i / RING * Math.PI * 2);
  sin[i] = Math.sin(i / RING * Math.PI * 2);
}
const _tan = new THREE.Vector3(), _nrm = new THREE.Vector3(), _bin = new THREE.Vector3();
function sweepTube(pool, slot, samples, r) {
  const P = pool.pos.array;
  let po = slot * VPT * 3;
  _tan.set(samples[3] - samples[0], samples[4] - samples[1], samples[5] - samples[2]).normalize();
  _nrm.set(-_tan.z, 0, _tan.x); // 与竖直轴叉积 → 水平初始法线
  if (_nrm.lengthSq() < 1e-6) _nrm.set(1, 0, 0); else _nrm.normalize();
  for (let i = 0; i <= SEG; i++) {
    const i0 = Math.max(0, i - 1) * 3, i1 = Math.min(SEG, i + 1) * 3;
    _tan.set(samples[i1] - samples[i0], samples[i1 + 1] - samples[i0 + 1], samples[i1 + 2] - samples[i0 + 2]).normalize();
    _nrm.addScaledVector(_tan, -_nrm.dot(_tan)); // 平行传输:去掉切向分量
    if (_nrm.lengthSq() < 1e-6) _nrm.set(-_tan.z, 0, _tan.x);
    _nrm.normalize();
    _bin.crossVectors(_tan, _nrm);
    const cx = samples[i * 3], cy = samples[i * 3 + 1], cz = samples[i * 3 + 2];
    for (let j = 0; j < RING; j++) {
      const ca = cos[j] * r, sa = sin[j] * r;
      P[po] = cx + _nrm.x * ca + _bin.x * sa;
      P[po + 1] = cy + _nrm.y * ca + _bin.y * sa;
      P[po + 2] = cz + _nrm.z * ca + _bin.z * sa;
      po += 3;
    }
  }
}

const styles = {
  red:   { color: new THREE.Color(RED), radius: .11 },
  amber: { color: new THREE.Color(AMBER), radius: .08, alpha: .55 },
  grey:  { color: new THREE.Color(GREY), radius: .04, alpha: .22, lift: 4 },
  plat:  { color: new THREE.Color(GOLD), radius: .06, alpha: .5, lift: 3.5 },
};
const bezier = new THREE.QuadraticBezierCurve3();
const spline = new THREE.CatmullRomCurve3([], false, 'catmullrom', .2);
const gates = WALL_XS.map(x => V3(x, 9, 0));
const _pa = new THREE.Vector3(), _pb = new THREE.Vector3(), _pn = new THREE.Vector3();
const PICK_RADIUS = .3;

function sampleRoute(slot, style, a, b) {
  if (style === styles.amber) {
    // 按起点到终点的方向顺序取分层接口,复用控制点和数组。
    const points = spline.points;
    points.length = 0;
    points.push(a);
    const low = Math.min(a.x, b.x), high = Math.max(a.x, b.x);
    for (let j = 0; j < gates.length; j++) {
      const gate = gates[a.x < b.x ? j : gates.length - 1 - j];
      if (gate.x > low && gate.x < high) points.push(gate);
    }
    points.push(b);
    sampleCurve(spline, slot.samples);
  } else {
    bezier.v0.copy(a); bezier.v2.copy(b);
    bezier.v1.addVectors(a, b).multiplyScalar(.5);
    bezier.v1.y += style.lift ?? 5 + a.distanceTo(b) * .1;
    sampleCurve(bezier, slot.samples);
  }
  slot.bounds.setFromArray(slot.samples).expandByScalar(PICK_RADIUS);
}

// 相邻槽合为一次 bufferSubData。引力只牵动几条线时,两个槽之间的静态区间不上传。
function markSlot(attr, index) {
  const count = VPT * attr.itemSize, start = index * count;
  const ranges = attr.updateRanges, last = ranges[ranges.length - 1];
  if (last && last.start + last.count === start) last.count += count;
  else attr.addUpdateRange(start, count);
}

function colorTube(pool, slot, style, alpha) {
  if (slot.style === style && slot.alpha === alpha) return;
  const start = slot.index * VPT, end = start + VPT;
  if (slot.style === style) {
    for (let i = start; i < end; i++) pool.col.setW(i, alpha);
  } else {
    const { r, g, b } = style.color;
    for (let i = start; i < end; i++) pool.col.setXYZW(i, r, g, b, alpha);
  }
  slot.alpha = alpha;
  slot.style = style;
  markSlot(pool.col, slot.index);
}

function writeTube(pool, t, a, b, alpha) {
  const style = styles[t.route], slot = pool.slots[pool.used++];
  slot.tangle = t;
  if (slot.style !== style || !slot.a.equals(a) || !slot.b.equals(b)) {
    slot.a.copy(a); slot.b.copy(b);
    sampleRoute(slot, style, a, b);
    sweepTube(pool, slot.index, slot.samples, style.radius);
    markSlot(pool.pos, slot.index);
  }
  colorTube(pool, slot, style, alpha ?? style.alpha);
}

function redAlpha(t, time) {
  switch (state.stage) {
    case 0: return .28;
    case 3:
      if (runtime.highlightTangle < 0) return .6;
      return t.idx === runtime.highlightTangle ? .75 + .25 * Math.sin(time * 5) : .5;
    case 4: return .22;
    case 5: return .18;
    case 6: return t.a === FOCUS_ID || t.b === FOCUS_ID ? .9 : .06;
    default: return .6;
  }
}

function syncDrawRange(pool) {
  const perTube = pool.geo.index.count / pool.slots.length;
  pool.geo.setDrawRange(0, pool.used * perTube);
}

// 交互事件和形变可能在同一帧发生。等端点全部就绪再同步一次,避免同帧反复扫掠和上传。
export function updateTangles(time, moved, level) {
  // 层间折线经过多个接口,保留更密的采样。
  const next = Math.min(level, stratOn('layer') && !stratOn('platform') ? 1 : 2);
  if (detail !== next) {
    detail = next;
    for (const pool of pools) {
      pool.geo.setIndex(pool.indices[detail]);
      syncDrawRange(pool);
    }
  }
  const highlight = state.stage === 3 && runtime.highlightTangle >= 0;
  if (!routesDirty && !moved && !highlight) return;
  for (const pool of pools) {
    pool.pos.clearUpdateRanges();
    pool.col.clearUpdateRanges();
  }
  if (routesDirty || moved) {
    poolAdd.used = poolNorm.used = 0;
    for (const t of TANGLES) {
      if (!t.revealedNow) continue;
      nodeWorld(t.aNode, _pa); nodeWorld(t.bNode, _pb);
      if (t.route === 'plat') {
        nodeWorld(platNodes[t.platform], _pn);
        writeTube(poolAdd, t, _pa, _pn);
        writeTube(poolAdd, t, _pb, _pn);
      } else {
        writeTube(t.route === 'grey' ? poolNorm : poolAdd, t, _pa, _pb, t.route === 'red' ? redAlpha(t, time) : undefined);
      }
    }
    for (const pool of pools) {
      pool.mesh.visible = pool.used > 0;
      syncDrawRange(pool);
    }
    routesDirty = false;
  } else {
    // 第 3 步按原序揭示,槽号就是案例序号。
    const slot = poolAdd.slots[runtime.highlightTangle];
    colorTube(poolAdd, slot, styles.red, redAlpha(slot.tangle, time));
  }
  for (const pool of pools) {
    if (pool.pos.updateRanges.length) pool.pos.needsUpdate = true;
    if (pool.col.updateRanges.length) pool.col.needsUpdate = true;
  }
}

// 先用包含拾取半径的包围盒排除远处曲线,再沿可见折线逐段求交。
const _sa = new THREE.Vector3(), _sb = new THREE.Vector3(), _onRay = new THREE.Vector3();
export function pickTangle(ray) {
  let best = null, bestT = Infinity;
  for (const pool of pools) {
    for (let c = 0; c < pool.used; c++) {
      const slot = pool.slots[c];
      if (!ray.intersectsBox(slot.bounds)) continue;
      const samples = slot.samples;
      for (let i = 0; i < SEG; i++) {
        _sa.fromArray(samples, i * 3); _sb.fromArray(samples, (i + 1) * 3);
        if (ray.distanceSqToSegment(_sa, _sb, _onRay) < PICK_RADIUS * PICK_RADIUS) {
          const along = _onRay.distanceTo(ray.origin);
          if (along < bestT) { bestT = along; best = slot.tangle; }
        }
      }
    }
  }
  return best ? { tangle: best, t: bestT } : null;
}
