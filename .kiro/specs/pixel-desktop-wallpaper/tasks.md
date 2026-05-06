# 实施计划：pixel-desktop-wallpaper

## 概述

本计划将 `design.md` 中描述的像素风动态壁纸拆解为一系列可增量实现的编码任务。实现严格遵循设计文档的代码模块顺序：**[配置区] CONFIG → [核心动画引擎] Animation → [随机调度器] Scheduler → [元素工厂] Factory → [交互层] Interaction → [生命周期 & 初始化]**。

最终交付形态为单文件 HTML。为便于 PBT 测试引入纯函数，开发期将引擎纯函数抽到独立的 `engine.js` 中，并在 `wallpaper.html` 中通过 `<script>` 引用或在最终打包时内联；测试运行于 Node.js + `fast-check` + `jsdom`。

> 约定：标注 `*` 的子任务为可选测试任务，MVP 交付可跳过；无 `*` 标记的任务必须实现。每条任务后面的 `_Requirements: X.Y_` 引用 `requirements.md` 中的具体验收标准编号；属性测试任务另行标注对应的 `Property N` 与验证的需求编号。

## 任务列表

- [x] 1. 搭建项目结构与测试骨架
  - 创建目录 `pixel-desktop-wallpaper/`，内含 `wallpaper.html`、`engine.js`、`tests/` 三个节点
  - 在 `engine.js` 中为后续所有纯函数预留 `module.exports`（Node 环境）与 `window.__wp_internals__`（浏览器环境）的双导出包装
  - 初始化 `tests/` 目录：`package.json`（仅 `fast-check`、`jsdom` 作为 devDependencies）、`tests/setup.js`（jsdom 注入 + CONFIG 加载）
  - 在 `wallpaper.html` 顶部写入文件级功能说明注释（简短描述壁纸用途）
  - _Requirements: 10.1, 10.2, 10.3, 10.8_

- [x] 2. 实现配置区 CONFIG 与默认值
  - [x] 2.1 声明 CONFIG 常量与顶层字段
    - 在 `wallpaper.html` 的 `<script>` 最顶端以 `const CONFIG = { ... }` 声明
    - 顶层字段：`frameRate: 10`、`pixelScale: 3`、`map: { imagePath: '', backgroundColor: '#2a3a4a' }`、`defaultMinInterval: 3000`、`defaultMaxInterval: 15000`、`elements: []`
    - 用注释分隔符标注 `[配置区]` 区块开始
    - _Requirements: 1.1, 1.2, 1.3, 1.7, 2.3, 5.7, 9.3, 10.3_

  - [x] 2.2 填充 cat、person、tree 三个默认元素配置
    - `cat-01`：四个动作 `idle/walk/sleep/click_reaction`，帧数据按 design.md「小猫 cat（4 动作）」章节填写
    - `person-01`：三个动作 `idle/walk/click_reaction`，帧数据按 design.md「小人 person（3 动作）」章节填写
    - `tree-01`：三个动作 `idle/sway/click_reaction`，帧数据按 design.md「树 tree（3 动作）」章节填写
    - 所有元素含 `id/type/name/x/y/color/minInterval/maxInterval/actions` 全部字段
    - `walk` 必须为 4 帧，`idle` 设 `loop: true`，其余动作设 `loop: false`
    - _Requirements: 1.5, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7_

  - [ ]* 2.3 为 CONFIG 默认值编写示例测试
    - 断言 `frameRate === 10`、`defaultMinInterval === 3000`、`defaultMaxInterval === 15000`
    - 断言 `elements` 中至少存在 `type: 'cat'`、`'person'`、`'tree'` 各一条
    - 断言 `cat.actions.walk.frames.length === 4`、`cat.actions.idle.loop === true`、`cat.actions.click_reaction.loop === false`
    - 断言 `click_reaction.frames` 前若干帧含 `translateY`、后若干帧含 `translateX`（跳 + 跑 / 抖结构）
    - _Requirements: 1.2, 5.7, 6.3, 7.1–7.7, 9.3_

- [x] 3. 实现核心纯函数（引擎可测试部分）
  - [x] 3.1 实现 `resolveFrameDuration(frame, globalFrameRate)`
    - `frame.duration` 为正数时原样返回，否则返回 `Math.round(1000 / globalFrameRate)`
    - 始终返回正数
    - _Requirements: 4.2, 4.6_

  - [ ]* 3.2 为 `resolveFrameDuration` 编写属性测试
    - **Property 5: 帧时长解析**
    - **Validates: Requirements 4.2, 4.6**
    - 用 `fast-check` 随机生成 `frame.duration`（含 undefined / 0 / 负数 / 正数）与 `frameRate > 0`，断言返回值始终 `> 0` 且符合约定

  - [x] 3.3 实现 `nextFrameIndex(action, currentIndex)`
    - 非最后一帧：返回 `{ index: currentIndex + 1, ended: false }`
    - 最后一帧且 `loop: true`：返回 `{ index: 0, ended: false }`
    - 最后一帧且 `loop: false`：返回 `{ index: last, ended: true }`
    - _Requirements: 4.3, 4.5, 7.7_

  - [ ]* 3.4 为 `nextFrameIndex` 编写属性测试
    - **Property 4: 帧推进规则**
    - **Validates: Requirements 4.5, 7.7**
    - 随机生成 `frames.length ≥ 1` 与任意合法 `currentIndex`、任意 `loop`，检查三分支全部满足

  - [x] 3.5 实现 `nextState(currentState, event)`
    - 输入状态限定 `idle | animating`，事件 ∈ `{ play, end, interrupt }`
    - `play → animating`、`end → idle`、`interrupt → animating`、未知事件 → 保持原状态
    - _Requirements: 3.4, 3.7_

  - [ ]* 3.6 为 `nextState` 编写属性测试
    - **Property 6: 状态机封闭性**
    - **Validates: Requirements 3.4**
    - 对任意 `state ∈ {idle, animating}` 与任意字符串事件，断言返回值始终 `∈ {idle, animating}`

  - [x] 3.7 实现 `pickInterval(min, max, rng = Math.random)`
    - 用 `Math.min/Math.max` 规范化边界，返回 `[lo, hi]` 闭区间内整数
    - _Requirements: 5.2_

  - [ ]* 3.8 为 `pickInterval` 编写属性测试
    - **Property 2: 随机等待时间总落在区间内**
    - **Validates: Requirements 5.2**
    - 随机整数 `min, max` 与受控 `rng ∈ [0,1)`，断言 `min <= out <= max`

  - [x] 3.9 实现 `pickRandomAction(actionMap, rng = Math.random)`
    - 过滤掉 `click_reaction`；过滤后为空返回 `null`，否则均匀随机返回一个键
    - _Requirements: 5.3_

  - [ ]* 3.10 为 `pickRandomAction` 编写属性测试
    - **Property 3: 随机动作选择的正确性**
    - **Validates: Requirements 5.3**
    - 随机生成 action key 集合（可含/不含 click_reaction、可空），断言返回值属于 `keys ∖ {click_reaction}` 或 `null`，不抛异常

  - [x] 3.11 实现 `validateElementConfig(cfg)`
    - 返回 `{ ok, missing }`；`missing` 列出缺失字段（至少检查 `id`、`type`、`actions`）
    - _Requirements: 1.5, 11.1_

  - [ ]* 3.12 为 `validateElementConfig` 编写属性测试
    - **Property 1: 元素配置校验完备性**
    - **Validates: Requirements 1.5, 11.1**
    - 随机生成包含/缺失必需字段的对象，断言两个方向等价性

  - [x] 3.13 实现 `resolveConfigDefaults(cfg, defaults)`
    - 为 `minInterval/maxInterval` 缺失或非正数填充默认值；若 `min > max` 交换并 warn
    - 返回含全部必需字段的规范化配置
    - _Requirements: 5.7, 11.1_

- [x] 4. 检查点 - 纯函数测试全部通过
  - 运行 `tests/properties.test.js` 中目前已实现的 Property 1–6 相关测试，确保全部通过
  - 确保 `engine.js` 在 Node 与浏览器下都可加载（无 `window` 引用错误）
  - Ensure all tests pass, ask the user if questions arise.

- [x] 5. 实现 DOM/CSS 结构与基础样式
  - [x] 5.1 在 `<head><style>` 中写入基础样式与 CSS 变量
    - 声明 `:root` 变量：`--scale`、`--bg-color`、`--c-cat-body`、`--c-cat-ear`、`--c-person-body`、`--c-person-head`、`--c-tree-trunk`、`--c-tree-crown`、`--c-click-effect`（总量 ≤ 16）
    - `html, body` 样式：`margin/padding: 0`、`width/height: 100vw/100vh`、`overflow: hidden`、`background: var(--bg-color)`、`image-rendering: pixelated`
    - 使用注释分隔符标注 `[1] 基础样式与 CSS 变量`
    - _Requirements: 8.1, 8.2, 8.4, 10.3_

  - [x] 5.2 声明三层容器样式
    - `.map`：`position: absolute; inset: 0; background-color: var(--bg-color); image-rendering: pixelated; z-index: 0`
    - `.element-layer`：`position: absolute; inset: 0; z-index: 1; pointer-events: none`
    - 在 `<body>` 中写入 `<div class="map"></div>` 与 `<div class="element-layer"></div>`
    - _Requirements: 2.1, 2.5, 2.6, 2.7_

  - [x] 5.3 声明元素通用样式 `.wp-element`
    - 尺寸固定 32×32，`position: absolute`、`transform-origin: center bottom`
    - `transform: translate(var(--x), var(--y)) scale(var(--scale))`
    - `image-rendering: pixelated`、`will-change: transform`、`pointer-events: auto`
    - `.part` 子部件公共样式
    - _Requirements: 8.1, 8.3, 8.5, 8.6_

  - [x] 5.4 声明 cat/person/tree 三种元素的占位视觉
    - `.wp-cat .part-body/.part-ears`：橙色方块 + 两个耳朵
    - `.wp-person .part-body/.part-head`：蓝色身体 + 黄色头部
    - `.wp-tree .part-trunk/.part-crown`：棕色树干 + 绿色树冠
    - 全部采用纯色块 + `box-shadow`，不使用渐变/阴影模糊/半透明
    - _Requirements: 7.8, 7.9, 7.10, 8.2_

  - [x] 5.5 声明 `.click-effect` 样式与 `click-effect-anim` keyframes
    - 位置由 `--x/--y` 驱动，`steps(4, end)` 放大淡出动画，2000ms 完成
    - `pointer-events: none`
    - _Requirements: 6.6, 8.7_

  - [ ]* 5.6 编写 CSS 结构与样式的示例测试
    - 使用 jsdom 加载 `wallpaper.html`，断言 `.map` 与 `.element-layer` 存在且层级正确
    - 断言 `computed style` 中 `.wp-element.image-rendering === 'pixelated'` 与 `will-change === 'transform'`
    - 断言根变量数量 ≤ 16
    - _Requirements: 2.1, 2.5, 2.7, 8.1, 8.4, 8.6_

- [x] 6. 实现核心动画引擎 Animation
  - [x] 6.1 实现 `applyFrame(element, frame)`
    - 仅写入 `element.dom.style.transform`、`element.dom.style.opacity`
    - 若 `frame.parts` 存在，将每个子部件的视觉属性通过 CSS 变量或 `style.transform` 写入对应 `.part-<name>` 节点
    - 禁止写入 `left/top/width/height`（通过白名单字段实现）
    - _Requirements: 4.8, 8.5, 9.1_

  - [ ]* 6.2 为 `applyFrame` 编写属性测试
    - **Property 11: 动画仅修改 transform 与 opacity**
    - **Validates: Requirements 4.8, 8.5, 9.1**
    - 随机生成 frame 对象（含/不含 parts），调用后断言 `style.left/top/width/height` 均为空字符串

  - [x] 6.3 实现 `playAction(element, actionName)` 与 `stopAction(element)`
    - 基于链式 `setTimeout` 与 `PlaybackHandle` 的 `cancelled` 标志实现打断
    - `playAction` 前先 `stopAction`；动作不存在或 `frames` 为空时返回 `null` 并 warn
    - 在 `tick` 中 `document.body.contains(element.dom)` 为 false 时停止帧更新
    - 使用 `nextFrameIndex` 推进；`ended = true` 时将 `state = 'idle'`、调用 `Scheduler.onActionEnd(element)`
    - 暴露 `pauseAll/resumeAll`，暂停时 `clearTimeout` 所有 `_currentHandle.timerId`，恢复时按当前帧重启
    - _Requirements: 3.4, 3.6, 3.7, 4.1, 4.3, 4.4, 4.5, 4.7, 9.4, 9.5, 9.6, 11.2, 11.4_

  - [ ]* 6.4 为 `playAction` 编写示例测试：单次动作结束回到 idle
    - **Property 9: 单次动作播放完成后状态回到 idle**
    - **Validates: Requirements 3.7, 4.4, 7.7**
    - 使用 jsdom 与 fake timers 构造一个 3 帧 `loop:false` 动作，快进到末帧之后，断言 `element.state === 'idle'`、`_currentHandle === null`

  - [ ]* 6.5 为 `playAction` 编写属性测试：不存在动作的安全忽略
    - **Property 14: 不存在的动作被安全忽略**
    - **Validates: Requirements 11.2**
    - 随机生成 `actionName` 字符串（过滤掉已有键），断言返回 `null`、不抛异常、`state` 保持 `idle`

  - [ ]* 6.6 为 DOM 被移除时的健壮性编写示例测试
    - **Property 17: DOM 移除后停止帧更新**
    - **Validates: Requirements 11.4**
    - 播放一个多帧动作，在第 k 帧将 DOM 从 body 移除，继续推进 fake timer，断言 `applyFrame` 调用次数不再增长

- [x] 7. 实现随机调度器 Scheduler
  - [x] 7.1 实现 `start/stop/onActionEnd`
    - 仅当 `element.state === 'idle'` 时调度；使用 `pickInterval` 与 `pickRandomAction`
    - 动作结束后重新抽取并调度
    - 每个元素独立 `_scheduleTimer`，互不干扰
    - _Requirements: 3.6, 3.8, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6_

  - [x] 7.2 实现 `pauseAll/resumeAll`
    - 暂停时清除所有 `_scheduleTimer`；恢复时按 idle 元素重新 `start`
    - _Requirements: 9.4, 9.5, 9.6_

  - [ ]* 7.3 为 "animating 态不触发新动作" 编写示例测试
    - **Property 8: animating 态下调度器不触发新动作**
    - **Validates: Requirements 3.6, 5.4**
    - 构造一个正在 animating 的元素，手动触发其 `_scheduleTimer` 回调，断言 `Animation.playAction` 未被再次调用

  - [ ]* 7.4 为元素间状态独立编写属性测试
    - **Property 10: 元素间状态独立**
    - **Validates: Requirements 3.8, 5.6**
    - 随机生成两个元素 A/B，随机对 A 执行 `playAction/stopAction/click`，断言 B 的 `state/_currentHandle/_scheduleTimer` 值前后一致

- [x] 8. 实现元素工厂 Factory
  - [x] 8.1 实现 `createElement(elementConfig)`
    - 调用 `validateElementConfig`；不合法时 `console.warn` 并返回 `null`
    - 调用 `resolveConfigDefaults` 规范化；`min > max` 时交换并 warn
    - 创建 `div.wp-element.wp-<type>` 根节点与 `.part.part-<name>` 子节点，设置 `--x/--y`
    - 附加到 `.element-layer`；初始化运行期对象 `{ state: 'idle', _currentHandle: null, _scheduleTimer: null, ... }`
    - 对未知 `type` 也允许创建，仅视觉为默认方块
    - _Requirements: 1.6, 3.1, 3.2, 3.3, 3.5, 10.6, 10.7, 11.1_

  - [ ]* 8.2 为元素创建一致性编写属性测试
    - **Property 7: 元素创建一致性**
    - **Validates: Requirements 1.6, 3.1, 3.2, 3.3, 3.5**
    - 随机生成合法元素配置数组，批量创建后断言数量一致、字段齐全、初始 state 为 idle、DOM 节点唯一

  - [ ]* 8.3 为引擎对 type 无白名单约束编写属性测试
    - **Property 18: 引擎对元素 type 无白名单约束**
    - **Validates: Requirements 10.6, 10.7**
    - 随机生成任意字符串作为 `type`（含汉字、Unicode、超长串），断言 `createElement` 不抛、`playAction` 对其 actions 正常播放

- [x] 9. 检查点 - 引擎 + 调度器 + 工厂集成
  - 在 `init()` 中组装 Factory → Scheduler 链路，手动给一个元素 `Scheduler.start`，观察其自主运行
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 10. 实现交互层 Interaction
  - [~] 10.1 实现 `hitTest(clickX, clickY, elements)` 纯函数
    - 根据元素 `x/y/width/height` 判断命中；命中优先返回 z-index 最高者
    - 仅用于 PBT；实际监听使用 `event.target.closest('.wp-element')`
    - _Requirements: 6.1, 6.2_

  - [~] 10.2 实现 `bindClickHandlers(elements)`
    - 在 `window` 上绑定 `click` 监听
    - 命中元素：`event.stopPropagation()`，`Animation.playAction(el, 'click_reaction')`（若当前在 animating 则先 stopAction 再强制播放）
    - 未命中：在 `.element-layer` 下插入 `<div class="click-effect" style="--x:..;--y:..;">`，`setTimeout` 2000ms 后移除
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7_

  - [ ]* 10.3 为点击元素触发 click_reaction 且阻止空地效果编写示例测试
    - **Property 12: 点击元素触发 click_reaction 且阻止空地效果**
    - **Validates: Requirements 6.2, 6.7**
    - 使用 jsdom 派发点击到元素 DOM，断言 `Animation.playAction` 被以 `'click_reaction'` 调用一次且 `.click-effect` 数量未增

  - [ ]* 10.4 为点击空地生成并自动清理 Click_Effect 编写示例测试
    - **Property 13: 点击空地生成并自动清理 Click_Effect**
    - **Validates: Requirements 6.4, 6.5**
    - 派发不命中坐标的点击，断言新增一个 `.click-effect`；fake timer 推进 2000ms 后断言被移除

- [ ] 11. 实现地图层加载与降级
  - [~] 11.1 实现 `initMap(mapConfig)`
    - `imagePath` 为空：直接使用 `backgroundColor`，不设 `background-image`
    - `imagePath` 非空：`new Image()` 预加载；`onload` 设置 `.map.style.backgroundImage = url(...)`；`onerror` 清 image 并 warn
    - _Requirements: 2.2, 2.3, 2.4, 11.3_

  - [ ]* 11.2 为地图加载失败与回退编写示例测试
    - **Property 15: 地图加载失败与回退**
    - **Validates: Requirements 2.3, 2.4, 11.3**
    - 三条路径分别覆盖：空字符串 / 加载失败（mock Image onerror）/ 加载成功；断言 `.map` 的 `background-color` 与 `background-image` 符合预期

- [ ] 12. 实现生命周期与初始化
  - [~] 12.1 实现顶层 `init()` IIFE
    - 顺序：`initMap` → 遍历 `CONFIG.elements` 调 `Factory.createElement` → `Interaction.bindClickHandlers` → 对每个合法元素调 `Scheduler.start`
    - 若 `CONFIG` 非对象或 `CONFIG.elements` 非数组，走 `FALLBACK_CONFIG` 并 warn
    - 元素总数超过 `MAX_ELEMENTS = 10` 时 warn 但仍继续
    - _Requirements: 9.2, 10.2, 11.1_

  - [~] 12.2 绑定失焦/聚焦事件
    - `document.addEventListener('visibilitychange', ...)`：`hidden` 时 `Animation.pauseAll()` + `Scheduler.pauseAll()`；`visible` 时对应 `resumeAll`
    - `window.addEventListener('blur', pauseAll)` 与 `'focus', resumeAll`
    - _Requirements: 9.4, 9.5, 9.6_

  - [ ]* 12.3 为失焦暂停与聚焦恢复编写示例测试
    - **Property 16: 失焦暂停与聚焦恢复**
    - **Validates: Requirements 9.4, 9.5, 9.6**
    - 派发 `blur` / `visibilitychange=hidden`：断言所有 timer 被清、`applyFrame` 调用次数在 `maxInterval` 内为 0
    - 再派发 `focus` / `visibilitychange=visible`：断言调度器重新产生 `setTimeout`

- [ ] 13. 完成单文件交付形态与扩展注释
  - [~] 13.1 合并 `engine.js` 为单文件 HTML
    - 将 `engine.js` 内容内联到 `wallpaper.html` 的 `<script>` 中（仍按配置区 → 引擎 → 调度器 → 工厂 → 交互 → 生命周期顺序排布）
    - 每个主要模块之间插入注释分隔符（`/* ======================== [模块名] ======================== */`）
    - 使用统一 2 空格缩进，ES6+ 语法（`const/let`、箭头函数、模板字符串）
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5_

  - [~] 13.2 添加文件头与文件尾注释
    - 文件顶部注释：简短功能说明与使用指南（如何投放到 Lively / Wallpaper Engine）
    - 文件底部 `[扩展指南]` 注释：分别说明「新增一种元素类型」与「新增一种动作」的步骤（对应 design.md「扩展机制」章节）
    - _Requirements: 10.8, 10.9_

- [~] 14. 最终检查点 - 交付前全量验证
  - 运行 `tests/properties.test.js` 与 `tests/examples.test.js`，确保所有未标注 `*` 跳过的测试全部通过
  - 在 jsdom 中用默认 CONFIG 启动一次 `init()`，用 fake timer 前进 60 秒，断言：三个元素均至少播放过一次非 click_reaction 动作；派发一次元素点击与一次空地点击均正常
  - 确认 `wallpaper.html` 是唯一交付产物（`engine.js` 已内联或可删），无第三方依赖、无外部资源
  - Ensure all tests pass, ask the user if questions arise.

## 备注

- 带 `*` 标记的子任务为可选测试任务，MVP 交付时可以跳过；完整质量标准要求全部实现。
- 每个任务均引用 `requirements.md` 中具体子条款编号，保证可追溯性。
- 属性测试（Property 1–18）与设计文档中的 Correctness Properties 一一对应，且尽量就近挂在相关实现任务之后，便于在实现出错时立即发现。
- 检查点任务（任务 4、9、14）用于在关键里程碑停下与用户对齐。
- 实现阶段严格遵循「不修改 `left/top/width/height`、仅用 `transform`/`opacity` + CSS 变量驱动动画」这一约束，以满足性能与像素风约束。
