# pixel-desktop-wallpaper

像素风动态桌面壁纸，用于 Lively Wallpaper / Wallpaper Engine。

## 目录结构

```
.
├── pixel-desktop-wallpaper/    # 壁纸发布目录（宿主只会扫描这里）
│   ├── wallpaper.html          # 入口 HTML 骨架
│   ├── styles/
│   │   └── main.css            # 全部样式（:root 变量 / 三层容器 / 元素视觉 / 点击特效）
│   └── modules/
│       ├── config.js           # [配置区] CONFIG（所有可调参数）
│       ├── animation.js        # [核心动画引擎]
│       ├── scheduler.js        # [随机调度器]
│       ├── factory.js          # [元素工厂]
│       ├── interaction.js      # [交互层]
│       └── init.js             # [地图层初始化 + 生命周期 & 初始化]
├── dev/                        # 开发辅助文件（不会被壁纸宿主扫描）
│   ├── engine.js               # 核心纯函数副本，供 Node + fast-check 属性测试使用
│   ├── package.json            # dev 依赖：fast-check, jsdom
│   ├── package-lock.json
│   └── tests/
│       └── setup.js            # jsdom / CONFIG 注入骨架
├── .kiro/                      # Kiro spec 文档（需求 / 设计 / 任务）
└── README.md
```

## 使用（作为壁纸）

把整个 `pixel-desktop-wallpaper/` 目录交给 Lively Wallpaper 或
Wallpaper Engine 作为「网页」类型壁纸，入口指向 `wallpaper.html` 即可运行。
宿主只会扫描到这个目录里的 HTML / CSS / JS，不会被开发文件污染。

所有可调参数集中在 `pixel-desktop-wallpaper/modules/config.js` 的 `CONFIG`
对象里：帧率、地图路径、元素列表、每个元素的动作与动作间隔等。

## 文件加载顺序

`wallpaper.html` 按以下顺序原生加载模块，不使用构建工具：

1. `styles/main.css`
2. `modules/config.js`（定义 `CONFIG`，挂到 `window`）
3. `modules/animation.js`（定义 `Animation`）
4. `modules/scheduler.js`（定义 `Scheduler`）
5. `modules/factory.js`（定义 `Factory`）
6. `modules/interaction.js`（定义 `Interaction`）
7. `modules/init.js`（立即执行 IIFE，调用 `initMap` + `Factory.createElement` × N + `Interaction.bindClickHandlers` + `Scheduler.start`，并绑定 `visibilitychange` / `blur` / `focus`）

各模块以 IIFE 形式定义，并把对外接口挂到 `window` 上，便于后续模块和
测试环境访问。

## 开发

开发命令在 `dev/` 目录下运行：

```bash
cd dev
npm install
# 未来：npm test  # 运行 fast-check 属性测试
```

`dev/engine.js` 中的纯函数与 `pixel-desktop-wallpaper/modules/*.js` 中
的同名函数内容一致，用于 Node + fast-check 的属性测试。壁纸运行时不加载
`engine.js`。

## 扩展

- **新增元素类型**：在 `modules/config.js` 的 `CONFIG.elements` 追加一条配置，
  在 `modules/factory.js` 的 `PARTS_BY_TYPE` 添加该类型的子部件映射（例如
  `bird: ['body', 'wing']`），在 `styles/main.css` 追加对应的 `.wp-<type>`
  视觉样式即可。引擎对具体元素类型零感知。
- **新增动作**：在对应元素的 `actions` 中加一个键，value 为
  `{ loop: false, frames: [{ duration, transform, parts, opacity } ...] }`；
  名为 `click_reaction` 的动作仅由点击触发，不会被随机调度选中。
- Spec 文档（需求、设计、任务、正确性属性）位于 `.kiro/specs/pixel-desktop-wallpaper/`。
