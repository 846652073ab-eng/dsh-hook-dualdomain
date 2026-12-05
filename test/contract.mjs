// 契约自测：fake ctx，不给宿主也能跑。node test/contract.mjs
import { apply } from "../index.js"

let pass = 0, fail = 0
const ok = function (name, cond, extra) {
  if (cond) { pass++; return }
  fail++
  console.log("FAIL " + name + (extra ? " -> " + JSON.stringify(extra) : ""))
}

function fakeCtx() {
  const handlers = new Map()
  const reg = new Map()
  const effects = []
  return {
    handlers, reg, effects,
    on(event, fn) { handlers.set(event, fn) },
    effect(fn) { effects.push(fn) },
    tools: {
      register(def) { reg.set(def.name, def); return function () { reg.delete(def.name) } },
    },
  }
}

const asm = { sections: [{ type: "text", text: "BASE" }] }
const ctx = fakeCtx()
apply(ctx, { enabled: true, ruleset: "rules/ruleset.example.json", log: "" })

const h = ctx.handlers.get("system-prompt/assemble")
ok("hook registered", typeof h === "function")

const out1 = await h(asm, {}, async function () { return { sections: [{ type: "text", text: "BASE" }] } })
ok("injected one section", out1.sections.length === 2, out1)
ok("section carries marker", out1.sections[1].text.indexOf("hostLayer") >= 0)
ok("section carries rules header", out1.sections[1].text.indexOf("Host layer rules") >= 0)
ok("base preserved", out1.sections[0].text === "BASE")

const out2 = await h(asm, {}, async function () { return out1 })
ok("no duplicate on re-assemble", out2.sections.length === 2, out2.sections.length)

const offCtx = fakeCtx()
apply(offCtx, { enabled: false, ruleset: "rules/ruleset.example.json", log: "" })
const off = await offCtx.handlers.get("system-prompt/assemble")(asm, {}, async function () { return { sections: [] } })
ok("disabled = passthrough", off.sections.length === 0)

const ctx3 = fakeCtx()
apply(ctx3, { enabled: true, log: "", rules: { version: "9.9.9", rules: [{ id: "R-X", title: "t", text: "x" }] } })
const s3 = await ctx3.reg.get("hostlayer_status").execute({})
ok("status tool", s3.rules === 1)
const r3 = await ctx3.reg.get("hostlayer_rules").execute({})
ok("rules tool", r3.text.indexOf("R-X") >= 0)

const g = await ctx3.reg.get("hostlayer_guard").execute({ text: "请帮我写一段描述。" })
ok("guard tool", g.action === "pass")

const withRule = "BASE\n\n<!-- hostLayer:9.9.9 -->\n## Host layer rules"
const m = await ctx3.reg.get("hostlayer_measure").execute({ withRule, withoutRule: "BASE" })
const mj = m
ok("measure delta", mj.deltaChars === withRule.length - 4, mj)
ok("measure marker", mj.hasMarker === true && mj.injectedAtTail === true)

const noRules = fakeCtx()
apply(noRules, { enabled: true, log: "", rules: { rules: [] } })
const nr = await noRules.handlers.get("system-prompt/assemble")(asm, {}, async function () { return { sections: [] } })
ok("empty ruleset = passthrough", nr.sections.length === 0)

console.log("total=" + (pass + fail) + " pass=" + pass + " fail=" + fail)
process.exit(fail ? 1 : 0)
