/* ============================================================
 * [时段背景] TimeBackground
 * ============================================================
 * 根据当前系统时间选择四个时段之一（day / dusk / night / midnight），
 * 把对应图片作为地图背景；跨时段时用两层 .map-layer 叉淡 opacity，
 * 实现平滑过渡。
 *
 * 设计要点：
 *   - 不直接写 .map 的 background，而是动态创建两份 .map-layer DOM，
 *     交替作为前景（is-active, opacity:1）与背景（opacity:0）；切换
 *     时先把新图预加载进背景层，再用 CSS transition opacity 叉淡。
 *   - setInterval 按 CONFIG.timeBackgrounds.checkIntervalMs 周期性
 *     检查当前时段；只有时段发生变化时才触发叉淡，避免无谓重绘。
 *   - 图片加载失败：保持上一张有效图片，同时把纯色背景作为最终兜底
 *     （.map 自己的 background-color 始终在底部可见）。
 *   - pause/resume：与壁纸主生命周期联动，失焦时停掉定时器。
 *   - 纯函数 resolvePhase(hour, boundaries) 独立出来，便于后续测试。
 *
 * 时段规则（半开区间 [start, end)）：
 *   day      [dayStart, duskStart)
 *   dusk     [duskStart, nightStart)
 *   night    [nightStart, midnightStart)
 *   midnight [midnightStart, dayStart)    （跨 0 点）
 * ============================================================ */
const TimeBackground = (() => {
  'use strict';

  const PHASES = ['day', 'dusk', 'night', 'midnight'];

  /**
   * 根据 24 小时制的整数小时与边界配置，返回当前所属时段。
   *
   * 规则：
   *   - hour 会被 Math.floor + mod 24 规范化为 [0, 24) 的整数；
   *   - 边界缺失或非法时回退到默认 6 / 17 / 19 / 23；
   *   - 返回值一定属于 PHASES；
   *   - midnight 时段跨 0 点：hour >= midnightStart 或 hour < dayStart 都算。
   *
   * @param {number} hour 当前小时（0-23）
   * @param {{dayStart?:number, duskStart?:number, nightStart?:number, midnightStart?:number}} boundaries
   * @returns {'day'|'dusk'|'night'|'midnight'}
   */
  const resolvePhase = (hour, boundaries) => {
    const safeHour = (() => {
      if (typeof hour !== 'number' || !isFinite(hour)) return 0;
      const h = Math.floor(hour) % 24;
      return h < 0 ? h + 24 : h;
    })();
    const b = boundaries && typeof boundaries === 'object' ? boundaries : {};
    const pick = (v, d) => (typeof v === 'number' && isFinite(v) && v >= 0 && v < 24) ? Math.floor(v) : d;
    const dayStart = pick(b.dayStart, 6);
    const duskStart = pick(b.duskStart, 17);
    const nightStart = pick(b.nightStart, 19);
    const midnightStart = pick(b.midnightStart, 23);
    if (safeHour >= dayStart && safeHour < duskStart) return 'day';
    if (safeHour >= duskStart && safeHour < nightStart) return 'dusk';
    if (safeHour >= nightStart && safeHour < midnightStart) return 'night';
    return 'midnight';
  };

  // --- 内部状态 ---
  let _cfg = null;                 // 规范化后的配置对象
  let _enabled = true;
  let _paused = false;
  let _layers = [null, null];      // 两份 .map-layer DOM
  let _activeIndex = -1;           // 当前激活的层索引
  let _currentPhase = null;        // 当前已生效的时段
  let _intervalId = null;
  let _manualPhase = null;         // 手动覆盖的时段（非 null 时 _tick 不自动切换）
  let _lastRealPhase = null;       // 上一次 _tick 计算出的真实时段（用于检测跨时段）

  /** 取 .map 容器；不存在时返回 null。 */
  const _getMapEl = () => {
    if (typeof document === 'undefined') return null;
    return document.querySelector('.map');
  };

  /** 在 .map 下创建两份 .map-layer（若已存在则复用）。 */
  const _ensureLayers = (fadeMs) => {
    const mapEl = _getMapEl();
    if (!mapEl) return false;
    const existing = mapEl.querySelectorAll('.map-layer');
    if (existing.length >= 2) {
      _layers[0] = existing[0];
      _layers[1] = existing[1];
    } else {
      // 清理残留（防止只创建了一个的情况）
      existing.forEach((n) => n.remove());
      const a = document.createElement('div');
      a.className = 'map-layer';
      const b = document.createElement('div');
      b.className = 'map-layer';
      mapEl.appendChild(a);
      mapEl.appendChild(b);
      _layers[0] = a;
      _layers[1] = b;
    }
    const dur = (typeof fadeMs === 'number' && isFinite(fadeMs) && fadeMs >= 0) ? fadeMs : 2000;
    _layers[0].style.transition = 'opacity ' + dur + 'ms ease-in-out';
    _layers[1].style.transition = 'opacity ' + dur + 'ms ease-in-out';
    return true;
  };

  /**
   * 切换到指定时段：把新图预加载到背景层，再交换 is-active，触发 CSS 叉淡。
   * 若 imagePath 为空或加载失败，不改变当前激活层，仅把纯色兜底保留。
   *
   * 注：_currentPhase 在发起切换时就更新为目标时段（乐观更新），
   * 避免后续 _tick 周期性重复为同一时段发起加载。图片加载成功/失败
   * 不影响 _currentPhase 的语义。
   */
  const _switchTo = (phase, options) => {
    if (!_cfg) return;
    const opts = options || {};
    const images = _cfg.images || {};
    const imagePath = images[phase];

    // 无论后续成败，先记录目标时段，避免周期性 tick 重复进入本分支
    _currentPhase = phase;

    if (typeof imagePath !== 'string' || imagePath.length === 0) {
      console.warn(
        '[pixel-desktop-wallpaper] TimeBackground: 时段 "' + phase + '" 未配置图片，' +
        '保持纯色兜底。'
      );
      return;
    }

    const targetIndex = _activeIndex === 0 ? 1 : 0;
    const target = _layers[targetIndex];
    if (!target) return;

    const encoded = encodeURI(imagePath);
    const img = new Image();
    img.onload = () => {
      target.style.backgroundImage = "url('" + encoded + "')";
      if (opts.immediate || _activeIndex === -1) {
        _layers.forEach((el, i) => el && el.classList.toggle('is-active', i === targetIndex));
      } else {
        const prev = _activeIndex >= 0 ? _layers[_activeIndex] : null;
        target.classList.add('is-active');
        if (prev) prev.classList.remove('is-active');
      }
      _activeIndex = targetIndex;
    };
    img.onerror = () => {
      console.warn(
        '[pixel-desktop-wallpaper] TimeBackground: 图片加载失败（phase="' + phase +
        '", imagePath="' + imagePath + '"），保持当前背景。'
      );
    };
    img.src = encoded;
  };

  const _tick = () => {
    if (_paused || !_enabled || !_cfg) return;
    const hour = new Date().getHours();
    const realPhase = resolvePhase(hour, _cfg.boundaries);

    // 检测真实时段是否发生了变化（跨时段）
    if (_lastRealPhase !== null && realPhase !== _lastRealPhase) {
      // 真实时段变了 → 取消手动覆盖，回归自动
      if (_manualPhase !== null) {
        _manualPhase = null;
      }
    }
    _lastRealPhase = realPhase;

    // 决定目标时段：手动覆盖优先，否则用真实时段
    const targetPhase = _manualPhase !== null ? _manualPhase : realPhase;
    if (targetPhase !== _currentPhase) {
      _switchTo(targetPhase, { immediate: false });
    }
  };

  /** 启动：读取 CONFIG.timeBackgrounds，创建两层 DOM，立即应用当前时段。 */
  const start = (cfg) => {
    if (!cfg || cfg.enabled === false) {
      _enabled = false;
      return;
    }
    _cfg = cfg;
    _enabled = true;
    if (!_ensureLayers(cfg.fadeDurationMs)) return;

    // 初次应用：不走淡入，直接贴图
    const hour = new Date().getHours();
    const phase = resolvePhase(hour, cfg.boundaries);
    _lastRealPhase = phase;
    _switchTo(phase, { immediate: true });

    _scheduleInterval();
  };

  const _scheduleInterval = () => {
    if (!_enabled || _paused) return;
    if (_intervalId !== null) return;
    const interval = (_cfg && typeof _cfg.checkIntervalMs === 'number' && _cfg.checkIntervalMs > 0)
      ? _cfg.checkIntervalMs
      : 5 * 60 * 1000;
    _intervalId = setInterval(_tick, interval);
  };

  const _clearInterval = () => {
    if (_intervalId !== null) {
      clearInterval(_intervalId);
      _intervalId = null;
    }
  };

  const pause = () => {
    if (_paused) return;
    _paused = true;
    _clearInterval();
  };

  const resume = () => {
    if (!_paused) return;
    _paused = false;
    if (!_enabled) return;
    // 恢复时立刻检查一次，避免长时间失焦跨过多个时段
    _tick();
    _scheduleInterval();
  };

  /** 运行时强制刷新（便于调试 / 手动切换）。 */
  const refresh = () => _tick();

  /**
   * 手动切换到下一个时段。
   *
   * 按 PHASES 顺序循环：day → dusk → night → midnight → day → ...
   * 设置 _manualPhase 后立刻触发叉淡；直到下一次 _tick 检测到真实
   * 时段发生变化（跨时段）时自动取消手动覆盖，回归自动模式。
   *
   * @returns {string} 切换后的目标时段名
   */
  const nextPhase = () => {
    if (!_enabled || !_cfg) return _currentPhase;
    const current = _manualPhase !== null ? _manualPhase : _currentPhase;
    const idx = PHASES.indexOf(current);
    const next = PHASES[(idx + 1) % PHASES.length];
    _manualPhase = next;
    _switchTo(next, { immediate: false });
    return next;
  };

  /** 仅暴露给测试：当前时段（在 img onload 后生效）。 */
  const getCurrentPhase = () => _currentPhase;

  /** 是否处于手动覆盖状态。 */
  const isManualOverride = () => _manualPhase !== null;

  return { resolvePhase, start, pause, resume, refresh, getCurrentPhase, nextPhase, isManualOverride };
})();

if (typeof window !== 'undefined') {
  window.TimeBackground = TimeBackground;
}
