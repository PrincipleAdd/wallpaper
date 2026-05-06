/**
 * engine.js — pixel-desktop-wallpaper 引擎纯函数骨架
 *
 * 该文件用于开发期剥离可测试的纯函数，便于 Node + fast-check 进行属性测试。
 * 所有纯函数（resolveFrameDuration / nextFrameIndex / nextState / pickInterval /
 * pickRandomAction / validateElementConfig / resolveConfigDefaults 等）都会在
 * 后续任务中陆续挂载到下方统一的 exports 对象上。
 *
 * 双导出机制：
 *   - Node.js 环境（测试运行时）：通过 module.exports 暴露给测试文件。
 *   - 浏览器环境（壁纸运行时）：挂到 window.__wp_internals__，供最终单文件
 *     HTML 在调试期访问，也便于在 jsdom 中加载 wallpaper.html 后读取纯函数。
 *
 * 注意：本文件不应包含任何 DOM 读写、定时器、随机源副作用等非纯逻辑，
 * 这些都留在 wallpaper.html 的 <script> 中（Animation / Scheduler / Factory /
 * Interaction / Lifecycle 等模块）。
 */

(function (root, factory) {
  'use strict';

  // 纯函数容器。后续任务向其追加实现。
  const exportsObject = {};

  // 工厂函数负责把具体纯函数挂到 exportsObject 上。目前是空实现，
  // 占位保留给后续任务（任务 3 起）填充。
  factory(exportsObject);

  if (typeof module === 'object' && module && typeof module.exports === 'object') {
    // Node.js / CommonJS
    module.exports = exportsObject;
  } else if (root) {
    // 浏览器：挂到 window.__wp_internals__
    root.__wp_internals__ = exportsObject;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function (exportsObject) {
  'use strict';

  // ============================================================
  // [占位] 纯函数实现区
  // 后续任务将按以下顺序向 exportsObject 追加：
  //   - resolveFrameDuration(frame, globalFrameRate)
  //   - nextFrameIndex(action, currentIndex)
  //   - nextState(currentState, event)
  //   - pickInterval(min, max, rng)
  //   - pickRandomAction(actionMap, rng)
  //   - validateElementConfig(cfg)
  //   - resolveConfigDefaults(cfg, defaults)
  //   - hitTest(clickX, clickY, elements)
  // ============================================================
});
