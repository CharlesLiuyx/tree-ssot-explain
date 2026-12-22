// 导演:叙事推进的总调度。setStage 是唯一入口——
// 重置策略开关、重建场景状态、飞相机、重置视口历史、
// 驱动 STEP 3 的案例揭示(点 ▶ 播放/可拖动接管/一键全展示)、STEP 4 的引力对点名轮播(点 ▶ 开始)、
// STEP 8 的法则现场聚光、STEP 9 的树之树生长(点 ▶ 开始)。
// 原则:一切自动播放(含总览自转)都必须由用户点击开始——进场即静止,静止即休眠(零 CPU)。

import { STAGE_DUR, MOVE_DUR } from '../config.js';
import { STAGES } from '../story/stages.js';
import { LAWS } from '../story/laws.js';
import { TANGLES } from '../data/tangles.js';
import { GRAVITY, GRAVITY_KINDS } from '../data/gravity.js';
import { state, stratOn, runtime } from '../core/state.js';
import { tween, cancelTween, easeOut } from '../core/tween.js';
import { V3 } from '../core/three-utils.js';
import { controls, flyCamera, wake, resetWake } from '../scene/context.js';
import { refreshTangleFlags } from '../scene/tangles.js';
import { refreshNodes } from '../scene/appearance.js';
import { applyTreePositions, gatesGroup, radar } from '../scene/strategies-fx.js';
import { platformGroup } from '../scene/platform.js';
import { buildCollapse, clearCollapse } from '../scene/collapse.js';
import { metaGroup, buildMetaTree, metaFinished, rewindMeta, setOnMetaDone } from '../scene/meta-tree.js';
import { $ } from '../ui/dom.js';
import { initPanel, renderPanel, renderStrats, setCaseBox, renderCaseCtrl, updateStats, renderMetaUI, renderLaws, renderGravList } from '../ui/panel.js';
import { initDots, renderDots } from '../ui/dots.js';
import { updateEntropy, setMeterVisible } from '../ui/entropy-meter.js';
import { initRotateToggle, renderRotateToggle } from '../ui/rotate-toggle.js';
import { clearHover } from './hover.js';
import { vpReset, vpDepth } from './viewport-history.js';
import { L } from '../i18n/index.js';

let playbackTime = 0;
let platformTween = null, gravityTween = null;

// 案例揭示和轮播沿用渲染时钟。切到后台时暂停,回来从原进度继续。
export function stepPlayback(dt) {
  if (!runtime.casePlaying && !runtime.gravCycling) return false;
  playbackTime += dt;
  const interval = runtime.casePlaying ? .42 : 5.2;
  if (playbackTime >= interval) {
    playbackTime -= interval;
    if (runtime.casePlaying) applyReveal(state.revealed + 1);
    else showGravityCase((runtime.highlightGravity + 1) % GRAVITY.length);
  }
  return runtime.casePlaying || runtime.gravCycling;
}

/* 把策略开关与阶段应用到全场景 */
export function applyState() {
  wake();
  refreshTangleFlags();
  applyTreePositions();
  const platVis = stratOn('platform');
  if (platVis !== platformGroup.visible) {
    cancelTween(platformTween);
    platformGroup.visible = platVis;
    if (platVis) {
      platformGroup.scale.setScalar(.01);
      platformTween = tween(MOVE_DUR, k => {
        platformGroup.scale.setScalar(.01 + .99 * k);
        runtime.platformDirty = true;
      });
    }
  }
  gatesGroup.visible = stratOn('layer');
  radar.visible = stratOn('loops');
  updateStats();
  refreshNodes();
  updateEntropy();
}

function stopPlayback() {
  playbackTime = 0;
  runtime.casePlaying = false;
  runtime.gravCycling = false;
  runtime.metaPlaying = false; // 树之树生长同属自动播放,离开步骤即停
  runtime.highlightTangle = -1;
  runtime.highlightGravity = -1;
}

/* STEP 3 案例栏的待播文案(进场 / 拖回 0 时展示) */
const caseIdleHTML = () => L.ui.director.caseIdle(TANGLES.length);

/* STEP 3:把揭示进度定格到第 n 条(0 = 尚未开始)。播放与手动拖动共用同一入口;
   拉满(n = 59)即视为「全展示」——停止播放,此后停格不再轮播。 */
function applyReveal(n) {
  state.revealed = Math.max(0, Math.min(TANGLES.length, n));
  const full = state.revealed >= TANGLES.length;
  runtime.highlightTangle = full ? -1 : state.revealed - 1; // 全展示后画面安定,不再呼吸高亮
  if (full) runtime.casePlaying = false;
  if (state.revealed === 0) {
    setCaseBox(caseIdleHTML());
  } else {
    const t = TANGLES[state.revealed - 1];
    setCaseBox(L.ui.director.caseItem(state.revealed, TANGLES.length, t.aName, t.bName, t.why) +
      (full ? L.ui.director.caseDone(TANGLES.length) : ''));
  }
  refreshTangleFlags(); refreshNodes(); updateEntropy();
  renderCaseCtrl();
}

/* 手动拖动进度条 / 点「全展示」:接管播放,定格到第 n 条 */
function scrubCases(n) {
  if (state.stage !== 3) return;
  runtime.casePlaying = false;
  applyReveal(n);
  resetWake();
  wake(runtime.highlightTangle >= 0 ? 900 : 0);
}

/* STEP 3:▶ 播放 / ⏸ 暂停逐条揭示——进场不自动播,必须点击才开始;全展示后再点 = 从头重播 */
function toggleReveal() {
  if (state.stage !== 3) return;
  playbackTime = 0;
  resetWake();
  if (runtime.casePlaying) {
    runtime.casePlaying = false;
    renderCaseCtrl();
    wake(300);
    return;
  }
  runtime.casePlaying = true;
  if (state.revealed >= TANGLES.length) state.revealed = 0; // 重播:从头
  applyReveal(state.revealed + 1);                          // 点击立即揭示下一条,不等首个 tick
  wake();
}

/* STEP 4:案例栏点名一对引力(场景里对应光束增亮、节点呼吸、中点浮出标签),列表同步高亮 */
function showGravityCase(i) {
  runtime.highlightGravity = i;
  const g = GRAVITY[i];
  setCaseBox(L.ui.director.gravItem(i + 1, GRAVITY.length, g.aName, g.bName, GRAVITY_KINDS[g.kind], g.why));
  renderGravList();
}

/* STEP 4:▶ 开始 / ⏸ 停止点名轮播,从当前点名的一对继续 */
function toggleGravCycle() {
  if (state.stage !== 4) return;
  playbackTime = 0;
  resetWake();
  runtime.gravCycling = !runtime.gravCycling;
  if (runtime.gravCycling) showGravityCase(Math.max(0, runtime.highlightGravity));
  renderCaseCtrl();
  wake(runtime.gravCycling ? 0 : 300);
}

/* 点击列表某一对时,轮播从这一对起继续,未轮播时只定格这一对。 */
function pickGravityCase(i) {
  if (state.stage !== 4) return;
  playbackTime = 0;
  showGravityCase(i);
  wake(runtime.gravCycling ? 0 : 2800);
}

// 自动旋转 = 用户意图 × 当前步骤(仅总览自动旋转;用户可随时开启/暂停,意图跨步骤保留)。
// 默认关闭:自转也是自动播放,必须点击(左下角按钮 / Space)才开始——页面打开即静止、零渲染。
let autoRotateWanted = false;
export function syncRotate() {
  controls.autoRotate = autoRotateWanted && state.stage === 0 && vpDepth() === 0; // Zoom in 聚焦时不自转
  renderRotateToggle({ visible: state.stage === 0, wanted: autoRotateWanted });
}
export function toggleAutoRotate() { autoRotateWanted = !autoRotateWanted; syncRotate(); wake(); }

export function setStage(n) {
  stopPlayback();
  clearHover();
  resetWake();
  if (n === 6) wake(2600); // 崩塌光束短暂闪烁
  state.stage = n;
  runtime.lawFocus = ''; runtime.lawFocusUntil = 0; // STEP 8 的法则聚光不跨步骤保留
  // 手术开关 = 当前步骤的纯函数:仅第 8 步(终态)全开,其余步骤(含刚进入的第 7 步)一律清零。
  // 于是无论从哪个方向进入某一步,其状态都可复现——从第 8 步 ← 退回第 7 步会回到干净的可操作起点,
  // 不会残留「全开」,避免「进入后续状态后就退不回之前状态」的单向性。
  Object.keys(state.strat).forEach(k => state.strat[k] = (n === 8));
  state.revealed = n === 3 ? 0 : TANGLES.length;
  renderPanel(); renderDots(); renderStrats();
  $('vignette').classList.toggle('danger', n === 6);
  setMeterVisible(n !== 9); // 树之树看的是生长顺序,不看熵
  syncRotate();

  // 树之树:进入时回到待播态,离开时整组隐藏,下次复用。
  metaGroup.visible = n === 9;
  if (metaGroup.visible) buildMetaTree();

  // 引力强度随阶段推进(总览预告 + 引力阶段之后常驻;树之树阶段回收)。
  // 消隐必须跟上 150ms 的切步转场——洋红交织信息在换步瞬间同步退场;出现稍缓,留出「被吸住」的过程感。
  const gTarget = (n === 0 || (n >= 4 && n !== 9)) ? 1 : 0;
  cancelTween(gravityTween);
  if (gTarget !== runtime.gravityPull) {
    const g0 = runtime.gravityPull;
    gravityTween = tween(gTarget ? .5 : STAGE_DUR, k => {
      runtime.gravityPull = g0 + (gTarget - g0) * k;
    }, refreshNodes);
  }

  applyState();
  let camPos, camTgt;
  if (n === 6) {
    const fp = buildCollapse();
    camPos = fp.clone().add(V3(15, 11, 26)); camTgt = fp.clone().add(V3(-2, 4, 0));
  } else {
    clearCollapse();
    const c = STAGES[n].cam;
    camPos = V3(...c[0]); camTgt = V3(...c[1]);
  }
  const fittedPos = flyCamera(camPos, camTgt, STAGE_DUR, easeOut);
  // 每切一步 = 一棵新的视口历史树,根 = 本步的起始视角
  vpReset(fittedPos, camTgt, STAGES[n].chip.split('·').pop().trim());

  // STEP 3/4 进场一律静止待播:揭示/轮播都等用户点 ▶ 才开始(toggleReveal / toggleGravCycle)
  if (n === 3) setCaseBox(caseIdleHTML());
  if (n === 4) setCaseBox(L.ui.director.gravIdle(GRAVITY.length));
}

/* STEP 8:点击法则卡片 → 镜头飞到该法则的活现场,现场元素聚光脉冲若干秒;再点一次收回全景。
   脉冲有截止时间:到期后场景自动安定下来,渲染循环照常休眠(空闲零 CPU 的原则不破)。 */
export function focusLaw(k) {
  if (state.stage !== 8) return;
  const law = LAWS.find(l => l.k === k);
  if (!law || runtime.lawFocus === k) { // 再点当前卡片:回到全景
    runtime.lawFocus = ''; runtime.lawFocusUntil = 0;
    const c = STAGES[8].cam;
    flyCamera(V3(...c[0]), V3(...c[1]), MOVE_DUR, easeOut);
  } else {
    runtime.lawFocus = k;
    runtime.lawFocusUntil = performance.now() + 6500;
    flyCamera(V3(...law.cam[0]), V3(...law.cam[1]), MOVE_DUR, easeOut);
  }
  renderLaws();
}

/* STEP 9:▶ 开始 / ⏸ 暂停树之树生长——进场静止在起点,必须点击才开始;长完再点 = 从头重播 */
function toggleMetaGrowth() {
  if (state.stage !== 9) return;
  if (runtime.metaPlaying) {
    runtime.metaPlaying = false;
  } else {
    if (metaFinished()) rewindMeta();
    runtime.metaPlaying = true;   // 主循环靠 metaActive() 保持渲染,长完自动停播休眠
  }
  renderMetaUI();
  wake();
}

export const nextStage = () => setStage((state.stage + 1) % STAGES.length);
export const prevStage = () => setStage(Math.max(0, state.stage - 1));

/* 装配 UI 回调 */
export function initDirector() {
  setOnMetaDone(renderMetaUI); // 生长播放完毕:面板按钮复位为 ▶(场景随之休眠)
  initPanel({
    onPrev: prevStage,
    onNext: nextStage,
    onStratToggle: k => {
      state.strat[k] = !state.strat[k];
      if (k === 'layer') { // 分层重排场面变大:相机跟着推远/收回(与树位移同节奏)
        if (state.strat.layer) flyCamera(V3(0, 62, 182), V3(0, 10, 0), MOVE_DUR, easeOut);
        else flyCamera(V3(0, 48, 112), V3(0, 8, -16), MOVE_DUR, easeOut);
      }
      applyState(); renderStrats();
    },
    onGravPick: pickGravityCase,
    onCaseScrub: scrubCases,
    onCasePlay: () => state.stage === 3 ? toggleReveal() : toggleGravCycle(), // ▶ 按钮按阶段分发
    onLaw: focusLaw,
    onMetaPath: i => { runtime.metaPathIdx = i; buildMetaTree(); runtime.metaPlaying = true; renderMetaUI(); wake(); }, // 切路径/重播由点击触发,即刻生长
    onMetaPlay: toggleMetaGrowth,
  });
  initDots(setStage);
  initRotateToggle(toggleAutoRotate);
}
