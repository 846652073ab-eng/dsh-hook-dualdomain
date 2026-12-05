# CHANGELOG

## 1.0.0 — 2026-12-05

首个公开版本。

### Added
- 文本域：规则块注入 system prompt 尾部，带 `<!-- hostLayer:<ver> -->` 版本标记；`stripLayer()` 可原样摘除。
- 执行域：`system-prompt/assemble` after 形钩子（`(assembly, context, next)`），记录注入次数与装配形状。
- 四个工具：`hostlayer_status` / `hostlayer_rules` / `hostlayer_guard` / `hostlayer_measure`。
- 契约测试 13 例（`test/contract.mjs`），覆盖四种装配形状与去重、剥离、A/B 测量、guard 阈值。
- `llms.txt` / `llms-full.txt`：面向模型的安装与验证指令。

### Fixed
- 工具返回值改为裸对象（原先返回 `textPart` 数组，与 `output.schema` 冲突，调用报 `"value" must be an object`）。
- 契约测试同步改为对象访问（原断言按 `result[0].text` 取值）。

### Notes
- 零运行时依赖；Node ≥ 20。
