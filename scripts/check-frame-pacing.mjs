// 注入确定的 rAF 时间序列,不依赖运行 CI 的显示器、GPU 或系统负载。
import assert from 'node:assert/strict';
import { FramePacing } from '../src/core/frame-pacing.js';

function simulate(pacing, hz, seconds, smooth, work = 1) {
  let t = pacing.previous ?? -1000 / hz;
  let frames = 0;
  for (let i = 0; i < hz * seconds; i++) {
    t += 1000 / hz;
    if (!pacing.shouldRender(t, smooth, false)) continue;
    pacing.record(work);
    frames++;
  }
  return frames;
}

for (const hz of [60, 75, 90, 120, 144, 165, 240]) {
  for (const smooth of [false, true]) {
    const p = new FramePacing();
    const frames = simulate(p, hz, 5, smooth);
    const expected = Math.min(hz, smooth ? 120 : 60) * 5;
    assert.ok(Math.abs(frames - expected) <= 1, `${hz}Hz 下预期 ${expected} 帧,实际 ${frames} 帧`);
    assert.equal(p.level, 0);
  }
}

// 首帧紧挨下一次刷新、只卡顿一次、切到后台很久,都不应造成清晰度损失。
const steady = new FramePacing();
assert.ok(steady.shouldRender(0, true, true));
steady.record(1);
steady.shouldRender(6, true, false);
simulate(steady, 60, 2, true);
steady.reset();
for (const t of [0, 17, 34, 51, 291]) {
  assert.ok(steady.shouldRender(t, true, false));
  steady.record(1);
}
simulate(steady, 60, 2, true);
steady.reset();
assert.ok(steady.shouldRender(60_000, true, true));
steady.record(1);
simulate(steady, 60, 2, true);
assert.equal(steady.level, 0);

const cpu = new FramePacing();
simulate(cpu, 60, 1, true, 15);
assert.equal(cpu.level, 1);
assert.equal(cpu.pixelRatio(2, true), 1.25);
assert.equal(cpu.pixelRatio(1, true), 1);
assert.equal(cpu.pixelRatio(2, false), 1.5);

const gpu = new FramePacing();
simulate(gpu, 2, 5, true);
assert.equal(gpu.level, 3);
assert.equal(gpu.pixelRatio(2, true), .85);
assert.equal(gpu.pixelRatio(2, false), 1.5);
assert.equal(simulate(gpu, 30, 10, false), 300);
assert.equal(gpu.level, 3, '持续低帧率时避免来回切换画质');
assert.equal(simulate(gpu, 120, 2, true), 240);
simulate(gpu, 60, 20, true);
assert.equal(gpu.level, 0, '负载回落后应逐档恢复');
console.log('✓ 帧调度通过 (60–240Hz、偶发卡顿、持续过载、静止与恢复)');
