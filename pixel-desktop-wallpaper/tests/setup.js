/**
 * tests/setup.js — 测试环境初始化占位
 *
 * 本文件为后续测试任务提供统一的 jsdom 注入与 CONFIG 加载入口。
 * 在任务 5 之后，需要在此完成：
 *   1. 用 jsdom 构造一个最小 window / document，注入到 Node 全局；
 *   2. 读取 wallpaper.html 或直接挂载 CONFIG 常量，便于属性测试与
 *      示例测试共同访问；
 *   3. 提供 fake timer 辅助（如 useFakeTimers / advanceTime 的封装）。
 *
 * 目前骨架阶段仅导出占位函数，保证 require 不抛错。
 */

'use strict';

/**
 * 构建一个最小 jsdom 环境并返回 { window, document }。
 * 当前为占位实现，任务 5 后会补齐真实逻辑。
 * @returns {{ window: object | null, document: object | null }}
 */
function setupDom() {
  return { window: null, document: null };
}

/**
 * 加载并返回 CONFIG 对象（后续实现：从 wallpaper.html 中提取或直接
 * require 内联的 CONFIG 模块）。
 * @returns {object | null}
 */
function loadConfig() {
  return null;
}

module.exports = {
  setupDom,
  loadConfig,
};
