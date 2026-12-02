/** 读 S3-2 graph.json（S3-3 查询层入口） */
import { readFileSync } from 'node:fs'
import type { GraphJson } from '../build/compile.ts'

export function loadGraph(path: string): GraphJson {
  return JSON.parse(readFileSync(path, 'utf-8')) as GraphJson
}
