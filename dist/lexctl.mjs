#!/usr/bin/env node
var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// vault-schema/normalize.ts
import { createHash } from "node:crypto";
function normalizeLegalText(text) {
  return text.normalize("NFKC").replace(/\s+/g, "");
}
function computeSnapshotHash(text) {
  return "sha256:" + createHash("sha256").update(normalizeLegalText(text)).digest("hex");
}
var init_normalize = __esm({
  "vault-schema/normalize.ts"() {
    "use strict";
  }
});

// vault-schema/chineseNumeral.ts
function parseChineseNumeral(s) {
  let total = 0;
  let current = 0;
  for (const ch of s) {
    if (ch in CN_DIGITS) {
      current = CN_DIGITS[ch];
    } else if (ch in CN_UNITS) {
      const unit = CN_UNITS[ch];
      total += (current === 0 ? 1 : current) * unit;
      current = 0;
    } else {
      throw new Error(`\u65E0\u6CD5\u89E3\u6790\u4E2D\u6587\u6570\u5B57\u5B57\u7B26 "${ch}"\uFF08${s}\uFF09`);
    }
  }
  return total + current;
}
function parseCnOrArabic(s) {
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  return parseChineseNumeral(s);
}
var CN_DIGITS, CN_UNITS, CN_NUMERAL_CHARS;
var init_chineseNumeral = __esm({
  "vault-schema/chineseNumeral.ts"() {
    "use strict";
    CN_DIGITS = {
      \u96F6: 0,
      \u4E00: 1,
      \u4E8C: 2,
      \u4E09: 3,
      \u56DB: 4,
      \u4E94: 5,
      \u516D: 6,
      \u4E03: 7,
      \u516B: 8,
      \u4E5D: 9
    };
    CN_UNITS = { \u5341: 10, \u767E: 100, \u5343: 1e3 };
    CN_NUMERAL_CHARS = "\u96F6\u4E00\u4E8C\u4E09\u56DB\u4E94\u516D\u4E03\u516B\u4E5D\u5341\u767E\u5343";
  }
});

// vault-ci/checks.ts
function checkDeadLinks(v) {
  const out = [];
  const ids = new Set(v.nodes.map((n) => n.frontmatter.id));
  for (const e of v.edges) {
    for (const [end, id] of [["from", e.from], ["to", e.to]]) {
      if (!ids.has(id)) {
        out.push({
          severity: "error",
          check: "dead-link",
          file: `edges(${e.id})`,
          message: `\u8FB9 ${e.id} \u7684 ${end} \u6307\u5411\u4E0D\u5B58\u5728\u8282\u70B9: ${id}`
        });
      }
    }
  }
  for (const n of v.nodes) {
    for (const m of n.body.matchAll(/\[\[([^\]]+)\]\]/g)) {
      const target = m[1].trim();
      if (!ids.has(target)) {
        out.push({
          severity: "error",
          check: "dead-link",
          file: n.relPath,
          message: `\u6B63\u6587 wikilink \u60AC\u7A7A: [[${target}]]`
        });
      }
    }
  }
  return out;
}
function checkSnapshotHashes(v) {
  const out = [];
  for (const n of v.nodes) {
    const actual = computeSnapshotHash(n.body);
    if (actual !== n.frontmatter.snapshot_hash) {
      out.push({
        severity: "error",
        check: "hash-mismatch",
        file: n.relPath,
        message: `snapshot_hash \u4E0E\u6B63\u6587\u4E0D\u7B26\uFF08\u58F0\u660E ${n.frontmatter.snapshot_hash.slice(0, 20)}\u2026\uFF0C\u5B9E\u9645 ${actual.slice(0, 20)}\u2026\uFF09`
      });
    }
  }
  return out;
}
function checkStaleReferences(v) {
  const out = [];
  const inactive = new Map(
    v.nodes.filter((n) => n.frontmatter.status === "repealed" || n.frontmatter.status === "amended").map((n) => [n.frontmatter.id, n.frontmatter.status])
  );
  for (const e of v.edges) {
    if (e.state !== "confirmed") continue;
    if (TRANSITION_RELS.has(e.rel)) continue;
    const status = inactive.get(e.to);
    if (status) {
      out.push({
        severity: "error",
        check: "inactive-still-cited",
        file: `edges(${e.id})`,
        message: `confirmed \u8FB9 ${e.id} \u4ECD\u5F15\u7528 ${status} \u8282\u70B9 ${e.to}\uFF0C\u4E14\u672A\u6807 stale`
      });
    }
  }
  return out;
}
function checkVersionAmbiguity(v) {
  const out = [];
  const bySlug = /* @__PURE__ */ new Map();
  for (const n of v.nodes) {
    const slug = n.frontmatter.id.split("@")[0];
    const list = bySlug.get(slug) ?? [];
    list.push({
      id: n.frontmatter.id,
      from: n.frontmatter.effective_from,
      to: n.frontmatter.effective_to,
      file: n.relPath
    });
    bySlug.set(slug, list);
  }
  for (const [slug, versions] of bySlug) {
    if (versions.length < 2) continue;
    const sorted = [...versions].sort((a, b) => a.from.localeCompare(b.from));
    for (let i = 0; i < sorted.length - 1; i++) {
      const cur = sorted[i];
      const next = sorted[i + 1];
      if (cur.to === null || cur.to >= next.from) {
        out.push({
          severity: "error",
          check: "version-ambiguity",
          file: cur.file,
          message: `slug=${slug} \u7248\u672C\u533A\u95F4\u91CD\u53E0\uFF1A${cur.id}\uFF08\u81F3 ${cur.to ?? "\u73B0\u884C"}\uFF09\u4E0E ${next.id}\uFF08\u8D77 ${next.from}\uFF09\u65E0\u6CD5\u6309\u57FA\u51C6\u65E5\u6D88\u6B67`
        });
      }
    }
  }
  return out;
}
function checkOrphans(v) {
  const out = [];
  const linked = /* @__PURE__ */ new Set();
  for (const e of v.edges) {
    linked.add(e.from);
    linked.add(e.to);
  }
  for (const n of v.nodes) {
    if (n.frontmatter.tier === "B" && !linked.has(n.frontmatter.id)) {
      out.push({
        severity: "warning",
        check: "orphan",
        file: n.relPath,
        message: `Tier B \u5B64\u513F\u8282\u70B9\uFF08\u65E0\u4EFB\u4F55\u8FB9\uFF09: ${n.frontmatter.id}`
      });
    }
  }
  return out;
}
function checkConfirmedEvidence(v) {
  const out = [];
  for (const e of v.edges) {
    if (e.state === "confirmed" && (!e.evidence.quote || e.evidence.quote.trim() === "")) {
      out.push({
        severity: "error",
        check: "confirmed-no-quote",
        file: `edges(${e.id})`,
        message: `confirmed \u8FB9 ${e.id} \u7F3A evidence.quote\uFF08FR-6.3 \u6EAF\u6E90\uFF09`
      });
    }
  }
  return out;
}
function runAllChecks(v) {
  return [
    ...v.loadDiagnostics,
    ...checkDeadLinks(v),
    ...checkSnapshotHashes(v),
    ...checkStaleReferences(v),
    ...checkVersionAmbiguity(v),
    ...checkOrphans(v),
    ...checkConfirmedEvidence(v)
  ];
}
var TRANSITION_RELS;
var init_checks = __esm({
  "vault-ci/checks.ts"() {
    "use strict";
    init_normalize();
    TRANSITION_RELS = /* @__PURE__ */ new Set(["amends", "repeals"]);
  }
});

// vault-schema/nodeId.ts
function isValidCalendarDate(iso) {
  const d = /* @__PURE__ */ new Date(iso + "T00:00:00Z");
  if (Number.isNaN(d.getTime())) return false;
  return d.toISOString().slice(0, 10) === iso;
}
function isNodeId(value) {
  const m = value.match(NODE_ID_RE);
  return m !== null && isValidCalendarDate(m[2]);
}
function parseNodeId(value) {
  const m = value.match(NODE_ID_RE);
  if (!m || !isValidCalendarDate(m[2])) {
    throw new Error(
      `\u975E\u6CD5\u8282\u70B9 id: "${value}"\uFF08\u8981\u6C42 <slug>@<YYYY-MM-DD>\uFF0Cslug \u4E3A\u5C0F\u5199\u5B57\u6BCD/\u6570\u5B57/\u8FDE\u5B57\u7B26\uFF09`
    );
  }
  return { slug: m[1], versionDate: m[2] };
}
var NODE_ID_RE;
var init_nodeId = __esm({
  "vault-schema/nodeId.ts"() {
    "use strict";
    NODE_ID_RE = /^([a-z0-9][a-z0-9-]*)@(\d{4}-\d{2}-\d{2})$/;
  }
});

// vault-schema/edge.ts
var edge_exports = {};
__export(edge_exports, {
  EDGE_CONFIDENCES: () => EDGE_CONFIDENCES,
  EDGE_RELS: () => EDGE_RELS,
  EDGE_STATES: () => EDGE_STATES,
  EdgeRecordSchema: () => EdgeRecordSchema,
  parseEdgeJsonl: () => parseEdgeJsonl
});
import { z } from "zod";
function parseEdgeJsonl(content) {
  const records = [];
  const lines = content.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line === "") continue;
    let raw;
    try {
      raw = JSON.parse(line);
    } catch {
      throw new Error(`edges JSONL \u7B2C ${i + 1} \u884C\u4E0D\u662F\u5408\u6CD5 JSON`);
    }
    const parsed = EdgeRecordSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(
        `edges JSONL \u7B2C ${i + 1} \u884C schema \u6821\u9A8C\u5931\u8D25: ${parsed.error.issues.map((e) => `${e.path.join(".")}: ${e.message}`).join("; ")}`
      );
    }
    records.push(parsed.data);
  }
  return records;
}
var EDGE_RELS, EDGE_STATES, EDGE_CONFIDENCES, isoDate, nodeIdField, EdgeRecordSchema;
var init_edge = __esm({
  "vault-schema/edge.ts"() {
    "use strict";
    init_nodeId();
    EDGE_RELS = [
      "cites",
      "amends",
      "repeals",
      "overrules",
      "interprets",
      "applies",
      "excludes",
      "conflicts"
    ];
    EDGE_STATES = ["inferred", "confirmed", "rejected", "stale"];
    EDGE_CONFIDENCES = ["extracted", "inferred", "ambiguous"];
    isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "\u65E5\u671F\u987B\u4E3A YYYY-MM-DD");
    nodeIdField = z.string().refine(isNodeId, { message: "\u987B\u4E3A <slug>@<YYYY-MM-DD> \u683C\u5F0F\u7684\u8282\u70B9 id" });
    EdgeRecordSchema = z.object({
      id: z.string().regex(/^e-[a-z0-9][a-z0-9-]*$/, "\u8FB9 id \u987B\u4E3A e-<hash/slug> \u683C\u5F0F"),
      from: nodeIdField,
      to: nodeIdField,
      rel: z.enum(EDGE_RELS),
      state: z.enum(EDGE_STATES),
      confidence: z.enum(EDGE_CONFIDENCES),
      evidence: z.object({
        quote: z.string().min(1, "evidence.quote \u4E0D\u80FD\u4E3A\u7A7A\uFF08FR-6.3 \u6EAF\u6E90\uFF09"),
        locator: z.string().min(1),
        hash: z.string().regex(/^sha256:[0-9a-f]{64}$/).optional()
      }).strict(),
      created_by: z.string().min(1),
      confirmed_by: z.string().min(1).optional(),
      confirmed_at: isoDate.optional(),
      valid_from: isoDate,
      valid_to: isoDate.nullable()
    }).strict().superRefine((edge, ctx) => {
      if (edge.state === "confirmed" || edge.state === "rejected") {
        if (!edge.confirmed_by) {
          ctx.addIssue({
            code: "custom",
            path: ["confirmed_by"],
            message: `state=${edge.state} \u7684\u8FB9\u987B\u5E26 confirmed_by\uFF08\u4EBA\u5DE5\u88C1\u51B3\u7559\u75D5\uFF09`
          });
        }
        if (!edge.confirmed_at) {
          ctx.addIssue({
            code: "custom",
            path: ["confirmed_at"],
            message: `state=${edge.state} \u7684\u8FB9\u987B\u5E26 confirmed_at`
          });
        }
      }
      if (edge.valid_to !== null && edge.valid_to < edge.valid_from) {
        ctx.addIssue({
          code: "custom",
          path: ["valid_to"],
          message: "valid_to \u4E0D\u5F97\u65E9\u4E8E valid_from"
        });
      }
      if (edge.from === edge.to) {
        ctx.addIssue({
          code: "custom",
          path: ["to"],
          message: "\u4E0D\u5141\u8BB8\u81EA\u73AF\u8FB9\uFF08from === to\uFF09"
        });
      }
    });
  }
});

// vault-schema/frontmatter.ts
import { parse as parseYaml } from "yaml";
function parseNodeMarkdown(content) {
  const m = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) {
    throw new Error("\u8282\u70B9\u6587\u4EF6\u7F3A\u5C11 frontmatter\uFF08\u987B\u4EE5 --- \u5305\u88F9 YAML \u5934\uFF09");
  }
  let frontmatter;
  try {
    frontmatter = parseYaml(m[1]);
  } catch (err) {
    throw new Error(`frontmatter YAML \u89E3\u6790\u5931\u8D25: ${err.message}`);
  }
  return { frontmatter, body: m[2].trim() };
}
var init_frontmatter = __esm({
  "vault-schema/frontmatter.ts"() {
    "use strict";
  }
});

// vault-schema/node.ts
import { z as z2 } from "zod";
var NODE_TYPES, NODE_STATUSES, isoDate2, nodeIdField2, NodeFrontmatterSchema;
var init_node = __esm({
  "vault-schema/node.ts"() {
    "use strict";
    init_nodeId();
    NODE_TYPES = [
      "statute-article",
      "regulation",
      "judicial-interpretation",
      "case",
      "clause",
      "template",
      "matter-doc"
    ];
    NODE_STATUSES = ["effective", "amended", "repealed", "draft"];
    isoDate2 = z2.string().regex(/^\d{4}-\d{2}-\d{2}$/, "\u65E5\u671F\u987B\u4E3A YYYY-MM-DD");
    nodeIdField2 = z2.string().refine(isNodeId, { message: "id \u987B\u4E3A <slug>@<YYYY-MM-DD> \u683C\u5F0F" });
    NodeFrontmatterSchema = z2.object({
      id: nodeIdField2,
      type: z2.enum(NODE_TYPES),
      title: z2.string().min(1, "title \u4E0D\u80FD\u4E3A\u7A7A"),
      tier: z2.enum(["A", "B"]),
      source: z2.string().min(1, "source \u4E0D\u80FD\u4E3A\u7A7A"),
      source_url: z2.string().url("source_url \u987B\u4E3A\u5408\u6CD5 URL"),
      effective_from: isoDate2,
      effective_to: isoDate2.nullable(),
      status: z2.enum(NODE_STATUSES),
      jurisdiction: z2.string().regex(/^CN-.+$/, "jurisdiction \u987B\u4E3A CN-national \u6216 CN-<\u7701>"),
      snapshot_hash: z2.string().regex(/^sha256:[0-9a-f]{64}$/, "snapshot_hash \u987B\u4E3A sha256:<64\u4F4Dhex>"),
      supersedes: nodeIdField2.optional(),
      // Tier B 扩展（D2.1 末段）
      pointer: z2.boolean().optional(),
      verified_at: isoDate2.optional()
    }).strict().superRefine((node, ctx) => {
      if (!isNodeId(node.id)) return;
      const { versionDate } = parseNodeId(node.id);
      if (versionDate !== node.effective_from) {
        ctx.addIssue({
          code: "custom",
          path: ["effective_from"],
          message: `effective_from\uFF08${node.effective_from}\uFF09\u987B\u7B49\u4E8E id \u4E2D\u7684\u7248\u672C\u751F\u6548\u65E5\uFF08${versionDate}\uFF09`
        });
      }
      if (node.effective_to !== null && node.effective_to < node.effective_from) {
        ctx.addIssue({
          code: "custom",
          path: ["effective_to"],
          message: "effective_to \u4E0D\u5F97\u65E9\u4E8E effective_from"
        });
      }
      if ((node.status === "amended" || node.status === "repealed") && node.effective_to === null) {
        ctx.addIssue({
          code: "custom",
          path: ["effective_to"],
          message: `status=${node.status} \u7684\u8282\u70B9 effective_to \u4E0D\u5F97\u4E3A null`
        });
      }
      if (node.tier === "B") {
        if (node.pointer !== true) {
          ctx.addIssue({
            code: "custom",
            path: ["pointer"],
            message: "Tier B \u8282\u70B9\u987B\u58F0\u660E pointer: true"
          });
        }
        if (!node.verified_at) {
          ctx.addIssue({
            code: "custom",
            path: ["verified_at"],
            message: "Tier B \u8282\u70B9\u987B\u5E26 verified_at\uFF08\u5916\u90E8\u6838\u9A8C\u65F6\u95F4\uFF09"
          });
        }
      } else if (node.pointer === true) {
        ctx.addIssue({
          code: "custom",
          path: ["pointer"],
          message: "Tier A \u8282\u70B9\u4E0D\u5F97\u58F0\u660E pointer: true"
        });
      }
    });
  }
});

// vault-ci/loadVault.ts
import { readdirSync, readFileSync as readFileSync3 } from "node:fs";
import { join as join3 } from "node:path";
function listFiles(dir, ext) {
  try {
    return readdirSync(dir, { recursive: true, encoding: "utf-8" }).filter((f) => f.endsWith(ext)).map((f) => join3(dir, f));
  } catch {
    return [];
  }
}
function loadVault(vaultDir) {
  const nodes = [];
  const edges = [];
  const loadDiagnostics = [];
  const rel = (abs) => abs.slice(vaultDir.length + 1);
  for (const tier of ["tier-a", "tier-b"]) {
    for (const f of listFiles(join3(vaultDir, tier), ".md")) {
      try {
        const { frontmatter, body } = parseNodeMarkdown(readFileSync3(f, "utf-8"));
        const parsed = NodeFrontmatterSchema.safeParse(frontmatter);
        if (!parsed.success) {
          for (const issue of parsed.error.issues) {
            loadDiagnostics.push({
              severity: "error",
              check: "schema",
              file: rel(f),
              message: `\u5B57\u6BB5 ${issue.path.join(".") || "(root)"}: ${issue.message}`
            });
          }
          continue;
        }
        nodes.push({ frontmatter: parsed.data, body, relPath: rel(f) });
      } catch (err) {
        loadDiagnostics.push({
          severity: "error",
          check: "schema",
          file: rel(f),
          message: err.message
        });
      }
    }
  }
  for (const f of listFiles(join3(vaultDir, "edges"), ".jsonl")) {
    const lines = readFileSync3(f, "utf-8").split("\n");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line === "") continue;
      try {
        const raw = JSON.parse(line);
        const parsed = EdgeRecordSchema.safeParse(raw);
        if (!parsed.success) {
          loadDiagnostics.push({
            severity: "error",
            check: "schema",
            file: `${rel(f)}:${i + 1}`,
            message: parsed.error.issues.map((e) => `${e.path.join(".")}: ${e.message}`).join("; ")
          });
          continue;
        }
        edges.push(parsed.data);
      } catch {
        loadDiagnostics.push({
          severity: "error",
          check: "schema",
          file: `${rel(f)}:${i + 1}`,
          message: "\u975E\u6CD5 JSON \u884C"
        });
      }
    }
  }
  return { nodes, edges, loadDiagnostics };
}
var init_loadVault = __esm({
  "vault-ci/loadVault.ts"() {
    "use strict";
    init_edge();
    init_frontmatter();
    init_node();
  }
});

// vault-ci/index.ts
var vault_ci_exports = {};
__export(vault_ci_exports, {
  checkConfirmedEvidence: () => checkConfirmedEvidence,
  checkDeadLinks: () => checkDeadLinks,
  checkOrphans: () => checkOrphans,
  checkSnapshotHashes: () => checkSnapshotHashes,
  checkStaleReferences: () => checkStaleReferences,
  checkVersionAmbiguity: () => checkVersionAmbiguity,
  loadVault: () => loadVault,
  runAllChecks: () => runAllChecks,
  runVaultCheck: () => runVaultCheck
});
function runVaultCheck(vaultDir) {
  const vault = loadVault(vaultDir);
  const diagnostics = runAllChecks(vault);
  const errorCount = diagnostics.filter((d) => d.severity === "error").length;
  const warningCount = diagnostics.filter((d) => d.severity === "warning").length;
  return {
    diagnostics,
    errorCount,
    warningCount,
    nodeCount: vault.nodes.length,
    edgeCount: vault.edges.length,
    ok: errorCount === 0
  };
}
var init_vault_ci = __esm({
  "vault-ci/index.ts"() {
    "use strict";
    init_checks();
    init_loadVault();
    init_checks();
  }
});

// citation/extractor/lawNames.ts
function looksLikeJudicialInterpretation(lawName) {
  return /最高人民法院|最高人民检察院/.test(lawName) && /解释|规定|批复|纪要/.test(lawName);
}
function resolveLawSlug(lawName, map = DEFAULT_LAW_SLUGS) {
  if (map[lawName]) return map[lawName];
  const stripped = lawName.replace(/^中华人民共和国/, "");
  if (map[stripped]) return map[stripped];
  return null;
}
var DEFAULT_LAW_SLUGS;
var init_lawNames = __esm({
  "citation/extractor/lawNames.ts"() {
    "use strict";
    DEFAULT_LAW_SLUGS = {
      \u4E2D\u534E\u4EBA\u6C11\u5171\u548C\u56FD\u6C11\u6CD5\u5178: "minfadian",
      \u6C11\u6CD5\u5178: "minfadian",
      \u4E2D\u534E\u4EBA\u6C11\u5171\u548C\u56FD\u516C\u53F8\u6CD5: "gongsifa",
      \u516C\u53F8\u6CD5: "gongsifa",
      \u4E2D\u534E\u4EBA\u6C11\u5171\u548C\u56FD\u5408\u540C\u6CD5: "hetongfa",
      \u5408\u540C\u6CD5: "hetongfa",
      // prod-import-core-laws 批量入库同步（slug 对齐 legal/vault 导入产物）
      \u4E2D\u534E\u4EBA\u6C11\u5171\u548C\u56FD\u52B3\u52A8\u5408\u540C\u6CD5: "laodonghetongfa",
      \u52B3\u52A8\u5408\u540C\u6CD5: "laodonghetongfa",
      \u4E2D\u534E\u4EBA\u6C11\u5171\u548C\u56FD\u52B3\u52A8\u6CD5: "laodongfa",
      \u52B3\u52A8\u6CD5: "laodongfa",
      \u4E2D\u534E\u4EBA\u6C11\u5171\u548C\u56FD\u4E2A\u4EBA\u4FE1\u606F\u4FDD\u62A4\u6CD5: "gerenxinxi-baohufa",
      \u4E2A\u4EBA\u4FE1\u606F\u4FDD\u62A4\u6CD5: "gerenxinxi-baohufa",
      \u4E2D\u534E\u4EBA\u6C11\u5171\u548C\u56FD\u6C11\u4E8B\u8BC9\u8BBC\u6CD5: "minshisusongfa",
      \u6C11\u4E8B\u8BC9\u8BBC\u6CD5: "minshisusongfa",
      "\u6700\u9AD8\u4EBA\u6C11\u6CD5\u9662\u5173\u4E8E\u9002\u7528\u3008\u4E2D\u534E\u4EBA\u6C11\u5171\u548C\u56FD\u6C11\u6CD5\u5178\u3009\u5408\u540C\u7F16\u901A\u5219\u82E5\u5E72\u95EE\u9898\u7684\u89E3\u91CA": "sifajieshi-hetong",
      "\u6700\u9AD8\u4EBA\u6C11\u6CD5\u9662\u5173\u4E8E\u9002\u7528\u3008\u6C11\u6CD5\u5178\u3009\u5408\u540C\u7F16\u901A\u5219\u82E5\u5E72\u95EE\u9898\u7684\u89E3\u91CA": "sifajieshi-hetong",
      \u6700\u9AD8\u4EBA\u6C11\u6CD5\u9662\u5173\u4E8E\u5BA1\u7406\u4E70\u5356\u5408\u540C\u7EA0\u7EB7\u6848\u4EF6\u9002\u7528\u6CD5\u5F8B\u95EE\u9898\u7684\u89E3\u91CA: "sifajieshi-maimai"
    };
  }
});

// citation/extractor/extractor.ts
var extractor_exports = {};
__export(extractor_exports, {
  extractCitations: () => extractCitations
});
function toArticleRef(m) {
  const numRaw = m[3];
  if (!numRaw) return void 0;
  const zhiSuffix = m[5];
  const ref = {
    num: String(parseCnOrArabic(numRaw)) + (zhiSuffix ? `\u4E4B${parseCnOrArabic(zhiSuffix)}` : "")
  };
  if (m[6]) ref.kuan = parseCnOrArabic(m[6]);
  if (m[7]) ref.xiang = parseCnOrArabic(m[7]);
  return ref;
}
function extractCitations(text, opts = {}) {
  const out = [];
  STATUTE_RE.lastIndex = 0;
  let m;
  while ((m = STATUTE_RE.exec(text)) !== null) {
    const lawName = m[1].replace(/\s+/g, "");
    if (!LAW_TITLE_HINT.test(lawName)) continue;
    const article = toArticleRef(m);
    const kind = looksLikeJudicialInterpretation(lawName) ? "judicial-interpretation" : "statute";
    const slugBase = resolveLawSlug(lawName, opts.lawSlugs);
    const emit = (art, raw, offset) => {
      out.push({
        raw: raw.trim(),
        kind,
        lawName,
        normalized_slug: slugBase && art ? `${slugBase}-${art.num.split("\u4E4B")[0]}` : null,
        ...art ? { article: art } : {},
        offset
      });
    };
    emit(article, m[0], m.index);
    if (article) {
      let cursor = STATUTE_RE.lastIndex;
      let fm;
      while ((fm = text.slice(cursor).match(FOLLOWON_RE)) !== null) {
        const fake = [fm[0], "", fm[1], fm[2], fm[3], fm[4], fm[5], fm[6]];
        const followArt = toArticleRef(fake);
        if (!followArt) break;
        const artStart = cursor + fm[0].indexOf("\u7B2C");
        emit(followArt, fm[1], artStart);
        cursor += fm[0].length;
      }
      STATUTE_RE.lastIndex = cursor;
    }
  }
  CASE_RE.lastIndex = 0;
  while ((m = CASE_RE.exec(text)) !== null) {
    out.push({
      raw: m[0],
      kind: "case",
      lawName: null,
      normalized_slug: null,
      // 案号 → vault slug 的解析归 S1-5（外部核验入账本）
      caseNumber: m[0],
      offset: m.index
    });
  }
  GUIDING_RE.lastIndex = 0;
  while ((m = GUIDING_RE.exec(text)) !== null) {
    const no = parseCnOrArabic(m[1]);
    out.push({
      raw: m[0],
      kind: "guiding-case",
      lawName: null,
      normalized_slug: `zhidao-anli-${no}`,
      // 编号确定性映射
      guidingCaseNo: no,
      offset: m.index
    });
  }
  return out.sort((a, b) => a.offset - b.offset);
}
var NUM, LAW_NAME, ARTICLE, STATUTE_RE, FOLLOWON_RE, CASE_RE, GUIDING_RE, LAW_TITLE_HINT;
var init_extractor = __esm({
  "citation/extractor/extractor.ts"() {
    "use strict";
    init_chineseNumeral();
    init_lawNames();
    NUM = `[0-9${CN_NUMERAL_CHARS}]+`;
    LAW_NAME = `\u300A((?:[^\u300A\u300B\u3008\u3009]|\u3008[^\u3008\u3009]*\u3009)+)\u300B`;
    ARTICLE = `\u7B2C(${NUM})\u6761(\u4E4B(${NUM}))?(?:\u7B2C(${NUM})\u6B3E)?(?:\u7B2C(${NUM})\u9879)?`;
    STATUTE_RE = new RegExp(`${LAW_NAME}\\s*(${ARTICLE})?`, "g");
    FOLLOWON_RE = new RegExp(`^\\s*(?:\u4E0E|\u3001|\u548C|\u53CA|\u4EE5\u53CA|\u6216\u8005|\u6216|\u81F3)\\s*(${ARTICLE})`);
    CASE_RE = /[（(](\d{4})[)）]([一-龥]{1,8}\d{0,4})(民初|民终|民再|民申|刑初|刑终|行初|行终|执|民特|商初|商终)(\d+)号/g;
    GUIDING_RE = new RegExp(`\u6307\u5BFC(?:\u6027)?\u6848\u4F8B\u7B2C?(${NUM})\u53F7`, "g");
    LAW_TITLE_HINT = /(法|条例|解释|规定|批复|纪要|细则|办法|决定|宪法|法典)$|(解释|规定|批复|纪要)（?/;
  }
});

// citation/gate/external.ts
function createTierBNode(citation, hit, verifiedAt) {
  const slug = citation.normalized_slug ?? hit.slug;
  const body = `\uFF08\u5173\u952E\u6BB5\u843D\u5FEB\u7167\uFF09${hit.excerpt}`;
  const typeByKind = {
    statute: "statute-article",
    "judicial-interpretation": "judicial-interpretation",
    case: "case",
    "guiding-case": "case"
  };
  return {
    relPath: `tier-b/\u5916\u90E8\u6838\u9A8C/${slug}.md`,
    frontmatter: {
      id: `${slug}@${hit.effectiveFrom}`,
      type: typeByKind[citation.kind] ?? "statute-article",
      title: hit.title,
      tier: "B",
      source: hit.source,
      source_url: hit.sourceUrl,
      effective_from: hit.effectiveFrom,
      effective_to: null,
      status: "effective",
      jurisdiction: hit.jurisdiction ?? "CN-national",
      snapshot_hash: computeSnapshotHash(body),
      pointer: true,
      verified_at: verifiedAt
    },
    body
  };
}
var FailClosedVerifier;
var init_external = __esm({
  "citation/gate/external.ts"() {
    "use strict";
    init_normalize();
    FailClosedVerifier = class {
      async verify(_c) {
        return { found: false };
      }
    };
  }
});

// citation/gate/resolve.ts
function resolveCitation(index, slug, baseDate) {
  const versions = index.versionsBySlug.get(slug);
  if (!versions || versions.length === 0) return { status: "miss" };
  for (const v of versions) {
    if (v.from <= baseDate && (v.to === null || baseDate <= v.to)) {
      return { status: "hit", nodeId: v.node.frontmatter.id };
    }
  }
  const latest = versions[versions.length - 1];
  return {
    status: "expired",
    nearestId: latest.node.frontmatter.id,
    reason: `\u57FA\u51C6\u65E5 ${baseDate} \u4E0D\u5728 ${slug} \u4EFB\u4F55\u7248\u672C\u7684\u751F\u6548\u533A\u95F4\u5185\uFF08\u6700\u8FD1\u7248\u672C ${latest.node.frontmatter.id}\uFF0C\u72B6\u6001 ${latest.node.frontmatter.status}\uFF0C\u533A\u95F4\u81F3 ${latest.to ?? "\u73B0\u884C"}\uFF09`
  };
}
var init_resolve = __esm({
  "citation/gate/resolve.ts"() {
    "use strict";
  }
});

// citation/gate/vaultIndex.ts
function buildVaultIndex(vaultDir) {
  const { nodes } = loadVault(vaultDir);
  const versionsBySlug = /* @__PURE__ */ new Map();
  const normalizedBodyById = /* @__PURE__ */ new Map();
  const nodeById = /* @__PURE__ */ new Map();
  for (const n of nodes) {
    const { slug } = parseNodeId(n.frontmatter.id);
    const list = versionsBySlug.get(slug) ?? [];
    list.push({ node: n, from: n.frontmatter.effective_from, to: n.frontmatter.effective_to });
    versionsBySlug.set(slug, list);
    normalizedBodyById.set(n.frontmatter.id, normalizeLegalText(n.body));
    nodeById.set(n.frontmatter.id, n);
  }
  for (const list of versionsBySlug.values()) {
    list.sort((a, b) => a.from.localeCompare(b.from));
  }
  return { versionsBySlug, normalizedBodyById, nodeById, nodeCount: nodes.length };
}
var init_vaultIndex = __esm({
  "citation/gate/vaultIndex.ts"() {
    "use strict";
    init_nodeId();
    init_normalize();
    init_loadVault();
  }
});

// citation/gate/gate.ts
var gate_exports = {};
__export(gate_exports, {
  runCiteCheck: () => runCiteCheck
});
import { mkdirSync as mkdirSync2, writeFileSync as writeFileSync2 } from "node:fs";
import { dirname as dirname2, join as join4 } from "node:path";
function attachQuote(text, citation) {
  const tail = text.slice(citation.offset + citation.raw.length, citation.offset + citation.raw.length + 400);
  const m = tail.match(/^[\s]*(?:规定|指出|载明|明确)?[\s：:]{0,4}[“"「]([^”"」]+)[”"」]/);
  return m ? m[1] : null;
}
function quoteVerdict(normalizedBody, quote) {
  const normalizedQuote = normalizeLegalText(quote);
  if (normalizedBody.includes(normalizedQuote)) return "ok";
  const segments = normalizedQuote.split(/…+|\.{3,}/).filter((s) => s.length > 0);
  if (segments.length > 1 && segments.every((s) => normalizedBody.includes(s))) return "excerpt";
  return "mismatch";
}
async function runCiteCheck(text, opts) {
  const index = opts.index ?? buildVaultIndex(opts.vaultDir);
  const verifier = opts.verifier ?? new FailClosedVerifier();
  const citations = extractCitations(text);
  const violations = [];
  const tierBCreated = [];
  let hits = 0;
  let external = 0;
  for (const c of citations) {
    let nodeId = null;
    if (c.normalized_slug) {
      const r = resolveCitation(index, c.normalized_slug, opts.baseDate);
      if (r.status === "hit") {
        nodeId = r.nodeId;
        hits++;
      } else if (r.status === "expired") {
        violations.push({
          citation: c,
          rule: "temporal",
          severity: "block",
          reason: `\u65F6\u6548\u8FDD\u89C4\uFF1A${r.reason}`,
          offset: c.offset
        });
        continue;
      }
    }
    if (nodeId === null) {
      external++;
      let found = false;
      try {
        const vr = await verifier.verify(c);
        if (vr.found) {
          found = true;
          const file = createTierBNode(c, vr.hit, opts.baseDate);
          tierBCreated.push(file.relPath);
          if (opts.writeTierB) {
            const abs = join4(opts.vaultDir, file.relPath);
            mkdirSync2(dirname2(abs), { recursive: true });
            const fm = Object.entries(file.frontmatter).map(([k, v]) => `${k}: ${v === null ? "null" : String(v)}`).join("\n");
            writeFileSync2(abs, `---
${fm}
---
${file.body}
`);
          }
        }
      } catch (err) {
        violations.push({
          citation: c,
          rule: "external",
          severity: "block",
          reason: `\u5916\u90E8\u6838\u9A8C\u5931\u8D25\u5373\u62E6\u622A\uFF08fail-closed\uFF0CNFR-8\uFF09\uFF1A${err.message}`,
          offset: c.offset
        });
        continue;
      }
      if (!found) {
        violations.push({
          citation: c,
          rule: "external",
          severity: "block",
          reason: `\u7591\u4F3C\u5E7B\u89C9\u5F15\u7528\uFF1A${c.raw}\uFF08${c.normalized_slug ?? "\u672A\u5F52\u4E00"}\uFF09\u672A\u547D\u4E2D vault \u4E14\u5916\u90E8\u6838\u9A8C\u672A\u627E\u5230`,
          offset: c.offset
        });
      }
      continue;
    }
    const quote = attachQuote(text, c);
    if (quote !== null) {
      const body = index.normalizedBodyById.get(nodeId) ?? "";
      const verdict = quoteVerdict(body, quote);
      if (verdict === "mismatch") {
        violations.push({
          citation: c,
          rule: "quote",
          severity: "block",
          reason: `\u5F15\u6587\u4E0E ${nodeId} \u539F\u6587\u4E0D\u7B26\uFF08\u89C4\u8303\u5316\u5B50\u4E32\u4E0D\u547D\u4E2D\uFF09`,
          offset: c.offset
        });
      } else if (verdict === "excerpt") {
        violations.push({
          citation: c,
          rule: "quote",
          severity: "warn",
          reason: `\u8282\u9009\u5F15\u6587\uFF08\u542B\u7701\u7565\u53F7\uFF09\u5206\u6BB5\u547D\u4E2D\u4F46\u975E\u8FDE\u7EED\u539F\u6587\uFF1A${nodeId}`,
          offset: c.offset
        });
      }
    }
  }
  return {
    blocked: violations.some((v) => v.severity === "block"),
    violations,
    stats: { citations: citations.length, hits, external, tierBCreated: tierBCreated.length },
    tierBCreated
  };
}
var init_gate = __esm({
  "citation/gate/gate.ts"() {
    "use strict";
    init_normalize();
    init_extractor();
    init_external();
    init_resolve();
    init_vaultIndex();
  }
});

// skills/research/engine.ts
var engine_exports = {};
__export(engine_exports, {
  renderMemo: () => renderMemo,
  researchMemo: () => researchMemo
});
function renderMemo(query, sources) {
  const lines = [`# \u6CD5\u5F8B\u7814\u7A76\u5907\u5FD8\u5F55`, `## \u95EE\u9898`, query, "", `## \u5206\u6790`];
  sources.forEach((s, i) => lines.push(`${i + 1}. ${s.point} \u4F9D\u636E${s.citation}\u3002`));
  lines.push("", "---", "> \u2696\uFE0F \u672C\u5185\u5BB9\u7531 AI \u8F85\u52A9\u751F\u6210\uFF0C\u4EC5\u4E3A\u8F85\u52A9\u6750\u6599\uFF0C\u4E0D\u6784\u6210\u6CD5\u5F8B\u610F\u89C1\uFF1B\u987B\u7ECF\u6267\u4E1A\u5F8B\u5E08\u590D\u6838\u3002");
  return lines.join("\n");
}
async function researchMemo(query, sources, opts) {
  const memo = renderMemo(query, sources);
  const citeCheck = await runCiteCheck(memo, { vaultDir: opts.vaultDir, baseDate: opts.baseDate });
  return { memo, citeCheck, blocked: citeCheck.blocked };
}
var init_engine = __esm({
  "skills/research/engine.ts"() {
    "use strict";
    init_gate();
  }
});

// skills/draft/engine.ts
var engine_exports2 = {};
__export(engine_exports2, {
  draftContract: () => draftContract,
  renderDraft: () => renderDraft
});
function renderDraft(clauses, title) {
  const lines = [`# ${title}`, ""];
  clauses.forEach((c, i) => {
    lines.push(`\u7B2C${i + 1}\u6761 ${c.heading}`);
    lines.push(c.citation ? `${c.body}\uFF08\u4F9D\u636E${c.citation}\uFF09` : c.body);
    lines.push("");
  });
  lines.push("---", "> \u2696\uFE0F \u672C\u6587\u4E66\u7531 AI \u8F85\u52A9\u8D77\u8349\uFF0C\u4EC5\u4E3A\u8F85\u52A9\u6750\u6599\uFF0C\u987B\u7ECF\u6267\u4E1A\u5F8B\u5E08\u590D\u6838\u5B9A\u7A3F\u3002");
  return lines.join("\n");
}
async function draftContract(clauses, opts) {
  const text = renderDraft(clauses, opts.title);
  const citeCheck = await runCiteCheck(text, { vaultDir: opts.vaultDir, baseDate: opts.baseDate });
  return { text, citeCheck, blocked: citeCheck.blocked };
}
var init_engine2 = __esm({
  "skills/draft/engine.ts"() {
    "use strict";
    init_gate();
  }
});

// doc-tools/parse/clauseTree.ts
function matchNumbering(text, rules = DEFAULT_NUMBERING_RULES) {
  const trimmed = text.trim();
  for (const rule of rules) {
    const m = trimmed.match(rule.re);
    if (m) {
      return {
        numbering: m[1].trim(),
        heading: trimmed.slice(m[0].length).trim(),
        level: rule.level
      };
    }
  }
  return null;
}
function serializeTree(root) {
  const ordered = (n) => ({
    level: n.level,
    numbering: n.numbering,
    heading: n.heading,
    paragraphs: n.paragraphs,
    tables: n.tables,
    footnotes: n.footnotes,
    children: n.children.map(ordered)
  });
  return JSON.stringify(ordered(root));
}
var DEFAULT_NUMBERING_RULES;
var init_clauseTree = __esm({
  "doc-tools/parse/clauseTree.ts"() {
    "use strict";
    DEFAULT_NUMBERING_RULES = [
      { name: "tiao", re: /^(第[零一二三四五六七八九十百千0-9]+条)/, level: 1 },
      { name: "cn-dun", re: /^([一二三四五六七八九十]+、)/, level: 2 },
      { name: "cn-paren", re: /^(（[一二三四五六七八九十]+）)/, level: 3 },
      { name: "num-dot-num", re: /^(\d+\.\d+(?:\.\d+)*)\s*/, level: 5 },
      { name: "num-dot", re: /^(\d+\.)(?!\d)\s*/, level: 4 }
    ];
  }
});

// doc-tools/parse/index.ts
var parse_exports = {};
__export(parse_exports, {
  DocxParseError: () => DocxParseError,
  parseDocx: () => parseDocx,
  serializeTree: () => serializeTree
});
import { XMLParser } from "fast-xml-parser";
import JSZip from "jszip";
function newNode(level, numbering = "", heading = "") {
  return { level, numbering, heading, paragraphs: [], tables: [], footnotes: [], children: [] };
}
function elemName(n) {
  return Object.keys(n).find((k) => k !== ":@") ?? "";
}
function elemChildren(n) {
  const name = elemName(n);
  const v = n[name];
  return Array.isArray(v) ? v : [];
}
function attr(n, name) {
  const attrs = n[":@"];
  const v = attrs?.[`@_${name}`];
  return v === void 0 ? void 0 : String(v);
}
function textOf(n) {
  const name = elemName(n);
  if (name === "w:t") {
    return elemChildren(n).map((c) => "#text" in c ? String(c["#text"]) : "").join("");
  }
  return elemChildren(n).map(textOf).join("");
}
function footnoteRefs(n) {
  const name = elemName(n);
  if (name === "w:footnoteReference") {
    const id = attr(n, "w:id");
    return id !== void 0 ? [id] : [];
  }
  return elemChildren(n).flatMap(footnoteRefs);
}
function parseTable(tblNode) {
  const rows = [];
  for (const tr of elemChildren(tblNode)) {
    if (elemName(tr) !== "w:tr") continue;
    const cells = [];
    for (const tc of elemChildren(tr)) {
      if (elemName(tc) !== "w:tc") continue;
      cells.push(textOf(tc));
    }
    rows.push(cells);
  }
  return rows;
}
function findElem(nodes, name) {
  return nodes.find((n) => elemName(n) === name);
}
async function parseDocx(buffer) {
  let zip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch (err) {
    throw new DocxParseError("bad-zip", `\u65E0\u6CD5\u89E3\u5305 docx\uFF08\u975E\u6CD5 zip\uFF09: ${err.message}`);
  }
  const docFile = zip.file("word/document.xml");
  if (!docFile) {
    throw new DocxParseError("missing-part", "\u7F3A\u5C11 word/document.xml\uFF08\u975E\u6CD5 WordprocessingML \u5305\uFF09");
  }
  let docXml;
  try {
    docXml = parser.parse(await docFile.async("string"));
  } catch (err) {
    throw new DocxParseError("bad-xml", `document.xml \u89E3\u6790\u5931\u8D25: ${err.message}`);
  }
  const footnoteById = /* @__PURE__ */ new Map();
  const fnFile = zip.file("word/footnotes.xml");
  if (fnFile) {
    try {
      const fnXml = parser.parse(await fnFile.async("string"));
      const fnRoot = findElem(fnXml, "w:footnotes");
      for (const fn of fnRoot ? elemChildren(fnRoot) : []) {
        if (elemName(fn) !== "w:footnote") continue;
        const id = attr(fn, "w:id");
        if (id !== void 0) footnoteById.set(id, textOf(fn));
      }
    } catch (err) {
      throw new DocxParseError("bad-xml", `footnotes.xml \u89E3\u6790\u5931\u8D25: ${err.message}`);
    }
  }
  const document = findElem(docXml, "w:document");
  const body = document ? findElem(elemChildren(document), "w:body") : void 0;
  if (!body) {
    throw new DocxParseError("bad-xml", "document.xml \u7F3A\u5C11 w:document/w:body");
  }
  const warnings = [];
  const root = newNode(0);
  const stack = [root];
  const top = () => stack[stack.length - 1];
  for (const child of elemChildren(body)) {
    const name = elemName(child);
    if (name === "w:p") {
      const text = textOf(child);
      const refs = footnoteRefs(child);
      const m = text.trim() === "" ? null : matchNumbering(text);
      if (m) {
        while (stack.length > 1 && top().level >= m.level) stack.pop();
        const node = newNode(m.level, m.numbering, m.heading);
        top().children.push(node);
        stack.push(node);
      } else if (text.trim() !== "") {
        top().paragraphs.push(text);
      }
      for (const id of refs) {
        const fnText = footnoteById.get(id);
        if (fnText !== void 0) top().footnotes.push(fnText);
        else warnings.push(`\u811A\u6CE8\u5F15\u7528 w:id=${id} \u5728 footnotes.xml \u4E2D\u4E0D\u5B58\u5728`);
      }
    } else if (name === "w:tbl") {
      top().tables.push(parseTable(child));
    } else if (name === "w:sectPr") {
    } else if (name !== "") {
      warnings.push(`\u672A\u77E5 body \u5B50\u5143\u7D20 <${name}> \u5DF2\u8DF3\u8FC7\uFF08\u5185\u5BB9\u5B88\u6052\u4EC5\u627F\u8BFA\u5DF2\u77E5\u5B50\u96C6\uFF09`);
    }
  }
  return { tree: root, warnings };
}
var DocxParseError, parser;
var init_parse = __esm({
  "doc-tools/parse/index.ts"() {
    "use strict";
    init_clauseTree();
    init_clauseTree();
    DocxParseError = class extends Error {
      reason;
      constructor(reason, message) {
        super(`[${reason}] ${message}`);
        this.name = "DocxParseError";
        this.reason = reason;
      }
    };
    parser = new XMLParser({
      preserveOrder: true,
      // 条款树依赖段落顺序（RESEARCH 设计影响 1）
      ignoreAttributes: false,
      attributeNamePrefix: "@_"
    });
  }
});

// doc-tools/redline/index.ts
var redline_exports = {};
__export(redline_exports, {
  RedlineError: () => RedlineError,
  alignClauses: () => alignClauses,
  emitDel: () => emitDel,
  emitIns: () => emitIns,
  redlineDocx: () => redlineDocx
});
import JSZip2 from "jszip";
function alignClauses(oldTree, newTree) {
  const olds = [...oldTree.children];
  const news = [...newTree.children];
  const pairs = [];
  const usedOld = /* @__PURE__ */ new Set();
  const usedNew = /* @__PURE__ */ new Set();
  for (let i = 0; i < news.length; i++) {
    const j = olds.findIndex((o, jj) => !usedOld.has(jj) && o.numbering === news[i].numbering);
    if (j >= 0) {
      usedOld.add(j);
      usedNew.add(i);
      pairs.push({ old: olds[j], next: news[i], alignedBy: "exact-number" });
    }
  }
  for (let i = 0; i < news.length; i++) {
    if (usedNew.has(i)) continue;
    const h = news[i].heading.trim();
    if (h === "") continue;
    const j = olds.findIndex((o, jj) => !usedOld.has(jj) && o.heading.trim() === h);
    if (j >= 0) {
      usedOld.add(j);
      usedNew.add(i);
      pairs.push({ old: olds[j], next: news[i], alignedBy: "title-similarity" });
    }
  }
  for (let j = 0; j < olds.length; j++) {
    if (!usedOld.has(j)) pairs.push({ old: olds[j], next: null, alignedBy: "unmatched" });
  }
  for (let i = 0; i < news.length; i++) {
    if (!usedNew.has(i)) pairs.push({ old: null, next: news[i], alignedBy: "unmatched" });
  }
  return pairs;
}
function esc(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function emitIns(text, id, opts) {
  return `<w:ins ${REV_ATTRS(id, opts)}><w:r><w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:ins>`;
}
function emitDel(text, id, opts) {
  return `<w:del ${REV_ATTRS(id, opts)}><w:r><w:delText xml:space="preserve">${esc(text)}</w:delText></w:r></w:del>`;
}
function plainP(text) {
  return `<w:p><w:r><w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`;
}
function headingLine(c) {
  return c.heading ? `${c.numbering} ${c.heading}` : c.numbering;
}
function clauseLines(c) {
  const lines = [headingLine(c), ...c.paragraphs];
  for (const ch of c.children) lines.push(...clauseLines(ch));
  return lines;
}
function tableXml(rows) {
  return `<w:tbl>${rows.map((r) => `<w:tr>${r.map((cell) => `<w:tc>${plainP(cell)}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`;
}
async function redlineDocx(oldBuf, newBuf, opts) {
  const oldParsed = await parseDocx(oldBuf);
  const newParsed = await parseDocx(newBuf);
  const oldTree = oldParsed.tree;
  const newTree = newParsed.tree;
  const pairs = alignClauses(oldTree, newTree);
  const byOld = /* @__PURE__ */ new Map();
  const byNew = /* @__PURE__ */ new Map();
  for (const pr of pairs) {
    if (pr.old) byOld.set(pr.old, pr);
    if (pr.next) byNew.set(pr.next, pr);
  }
  const changes = [];
  const body = [];
  let revId = 1;
  const nextId = () => revId++;
  const diffParas = (oldLines, newLines) => {
    const xml = [];
    let changed = false;
    const n = Math.max(oldLines.length, newLines.length);
    for (let i = 0; i < n; i++) {
      const o = oldLines[i];
      const w = newLines[i];
      if (o !== void 0 && w !== void 0) {
        if (o === w) {
          xml.push(plainP(w));
        } else {
          changed = true;
          xml.push(`<w:p>${emitDel(o, nextId(), opts)}</w:p>`);
          xml.push(`<w:p>${emitIns(w, nextId(), opts)}</w:p>`);
        }
      } else if (o !== void 0) {
        changed = true;
        xml.push(`<w:p>${emitDel(o, nextId(), opts)}</w:p>`);
      } else if (w !== void 0) {
        changed = true;
        xml.push(`<w:p>${emitIns(w, nextId(), opts)}</w:p>`);
      }
    }
    return { xml, changed };
  };
  const preamble = diffParas(oldTree.paragraphs, newTree.paragraphs);
  body.push(...preamble.xml);
  if (preamble.changed) changes.push({ kind: "modified", numbering: "", alignedBy: "preamble" });
  const removedAfter = /* @__PURE__ */ new Map();
  let lastMatchedOld = null;
  for (const o of oldTree.children) {
    const pr = byOld.get(o);
    if (pr.next) {
      lastMatchedOld = o;
    } else {
      const list = removedAfter.get(lastMatchedOld) ?? [];
      list.push(o);
      removedAfter.set(lastMatchedOld, list);
    }
  }
  const emitRemoved = (o) => {
    for (const line of clauseLines(o)) {
      body.push(`<w:p>${emitDel(line, nextId(), opts)}</w:p>`);
    }
    changes.push({ kind: "removed", numbering: o.numbering, alignedBy: "unmatched" });
  };
  for (const o of removedAfter.get(null) ?? []) emitRemoved(o);
  for (const c of newTree.children) {
    const pr = byNew.get(c);
    if (!pr.old) {
      for (const line of clauseLines(c)) {
        body.push(`<w:p>${emitIns(line, nextId(), opts)}</w:p>`);
      }
      for (const t of c.tables) body.push(tableXml(t));
      changes.push({ kind: "added", numbering: c.numbering, alignedBy: "unmatched" });
    } else {
      const oldLines = clauseLines(pr.old);
      const newLines = clauseLines(c);
      const { xml, changed } = diffParas(oldLines, newLines);
      body.push(...xml);
      for (const t of c.tables) body.push(tableXml(t));
      if (changed) {
        changes.push({ kind: "modified", numbering: c.numbering, alignedBy: pr.alignedBy });
      }
      for (const o of removedAfter.get(pr.old) ?? []) emitRemoved(o);
    }
  }
  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W_NS}"><w:body>${body.join("")}</w:body></w:document>`;
  const zip = await JSZip2.loadAsync(oldBuf);
  zip.file("word/document.xml", docXml);
  const buffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    // 固定生成参数保证确定性（C6）
    compressionOptions: { level: 6 }
  });
  return { buffer, changes };
}
var RedlineError, REV_ATTRS, W_NS;
var init_redline = __esm({
  "doc-tools/redline/index.ts"() {
    "use strict";
    init_parse();
    RedlineError = class extends Error {
      reason;
      constructor(reason, message) {
        super(`[${reason}] ${message}`);
        this.name = "RedlineError";
        this.reason = reason;
      }
    };
    REV_ATTRS = (id, o) => `w:id="${id}" w:author="${esc(o.author ?? "LexCCL")}" w:date="${esc(o.date)}"`;
    W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  }
});

// skills/redline/engine.ts
var engine_exports3 = {};
__export(engine_exports3, {
  redlineAnalysis: () => redlineAnalysis
});
function clauseText(c) {
  return [c.heading, ...c.paragraphs].join(" ");
}
async function redlineAnalysis(oldTree, newTree, opts) {
  const pairs = alignClauses(oldTree, newTree);
  const changes = [];
  const changedText = [];
  for (const p of pairs) {
    if (p.old && p.next) {
      if (clauseText(p.old) !== clauseText(p.next)) {
        changes.push({ kind: "modified", numbering: p.next.numbering, alignedBy: p.alignedBy });
        changedText.push(clauseText(p.next));
      }
    } else if (p.next) {
      changes.push({ kind: "added", numbering: p.next.numbering, alignedBy: p.alignedBy });
      changedText.push(clauseText(p.next));
    } else if (p.old) {
      changes.push({ kind: "removed", numbering: p.old.numbering, alignedBy: p.alignedBy });
    }
  }
  const citedStatutes = [...new Set(changedText.flatMap((t) => extractCitations(t).map((c) => c.normalized_slug).filter((s) => !!s)))].sort();
  const citeCheck = await runCiteCheck(changedText.join("\n"), { vaultDir: opts.vaultDir, baseDate: opts.baseDate });
  return { changes, citedStatutes, citeCheck, blocked: citeCheck.blocked };
}
var init_engine3 = __esm({
  "skills/redline/engine.ts"() {
    "use strict";
    init_gate();
    init_extractor();
    init_redline();
  }
});

// matter/schema.ts
import { z as z3 } from "zod";
var isoDate3, MatterFrontmatterSchema;
var init_schema = __esm({
  "matter/schema.ts"() {
    "use strict";
    isoDate3 = z3.string().regex(/^\d{4}-\d{2}-\d{2}$/, "\u65E5\u671F\u987B\u4E3A YYYY-MM-DD");
    MatterFrontmatterSchema = z3.object({
      matter_id: z3.string().regex(/^M-\d{4}-\d{4}$/, "matter_id \u987B\u4E3A M-YYYY-NNNN \u683C\u5F0F"),
      parties: z3.object({
        our_side: z3.string().min(1),
        counterparty: z3.string().min(1)
      }).strict(),
      matter_type: z3.string().min(1),
      jurisdiction: z3.string().regex(/^CN-.+$/, "jurisdiction \u987B\u4E3A CN-national \u6216 CN-<\u7701>"),
      base_date: isoDate3,
      playbooks: z3.array(z3.string().min(1)).default([]),
      /** high 档触发双人审（FR-6.1；审批闸 S2-6 消费） */
      sensitivity: z3.enum(["low", "medium", "high"]).default("medium")
    }).strict();
  }
});

// matter/discover.ts
var discover_exports = {};
__export(discover_exports, {
  findMatterDir: () => findMatterDir,
  loadMatter: () => loadMatter
});
import { existsSync as existsSync3, readFileSync as readFileSync4 } from "node:fs";
import { dirname as dirname3, join as join5, resolve } from "node:path";
function findMatterDir(cwd) {
  let dir = resolve(cwd);
  for (; ; ) {
    if (existsSync3(join5(dir, "MATTER.md"))) return dir;
    const parent = dirname3(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}
function loadMatter(matterDir) {
  const raw = readFileSync4(join5(matterDir, "MATTER.md"), "utf-8");
  const { frontmatter, body } = parseNodeMarkdown(raw);
  const parsed = MatterFrontmatterSchema.safeParse(frontmatter);
  if (!parsed.success) {
    throw new Error(
      `MATTER.md schema \u6821\u9A8C\u5931\u8D25\uFF08${matterDir}\uFF09: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`
    );
  }
  return { dir: matterDir, frontmatter: parsed.data, body, raw };
}
var init_discover = __esm({
  "matter/discover.ts"() {
    "use strict";
    init_frontmatter();
    init_schema();
  }
});

// skills/review-contract/matcher.ts
function flattenClauses(root) {
  const out = [];
  const walk = (n) => {
    if (n.numbering !== "") out.push(n);
    for (const c of n.children) walk(c);
  };
  walk(root);
  return out;
}
function clauseText2(c) {
  return [c.heading, ...c.paragraphs].join(" ");
}
var RuleMatcher;
var init_matcher = __esm({
  "skills/review-contract/matcher.ts"() {
    "use strict";
    RuleMatcher = class {
      match(tree, keywords) {
        const clauses = flattenClauses(tree);
        let best = null;
        let bestScore = 0;
        for (const clause of clauses) {
          const text = clauseText2(clause);
          const matched = keywords.filter((kw) => text.includes(kw));
          if (matched.length > bestScore) {
            bestScore = matched.length;
            best = { clause, matchedKeywords: matched };
          }
        }
        return best;
      }
    };
  }
});

// audit/log.ts
var log_exports = {};
__export(log_exports, {
  appendAudit: () => appendAudit,
  auditLogPath: () => auditLogPath,
  readAudit: () => readAudit
});
import { appendFileSync, existsSync as existsSync4, mkdirSync as mkdirSync3, readFileSync as readFileSync5 } from "node:fs";
import { dirname as dirname4, join as join6 } from "node:path";
function auditLogPath(auditDir, matterId) {
  return join6(auditDir, matterId, "log.jsonl");
}
function appendAudit(auditDir, matterId, event) {
  if (!event.actor || !event.ts || !event.kind || !event.basis) {
    throw new Error("\u5BA1\u8BA1\u4E8B\u4EF6\u7F3A\u5FC5\u586B\u5B57\u6BB5\uFF08actor/ts/kind/basis\uFF09\u2014\u2014\u62D2\u7EDD\u5199\u5165\u4E0D\u5B8C\u6574\u5BA1\u8BA1");
  }
  const p = auditLogPath(auditDir, matterId);
  mkdirSync3(dirname4(p), { recursive: true });
  appendFileSync(p, JSON.stringify(event) + "\n");
}
function readAudit(auditDir, matterId) {
  const p = auditLogPath(auditDir, matterId);
  if (!existsSync4(p)) return [];
  return readFileSync5(p, "utf-8").split("\n").filter((l) => l.trim() !== "").map((l) => JSON.parse(l));
}
var init_log = __esm({
  "audit/log.ts"() {
    "use strict";
  }
});

// skills/review-contract/engine.ts
var engine_exports4 = {};
__export(engine_exports4, {
  renderReport: () => renderReport,
  reviewContract: () => reviewContract
});
function slugToCitation(slug) {
  const m = slug.match(/^([a-z-]+?)-(\d+)$/);
  if (!m) return slug;
  const lawName = SLUG_TO_CITATION[m[1]] ?? m[1];
  return `\u300A${lawName}\u300B\u7B2C${m[2]}\u6761`;
}
function assessItem(item, matched) {
  const citations = [...item.requiredCitations];
  if (!matched) {
    return {
      checkId: item.id,
      clauseNumbering: null,
      finding: "missing",
      risk: item.riskIfMissing,
      requirement: item.requirement,
      citations
    };
  }
  return {
    checkId: item.id,
    clauseNumbering: matched.clause.numbering,
    finding: "present",
    risk: "none",
    // 命中且满足要求（本期规则版不做违背程度精判——LLM 精排 seam）
    requirement: item.requirement,
    citations
  };
}
async function reviewContract(tree, playbook, opts) {
  const matcher = opts.matcher ?? new RuleMatcher();
  const items = playbook.checkItems.map(
    (item) => assessItem(item, matcher.match(tree, item.clauseKeywords))
  );
  const report = {
    matterId: opts.matterId,
    playbook: `${playbook.name}-${playbook.version}`,
    items,
    citeCheck: null,
    blocked: false
  };
  const citeCheck = await runCiteCheck(renderReport(report), {
    vaultDir: opts.vaultDir,
    baseDate: opts.baseDate
  });
  report.citeCheck = citeCheck;
  report.blocked = citeCheck.blocked;
  if (opts.auditDir) {
    const { appendAudit: appendAudit2 } = await Promise.resolve().then(() => (init_log(), log_exports));
    appendAudit2(opts.auditDir, opts.matterId, {
      actor: "agent",
      ts: opts.auditTs ?? (/* @__PURE__ */ new Date()).toISOString(),
      kind: "contract-review",
      basis: `playbook=${report.playbook} items=${report.items.length} blocked=${report.blocked}`,
      detail: { risks: report.items.map((i) => ({ checkId: i.checkId, risk: i.risk })) }
    });
  }
  return report;
}
function renderReport(report) {
  const lines = [
    `# \u5408\u540C\u5BA1\u67E5\u62A5\u544A`,
    `- \u6848\u4EF6: ${report.matterId} | playbook: ${report.playbook}`,
    ""
  ];
  for (const item of report.items) {
    lines.push(`## ${item.checkId}\uFF08\u98CE\u9669: ${item.risk}\uFF09`);
    lines.push(`- \u8981\u6C42: ${item.requirement}`);
    lines.push(
      item.finding === "missing" ? `- \u53D1\u73B0: \u5408\u540C\u7F3A\u5931\u8BE5\u6761\u6B3E` : `- \u53D1\u73B0: \u89C1\u7B2C${item.clauseNumbering}\u6761`
    );
    lines.push(`- \u4F9D\u636E: ${item.citations.map(slugToCitation).join("\u3001")}`);
    lines.push("");
  }
  lines.push("---");
  lines.push("> \u2696\uFE0F \u672C\u5185\u5BB9\u7531 AI \u8F85\u52A9\u751F\u6210\uFF0C\u4EC5\u4E3A\u8F85\u52A9\u6750\u6599\uFF0C\u4E0D\u6784\u6210\u6CD5\u5F8B\u610F\u89C1\uFF1B\u5BF9\u5916\u4F7F\u7528\u524D\u987B\u7ECF\u6267\u4E1A\u5F8B\u5E08\u590D\u6838\u786E\u8BA4\u3002");
  return lines.join("\n");
}
var SLUG_TO_CITATION;
var init_engine4 = __esm({
  "skills/review-contract/engine.ts"() {
    "use strict";
    init_gate();
    init_matcher();
    SLUG_TO_CITATION = {
      minfadian: "\u6C11\u6CD5\u5178",
      gongsifa: "\u516C\u53F8\u6CD5",
      hetongfa: "\u5408\u540C\u6CD5"
    };
  }
});

// skills/dd/batch.ts
var batch_exports = {};
__export(batch_exports, {
  runBatchDd: () => runBatchDd
});
import { readFileSync as readFileSync6 } from "node:fs";
import { basename } from "node:path";
async function runBatchDd(files, opts) {
  const sorted = [...files].sort();
  const per = [];
  for (const file of sorted) {
    try {
      const tree = (await parseDocx(readFileSync6(file))).tree;
      const report = await reviewContract(tree, opts.playbook, {
        matterId: opts.matterId,
        baseDate: opts.baseDate,
        vaultDir: opts.vaultDir
      });
      per.push({ file: basename(file), status: "reviewed", report });
    } catch (err) {
      per.push({ file: basename(file), status: "failed", error: err.message });
    }
  }
  const byRisk = {};
  let blocked = 0;
  for (const item of per) {
    if (item.status !== "reviewed" || !item.report) continue;
    if (item.report.blocked) blocked++;
    for (const ri of item.report.items) byRisk[ri.risk] = (byRisk[ri.risk] ?? 0) + 1;
  }
  const reviewed = per.filter((i) => i.status === "reviewed").length;
  const failed = per.filter((i) => i.status === "failed").length;
  return { per, summary: { total: per.length, reviewed, failed, blocked, byRisk } };
}
var init_batch = __esm({
  "skills/dd/batch.ts"() {
    "use strict";
    init_parse();
    init_engine4();
  }
});

// skills/review-contract/playbook.ts
var playbook_exports = {};
__export(playbook_exports, {
  CheckItemSchema: () => CheckItemSchema,
  PlaybookSchema: () => PlaybookSchema
});
import { z as z4 } from "zod";
var CheckItemSchema, PlaybookSchema;
var init_playbook = __esm({
  "skills/review-contract/playbook.ts"() {
    "use strict";
    CheckItemSchema = z4.object({
      id: z4.string().regex(/^[a-z0-9][a-z0-9-]*$/),
      /** 条款匹配关键词（RuleMatcher 输入） */
      clauseKeywords: z4.array(z4.string().min(1)).min(1),
      /** 立场要求描述 */
      requirement: z4.string().min(1),
      /** 该项缺失时的风险级 */
      riskIfMissing: z4.enum(["high", "medium", "low"]),
      /** 本项审查意见必须援引的法源（规范引证格式，S1-4 可抽取） */
      requiredCitations: z4.array(z4.string().min(1)).default([])
    }).strict();
    PlaybookSchema = z4.object({
      name: z4.string().min(1),
      version: z4.string().min(1),
      matterType: z4.string().min(1),
      checkItems: z4.array(CheckItemSchema).min(1)
    }).strict();
  }
});

// graph/promote/promote.ts
var promote_exports = {};
__export(promote_exports, {
  promoteToTierB: () => promoteToTierB
});
import { existsSync as existsSync5, mkdirSync as mkdirSync4, writeFileSync as writeFileSync3 } from "node:fs";
import { join as join7 } from "node:path";
function toFrontmatter(v) {
  const fm = {
    id: `${v.slug}@${v.version}`,
    type: v.type,
    title: v.title,
    tier: "B",
    source: v.source,
    source_url: v.source_url,
    effective_from: v.effective_from,
    effective_to: v.effective_to,
    status: v.status,
    jurisdiction: v.jurisdiction,
    pointer: true,
    verified_at: v.verified_at,
    snapshot_hash: computeSnapshotHash(v.snapshot)
  };
  return NodeFrontmatterSchema.parse(fm);
}
function renderMarkdown(fm, snapshot) {
  const lines = [
    "---",
    `id: ${fm.id}`,
    `type: ${fm.type}`,
    `title: ${fm.title}`,
    `tier: ${fm.tier}`,
    `source: ${fm.source}`,
    `source_url: ${fm.source_url}`,
    `effective_from: ${fm.effective_from}`,
    `effective_to: ${fm.effective_to ?? "null"}`,
    `status: ${fm.status}`,
    `jurisdiction: ${fm.jurisdiction}`,
    `pointer: true`,
    `verified_at: ${fm.verified_at}`,
    `snapshot_hash: ${fm.snapshot_hash}`,
    "---",
    snapshot,
    ""
  ];
  return lines.join("\n");
}
function promoteToTierB(verified, vaultDir, opts = {}) {
  const fm = toFrontmatter(verified);
  const dir = join7(vaultDir, "tier-b");
  mkdirSync4(dir, { recursive: true });
  const path = join7(dir, `${verified.slug}@${verified.version}.md`);
  if (existsSync5(path)) {
    return { nodeId: fm.id, path, created: false, alreadyPresent: true };
  }
  writeFileSync3(path, renderMarkdown(fm, verified.snapshot));
  if (opts.auditDir) {
    appendAudit(opts.auditDir, "M-LEDGER", {
      actor: "agent",
      ts: opts.auditTs ?? verified.verified_at,
      kind: "tier-promote",
      basis: `${fm.id} tier=B source=${verified.source_url} snapshot_hash=${fm.snapshot_hash}`
    });
  }
  return { nodeId: fm.id, path, created: true, alreadyPresent: false };
}
var init_promote = __esm({
  "graph/promote/promote.ts"() {
    "use strict";
    init_log();
    init_normalize();
    init_node();
  }
});

// hooks/graph-route/route.ts
var route_exports = {};
__export(route_exports, {
  decideGraphRoute: () => decideGraphRoute
});
function extractTargets(toolName, input) {
  const out = [];
  const push = (v) => {
    if (typeof v === "string" && v) out.push(v);
  };
  if (toolName === "Grep") {
    push(input["path"]);
    push(input["glob"]);
  } else if (toolName === "Glob") {
    push(input["path"]);
    push(input["pattern"]);
  } else if (toolName === "Read") {
    push(input["file_path"]);
  }
  return out;
}
function inGraphScope(target, vaultDir, matterDir) {
  const norm = (p) => p.replace(/\/+$/, "");
  if (vaultDir && (target === vaultDir || target.startsWith(norm(vaultDir) + "/"))) return "vault";
  if (matterDir && (target === matterDir || target.startsWith(norm(matterDir) + "/"))) return "matter";
  return null;
}
function decideGraphRoute(payload, ctx) {
  if (!payload || typeof payload !== "object") return ALLOW("lexccl graph-route: \u65E0\u6548\u8F7D\u8377\uFF0C\u653E\u884C");
  const toolName = payload.tool_name;
  if (typeof toolName !== "string" || !ROUTE_TOOLS.has(toolName)) return ALLOW("lexccl graph-route: \u975E\u8DEF\u7531\u5DE5\u5177\uFF0C\u653E\u884C");
  const input = payload.tool_input;
  if (!input || typeof input !== "object") return ALLOW("lexccl graph-route: \u65E0 tool_input\uFF0C\u653E\u884C");
  let scope = null;
  for (const t of extractTargets(toolName, input)) {
    scope = inGraphScope(t, ctx.vaultDir, ctx.matterDir);
    if (scope) break;
  }
  if (!scope) return ALLOW("lexccl graph-route: \u76EE\u6807\u4E0D\u5728\u56FE\u8C31\u8303\u56F4\uFF0C\u653E\u884C");
  if (ctx.hinted.has(scope)) return ALLOW("lexccl graph-route: \u672C session \u5DF2\u63D0\u793A\uFF0C\u653E\u884C");
  ctx.hinted.add(scope);
  const hint = scope === "vault" ? "\u63D0\u793A\uFF1A\u6B63\u5728\u68C0\u7D22\u6CD5\u5F8B\u77E5\u8BC6\u5E93\uFF08vault\uFF09\u3002\u56FE\u8C31\u67E5\u8BE2\u5F80\u5F80\u66F4\u7CBE\u51C6\u2014\u2014\u8BD5\u8BD5 `lexctl graph query/path/impact` \u76F4\u63A5\u67E5\u5F15\u7528\u5173\u7CFB\u4E0E\u5F71\u54CD\u9762\uFF0C\u800C\u975E\u7EAF\u6587\u672C Grep\u3002\uFF08\u4E00\u6B21\u6027\u63D0\u793A\uFF0C\u975E\u963B\u585E\uFF09" : "\u63D0\u793A\uFF1A\u6B63\u5728\u68C0\u7D22\u6848\u4EF6\u76EE\u5F55\uFF08matter\uFF09\u3002\u53EF\u7528 `lexctl graph impact <\u6CD5\u6761>` \u67E5\u770B\u672C\u6848\u5173\u8054\u6CD5\u6761\u7684\u4FEE\u8BA2\u5F71\u54CD\u9762\u3002\uFF08\u4E00\u6B21\u6027\u63D0\u793A\uFF0C\u975E\u963B\u585E\uFF09";
  return ALLOW("lexccl graph-route: \u5EFA\u8BAE\u56FE\u67E5\u8BE2\uFF08\u975E\u963B\u585E\uFF09", hint);
}
var ROUTE_TOOLS, ALLOW;
var init_route = __esm({
  "hooks/graph-route/route.ts"() {
    "use strict";
    ROUTE_TOOLS = /* @__PURE__ */ new Set(["Grep", "Glob", "Read"]);
    ALLOW = (reason, additionalContext) => ({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "allow",
        permissionDecisionReason: reason,
        ...additionalContext ? { additionalContext } : {}
      }
    });
  }
});

// graph/query/loader.ts
var loader_exports = {};
__export(loader_exports, {
  loadGraph: () => loadGraph
});
import { readFileSync as readFileSync7 } from "node:fs";
function loadGraph(path) {
  return JSON.parse(readFileSync7(path, "utf-8"));
}
var init_loader = __esm({
  "graph/query/loader.ts"() {
    "use strict";
  }
});

// graph/query/impact.ts
var impact_exports = {};
__export(impact_exports, {
  impact: () => impact
});
function edgeActiveAt(e, baseDate) {
  if (!baseDate) return true;
  if (e.valid_from && baseDate < e.valid_from) return false;
  if (e.valid_to && baseDate >= e.valid_to) return false;
  return true;
}
function impact(graph, root, opts = {}) {
  const edgeById = new Map(graph.edges.map((e) => [e.id, e]));
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const transitive = opts.transitive ?? false;
  const queue = [{ id: root, distance: 0, path: [root], viaStale: false }];
  const visited = /* @__PURE__ */ new Set([root]);
  const affected = [];
  while (queue.length) {
    const cur = queue.shift();
    if (!transitive && cur.distance >= 1) continue;
    const inIds = (graph.indices.adjTo[cur.id] ?? []).slice().sort();
    for (const eid of inIds) {
      const e = edgeById.get(eid);
      if (e.state === "rejected") continue;
      const isStale = e.state === "stale";
      if (isStale && !opts.includeStale) continue;
      if (!edgeActiveAt(e, opts.baseDate)) continue;
      const src = e.from;
      if (src === cur.id) continue;
      if (visited.has(src)) continue;
      visited.add(src);
      const node = nodeById.get(src);
      const viaStale = cur.viaStale || isStale;
      const affectedNode = {
        id: src,
        type: node?.type ?? "unknown",
        distance: cur.distance + 1,
        path: [src, ...cur.path],
        // src 在首，root 在末
        ...viaStale ? { viaStale: true } : {}
      };
      affected.push(affectedNode);
      queue.push({ id: src, distance: cur.distance + 1, path: affectedNode.path, viaStale });
    }
  }
  affected.sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id));
  const byType = {};
  for (const a of affected) byType[a.type] = (byType[a.type] ?? 0) + 1;
  return { root, affected, byType };
}
var init_impact = __esm({
  "graph/query/impact.ts"() {
    "use strict";
  }
});

// graph/query/query.ts
var query_exports = {};
__export(query_exports, {
  queryNodes: () => queryNodes
});
function queryNodes(graph, filter) {
  return graph.nodes.filter(
    (n) => (filter.type === void 0 || n.type === filter.type) && (filter.tier === void 0 || n.tier === filter.tier) && (filter.status === void 0 || n.status === filter.status) && (filter.slug === void 0 || n.slug === filter.slug)
  ).sort((a, b) => a.id.localeCompare(b.id));
}
var init_query = __esm({
  "graph/query/query.ts"() {
    "use strict";
  }
});

// graph/query/path.ts
var path_exports = {};
__export(path_exports, {
  shortestPath: () => shortestPath
});
function shortestPath(graph, from, to) {
  if (from === to) return [from];
  const edgeById = new Map(graph.edges.map((e) => [e.id, e]));
  const queue = [from];
  const prev = /* @__PURE__ */ new Map();
  const visited = /* @__PURE__ */ new Set([from]);
  while (queue.length) {
    const cur = queue.shift();
    const outIds = (graph.indices.adjFrom[cur] ?? []).slice().sort();
    for (const eid of outIds) {
      const e = edgeById.get(eid);
      if (e.state === "rejected" || e.state === "stale") continue;
      const next = e.to;
      if (visited.has(next)) continue;
      visited.add(next);
      prev.set(next, cur);
      if (next === to) {
        const path = [to];
        let p = to;
        while (prev.has(p)) {
          p = prev.get(p);
          path.unshift(p);
        }
        return path;
      }
      queue.push(next);
    }
  }
  return null;
}
var init_path = __esm({
  "graph/query/path.ts"() {
    "use strict";
  }
});

// graph/query/explain.ts
var explain_exports = {};
__export(explain_exports, {
  explainEdge: () => explainEdge,
  explainNode: () => explainNode
});
function explainEdge(graph, edgeId) {
  const edge = graph.edges.find((e) => e.id === edgeId);
  if (!edge) return null;
  return { edge, humanConfirmed: edge.state === "confirmed" };
}
function explainNode(graph, nodeId) {
  const outIds = new Set(graph.indices.adjFrom[nodeId] ?? []);
  return graph.edges.filter((e) => outIds.has(e.id)).sort((a, b) => a.id.localeCompare(b.id)).map((edge) => ({ edge, humanConfirmed: edge.state === "confirmed" }));
}
var init_explain = __esm({
  "graph/query/explain.ts"() {
    "use strict";
  }
});

// graph/extract/extractor.ts
import { createHash as createHash2 } from "node:crypto";
function deriveEdgeId(from, to, rel) {
  const h = createHash2("sha1").update(`${from}|${to}|${rel}`).digest("hex");
  return `e-${h.slice(0, 12)}`;
}
var init_extractor2 = __esm({
  "graph/extract/extractor.ts"() {
    "use strict";
    init_extractor();
    init_chineseNumeral();
  }
});

// graph/extract/merge.ts
function mergeEdges(existing, reExtracted) {
  const byId = new Map(existing.map((e) => [e.id, e]));
  let preserved = 0, updated = 0, added = 0, discarded = 0;
  for (const re of reExtracted) {
    const ex = byId.get(re.id);
    if (!ex) {
      byId.set(re.id, re);
      added++;
    } else if (MANUAL_STATES.has(ex.state)) {
      discarded++;
    } else {
      byId.set(re.id, re);
      updated++;
    }
  }
  for (const ex of existing) {
    if (MANUAL_STATES.has(ex.state) && reExtracted.some((re) => re.id === ex.id)) preserved++;
  }
  return {
    edges: [...byId.values()].sort((a, b) => a.id.localeCompare(b.id)),
    stats: { preserved, updated, added, discarded }
  };
}
var MANUAL_STATES;
var init_merge = __esm({
  "graph/extract/merge.ts"() {
    "use strict";
    MANUAL_STATES = /* @__PURE__ */ new Set(["confirmed", "rejected"]);
  }
});

// graph/extract/persist.ts
import { existsSync as existsSync6, mkdirSync as mkdirSync5, readdirSync as readdirSync2, readFileSync as readFileSync8, rmSync, writeFileSync as writeFileSync4 } from "node:fs";
import { join as join8 } from "node:path";
function loadEdges(vaultDir) {
  const dir = join8(vaultDir, "edges");
  if (!existsSync6(dir)) return [];
  return readdirSync2(dir).filter((f) => f.endsWith(".jsonl")).flatMap(
    (f) => parseEdgeJsonl(readFileSync8(join8(dir, f), "utf-8"))
  ).sort((a, b) => a.id.localeCompare(b.id));
}
var init_persist = __esm({
  "graph/extract/persist.ts"() {
    "use strict";
    init_edge();
    init_nodeId();
  }
});

// graph/build/leiden.ts
function emptyW(nodes) {
  const adj = /* @__PURE__ */ new Map();
  const selfLoop = /* @__PURE__ */ new Map();
  const degree = /* @__PURE__ */ new Map();
  for (const n of nodes) {
    adj.set(n, /* @__PURE__ */ new Map());
    selfLoop.set(n, 0);
    degree.set(n, 0);
  }
  return { nodes: [...nodes], adj, selfLoop, degree, m2: 0 };
}
function buildW(nodes, edges) {
  const g = emptyW(nodes);
  for (const e of edges) {
    const w = e.w ?? 1;
    if (e.a === e.b) {
      g.selfLoop.set(e.a, g.selfLoop.get(e.a) + w);
      g.degree.set(e.a, g.degree.get(e.a) + 2 * w);
      g.m2 += 2 * w;
      continue;
    }
    g.adj.get(e.a).set(e.b, (g.adj.get(e.a).get(e.b) ?? 0) + w);
    g.adj.get(e.b).set(e.a, (g.adj.get(e.b).get(e.a) ?? 0) + w);
    g.degree.set(e.a, g.degree.get(e.a) + w);
    g.degree.set(e.b, g.degree.get(e.b) + w);
    g.m2 += 2 * w;
  }
  return g;
}
function moveNodes(g, comm) {
  const commTot = /* @__PURE__ */ new Map();
  for (const n of g.nodes) commTot.set(comm.get(n), (commTot.get(comm.get(n)) ?? 0) + g.degree.get(n));
  let improvedAny = false;
  let moved = true;
  while (moved) {
    moved = false;
    for (const n of [...g.nodes].sort()) {
      const curC = comm.get(n);
      const kn = g.degree.get(n);
      commTot.set(curC, commTot.get(curC) - kn);
      const neiW = /* @__PURE__ */ new Map();
      neiW.set(curC, 0);
      for (const [nb, w] of g.adj.get(n)) {
        const cb = comm.get(nb);
        neiW.set(cb, (neiW.get(cb) ?? 0) + w);
      }
      let bestC = curC;
      let bestGain = (neiW.get(curC) ?? 0) - kn * (commTot.get(curC) ?? 0) / g.m2;
      for (const c of [...neiW.keys()].sort()) {
        const gain = neiW.get(c) - kn * (commTot.get(c) ?? 0) / g.m2;
        if (gain > bestGain + 1e-12 || Math.abs(gain - bestGain) < 1e-12 && c < bestC) {
          bestGain = gain;
          bestC = c;
        }
      }
      comm.set(n, bestC);
      commTot.set(bestC, (commTot.get(bestC) ?? 0) + kn);
      if (bestC !== curC) {
        moved = true;
        improvedAny = true;
      }
    }
  }
  return improvedAny;
}
function refine(g, comm) {
  const refined = /* @__PURE__ */ new Map();
  for (const n of g.nodes) refined.set(n, n);
  const byParent = /* @__PURE__ */ new Map();
  for (const n of g.nodes) {
    const p = comm.get(n);
    if (!byParent.has(p)) byParent.set(p, []);
    byParent.get(p).push(n);
  }
  const refTot = /* @__PURE__ */ new Map();
  for (const n of g.nodes) refTot.set(n, g.degree.get(n));
  for (const [, members] of [...byParent.entries()].sort()) {
    const memberSet = new Set(members);
    for (const n of [...members].sort()) {
      const kn = g.degree.get(n);
      const curR = refined.get(n);
      const neiW = /* @__PURE__ */ new Map();
      for (const [nb, w] of g.adj.get(n)) {
        if (!memberSet.has(nb)) continue;
        const rb = refined.get(nb);
        neiW.set(rb, (neiW.get(rb) ?? 0) + w);
      }
      refTot.set(curR, refTot.get(curR) - kn);
      let bestR = curR;
      let bestGain = 0;
      for (const r of [...neiW.keys()].sort()) {
        if (r === curR) continue;
        const gain = neiW.get(r) - kn * (refTot.get(r) ?? 0) / g.m2;
        if (gain > bestGain + 1e-12 || Math.abs(gain - bestGain) < 1e-12 && r < bestR) {
          bestGain = gain;
          bestR = r;
        }
      }
      refined.set(n, bestR);
      refTot.set(bestR, (refTot.get(bestR) ?? 0) + kn);
    }
  }
  return refined;
}
function aggregate(g, refined, comm) {
  const superNodes = [...new Set(refined.values())].sort();
  const edgeAcc = /* @__PURE__ */ new Map();
  for (const n of g.nodes) {
    const rn = refined.get(n);
    edgeAcc.set(`${rn}	${rn}`, (edgeAcc.get(`${rn}	${rn}`) ?? 0) + g.selfLoop.get(n));
    for (const [nb, w] of g.adj.get(n)) {
      const rnb = refined.get(nb);
      if (rn === rnb) {
        edgeAcc.set(`${rn}	${rn}`, (edgeAcc.get(`${rn}	${rn}`) ?? 0) + w / 2);
      } else if (rn < rnb) {
        edgeAcc.set(`${rn}	${rnb}`, (edgeAcc.get(`${rn}	${rnb}`) ?? 0) + w);
      }
    }
  }
  const superEdges = [];
  for (const [k, w] of edgeAcc) {
    const [a, b] = k.split("	");
    if (w > 0) superEdges.push({ a, b, w });
  }
  const graph = buildW(superNodes, superEdges);
  const superComm = /* @__PURE__ */ new Map();
  for (const n of g.nodes) superComm.set(refined.get(n), comm.get(n));
  const expand = /* @__PURE__ */ new Map();
  for (const n of g.nodes) {
    const rn = refined.get(n);
    if (!expand.has(rn)) expand.set(rn, []);
    expand.get(rn).push(n);
  }
  return { graph, comm: superComm, expand };
}
function detectCommunities(graph) {
  let g = buildW(graph.nodes, graph.edges.map((e) => ({ a: e.a, b: e.b })));
  let toOriginal = /* @__PURE__ */ new Map();
  for (const n of g.nodes) toOriginal.set(n, [n]);
  const comm = /* @__PURE__ */ new Map();
  for (const n of g.nodes) comm.set(n, n);
  if (g.m2 > 0) {
    for (let level = 0; level < 100; level++) {
      const improved = moveNodes(g, comm);
      const refined = refine(g, comm);
      const refinedCount = new Set(refined.values()).size;
      const converged = !improved && refinedCount === g.nodes.length;
      if (converged || g.nodes.length <= 1) break;
      const aggregated = aggregate(g, refined, comm);
      const nextToOriginal = /* @__PURE__ */ new Map();
      for (const [superNode, originals] of aggregated.expand) {
        const all = [];
        for (const o of originals) all.push(...toOriginal.get(o));
        nextToOriginal.set(superNode, all);
      }
      g = aggregated.graph;
      toOriginal = nextToOriginal;
      comm.clear();
      for (const [k, v] of aggregated.comm) comm.set(k, v);
    }
  }
  const byComm = /* @__PURE__ */ new Map();
  for (const superNode of g.nodes) {
    const c = comm.get(superNode);
    const originals = toOriginal.get(superNode);
    if (!byComm.has(c)) byComm.set(c, []);
    byComm.get(c).push(...originals);
  }
  const communities = [];
  for (const members of byComm.values()) {
    members.sort();
    communities.push({ id: members[0], members });
  }
  communities.sort((a, b) => a.id.localeCompare(b.id));
  return communities;
}
var init_leiden = __esm({
  "graph/build/leiden.ts"() {
    "use strict";
  }
});

// graph/build/compile.ts
var compile_exports = {};
__export(compile_exports, {
  assembleGraph: () => assembleGraph,
  buildGraph: () => buildGraph,
  nodeFiles: () => nodeFiles,
  parseFile: () => parseFile,
  scanWikilinks: () => scanWikilinks
});
import { createHash as createHash3 } from "node:crypto";
import { readdirSync as readdirSync3, readFileSync as readFileSync9 } from "node:fs";
import { join as join9 } from "node:path";
function slugOf(id) {
  return id.split("@")[0];
}
function scanWikilinks(fromId, body, baseDate) {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const m of body.matchAll(/\[\[([^\]]+)\]\]/g)) {
    const to = m[1].trim();
    const id = deriveEdgeId(fromId, to, "cites");
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      from: fromId,
      to,
      rel: "cites",
      state: "inferred",
      confidence: "inferred",
      evidence: { quote: `[[${to}]]`, locator: "wikilink" },
      created_by: "graph-compile@v1",
      valid_from: baseDate,
      valid_to: null
    });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}
function nodeFiles(vaultDir) {
  const out = [];
  for (const tier of ["tier-a", "tier-b"]) {
    const dir = join9(vaultDir, tier);
    try {
      for (const f of readdirSync3(dir, { recursive: true, encoding: "utf-8" })) {
        if (f.endsWith(".md")) out.push(join9(dir, f));
      }
    } catch {
    }
  }
  return out.sort();
}
function parseFile(path) {
  const raw = readFileSync9(path, "utf-8");
  const { frontmatter, body } = parseNodeMarkdown(raw);
  const parsed = NodeFrontmatterSchema.safeParse(frontmatter);
  if (!parsed.success) return null;
  const n = parsed.data;
  return {
    node: {
      id: n.id,
      slug: slugOf(n.id),
      type: n.type,
      tier: n.tier,
      status: n.status,
      effective_from: n.effective_from,
      effective_to: n.effective_to,
      title: n.title
    },
    body,
    contentHash: createHash3("sha256").update(raw).digest("hex")
  };
}
function assembleGraph(vaultDir, parsedByPath) {
  const parsed = [...parsedByPath.values()].sort((a, b) => a.node.id.localeCompare(b.node.id));
  const nodes = parsed.map((p) => p.node);
  const existing = loadEdges(vaultDir);
  const wikilinkEdges = [];
  for (const p of parsed) wikilinkEdges.push(...scanWikilinks(p.node.id, p.body, "2026-07-01"));
  wikilinkEdges.sort((a, b) => a.id.localeCompare(b.id));
  const { edges } = mergeEdges(existing, wikilinkEdges);
  const byId = {};
  const bySlug = {};
  nodes.forEach((n, i) => {
    byId[n.id] = i;
    (bySlug[n.slug] ??= []).push(n.id);
  });
  const adjFrom = {};
  const adjTo = {};
  for (const e of edges) {
    ;
    (adjFrom[e.from] ??= []).push(e.id);
    (adjTo[e.to] ??= []).push(e.id);
  }
  const nodeSet = new Set(nodes.map((n) => n.id));
  const adjacency = {
    nodes: nodes.map((n) => n.id),
    edges: edges.filter((e) => nodeSet.has(e.from) && nodeSet.has(e.to) && e.state !== "rejected" && e.state !== "stale").map((e) => ({ a: e.from, b: e.to }))
  };
  const communities = detectCommunities(adjacency);
  return { schema_version: 1, nodes, edges, indices: { byId, bySlug, adjFrom, adjTo }, communities };
}
function buildGraph(vaultDir) {
  const parsedByPath = /* @__PURE__ */ new Map();
  for (const path of nodeFiles(vaultDir)) {
    const p = parseFile(path);
    if (p) parsedByPath.set(path, p);
  }
  return assembleGraph(vaultDir, parsedByPath);
}
var init_compile = __esm({
  "graph/build/compile.ts"() {
    "use strict";
    init_extractor2();
    init_merge();
    init_persist();
    init_frontmatter();
    init_node();
    init_leiden();
  }
});

// graph/build/incremental.ts
var incremental_exports = {};
__export(incremental_exports, {
  buildCache: () => buildCache,
  buildGraphIncremental: () => buildGraphIncremental,
  loadCache: () => loadCache,
  saveCache: () => saveCache
});
import { createHash as createHash4 } from "node:crypto";
import { existsSync as existsSync7, readFileSync as readFileSync10, writeFileSync as writeFileSync5 } from "node:fs";
function buildGraphIncremental(vaultDir, _prev, cache, stats) {
  const parsedByPath = /* @__PURE__ */ new Map();
  const prevCache = cache?.byPath ?? /* @__PURE__ */ new Map();
  let reparsed = 0;
  let reused = 0;
  for (const path of nodeFiles(vaultDir)) {
    const raw = readFileSync10(path, "utf-8");
    const hash = createHash4("sha256").update(raw).digest("hex");
    const cached = prevCache.get(path);
    if (cached && cached.contentHash === hash) {
      parsedByPath.set(path, cached);
      reused++;
    } else {
      const p = parseFile(path);
      if (p) {
        parsedByPath.set(path, p);
        reparsed++;
      }
    }
  }
  if (cache) cache.byPath = parsedByPath;
  if (stats) {
    stats.reparsed = reparsed;
    stats.reused = reused;
  }
  return assembleGraph(vaultDir, parsedByPath);
}
function buildCache(vaultDir) {
  const byPath = /* @__PURE__ */ new Map();
  for (const path of nodeFiles(vaultDir)) {
    const p = parseFile(path);
    if (p) byPath.set(path, p);
  }
  return { byPath };
}
function saveCache(cachePath, cache) {
  const obj = {};
  for (const [k, v] of cache.byPath) obj[k] = v;
  writeFileSync5(cachePath, JSON.stringify(obj));
}
function loadCache(cachePath) {
  if (!existsSync7(cachePath)) return null;
  const obj = JSON.parse(readFileSync10(cachePath, "utf-8"));
  return { byPath: new Map(Object.entries(obj)) };
}
var init_incremental = __esm({
  "graph/build/incremental.ts"() {
    "use strict";
    init_compile();
  }
});

// graph/build/report.ts
var report_exports = {};
__export(report_exports, {
  renderGraphReport: () => renderGraphReport
});
function renderGraphReport(graph) {
  const degree = /* @__PURE__ */ new Map();
  for (const n of graph.nodes) degree.set(n.id, 0);
  for (const e of graph.edges) {
    degree.set(e.from, (degree.get(e.from) ?? 0) + 1);
    degree.set(e.to, (degree.get(e.to) ?? 0) + 1);
  }
  const ranked = [...degree.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10);
  const statusById = new Map(graph.nodes.map((n) => [n.id, n.status]));
  const anomalies = graph.edges.filter((e) => e.state === "confirmed" && ["repealed", "amended"].includes(statusById.get(e.to) ?? "")).map((e) => `- ${e.id}: confirmed \u8FB9\u6307\u5411 ${statusById.get(e.to)} \u8282\u70B9 ${e.to}`).sort();
  const lines = [
    "# GRAPH_REPORT",
    "",
    `\u8282\u70B9\u6570: ${graph.nodes.length} | \u8FB9\u6570: ${graph.edges.length} | \u793E\u533A\u6570: ${graph.communities.length}`,
    "",
    "## \u5EA6\u6570\u699C\uFF08god nodes\uFF0C\u5165\u5EA6+\u51FA\u5EA6 Top 10\uFF09",
    ...ranked.map(([id, d], i) => `${i + 1}. ${id} \u2014 \u5EA6\u6570 ${d}`),
    "",
    "## \u793E\u533A\u805A\u7C7B",
    ...graph.communities.map((c) => `- \u793E\u533A ${c.id}\uFF08${c.members.length} \u8282\u70B9\uFF09: ${c.members.slice(0, 5).join(", ")}${c.members.length > 5 ? " \u2026" : ""}`),
    "",
    "## \u5F02\u5E38\u8FDE\u63A5\uFF08confirmed \u6307\u5411\u5931\u6548\u8282\u70B9\uFF09",
    ...anomalies.length ? anomalies : ["- \u65E0"],
    "",
    "## \u5EFA\u8BAE\u67E5\u8BE2",
    `- lexctl graph impact ${ranked[0]?.[0] ?? "<id>"} --transitive  # \u5EA6\u6570\u6700\u9AD8\u8282\u70B9\u7684\u4FEE\u8BA2\u5F71\u54CD\u9762`
  ];
  return lines.join("\n") + "\n";
}
var init_report = __esm({
  "graph/build/report.ts"() {
    "use strict";
  }
});

// vault-schema/stateMachine.ts
function isLegalTransition(from, to) {
  return LEGAL_TRANSITIONS.has(`${from}\u2192${to}`);
}
function assertTransition(edge, to) {
  if (!isLegalTransition(edge.state, to)) {
    throw new Error(
      `\u975E\u6CD5\u72B6\u6001\u8F6C\u79FB: ${edge.id} ${edge.state}\u2192${to}\uFF08\u5408\u6CD5\uFF1Ainferred\u2192confirmed|rejected\uFF0C\u4EFB\u610F\u2192stale\uFF0C\u540C\u6001\u975E\u8F6C\u79FB\uFF09`
    );
  }
}
var LEGAL_TRANSITIONS;
var init_stateMachine = __esm({
  "vault-schema/stateMachine.ts"() {
    "use strict";
    init_edge();
    LEGAL_TRANSITIONS = /* @__PURE__ */ new Set([
      "inferred\u2192confirmed",
      "inferred\u2192rejected",
      "inferred\u2192stale",
      "confirmed\u2192stale",
      "rejected\u2192stale"
    ]);
  }
});

// graph/extract/confirm.ts
var confirm_exports = {};
__export(confirm_exports, {
  confirmEdge: () => confirmEdge,
  rejectEdge: () => rejectEdge
});
function audit(opts, kind, edge) {
  if (!opts.auditDir) return;
  appendAudit(opts.auditDir, opts.matterId ?? "M-GRAPH", {
    actor: "human",
    ts: opts.at,
    kind,
    basis: `${edge.id} ${edge.from}\u2192${edge.to} rel=${edge.rel} by=${opts.by}`
  });
}
function confirmEdge(edge, opts) {
  assertTransition(edge, "confirmed");
  const updated = { ...edge, state: "confirmed", confirmed_by: opts.by, confirmed_at: opts.at };
  audit(opts, "edge-confirm", updated);
  return updated;
}
function rejectEdge(edge, opts) {
  assertTransition(edge, "rejected");
  const updated = { ...edge, state: "rejected", confirmed_by: opts.by, confirmed_at: opts.at };
  audit(opts, "edge-reject", updated);
  return updated;
}
var init_confirm = __esm({
  "graph/extract/confirm.ts"() {
    "use strict";
    init_log();
    init_stateMachine();
  }
});

// hooks/outbound-gate/queue.ts
var queue_exports = {};
__export(queue_exports, {
  GateError: () => GateError,
  approve: () => approve,
  listQueue: () => listQueue,
  load: () => load,
  park: () => park,
  reject: () => reject
});
import { existsSync as existsSync8, mkdirSync as mkdirSync6, readdirSync as readdirSync4, readFileSync as readFileSync11, writeFileSync as writeFileSync6 } from "node:fs";
import { join as join10 } from "node:path";
function assertSafeId(id) {
  if (!ID_RE.test(id)) {
    throw new GateError("bad-id", `\u975E\u6CD5\u961F\u5217 id "${id}"\uFF08\u4EC5\u5141\u8BB8\u5B57\u6BCD\u6570\u5B57/-/_\uFF0C\u9632\u8DEF\u5F84\u7A7F\u8D8A\uFF09`);
  }
}
function pathOf(opts, id) {
  assertSafeId(id);
  return join10(opts.queueDir, `${id}.json`);
}
function save(opts, a) {
  mkdirSync6(opts.queueDir, { recursive: true });
  writeFileSync6(pathOf(opts, a.id), JSON.stringify(a, null, 2) + "\n");
}
function load(opts, id) {
  const p = pathOf(opts, id);
  if (!existsSync8(p)) throw new GateError("not-found", `\u5F85\u5BA1\u52A8\u4F5C\u4E0D\u5B58\u5728: ${id}`);
  return JSON.parse(readFileSync11(p, "utf-8"));
}
function listQueue(opts) {
  if (!existsSync8(opts.queueDir)) return [];
  return readdirSync4(opts.queueDir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync11(join10(opts.queueDir, f), "utf-8"))).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
function park(opts, input) {
  assertSafeId(input.id);
  const a = { ...input, status: "pending", approvals: [] };
  save(opts, a);
  return a;
}
function approve(opts, id, approver, at) {
  if (!opts.approvers.includes(approver)) {
    throw new GateError("unauthorized", `\u5BA1\u6279\u4EBA ${approver} \u4E0D\u5728\u6388\u6743\u540D\u5355\uFF08owner-only\uFF09`);
  }
  const a = load(opts, id);
  if (a.status !== "pending") {
    throw new GateError("already-decided", `\u52A8\u4F5C ${id} \u5DF2\u4E3A\u7EC8\u6001 ${a.status}\uFF0C\u4E0D\u53EF\u518D\u88C1\u51B3`);
  }
  if (a.approvals.includes(approver)) {
    throw new GateError("duplicate-approver", `\u5BA1\u6279\u4EBA ${approver} \u5DF2\u88C1\u51B3\u8FC7\uFF08high \u53CC\u4EBA\u5BA1\u9700\u4E24\u540D\u4E0D\u540C\u5BA1\u6279\u4EBA\uFF09`);
  }
  a.approvals.push(approver);
  const need = a.sensitivity === "high" ? 2 : 1;
  if (a.approvals.length >= need) {
    a.status = "approved";
    a.decidedAt = at;
  }
  save(opts, a);
  return a;
}
function reject(opts, id, approver, at) {
  if (!opts.approvers.includes(approver)) {
    throw new GateError("unauthorized", `\u5BA1\u6279\u4EBA ${approver} \u4E0D\u5728\u6388\u6743\u540D\u5355\uFF08owner-only\uFF09`);
  }
  const a = load(opts, id);
  if (a.status !== "pending") {
    throw new GateError("already-decided", `\u52A8\u4F5C ${id} \u5DF2\u4E3A\u7EC8\u6001 ${a.status}`);
  }
  a.status = "rejected";
  a.decidedAt = at;
  save(opts, a);
  return a;
}
var GateError, ID_RE;
var init_queue = __esm({
  "hooks/outbound-gate/queue.ts"() {
    "use strict";
    GateError = class extends Error {
      reason;
      constructor(reason, message) {
        super(`[${reason}] ${message}`);
        this.name = "GateError";
        this.reason = reason;
      }
    };
    ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
  }
});

// doc-tools/pdf/extract.ts
import { createRequire } from "node:module";
import { dirname as dirname5, join as join11 } from "node:path";
async function loadPdfjs() {
  return import("pdfjs-dist/legacy/build/pdf.mjs");
}
function standardFontDataUrl() {
  const pkg = require_.resolve("pdfjs-dist/package.json");
  return join11(dirname5(pkg), "standard_fonts") + "/";
}
async function extractPdfText(buffer) {
  const pdfjs = await loadPdfjs();
  let doc;
  try {
    doc = await pdfjs.getDocument({
      data: new Uint8Array(buffer),
      useWorkerFetch: false,
      standardFontDataUrl: standardFontDataUrl()
    }).promise;
  } catch (err) {
    throw new PdfError("bad-pdf", `PDF \u89E3\u6790\u5931\u8D25: ${err.message}`);
  }
  const parts = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    for (const item of tc.items) {
      if ("str" in item) {
        parts.push(item.str);
        if (item.hasEOL) parts.push("\n");
      }
    }
    parts.push("\n");
  }
  const text = parts.join("").trim();
  if (text === "") {
    throw new PdfError(
      "needs-ocr",
      `PDF ${doc.numPages} \u9875\u5747\u65E0\u6587\u672C\u5C42\uFF08\u7591\u4F3C\u626B\u63CF\u4EF6\uFF09\uFF0C\u9700 OCR \u5F15\u64CE\u5904\u7406`
    );
  }
  return { text, pageCount: doc.numPages };
}
var PdfError, require_;
var init_extract = __esm({
  "doc-tools/pdf/extract.ts"() {
    "use strict";
    PdfError = class extends Error {
      reason;
      constructor(reason, message) {
        super(`[${reason}] ${message}`);
        this.name = "PdfError";
        this.reason = reason;
      }
    };
    require_ = createRequire(import.meta.url);
  }
});

// doc-tools/pdf/ocr.ts
import { spawn } from "node:child_process";
var OcrError, CommandOcrEngine;
var init_ocr = __esm({
  "doc-tools/pdf/ocr.ts"() {
    "use strict";
    OcrError = class extends Error {
      reason;
      constructor(reason, message) {
        super(`[${reason}] ${message}`);
        this.name = "OcrError";
        this.reason = reason;
      }
    };
    CommandOcrEngine = class {
      opts;
      constructor(opts) {
        this.opts = { args: [], timeoutMs: 6e4, ...opts };
      }
      async recognize(inputPath) {
        const { command, args, timeoutMs } = this.opts;
        return new Promise((resolve2, reject2) => {
          let child;
          try {
            child = spawn(command, [...args, inputPath], { stdio: ["ignore", "pipe", "pipe"] });
          } catch (err) {
            reject2(new OcrError("engine-missing", `OCR \u5F15\u64CE\u542F\u52A8\u5931\u8D25: ${err.message}`));
            return;
          }
          let stdout = "";
          let stderr = "";
          let settled = false;
          let killTimer = null;
          const timeout = setTimeout(() => {
            try {
              child.kill("SIGTERM");
            } catch {
            }
            killTimer = setTimeout(() => {
              try {
                child.kill("SIGKILL");
              } catch {
              }
            }, 500);
            finish(new OcrError("timeout", `OCR \u8D85\u65F6\uFF08${timeoutMs}ms\uFF09\uFF0C\u5DF2\u53D1\u9001\u7EC8\u6B62\u4FE1\u53F7`));
          }, timeoutMs);
          const finish = (err, text) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            if (err) reject2(err);
            else resolve2(text);
          };
          child.stdout.on("data", (d) => stdout += d.toString());
          child.stderr.on("data", (d) => stderr += d.toString());
          child.on(
            "error",
            (err) => finish(new OcrError("engine-missing", `OCR \u5F15\u64CE\u4E0D\u53EF\u7528: ${err.message}`))
          );
          child.on("close", (code) => {
            if (killTimer) clearTimeout(killTimer);
            if (settled) return;
            if (code !== 0) {
              finish(new OcrError("engine-failed", `OCR \u5F15\u64CE\u9000\u51FA\u7801 ${code}: ${stderr.slice(0, 200)}`));
              return;
            }
            try {
              const parsed = JSON.parse(stdout);
              if (typeof parsed.text !== "string") {
                finish(new OcrError("bad-output", "OCR \u8F93\u51FA\u7F3A\u5C11 text \u5B57\u6BB5\uFF08\u5951\u7EA6\u8FDD\u89C4\uFF09"));
                return;
              }
              finish(null, parsed.text);
            } catch {
              finish(new OcrError("bad-output", `OCR \u8F93\u51FA\u975E\u6CD5 JSON: ${stdout.slice(0, 120)}`));
            }
          });
        });
      }
    };
  }
});

// doc-tools/pdf/index.ts
var pdf_exports = {};
__export(pdf_exports, {
  CommandOcrEngine: () => CommandOcrEngine,
  OcrError: () => OcrError,
  PdfError: () => PdfError,
  extractPdf: () => extractPdf,
  extractPdfText: () => extractPdfText
});
import { mkdtempSync, rmSync as rmSync2, writeFileSync as writeFileSync7 } from "node:fs";
import { tmpdir } from "node:os";
import { join as join12 } from "node:path";
async function extractPdf(buffer, opts = {}) {
  try {
    const r = await extractPdfText(buffer);
    return { text: r.text, source: "text-layer", pageCount: r.pageCount };
  } catch (err) {
    if (err instanceof PdfError && err.reason === "needs-ocr" && opts.ocr) {
      const tmp = mkdtempSync(join12(tmpdir(), "lexccl-ocr-"));
      try {
        const p = join12(tmp, "input.pdf");
        writeFileSync7(p, buffer);
        const text = await opts.ocr.recognize(p);
        return { text, source: "ocr" };
      } finally {
        rmSync2(tmp, { recursive: true, force: true });
      }
    }
    throw err;
  }
}
var init_pdf = __esm({
  "doc-tools/pdf/index.ts"() {
    "use strict";
    init_extract();
    init_extract();
    init_ocr();
  }
});

// lexctl.ts
import { readFileSync as readFileSync12 } from "node:fs";
import { join as join13 } from "node:path";

// cli-helpers.ts
import { existsSync } from "node:fs";
import { join } from "node:path";
function resolveDefaultPlaybook(baseDir = import.meta.dirname ?? ".") {
  const rel = ["skills", "review-contract", "playbooks", "nda-review-v1.json"];
  const candidates = [join(baseDir, ...rel), join(baseDir, "..", ...rel)];
  return candidates.find(existsSync) ?? candidates[0];
}

// mirror-pipeline/flkClient.ts
var MirrorError = class extends Error {
  reason;
  constructor(reason, message) {
    super(`[${reason}] ${message}`);
    this.name = "MirrorError";
    this.reason = reason;
  }
};
function asRecord(v, ctx) {
  if (v === null || typeof v !== "object") {
    throw new MirrorError("bad-response", `${ctx}: \u54CD\u5E94\u4E0D\u662F\u5BF9\u8C61`);
  }
  return v;
}
var FlkClient = class {
  fetchImpl;
  baseUrl;
  constructor(fetchImpl, baseUrl = "https://flk.npc.gov.cn") {
    this.fetchImpl = fetchImpl;
    this.baseUrl = baseUrl;
  }
  async request(path, init) {
    let res;
    try {
      res = await this.fetchImpl(this.baseUrl + path, init);
    } catch (err) {
      throw new MirrorError("network", `${path}: ${err.message}`);
    }
    if (res.status !== 200) {
      throw new MirrorError("http-status", `${path}: HTTP ${res.status}\uFF08fail-closed\uFF09`);
    }
    const body = asRecord(await res.json(), path);
    if ("code" in body && body["code"] !== 200) {
      throw new MirrorError("api-code", `${path}: code=${String(body["code"])} msg=${String(body["msg"] ?? "")}`);
    }
    return body;
  }
  /** POST /law-search/highSearch/highSearch — 按标题检索（元数据+bbbs 权威源） */
  async highSearch(title, page = 1, pageSize = 10) {
    const body = await this.request("/law-search/highSearch/highSearch", {
      method: "post",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dataList: [{ fieldName: "title", values: [title], link: 0, searchType: 1 }],
        pageNum: page,
        pageSize
      })
    });
    const rows = body["rows"];
    if (!Array.isArray(rows)) {
      throw new MirrorError("bad-response", "highSearch: rows \u7F3A\u5931");
    }
    return rows.map((r, i) => {
      const rec = asRecord(r, `highSearch rows[${i}]`);
      const row = {
        bbbs: String(rec["bbbs"] ?? ""),
        // title 含 <em> 高亮标签，剥除
        title: String(rec["title"] ?? "").replace(/<[^>]+>/g, ""),
        gbrq: String(rec["gbrq"] ?? ""),
        sxrq: String(rec["sxrq"] ?? ""),
        sxx: Number(rec["sxx"]),
        flxz: String(rec["flxz"] ?? ""),
        zdjgName: String(rec["zdjgName"] ?? "")
      };
      if (rec["flfgCodeId"] !== void 0) row.flfgCodeId = Number(rec["flfgCodeId"]);
      if (!row.bbbs || Number.isNaN(row.sxx)) {
        throw new MirrorError("bad-response", `highSearch rows[${i}]: bbbs/sxx \u7F3A\u5931`);
      }
      return row;
    });
  }
  /** GET /law-search/search/flfgDetails?bbbs=… — 详情（元数据 + 条文树骨架） */
  async flfgDetails(bbbs) {
    const body = await this.request(`/law-search/search/flfgDetails?bbbs=${encodeURIComponent(bbbs)}`);
    const data = asRecord(body["data"], "flfgDetails.data");
    const content = data["content"];
    if (content === null || typeof content !== "object") {
      throw new MirrorError("bad-response", "flfgDetails: content \u6761\u6587\u6811\u7F3A\u5931");
    }
    return {
      bbbs: String(data["bbbs"] ?? bbbs),
      title: String(data["title"] ?? ""),
      gbrq: String(data["gbrq"] ?? ""),
      sxrq: String(data["sxrq"] ?? ""),
      sxx: Number(data["sxx"]),
      flxz: String(data["flxz"] ?? ""),
      zdjgName: String(data["zdjgName"] ?? ""),
      content
    };
  }
};

// mirror-pipeline/fulltext.ts
import { readFileSync } from "node:fs";
var RecordedAcquirer = class {
  fixturePath;
  constructor(fixturePath) {
    this.fixturePath = fixturePath;
  }
  async acquire(law) {
    let raw;
    try {
      raw = readFileSync(this.fixturePath, "utf-8");
    } catch (err) {
      throw new MirrorError(
        "fulltext-unavailable",
        `RecordedAcquirer: \u65E0\u6CD5\u8BFB\u53D6 fixture ${this.fixturePath}\uFF08${err.message}\uFF09\u2014\u2014${law.title} \u6B63\u6587\u83B7\u53D6\u5931\u8D25\uFF08fail-closed\uFF09`
      );
    }
    const obj = JSON.parse(raw);
    return new Map(Object.entries(obj));
  }
};

// mirror-pipeline/pipeline.ts
import { existsSync as existsSync2, mkdirSync, readFileSync as readFileSync2, writeFileSync } from "node:fs";
import { dirname, join as join2 } from "node:path";

// mirror-pipeline/incremental.ts
function diffMirrorState(prev, current) {
  const prevMap = new Map((prev?.entries ?? []).map((e) => [e.bbbs, e]));
  const added = [];
  const changed = [];
  const seen = /* @__PURE__ */ new Set();
  for (const row of current) {
    seen.add(row.bbbs);
    const old = prevMap.get(row.bbbs);
    if (!old) {
      added.push(row.bbbs);
    } else if (old.sxx !== row.sxx || old.sxrq !== row.sxrq) {
      changed.push(row.bbbs);
    }
  }
  const removed = [...prevMap.keys()].filter((b) => !seen.has(b));
  return { added, changed, removed };
}

// mirror-pipeline/splitter.ts
init_normalize();

// mirror-pipeline/sxxMap.ts
var DEFAULT_SXX_MAP = {
  // 前端 L4e 映射逆向核实（2026-07）：已废止=1 / 已修改=2 / 有效=3 / 尚未生效=4
  1: "repealed",
  2: "amended",
  3: "effective"
};
function mapSxx(sxx, map = DEFAULT_SXX_MAP) {
  const status = map[sxx];
  if (status === void 0) {
    throw new MirrorError(
      "sxx-unknown",
      `\u672A\u77E5\u65F6\u6548\u6027\u4EE3\u7801 sxx=${sxx}\u2014\u2014\u6620\u5C04\u8868\u672A\u6838\u5B9E\u8BE5\u7801\uFF0Cfail-closed\uFF08\u5728 SxxMap \u4E2D\u663E\u5F0F\u914D\u7F6E\u540E\u91CD\u8BD5\uFF09`
    );
  }
  return status;
}

// mirror-pipeline/splitter.ts
init_chineseNumeral();
function parseArticleNumber(title) {
  const m = title.trim().match(/^第([零一二三四五六七八九十百千]+)条$/);
  if (!m) {
    throw new MirrorError("bad-article-number", `\u975E\u6761\u7EA7\u6807\u9898\u6216\u542B\u5206\u6761\u540E\u7F00: "${title}"`);
  }
  try {
    return String(parseChineseNumeral(m[1]));
  } catch (err) {
    throw new MirrorError("bad-article-number", err.message);
  }
}
function collectArticleNodes(root) {
  const out = [];
  const walk = (n) => {
    if (/^第[零一二三四五六七八九十百千]+条$/.test(n.title.trim())) {
      out.push(n);
    }
    for (const c of n.children ?? []) walk(c);
  };
  walk(root);
  return out;
}
function classify(flxz) {
  if (flxz.includes("\u53F8\u6CD5\u89E3\u91CA")) return { dir: "\u53F8\u6CD5\u89E3\u91CA", type: "judicial-interpretation" };
  if (flxz.includes("\u884C\u653F\u6CD5\u89C4") || flxz.includes("\u6761\u4F8B")) return { dir: "\u884C\u653F\u6CD5\u89C4", type: "regulation" };
  return { dir: "\u6CD5\u5F8B", type: "statute-article" };
}
function shortLawName(title) {
  return title.replace(/^中华人民共和国/, "");
}
function splitLaw(details, fulltext, opts) {
  const articles = collectArticleNodes(details.content);
  if (articles.length === 0) {
    throw new MirrorError("empty-tree", `${details.title}: \u6761\u6587\u6811\u4E3A\u7A7A\u6216\u65E0\u6761\u7EA7\u8282\u70B9\uFF08fail-closed\uFF09`);
  }
  const status = mapSxx(details.sxx, opts.sxxMap);
  const needsEnd = status === "repealed" || status === "amended";
  if (needsEnd && (opts.effectiveTo === void 0 || opts.effectiveTo === null)) {
    throw new MirrorError("effective-to-missing", `${details.title}: status=${status} \u9700 effectiveTo\uFF08flk \u4E0D\u63D0\u4F9B\u5E9F\u6B62/\u4FEE\u6539\u65E5\uFF0C\u987B manifest \u663E\u5F0F\u4F9B\uFF09\uFF0Cfail-closed`);
  }
  const effectiveTo = needsEnd ? opts.effectiveTo : null;
  const { dir, type } = classify(details.flxz);
  const lawDir = `${dir}/${shortLawName(details.title)}`;
  const wanted = opts.articleFilter ? new Set(opts.articleFilter) : null;
  const files = [];
  const missing = [];
  for (const node of articles) {
    const num = parseArticleNumber(node.title);
    if (wanted && !wanted.has(num)) continue;
    const body = fulltext.get(num);
    if (body === void 0 || body.trim() === "") {
      missing.push(num);
      continue;
    }
    files.push({
      // tier-a/ 前缀 + @版本 文件名：对齐 vault 读取端布局（loadVault 仅扫 tier-a/tier-b）
      // 与 mini-vault 约定一致（第577条@2021-01-01.md），防版本链文件名冲突
      relPath: `tier-a/${lawDir}/\u7B2C${num}\u6761@${opts.effectiveFrom}.md`,
      frontmatter: {
        id: `${opts.lawSlug}-${num}@${opts.effectiveFrom}`,
        type,
        title: `${details.title} ${node.title}`,
        tier: "A",
        source: "\u56FD\u5BB6\u6CD5\u5F8B\u6CD5\u89C4\u6570\u636E\u5E93",
        source_url: opts.sourceUrl ?? `https://flk.npc.gov.cn/law-search/search/flfgDetails?bbbs=${details.bbbs}`,
        effective_from: opts.effectiveFrom,
        effective_to: effectiveTo,
        status,
        jurisdiction: opts.jurisdiction ?? "CN-national",
        snapshot_hash: computeSnapshotHash(body)
      },
      body: body.trim()
    });
  }
  if (missing.length > 0) {
    throw new MirrorError(
      "fulltext-missing",
      `${details.title}: \u7B2C ${missing.slice(0, 10).join("\u3001")} \u6761\u7F3A\u6B63\u6587${missing.length > 10 ? ` \u7B49 ${missing.length} \u6761` : ""}\uFF08fail-closed\uFF0C\u4E0D\u9759\u9ED8\u8DF3\u8FC7\uFF09`
    );
  }
  if (wanted) {
    const found = new Set(files.map((f) => f.frontmatter["id"]));
    const notInTree = [...wanted].filter(
      (n) => !found.has(`${opts.lawSlug}-${n}@${opts.effectiveFrom}`)
    );
    if (notInTree.length > 0) {
      throw new MirrorError(
        "article-not-in-tree",
        `${details.title}: articleFilter \u4E2D\u7B2C ${notInTree.join("\u3001")} \u6761\u4E0D\u5728\u6761\u6587\u6811\u4E2D\uFF08fail-closed\uFF09`
      );
    }
  }
  return files;
}

// mirror-pipeline/pipeline.ts
function toFrontmatterYaml(fm) {
  const lines = Object.entries(fm).map(([k, v]) => {
    if (v === null) return `${k}: null`;
    if (typeof v === "boolean" || typeof v === "number") return `${k}: ${v}`;
    return `${k}: ${String(v)}`;
  });
  return `---
${lines.join("\n")}
---
`;
}
async function runMirrorSync(opts) {
  const stateFile = opts.stateFile ?? join2(opts.outDir, "mirror-state.json");
  let prevState = null;
  if (existsSync2(stateFile)) {
    prevState = JSON.parse(readFileSync2(stateFile, "utf-8"));
  }
  let articlesWritten = 0;
  let lawsSynced = 0;
  let skippedUnchanged = 0;
  const stateEntries = [];
  for (const law of opts.laws) {
    const rows = await opts.client.highSearch(law.searchTitle, 1, 10);
    const exact = rows.find((r) => r.title === law.searchTitle) ?? rows[0];
    if (!exact) {
      throw new MirrorError("law-not-found", `\u68C0\u7D22\u65E0\u7ED3\u679C: ${law.searchTitle}\uFF08fail-closed\uFF09`);
    }
    stateEntries.push({ bbbs: exact.bbbs, sxx: exact.sxx, sxrq: exact.sxrq, title: exact.title });
    const diff = diffMirrorState(prevState, [exact]);
    if (prevState && diff.added.length === 0 && diff.changed.length === 0) {
      skippedUnchanged++;
      continue;
    }
    const details = await opts.client.flfgDetails(exact.bbbs);
    const fulltext = await opts.acquirer.acquire({ bbbs: exact.bbbs, title: exact.title });
    const splitOpts = {
      lawSlug: law.lawSlug,
      effectiveFrom: details.sxrq
    };
    if (law.articleFilter) splitOpts.articleFilter = law.articleFilter;
    if (law.effectiveTo !== void 0) splitOpts.effectiveTo = law.effectiveTo;
    if (opts.sxxMap) splitOpts.sxxMap = opts.sxxMap;
    const files = splitLaw(details, fulltext, splitOpts);
    for (const f of files) {
      const abs = join2(opts.outDir, f.relPath);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, toFrontmatterYaml(f.frontmatter) + f.body + "\n");
      articlesWritten++;
    }
    lawsSynced++;
  }
  const mergedByTitle = /* @__PURE__ */ new Map();
  for (const e of prevState?.entries ?? []) mergedByTitle.set(e.title, e);
  for (const e of stateEntries) mergedByTitle.set(e.title, e);
  const newState = {
    schema_version: 1,
    synced_at: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
    entries: [...mergedByTitle.values()].sort((a, b) => a.title.localeCompare(b.title))
  };
  mkdirSync(dirname(stateFile), { recursive: true });
  writeFileSync(stateFile, JSON.stringify(newState, null, 2) + "\n");
  return { lawsSynced, articlesWritten, skippedUnchanged };
}

// lexctl.ts
function getFlag(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : void 0;
}
function replayFetch(recordedDir) {
  return async (url) => {
    if (url.includes("/law-search/highSearch/highSearch")) {
      return {
        status: 200,
        json: async () => JSON.parse(readFileSync12(join13(recordedDir, "highSearch-minfadian.json"), "utf-8"))
      };
    }
    if (url.includes("/law-search/search/flfgDetails")) {
      return {
        status: 200,
        json: async () => JSON.parse(readFileSync12(join13(recordedDir, "flfgDetails-minfadian.json"), "utf-8"))
      };
    }
    throw new Error(`replay \u6A21\u5F0F\u7981\u6B62\u672A\u5F55\u5236\u7684\u8BF7\u6C42: ${url}`);
  };
}
async function main(argv) {
  const [cmd, sub, ...rest] = argv;
  if (cmd === "vault" && sub === "check") {
    const dir = getFlag(rest, "--dir");
    if (!dir) {
      process.stderr.write("\u7528\u6CD5: lexctl vault check --dir <vault> [--json]\n");
      return 1;
    }
    const { runVaultCheck: runVaultCheck2 } = await Promise.resolve().then(() => (init_vault_ci(), vault_ci_exports));
    const result = runVaultCheck2(dir);
    if (rest.includes("--json")) {
      process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    } else {
      for (const d of result.diagnostics) {
        process.stdout.write(`[${d.severity}] ${d.check} ${d.file}: ${d.message}
`);
      }
      process.stdout.write(
        `vault check: nodes=${result.nodeCount} edges=${result.edgeCount} errors=${result.errorCount} warnings=${result.warningCount} \u2192 ${result.ok ? "OK" : "FAIL"}
`
      );
    }
    return result.ok ? 0 : 1;
  }
  if (cmd === "research") {
    const flags = sub !== void 0 ? [sub, ...rest] : rest;
    const query = getFlag(flags, "--query");
    const sourcesFile = getFlag(flags, "--sources");
    const vaultDir = getFlag(flags, "--vault");
    if (!query || !sourcesFile || !vaultDir) {
      process.stderr.write("\u7528\u6CD5: lexctl research --query <q> --sources <json> --vault <dir> [--base-date <d>] [--json]\n");
      return 1;
    }
    const { researchMemo: researchMemo2 } = await Promise.resolve().then(() => (init_engine(), engine_exports));
    const sources = JSON.parse(readFileSync12(sourcesFile, "utf-8"));
    const r = await researchMemo2(query, sources, { vaultDir, baseDate: getFlag(flags, "--base-date") ?? "2026-07-01" });
    if (flags.includes("--json")) process.stdout.write(JSON.stringify({ memo: r.memo, blocked: r.blocked }, null, 2) + "\n");
    else process.stdout.write(r.memo + `
[\u6838\u67E5\u95E8: ${r.blocked ? "\u4E0D\u53EF\u653E\u884C" : "\u901A\u8FC7"}]
`);
    return r.blocked ? 1 : 0;
  }
  if (cmd === "draft") {
    const flags = sub !== void 0 ? [sub, ...rest] : rest;
    const clausesFile = getFlag(flags, "--clauses");
    const title = getFlag(flags, "--title");
    const vaultDir = getFlag(flags, "--vault");
    if (!clausesFile || !title || !vaultDir) {
      process.stderr.write("\u7528\u6CD5: lexctl draft --clauses <json> --title <t> --vault <dir> [--base-date <d>] [--json]\n");
      return 1;
    }
    const { draftContract: draftContract2 } = await Promise.resolve().then(() => (init_engine2(), engine_exports2));
    const clauses = JSON.parse(readFileSync12(clausesFile, "utf-8"));
    const r = await draftContract2(clauses, { vaultDir, baseDate: getFlag(flags, "--base-date") ?? "2026-07-01", title });
    if (flags.includes("--json")) process.stdout.write(JSON.stringify({ text: r.text, blocked: r.blocked }, null, 2) + "\n");
    else process.stdout.write(r.text + `
[\u6838\u67E5\u95E8: ${r.blocked ? "\u4E0D\u53EF\u653E\u884C" : "\u901A\u8FC7"}]
`);
    return r.blocked ? 1 : 0;
  }
  if (cmd === "redline" && sub !== "docx") {
    const flags = sub !== void 0 ? [sub, ...rest] : rest;
    const oldF = getFlag(flags, "--old");
    const newF = getFlag(flags, "--new");
    const vaultDir = getFlag(flags, "--vault");
    if (!oldF || !newF || !vaultDir) {
      process.stderr.write("\u7528\u6CD5: lexctl redline --old <docx> --new <docx> --vault <dir> [--base-date <d>] [--json]\n");
      return 1;
    }
    const { parseDocx: parseDocx2 } = await Promise.resolve().then(() => (init_parse(), parse_exports));
    const { redlineAnalysis: redlineAnalysis2 } = await Promise.resolve().then(() => (init_engine3(), engine_exports3));
    const oldTree = (await parseDocx2(readFileSync12(oldF))).tree;
    const newTree = (await parseDocx2(readFileSync12(newF))).tree;
    const r = await redlineAnalysis2(oldTree, newTree, { vaultDir, baseDate: getFlag(flags, "--base-date") ?? "2026-07-01" });
    if (flags.includes("--json")) process.stdout.write(JSON.stringify({ changes: r.changes, citedStatutes: r.citedStatutes, blocked: r.blocked }, null, 2) + "\n");
    else process.stdout.write(`redline: ${r.changes.length} \u5904\u53D8\u66F4\uFF0C\u5F15\u7528\u6CD5\u6761 ${r.citedStatutes.join(", ") || "\u65E0"}
[\u6838\u67E5\u95E8: ${r.blocked ? "\u4E0D\u53EF\u653E\u884C" : "\u901A\u8FC7"}]
`);
    return r.blocked ? 1 : 0;
  }
  if (cmd === "dd") {
    const flags = sub !== void 0 ? [sub, ...rest] : rest;
    const dir = getFlag(flags, "--dir");
    const matterDir = getFlag(flags, "--matter");
    const vaultDir = getFlag(flags, "--vault");
    if (!dir || !matterDir || !vaultDir) {
      process.stderr.write("\u7528\u6CD5: lexctl dd --dir <\u5408\u540C\u96C6> --matter <dir> --vault <dir> [--playbook <path>] [--json]\n");
      return 1;
    }
    const { readdirSync: readdirSync5 } = await import("node:fs");
    const { loadMatter: loadMatter2 } = await Promise.resolve().then(() => (init_discover(), discover_exports));
    const { runBatchDd: runBatchDd2 } = await Promise.resolve().then(() => (init_batch(), batch_exports));
    const { PlaybookSchema: PlaybookSchema2 } = await Promise.resolve().then(() => (init_playbook(), playbook_exports));
    const m = loadMatter2(matterDir);
    const pbPath = getFlag(flags, "--playbook") ?? resolveDefaultPlaybook();
    const playbook = PlaybookSchema2.parse(JSON.parse(readFileSync12(pbPath, "utf-8")));
    const files = readdirSync5(dir).filter((f) => f.endsWith(".docx")).map((f) => join13(dir, f));
    const r = await runBatchDd2(files, { playbook, matterId: m.frontmatter.matter_id, baseDate: m.frontmatter.base_date, vaultDir });
    if (flags.includes("--json")) process.stdout.write(JSON.stringify(r, null, 2) + "\n");
    else process.stdout.write(`dd: ${r.summary.total} \u4EFD\uFF08reviewed=${r.summary.reviewed} failed=${r.summary.failed} blocked=${r.summary.blocked}\uFF09
`);
    return 0;
  }
  if (cmd === "promote") {
    const flags = sub !== void 0 ? [sub, ...rest] : rest;
    const slug = getFlag(flags, "--slug");
    const verifiedFile = getFlag(flags, "--verified");
    const vaultDir = getFlag(flags, "--vault");
    if (!slug || !verifiedFile || !vaultDir) {
      process.stderr.write("\u7528\u6CD5: lexctl promote --slug <s> --verified <json> --vault <dir> [--audit <dir>]\n");
      return 1;
    }
    const { promoteToTierB: promoteToTierB2 } = await Promise.resolve().then(() => (init_promote(), promote_exports));
    const verified = JSON.parse(readFileSync12(verifiedFile, "utf-8"));
    const auditDir = getFlag(flags, "--audit");
    const r = promoteToTierB2(verified, vaultDir, auditDir ? { auditDir } : {});
    process.stdout.write(`promote: ${r.nodeId} tier=B ${r.created ? "\u5DF2\u5EFA" : "\u5DF2\u5B58\u5728\uFF08\u53BB\u91CD\uFF09"} \u2192 ${r.path}
`);
    return 0;
  }
  if (cmd === "hook" && sub === "graph-route") {
    const chunks = [];
    for await (const c of process.stdin) chunks.push(c);
    let payload = null;
    try {
      payload = JSON.parse(Buffer.concat(chunks).toString("utf-8"));
    } catch {
      payload = null;
    }
    const { decideGraphRoute: decideGraphRoute2 } = await Promise.resolve().then(() => (init_route(), route_exports));
    const lx = payload && typeof payload === "object" ? payload["_lexccl"] : null;
    const vaultDir = lx?.["vaultDir"] ?? getFlag(rest, "--vault") ?? "";
    const matterDir = lx?.["matterDir"] ?? getFlag(rest, "--matter") ?? "";
    const out = decideGraphRoute2(payload, { vaultDir, matterDir, hinted: /* @__PURE__ */ new Set() });
    process.stdout.write(JSON.stringify(out));
    return 0;
  }
  if (cmd === "graph" && (sub === "query" || sub === "path" || sub === "explain" || sub === "impact")) {
    const graphPath = getFlag(rest, "--graph");
    if (!graphPath) {
      process.stderr.write("\u7528\u6CD5: lexctl graph <query|path|explain|impact> [args] --graph <graph.json> [--json]\n");
      return 1;
    }
    const { loadGraph: loadGraph2 } = await Promise.resolve().then(() => (init_loader(), loader_exports));
    const g = loadGraph2(graphPath);
    const jsonOut = rest.includes("--json");
    if (sub === "impact") {
      const root = rest[0];
      if (!root) {
        process.stderr.write("\u7528\u6CD5: lexctl graph impact <id> --graph <graph.json> [--transitive] [--base-date <d>] [--include-stale] [--json]\n");
        return 1;
      }
      const { impact: impact2 } = await Promise.resolve().then(() => (init_impact(), impact_exports));
      const r = impact2(g, root, {
        transitive: rest.includes("--transitive"),
        baseDate: getFlag(rest, "--base-date"),
        includeStale: rest.includes("--include-stale")
      });
      if (jsonOut) process.stdout.write(JSON.stringify(r, null, 2) + "\n");
      else {
        process.stdout.write(`impact ${r.root}: ${r.affected.length} \u53D7\u5F71\u54CD\u8282\u70B9
`);
        for (const a of r.affected) process.stdout.write(`  [${a.distance}] ${a.id} (${a.type})
`);
      }
      return 0;
    }
    if (sub === "query") {
      const { queryNodes: queryNodes2 } = await Promise.resolve().then(() => (init_query(), query_exports));
      const nodes = queryNodes2(g, { type: getFlag(rest, "--type"), tier: getFlag(rest, "--tier"), status: getFlag(rest, "--status"), slug: getFlag(rest, "--slug") });
      if (jsonOut) process.stdout.write(JSON.stringify(nodes, null, 2) + "\n");
      else process.stdout.write(`query: ${nodes.length} \u8282\u70B9
${nodes.map((n) => `  ${n.id} (${n.type})`).join("\n")}
`);
      return 0;
    }
    if (sub === "path") {
      const { shortestPath: shortestPath2 } = await Promise.resolve().then(() => (init_path(), path_exports));
      const p2 = shortestPath2(g, rest[0], rest[1]);
      process.stdout.write((p2 ? p2.join(" \u2192 ") : "\u4E0D\u53EF\u8FBE") + "\n");
      return p2 ? 0 : 1;
    }
    const { explainNode: explainNode2 } = await Promise.resolve().then(() => (init_explain(), explain_exports));
    const steps = explainNode2(g, rest[0]);
    if (jsonOut) process.stdout.write(JSON.stringify(steps, null, 2) + "\n");
    else process.stdout.write(steps.map((st) => `${st.edge.from} \u2192 ${st.edge.to}: ${st.edge.evidence.quote}${st.humanConfirmed ? " [\u4EBA\u5DE5\u786E\u8BA4]" : ""}`).join("\n") + "\n");
    return 0;
  }
  if (cmd === "graph" && sub === "build") {
    const vaultDir = getFlag(rest, "--vault");
    const outDir = getFlag(rest, "--out");
    if (!vaultDir || !outDir) {
      process.stderr.write("\u7528\u6CD5: lexctl graph build --vault <dir> --out <dir> [--incremental]\n");
      return 1;
    }
    const { buildGraph: buildGraph2 } = await Promise.resolve().then(() => (init_compile(), compile_exports));
    const { buildGraphIncremental: buildGraphIncremental2, buildCache: buildCache2, loadCache: loadCache2, saveCache: saveCache2 } = await Promise.resolve().then(() => (init_incremental(), incremental_exports));
    const { renderGraphReport: renderGraphReport2 } = await Promise.resolve().then(() => (init_report(), report_exports));
    const { writeFileSync: wf, mkdirSync: mk } = await import("node:fs");
    mk(outDir, { recursive: true });
    const cachePath = join13(outDir, ".graph-cache.json");
    const incremental = rest.includes("--incremental");
    let g;
    let mode = "full";
    if (incremental) {
      const prevCache = loadCache2(cachePath);
      const cache = prevCache ?? buildCache2(vaultDir);
      const stats = { reparsed: 0, reused: 0 };
      g = buildGraphIncremental2(vaultDir, null, cache, stats);
      saveCache2(cachePath, cache);
      mode = prevCache ? `incremental(reparsed=${stats.reparsed} reused=${stats.reused})` : "incremental(baseline)";
    } else {
      g = buildGraph2(vaultDir);
      saveCache2(cachePath, buildCache2(vaultDir));
    }
    wf(join13(outDir, "graph.json"), JSON.stringify(g, null, 2) + "\n");
    wf(join13(outDir, "GRAPH_REPORT.md"), renderGraphReport2(g));
    process.stdout.write(`graph build [${mode}]: nodes=${g.nodes.length} edges=${g.edges.length} communities=${g.communities.length} \u2192 ${outDir}
`);
    return 0;
  }
  if (cmd === "edge" && (sub === "confirm" || sub === "reject")) {
    const id = rest[0];
    const by = getFlag(rest, "--by");
    const edgesFile = getFlag(rest, "--edges");
    if (!id || !by || !edgesFile) {
      process.stderr.write("\u7528\u6CD5: lexctl edge confirm|reject <id> --by <name> --edges <jsonl>\n");
      return 1;
    }
    const { parseEdgeJsonl: parseEdgeJsonl2 } = await Promise.resolve().then(() => (init_edge(), edge_exports));
    const { confirmEdge: confirmEdge2, rejectEdge: rejectEdge2 } = await Promise.resolve().then(() => (init_confirm(), confirm_exports));
    const edges = parseEdgeJsonl2(readFileSync12(edgesFile, "utf-8"));
    const target = edges.find((e) => e.id === id);
    if (!target) {
      process.stderr.write(`edge \u4E0D\u5B58\u5728: ${id}
`);
      return 1;
    }
    const at = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    const updated = sub === "confirm" ? confirmEdge2(target, { by, at }) : rejectEdge2(target, { by, at });
    const { writeFileSync: wf } = await import("node:fs");
    wf(edgesFile, edges.map((e) => JSON.stringify(e.id === id ? updated : e)).join("\n") + "\n");
    process.stdout.write(`edge ${sub}: ${id} \u2192 ${updated.state}
`);
    return 0;
  }
  if (cmd === "review") {
    const flags = sub !== void 0 ? [sub, ...rest] : rest;
    const file = getFlag(flags, "--file");
    const matterDir = getFlag(flags, "--matter");
    const vaultDir = getFlag(flags, "--vault");
    if (!file || !matterDir || !vaultDir) {
      process.stderr.write("\u7528\u6CD5: lexctl review --file <docx> --matter <dir> --vault <dir> [--playbook <path>] [--audit-dir <dir>] [--json]\n");
      return 1;
    }
    const { parseDocx: parseDocx2 } = await Promise.resolve().then(() => (init_parse(), parse_exports));
    const { loadMatter: loadMatter2 } = await Promise.resolve().then(() => (init_discover(), discover_exports));
    const { reviewContract: reviewContract2, renderReport: renderReport2 } = await Promise.resolve().then(() => (init_engine4(), engine_exports4));
    const { PlaybookSchema: PlaybookSchema2 } = await Promise.resolve().then(() => (init_playbook(), playbook_exports));
    const m = loadMatter2(matterDir);
    const pbPath = getFlag(flags, "--playbook") ?? resolveDefaultPlaybook();
    const playbook = PlaybookSchema2.parse(JSON.parse(readFileSync12(pbPath, "utf-8")));
    const tree = (await parseDocx2(readFileSync12(file))).tree;
    const auditDir = getFlag(flags, "--audit-dir");
    const report = await reviewContract2(tree, playbook, {
      matterId: m.frontmatter.matter_id,
      baseDate: m.frontmatter.base_date,
      vaultDir,
      ...auditDir ? { auditDir } : {}
    });
    if (flags.includes("--json")) {
      process.stdout.write(JSON.stringify(report, null, 2) + "\n");
    } else {
      process.stdout.write(renderReport2(report) + "\n");
    }
    return report.blocked ? 1 : 0;
  }
  if (cmd === "approve") {
    const id = sub;
    const approver = getFlag(rest, "--approver");
    const queueDir = getFlag(rest, "--queue");
    const approvers = (getFlag(rest, "--approvers") ?? "").split(",").filter(Boolean);
    if (!id || !approver || !queueDir || approvers.length === 0) {
      process.stderr.write("\u7528\u6CD5: lexctl approve <id> --approver <name> --queue <dir> --approvers <a,b>\n");
      return 1;
    }
    const { approve: approve2 } = await Promise.resolve().then(() => (init_queue(), queue_exports));
    const a = approve2({ queueDir, approvers }, id, approver, (/* @__PURE__ */ new Date()).toISOString());
    process.stdout.write(`approve: ${a.id} \u2192 ${a.status}\uFF08approvals: ${a.approvals.join(", ")}\uFF09
`);
    return 0;
  }
  if (cmd === "matter" && sub === "check") {
    const dir = getFlag(rest, "--dir");
    if (!dir) {
      process.stderr.write("\u7528\u6CD5: lexctl matter check --dir <matter \u76EE\u5F55>\n");
      return 1;
    }
    const { loadMatter: loadMatter2 } = await Promise.resolve().then(() => (init_discover(), discover_exports));
    const m = loadMatter2(dir);
    const fm = m.frontmatter;
    process.stdout.write(
      `matter check: ${fm.matter_id} type=${fm.matter_type} base_date=${fm.base_date} sensitivity=${fm.sensitivity} \u2192 OK
`
    );
    return 0;
  }
  if (cmd === "pdf" && sub === "extract") {
    const file = getFlag(rest, "--file");
    if (!file) {
      process.stderr.write("\u7528\u6CD5: lexctl pdf extract --file <pdf> [--json] [--ocr-cmd <command>]\n");
      return 1;
    }
    const { extractPdf: extractPdf2, CommandOcrEngine: CommandOcrEngine2 } = await Promise.resolve().then(() => (init_pdf(), pdf_exports));
    const ocrCmd = getFlag(rest, "--ocr-cmd");
    const result = await extractPdf2(readFileSync12(file), ocrCmd ? { ocr: new CommandOcrEngine2({ command: ocrCmd }) } : {});
    if (rest.includes("--json")) {
      process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    } else {
      process.stdout.write(result.text + "\n");
    }
    return 0;
  }
  if (cmd === "docx" && sub === "redline") {
    const oldF = getFlag(rest, "--old");
    const newF = getFlag(rest, "--new");
    const outF = getFlag(rest, "--out");
    if (!oldF || !newF || !outF) {
      process.stderr.write("\u7528\u6CD5: lexctl docx redline --old <docx> --new <docx> --out <docx> [--author A] [--date ISO]\n");
      return 1;
    }
    const { redlineDocx: redlineDocx2 } = await Promise.resolve().then(() => (init_redline(), redline_exports));
    const result = await redlineDocx2(readFileSync12(oldF), readFileSync12(newF), {
      author: getFlag(rest, "--author") ?? "LexCCL",
      date: getFlag(rest, "--date") ?? (/* @__PURE__ */ new Date()).toISOString().replace(/\.\d+Z$/, "Z")
    });
    const { writeFileSync: wf, mkdirSync: mk } = await import("node:fs");
    wf(outF, result.buffer);
    const evDir = join13(import.meta.dirname ?? ".", "..", ".dual-agent", "visual-evidence");
    try {
      mk(evDir, { recursive: true });
      wf(join13(evDir, "redline-sample.docx"), result.buffer);
    } catch {
    }
    process.stdout.write(`docx redline \u5B8C\u6210: changes=${result.changes.length} \u2192 ${outF}
`);
    return 0;
  }
  if (cmd === "docx" && sub === "parse") {
    const file = getFlag(rest, "--file");
    if (!file) {
      process.stderr.write("\u7528\u6CD5: lexctl docx parse --file <docx> [--json]\n");
      return 1;
    }
    const { parseDocx: parseDocx2, serializeTree: serializeTree3 } = await Promise.resolve().then(() => (init_parse(), parse_exports));
    const result = await parseDocx2(readFileSync12(file));
    if (rest.includes("--json")) {
      process.stdout.write(JSON.stringify({ tree: JSON.parse(serializeTree3(result.tree)), warnings: result.warnings }, null, 2) + "\n");
    } else {
      process.stdout.write(`docx parse: \u6761\u6B3E ${result.tree.children.length} \u9879\uFF0Cwarnings ${result.warnings.length}
`);
    }
    return 0;
  }
  if (cmd === "cite" && sub === "check") {
    const file = getFlag(rest, "--file");
    const baseDate = getFlag(rest, "--base-date");
    const vaultDir = getFlag(rest, "--vault");
    if (!file || !baseDate || !vaultDir) {
      process.stderr.write(
        "\u7528\u6CD5: lexctl cite check --file <\u6587\u4E66> --base-date <YYYY-MM-DD> --vault <dir> [--json]\n"
      );
      return 1;
    }
    const { runCiteCheck: runCiteCheck2 } = await Promise.resolve().then(() => (init_gate(), gate_exports));
    const result = await runCiteCheck2(readFileSync12(file, "utf-8"), { vaultDir, baseDate });
    if (rest.includes("--json")) {
      process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    } else {
      for (const v of result.violations) {
        process.stdout.write(`[${v.severity}] ${v.rule} @${v.offset}: ${v.reason}
`);
      }
      process.stdout.write(
        `cite check: citations=${result.stats.citations} hits=${result.stats.hits} violations=${result.violations.length} \u2192 ${result.blocked ? "BLOCKED" : "OK"}
`
      );
    }
    return result.blocked ? 1 : 0;
  }
  if (cmd === "cite" && sub === "extract") {
    const file = getFlag(rest, "--file");
    if (!file) {
      process.stderr.write("\u7528\u6CD5: lexctl cite extract --file <\u6587\u4E66> [--json]\n");
      return 1;
    }
    const { extractCitations: extractCitations2 } = await Promise.resolve().then(() => (init_extractor(), extractor_exports));
    const citations = extractCitations2(readFileSync12(file, "utf-8"));
    if (rest.includes("--json")) {
      process.stdout.write(JSON.stringify({ count: citations.length, citations }, null, 2) + "\n");
    } else {
      for (const c of citations) {
        process.stdout.write(
          `[${c.kind}] ${c.raw} \u2192 ${c.normalized_slug ?? "(\u672A\u5F52\u4E00\uFF0C\u5F85\u5916\u90E8\u6838\u9A8C)"}
`
        );
      }
      process.stdout.write(`cite extract: ${citations.length} \u6761\u5F15\u8BC1
`);
    }
    return 0;
  }
  if (cmd === "mirror" && sub === "sync") {
    const replayDir = getFlag(rest, "--replay");
    const outDir = getFlag(rest, "--out");
    if (!replayDir || !outDir) {
      process.stderr.write("\u7528\u6CD5: lexctl mirror sync --replay <fixtures-dir> --out <dir>\n");
      return 1;
    }
    const fulltextPath = join13(replayDir, "fulltext-minfadian-sample.json");
    const articleFilter = Object.keys(
      JSON.parse(readFileSync12(fulltextPath, "utf-8"))
    );
    const summary = await runMirrorSync({
      client: new FlkClient(replayFetch(replayDir)),
      acquirer: new RecordedAcquirer(fulltextPath),
      outDir,
      laws: [{ searchTitle: "\u4E2D\u534E\u4EBA\u6C11\u5171\u548C\u56FD\u6C11\u6CD5\u5178", lawSlug: "minfadian", articleFilter }]
    });
    process.stdout.write(
      `mirror sync \u5B8C\u6210: laws=${summary.lawsSynced} articles=${summary.articlesWritten} skipped=${summary.skippedUnchanged}
`
    );
    return 0;
  }
  process.stderr.write(`lexctl: \u672A\u77E5\u547D\u4EE4 "${argv.join(" ")}"\uFF08\u53EF\u7528\uFF1Avault check | cite check | cite extract | docx parse | docx redline | pdf extract | matter check | review | graph build/query/path/explain/impact | research | draft | redline | promote | dd | edge confirm/reject | approve | mirror sync\uFF09
`);
  return 1;
}
main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (err) => {
    process.stderr.write(`lexctl: ${err instanceof Error ? err.message : String(err)}
`);
    process.exit(1);
  }
);
