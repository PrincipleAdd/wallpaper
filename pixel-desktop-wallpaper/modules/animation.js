/* ============================================================
 * [核心动画引擎] Animation
 * ============================================================
 * 本模块负责按帧率逐帧播放元素的动作，并对外暴露 playAction /
 * stopAction / applyFrame / pauseAll / resumeAll / register /
 * deregister 六个方法。
 *
 * 设计要点：
 *   - 采用链式 setTimeout + PlaybackHandle.cancelled 标志实现可
 *     被打断的逐帧播放，避免 setInterval 的漂移累积。
 *   - applyFrame 仅写入 style.transform 与 style.opacity，
 *     严格不写 left/top/width/height，满足性能与像素风约束。
 *   - 当元素 DOM 被移除（document.body.contains 为 false）时
 *     立即停止帧更新，避免抛异常。
 *   - pause/resume 采用「记录当前帧已过去时长」的简单策略：
 *     暂停时 clearTimeout 并记录 pausedRemaining，恢复时以
 *     pausedRemaining 作为本帧剩余时间继续推进。
 *   - 本模块内定义两个纯函数（resolveFrameDuration /
 *     nextFrameIndex），保持纯净（不触 DOM / Date / 随机源），
 *     便于未来在 jsdom 环境下通过 window.Animation 做属性测试。
 * ============================================================ */
const Animation = (() => {
  'use strict';

  /**
   * 解析单帧的实际持续时间（毫秒）。
   * @param {{ duration?: number }} frame 帧对象。
   * @param {number} globalFrameRate 全局帧率。
   * @returns {number} 严格大于 0 的毫秒数。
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

  /**
   * 根据当前帧索引推进到下一帧。
   * @param {{ loop?: boolean, frames: any[] }} action 动作对象。
   * @param {number} currentIndex 当前帧索引。
   * @returns {{ index: number, ended: boolean }}
   */
  const nextFrameIndex = (action, currentIndex) => {
    const last = action.frames.length - 1;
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

  // 模块内部维护的已注册元素集合，用于 pauseAll / resumeAll。
  const _allElements = new Set();

  /**
   * 将一帧视觉属性写入元素 DOM。
   *
   * 严格白名单：仅写入
   *   - .wp-anim（内层包裹）的 style.transform / style.opacity
   *     frame.transform 会被组合为 `scale(var(--scale)) <frame.transform>`，
   *     保留像素放大倍数；不改动 .wp-element 外层的定位 transform。
   *   - .part-<k> 子节点的 style.transform / style.opacity
   * 禁止写入 left / top / width / height。
   *
   * 当 frame 或 element.dom 为空时静默返回。
   */
  const applyFrame = (element, frame) => {
    if (!frame) return;
    if (!element || !element.dom) return;

    // 帧级 transform 落到 .wp-anim 上；若暂时没有 .wp-anim（例如
    // 外部测试构造的简化 DOM），回退到 element.dom 本身以兼容。
    const animNode = element.dom.querySelector('.wp-anim') || element.dom;

    if (typeof frame.transform === 'string') {
      // 组合 `scale(var(--scale)) <frame.transform>`：
      // CSS transform 从右向左应用 —— 先在局部 32×32 坐标系里平移/旋转，
      // 再乘 scale，视觉位移会按像素放大倍数放大，符合 design.md 里
      // 帧数据以 32×32 画布为参考单位的约定。
      animNode.style.transform = 'scale(var(--scale)) ' + frame.transform;
    }
    if (frame.opacity !== undefined && frame.opacity !== null) {
      animNode.style.opacity = String(frame.opacity);
    }

    if (frame.parts && typeof frame.parts === 'object') {
      const keys = Object.keys(frame.parts);
      for (let i = 0; i < keys.length; i += 1) {
        const k = keys[i];
        const partData = frame.parts[k];
        if (!partData || typeof partData !== 'object') continue;
        const partNode = element.dom.querySelector('.part-' + k);
        if (!partNode) continue;
        if (typeof partData.transform === 'string') {
          partNode.style.transform = partData.transform;
        }
        if (partData.opacity !== undefined && partData.opacity !== null) {
          partNode.style.opacity = String(partData.opacity);
        }
      }
    }
  };

  /**
   * 容错地调用 Scheduler.onActionEnd（Scheduler 可能尚未加载）。
   */
  const _notifyActionEnd = (element) => {
    try {
      if (typeof window !== 'undefined'
          && window.Scheduler
          && typeof window.Scheduler.onActionEnd === 'function') {
        window.Scheduler.onActionEnd(element);
      }
    } catch (err) {
      // 忽略 Scheduler 相关异常
    }
  };

  /**
   * 绘制当前帧 + 排入下一帧的定时。
   */
  const _tick = (element, handle) => {
    if (handle.cancelled) return;
    if (handle.paused) return;
    if (!document.body.contains(element.dom)) return;

    const frame = handle.action.frames[handle.frameIndex];
    applyFrame(element, frame);
    const dur = resolveFrameDuration(frame, CONFIG.frameRate);
    handle.frameStartedAt = Date.now();
    handle.frameDuration = dur;
    handle.timerId = setTimeout(() => _advance(element, handle), dur);
  };

  /**
   * 当前帧时间到，推进到下一帧或结束动作。
   */
  const _advance = (element, handle) => {
    if (handle.cancelled) return;
    if (handle.paused) return;
    if (!document.body.contains(element.dom)) return;

    const next = nextFrameIndex(handle.action, handle.frameIndex);
    if (next.ended === true) {
      element._currentHandle = null;
      element.state = 'idle';
      _notifyActionEnd(element);
      return;
    }
    handle.frameIndex = next.index;
    _tick(element, handle);
  };

  /**
   * 打断元素当前在播的动作。
   * 将 PlaybackHandle.cancelled 置为 true、clearTimeout 并清空
   * element._currentHandle；不修改 element.state。
   */
  const stopAction = (element) => {
    if (!element) return;
    const handle = element._currentHandle;
    if (!handle) return;
    handle.cancelled = true;
    if (handle.timerId !== null && handle.timerId !== undefined) {
      clearTimeout(handle.timerId);
      handle.timerId = null;
    }
    element._currentHandle = null;
  };

  /**
   * 播放指定动作。基于链式 setTimeout 实现，可被 stopAction 打断。
   */
  const playAction = (element, actionName) => {
    if (!element) {
      console.warn('[pixel-desktop-wallpaper] Animation.playAction: element 为空');
      return null;
    }
    const actions = element.actions;
    const action = actions && actions[actionName];
    if (!action || !Array.isArray(action.frames) || action.frames.length === 0) {
      console.warn(
        '[pixel-desktop-wallpaper] Animation.playAction: 动作 "' + actionName +
        '" 不存在或 frames 为空（element: ' + (element.id || '<unknown>') + '）'
      );
      return null;
    }

    stopAction(element);

    element.state = 'animating';
    const handle = {
      element,
      action,
      frameIndex: 0,
      timerId: null,
      cancelled: false,
      paused: false,
      pausedFrameStartedAt: null,
      pausedRemaining: null,
      frameStartedAt: null,
      frameDuration: 0,
    };
    element._currentHandle = handle;

    _tick(element, handle);
    return handle;
  };

  const register = (element) => {
    if (!element) return;
    _allElements.add(element);
  };

  const deregister = (element) => {
    if (!element) return;
    _allElements.delete(element);
  };

  const getCurrentHandles = () => {
    const handles = [];
    _allElements.forEach((el) => {
      if (el && el._currentHandle) handles.push(el._currentHandle);
    });
    return handles;
  };

  /**
   * 暂停所有在播元素：clearTimeout + 记录 pausedRemaining。
   */
  const pauseAll = () => {
    _allElements.forEach((el) => {
      const handle = el && el._currentHandle;
      if (!handle) return;
      if (handle.cancelled) return;
      if (handle.paused) return;
      if (handle.timerId !== null && handle.timerId !== undefined) {
        clearTimeout(handle.timerId);
        handle.timerId = null;
      }
      const elapsed = Date.now() - (handle.frameStartedAt || Date.now());
      const remaining = (handle.frameDuration || 0) - elapsed;
      handle.pausedRemaining = remaining > 0 ? remaining : 0;
      handle.pausedFrameStartedAt = handle.frameStartedAt;
      handle.paused = true;
    });
  };

  /**
   * 恢复所有被暂停的元素：以 pausedRemaining 作为本帧剩余时长继续推进。
   */
  const resumeAll = () => {
    _allElements.forEach((el) => {
      const handle = el && el._currentHandle;
      if (!handle) return;
      if (handle.cancelled) return;
      if (!handle.paused) return;
      if (!document.body.contains(el.dom)) return;

      const remaining = (typeof handle.pausedRemaining === 'number' && handle.pausedRemaining >= 0)
        ? handle.pausedRemaining
        : 0;
      handle.paused = false;
      handle.pausedRemaining = null;
      handle.pausedFrameStartedAt = null;
      handle.frameStartedAt = Date.now();
      handle.timerId = setTimeout(() => _advance(el, handle), remaining);
    });
  };

  return {
    applyFrame,
    playAction,
    stopAction,
    pauseAll,
    resumeAll,
    register,
    deregister,
    getCurrentHandles,
  };
})();

if (typeof window !== 'undefined') {
  window.Animation = Animation;
}
