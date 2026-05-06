# pixel-desktop-wallpaper

像素风动态桌面壁纸（单文件 HTML），用于 Lively Wallpaper / Wallpaper Engine。

## 目录结构

```
.
├── pixel-desktop-wallpaper/    # 壁纸发布目录（只含壁纸运行时必要文件）
│   └── wallpaper.html          # 入口；导入到 Lively / Wallpaper Engine 时指向它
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

把 `pixel-desktop-wallpaper/` 整个目录交给 Lively Wallpaper 或 Wallpaper Engine
作为「网页」类型壁纸即可运行。宿主只会扫描到 `wallpaper.html`，不会被开发文件
污染。所有可调参数集中在 `wallpaper.html` 中 `<script>` 最上方的 `CONFIG` 对象里。

## 开发

开发相关命令在 `dev/` 目录下运行：

```bash
cd dev
npm install
# 未来：npm test  # 运行 fast-check 属性测试
```

`dev/engine.js` 中的纯函数与 `pixel-desktop-wallpaper/wallpaper.html` 中各
IIFE 里复刻的同名函数内容一致；壁纸运行时不加载 `engine.js`，它只服务于
Node 测试场景。

## 扩展

- 新增一种元素类型 / 新增一种动作的具体步骤，详见 `wallpaper.html` 文件末尾
  的 `[扩展指南]` 注释块。
- Spec 文档（需求、设计、任务、正确性属性）位于 `.kiro/specs/pixel-desktop-wallpaper/`。
