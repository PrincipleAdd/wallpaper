# 需求文档

## 简介

本功能是一个用于 Lively Wallpaper / Wallpaper Engine 的像素风 HTML 动态壁纸。它构建一个微型桌面世界，使用一张静态像素风地图作为背景，在其上放置若干会动的小元素（如小猫、小人、树等）。壁纸采用复古治愈风格，低存在感、慢节奏，不干扰用户日常工作。

技术实现上严格遵循三层架构：地图层（CSS 背景图）、元素层（DOM + CSS）、交互层（JS 事件监听）。代码使用纯原生 HTML + CSS + JavaScript 实现，不引入任何第三方库或框架，目标浏览器为现代 Chromium 内核。

本需求文档聚焦第一版（P0 + P1）的完整功能范围，输出产物为一个单文件 HTML 应用。

## 术语表

- **Wallpaper_App**：整个壁纸应用本身，作为宿主程序加载单文件 HTML 后运行的最外层系统。
- **Config_Module**：位于代码最开头的 `CONFIG` 对象，集中存储所有可配置参数（全局帧率、地图路径、元素配置列表等）。
- **Map_Layer**：地图层，使用 CSS 背景实现的静态地图背景，位于所有元素之下。
- **Element_Layer**：元素层，承载所有独立 DOM 元素（小猫、小人、树、临时特效等）的容器层。
- **Interaction_Layer**：交互层，负责监听并分发点击事件的逻辑模块。
- **Element**：元素层中的单个 DOM 节点，具有 id、type、name、x/y 坐标、状态和行为配置等基础属性。
- **Element_Type**：元素类型，第一版包含 `cat`（小猫）、`person`（小人）、`tree`（树）三类。
- **Action**：动作，指元素可以播放的一组帧动画，如 `idle`、`walk`、`sleep`、`sway`、`click_reaction` 等。
- **Frame**：单帧，包含 `duration`（持续时间）和一组 CSS 属性（如 `background-position`、`transform`）。
- **Action_Library**：动作库，每个元素配置中定义的所有可用动作的集合。
- **Animation_Engine**：自定义逐帧动画引擎，负责按帧率播放动作中的每一帧。
- **Frame_Rate**：全局帧率，由 `CONFIG` 指定，默认 10fps。
- **Element_State**：元素状态机的当前状态，取值为 `idle` 或 `animating`。
- **Random_Scheduler**：随机动作触发器，为每个元素独立计时，在 `min/max` 间隔内随机选择并触发动作。
- **Click_Effect**：点击地图空地时生成的临时小特效，固定 2 秒后自动消失。
- **Pixel_Style**：像素风格约束，包括硬边、无抗锯齿、无渐变、无模糊、`steps(1)` 跳变。

## 需求

### 需求 1：集中配置系统

**用户故事：** 作为开发者，我希望所有可调整参数集中在代码最开头的 CONFIG 对象中，以便日后新增元素或调整参数时无需改动核心引擎代码。

#### 验收标准

1. THE Config_Module SHALL 位于代码最开头，作为名为 `CONFIG` 的常量对象存在。
2. THE Config_Module SHALL 包含全局帧率字段 `frameRate`，默认值为 10。
3. THE Config_Module SHALL 包含地图配置字段 `map`，内含 `imagePath`（地图图片路径，第一版可为空字符串）和 `backgroundColor`（备用纯色背景）。
4. THE Config_Module SHALL 包含元素配置列表字段 `elements`，类型为数组，每项描述一个元素的完整配置。
5. THE Config_Module SHALL 为每个元素配置项提供以下字段：`id`、`type`、`name`、`x`、`y`、`minInterval`、`maxInterval`、`actions`、`color`。
6. WHEN 开发者在 `CONFIG.elements` 中新增一项元素配置，THE Wallpaper_App SHALL 在下次页面加载时自动创建并渲染该元素，无需修改引擎代码。
7. THE Config_Module SHALL 使用 `const` 声明，确保引用不可被重新赋值。

### 需求 2：三层架构与地图层

**用户故事：** 作为开发者，我希望壁纸严格分为地图层、元素层、交互层三层结构，以便职责清晰、易于维护。

#### 验收标准

1. THE Wallpaper_App SHALL 包含三层结构：Map_Layer、Element_Layer、Interaction_Layer。
2. THE Map_Layer SHALL 使用 CSS 背景（`background-image` 或 `background-color`）渲染，默认静止不动。
3. WHEN `CONFIG.map.imagePath` 为空字符串，THE Map_Layer SHALL 使用 `CONFIG.map.backgroundColor` 指定的纯色作为背景。
4. WHEN `CONFIG.map.imagePath` 为非空字符串，THE Map_Layer SHALL 将其作为背景图加载并覆盖整个视口。
5. THE Element_Layer SHALL 覆盖在 Map_Layer 之上，作为所有元素 DOM 节点的父容器。
6. THE Interaction_Layer SHALL 通过 JS 事件监听器的形式存在，不引入额外 DOM 节点。
7. THE Map_Layer SHALL 使用 `image-rendering: pixelated` 保持像素硬边风格。

### 需求 3：可插拔元素系统

**用户故事：** 作为开发者，我希望每个元素是独立的对象，拥有独立的 DOM 节点、状态和行为配置，以便单独控制且互不干扰。

#### 验收标准

1. WHEN 页面初始化完成，THE Wallpaper_App SHALL 为 `CONFIG.elements` 中的每一项创建一个独立 Element 实例。
2. THE Element SHALL 拥有以下基础属性：`id`、`type`、`name`、`x`、`y`、`state`、`actions`、`minInterval`、`maxInterval`。
3. THE Element SHALL 对应一个独立的 DOM 节点，挂载在 Element_Layer 下。
4. THE Element_State SHALL 仅取 `idle` 或 `animating` 两种值之一。
5. WHEN Element 被创建，THE Element_State SHALL 初始化为 `idle`。
6. WHILE Element_State 为 `animating`，THE Random_Scheduler SHALL 不对该 Element 触发新动作。
7. WHEN 某个 Element 的动画播放结束，THE Element_State SHALL 回到 `idle`。
8. THE Wallpaper_App SHALL 使每个 Element 的状态和动画独立计算，一个元素的状态变化不影响其他元素。

### 需求 4：自定义逐帧动画引擎

**用户故事：** 作为开发者，我希望有一个统一的逐帧动画引擎，能按全局帧率播放动作帧序列，以便动画风格统一、行为可预测。

#### 验收标准

1. THE Animation_Engine SHALL 接受 `Element`、`Action` 名称作为输入，并按顺序播放该 Action 的所有 Frame。
2. THE Animation_Engine SHALL 按每个 Frame 指定的 `duration` 控制该帧的显示时长。
3. THE Animation_Engine SHALL 支持循环播放（`loop: true`）和单次播放（`loop: false`）两种模式。
4. WHEN 一个单次播放的 Action 播放完最后一帧，THE Animation_Engine SHALL 将对应 Element 的 Element_State 设置为 `idle`。
5. WHEN 一个循环播放的 Action 播放完最后一帧，THE Animation_Engine SHALL 从第一帧继续播放，直到被外部主动打断。
6. THE Animation_Engine SHALL 使用 `CONFIG.frameRate` 作为全局帧率的默认值，当 Frame 未显式指定 `duration` 时使用 `1000 / frameRate` 毫秒作为默认持续时间。
7. THE Animation_Engine SHALL 通过 `requestAnimationFrame` 或定时器驱动帧切换。
8. THE Frame SHALL 通过设置 CSS 属性（如 `background-position`、`transform`）来改变外观，不修改 `left`、`top`。
9. WHERE 需要逐帧精灵切换，THE Animation_Engine SHALL 使用 `steps(1)` 风格的跳变切换，不使用平滑过渡。

### 需求 5：随机动作触发机制

**用户故事：** 作为用户，我希望每个元素在待机期间会随机触发动作，不同元素互不同步，以便桌面世界看起来自然生动。

#### 验收标准

1. THE Random_Scheduler SHALL 为每个 Element 独立维护一个计时器。
2. WHILE Element_State 为 `idle`，THE Random_Scheduler SHALL 在 `[minInterval, maxInterval]` 范围内随机取一个等待时间，单位为毫秒。
3. WHEN Random_Scheduler 为某个 Element 选定的等待时间到达，THE Random_Scheduler SHALL 从该 Element 的 Action_Library 中随机选择一个可触发动作并交给 Animation_Engine 播放。
4. WHILE Element_State 为 `animating`，THE Random_Scheduler SHALL 不为该 Element 触发新动作。
5. WHEN 某个 Element 的动作播放结束并回到 `idle`，THE Random_Scheduler SHALL 重新为该 Element 抽取一个随机等待时间并开始计时。
6. THE Random_Scheduler SHALL 使各元素的计时相互独立，互不影响。
7. THE Config_Module SHALL 对 `minInterval` 和 `maxInterval` 使用默认值 3000 毫秒和 15000 毫秒（3-15 秒）。

### 需求 6：点击交互系统

**用户故事：** 作为用户，我希望点击元素能触发特殊反应，点击空地能出现临时小特效，以便壁纸具有轻度互动感。

#### 验收标准

1. THE Interaction_Layer SHALL 监听视口范围内的点击事件。
2. WHEN 用户点击某个 Element 对应的 DOM 节点，THE Interaction_Layer SHALL 中断该 Element 当前播放的动作并触发该 Element 的 `click_reaction` 动作。
3. THE `click_reaction` 动作 SHALL 表现为：先跳一下，然后沿某一方向跑开几步。
4. WHEN 用户点击地图空地（非任何 Element），THE Interaction_Layer SHALL 在点击坐标位置生成一个 Click_Effect 节点。
5. WHEN Click_Effect 被生成 2000 毫秒后，THE Wallpaper_App SHALL 将该 Click_Effect 从 DOM 中移除。
6. WHILE Click_Effect 存在，THE Click_Effect SHALL 播放一段视觉特效动画（如闪烁或放大淡出）。
7. WHEN 用户点击 Element 时，THE Interaction_Layer SHALL 阻止该事件继续冒泡触发 Click_Effect。

### 需求 7：第一版元素与动作集

**用户故事：** 作为用户，我希望第一版能看到小猫、小人、树三种元素以及它们的基础动画，以便获得完整的体验。

#### 验收标准

1. THE Config_Module SHALL 在默认配置中包含至少一个 `cat` 元素、一个 `person` 元素和一个 `tree` 元素。
2. THE `cat` 元素 SHALL 拥有 `idle`、`walk`、`sleep`、`click_reaction` 四个动作。
3. THE `person` 元素 SHALL 拥有 `idle`、`walk`、`click_reaction` 三个动作。
4. THE `tree` 元素 SHALL 拥有 `idle`、`sway`、`click_reaction` 三个动作。
5. THE `walk` 动作 SHALL 使用 4 帧动画实现。
6. THE `idle` 动作 SHALL 为循环播放模式。
7. THE `walk`、`sleep`、`sway`、`click_reaction` 动作 SHALL 为单次播放模式，播放完成后 Element_State 回到 `idle`。
8. WHERE 第一版使用占位视觉，THE `cat` 元素 SHALL 呈现为橙色方块加两个耳朵的像素形态。
9. WHERE 第一版使用占位视觉，THE `person` 元素 SHALL 呈现为蓝色身体加黄色头部的像素形态。
10. WHERE 第一版使用占位视觉，THE `tree` 元素 SHALL 呈现为棕色树干加绿色树冠的像素形态。

### 需求 8：像素风格与动画规范

**用户故事：** 作为用户，我希望所有视觉元素保持统一的硬边像素风格，动画流畅且不破坏像素感。

#### 验收标准

1. THE Wallpaper_App SHALL 对所有元素和地图应用 `image-rendering: pixelated` 样式。
2. THE Wallpaper_App SHALL 不对任何元素使用 CSS 渐变、阴影模糊或半透明羽化效果。
3. THE Element SHALL 采用 32×32 像素的基础尺寸，并通过 CSS `transform: scale()` 进行放大显示以保持颗粒感。
4. THE Wallpaper_App SHALL 将调色板控制在 16 色以内，所有颜色在 `CONFIG` 中集中声明或通过 CSS 变量声明。
5. THE Animation_Engine SHALL 仅使用 `transform` 和 `opacity` 属性执行位移与可见性变化，不使用 `left`、`top`、`width`、`height`。
6. THE Element SHALL 在创建时设置 `will-change: transform` 以提前通知浏览器。
7. WHERE 使用 CSS 过渡，THE Wallpaper_App SHALL 使用 `steps(1)` 时间函数，不使用平滑插值。

### 需求 9：性能与资源优化

**用户故事：** 作为用户，我希望壁纸对性能影响极低，在不使用时自动暂停，以免影响正常工作。

#### 验收标准

1. THE Wallpaper_App SHALL 仅通过 `transform` 和 `opacity` 驱动动画，避免触发浏览器重排重绘。
2. THE Config_Module SHALL 默认配置元素数量不超过 10 个。
3. THE Config_Module SHALL 默认使每个元素的 `minInterval` 不低于 3000 毫秒、`maxInterval` 不高于 15000 毫秒。
4. WHEN 页面失去焦点（`blur` 事件或 `document.visibilityState` 变为 `hidden`），THE Wallpaper_App SHALL 暂停所有 Animation_Engine 与 Random_Scheduler 的计时。
5. WHEN 页面重新获得焦点（`focus` 事件或 `document.visibilityState` 变为 `visible`），THE Wallpaper_App SHALL 恢复所有 Animation_Engine 与 Random_Scheduler 的计时。
6. WHILE 页面处于暂停状态，THE Wallpaper_App SHALL 不消耗 CPU 用于动画帧更新。

### 需求 10：代码结构与扩展性

**用户故事：** 作为开发者，我希望代码结构清晰，新增元素或动作只需少量改动，以便长期维护与扩展。

#### 验收标准

1. THE Wallpaper_App SHALL 以单文件 HTML 形式交付，所有 CSS 与 JavaScript 内嵌在同一个 `.html` 文件中。
2. THE Wallpaper_App SHALL 按以下顺序组织代码：配置区、核心动画引擎、元素定义、交互逻辑、初始化。
3. THE Wallpaper_App SHALL 在每个主要模块之间使用注释分隔符明确区分。
4. THE Wallpaper_App SHALL 使用 ES6+ 语法，包括 `const`、`let`、箭头函数、模板字符串。
5. THE Wallpaper_App SHALL 使用统一的 2 空格缩进。
6. THE Wallpaper_App SHALL 使核心引擎代码不依赖任何具体元素类型，所有元素相关信息通过 `CONFIG` 传入。
7. WHEN 开发者新增一种元素类型，THE Wallpaper_App SHALL 仅要求开发者：在 `CONFIG.elements` 中添加配置、在 CSS 中添加该类型的视觉样式、在动画帧数据中定义对应动作，无需修改核心引擎代码。
8. THE Wallpaper_App SHALL 在代码开头包含简短的功能说明与使用指南注释。
9. THE Wallpaper_App SHALL 在代码末尾包含扩展指南注释，说明如何新增元素和新增动作。

### 需求 11：错误处理与健壮性

**用户故事：** 作为用户，我希望即使某个元素配置出错，壁纸整体也能继续运行，不会整个崩溃。

#### 验收标准

1. IF `CONFIG.elements` 中某项配置缺少必要字段（`id`、`type`、`actions`），THEN THE Wallpaper_App SHALL 跳过该项并在控制台输出一条警告信息。
2. IF 某个 Element 被触发播放的 Action 不存在于其 Action_Library 中，THEN THE Animation_Engine SHALL 忽略该次触发并将 Element_State 保持为 `idle`。
3. IF 地图图片 `CONFIG.map.imagePath` 加载失败，THEN THE Map_Layer SHALL 回退为 `CONFIG.map.backgroundColor` 指定的纯色背景。
4. IF 某个 Element 的 DOM 节点在动画过程中被移除，THEN THE Animation_Engine SHALL 停止对该 Element 的帧更新，避免抛出异常。
