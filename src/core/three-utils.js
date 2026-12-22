// three.js 工具:确定性随机、共享临时向量、圆柱枝干、静态矩阵、两点线段、解析拾取。

import * as THREE from 'three';

export const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V3(0, 1, 0);

/* 确定性随机(种子 42):树形抖动、光环姿态等全部可复现。
   注意:rng 的调用顺序决定形状——建树/建光环的初始化顺序不可随意调换。 */
function mulberry32(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
export const rng = mulberry32(42);

/* 帧率无关的渐近系数:blend += (target-blend)*expK(dt,k)。k 为 60fps 下等效每帧系数的连续化速率 */
export const expK = (dt, k) => 1 - Math.exp(-k * dt);

/* 静态对象:关掉逐帧矩阵重组(位置/旋转/缩放定型后调用;之后再改动需手动 updateMatrix) */
export function statik(o) { o.matrixAutoUpdate = false; o.updateMatrix(); return o; }

/* 圆柱由单位长度沿 Y 轴拉伸。计算方向的临时向量私有,避免意外覆盖调用方的端点。 */
const cylinderDelta = new THREE.Vector3();
export function setCylinder(mesh, a, b) {
  const d = cylinderDelta.copy(b).sub(a), len = Math.max(.001, d.length());
  mesh.position.copy(a).addScaledVector(d, .5);
  mesh.quaternion.setFromUnitVectors(UP, d.normalize());
  mesh.scale.set(1, len, 1);
  mesh.updateMatrix();
}

/* 独立线段共用顶点缓冲。实线、虚线可共用端点,每段虚线从距离 0 开始。 */
export function makeSegments(count, material) {
  const geo = new THREE.BufferGeometry();
  const attribute = size => new THREE.BufferAttribute(new Float32Array(count * 2 * size), size)
    .setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', attribute(3));
  if (material.isLineDashedMaterial) geo.setAttribute('lineDistance', attribute(1));
  if (material.vertexColors) geo.setAttribute('color', attribute(4));
  const lines = new THREE.LineSegments(geo, material);
  lines.frustumCulled = false;
  lines.renderOrder = 2;
  return statik(lines);
}

export function setSegment(lines, index, a, b) {
  const { position, lineDistance } = lines.geometry.attributes;
  position.setXYZ(index * 2, a.x, a.y, a.z);
  position.setXYZ(index * 2 + 1, b.x, b.y, b.z);
  if (lineDistance) lineDistance.setX(index * 2 + 1, a.distanceTo(b));
}

export function syncSegments(lines) {
  const { position, lineDistance } = lines.geometry.attributes;
  position.needsUpdate = true;
  if (lineDistance) lineDistance.needsUpdate = true;
}

/* 实例矩阵由各池直接维护。全局共享的池跨越多棵移动的树,不使用初始包围球做裁剪。 */
export function makeInstances(geo, mat, count, renderOrder = 0) {
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = renderOrder;
  return statik(mesh);
}

/* 同一批圆环可有不同半径。只沿径向移动圆管中心线,保留原有管壁粗细。 */
export function makeRingInstances(material, count, tube, segments, arc, renderOrder) {
  const geo = new THREE.TorusGeometry(1, tube, 6, segments, arc);
  geo.setAttribute('aRadius', new THREE.InstancedBufferAttribute(new Float32Array(count), 1));
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute float aRadius;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\ntransformed.xy += normalize(position.xy) * (aRadius - 1.0);',
    );
  };
  return makeInstances(geo, material, count, renderOrder);
}

/* 解析求交:射线 × 球。命中返回沿射线距离,未命中返回 -1(替代三角形遍历的拾取) */
const _oc = new THREE.Vector3();
export function raySphereT(ray, center, r) {
  _oc.copy(ray.origin).sub(center);
  const b = _oc.dot(ray.direction);
  const c = _oc.lengthSq() - r * r;
  const disc = b * b - c;
  if (disc < 0) return -1;
  const sq = Math.sqrt(disc);
  const t0 = -b - sq;
  if (t0 >= 0) return t0;
  const t1 = -b + sq;
  return t1 >= 0 ? t1 : -1;
}
