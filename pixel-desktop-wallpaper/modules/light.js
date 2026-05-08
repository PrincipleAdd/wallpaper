/* ============================================================
 * [光源遮罩层] Light
 * ============================================================
 * 与 .light-layer DOM 节点配合，实现「鼠标位置挖亮洞」的手电筒
 * 光效：整屏半透明黑色遮罩 + radial-gradient 以鼠标为圆心的
 * 透明洞 + 外缘柔和过渡。
 *
 * 设计要点：
 *   - 鼠标坐标通过 CSS 变量 --mx / --my 传给 .light-layer，
 *     CSS 里的 radial-gradient 直接引用这两个变量；避免每帧重写
 *     整个 background 字符串。
 *   - 用 requestAnimationFrame 节流：mousemove 只更新内存里的
 *     最新坐标，rAF 循环里再统一写回 DOM，保证每帧最多一次样式
 *     修改。
 *   - 失焦/聚焦：document.hidden 或 window blur 时暂停 rAF 循环，
 *     省 CPU；与其他模块的 pause/resume 保持一致。
 *   - 参数可调：window.Light.configure({ innerRadius, outerRadius,
 *     darkness }) 运行时改 CSS 变量即可。
 * ============================================================ */
const Light = (() => {
  'use strict';

  /** 当前鼠标位置，默认视口中心（与 CSS 默认值对齐）。 */
  let _mx = 0;
  let _my = 0;
  let _hasPointer = false;

  /** rAF 循环控制。 */
  let _rafId = null;
  let _dirty = false;
  /** _paused 由失焦/聚焦驱动；_enabled 由 setEnabled/CONFIG 驱动。 */
  let _paused = false;
  let _enabled = true;

  /** 获取 .light-layer DOM；失败返回 null，所有操作都静默跳过。 */
  const _getLayer = () => {
    if (typeof document === 'undefined') return null;
    return document.querySelector('.light-layer');
  };

  /** 把最新鼠标坐标写到 CSS 变量；未指针过则不操作，保持 CSS 初始值。 */
  const _flush = () => {
    if (!_dirty) return;
    _dirty = false;
    const layer = _getLayer();
    if (!layer) return;
    layer.style.setProperty('--mx', _mx + 'px');
    layer.style.setProperty('--my', _my + 'px');
  };

  /** rAF 调度；仅在有脏数据时写回，空闲时不消耗 CPU。 */
  const _loop = () => {
    if (_paused || !_enabled) {
      _rafId = null;
      return;
    }
    _flush();
    _rafId = requestAnimationFrame(_loop);
  };

  const _ensureLoop = () => {
    if (_paused || !_enabled) return;
    if (_rafId !== null) return;
    _rafId = requestAnimationFrame(_loop);
  };

  const _onMouseMove = (event) => {
    if (!_enabled) return;
    _mx = event.clientX;
    _my = event.clientY;
    _hasPointer = true;
    _dirty = true;
    _ensureLoop();
  };

  const _onMouseLeave = () => {
    // 指针离开视口：亮洞自然留在最后一个位置，或可回归中心——
    // 这里选择保留最后位置，用户再次移入时直接续上。
  };

  /** 初始化监听：只需调用一次，多次调用会自动去重。 */
  let _bound = false;
  const bind = () => {
    if (_bound) return;
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const layer = _getLayer();
    if (!layer) return;
    window.addEventListener('mousemove', _onMouseMove, { passive: true });
    window.addEventListener('mouseleave', _onMouseLeave, { passive: true });
    _bound = true;
  };

  /**
   * 运行时调整光源参数。
   * @param {{innerRadius?:number|string, outerRadius?:number|string, darkness?:number}} opts
   */
  const configure = (opts) => {
    const layer = _getLayer();
    if (!layer || !opts || typeof opts !== 'object') return;
    const toCssLength = (v) => {
      if (typeof v === 'number' && isFinite(v)) return v + 'px';
      if (typeof v === 'string' && v.length > 0) return v;
      return null;
    };
    const inner = toCssLength(opts.innerRadius);
    if (inner) layer.style.setProperty('--light-inner-radius', inner);
    const outer = toCssLength(opts.outerRadius);
    if (outer) layer.style.setProperty('--light-outer-radius', outer);
    if (typeof opts.darkness === 'number' && isFinite(opts.darkness)) {
      const d = Math.max(0, Math.min(1, opts.darkness));
      layer.style.setProperty('--light-darkness', String(d));
    }
  };

  /** 暂停 rAF 循环（供 init 的 pause/resume 调用，节省失焦 CPU）。 */
  const pause = () => {
    if (_paused) return;
    _paused = true;
    if (_rafId !== null) {
      cancelAnimationFrame(_rafId);
      _rafId = null;
    }
  };

  const resume = () => {
    if (!_paused) return;
    _paused = false;
    if (!_enabled) return; // 功能整体被关掉的情况下不重启 rAF
    if (_hasPointer) _dirty = true;
    _ensureLoop();
  };

  /**
   * 运行时启用/禁用光源。
   *   - 禁用：给 .light-layer 加 .is-disabled 隐藏遮罩，取消 rAF，
   *     mousemove 回调提前 return（静默）。
   *   - 启用：移除 .is-disabled，恢复 rAF 与事件处理。
   *
   * 与 pause/resume 的关系：两个开关相互独立。整体关闭（_enabled=false）
   * 优先级更高；被 pause 时 resume 后若 _enabled=false，依然不会重启。
   *
   * @param {boolean} enabled
   */
  const setEnabled = (enabled) => {
    const next = !!enabled;
    if (_enabled === next) return;
    _enabled = next;
    const layer = _getLayer();
    if (layer) {
      if (_enabled) layer.classList.remove('is-disabled');
      else layer.classList.add('is-disabled');
    }
    if (!_enabled) {
      if (_rafId !== null) {
        cancelAnimationFrame(_rafId);
        _rafId = null;
      }
      _dirty = false;
    } else {
      if (_hasPointer) _dirty = true;
      _ensureLoop();
    }
  };

  const isEnabled = () => _enabled;

  return { bind, configure, pause, resume, setEnabled, isEnabled };
})();

if (typeof window !== 'undefined') {
  window.Light = Light;
}
