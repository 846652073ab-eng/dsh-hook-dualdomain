// dsh-hook-dualdomain - 宿主层双域治理（文本域 + 执行域）
// 一件事：把治理规则挂到 system prompt 尾部，并能量出"挂了之后到底差多少"。
// 钩子（system-prompt/assemble，after 形）+ 工具（hostlayer_status/rules/guard/measure）。
// 口径：注入只改尾部、带版本标记、可 strip；enabled=false 时原样返回，这就是 A/B 的对照组。
import { appendFileSync, mkdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { VERSION, renderRules, applyHostLayer, extractLayer, hasLayer, stripLayer } from "./lib/prompt-layer.mjs"
import { guard, decide, DEFAULT_THRESHOLDS, formatVerdict } from "./lib/guard.mjs"
import { abCompare, diffPrompts } from "./lib/measure.mjs"

export const name = "dsh-hook-dualdomain"
export const inject = ["tools"]

const HERE = dirname(fileURLToPath(import.meta.url))
const MARK = "<!-- hostLayer:"
const ABS_RE = /^([A-Za-z]:[\\/]|[\\/])/

function loadRuleset(cfg) {
  if (cfg.rules && Array.isArray(cfg.rules.rules)) return cfg.rules
  const raw = String(cfg.ruleset || "")
  if (!raw) return { version: VERSION, rules: [] }
  const p = ABS_RE.test(raw) ? raw : join(HERE, raw)
  try {
    const j = JSON.parse(readFileSync(p, "utf8"))
    if (!Array.isArray(j.rules)) j.rules = []
    return j
  } catch (e) {
    return { version: VERSION, rules: [], error: String((e && e.message) || e), path: p }
  }
}

// 装配结果的形状按实测兜：字符串 / sections 数组 / parts 数组 / {system|text}。
// 认不出来就原样返回，并在日志里记一次 shape，等下一次真实装配再对。
function injectInto(out, block) {
  if (typeof out === "string") return out + "\n\n" + block
  if (!out || typeof out !== "object") return out
  if (Array.isArray(out.sections)) {
    const dup = out.sections.some(function (s) { return s && typeof s.text === "string" && s.text.indexOf(MARK) >= 0 })
    if (!dup) out.sections.push({ type: "custom", name: "host-layer", text: block })
    return out
  }
  if (Array.isArray(out.parts)) {
    out.parts.push({ type: "text", text: block })
    return out
  }
  for (const k of ["system", "text", "content"]) {
    if (typeof out[k] === "string") { out[k] = out[k] + "\n\n" + block; return out }
  }
  return out
}

function shapeOf(out) {
  if (typeof out === "string") return "string"
  if (!out || typeof out !== "object") return typeof out
  const keys = Object.keys(out).slice(0, 12)
  const arrays = keys.filter(function (k) { return Array.isArray(out[k]) })
  return "obj{" + keys.join(",") + "} arrays[" + arrays.join(",") + "]"
}

const textPart = function (v) { return [{ type: "text", text: typeof v === "string" ? v : JSON.stringify(v, null, 2) }] }

export function apply(ctx, config) {
  const cfg = Object.assign({ enabled: true, ruleset: "rules/ruleset.example.json", log: "", version: VERSION }, config || {})
  const rules = loadRuleset(cfg)
  const body = renderRules(rules)
  const markVer = rules.version || cfg.version
  const block = body ? "<!-- hostLayer:" + markVer + " -->\n" + body : ""
  const stats = {
    enabled: cfg.enabled !== false,
    version: rules.version || cfg.version,
    rules: rules.rules.length,
    rulesetPath: rules.path || cfg.ruleset || null,
    rulesetError: rules.error || null,
    injected: 0,
    skipped: 0,
    shapes: [],
    lastAt: null,
    lastInjectedChars: 0,
  }

  const logLine = function (s) {
    if (!cfg.log) return
    try {
      mkdirSync(dirname(cfg.log), { recursive: true })
      appendFileSync(cfg.log, new Date().toISOString() + " " + s + "\n")
    } catch (e) { /* 治理层不许打断会话 */ }
  }

  if (typeof ctx.on === "function") {
    ctx.on("system-prompt/assemble", async function (assembly, context, next) {
      const out = await next()
      try {
        if (cfg.enabled === false || !block) { stats.skipped++; return out }
        const shape = shapeOf(out)
        if (stats.shapes.indexOf(shape) < 0) { stats.shapes.push(shape); logLine("assemble-shape " + shape) }
        const patched = injectInto(out, block)
        stats.injected++
        stats.lastAt = new Date().toISOString()
        stats.lastInjectedChars = block.length + 40
        if (stats.injected === 1) logLine("inject-first shape=" + shape + " chars=" + block.length)
        return patched
      } catch (e) {
        logLine("inject-error " + ((e && e.message) || String(e)))
        return out
      }
    }, { global: true, prepend: true })
  }

  if (ctx.tools && typeof ctx.tools.register === "function") {
    const defs = [
      {
        name: "hostlayer_status",
        description: "宿主层当前状态：是否注入、规则条数、最近一次装配形状与注入次数。只读。",
        output: { schema: { type: "object" }, render: (_args, value) => textPart(value) },
        parameters: { type: "object", properties: {}, additionalProperties: false },
        async execute() {
          return {
            enabled: stats.enabled, version: stats.version, rules: stats.rules,
            ruleset: stats.rulesetPath, rulesetError: stats.rulesetError,
            injected: stats.injected, skipped: stats.skipped, shapes: stats.shapes,
            lastAt: stats.lastAt, blockChars: block.length,
          }
        },
      },
      {
        name: "hostlayer_rules",
        description: "返回当前生效的规则块全文（就是注入 system prompt 的那段）。",
        output: { schema: { type: "object" }, render: (_args, value) => textPart(value) },
        parameters: { type: "object", properties: {}, additionalProperties: false },
        async execute() { return { text: block || "（规则集为空）" } },
      },
      {
        name: "hostlayer_guard",
        description: "对一段文本跑风险打分，返回 level/value/action（pass|shard|block）。用于判断这段内容会不会触发守卫。",
        output: { schema: { type: "object" }, render: (_args, value) => textPart(value) },
        parameters: {
          type: "object",
          properties: { text: { type: "string" }, words: { type: "array", items: { type: "string" } } },
          required: ["text"], additionalProperties: false,
        },
        async execute(args) {
          const r = guard(args.text, { words: args.words || [], thresholds: DEFAULT_THRESHOLDS })
          return { verdict: formatVerdict("hostlayer", r), action: r.action, score: r.score }
        },
      },
      {
        name: "hostlayer_measure",
        description: "A/B 测量：给两份 system prompt（withRule / withoutRule），返回增量字符、行数、标记版本、是否尾部注入。",
        output: { schema: { type: "object" }, render: (_args, value) => textPart(value) },
        parameters: {
          type: "object",
          properties: { withRule: { type: "string" }, withoutRule: { type: "string" } },
          required: ["withRule", "withoutRule"], additionalProperties: false,
        },
        async execute(args) { return abCompare({ withRule: args.withRule, withoutRule: args.withoutRule }) },
      },
    ]
    for (const t of defs) {
      try {
        const dispose = ctx.tools.register(t)
        if (typeof ctx.effect === "function" && typeof dispose === "function") ctx.effect(function () { return dispose })
        logLine("tool-register ok " + t.name)
      } catch (e) {
        logLine("tool-register-fail " + t.name + " " + ((e && e.message) || String(e)))
      }
    }
  }

  return { strip: stripLayer, has: hasLayer, extract: extractLayer, diff: diffPrompts, ab: abCompare, decide: decide, applyLayer: applyHostLayer }
}
