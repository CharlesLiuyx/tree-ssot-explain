// 使用浏览器提供的帧时间戳。超出目标帧率时保留余数,避免 90/144Hz 屏幕越限越慢。
// 只在连续渲染中评估负载。切换标签、静止和偶发的长帧不计入持续压力。
const SMOOTH_MS = 1000 / 120;
const AMBIENT_MS = 1000 / 60;

export class FramePacing {
  level = 0;
  healthyMs = 0;

  constructor() { this.reset(); }

  reset() {
    this.previous = null;
    this.due = 0;
    this.period = 0;
    this.samples = 0;
    this.ticks = 0;
    this.fastTicks = 0;
    this.work = 0;
    this.gaps = 0;
  }

  // 对所有 rAF 采样,包括主动跳过的帧。用实际工作耗时与显示节拍分别检测 CPU/GPU 压力。
  shouldRender(now, smooth, requested) {
    const gap = this.previous === null ? 0 : now - this.previous;
    this.previous = now;
    // 同步首帧与下一次 rAF 可能只差几毫秒,单个短间隔无法证明是高刷屏。
    if (gap >= 4 && gap < 11) this.fastTicks++;
    if (gap > 0) {
      // 限制单次卡顿的权重。持续低于 4fps 的渲染也能触发快速降档。
      this.gaps += Math.min(gap, 100);
      this.ticks++;
    }
    const period = smooth ? SMOOTH_MS : this.level >= 3 ? AMBIENT_MS * 2 : AMBIENT_MS;
    if (period !== this.period || requested || now - this.due >= period) this.due = now;
    this.period = period;
    if (now + .5 < this.due) return false;
    this.due += period;
    return true;
  }

  record(workMs) {
    this.work += Math.min(50, workMs);
    this.samples++;
    if (this.samples < 5) return;
    const frameMs = this.gaps / this.samples;
    const severe = frameMs > 50;
    if (!severe && (this.samples < 12 || this.gaps < 600)) return;
    const budget = this.period === SMOOTH_MS && this.fastTicks >= 8 ? 10 : Math.max(this.period, AMBIENT_MS);
    const work = this.work / this.samples;
    const busy = work > budget * .75 || frameMs > Math.max(budget * 1.45, 14);
    if (busy) {
      this.level = Math.min(3, this.level + (severe ? 2 : 1));
      this.healthyMs = 0;
    } else if (this.level > 0) {
      // 最低档的环境动画主动隔帧,仍需底层 rAF 恢复流畅才升档,避免在 30fps 左右反复切换。
      const healthy = work < budget * .55 && frameMs < budget * 1.2 && this.gaps / this.ticks < 20;
      this.healthyMs = healthy ? this.healthyMs + this.gaps : 0;
      if (this.healthyMs >= 6000) {
        this.level--;
        this.healthyMs = 0;
      }
    }
    this.work = this.samples = this.gaps = this.ticks = this.fastTicks = 0;
  }

  pixelRatio(dpr, active) {
    // 档位只影响运动中的画布。定格时同步恢复清晰度,静止阅读始终用原分辨率。
    return Math.min(dpr, active ? Math.max(.85, 1.5 - this.level * .25) : 1.5);
  }
}
