/* ============================================================
 * [交互层] Interaction
 * ============================================================
 * 本模块负责监听视口范围内的点击事件：
 *   - 命中某个 .wp-element：阻止冒泡，强制播放该元素的
 *     click_reaction 动作（先 stopAction 再 playAction）。
 *   - 未命中任何元素：在 .element-layer 下插入一个 .click-effect
 *     节点，位置由 CSS 变量 --x / --y 驱动（使用 event.clientX /
 *     clientY 作视口坐标），2000ms 后自动从 DOM 移除。
 * ============================================================ */
const Interaction = (() => {
  'use strict';

  /**
   * 纯几何版命中测试。仅用于属性测试；运行期实际命中走
   * event.target.closest('.wp-element')。
   */
  const hitTest = (clickX, clickY, elements, hitSize = 32) => {
    if (!Array.isArray(elements) || elements.length === 0) return null;
    if (typeof clickX !== 'number' || !isFinite(clickX)) return null;
    if (typeof clickY !== 'number' || !isFinite(clickY)) return null;
    const size = (typeof hitSize === 'number' && isFinite(hitSize) && hitSize > 0)
      ? hitSize
      : 32;
    for (let i = elements.length - 1; i >= 0; i -= 1) {
      const el = elements[i];
      if (!el) continue;
      const ex = (typeof el.x === 'number' && isFinite(el.x)) ? el.x : 0;
      const ey = (typeof el.y === 'number' && isFinite(el.y)) ? el.y : 0;
      if (clickX >= ex && clickX < ex + size
          && clickY >= ey && clickY < ey + size) {
        return el;
      }
    }
    return null;
  };

  const _clickElements = new Map();
  let _bound = false;

  const setElements = (elements) => {
    _clickElements.clear();
    if (!Array.isArray(elements)) return;
    for (let i = 0; i < elements.length; i += 1) {
      const el = elements[i];
      if (el && typeof el.id === 'string' && el.id.length > 0) {
        _clickElements.set(el.id, el);
      }
    }
  };

  const _onClick = (event) => {
    const target = event && event.target;
    if (!target || typeof target.closest !== 'function') return;

    const hitNode = target.closest('.wp-element');
    if (hitNode) {
      if (typeof event.stopPropagation === 'function') {
        event.stopPropagation();
      }
      const id = hitNode.getAttribute && hitNode.getAttribute('data-id');
      const element = id ? _clickElements.get(id) : null;
      if (!element) return;
      if (typeof window !== 'undefined' && window.Animation) {
        if (typeof window.Animation.stopAction === 'function') {
          window.Animation.stopAction(element);
        }
        if (typeof window.Animation.playAction === 'function') {
          window.Animation.playAction(element, 'click_reaction');
        }
      }
      return;
    }

    if (typeof document === 'undefined') return;
    const layer = document.querySelector('.element-layer');
    if (!layer) return;
    const cx = (typeof event.clientX === 'number' && isFinite(event.clientX))
      ? event.clientX
      : 0;
    const cy = (typeof event.clientY === 'number' && isFinite(event.clientY))
      ? event.clientY
      : 0;
    const effect = document.createElement('div');
    effect.className = 'click-effect';
    effect.style.setProperty('--x', cx + 'px');
    effect.style.setProperty('--y', cy + 'px');
    layer.appendChild(effect);
    setTimeout(() => {
      if (effect.parentNode) {
        effect.parentNode.removeChild(effect);
      }
    }, 2000);
  };

  const bindClickHandlers = (elements) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    setElements(elements);
    if (_bound) return;
    window.addEventListener('click', _onClick, true);
    _bound = true;
  };

  return {
    hitTest,
    bindClickHandlers,
    setElements,
  };
})();

if (typeof window !== 'undefined') {
  window.Interaction = Interaction;
}
