// 渲染上下文:renderer / scene / camera / controls / 灯光 / 地面网格,
// 以及画布尺寸、交互唤醒(wake)与相机飞行(flyCamera)。其他 scene 系统从这里拿 scene 挂载自己。

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { tweenVec, cancelTween } from '../core/tween.js';
import { labelsResize } from './labels.js';

export const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: false, powerPreference: 'high-performance' });
let width = innerWidth, height = innerHeight;
renderer.setDrawingBufferSize(width, height, Math.min(devicePixelRatio, 1.5));
document.body.appendChild(renderer.domElement);

export const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x0a0e16, 0.0030);

export const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, .1, 900);
camera.position.set(0, 60, 152);

export const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.dampingFactor = .18;
controls.minDistance = 10; controls.maxDistance = 380; controls.maxPolarAngle = Math.PI * .52;
controls.target.set(0, 6, -14);
controls.autoRotateSpeed = .55;

// 由主循环注入,只唤醒真正改变场景的事件。短暂的案例高亮可指定持续时间。
let onWake = null, until = 0;
export function setWakeHandler(fn) { onWake = fn; }
export function wake(ms = 0) {
  if (ms) until = Math.max(until, performance.now() + ms);
  onWake?.();
}
export function resetWake() { until = 0; }
export function effectActive(now) { return now < until; }

// OrbitControls 既在手势事件中更新,也在主循环中衰减。只有前者需要唤醒和接管镜头。
let stepping = false, gestureUntil = 0;
export const gestureActive = now => now < gestureUntil;
controls.addEventListener('change', () => {
  if (stepping) return;
  cancelFlight();
  // 滚轮缩放本身没有阻尼尾帧。短窗口让连续滚动也能按交互帧率调度和采样。
  gestureUntil = performance.now() + 90;
  wake();
});

const before = new THREE.Vector3(), previousTarget = new THREE.Vector3();
export function stepControls(dt) {
  stepping = true;
  before.copy(camera.position);
  controls.dampingFactor = 1 - Math.pow(.88, dt * 60);
  controls.update(dt);
  controls.dampingFactor = .18;
  stepping = false;
  // 平移的 change 事件会一直持续到浮点误差消失。小于约 0.01 屏幕像素即可停。
  return before.distanceToSquared(camera.position) > camera.position.distanceToSquared(controls.target) * 1e-10;
}

// resize 事件可能在一帧内发生多次。和自适应画质一起,在实际绘制前只重建一次缓冲。
export function prepareCanvas(dpr) {
  if (width === innerWidth && height === innerHeight && renderer.getPixelRatio() === dpr) return;
  width = innerWidth; height = innerHeight;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  labelsResize();
  renderer.setDrawingBufferSize(width, height, dpr);
}

scene.add(new THREE.AmbientLight(0xbfd0ff, .55));
const dir = new THREE.DirectionalLight(0xffffff, 1.1); dir.position.set(24, 48, 20); scene.add(dir);
scene.add(new THREE.HemisphereLight(0x3a4a70, 0x0a0d14, .5));

const grid = new THREE.GridHelper(320, 78, 0x2a3446, 0x141b28);
grid.material.transparent = true; grid.material.opacity = .3;
grid.matrixAutoUpdate = false; grid.updateMatrix();
scene.add(grid);

/* 相机飞行:同时补间相机位置与注视点;窄视口(竖屏/分栏)按比例推远,避免两侧的树被裁掉 */
let camTweenA = null, camTweenB = null;
function cancelFlight() {
  cancelTween(camTweenA); cancelTween(camTweenB);
  camTweenA = camTweenB = null;
}
export function flyCamera(pos, tgt, dur = 1.6, ease, { fit = true } = {}) {
  cancelFlight();
  gestureUntil = 0;
  // 清空 OrbitControls 中尚未衰减的拖动惯性,保留眼前的机位作为飞行起点。
  before.copy(camera.position);
  previousTarget.copy(controls.target);
  stepping = true;
  controls.enableDamping = false;
  controls.update(0);
  controls.enableDamping = true;
  stepping = false;
  camera.position.copy(before);
  controls.target.copy(previousTarget);
  const k = fit && camera.aspect < 1.45 ? Math.min(1.8, 1.45 / camera.aspect) : 1;
  const p = k === 1 ? pos : tgt.clone().add(pos.clone().sub(tgt).multiplyScalar(k));
  camTweenA = tweenVec(camera.position, p, dur, null, null, ease);
  camTweenB = tweenVec(controls.target, tgt, dur, null, null, ease);
  wake();
  return p;
}

addEventListener('resize', () => wake());

/* 调试 / 自动化测试钩子(与 window.__vp 同类,只读) */
window.__three = { renderer, scene, camera };

