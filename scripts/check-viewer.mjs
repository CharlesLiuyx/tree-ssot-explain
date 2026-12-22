import assert from 'node:assert/strict';
import { META_PATHS } from '../src/data/meta-paths.js';

// 观察 WebGL 实际提交的帧。等待动画收敛,不把某台机器的帧率当成通过条件。
export async function waitForStill(page) {
  await page.evaluate(async () => {
    const { render } = window.__three.renderer.info;
    let frame = render.frame, since = performance.now();
    const deadline = since + 15_000;
    while (performance.now() < deadline) {
      await new Promise(requestAnimationFrame);
      if (render.frame !== frame) {
        frame = render.frame;
        since = performance.now();
      } else if (performance.now() - since >= 180) return;
    }
    throw new Error('等待场景停止重绘超时');
  });
}

// 从画面中找一个无遮挡的节点。点击真实屏幕坐标,同时检查拾取、镜头飞行与休眠后的唤醒。
export async function checkViewer(page) {
  await waitForStill(page);
  const initial = await page.evaluate(() => {
    const { renderer, camera, scene } = window.__three;
    const mat = camera.matrixWorld.clone(), p = camera.position.clone();
    let point = null;
    scene.traverseVisible(mesh => {
      if (!mesh.isInstancedMesh || !mesh.geometry.hasAttribute('aExtra')) return;
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, mat);
        p.setFromMatrixPosition(mat).applyMatrix4(mesh.matrixWorld).project(camera);
        const x = Math.round((p.x + 1) * innerWidth / 2), y = Math.round((1 - p.y) * innerHeight / 2);
        if (p.z >= 1 || p.z < -1 || document.elementFromPoint(x, y) !== renderer.domElement) continue;
        if (!point || mat.elements[0] > point.radius) point = { x, y, radius: mat.elements[0] };
      }
    });
    return { point, frame: renderer.info.render.frame, pos: camera.position.toArray(), ratio: renderer.getPixelRatio() };
  });
  assert.ok(initial.point, '未找到可点击的节点');
  await page.mouse.move(75, 150, { steps: 4 });
  await page.evaluate(() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok))));
  assert.equal(await page.evaluate(() => window.__three.renderer.info.render.frame), initial.frame, '面板移动触发了额外绘制');

  await page.mouse.click(initial.point.x, initial.point.y);
  await waitForStill(page);
  const snapshot = () => page.evaluate(pos => ({
    depth: window.__vp.depth(),
    distance: window.__three.camera.position.distanceTo(window.__three.camera.position.clone().fromArray(pos)),
    ratio: window.__three.renderer.getPixelRatio(),
  }), initial.pos);
  const zoomed = await snapshot();
  assert.equal(zoomed.depth, 1, '点击节点没有进入子视口');
  assert.ok(zoomed.distance > 1, '节点聚焦后镜头没有移动');
  await page.keyboard.press('Escape');
  await waitForStill(page);
  const restored = await snapshot();
  assert.equal(restored.depth, 0, 'Esc 没有回到根视口');
  assert.ok(restored.distance < 1e-5, '返回时相机位置发生偏移');
  assert.equal(restored.ratio, initial.ratio, '静止后没有恢复清晰度');
}

// 案例揭示需要用户启动。暂停和手动拖动后,等待重绘停止并验证停在指定进度。
export async function checkCases(page) {
  const progress = () => page.evaluate(() => document.querySelector('#case-range').valueAsNumber);
  assert.equal(await progress(), 0, '进入交织步骤时应等待播放');
  await page.evaluate(() => document.querySelector('#case-play').click());
  await page.waitForFunction(() => document.querySelector('#case-range').valueAsNumber >= 2);
  const paused = await page.evaluate(() => {
    document.querySelector('#case-play').click();
    return document.querySelector('#case-range').valueAsNumber;
  });
  await waitForStill(page);
  assert.equal(await progress(), paused, '暂停后案例仍在推进');

  const target = await page.evaluate(() => {
    document.querySelector('#case-play').click();
    const range = document.querySelector('#case-range');
    const middle = Math.floor(Number(range.max) / 2);
    range.valueAsNumber = middle;
    range.dispatchEvent(new Event('input'));
    return middle;
  });
  await waitForStill(page);
  assert.equal(await progress(), target, '手动拖动未接管自动播放');
  await page.evaluate(() => document.querySelector('#case-all').click());
  await waitForStill(page);
  assert.equal(await progress(), await page.evaluate(() => Number(document.querySelector('#case-range').max)));
}

// 长路径切到短路径时,池里多余的球和标签都应隐藏。暂停和结束时保留同一个速度滑杆。
export async function checkGrowth(page) {
  const shortest = META_PATHS.reduce((best, path, i) =>
    path.seq.length < META_PATHS[best].seq.length ? i : best, 0);
  const visible = () => page.evaluate(() => {
    const labels = [...document.querySelectorAll('.mlabel')].filter(el => el.style.display !== 'none').length;
    let nodes = 0;
    window.__three.scene.traverseVisible(o => {
      if (o.isInstancedMesh && o.geometry.hasAttribute('aExtra') && o.parent !== window.__three.scene)
        nodes += o.count;
    });
    return { labels, nodes, focused: document.activeElement === document.querySelector('.meta-speed input') };
  });
  await page.evaluate(() => {
    const input = document.querySelector('.meta-speed input');
    input.focus();
    input.value = input.max;
    input.dispatchEvent(new Event('input'));
    document.querySelector('.meta-play').click();
  });
  await page.waitForFunction(() => [...document.querySelectorAll('.mlabel')].some(el => el.style.display !== 'none'));
  await page.evaluate(() => document.querySelector('.meta-play').click());
  await waitForStill(page);
  const count = META_PATHS[0].seq.length;
  const paused = await visible();
  assert.ok(paused.labels > 0 && paused.labels < count && paused.focused, '暂停生长时进度或焦点不符');
  await page.evaluate(() => document.querySelector('.meta-play').click());
  await waitForStill(page);
  assert.deepEqual(await visible(), { labels: count, nodes: count, focused: true }, '生长完成时节点、标签或焦点不符');

  await page.evaluate(i => document.querySelectorAll('#meta-paths .strat')[i].click(), shortest);
  await waitForStill(page);
  const shortCount = META_PATHS[shortest].seq.length;
  assert.deepEqual(await visible(), { labels: shortCount, nodes: shortCount, focused: true }, '短路径残留节点或标签');
  await page.evaluate(() => document.activeElement.blur());
}
