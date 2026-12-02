/**
 * CLI 共享助手。resolveDefaultPlaybook：lexctl review / dd 缺省 playbook 定位——
 * 源码布局（包根）与打包布局（dist/ 上一级）都找得到 nda-review-v1.json。
 */

import { existsSync } from 'node:fs'
import { join } from 'node:path'

export function resolveDefaultPlaybook(baseDir: string = import.meta.dirname ?? '.'): string {
  const rel = ['skills', 'review-contract', 'playbooks', 'nda-review-v1.json']
  const candidates = [join(baseDir, ...rel), join(baseDir, '..', ...rel)]
  return candidates.find(existsSync) ?? candidates[0]!
}
