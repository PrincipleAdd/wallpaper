# 设计文档

## 概述

pixel-desktop-wallpaper 是一个运行在 Lively Wallpaper / Wallpaper Engine 中的单文件 HTML 动态壁纸。它构建一个低存在感、慢节奏的像素风微型桌面世界：静态像素地图作为舞台，上面散落着若干独立的小元素（小猫、小人、树），它们按照各自的节奏随机播放动作，并在被点击时给出轻度反馈。

本设计的核心目标是：

1. **严格的三层分离**：Map_Layer（CSS 背景）、Element_Layer（DOM + CSS）、Interaction_Layer（JS 事件），三层之间只通过明确定义的接口通信。
2. **数据驱动**：所有元素、动作、帧序列均由代码最开头的 `CONFIG` 对象声明，核心引擎对具体元素类型零感知。
3. **纯函数化**：随机调度、状态转换、帧时序计算均以纯函数实现，便于 PBT 验证。
4. **性能最小化**：只用 `transform` 和 `opacity` 驱动动画；失焦自动暂停；帧率默认 10 fps，元素默认不超过 10 个。
5. **渐进健壮性**：任何单个元素的配置错误、资源加载失败、DOM 异常都不应让整个壁纸崩溃。

交付形态为单个 `.html` 文件，CSS 与 JavaScript 全部内嵌，不引入任何第三方库或框架，面向现代 Chromium 内核。

---

## 架构

### 分层结构总览

```mermaid
flowchart TB
  subgraph App["Wallpaper_App (单 HTML 文件)"]
    direction TB
    subgraph Config["① 配置区 CONFIG"]
      C1[frameRate]
      C2[map]
      C3[elements 数组]
    end

    subgraph Engine["② 核心动画引擎 Animation_Engine"]
      E1[帧调度器 tick]
      E2[动作播放器 playAction]
      E3[状态机 setState]
    end

    subgraph Scheduler["③ 随机调度器 Random_Scheduler"]
      S1[per-element 定时器]
      S2[随机动作选择]
    end

    subgraph Factory["④ 元素工厂 ElementFactory"]
      F1[createElement]
      F2[attachToLayer]
    end

    subgraph Layers["⑤ DOM 三层"]
      L1[Map_Layer .map]
      L2[Element_Layer .element-layer]
      L3[Interaction 事件绑定]
    end

    subgraph Lifecycle["⑥ 生命周期"]
      LC1[init]
      LC2[pauseAll / resumeAll]
    end
  end

  Config --> Factory
  Factory --> Layers
  Engine --> Layers
  Scheduler --> Engine
  L3 --> Engine
  Lifecycle --> Engine
  Lifecycle --> Scheduler
```

### 控制流：元素一次完整的动作循环

```mermaid
sequenceDiagram
  participant RS as Random_Scheduler
  participant EL as Element
  participant AE as Animation_Engine
  participant DOM as DOM 节点

  Note over EL: state = idle
  RS->>RS: 随机抽取等待时间 wait ∈ [min, max]
  RS-->>RS: setTimeout(wait)
  RS->>RS: 等待时间到，随机选 action
  RS->>AE: playAction(element, action)
  AE->>EL: setState(animating)
  loop 逐帧播放
    AE->>DOM: 应用当前帧 CSS 属性
    AE-->>AE: setTimeout(frame.duration)
  end
  AE->>EL: setState(idle)
  AE->>RS: onActionEnd(element)
  RS->>RS: 重新抽取等待时间
```

### 点击事件流

```mermaid
flowchart LR
  Click[window click 事件] --> Target{命中 Element?}
  Target -- 是 --> StopProp[stopPropagation]
  StopProp --> Interrupt[打断当前动作]
  Interrupt --> ClickRxn[播放 click_reaction]
  Target -- 否 --> Effect[在点击坐标生成 Click_Effect]
  Effect --> Timer[2000ms 后移除]
```

### 设计决策与取舍

| 决策点 | 选择 | 理由 |
|--------|------|------|
| 动画驱动 | `setTimeout` + 手动 tick，而非 CSS keyframes | 需要精确控制逐帧、可被外部打断/暂停；CSS keyframes 难以中途切换 |
| 定时器类型 | `setTimeout` 链式调用 | 单次播放天然契合；避免 `setInterval` 的漂移累积 |
| 帧切换平滑度 | `steps(1)` 硬切，无过渡 | 像素风的核心视觉要求 |
| 位移手段 | 仅 `transform: translate()` | 避开 `left/top` 引起的重排 |
| 放大策略 | 元素实际 32×32，用 `transform: scale(N)` 放大 | 保持像素完整性，放大倍数统一配置 |
| 占位视觉 | 纯 CSS `box-shadow` / `background-color` 绘制，不用外部图片 | 首版无需素材资产；未来切换到 sprite sheet 仅改帧数据 |
| 暂停触发 | `visibilitychange` + `blur`/`focus` 双保险 | `visibilitychange` 在 Lively / Wallpaper Engine 中可能不触发，`blur` 作为补位 |
| 状态机形态 | 仅 `idle` / `animating` 二态 | 满足所有用例的最小状态集；三态及以上引入不必要复杂度 |

---

## 组件与接口

整个应用在运行期由以下几个逻辑组件组成。它们以闭包或独立对象形式存在于同一 `<script>` 中，通过显式函数调用通信。

### 1. Config_Module（配置区）

位置：代码最开头，`const CONFIG = { ... }`。

职责：
- 声明全局帧率、地图路径与备用色、元素列表。
- 为每个元素声明其动作库与帧序列。
- 不包含任何逻辑。

对外接口：只读对象常量。其它模块只读取它，不修改它。

### 2. Animation_Engine（核心动画引擎）

职责：
- 按帧率逐帧播放指定动作。
- 维护每个元素的当前动作句柄（用于打断）。
- 在动作结束时回调 scheduler 并更新元素状态。

对外接口（纯函数 + 句柄 API）：

```javascript
// 启动一个动作，返回一个「播放句柄」
// 若 action 不存在 / element 已被移除，返回 null（健壮性要求）
playAction(element, actionName) -> handle | null

// 打断当前动作（用于 click_reaction 抢占）
stopAction(element) -> void

// 暂停/恢复（全局，由 lifecycle 调用）
pauseAll() -> void
resumeAll() -> void
```

内部纯函数（便于 PBT）：

```javascript
// 给定一个 action 和当前帧索引，返回下一帧索引与是否结束
nextFrameIndex(action, currentIndex) -> { index, ended }

// 给定 frame 与全局帧率，返回实际 duration（毫秒）
resolveFrameDuration(frame, globalFrameRate) -> number
```

### 3. Random_Scheduler（随机动作调度器）

职责：
- 为每个元素独立维护一个 setTimeout 句柄。
- 在元素处于 `idle` 时按 `[minInterval, maxInterval]` 抽取等待时间。
- 从元素的可触发动作集中随机选一个交给 Animation_Engine。
- 动作结束后自动再次调度。

对外接口：

```javascript
start(element) -> void     // 开始为某元素调度
stop(element) -> void      // 停止（用于 DOM 被移除时）
onActionEnd(element) -> void  // 由 engine 在动作结束时调用
pauseAll() -> void
resumeAll() -> void
```

内部纯函数：

```javascript
// 在 [min, max] 内抽取整数等待时间
pickInterval(min, max, rng) -> number

// 从可触发动作列表中随机选择
// 可触发 = 所有 loop=false 的动作 + 特殊标记（排除 click_reaction）
pickRandomAction(actionNames, rng) -> string
```

**为什么排除 click_reaction？**：click_reaction 只应由用户点击触发；若随机调度器也能选到，则会出现「元素自己突然跳一下跑开」的不合理行为。调度器从 Action_Library 中过滤掉名为 `click_reaction` 的条目。

### 4. ElementFactory（元素工厂）

职责：
- 根据一条元素配置创建对应的 DOM 节点。
- 挂载到 Element_Layer。
- 初始化元素的运行期状态对象并返回。

对外接口：

```javascript
createElement(elementConfig) -> element | null
// 若 config 缺字段，返回 null 并 console.warn
```

内部纯函数：

```javascript
// 校验配置完整性
validateElementConfig(cfg) -> { ok: bool, missing: string[] }
```

### 5. Interaction_Layer（交互层）

职责：
- 监听 `window` 的 click。
- 判断点击命中元素 vs 空地。
- 对元素：打断当前动作，强制播放 `click_reaction`。
- 对空地：生成 Click_Effect DOM，2 秒后自动移除。

对外接口：

```javascript
bindClickHandlers(elements) -> void
```

内部纯函数：

```javascript
// 给定点击坐标和元素列表，返回命中元素或 null
hitTest(clickX, clickY, elements) -> element | null
```

实际实现中不需要自己算 hitTest——直接使用 `event.target.closest('.wp-element')` 即可；但为了 PBT 测试，我们仍提供一个纯几何版本。

### 6. Lifecycle（生命周期管理）

职责：
- 监听 `visibilitychange` / `blur` / `focus`。
- 统一暂停/恢复所有调度器与动画。
- 负责 `init()` 的顶层组装。

---

## 数据模型

### CONFIG 对象结构

```javascript
const CONFIG = {
  // 全局帧率，默认 10 fps。当帧未显式指定 duration 时，使用 1000/frameRate ms
  frameRate: 10,

  // 像素放大倍数。元素实际为 32x32，渲染时通过 scale 放大
  pixelScale: 3,

  map: {
    imagePath: '',                // 第一版为空字符串 → 回退到纯色
    backgroundColor: '#2a3a4a',   // 备用纯色
  },

  // 默认等待区间（元素未显式指定时使用）
  defaultMinInterval: 3000,
  defaultMaxInterval: 15000,

  elements: [
    {
      id: 'cat-01',
      type: 'cat',
      name: '小橘',
      x: 120,                     // 初始位置 (CSS px，左上角基准)
      y: 200,
      color: '#e07a3c',           // 主色，供 CSS 变量使用
      minInterval: 3000,
      maxInterval: 12000,
      actions: {
        idle:   { loop: true,  frames: [ /* Frame[] */ ] },
        walk:   { loop: false, frames: [ /* 4 frames */ ] },
        sleep:  { loop: false, frames: [ /* Frame[] */ ] },
        click_reaction: { loop: false, frames: [ /* Frame[] */ ] },
      },
    },
    // ... person, tree 同构
  ],
};
```

### Element 运行期对象

```javascript
{
  id: string,
  type: 'cat' | 'person' | 'tree',
  name: string,
  x: number, y: number,            // 当前坐标（动作中会被 transform 累计修改）
  state: 'idle' | 'animating',
  actions: ActionMap,              // 来自 config
  minInterval: number,
  maxInterval: number,
  dom: HTMLElement,                // 对应 DOM 节点
  _currentHandle: PlaybackHandle | null,
  _scheduleTimer: number | null,   // setTimeout id
}
```

### Action 与 Frame

```javascript
// Action
{
  loop: boolean,
  frames: Frame[],                 // 至少 1 帧
}

// Frame
{
  duration?: number,               // ms，省略则用 1000/frameRate
  // 视觉变化：以下字段以 CSS 自定义属性的形式应用到 DOM
  transform?: string,              // 'translate(2px, 0) scaleX(-1)' 等
  opacity?: number,
  // 可选的元素子部件位置切换（实现「跳一下」「尾巴摆」等）
  parts?: {
    body?:  Partial<CSSProps>,
    head?:  Partial<CSSProps>,
    ears?:  Partial<CSSProps>,
    crown?: Partial<CSSProps>,     // 树冠
    trunk?: Partial<CSSProps>,     // 树干
  },
}
```

### PlaybackHandle（动画引擎内部）

```javascript
{
  element: Element,
  action: Action,
  frameIndex: number,
  timerId: number | null,
  cancelled: boolean,
}
```

### Click_Effect

```javascript
{
  dom: HTMLDivElement,             // className = 'click-effect'
  removeTimerId: number,
}
```

---

## 模块划分与代码骨架

代码模块顺序按需求 10 规定严格排列：

```
<!DOCTYPE html>
<html>
<head>
  <style>
    /* ============================================================
     * [1] 基础样式与 CSS 变量
     * ============================================================ */
    :root { --scale: 3; --cat-color: #e07a3c; ... }
    html, body { ... }

    /* ============================================================
     * [2] 三层容器
     * ============================================================ */
    .map        { ... }
    .element-layer { ... }

    /* ============================================================
     * [3] 元素视觉（每种 type 独立区块）
     * ============================================================ */
    .wp-element { image-rendering: pixelated; will-change: transform; ... }
    .wp-cat     { ... }
    .wp-person  { ... }
    .wp-tree    { ... }
    .click-effect { ... }
  </style>
</head>
<body>
  <div class="map"></div>
  <div class="element-layer"></div>
  <script>
    /* ============================================================
     * [配置区] CONFIG
     * ============================================================ */
    const CONFIG = { ... };

    /* ============================================================
     * [核心动画引擎] Animation_Engine
     * ============================================================ */
    const Animation = (() => { ... })();

    /* ============================================================
     * [随机调度器] Random_Scheduler
     * ============================================================ */
    const Scheduler = (() => { ... })();

    /* ============================================================
     * [元素工厂] ElementFactory
     * ============================================================ */
    const Factory = (() => { ... })();

    /* ============================================================
     * [交互层] Interaction_Layer
     * ============================================================ */
    const Interaction = (() => { ... })();

    /* ============================================================
     * [生命周期 & 初始化] Lifecycle
     * ============================================================ */
    (function init() { ... })();

    /* ============================================================
     * [扩展指南]
     * - 新增元素：在 CONFIG.elements 末尾追加一条，并在 CSS 中
     *   为对应 type 添加 .wp-<type> 视觉样式。
     * - 新增动作：在该元素的 actions 中添加键，value 为 { loop, frames }。
     * ============================================================ */
  </script>
</body>
</html>
```

---

## 关键算法

### 1. 帧调度算法（逐帧播放）

基于链式 `setTimeout`，每帧根据自身 `duration` 设定下一次触发。好处：

- 每帧时长不同也不会累积漂移（每次都从当前时间起算）。
- 可以被 `stopAction` 的 `cancelled` 标志立刻打断。

伪代码：

```javascript
function playAction(element, actionName) {
  const action = element.actions[actionName];
  if (!action) return null;                    // 健壮性：静默忽略
  stopAction(element);                         // 先打断上一个动作
  element.state = 'animating';
  const handle = { element, action, frameIndex: 0, timerId: null, cancelled: false };
  element._currentHandle = handle;

  const tick = () => {
    if (handle.cancelled || !document.body.contains(element.dom)) {
      return;                                  // 健壮性：DOM 被移除则停
    }
    const frame = action.frames[handle.frameIndex];
    applyFrame(element, frame);
    const dur = resolveFrameDuration(frame, CONFIG.frameRate);

    handle.timerId = setTimeout(() => {
      const next = nextFrameIndex(action, handle.frameIndex);
      if (next.ended) {
        element.state = 'idle';
        element._currentHandle = null;
        Scheduler.onActionEnd(element);
      } else {
        handle.frameIndex = next.index;
        tick();
      }
    }, dur);
  };
  tick();
  return handle;
}

function nextFrameIndex(action, currentIndex) {
  const last = action.frames.length - 1;
  if (currentIndex < last) return { index: currentIndex + 1, ended: false };
  if (action.loop)       return { index: 0,                  ended: false };
  return                       { index: last,                ended: true  };
}

function resolveFrameDuration(frame, globalFrameRate) {
  if (typeof frame.duration === 'number' && frame.duration > 0) return frame.duration;
  return Math.round(1000 / globalFrameRate);
}
```

### 2. 随机等待时间抽取

```javascript
function pickInterval(min, max, rng = Math.random) {
  // 不变量：min <= result <= max
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  return Math.floor(lo + rng() * (hi - lo + 1));
}
```

### 3. 随机动作选择（排除 click_reaction）

```javascript
function pickRandomAction(actionMap, rng = Math.random) {
  const names = Object.keys(actionMap).filter(n => n !== 'click_reaction');
  if (names.length === 0) return null;
  return names[Math.floor(rng() * names.length)];
}
```

### 4. 状态机转换

```
           playAction(a)
  idle  ─────────────────► animating
   ▲                          │
   │     action 结束          │
   └──────────────────────────┘
   ▲                          │
   │  stopAction / click      │
   └──────────────────────────┘  (打断后可立刻再次进入 animating)
```

纯函数表达：

```javascript
function nextState(currentState, event) {
  // event ∈ { 'play', 'end', 'interrupt' }
  if (event === 'play')      return 'animating';
  if (event === 'end')       return 'idle';
  if (event === 'interrupt') return 'animating'; // 打断后立即播新动作
  return currentState;
}
```

### 5. 暂停 / 恢复策略

暂停时需要「冻结时间」，有两种可选策略：

- **简单策略（采用）**：暂停时 `clearTimeout` 所有在飞的 timer；恢复时从当前帧重新开始计时该帧剩余时长。误差最多一帧。
- **精确策略（不采用）**：记录每个 timer 的 startTime 与 remaining。对 10fps 低帧率场景过度工程。

实现：

```javascript
let paused = false;

function pauseAll() {
  paused = true;
  // 清掉所有元素的当前动画 timer 和调度器 timer
  for (const el of allElements) {
    if (el._currentHandle?.timerId) clearTimeout(el._currentHandle.timerId);
    if (el._scheduleTimer) clearTimeout(el._scheduleTimer);
    el._scheduleTimer = null;
  }
}

function resumeAll() {
  if (!paused) return;
  paused = false;
  for (const el of allElements) {
    if (el._currentHandle && !el._currentHandle.cancelled) {
      // 从当前帧重新开始
      const frame = el._currentHandle.action.frames[el._currentHandle.frameIndex];
      const dur = resolveFrameDuration(frame, CONFIG.frameRate);
      el._currentHandle.timerId = setTimeout(() => advanceFrame(el._currentHandle), dur);
    } else {
      // 元素在 idle，重新调度
      Scheduler.start(el);
    }
  }
}
```

暂停触发点：

```javascript
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') pauseAll();
  else resumeAll();
});
window.addEventListener('blur',  pauseAll);
window.addEventListener('focus', resumeAll);
```

---

## DOM/CSS 结构设计

### DOM 层级

```
<body>
  <div class="map"></div>                   ← Map_Layer（z-index: 0）
  <div class="element-layer">               ← Element_Layer（z-index: 1）
    <div class="wp-element wp-cat"    id="cat-01">
      <div class="part part-body"></div>
      <div class="part part-head"></div>
      <div class="part part-ears"></div>
    </div>
    <div class="wp-element wp-person" id="person-01">
      <div class="part part-body"></div>
      <div class="part part-head"></div>
    </div>
    <div class="wp-element wp-tree"   id="tree-01">
      <div class="part part-trunk"></div>
      <div class="part part-crown"></div>
    </div>
    <!-- 动态插入的 Click_Effect -->
    <div class="click-effect" style="--x:..;--y:..;"></div>
  </div>
</body>
```

### className 规范

| 类名 | 语义 |
|------|------|
| `.map` | Map_Layer 容器 |
| `.element-layer` | Element_Layer 容器 |
| `.wp-element` | 所有元素的通用 class（负责 32×32 基础尺寸、pixelated、will-change） |
| `.wp-<type>` | 元素具体类型的视觉样式（如 `.wp-cat`） |
| `.part` | 元素的子部件通用 class |
| `.part-<name>` | 具体子部件（body/head/ears/crown/trunk） |
| `.click-effect` | 临时点击特效 |

### CSS 变量

集中在 `:root` 声明，方便调色板统一：

```css
:root {
  --scale: 3;                    /* 像素放大倍数 */
  --bg-color: #2a3a4a;

  /* 调色板（16 色以内） */
  --c-cat-body: #e07a3c;
  --c-cat-ear:  #c05c1c;
  --c-person-body: #3a6fb0;
  --c-person-head: #f0d060;
  --c-tree-trunk:  #6b3e1c;
  --c-tree-crown:  #3e8c4a;
  --c-click-effect: #ffffff;
}

html, body {
  margin: 0; padding: 0;
  width: 100vw; height: 100vh;
  overflow: hidden;
  background: var(--bg-color);
  image-rendering: pixelated;
}

.map {
  position: absolute; inset: 0;
  background-color: var(--bg-color);
  /* 若 imagePath 非空，由 JS 在 init 时设置 background-image */
  image-rendering: pixelated;
  z-index: 0;
}

.element-layer {
  position: absolute; inset: 0;
  z-index: 1;
  pointer-events: none;           /* 只让元素本身接收事件，空地由 window 监听 */
}
```

### 元素通用样式

```css
.wp-element {
  position: absolute;
  width: 32px; height: 32px;
  transform-origin: center bottom;
  transform: translate(var(--x), var(--y)) scale(var(--scale));
  image-rendering: pixelated;
  will-change: transform;
  pointer-events: auto;
}

.wp-element .part {
  position: absolute;
  transform-origin: center bottom;
}
```

### 像素放大策略

- 元素实际 DOM 尺寸为 32×32 CSS px。
- 通过 `transform: scale(var(--scale))` 放大到实际视觉 96×96（scale=3 时）。
- 不使用 `width/height` 改变尺寸（避免重排）。
- `transform-origin: center bottom` 使放大后元素「脚底」固定，便于在地图上定位。

### 占位视觉绘制（纯 CSS）

第一版不使用 sprite sheet，直接用子 `div` + `background-color` 绘制。每个子部件是一个矩形块，通过绝对定位拼出像素形状。

```css
/* 小猫：橙色方块 + 两个耳朵 */
.wp-cat .part-body {
  left: 4px;  top: 12px;  width: 24px; height: 18px;
  background: var(--c-cat-body);
}
.wp-cat .part-ears {
  /* 用 box-shadow 画两个三角形风格的耳朵块 */
  left: 4px; top: 8px; width: 6px; height: 6px;
  background: var(--c-cat-ear);
  box-shadow: 18px 0 0 0 var(--c-cat-ear);
}
.wp-cat .part-head {
  /* 可选：脸颊或眼睛的小点，第一版可省略 */
}

/* 小人：蓝身体 + 黄头 */
.wp-person .part-body {
  left: 10px; top: 14px; width: 12px; height: 16px;
  background: var(--c-person-body);
}
.wp-person .part-head {
  left: 10px; top: 4px;  width: 12px; height: 10px;
  background: var(--c-person-head);
}

/* 树：棕干 + 绿冠 */
.wp-tree .part-trunk {
  left: 14px; top: 20px; width: 4px;  height: 12px;
  background: var(--c-tree-trunk);
}
.wp-tree .part-crown {
  left: 6px;  top: 2px;  width: 20px; height: 20px;
  background: var(--c-tree-crown);
}

/* 点击特效：一个放大淡出的小圆点（方块） */
.click-effect {
  position: absolute;
  left: var(--x); top: var(--y);
  width: 6px; height: 6px;
  background: var(--c-click-effect);
  transform: translate(-50%, -50%) scale(1);
  opacity: 1;
  animation: click-effect-anim 2000ms steps(4, end) forwards;
  image-rendering: pixelated;
  pointer-events: none;
}

@keyframes click-effect-anim {
  0%   { transform: translate(-50%, -50%) scale(1); opacity: 1; }
  100% { transform: translate(-50%, -50%) scale(4); opacity: 0; }
}
```

### 位置更新方式

`.wp-element` 的 `transform` 由 `--x` / `--y` CSS 变量驱动。JS 只需修改这两个变量即可，不碰 `left/top`：

```javascript
function setPosition(el, x, y) {
  el.dom.style.setProperty('--x', x + 'px');
  el.dom.style.setProperty('--y', y + 'px');
}
```

帧内的微小位移（如 walk 的腿部抖动、click_reaction 的跳跃）通过在 frame 数据里指定 `transform` 覆盖整体 transform 值，或通过 `parts.<name>.transform` 修改子部件。

---

## 三种元素的具体视觉与动画设计

以下帧数据为首版占位设计，可在不改引擎的前提下任意替换。坐标均以元素局部 32×32 画布为参考，单位 CSS px。

### 小猫 cat（4 动作）

**idle（循环，2 帧呼吸）**
| 帧 | 持续 | 视觉变化 |
|----|------|---------|
| 1 | 400ms | body translateY(0) |
| 2 | 400ms | body translateY(-1px)（轻微起伏） |

**walk（单次，4 帧，整体向右平移 8px）**
| 帧 | 持续 | 视觉变化 |
|----|------|---------|
| 1 | 100ms | 整体 translate(+2px, 0)，ears translateY(0) |
| 2 | 100ms | 整体 translate(+4px, -1px)，ears translateY(-1px) |
| 3 | 100ms | 整体 translate(+6px, 0) |
| 4 | 100ms | 整体 translate(+8px, -1px) |

**sleep（单次，3 帧）**
| 帧 | 持续 | 视觉变化 |
|----|------|---------|
| 1 | 300ms | body scaleY(0.7) translateY(4px)（趴下） |
| 2 | 1500ms | 维持趴下 + 头微微上下（Z 气泡可选） |
| 3 | 300ms | 恢复原姿势 |

**click_reaction（单次，6 帧：跳 + 跑）**
| 帧 | 持续 | 视觉变化 |
|----|------|---------|
| 1 | 80ms | body translateY(-6px)（起跳） |
| 2 | 80ms | body translateY(-10px)（最高点） |
| 3 | 80ms | body translateY(-4px)（落地前） |
| 4 | 80ms | body translateY(0)（落地） |
| 5 | 100ms | 整体 translate(+6px, 0) |
| 6 | 100ms | 整体 translate(+12px, 0) |

### 小人 person（3 动作）

**idle（循环，2 帧，头轻微摆动）**
- 帧 1：head translateX(0)
- 帧 2：head translateX(1px)

**walk（单次，4 帧）**
- 与 cat.walk 同构，但 body 有 scaleX(1) / scaleX(0.9) 交替模拟步伐。

**click_reaction（单次，6 帧）**
- 与 cat.click_reaction 同构：跳 + 向左跑（与 cat 方向相反，避免雷同）。

### 树 tree（3 动作）

**idle（循环，1 帧）**
- 静止不动。

**sway（单次，4 帧）**
| 帧 | 持续 | 视觉变化 |
|----|------|---------|
| 1 | 250ms | crown rotate(2deg) |
| 2 | 250ms | crown rotate(0deg) |
| 3 | 250ms | crown rotate(-2deg) |
| 4 | 250ms | crown rotate(0deg) |

注：`rotate` 虽然不是纯 translate/opacity，但仍属于 `transform` 范畴，符合需求 8.5 的约束。

**click_reaction（单次，4 帧：整棵树抖动）**
| 帧 | 持续 | 视觉变化 |
|----|------|---------|
| 1 | 50ms | 整体 translateX(+2px) |
| 2 | 50ms | 整体 translateX(-2px) |
| 3 | 50ms | 整体 translateX(+1px) |
| 4 | 50ms | 整体 translateX(0) |

树的 click_reaction 只抖动不跑开（树不能走）。需求 6.3 的「跑开几步」对动物类成立；树作为静态元素在实现上简化为抖动。这是对需求的合理诠释，会在评审时与用户确认。

---

## 扩展机制

### 新增一种元素类型（例如新增「鸟」）

开发者只需动三个地方，完全不碰引擎代码：

1. **CSS**：添加 `.wp-bird` 及其 `.part-*` 视觉样式。
2. **CONFIG.elements**：追加一条 `{ type: 'bird', actions: { idle: {...}, fly: {...}, click_reaction: {...} } }`。
3. **（可选）CSS 变量**：添加 `--c-bird-body` 等颜色变量。

引擎的 `ElementFactory.createElement` 只使用 `cfg.type` 做 className 拼接，不对类型做任何白名单校验，因此新类型自动被接纳。

### 新增一种动作（例如给 cat 加 `stretch`）

1. 在 `CONFIG.elements` 中找到对应元素，在 `actions` 里加 `stretch: { loop: false, frames: [...] }`。
2. Random_Scheduler 自动会把它加入可选集合（除非命名为 `click_reaction`，该名仅用于点击触发）。

### 新增帧内视觉属性（例如 `filter`）

在 `applyFrame` 内的字段映射表中增加一行即可。整个引擎基于数据驱动，帧字段是白名单方式逐一应用。

---

## 性能策略

### 动画开销

- **仅使用 transform / opacity**：两者都走合成层，不触发 layout / paint。
- **`will-change: transform`** 在元素创建时声明，提前让浏览器把元素晋升为合成层。
- **`image-rendering: pixelated`** 由浏览器一次性决定采样算法，无运行时开销。

### 计时器管理

- 每个元素在运行期最多持有两个 `setTimeout`：
  - `_currentHandle.timerId`：当前帧的下一帧定时。
  - `_scheduleTimer`：处于 idle 时的下次动作等待。
- 两者相互独立。任何时刻清理一个不影响另一个。
- 全局元素数 ≤ 10 → 运行期最多 20 个定时器，远低于浏览器负担。
- 不使用 `setInterval`（避免漂移累积）；不使用 `requestAnimationFrame` 驱动每一帧（10 fps 下 rAF 会在每帧之间产生浪费）。

### 失焦暂停

通过 `visibilitychange` + `blur`/`focus` 双监听。Lively Wallpaper 在最小化或全屏应用时会通过这两种机制之一通知页面；我们两种都监听以提高兼容性。

暂停时：所有 timer 被 clear，等于完全零 CPU。恢复时：重新排期。

### 元素数量约束

`CONFIG.elements` 数组长度在初始化时校验，超过 `MAX_ELEMENTS = 10` 时打印一条警告（但仍允许运行，便于调试）。

---

## 可测试性考虑（为 PBT 准备的纯函数切分）

为了让核心逻辑可被属性测试，我们将以下逻辑剥离为纯函数并挂在 `window.__wp_internals__`（仅开发模式）或直接导出供测试文件引入：

| 函数 | 输入 | 输出 | 属性 |
|------|------|------|------|
| `pickInterval(min, max, rng)` | 两数 + 随机源 | 数字 | `min <= out <= max` |
| `pickRandomAction(actionMap, rng)` | 动作映射 + 随机源 | 字符串或 null | 返回值 ∈ keys ∖ {click_reaction}（或 null） |
| `nextFrameIndex(action, idx)` | action + 当前帧号 | `{ index, ended }` | 见 Correctness Properties |
| `resolveFrameDuration(frame, fr)` | frame + 帧率 | 数字 | `> 0` |
| `nextState(state, event)` | 状态 + 事件 | 状态 | 有限状态机完备性 |
| `validateElementConfig(cfg)` | 配置对象 | `{ ok, missing }` | 输入正确时 ok=true，缺字段时 missing 非空 |
| `resolveConfigDefaults(cfg, defaults)` | 元素配置 + 全局默认 | 规范化配置 | 永远返回含全部必需字段的对象 |

所有这些函数没有副作用、不触碰 DOM、不读取时间，因此可被 100+ 次属性测试反复调用。

DOM / 调度器等有副作用部分用**示例测试**（integration-lite）覆盖少量关键路径即可。

---

## 正确性属性（Correctness Properties）

*属性（Property）是在系统所有合法执行过程中都应保持为真的特征或行为——即关于系统应做什么的形式化陈述。属性作为人类可读规范与机器可验证正确性保证之间的桥梁，使我们能够在大规模随机输入上对系统进行自动化验证。*

对本功能进行 PBT 适用性评估的结论是：**核心动画引擎、随机调度器、状态机与配置校验等部分都是纯函数或对纯逻辑有清晰输入/输出契约的函数，非常适合属性测试；DOM 渲染与 CSS 视觉属于示例测试范畴，不纳入 PBT。**

下列 18 条属性覆盖了需求中所有可属性化的验收标准；示例级 / 冒烟级约束将在 Testing Strategy 中用相应测试类型覆盖。

### 属性 1：元素配置校验完备性

*对任意* 元素配置对象 `cfg`：若 `cfg` 包含全部必需字段（`id`、`type`、`actions`），则 `validateElementConfig(cfg).ok === true` 且 `missing` 为空数组；若 `cfg` 缺失任意一个必需字段 `f`，则 `ok === false` 且 `missing` 包含 `f`。

**Validates: Requirements 1.5, 11.1**

### 属性 2：随机等待时间总落在区间内

*对任意* 整数 `min`、`max` 且 `min <= max`，以及任意随机源 `rng` 返回值 `∈ [0,1)`，`pickInterval(min, max, rng)` 返回值 `r` 满足 `min <= r <= max`。

**Validates: Requirements 5.2**

### 属性 3：随机动作选择的正确性

*对任意* 非空动作映射 `actionMap`：`pickRandomAction(actionMap, rng)` 的返回值 `a` 属于 `keys(actionMap) ∖ {'click_reaction'}`；当该集合为空时返回 `null`，不抛异常。

**Validates: Requirements 5.3**

### 属性 4：帧推进规则

*对任意* 至少含一帧的 `action` 与合法当前帧索引 `i`：
- 若 `i` 不是最后一帧，`nextFrameIndex(action, i) === { index: i+1, ended: false }`；
- 若 `i` 是最后一帧且 `action.loop === true`，`nextFrameIndex === { index: 0, ended: false }`；
- 若 `i` 是最后一帧且 `action.loop === false`，`nextFrameIndex === { index: last, ended: true }`。

**Validates: Requirements 4.5, 7.7**

### 属性 5：帧时长解析

*对任意* `frame` 与正整数 `frameRate`：`resolveFrameDuration(frame, frameRate)` 在 `frame.duration` 为正数时返回该值，否则返回 `Math.round(1000 / frameRate)`，且返回值始终 `> 0`。

**Validates: Requirements 4.2, 4.6**

### 属性 6：状态机封闭性

*对任意* `state ∈ {idle, animating}` 与任意 `event` 字符串，`nextState(state, event)` 的返回值始终 `∈ {idle, animating}`。

**Validates: Requirements 3.4**

### 属性 7：元素创建一致性

*对任意* 通过 `validateElementConfig` 的元素配置数组 `cfgs`，调用 `Factory.createElement` 批量创建后：
- 运行期元素数量等于 `cfgs.length`；
- 每个元素对象都包含字段 `id`、`type`、`name`、`x`、`y`、`state`、`actions`、`minInterval`、`maxInterval`；
- 每个元素初始 `state === 'idle'`；
- 每个元素对应 Element_Layer 中一个唯一 DOM 节点。

**Validates: Requirements 1.6, 3.1, 3.2, 3.3, 3.5**

### 属性 8：animating 态下调度器不触发新动作

*对任意* 处于 `animating` 状态的元素，即使其 `_scheduleTimer` 触发，`Animation.playAction` 也不会被调度器重新调用（直到该元素回到 `idle`）。

**Validates: Requirements 3.6, 5.4**

### 属性 9：单次动作播放完成后状态回到 idle

*对任意* `loop: false` 且 `frames` 非空的动作，从元素进入 `animating` 起，按时序播放到最后一帧结束后，`element.state === 'idle'`。

**Validates: Requirements 3.7, 4.4, 7.7**

### 属性 10：元素间状态独立

*对任意* 两个不同元素 `A`、`B`：对 `A` 调用 `playAction` / `stopAction` / 派发点击等任何操作，均不改变 `B.state`、`B._currentHandle`、`B._scheduleTimer` 的值。

**Validates: Requirements 3.8, 5.6**

### 属性 11：动画仅修改 transform 与 opacity

*对任意* `frame`，`applyFrame(element, frame)` 不会写入 DOM 节点的 `style.left`、`style.top`、`style.width`、`style.height`；仅可能写入 `transform`、`opacity`，以及通过 CSS 变量驱动的视觉属性。

**Validates: Requirements 4.8, 8.5, 9.1**

### 属性 12：点击元素触发 click_reaction 且阻止空地效果

*对任意* 元素，向其 DOM 节点派发 `click` 事件后：
- `Animation.playAction` 被以 `'click_reaction'` 作为动作名调用一次；
- `document.querySelectorAll('.click-effect').length` 不因此次点击而增加。

**Validates: Requirements 6.2, 6.7**

### 属性 13：点击空地生成并自动清理 Click_Effect

*对任意* 不命中任何元素的坐标 `(x, y)`，派发点击后：
- Element_Layer 中新增一个 `.click-effect` 节点，其视觉中心位于 `(x, y)`；
- 正好 2000ms 之后该节点被从 DOM 中移除。

**Validates: Requirements 6.4, 6.5**

### 属性 14：不存在的动作被安全忽略

*对任意* 元素 `element` 与任意字符串 `actionName`：若 `actionName` 不是 `element.actions` 的键，则 `playAction(element, actionName)` 返回 `null`、不抛异常、`element.state` 保持为 `'idle'`。

**Validates: Requirements 11.2**

### 属性 15：地图加载失败与回退

*对任意* 合法 CSS 颜色字符串 `bg`：
- 当 `imagePath === ''` 时，`.map` 元素的 background-color 等于 `bg`，且 `background-image` 为 `none`；
- 当 `imagePath` 为非空且加载失败（`new Image()` 触发 `onerror`）时，`.map` 元素的 background-color 等于 `bg`，且 `background-image` 为 `none`；
- 当 `imagePath` 为非空且加载成功时，`.map` 元素的 `background-image` 包含该路径字符串。

**Validates: Requirements 2.3, 2.4, 11.3**

### 属性 16：失焦暂停与聚焦恢复

*对任意* 运行中元素集合 `E`：
- 派发 `window.blur` 或 `document.visibilitychange` 至 `hidden` 后，`E` 中所有元素的 `_currentHandle.timerId` 与 `_scheduleTimer` 均被清除，此后至少 `maxInterval` 毫秒内 `applyFrame` 调用次数为 0；
- 再派发 `window.focus` 或 `visibilitychange` 至 `visible` 后，调度器与动画重新启动，`setTimeout` 在合理时间内被重新调度。

**Validates: Requirements 9.4, 9.5, 9.6**

### 属性 17：DOM 移除后停止帧更新

*对任意* 处于 `animating` 状态的元素，若在第 `k` 帧（`k < frames.length - 1`）时将其 DOM 从 `document.body` 中移除，则此后 `applyFrame` 不再被调用于该元素，且定时器不再产生额外回调。

**Validates: Requirements 11.4**

### 属性 18：引擎对元素 type 无白名单约束

*对任意* 字符串 `type`（包括未在首版中预见的值），只要元素配置其他字段合法，`Factory.createElement` 就能成功创建元素，`Animation.playAction` 能正常播放其 `actions` 中的任意动作，整个过程不抛异常。

**Validates: Requirements 10.6, 10.7**

---

## 错误处理

本节汇总所有异常路径及对应的降级行为。核心原则：**单个元素或单项资源的错误不应导致整个壁纸崩溃**，所有错误路径必须以 `console.warn` 或 `console.error` 记录，且走明确定义的降级分支。

| 场景 | 检测位置 | 处理方式 | 可观测效果 |
|------|---------|---------|-----------|
| `CONFIG` 未定义或非对象 | init 最顶部 | 使用内置默认 `FALLBACK_CONFIG` 并 warn | 壁纸以默认配置运行 |
| `CONFIG.elements` 非数组 | init | 视为空数组，warn | 只有空地图 |
| 元素配置缺 `id`/`type`/`actions` | `validateElementConfig` | 跳过该项，warn 列出缺失字段 | 其他元素正常 |
| 元素 `minInterval > maxInterval` | Factory 规范化 | 交换并 warn | 元素按正常区间运作 |
| 元素 `minInterval/maxInterval` 非正数 | Factory 规范化 | 回退到默认 3000 / 15000 | 使用默认区间 |
| `actions` 为空或不含可触发动作 | Scheduler.start | 不启动调度，warn | 元素静止 |
| 指定的 action 不存在 | `playAction` | 返回 null，保持 idle | 下次调度正常 |
| `action.frames` 为空数组 | `playAction` | 返回 null，warn | 同上 |
| 元素 DOM 在动画中被移除 | `tick` 内 `document.body.contains` 检查 | 清理 timer 与 handle，不再调用 `applyFrame` | 对应元素安静消失 |
| `CONFIG.map.imagePath` 加载失败 | `new Image().onerror` | 清除 `background-image`，使用 `backgroundColor` | 地图显示纯色 |
| 尝试在 paused 状态下调用 playAction | Animation.playAction | 仍更新 state，但 timer 推迟到 resumeAll | 恢复后补播 |
| 未知 `type`（无对应 CSS） | ElementFactory | 仍创建，只是视觉为默认方块 | 元素可见但样式简陋 |

错误处理的测试在 PBT 属性 1、14、15、17 中覆盖正向降级；其余由示例测试覆盖 warn 是否发生与消息格式。

---

## 测试策略

### 测试组合

本功能采用**三层测试策略**：

1. **单元/属性测试（核心逻辑）**：针对纯函数与可隔离的运行期行为，占测试主体。
2. **示例测试（结构/样式/默认值）**：断言 CONFIG 默认值、CSS 类存在、特定结构符合需求。
3. **冒烟测试（交付形态）**：单文件交付、代码组织顺序、注释与 linter 风格等由代码审查或简单断言覆盖。

### 属性测试（PBT）

**适用性评估**：本功能中以下部分适合 PBT：
- 状态机（`nextState`、`nextFrameIndex`）
- 随机抽样（`pickInterval`、`pickRandomAction`）
- 配置校验（`validateElementConfig`）
- 时间行为（帧推进、暂停恢复）
- 降级路径（错误处理分支）

**不适合 PBT 的部分**：
- CSS 视觉样式（占位形态、颜色、`image-rendering: pixelated`）——用示例测试/computed style 断言
- 单文件交付、代码组织顺序、缩进风格——用 linter / 代码审查
- CONFIG 默认值本身（一次性）——用示例测试

**PBT 库选择**：
- 由于最终产物为单文件 HTML（无构建工具），PBT 测试独立存在于 `tests/` 目录下，以 Node.js + `fast-check` 运行。
- 核心纯函数通过将 `CONFIG` / `Animation` / `Scheduler` / `Factory` 暴露在 `window.__wp_internals__`（仅当存在 URL 参数 `?debug=1` 时）或单独 `engine.js` 文件供测试 `require`。实现时会将 IIFE 抽出到独立 `<script>` 或通过 `module.exports` 条件导出，使测试可以直接 import。
- DOM 相关属性测试使用 `jsdom`。

**PBT 配置要求**：
- 每个属性测试最少 100 次迭代（`fc.assert(..., { numRuns: 100 })`）。
- 每个 PBT 测试文件顶部注释标签格式：`Feature: pixel-desktop-wallpaper, Property {N}: {property_text}`。
- 每条设计文档中的 Property 对应唯一一个 PBT 测试（一对一）。

### 示例测试覆盖点

| 需求 | 测试类型 | 检查内容 |
|------|---------|---------|
| 1.2, 5.7, 9.3 | 示例 | CONFIG 默认值 frameRate=10, minInterval=3000, maxInterval=15000 |
| 1.3, 2.1, 2.5 | 示例 | DOM 中存在 `.map` 与 `.element-layer` 且层级正确 |
| 1.7 | 示例 | `CONFIG = {}` 应抛 TypeError（const） |
| 2.7, 8.1 | 示例 | `.map` / `.wp-element` computed style 的 `image-rendering === 'pixelated'` |
| 7.1–7.10 | 示例 | 默认 CONFIG 中存在 cat/person/tree 且动作数量与名称符合 |
| 7.5 | 示例 | `cat.actions.walk.frames.length === 4` |
| 8.3 | 示例 | `.wp-element` 基础尺寸 32×32 |
| 8.4 | 示例 | CSS 变量 `--c-*` 数量 ≤ 16 |
| 8.6 | 示例 | `.wp-element` computed `will-change === 'transform'` |
| 6.3 | 示例 | `cat.actions.click_reaction.frames` 结构符合「跳 + 跑」（前若干帧含 translateY，后若干帧含 translateX） |
| 6.6 | 示例 | `.click-effect` computed style 的 `animation-name` 非空 |

### 冒烟测试 / 代码审查

- 需求 10.1–10.5, 10.8, 10.9：由代码审查 + linter 完成。
- 需求 4.7, 4.9, 8.2, 8.7：代码搜索 + 审查。

### 测试文件组织

```
pixel-desktop-wallpaper/
  wallpaper.html           ← 最终交付产物（单文件）
  engine.js                ← 可选：将核心引擎抽成模块供测试使用
  tests/
    properties.test.js     ← PBT：属性 1–18
    examples.test.js       ← 示例测试
    setup.js               ← jsdom 与 CONFIG 注入
```

若团队偏好更纯粹的单文件交付，可以在构建期通过简单拼接脚本把 `engine.js` 与 `wallpaper.html` 合并。当前设计允许两种形态。

---

## 开放问题

1. **tree 的 click_reaction**：需求 6.3 描述为「先跳一下再跑开几步」，此描述对动物类合理，对树不自然。本设计将树的 click_reaction 诠释为「抖动」。需评审阶段确认该诠释是否被接受；若不接受，可改为：树在被点击后仍保持不动，由 Click_Effect 承载视觉反馈。

2. **walk 动作的方向选择**：首版 walk 设计为固定向右平移。是否需要随机方向（左/右）或根据当前位置避免走出视口？建议作为 P2 改进项。

3. **地图素材**：首版 `imagePath` 为空字符串使用纯色占位，但 CSS 已预留 `image-rendering: pixelated`。未来切换到像素地图时是否需要支持可滚动 / 多瓦片地图？该决策影响 Map_Layer 的 DOM 结构。

4. **Lively Wallpaper 特定事件**：Lively 会注入一些自定义脚本接口（如音量/鼠标透传）。第一版不使用任何 Lively API。若后续需要联动（如听音乐时元素跳舞），需新增事件监听层。
