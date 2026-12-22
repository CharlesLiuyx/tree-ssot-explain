// 崩塌系统(STEP 6):七条上下文光束只够两条实线。首次进入时创建,再次进入复用。
// 直接从分层视图跳来时,镜头瞄准归位终点,光束跟随移动中的节点。

import * as THREE from 'three';
import { GOLD, RED, FOCUS_ID } from '../config.js';
import { nodesById, trees, nodeWorld } from '../core/registry.js';
import { V3, makeSegments, setSegment, syncSegments } from '../core/three-utils.js';
import { Label } from './labels.js';
import { scene, camera } from './context.js';
import { L } from '../i18n/index.js';

const aiGroup = new THREE.Group();
aiGroup.visible = false;
scene.add(aiGroup);
let orb, shell, focusRing, solidBeams, dashedBeams;
const beams = [];
const axis = V3(.3, 1, .2).normalize(), endpoint = new THREE.Vector3();

// 必须同时保持的上下文:原义(根) + 6 个交织伙伴;预算只够 2 条实线
const BEAM_TARGETS = [
  { id: 'perf.root', solid: true }, { id: 'authz.rowacl', solid: true },
  { id: 'gate.canary', solid: false }, { id: 'arch.cfg', solid: false },
  { id: 'compat.dualread', solid: false }, { id: 'priv.forget', solid: false }, { id: 'tenant.dataisol', solid: false },
];

function initCollapse() {
  orb = new THREE.Group();
  shell = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5, 1),
    new THREE.MeshBasicMaterial({ color: 0xcfe0ff, wireframe: true, transparent: true, opacity: .8 }));
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(.85, 0),
    new THREE.MeshStandardMaterial({ color: 0x9fb6ff, emissive: 0x9fb6ff, emissiveIntensity: .6, transparent: true }));
  const el = document.createElement('div');
  el.className = 'ailabel'; el.innerHTML = L.ui.scene.aiLabel;
  const lab = new Label(el); lab.position.set(0, 2.6, 0);
  orb.add(shell, core, lab);
  aiGroup.add(orb);

  const solidCount = BEAM_TARGETS.filter(b => b.solid).length;
  const style = { vertexColors: true, transparent: true, depthWrite: false };
  solidBeams = makeSegments(solidCount + 1, new THREE.LineBasicMaterial(style));
  dashedBeams = makeSegments(BEAM_TARGETS.length - solidCount,
    new THREE.LineDashedMaterial({ ...style, dashSize: .9, gapSize: .7 }));
  aiGroup.add(solidBeams, dashedBeams);
  let si = 0, di = 0;
  for (const { id, solid } of [...BEAM_TARGETS, { id: FOCUS_ID, solid: true }]) {
    const line = solid ? solidBeams : dashedBeams, index = solid ? si++ : di++;
    const { r, g, b } = new THREE.Color(id === FOCUS_ID ? 0xcfe0ff : solid ? GOLD : RED);
    const opacity = id === FOCUS_ID ? .9 : .85;
    line.geometry.attributes.color.setXYZW(index * 2, r, g, b, opacity);
    line.geometry.attributes.color.setXYZW(index * 2 + 1, r, g, b, opacity);
    beams.push({ line, index, target: nodesById.get(id), solid });
  }
  focusRing = new THREE.Mesh(new THREE.TorusGeometry(1.5, .07, 8, 48),
    new THREE.MeshBasicMaterial({ color: RED, transparent: true, opacity: .9, blending: THREE.AdditiveBlending, depthWrite: false }));
  focusRing.renderOrder = 4;
  aiGroup.add(focusRing);
}

export function buildCollapse() {
  if (!orb) initCollapse();
  aiGroup.visible = true;
  const focus = nodesById.get(FOCUS_ID);
  return V3(...trees[focus.tree].def.pos).add(focus.anchor);
}

export function clearCollapse() { aiGroup.visible = false; }

export function updateCollapse(t) {
  if (!aiGroup.visible) return;
  nodeWorld(nodesById.get(FOCUS_ID), focusRing.position);
  focusRing.scale.setScalar(1 + .25 * Math.sin(t * 3));
  focusRing.lookAt(camera.position);
  const { x, y, z } = focusRing.position;
  orb.position.set(x - 4, y + 11 + .3 * Math.sin(t * 1.2), z + 6);
  shell.quaternion.setFromAxisAngle(axis, t * .576);
  const { color } = dashedBeams.geometry.attributes;
  for (let i = 0; i < beams.length; i++) {
    const { line, index, target, solid } = beams[i];
    setSegment(line, index, orb.position, nodeWorld(target, endpoint));
    if (!solid) {
      const alpha = .2 + .4 * Math.abs(Math.sin(t * 4 + i * 1.3));
      color.setW(index * 2, alpha);
      color.setW(index * 2 + 1, alpha);
    }
  }
  color.needsUpdate = true;
  syncSegments(dashedBeams);
  syncSegments(solidBeams);
}
