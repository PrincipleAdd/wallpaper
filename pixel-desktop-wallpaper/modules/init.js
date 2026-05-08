/* ============================================================
 * [地图层初始化 + 生命周期 & 初始化] init
 * ============================================================
 * 本模块作为文件加载顺序中的最后一块，负责：
 *   1) CONFIG 健壮性检查（非对象或 elements 非数组 → 走
 *      FALLBACK_CONFIG，并 warn）；
 *   2) initMap(CONFIG.map) 设置地图层背景（纯色兜底 + 可选图
 *      片异步加载）；
 *   3) 遍历 CONFIG.elements，对每条调用 Factory.createElement；
 *   4) Interaction.bindClickHandlers 绑定点击分流；
 *   5) Scheduler.start 启动每个元素的随机调度。
 *
 * 失焦/聚焦：document 的 'visibilitychange' 与 window 的
 * 'blur'/'focus' 各负担一半兼容性（Lively / Wallpaper Engine
 * 在不同宿主下可能只触发其中一组）。
 * ============================================================ */

/**
 * 根据 CONFIG.map 设置 .map 元素背景：
 *   - imagePath 为空或非字符串：仅 backgroundColor；
 *   - imagePath 非空：new Image() 异步预加载，成功则设
 *     background-image，失败则保持纯色并 warn。
 *
 * 注：当 CONFIG.timeBackgrounds.enabled === true 时，地图背景
 * 图由 TimeBackground 模块接管，本函数只负责写 backgroundColor
 * 兜底，不再加载 imagePath。
 */
const initMap = (mapConfig, timeBgEnabled) => {
  const FALLBACK_BG = '#2a3a4a';
  const cfg = (mapConfig && typeof mapConfig === 'object') ? mapConfig : {};

  if (typeof document === 'undefined') return;
  const mapEl = document.querySelector('.map');
  if (!mapEl) return;

  const bg = (typeof cfg.backgroundColor === 'string' && cfg.backgroundColor.length > 0)
    ? cfg.backgroundColor
    : FALLBACK_BG;
  mapEl.style.backgroundColor = bg;

  // 时段背景接管时跳过 imagePath（否则会和 .map-layer 叠在底下打架）
  if (timeBgEnabled) return;

  const imagePath = cfg.imagePath;
  if (typeof imagePath !== 'string' || imagePath.length === 0) {
    return;
  }

  const encodedPath = encodeURI(imagePath);
  const img = new Image();
  img.onload = () => {
    mapEl.style.backgroundImage = "url('" + encodedPath + "')";
    mapEl.style.backgroundSize = 'cover';
    mapEl.style.backgroundRepeat = 'no-repeat';
    mapEl.style.backgroundPosition = 'center';
  };
  img.onerror = () => {
    console.warn(
      '[pixel-desktop-wallpaper] initMap: 地图图片加载失败（imagePath="' +
      imagePath + '"），已回退到纯色 ' + bg + '。'
    );
  };
  img.src = encodedPath;
};

if (typeof window !== 'undefined') {
  window.initMap = initMap;
}

(function init() {
  'use strict';

  const FALLBACK_CONFIG = {
    frameRate: 10,
    pixelScale: 3,
    map: { imagePath: '', backgroundColor: '#2a3a4a' },
    defaultMinInterval: 3000,
    defaultMaxInterval: 15000,
    elements: [],
  };

  const MAX_ELEMENTS = 10;

  let effectiveConfig = (typeof CONFIG === 'object' && CONFIG !== null) ? CONFIG : null;
  if (!effectiveConfig || !Array.isArray(effectiveConfig.elements)) {
    console.warn(
      '[pixel-desktop-wallpaper] init: CONFIG 不存在或 CONFIG.elements 非数组，' +
      '已回退到内置 FALLBACK_CONFIG（空元素列表）。'
    );
    effectiveConfig = FALLBACK_CONFIG;
    if (typeof window !== 'undefined') {
      window.CONFIG = effectiveConfig;
    }
  }

  console.log('[pixel-desktop-wallpaper] init 开始：准备创建元素与启动调度。');

  try {
    const tbCfg = effectiveConfig && effectiveConfig.timeBackgrounds;
    const tbEnabled = !!(tbCfg && tbCfg.enabled !== false);
    initMap(effectiveConfig.map, tbEnabled);
    if (tbEnabled && typeof window !== 'undefined'
        && window.TimeBackground && typeof window.TimeBackground.start === 'function') {
      window.TimeBackground.start(tbCfg);
    }
  } catch (err) {
    console.warn(
      '[pixel-desktop-wallpaper] init: 地图/时段背景初始化异常，已忽略：' +
      (err && err.message)
    );
  }

  const runtimeElements = [];
  const cfgList = Array.isArray(effectiveConfig.elements) ? effectiveConfig.elements : [];
  for (let i = 0; i < cfgList.length; i += 1) {
    const el = Factory.createElement(cfgList[i]);
    if (el) runtimeElements.push(el);
  }

  if (runtimeElements.length > MAX_ELEMENTS) {
    console.warn(
      '[pixel-desktop-wallpaper] init: 运行期元素数量为 ' + runtimeElements.length +
      '，超过建议上限 MAX_ELEMENTS=' + MAX_ELEMENTS + '；仍继续运行。'
    );
  }

  Interaction.bindClickHandlers(runtimeElements);

  // 启动光源遮罩：根据 CONFIG.light 读取开关与视觉参数。
  //   - light.enabled === false 时完全关闭（隐藏 DOM、不监听、不跑 rAF）
  //   - 其它情况视为启用，并将 innerRadius / outerRadius / darkness 应用到
  //     .light-layer 的 CSS 变量
  if (typeof window !== 'undefined' && window.Light) {
    const lightCfg = (effectiveConfig && typeof effectiveConfig.light === 'object' && effectiveConfig.light !== null)
      ? effectiveConfig.light
      : {};
    const lightEnabled = lightCfg.enabled !== false; // 未显式关闭即启用
    if (typeof window.Light.configure === 'function') {
      window.Light.configure(lightCfg);
    }
    if (typeof window.Light.setEnabled === 'function') {
      window.Light.setEnabled(lightEnabled);
    }
    if (lightEnabled && typeof window.Light.bind === 'function') {
      window.Light.bind();
    }
  }

  for (let i = 0; i < runtimeElements.length; i += 1) {
    Scheduler.start(runtimeElements[i]);
  }

  if (typeof window !== 'undefined') {
    window.__wp_elements__ = runtimeElements;
  }

  /* ----------- 失焦 / 聚焦：幂等 pause / resume ----------- */
  let _paused = false;

  const _pause = () => {
    if (_paused) return;
    _paused = true;
    if (typeof Animation !== 'undefined' && Animation && typeof Animation.pauseAll === 'function') {
      Animation.pauseAll();
    }
    if (typeof Scheduler !== 'undefined' && Scheduler && typeof Scheduler.pauseAll === 'function') {
      Scheduler.pauseAll();
    }
    if (typeof window !== 'undefined' && window.Light && typeof window.Light.pause === 'function') {
      window.Light.pause();
    }
    if (typeof window !== 'undefined' && window.TimeBackground && typeof window.TimeBackground.pause === 'function') {
      window.TimeBackground.pause();
    }
  };

  const _resume = () => {
    if (!_paused) return;
    _paused = false;
    if (typeof Animation !== 'undefined' && Animation && typeof Animation.resumeAll === 'function') {
      Animation.resumeAll();
    }
    if (typeof Scheduler !== 'undefined' && Scheduler && typeof Scheduler.resumeAll === 'function') {
      Scheduler.resumeAll();
    }
    if (typeof window !== 'undefined' && window.Light && typeof window.Light.resume === 'function') {
      window.Light.resume();
    }
    if (typeof window !== 'undefined' && window.TimeBackground && typeof window.TimeBackground.resume === 'function') {
      window.TimeBackground.resume();
    }
  };

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        _pause();
      } else if (document.visibilityState === 'visible') {
        _resume();
      }
    });
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('blur', _pause);
    window.addEventListener('focus', _resume);
  }

  console.log(
    '[pixel-desktop-wallpaper] init 完成：共创建 ' + runtimeElements.length +
    ' 个元素，已启动调度与失焦/聚焦监听。'
  );

  // 时段切换按钮
  if (typeof document !== 'undefined') {
    const btn = document.querySelector('.phase-toggle-btn');
    if (btn && typeof window !== 'undefined' && window.TimeBackground
        && typeof window.TimeBackground.nextPhase === 'function') {
      btn.addEventListener('click', (e) => {
        e.stopPropagation(); // 不触发空地 click-effect
        window.TimeBackground.nextPhase();
      });
    }
  }
})();
