import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { buildDocx, p as para } from '../../doc-tools/parse/__tests__/fixtureGen.ts'

const execFileP = promisify(execFile)
const HERE = dirname(fileURLToPath(import.meta.url))
const LEGAL = join(HERE, '..', '..')
const VAULT = join(LEGAL, 'fixtures', 'mini-vault')

// C5 smoke（§127：timeout 60s）——三 skill CLI 各跑通
describe('C5 smoke：research/draft/redline CLI', () => {
  it('research CLI → exit 0 + 核查门结果', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'lexccl-s37-'))
    try {
      const src = join(tmp, 'sources.json')
      writeFileSync(src, JSON.stringify([{ point: '违约责任认定', citation: '《民法典》第577条' }]))
      const { stdout } = await execFileP(process.execPath,
        [join(LEGAL, 'lexctl.ts'), 'research', '--query', '违约责任', '--sources', src, '--vault', VAULT, '--json'],
        { timeout: 60_000 })
      const r = JSON.parse(stdout) as { blocked: boolean }
      expect(r.blocked).toBe(false)
    } finally { rmSync(tmp, { recursive: true, force: true }) }
  }, 75_000)

  it('draft CLI → exit 0 + 核查门结果', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'lexccl-s37d-'))
    try {
      const cl = join(tmp, 'clauses.json')
      writeFileSync(cl, JSON.stringify([{ heading: '违约责任', body: '支付违约金', citation: '《民法典》第577条' }]))
      const { stdout } = await execFileP(process.execPath,
        [join(LEGAL, 'lexctl.ts'), 'draft', '--clauses', cl, '--title', '保密协议', '--vault', VAULT, '--json'],
        { timeout: 60_000 })
      expect((JSON.parse(stdout) as { blocked: boolean }).blocked).toBe(false)
    } finally { rmSync(tmp, { recursive: true, force: true }) }
  }, 75_000)

  it('redline CLI → exit 0 + 核查门结果', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'lexccl-s37r-'))
    try {
      const oldF = join(tmp, 'old.docx'); writeFileSync(oldF, await buildDocx({ bodyChildren: [para('第一条 违约责任'), para('支付违约金十万元。')] }))
      const newF = join(tmp, 'new.docx'); writeFileSync(newF, await buildDocx({ bodyChildren: [para('第一条 违约责任'), para('支付违约金二十万元，依据《民法典》第577条。')] }))
      const { stdout } = await execFileP(process.execPath,
        [join(LEGAL, 'lexctl.ts'), 'redline', '--old', oldF, '--new', newF, '--vault', VAULT, '--json'],
        { timeout: 60_000 })
      const r = JSON.parse(stdout) as { blocked: boolean; changes: unknown[] }
      expect(r.blocked).toBe(false)
      expect(r.changes.length).toBeGreaterThan(0)
    } finally { rmSync(tmp, { recursive: true, force: true }) }
  }, 75_000)
})
