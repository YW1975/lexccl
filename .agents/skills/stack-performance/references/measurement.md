# 采集与报告契约

Node ESM、仅内置依赖。实际测试导入 `../scripts/performance.mjs`（相对路径按调用者调整）。

```js
import { createSample, writeSample } from '../scripts/performance.mjs';
const sample = createSample({
  run_id: 'unique-run-id', case_id: 'save-and-read-back',
  entrypoint: 'real-application-ui', version: 'actual-build-id',
  boundary: 'click through persisted value verification',
  conditions: { input: 'fixture-v1', environment: 'host-and-runtime-id', cache: 'warm', concurrency: 1 }
});
// Place around your existing real operation; do not run it twice.
const sent = sample.mark('click', { source: 'test driver before click' });
// await existingUserAction(); await existingPersistenceAssertion();
// These comments are integration points, not implemented product actions.
const observed = sample.mark('verified-result', { source: 'actual assertion observer' });
sample.span('action-to-verification', sent, observed);
// Call passed ONLY after an actual assertion succeeds and its evidence is saved.
// writeSample(newFile, sample.finish({status:'completed', correctness:'passed', evidence:['actual-result.json']}));
```

可直接运行的完整接线例在 `examples/verified-file.mjs`，有真实文件写入/读回断言。它仅证明本地操作采集，不冒充其他产品。

真实模型可复用相邻 agent-e2e 的 `examples/codex-native/README.md` 中的库存 case、adapter 和私有环境准备。将原配置增加 `performance_output`（新目录，位于最终证据位置）、`performance_version`（实际 CLI 版本）、`performance_conditions`（上述 conditions 对象，含模型/上下文等配置），并将原命令的 `--host-verifier` 改为本 skill 的 `examples/codex-host.mjs`。该 wrapper 只调用一次原始 host，记录原生捕获完成与独立文件核验完成，不额外调用模型。它仍只支持 inventory-report，不是通用 Margay 适配器；样本通过不覆盖外层 harness 的其他断言，须一起看原始 harness 结果。未观测模型首字或内部阶段，不补造 TTFT。

## API

- `createSample(meta)`：run_id/case_id/entrypoint/version/boundary 为非空字符串；conditions 为 JSON 对象，至少含 input/environment/cache/concurrency。其他影响比较的配置（model、prompt/工具版本、采样设置、网络等）也放 conditions。使用与同口径运行一致的输入标识，不含敏感内容。unknown 表示未知，不等于已匹配。
- `mark(name, {source?, clock?, at_ms?})`：默认是本采集进程收到/观察事件的相对单调时间，返回事件 ID。外部时间必须显式带该时钟唯一 ID、毫秒单位和来源；同一时钟不能倒序。未标定外部时钟不能冒充本 observer 时钟。
- `span(name, startId, endId, {parent_id?})`：返回阶段 ID；parent 必须是先创建的阶段。不要求所有阶段已知；跨时钟 duration 是 null 并说明原因，同钟并行阶段各列时长、不求和。
- `snapshot()`：未结束的样本，状态 incomplete；便于用例开始时持久化 checkpoint。若宿主意外终止，保留 checkpoint 和原始日志，不改成 completed。
- `finish({status, correctness, evidence, detail?})`：状态 completed/failed/timeout/cancelled，正确性 passed/failed/unknown。状态和正确性独立，例如程序正常退出但产物错误是 completed + failed。passed 必须提供功能证据引用，但引用真实性由调用者和评审核查。结束后不能再打点。
- `writeSample(newFile, sample)`：验证后排他写入，拒绝覆盖；父目录由调用者准备。文件权限 0600。可先保存独立 `started.json` checkpoint，再写独立 `sample.json` 终态，不合并为两个独立运行统计。
- `summarize(samples)` / `compare(current, baseline)`：验证结构，重复 run/case 直接报错；保留失败/未知样本，不给性能 verdict。compare 仅相同 case/入口/边界/conditions 的唯一基线可比，版本允许不同；其他组和配置仍完整呈现。unknown 条件不作可比结论。两组都无成功样本时差值 null。

测试可为 createSample 传第二参数 `{now: fn}` 来检验计算边界；真实证据禁止用假时钟。资源指标、tokens 和服务端阶段不能从 wall time 推导；本工具没有 CPU/内存 profiler 功能。

## CLI

`node scripts/performance.mjs --help` 显示实际接口。`report --input FILE --out NEW_DIR [--baseline FILE]` 接受单个样本、样本数组或 `{samples:[...]}`。输出目录必须不存在，父目录须存在。错误参数、非有限/负时间、缺引用等退出 2；不会替用户执行测试。空数组可生成明确标记 empty 的报告，不代表测量通过。

报告内有全部样本的终态、正确性、耗时、证据与阶段；successful_completion 仅含 completed + passed，分母和原始列表明确。没有 P95/SLO/显著性声明，必要时选用目标栈统计工具并说明样本方法。Markdown 保留可审 JSON 明细；原始样本另存，不从摘要还原不存在的时间点。

错误处理由实际驱动负责：业务断言失败仍保存失败样本并维持测试非零退出；超时/取消要先停止并回收本次任务资源，保留实测观察边界；未到业务终态不称成功。报告成功不能覆盖功能测试失败。
