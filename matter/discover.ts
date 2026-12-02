/**
 * MATTER.md 目录发现：从 cwd 向上走目录树找最近的 MATTER.md（FR-5.6）。
 * 语义对齐 CLAUDE.md 的项目发现逻辑；无 matter → null（不抛错，非 matter 场景零干扰）。
 */

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parseNodeMarkdown } from '../vault-schema/frontmatter.ts'
import { MatterFrontmatterSchema, type MatterFrontmatter } from './schema.ts'

export interface LoadedMatter {
  dir: string
  frontmatter: MatterFrontmatter
  body: string
  raw: string
}

/** 向上发现最近含 MATTER.md 的目录；到根/home 为止 */
export function findMatterDir(cwd: string): string | null {
  let dir = resolve(cwd)
  for (;;) {
    if (existsSync(join(dir, 'MATTER.md'))) return dir
    const parent = dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}

/** 加载并校验 MATTER.md；schema 失败抛错（fail-closed——坏 matter 文件必须显性暴露） */
export function loadMatter(matterDir: string): LoadedMatter {
  const raw = readFileSync(join(matterDir, 'MATTER.md'), 'utf-8')
  const { frontmatter, body } = parseNodeMarkdown(raw)
  const parsed = MatterFrontmatterSchema.safeParse(frontmatter)
  if (!parsed.success) {
    throw new Error(
      `MATTER.md schema 校验失败（${matterDir}）: ${parsed.error.issues
        .map(i => `${i.path.join('.')}: ${i.message}`)
        .join('; ')}`,
    )
  }
  return { dir: matterDir, frontmatter: parsed.data, body, raw }
}
