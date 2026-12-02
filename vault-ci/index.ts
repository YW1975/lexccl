/**
 * vault CI 入口：runVaultCheck(dir) → {diagnostics, ok}。
 * ok = 无 error（warning 不阻塞）；exit 语义由 CLI 层映射 0/1。
 */

import { runAllChecks } from './checks.ts'
import { loadVault, type Diagnostic } from './loadVault.ts'

export interface VaultCheckResult {
  diagnostics: Diagnostic[]
  errorCount: number
  warningCount: number
  nodeCount: number
  edgeCount: number
  ok: boolean
}

export function runVaultCheck(vaultDir: string): VaultCheckResult {
  const vault = loadVault(vaultDir)
  const diagnostics = runAllChecks(vault)
  const errorCount = diagnostics.filter(d => d.severity === 'error').length
  const warningCount = diagnostics.filter(d => d.severity === 'warning').length
  return {
    diagnostics,
    errorCount,
    warningCount,
    nodeCount: vault.nodes.length,
    edgeCount: vault.edges.length,
    ok: errorCount === 0,
  }
}

export { loadVault, runAllChecks }
export type { Diagnostic }
export {
  checkDeadLinks,
  checkSnapshotHashes,
  checkStaleReferences,
  checkVersionAmbiguity,
  checkOrphans,
  checkConfirmedEvidence,
} from './checks.ts'
