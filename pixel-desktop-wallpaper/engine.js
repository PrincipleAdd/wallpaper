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

  // 工厂函数负责把具体纯函数挂到 exportsObject 上。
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
  // 纯函数实现区
  //
  // 已实现的纯函数（按挂载顺序）：
  //   - resolveFrameDuration(frame, globalFrameRate)
  //   - nextFrameIndex(action, currentIndex)
  //   - nextState(currentState, event)
  //   - pickInterval(min, max, rng)
  //   - pickRandomAction(actionMap, rng)
  //   - validateElementConfig(cfg)
  //   - resolveConfigDefaults(cfg, defaults)
  //
  // 约束：除 console.warn 外，不得触发 I/O、不得读取时间、不得访问 DOM。
  // ============================================================

  // ---- resolveFrameDuration ----
  /**
   * 解析单帧的实际持续时间（毫秒）。
   *
   * 规则：
   *   1. 当 `frame.duration` 是正数（> 0）时，直接返回该值。
   *   2. 否则回退到全局帧率对应的默认帧时长 `Math.round(1000 / globalFrameRate)`。
   *   3. 若 `globalFrameRate` 非正数（包括 0、负数、NaN、Infinity 等非法值），
   *      最终仍然保证返回一个正数（兜底为 1），避免链式 setTimeout 出现 0 或负值。
   *
   * @param {{ duration?: number }} frame 帧对象，可能省略 duration 字段。
   * @param {number} globalFrameRate 全局帧率（fps），用于计算默认帧时长。
   * @returns {number} 该帧的实际持续毫秒数，严格 > 0。
   */
  const resolveFrameDuration = (frame, globalFrameRate) => {
    if (frame && typeof frame.duration === 'number' && isFinite(frame.duration) && frame.duration > 0) {
      return frame.duration;
    }
    if (typeof globalFrameRate === 'number' && isFinite(globalFrameRate) && globalFrameRate > 0) {
      const computed = Math.round(1000 / globalFrameRate);
      return computed > 0 ? computed : 1;
    }
    return 1;
  };
  exportsObject.resolveFrameDuration = resolveFrameDuration;

  // ---- nextFrameIndex ----
  /**
   * 根据当前帧索引推进到下一帧，返回下一帧索引与是否播放结束的标志。
   *
   * 规则：
   *   1. 调用方需保证 `action.frames.length >= 1`。
   *   2. 若当前帧不是最后一帧：返回 `{ index: currentIndex + 1, ended: false }`。
   *   3. 若当前帧是最后一帧且 `action.loop === true`：循环回到首帧
   *      `{ index: 0, ended: false }`。
   *   4. 若当前帧是最后一帧且 `action.loop !== true`：停留在最后一帧
   *      并标记已结束 `{ index: last, ended: true }`。
   *   5. 若传入的 `currentIndex` 越界（大于等于 last 或为非法值），
   *      统一按「处于最后一帧」处理，以保证健壮性。
   *
   * @param {{ loop?: boolean, frames: any[] }} action 动作对象。
   * @param {number} currentIndex 当前帧索引（0 起）。
   * @returns {{ index: number, ended: boolean }} 下一帧索引及是否结束。
   */
  const nextFrameIndex = (action, currentIndex) => {
    const last = action.frames.length - 1;
    // 越界或非数字 → 按 last 处理
    const idx = (typeof currentIndex === 'number' && currentIndex >= 0 && currentIndex < last)
      ? currentIndex
      : last;
    if (idx < last) {
      return { index: idx + 1, ended: false };
    }
    if (action.loop === true) {
      return { index: 0, ended: false };
    }
    return { index: last, ended: true };
  };
  exportsObject.nextFrameIndex = nextFrameIndex;

  // ---- nextState ----
  /**
   * 状态机转换函数。状态集合固定为 `{ idle, animating }`。
   *
   * 事件到目标状态的映射：
   *   - 'play'      → 'animating'
   *   - 'end'       → 'idle'
   *   - 'interrupt' → 'animating'（打断后立刻播放新动作）
   *   - 其它（未知事件）→ 保持当前状态
   *
   * 健壮性：
   *   - 若 `currentState` 不在 `{ idle, animating }` 中，未知事件下回退为 'idle'。
   *   - 返回值始终属于 `{ idle, animating }`。
   *
   * @param {'idle'|'animating'} currentState 当前状态。
   * @param {'play'|'end'|'interrupt'|string} event 事件名。
   * @returns {'idle'|'animating'} 转换后的状态。
   */
  const nextState = (currentState, event) => {
    if (event === 'play') return 'animating';
    if (event === 'end') return 'idle';
    if (event === 'interrupt') return 'animating';
    // 未知事件：若当前状态合法则保持，否则回退为 idle
    if (currentState === 'idle' || currentState === 'animating') {
      return currentState;
    }
    return 'idle';
  };
  exportsObject.nextState = nextState;

  // ---- pickInterval ----
  /**
   * 在闭区间 `[min, max]` 内均匀抽取一个整数等待时间（毫秒）。
   *
   * 规则：
   *   1. 用 `Math.min/Math.max` 规范化边界，调用方不必保证 min <= max。
   *   2. 使用 `Math.floor(lo + rng() * (hi - lo + 1))` 得到闭区间内整数。
   *   3. 对非法输入（非数字 / NaN / Infinity）按 0 处理，保证函数始终返回有限数。
   *
   * @param {number} min 区间下界。
   * @param {number} max 区间上界。
   * @param {() => number} [rng=Math.random] 可注入的随机源，返回 [0, 1)。
   * @returns {number} 闭区间 [lo, hi] 内的整数。
   */
  const pickInterval = (min, max, rng = Math.random) => {
    const sanitize = (v) => (typeof v === 'number' && isFinite(v)) ? v : 0;
    const a = sanitize(min);
    const b = sanitize(max);
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    return Math.floor(lo + rng() * (hi - lo + 1));
  };
  exportsObject.pickInterval = pickInterval;

  // ---- pickRandomAction ----
  /**
   * 从 `actionMap` 中随机选一个动作名，并排除 `click_reaction`。
   *
   * 规则：
   *   1. 取 `Object.keys(actionMap)` 并过滤掉 `'click_reaction'`。
   *   2. 过滤后为空 → 返回 `null`，不抛异常。
   *   3. 否则按 `names[Math.floor(rng() * names.length)]` 均匀随机返回。
   *   4. 输入非对象（null / undefined / 基本类型）时返回 `null`，不抛异常。
   *
   * 为什么排除 `click_reaction`：该动作只应由用户点击触发，避免随机调度器
   * 自己选到导致「元素突然跳一下跑开」的不合理行为。
   *
   * @param {Object<string, any>} actionMap 动作映射对象。
   * @param {() => number} [rng=Math.random] 可注入随机源。
   * @returns {string|null} 选中的动作名，或 `null`。
   */
  const pickRandomAction = (actionMap, rng = Math.random) => {
    if (!actionMap || typeof actionMap !== 'object') return null;
    const names = Object.keys(actionMap).filter((n) => n !== 'click_reaction');
    if (names.length === 0) return null;
    return names[Math.floor(rng() * names.length)];
  };
  exportsObject.pickRandomAction = pickRandomAction;

  // ---- validateElementConfig ----
  /**
   * 校验单条元素配置是否包含必需字段。
   *
   * 必需字段：
   *   - `id`：非空字符串。
   *   - `type`：非空字符串。
   *   - `actions`：非空对象（非数组、非 null），且至少包含 1 个键。
   *
   * 任何必需字段缺失或为空，都会加入 `missing` 数组。当 `cfg` 本身不是
   * 合法对象（null / undefined / 非对象）时，返回
   * `{ ok: false, missing: ['id', 'type', 'actions'] }`。
   *
   * @param {any} cfg 待校验的元素配置对象。
   * @returns {{ ok: boolean, missing: string[] }} 校验结果。
   */
  const validateElementConfig = (cfg) => {
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) {
      return { ok: false, missing: ['id', 'type', 'actions'] };
    }
    const missing = [];
    if (typeof cfg.id !== 'string' || cfg.id.length === 0) missing.push('id');
    if (typeof cfg.type !== 'string' || cfg.type.length === 0) missing.push('type');
    const actionsOk = cfg.actions
      && typeof cfg.actions === 'object'
      && !Array.isArray(cfg.actions)
      && Object.keys(cfg.actions).length > 0;
    if (!actionsOk) missing.push('actions');
    return { ok: missing.length === 0, missing };
  };
  exportsObject.validateElementConfig = validateElementConfig;

  // ---- resolveConfigDefaults ----
  /**
   * 规范化元素配置的 `minInterval` / `maxInterval` 字段，填充默认值并
   * 处理边界反转。
   *
   * 规则：
   *   1. `minInterval` / `maxInterval` 缺失或非正数时，分别回退到
   *      `defaults.defaultMinInterval` / `defaults.defaultMaxInterval`。
   *   2. 若回退后仍非正数（例如 defaults 也没给合法值），再回退到
   *      最终兜底 3000 / 15000。
   *   3. 若最终 `min > max`，交换两者，并通过 `console.warn` 打印一条
   *      警告（包含元素 id 与交换前后数值）。
   *   4. 返回一个新对象（对 `cfg` 做浅拷贝，再覆盖 min/max 两字段），
   *      不修改入参。
   *   5. `cfg` 非对象时，基于空对象进行兜底处理。
   *
   * @param {Object} cfg 元素配置对象（可能为空/非法）。
   * @param {{ defaultMinInterval?: number, defaultMaxInterval?: number }} [defaults]
   *   全局默认值来源。若未提供，使用 3000 / 15000 作为最终兜底。
   * @returns {Object} 规范化后的新配置对象。
   */
  const resolveConfigDefaults = (cfg, defaults) => {
    const base = (cfg && typeof cfg === 'object' && !Array.isArray(cfg)) ? cfg : {};
    const d = (defaults && typeof defaults === 'object') ? defaults : {};

    const FINAL_MIN = 3000;
    const FINAL_MAX = 15000;

    const isPositiveNumber = (v) => typeof v === 'number' && isFinite(v) && v > 0;

    const pickPositive = (primary, fallback, finalFallback) => {
      if (isPositiveNumber(primary)) return primary;
      if (isPositiveNumber(fallback)) return fallback;
      return finalFallback;
    };

    let min = pickPositive(base.minInterval, d.defaultMinInterval, FINAL_MIN);
    let max = pickPositive(base.maxInterval, d.defaultMaxInterval, FINAL_MAX);

    if (min > max) {
      const originalMin = min;
      const originalMax = max;
      const tmp = min;
      min = max;
      max = tmp;
      // eslint-disable-next-line no-console
      console.warn(
        '[pixel-desktop-wallpaper] 元素 "' + (base.id || '<unknown>') +
        '" 的 minInterval/maxInterval 反转（' + originalMin + ' > ' + originalMax +
        '），已自动交换为 ' + min + ' / ' + max + '。'
      );
    }

    return Object.assign({}, base, {
      minInterval: min,
      maxInterval: max,
    });
  };
  exportsObject.resolveConfigDefaults = resolveConfigDefaults;
});
