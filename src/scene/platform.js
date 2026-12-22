// 平台树系统:「平台化」策略开启时出现的独立服务树(权限/门控/审计/基础设施)。

import * as THREE from 'three';
import { GOLD, PLAT } from '../config.js';
import { PLATFORM_NODES } from '../data/platform.js';
import { V3, makeInstances, setCylinder, statik } from '../core/three-utils.js';
import { nodePool } from './pools.js';
import { Label } from './labels.js';
import { scene } from './context.js';
import { L } from '../i18n/index.js';

export const platformGroup = new THREE.Group();
platformGroup.position.set(0, 0, -20); platformGroup.visible = false;
scene.add(platformGroup);

export const platNodes = {};   // 平台服务 key → 纠缠线挂点,与普通节点共用拾取和发光逻辑
let rim;

export function buildPlatform() {
  const surface = { roughness: .4, metalness: .2 };
  const mat = new THREE.MeshStandardMaterial({ ...surface, color: PLAT, emissive: PLAT, emissiveIntensity: .35, transparent: true });
  const rootPos = V3(0, 17.5, 0);
  const root = new THREE.Mesh(new THREE.SphereGeometry(1.0, 24, 18), mat); root.position.copy(rootPos);
  platformGroup.add(statik(root));
  rim = new THREE.Mesh(new THREE.SphereGeometry(1.45, 14, 10),
    new THREE.MeshBasicMaterial({ color: GOLD, wireframe: true, transparent: true, opacity: .45 }));
  rim.position.copy(rootPos); platformGroup.add(rim);
  const entries = Object.entries(PLATFORM_NODES);
  const pool = nodePool(platformGroup, entries.length, 20, 14, surface);
  const edges = makeInstances(new THREE.CylinderGeometry(.06, .06, 1, 6, 1, true),
    new THREE.MeshBasicMaterial({ color: PLAT, transparent: true, opacity: .5 }), entries.length);
  platformGroup.add(edges);
  const cylinder = new THREE.Object3D(), matrix = new THREE.Matrix4(), color = new THREE.Color(PLAT);
  entries.forEach(([k, name], i) => {
    const a = i * Math.PI / 2 + Math.PI / 4;
    const pos = V3(Math.cos(a) * 5.4, 11.8, Math.sin(a) * 5.4), radius = .62;
    platNodes[k] = { gid: 'plat.' + k, name, level: 1, tree: -1, tangles: [], platform: true,
      pos, radius, grp: platformGroup, pool, idx: i, emissiveK: .35 };
    pool.mesh.setMatrixAt(i, matrix.makeScale(radius, radius, radius).setPosition(pos));
    pool.color.setXYZ(i, color.r, color.g, color.b);
    pool.extra.setXY(i, .35, 1);
    setCylinder(cylinder, rootPos, pos);
    edges.setMatrixAt(i, cylinder.matrix);
  });
  pool.mesh.count = entries.length;
  const el = document.createElement('div');
  el.className = 'tlabel plabel';
  el.innerHTML = L.ui.scene.platformLabel;
  const lab = new Label(el); lab.position.set(0, 20.6, 0);
  platformGroup.add(lab);
}

export function updatePlatform(t) {
  if (platformGroup.visible) rim.rotation.y = t * .288;
}
