#!/usr/bin/env node
// tools/release.mjs — 一条命令出发布：校验测试 + 打 tag + 输出 zip 摘要
// 用法：node tools/release.mjs [--dry-run]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const dry = process.argv.includes("--dry-run");
const run = (cmd, args) => execFileSync(cmd, args, { stdio: "pipe", encoding: "utf8" }).trim();

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const ver = pkg.version;

console.log("== test ==");
try {
  console.log(run("node", ["test/contract.mjs"]));
} catch (e) {
  console.error("测试未通过，终止发布：");
  console.error(String(e.stdout || "") + String(e.stderr || ""));
  process.exit(1);
}

const files = ["index.js", "README.md", "LICENSE", "package.json", "cordis.patch.yml", "CHANGELOG.md"];
const walk = (d) => readdirSync(d).flatMap((n) => {
  const p = join(d, n);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
for (const d of ["lib", "rules", "test", "tools"]) files.push(...walk(d).map((p) => p.replace(/\\/g, "/")));

console.log("== fingerprint ==");
for (const f of files.sort()) {
  const h = createHash("sha256").update(readFileSync(f)).digest("hex").slice(0, 16);
  console.log(h + "  " + f);
}

console.log("== tag ==");
const tag = "v" + ver;
if (dry) {
  console.log("[dry-run] git tag -a " + tag + " -m \"release " + tag + "\"");
  console.log("[dry-run] git push origin " + tag);
} else {
  console.log(run("git", ["tag", "-a", tag, "-m", "release " + tag]));
  console.log("已打 tag " + tag + "；推送：git push origin " + tag);
}
