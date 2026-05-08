/* ============================================================
 * [元素工厂] Factory
 * ============================================================
 * 本模块负责根据一条元素配置创建对应的 DOM 节点与运行期对象，
 * 挂载到 .element-layer，并纳入 Animation 与 Scheduler 的管理。
 * ============================================================ */
const Factory = (() => {
  'use strict';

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

  /**
   * 已知 type → 子部件名数组的映射。
   * 未在表中的 type 不会挂载任何 .part 子节点，但根节点仍可创建。
   *
   * 扩展新元素：在这里追加一行 'bird': ['body', 'wing'] 之类。
   */
  const PARTS_BY_TYPE = {
    cat: ['body', 'ears'],
    person: ['body', 'head'],
    tree: ['trunk', 'crown'],
  };

  /**
   * 将百分比数值转为 vw/vh 字符串。
   * x 用 vw（视口宽度百分比），y 用 vh（视口高度百分比）。
   * 非有限数回退为 '0vw' / '0vh'。
   */
  const _toVw = (v) => {
    if (typeof v === 'number' && isFinite(v)) return v + 'vw';
    return '0vw';
  };
  const _toVh = (v) => {
    if (typeof v === 'number' && isFinite(v)) return v + 'vh';
    return '0vh';
  };

  /**
   * 创建并挂载一个元素。返回运行期对象或 null。
   */
  const createElement = (elementConfig) => {
    const validation = validateElementConfig(elementConfig);
    if (!validation.ok) {
      console.warn(
        '[pixel-desktop-wallpaper] Factory.createElement: 元素配置不合法，' +
        '缺失字段：[' + validation.missing.join(', ') + ']；已跳过。'
      );
      return null;
    }

    const normalized = resolveConfigDefaults(elementConfig, CONFIG);

    try {
      const layer = document.querySelector('.element-layer');
      if (!layer) {
        console.warn(
          '[pixel-desktop-wallpaper] Factory.createElement: 未找到 .element-layer 容器，' +
          '元素 "' + normalized.id + '" 创建失败。'
        );
        return null;
      }

      const root = document.createElement('div');
      root.className = 'wp-element wp-' + normalized.type;
      root.setAttribute('data-id', normalized.id);

      root.style.setProperty('--x', _toVw(normalized.x));
      root.style.setProperty('--y', _toVh(normalized.y));
      if (typeof normalized.color === 'string' && normalized.color.length > 0) {
        root.style.setProperty('--color', normalized.color);
      }

      // 插入 .wp-anim 包裹层：承载 scale 与帧级 transform；
      // .part-* 子节点都挂在它下面，不直接挂到 .wp-element 根节点，
      // 这样 applyFrame 写入的根节点 transform 只影响 .wp-anim，
      // 不会覆盖 .wp-element 的 translate(--x, --y) 定位。
      const anim = document.createElement('div');
      anim.className = 'wp-anim';
      root.appendChild(anim);

      const partNames = PARTS_BY_TYPE[normalized.type] || [];
      for (let i = 0; i < partNames.length; i += 1) {
        const name = partNames[i];
        const partNode = document.createElement('div');
        partNode.className = 'part part-' + name;
        anim.appendChild(partNode);
      }

      layer.appendChild(root);

      const element = {
        id: normalized.id,
        type: normalized.type,
        name: typeof normalized.name === 'string' ? normalized.name : '',
        x: typeof normalized.x === 'number' && isFinite(normalized.x) ? normalized.x : 0,
        y: typeof normalized.y === 'number' && isFinite(normalized.y) ? normalized.y : 0,
        color: typeof normalized.color === 'string' ? normalized.color : '',
        minInterval: normalized.minInterval,
        maxInterval: normalized.maxInterval,
        actions: normalized.actions,
        dom: root,
        state: 'idle',
        _currentHandle: null,
        _scheduleTimer: null,
      };

      if (typeof window !== 'undefined' && window.Animation
          && typeof window.Animation.register === 'function') {
        window.Animation.register(element);
      }
      if (typeof window !== 'undefined' && window.Scheduler
          && typeof window.Scheduler.register === 'function') {
        window.Scheduler.register(element);
      }

      return element;
    } catch (err) {
      console.warn(
        '[pixel-desktop-wallpaper] Factory.createElement: 创建元素 "' +
        (elementConfig && elementConfig.id) + '" 时抛出异常：' + (err && err.message)
      );
      return null;
    }
  };

  return {
    createElement,
    validateElementConfig,
    resolveConfigDefaults,
  };
})();

if (typeof window !== 'undefined') {
  window.Factory = Factory;
}
