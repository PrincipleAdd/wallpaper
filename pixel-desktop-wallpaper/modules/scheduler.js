/* ============================================================
 * [随机调度器] Scheduler
 * ============================================================
 * 本模块为每个 Element 独立维护一个 setTimeout 句柄（存在
 * element._scheduleTimer 上），在 idle 期间按 [minInterval,
 * maxInterval] 随机抽取等待时间，时间到时从该 element 的
 * actions 中（排除 click_reaction）随机选一个动作交给
 * Animation.playAction 播放；动作结束后 Animation 会通过
 * onActionEnd 回调本模块重新排期。
 * ============================================================ */
const Scheduler = (() => {
  'use strict';

  /**
   * 在闭区间 [min, max] 内均匀抽取一个整数等待时间（毫秒）。
   */
  const pickInterval = (min, max, rng = Math.random) => {
    const sanitize = (v) => (typeof v === 'number' && isFinite(v)) ? v : 0;
    const a = sanitize(min);
    const b = sanitize(max);
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    return Math.floor(lo + rng() * (hi - lo + 1));
  };

  /**
   * 从 actionMap 中随机选一个动作名，排除 'click_reaction'；
   * 过滤后为空返回 null，不抛异常。
   */
  const pickRandomAction = (actionMap, rng = Math.random) => {
    if (!actionMap || typeof actionMap !== 'object') return null;
    const names = Object.keys(actionMap).filter((n) => n !== 'click_reaction');
    if (names.length === 0) return null;
    return names[Math.floor(rng() * names.length)];
  };

  const _managedElements = new Set();
  let _paused = false;

  const register = (element) => {
    if (!element) return;
    _managedElements.add(element);
  };

  const deregister = (element) => {
    if (!element) return;
    stop(element);
    _managedElements.delete(element);
  };

  /**
   * 为某个元素启动一次随机调度。
   * - 仅当 element.state === 'idle' 且 _paused === false 时才排期；
   * - 先清除已有 _scheduleTimer，再 setTimeout。
   * - fire 回调内检查 _paused/state 后用 pickRandomAction 选动作。
   */
  const start = (element) => {
    if (!element) return;
    if (_paused) return;
    if (element.state !== 'idle') return;

    if (element._scheduleTimer === undefined) {
      element._scheduleTimer = null;
    }
    if (element._scheduleTimer !== null) {
      clearTimeout(element._scheduleTimer);
      element._scheduleTimer = null;
    }

    const wait = pickInterval(element.minInterval, element.maxInterval);
    element._scheduleTimer = setTimeout(() => {
      element._scheduleTimer = null;

      if (_paused) return;
      if (!_managedElements.has(element)) return;
      if (element.state !== 'idle') return;

      const actionName = pickRandomAction(element.actions);
      if (actionName === null) {
        start(element);
        return;
      }

      if (typeof window !== 'undefined'
          && window.Animation
          && typeof window.Animation.playAction === 'function') {
        window.Animation.playAction(element, actionName);
      }
    }, wait);
  };

  const stop = (element) => {
    if (!element) return;
    if (element._scheduleTimer !== null && element._scheduleTimer !== undefined) {
      clearTimeout(element._scheduleTimer);
    }
    element._scheduleTimer = null;
  };

  const onActionEnd = (element) => {
    if (!element) return;
    if (element._scheduleTimer !== null && element._scheduleTimer !== undefined) {
      clearTimeout(element._scheduleTimer);
      element._scheduleTimer = null;
    }
    if (!_managedElements.has(element)) return;
    if (_paused) return;
    start(element);
  };

  const pauseAll = () => {
    _paused = true;
    _managedElements.forEach((el) => {
      if (!el) return;
      if (el._scheduleTimer !== null && el._scheduleTimer !== undefined) {
        clearTimeout(el._scheduleTimer);
      }
      el._scheduleTimer = null;
    });
  };

  const resumeAll = () => {
    _paused = false;
    _managedElements.forEach((el) => {
      if (!el) return;
      if (el.state === 'idle') {
        start(el);
      }
    });
  };

  return {
    start,
    stop,
    onActionEnd,
    register,
    deregister,
    pauseAll,
    resumeAll,
  };
})();

if (typeof window !== 'undefined') {
  window.Scheduler = Scheduler;
}
