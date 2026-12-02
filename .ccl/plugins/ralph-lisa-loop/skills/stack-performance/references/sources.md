# 方法来源与现有工具

2026-10-24 核对官方文档；这里引用方法/API，没有复制第三方实现或安装遥测平台。

- Electron 性能指南：https://www.electronjs.org/docs/latest/tutorial/performance 。测实际运行代码，定位主进程/renderer 的工作；可按需要用 Chrome DevTools/Tracing。只打包成功不是性能结果。
- Node perf_hooks：https://nodejs.org/api/perf_hooks.html 。轻量采集使用 performance.now 的本进程相对时间。profile 或 event-loop 采样请核对目标 Node/Electron 内嵌运行时支持，不能把采集脚本的指标当应用指标。

现有工具能回答时复用，不为“性能测试”默认安装整套负载或 telemetry 平台。HTTP 压测、GPU/原生渲染、堆分析各选目标已有工具和明确对象，产出真实报告再引用；本 skill 的计时器不宣称覆盖这些 profiler 能力。
