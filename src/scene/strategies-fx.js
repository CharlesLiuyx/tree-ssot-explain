// 分层墙、接口环与扫描雷达。整片森林共用一条位移动画,中途反向从当前坐标出发。

import * as THREE from 'three';
import { WALL_XS, MOVE_DUR } from '../config.js';
import { trees } from '../core/registry.js';
import { stratOn, runtime } from '../core/state.js';
import { cancelTween, tween } from '../core/tween.js';
import { V3, statik, makeInstances } from '../core/three-utils.js';
import { scene } from './context.js';
import { platformGroup } from './platform.js';

export const gatesGroup = new THREE.Group();
gatesGroup.visible = false;
scene.add(gatesGroup);

// 所有墙共用一个平面,所有接口共用一个圆环。边框一次烘焙为线段。
const walls = makeInstances(new THREE.PlaneGeometry(62, 28),
  new THREE.MeshBasicMaterial({ color: 0x9fb6ff, transparent: true, opacity: .035, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false }),
  WALL_XS.length);
const rings = makeInstances(new THREE.TorusGeometry(1.7, .08, 8, 48),
  new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .85, blending: THREE.AdditiveBlending, depthWrite: false }),
  WALL_XS.length, 2);
const frame = new THREE.EdgesGeometry(walls.geometry);
const corners = frame.attributes.position, points = [], matrix = new THREE.Matrix4().makeRotationY(Math.PI / 2);
WALL_XS.forEach((x, i) => {
  matrix.setPosition(x, 14, 0);
  walls.setMatrixAt(i, matrix);
  for (let k = 0; k < corners.count; k++) points.push(new THREE.Vector3().fromBufferAttribute(corners, k).applyMatrix4(matrix));
  rings.setMatrixAt(i, matrix.setPosition(x, 9, 0));
});
frame.dispose();
const edges = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points),
  new THREE.LineBasicMaterial({ color: 0x9fb6ff, transparent: true, opacity: .18, depthWrite: false }));
edges.renderOrder = 2;
gatesGroup.add(walls, statik(edges), rings);

/* Loops:轮末清理的扫描雷达 */
export const radar = new THREE.Mesh(new THREE.CircleGeometry(126, 48, 0, .45),
  new THREE.MeshBasicMaterial({ color: 0x3ad6c5, transparent: true, opacity: .1, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.AdditiveBlending, depthWrite: false }));
radar.rotation.x = -Math.PI / 2; radar.position.y = .25; radar.visible = false;
scene.add(radar);

let layered = false, layoutTween = null;
export function applyTreePositions() {
  const desired = stratOn('layer');
  if (layered === desired) return;
  layered = desired;
  cancelTween(layoutTween);
  const moves = trees.map(({ group, def }) => ({
    position: group.position, from: group.position.clone(),
    to: layered ? V3(def.layerX, 0, def.layerZ || 0) : V3(...def.pos),
  }));
  moves.push({ position: platformGroup.position, from: platformGroup.position.clone(), to: V3(0, 0, layered ? -52 : -20) });
  layoutTween = tween(MOVE_DUR, k => {
    for (const { position, from, to } of moves) position.lerpVectors(from, to, k);
    runtime.linkDirty = true;
  });
}
