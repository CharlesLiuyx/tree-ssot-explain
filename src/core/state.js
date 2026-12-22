// 全局状态(SSOT):叙事状态 state + 跨系统运行时标志 runtime。
// 各系统间需要互通的可变量一律收敛到这里——不允许散落的隐式全局。

import { STRATS } from '../data/strategies.js';

/* 叙事状态:stage 当前步骤(0..9)、strat 七种手术开关、revealed STEP 3 已揭示的交织数 */
export const state = {
  stage: 0,
  strat: Object.fromEntries(STRATS.map(s => [s.k, false])),
  revealed: 0,
};

/* 策略是否生效 = 开关打开 且 处于消解/法则阶段 */
export function stratOn(k) { return state.strat[k] && state.stage >= 7; }

/* 跨系统运行时标志(写方 → 读方):
   gravityPull      0..1 引力强度,导演推进 → 引力/外观/悬停详情
   linkDirty        节点/树在移动,纠缠线与实例矩阵需重同步:引力/分层 → 主循环
   platformDirty    平台树自身缩放,只影响连到平台的纠缠线:平台动画 → 主循环
   hovered          当前悬停的对象(节点记录/纠缠/引力对/幽灵根/元节点):悬停系统 → 幽灵根(闪烁让位)
   hoveredKind      悬停对象类别('node'|'tangle'|'gravity'|'ghost'|'meta')
   highlightTangle  STEP 3 正在高亮的案例序号:导演 → 主循环
   highlightGravity STEP 4 案例栏正在点名的引力对序号:导演 → 引力系统(光束增亮/节点呼吸)
   tangleCounts     纠缠线分类计数:纠缠系统 → 策略统计栏
   casePlaying      STEP 3 揭示是否在自动播放(必须点击 ▶ 才开始):导演 → 面板播放按钮
   gravCycling      STEP 4 引力点名是否在轮播(必须点击 ▶ 才开始):导演 → 面板播放按钮
   metaPlaying      STEP 9 树之树是否在生长(必须点击 ▶ 才开始;长完自动置回 false):导演/面板 → 树之树/主循环
   metaPathIdx      STEP 9 当前演化路径:路径切换 → 树之树/面板
   metaSpeed        STEP 9 生长速度倍率(面板滑杆可调):面板 → 树之树 */
export const runtime = {
  gravityPull: 0,
  linkDirty: false,
  platformDirty: false,
  hovered: null,
  hoveredKind: '',
  highlightTangle: -1,
  highlightGravity: -1,
  tangleCounts: { red: 0, amber: 0, grey: 0, plat: 0 },
  casePlaying: false,
  gravCycling: false,
  metaPlaying: false,
  metaPathIdx: 0,
  metaSpeed: 1,
  lawFocus: '',      // STEP 8 当前选中的法则 k(空 = 全景视角)
  lawFocusUntil: 0,  // 法则聚光脉冲的截止时间戳(到期后场景高亮自动复位)
};

/* 法则聚光是否仍在脉冲期:返回法则 k 或 ''(scene 各系统据此点亮对应元素) */
export function lawPulseK() {
  return runtime.lawFocus && performance.now() < runtime.lawFocusUntil ? runtime.lawFocus : '';
}
