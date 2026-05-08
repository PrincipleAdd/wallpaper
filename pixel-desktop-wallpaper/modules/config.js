/* ============================================================
 * [配置区] CONFIG
 * ============================================================
 * 所有可调整参数集中在此。新增元素、调整节奏、更换地图均
 * 只需修改本对象，无需改动后续任何模块代码。
 * ============================================================ */
const CONFIG = {
  // 全局帧率（fps）。可修改：影响所有未显式指定 duration 的帧时长。
  frameRate: 10,

  // 像素放大倍数。可修改：元素实际 32×32，通过 scale 放大显示。
  pixelScale: 3,

  // 地图层配置。可修改：imagePath 为空时使用 backgroundColor 纯色兜底。
  //
  // 说明：当 CONFIG.timeBackgrounds.enabled === true 时，地图层由时段
  // 背景模块接管；CONFIG.map.imagePath 会被忽略（仅用作 timeBackgrounds
  // 关闭时的静态兜底）。backgroundColor 始终作为最终兜底色。
  map: {
    imagePath: './img/background.png',              // 静态背景图路径（仅在 timeBackgrounds.enabled=false 时生效）
    backgroundColor: '#0b2480', // 备用纯色背景。可修改：任意合法 CSS 颜色。
  },

  // 时段背景图（白天 / 黄昏 / 晚上 / 深夜）。
  //
  // 每 checkIntervalMs 毫秒检查一次当前小时，跨时段时用 CSS opacity
  // 过渡（fadeDurationMs）实现平滑叉淡；图片加载失败自动回退到纯色
  // backgroundColor，不会留下空白。
  //
  // 时段边界（24 小时制，半开区间 [start, end)）：
  //   day      [6, 17)    白天
  //   dusk     [17, 19)   黄昏
  //   night    [19, 23)   晚上
  //   midnight [23, 6)    深夜（跨 0 点）
  //
  // 可修改：enabled 开关、四个时段的边界小时、对应图片路径、
  // 过渡时长与检查间隔。images 里任一路径为空字符串 → 该时段回退到
  // backgroundColor 纯色。
  timeBackgrounds: {
    enabled: true,
    images: {
      day: './img/day.png',
      dusk: './img/dusk.png',
      night: './img/night.png',
      midnight: './img/midnight.png',
    },
    boundaries: {
      dayStart: 6,       // 白天 / 深夜 的分界
      duskStart: 17,     // 白天 / 黄昏 的分界
      nightStart: 19,    // 黄昏 / 晚上 的分界
      midnightStart: 23, // 晚上 / 深夜 的分界
    },
    fadeDurationMs: 2000,       // 跨时段淡入淡出时长
    checkIntervalMs: 5 * 60 * 1000, // 5 分钟检查一次当前时段
  },

  // 默认等待区间（毫秒）。可修改：元素未显式指定 minInterval/maxInterval 时使用。
  defaultMinInterval: 3000,
  defaultMaxInterval: 15000,

  // 鼠标光源遮罩。可修改：enabled 控制开关，其余为视觉参数。
  //   - enabled: 是否启用光源遮罩（false 时完全隐藏 .light-layer，不监听 mousemove，不消耗 rAF）
  //   - innerRadius: 亮洞中心完全透明区域半径（px）
  //   - outerRadius: 从亮洞到完全遮罩的过渡外缘半径（px）
  //   - darkness: 遮罩最暗处的不透明度（0~1，越大越暗）
  light: {
    enabled: false,
    innerRadius: 140,
    outerRadius: 420,
    darkness: 0.2,
  },

  // 元素配置列表。可修改：在此追加/删除元素即可，引擎对具体类型零感知。
  // 每个元素必须含 id / type / name / x / y / color / minInterval / maxInterval / actions 字段；
  // x / y 为百分比数值（如 x:10 表示视口宽度的 10%，y:20 表示视口高度的 20%），
  // 这样无论视口分辨率如何变化，元素始终在背景图的相对位置上。
  // actions 中 idle 为 loop: true，其余动作为 loop: false。
  elements: [
    // 小猫 cat：四个动作（idle 呼吸循环 / walk 向右走 4 帧 / sleep 趴下休息 / click_reaction 跳起后向右跑开）
    {
      id: 'cat-01',
      type: 'cat',
      name: '小橘',
      x: 6,
      y: 18.5,
      color: '#e07a3c',
      minInterval: 3000,
      maxInterval: 12000,
      actions: {
        // 循环 2 帧呼吸：身体上下各 1px 轻微起伏
        idle: {
          loop: true,
          frames: [
            { duration: 400, parts: { body: { transform: 'translateY(0)' } } },
            { duration: 400, parts: { body: { transform: 'translateY(-1px)' } } },
          ],
        },
        // 单次 4 帧向右行走，整体累计平移 +8px，耳朵在第 2/4 帧轻抬
        walk: {
          loop: false,
          frames: [
            { duration: 100, transform: 'translate(2px, 0)',  parts: { ears: { transform: 'translateY(0)' } } },
            { duration: 100, transform: 'translate(4px, -1px)', parts: { ears: { transform: 'translateY(-1px)' } } },
            { duration: 100, transform: 'translate(6px, 0)' },
            { duration: 100, transform: 'translate(8px, -1px)' },
          ],
        },
        // 单次 3 帧：趴下 → 维持 → 恢复
        sleep: {
          loop: false,
          frames: [
            { duration: 300,  parts: { body: { transform: 'scaleY(0.7) translateY(4px)' } } },
            { duration: 1500, parts: { body: { transform: 'scaleY(0.7) translateY(4px)' } } },
            { duration: 300,  parts: { body: { transform: 'translateY(0)' } } },
          ],
        },
        // 单次 6 帧：前 4 帧原地跳起+落下（body translateY），后 2 帧整体向右跑开
        click_reaction: {
          loop: false,
          frames: [
            { duration: 80,  parts: { body: { transform: 'translateY(-6px)'  } } },
            { duration: 80,  parts: { body: { transform: 'translateY(-10px)' } } },
            { duration: 80,  parts: { body: { transform: 'translateY(-4px)'  } } },
            { duration: 80,  parts: { body: { transform: 'translateY(0)'     } } },
            { duration: 100, transform: 'translate(6px, 0)' },
            { duration: 100, transform: 'translate(12px, 0)' },
          ],
        },
      },
    },
    // 小人 person：三个动作（idle 头部轻摆 / walk 向右走 4 帧 body 交替 scaleX / click_reaction 跳起后向左跑开）
    {
      id: 'person-01',
      type: 'person',
      name: '小蓝',
      x: 15,
      y: 20,
      color: '#3a6fb0',
      minInterval: 4000,
      maxInterval: 14000,
      actions: {
        // 循环 2 帧：头部在 0 / +1px 之间轻微左右摆动
        idle: {
          loop: true,
          frames: [
            { duration: 400, parts: { head: { transform: 'translateX(0)' } } },
            { duration: 400, parts: { head: { transform: 'translateX(1px)' } } },
          ],
        },
        // 单次 4 帧向右行走，与 cat.walk 同构（整体 +2/+4/+6/+8px）；body 叠加 scaleX(1) / scaleX(0.9) 模拟步伐
        walk: {
          loop: false,
          frames: [
            { duration: 100, transform: 'translate(2px, 0)',   parts: { body: { transform: 'scaleX(1)' } } },
            { duration: 100, transform: 'translate(4px, -1px)', parts: { body: { transform: 'scaleX(0.9)' } } },
            { duration: 100, transform: 'translate(6px, 0)',   parts: { body: { transform: 'scaleX(1)' } } },
            { duration: 100, transform: 'translate(8px, -1px)', parts: { body: { transform: 'scaleX(0.9)' } } },
          ],
        },
        // 单次 6 帧：前 4 帧原地跳起+落下，后 2 帧整体向左跑开（与 cat 方向相反）
        click_reaction: {
          loop: false,
          frames: [
            { duration: 80,  parts: { body: { transform: 'translateY(-6px)'  } } },
            { duration: 80,  parts: { body: { transform: 'translateY(-10px)' } } },
            { duration: 80,  parts: { body: { transform: 'translateY(-4px)'  } } },
            { duration: 80,  parts: { body: { transform: 'translateY(0)'     } } },
            { duration: 100, transform: 'translate(-6px, 0)' },
            { duration: 100, transform: 'translate(-12px, 0)' },
          ],
        },
      },
    },
    // 树 tree：三个动作（idle 静止 1 帧 / sway 树冠左右摇摆 4 帧 / click_reaction 整棵树抖动 4 帧）
    {
      id: 'tree-01',
      type: 'tree',
      name: '小绿',
      x: 22,
      y: 17,
      color: '#3e8c4a',
      minInterval: 5000,
      maxInterval: 15000,
      actions: {
        // 循环单帧：完全静止
        idle: {
          loop: true,
          frames: [
            { duration: 1000 },
          ],
        },
        // 单次 4 帧：树冠 +2 / 0 / -2 / 0 度往复
        sway: {
          loop: false,
          frames: [
            { duration: 250, parts: { crown: { transform: 'rotate(2deg)'  } } },
            { duration: 250, parts: { crown: { transform: 'rotate(0deg)'  } } },
            { duration: 250, parts: { crown: { transform: 'rotate(-2deg)' } } },
            { duration: 250, parts: { crown: { transform: 'rotate(0deg)'  } } },
          ],
        },
        // 单次 4 帧：整体快速左右抖动（树不跑开）
        click_reaction: {
          loop: false,
          frames: [
            { duration: 50, transform: 'translateX(2px)' },
            { duration: 50, transform: 'translateX(-2px)' },
            { duration: 50, transform: 'translateX(1px)' },
            { duration: 50, transform: 'translateX(0)' },
          ],
        },
      },
    },
  ],
};

// 暴露到 window 以便其它模块（通过闭包之外的 window.CONFIG 访问）和测试使用。
if (typeof window !== 'undefined') {
  window.CONFIG = CONFIG;
}
