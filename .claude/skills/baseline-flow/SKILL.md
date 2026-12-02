---
name: baseline-flow
description: 回答“顺手留点运行证据”——为一条验证命令可选地采集有用的控制台证据。不负责：设计测什么走 test-plan-authoring；正式执行与存证走 test-exec-evidence。
invokes: [baseline-flow]
---

# Capture command output

When captured console output helps diagnose or verify behavior, run:

```bash
ralph-lisa baseline-flow capture --happy-path-cmd "<command>"
```

The capture contains output and an exit status. Cite the actual run when it supports your
claim. Capturing every command, running a universal happy-path tier, and pasting a
Console-Log field are not submission prerequisites.

要看 CLI 或服务真实运行时的输出（日志、报错、启动信息），用 console-test 把输出采集到文件再读，不靠终端里一闪而过的内容下结论。
