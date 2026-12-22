// 建树系统:按 TREE_DEFS 生成十六棵树。节点是纯记录(渲染走 scene/pools 实例化池),
// 所有枝干共用一个圆柱实例池。树平移或引力形变时才更新矩阵。
// 树形由确定性 rng 决定——调用顺序即形状,勿调整初始化次序。

import * as THREE from 'three';
import { GOLD, lvlOf } from '../config.js';
import { TREE_DEFS } from '../data/trees.js';
import { nodesById, trees, allNodes, treeById, pulses, labelEls, nodeWorld } from '../core/registry.js';
import { V3, rng, makeInstances, setCylinder } from '../core/three-utils.js';
import { addRimSlot, addShellSlot, addRingSlot } from './pools.js';
import { L } from '../i18n/index.js';
import { Label } from './labels.js';
import { scene } from './context.js';

function addNode(tree, gid, name, level, pos, hasChildren) {
  const size = lvlOf(tree.def.kind, level).s;
  const color = level === 0 ? GOLD : tree.def.color;
  const node = { gid, name, level, tree: tree.idx, grp: tree.group,
    pos: pos.clone(), anchor: pos.clone(), radius: size, hasChildren,
    base: color, color, opacity: 1, emissiveK: .38,
    tangles: [], haloSlots: [], gravity: null, ghost: null,
    pool: null, idx: -1, rimIdx: -1, shellIdx: -1, rimOn: false, shellOn: false };
  if (level === 0) {
    addRimSlot(node); // 根:金色线框描边(自旋)
  } else if (!hasChildren) {
    addRimSlot(node); // 叶子:绿描边(AI 自由区)
    addShellSlot(node, V3(rng() - .5, 1, rng() - .5).normalize()); // TDD 护栏壳
  }
  nodesById.set(gid, node); allNodes.push(node); tree.nodes.push(node);
  return node;
}

function buildNodeRec(tree, def, level, angle, parent) {
  const L = lvlOf(tree.def.kind, level);
  let pos;
  if (level === 0) pos = V3(0, L.y, 0);
  else {
    const y = L.y + (level >= 2 ? (rng() * 1.6 - .8) : 0);
    const r = L.r + (level >= 3 ? (rng() * 1.6 - .8) : 0); // 深层半径抖动:树冠更有机(幅度需保证冠幅 ≤ 树环半径)
    pos = V3(Math.cos(angle) * r, y, Math.sin(angle) * r);
  }
  const node = addNode(tree, tree.def.id + '.' + def.id, def.n, level, pos, !!(def.c && def.c.length));
  if (parent) tree.edges.push({ na: parent, nb: node });
  (def.c || []).forEach((cd, i) => {
    let a2;
    if (level === 0) a2 = -Math.PI / 2 + i * (Math.PI * 2 / def.c.length) + .42;
    else {
      const base = level === 1 ? .62 : .38;
      const spread = def.c.length >= 3 ? base * .78 : base; // 子分支多时收拢,避免与邻枝相撞
      a2 = angle + (i - (def.c.length - 1) / 2) * spread;
    }
    buildNodeRec(tree, cd, level + 1, a2, node);
  });
  return node;
}

/* 生成全部树,填充 registry */
export function buildTrees() {
  TREE_DEFS.forEach((def, idx) => {
    const group = new THREE.Group();
    group.position.set(...def.pos);
    scene.add(group);
    const tree = { def, idx, group, nodes: [], edges: [], edgeOpacity: .4 };
    trees.push(tree); treeById[def.id] = tree;
    buildNodeRec(tree, { id: 'root', n: def.rootName, c: def.l1 }, 0, 0, null);

    // SDD 脉冲点沿树边流动
    tree.edges.forEach(e => pulses.push({ e, phase: rng() }));
    // SDD 根环(实例化池)
    addRingSlot(group, lvlOf(def.kind, 0).y);

    // 树标签
    const el = document.createElement('div');
    el.className = 'tlabel';
    el.innerHTML = `<b style="color:#${def.color.toString(16).padStart(6, '0')}">${def.name}</b><span class="ssot">${L.ui.scene.rootSsot}</span><i>${def.constraint}<br>${def.tradeoff}</i>`;
    const lab = new Label(el); lab.position.set(0, lvlOf(def.kind, 0).y + 3.4, 0); group.add(lab);
    labelEls.push(el);
  });
}

// 树色和透明度按实例传入,单树聚焦时仍可单独淡化另外十五棵树。
let branches, colors;
const cylinder = new THREE.Object3D(), a = new THREE.Vector3(), b = new THREE.Vector3();

export function buildBranches() {
  const count = trees.reduce((n, tr) => n + tr.edges.length, 0);
  const geo = new THREE.CylinderGeometry(.055, .055, 1, 6, 1, true);
  colors = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  geo.setAttribute('color', colors);
  branches = makeInstances(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true }), count);
  let i = 0;
  for (const tr of trees) {
    const color = new THREE.Color(tr.def.color);
    tr.edgeStart = i;
    for (let j = 0; j < tr.edges.length; j++) colors.setXYZW(i++, color.r, color.g, color.b, tr.edgeOpacity);
  }
  syncBranches();
  scene.add(branches);
}

export function setBranchOpacity(tree, opacity) {
  if (tree.edgeOpacity === opacity) return;
  tree.edgeOpacity = opacity;
  for (let i = 0; i < tree.edges.length; i++) colors.setW(tree.edgeStart + i, opacity);
  colors.needsUpdate = true;
}

export function syncBranches() {
  let i = 0;
  for (const tr of trees) for (const edge of tr.edges) {
    setCylinder(cylinder, nodeWorld(edge.na, a), nodeWorld(edge.nb, b));
    branches.setMatrixAt(i++, cylinder.matrix);
  }
  branches.instanceMatrix.needsUpdate = true;
}
