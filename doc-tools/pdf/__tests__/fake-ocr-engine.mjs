#!/usr/bin/env node
// FakeOcrEngine：模拟本地 OCR 引擎（测试 spawn 全链路，零真实引擎依赖）
// 用法: node fake-ocr-engine.mjs [--fail|--garbage|--hang] <input>
const args = process.argv.slice(2)
const pfIdx = args.indexOf('--pidfile')
if (pfIdx >= 0) {
  const { writeFileSync } = await import('node:fs')
  writeFileSync(args[pfIdx + 1], String(process.pid))
}
if (args.includes('--fail')) {
  process.stderr.write('simulated engine failure\n')
  process.exit(3)
}
if (args.includes('--garbage')) {
  process.stdout.write('not json at all')
  process.exit(0)
}
if (args.includes('--stubborn')) {
  // 抗 SIGTERM：只有 SIGKILL 能杀（Lisa R3 复现场景）
  process.on('SIGTERM', () => {})
  setInterval(() => {}, 1000)
} else if (args.includes('--hang')) {
  // 挂起：由调用方超时 SIGTERM 终止（§127 场景）
  setInterval(() => {}, 1000)
} else {
  process.stdout.write(JSON.stringify({ text: '识别文本：本合同经双方签署生效。' }))
  process.exit(0)
}
