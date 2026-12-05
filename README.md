# dsh-hook-dualdomain · 宿主层双域治理

把治理规则挂到 system prompt 尾部，并且**量得出它到底差多少**；同时用钩子证明它真的跑了，而不是只写进了文件。

## 1 两域是什么

同一套规则必须在两个互相独立的域里同时成立，缺一个都不算生效。

### 文本域（静态可验）

规则以带版本标记的块追加到 system prompt 尾部：

```
<!-- hostLayer:v1 -->
... 规则正文 ...
```

文本域的四条可验性质：

| 性质 | 怎么验 | 工具 |
|---|---|---|
| 可读 | 块内是纯文本，能 grep 到规则原文 | `hostlayer_rules` |
| 可撤 | `stripLayer()` 能原样摘掉，摘完与未注入的 prompt 字节一致 | `lib/prompt-layer.mjs` |
| 可版本 | 标记带版本号，换版本即换块，不会叠加两份 | `MARK` + `VER` |
| 可 diff | 注入前后字符差、标记位置、是否在尾部，三项都给数 | `hostlayer_measure` |

### 执行域（动态可验）

钩子挂在 `system-prompt/assemble` 的 after 形（`(assembly, context, next)`，先 `await next()` 再改 `out` 返回）：

- 每次装配真实发生一次注入，`stats.injected` 自增；
- `stats.shapes` 记录装配结果的形状（sections / parts / system|text|content / string），说明这次是从哪条路径塞进去的；
- 落 `logs/hook-dualdomain.log`（相对包根，`mkdir -p` 后追加），一行一次装配。

执行域的意义：文本域只证明“文件里写对了”，执行域证明“运行时真的调到了这一段”。宿主内部形状随版本变化，只靠文本域会把“没生效”误读成“生效了”。

## 2 两域怎么对上

判定成立需要三条同时为真，任一条缺失都判未生效：

1. 文本域：`hostlayer_measure` 报 `deltaChars > 0`、`hasMarker = true`、`injectedAtTail = true`；
2. 执行域：`hostlayer_status` 的 `injected` 次数随会话增长，且 `lastAt` 是本次；
3. 数字一致：执行域的 `lastInjectedChars` 与文本域的 `deltaChars` 相同（同一次装配，同一段文本）。

只有文本域通过、执行域不动 → 判定“写了没跑”，属于装配形状不匹配，去查 `stats.shapes`。
只有执行域自增、文本域找不到标记 → 判定“跑了但块被别的层改写/剥离”，去查 prompt 装配链上更晚的处理器。

## 3 组成

```
index.js                 apply(ctx, config)：挂钩子 + 注册四个工具
lib/prompt-layer.mjs     渲染/注入/剥离/取块（VERSION、MARK、renderRules、applyHostLayer、extractLayer、stripLayer、hasLayer）
lib/guard.mjs            打分与阈值（DEFAULT_THRESHOLDS {blockAt:6, notifyAt:4.5}、score、decide、guard、formatVerdict）
lib/measure.mjs          diffPrompts / abCompare：注入前后与 A/B 对照
rules/ruleset.example.json 示例规则集（enabled=false 即 A/B 的对照组）
cordis.patch.yml          bundle patch：id hook-dualdomain，config enabled / ruleset / log
test/contract.mjs         13 例契约测试：钩子装配四形状、去重、剥离、测量、guard 阈值
```

## 4 装法与回滚

本包是 bundle 形态：`package.json` 的 `dsh.bundle.patch` 指向 `cordis.patch.yml`。登记走 profile 的 `dependencies` + `dsh.profile.bundles`，并把包链进 profile 的 `node_modules`。

回滚三步：从 `dsh.profile.bundles` 与 `dependencies` 摘掉同名条目 → 删 `node_modules` 下该链 → 重启。

注意：本机 2026-12-05 曾因 bundle 在 `tools/pre-execute` 上挂了签名不匹配的处理器，导致所有工具调用抛 `next is not a function`。改钩子前后必须各自跑一次 `node test/contract.mjs`，通过再重启。

## 5 测试

```
node test/contract.mjs
```

断言覆盖：三种装配形状下都能注入、重复装配不双写、`stripLayer` 还原、`diffPrompts` 字符数与位置、guard 在阈值两侧的判定。
