# 双语文档配对

本仓的文档由人和 agent 共同阅读，因此**用户可见层**的每一篇文档都维护中文与英文两个版本，并附带一份一致性记录。本页定义配对契约、一致性记录格式、门禁行为、范围与排除；翻译时怎么改写由 [translation-rules.md](translation-rules.md) 规定，语气标尺由 [style-samples.md](style-samples.md) 提供。

## 配对契约

- **两种语言同为权威。** 中文是主笔语言，保留无后缀路径 `foo.md`；英文对应文件是 `foo.en.md`。任一侧都可以先写、先审，另一侧从它翻译而来；两个文件谁也不高于谁，把它们绑定在一起的是「必须说同一件事」。
- **一对就是三个同级文件。** `foo.md`（中文）、`foo.en.md`（英文）、`foo.i18n.yaml`（一致性记录）放在同一目录。不设 locale 子目录，不建独立翻译仓，也不允许中英混排的单文件。**一对整体合并**：一个 PR 不会只落一种语言而缺另外两个文件。
- **语言切换行。** 中文文件在 H1 之后紧跟 `[English](foo.en.md) | 中文`；英文文件在 H1 之后紧跟 `English | [中文](foo.md)`。两行都必须紧接 H1、独占一个段落，且链接目标就是对应文件的 basename。
- **结构逐项镜像。** 标题层级与顺序、列表种类、有序列表起始编号与条目数、表格行列数、带完整 query/fragment 后缀的语义链接目标、以及逐字节一致（含注释）的围栏代码块，两侧必须一一对应。
- **链接按语言落点。** 当相对文档链接指向受本门禁管理的配对文档时，中文侧用 `.md` 路径，英文侧用 `.en.md` 路径；目标不在配对语料内时保留作者写下的原路径。缺失对应文件是配对完整性问题，不是回退理由。
- **既有 Markdown 规范不变。** 每个段落一个物理行（不硬换行），块与块之间空一行，文件以一个换行结尾；代码块与表格保留自身格式。

切换行的实际形式：

```markdown
[English](foo.en.md) | 中文
```

```markdown
English | [中文](foo.md)
```

## 一致性记录格式

`foo.i18n.yaml` 为每个「仍有语言相关内容」的标题小节保存一条记录。键是该小节的**英文标题 slug 路径**：第一个标题之前的正文用 `/`，重复路径依次加 `~2`、`~3`。每条形如：

```yaml
/foo:
  en: 41d772192075e133
  zh: dda91c6c670cfd9d
/foo/usage:
  en: 86940bea4a3c7ed6
  zh: de78429597783c7f
```

- 一侧的第 `i` 个小节与另一侧的第 `i` 个小节对应。
- 每侧哈希覆盖该小节内**除围栏代码块和生成区域之外**的全部顶层块；两侧都必须逐字节一致的代码块不参与哈希。没有剩余块的小节不写条目。
- **哈希算法：** 读入时先把 CRLF/CR 统一为 LF；每侧把小节内的块原文用单个 `\n` 连接，取 SHA-256 十六进制摘要的**前 16 位**。算法是确定性的，行尾风格变化不会改变哈希。
- 键名保留 `en` 与 `zh`，因此记录格式与上游 DSH 契约完全一致；本仓的 `zh` 侧就是无后缀的 `foo.md`。
- 记录文件由 `--write` 生成，包含固定的注释头，末行恰好一个换行。手工改动（包括注释头）会被判为非规范形式。

运行时或生成区域在两侧同步重新生成时，记录不变；改动不同小节会落到不同的记录行，因此 Git 默认文本合并（含 GitHub）可以自动合成。只有双方在同一小节改动了被哈希内容时记录才冲突：解决 Markdown 后重新记录该对。

编辑任一侧后，先按另一侧的 diff **最小化地补对应文件**（不整篇重译），再对该对执行 `node scripts/verify-translation-pairing.mjs --write <pair>` 重新记录。`--write` 必须点名你已确认的配对，`--write --all` 是显式的全语料形式；那条 yaml diff 就是「确认一致」这一动作在评审中可见的凭据。

**门禁的边界要说清楚：门禁变绿只表示这一对在**这些确切内容**上被确认过，不表示确认本身可靠。** 它只检查哈希与 Markdown 结构，无法判断两侧是否真的说了同一件事，也无法判断措辞是否准确、术语是否统一、行文是否自然；这部分由评审承担。

## 门禁 verify-translation-pairing

```bash
node scripts/verify-translation-pairing.mjs                          # 全语料检查
node scripts/verify-translation-pairing.mjs docs/user/index.md      # 只检查点名的一对
node scripts/verify-translation-pairing.mjs --list                   # 打印每篇状态，永不失败
node scripts/verify-translation-pairing.mjs --write docs/user/index.md
node scripts/verify-translation-pairing.mjs --write --all
```

- 配对参数可以是三个文件中的任意一个（`foo.md`、`foo.en.md`、`foo.i18n.yaml`）或裸词干 `foo`。
- `--list` 对每篇在范围内文档打印 `missing`、`out-of-sync` 或 `ok`，并按这三类排序，最后给出汇总；它永远不因配对问题失败。
- 退出码：`0` 通过；`1` 存在违规；`2` 拒绝执行（未知参数、清单损坏、点名了不存在或不在范围内的配对）。
- 违规逐条打印为 `pair: <path>  <CODE>  <detail>`，最后一行是汇总。不存在的 include 目录按 0 篇文档处理并明确提示，退出码为 `0`。

检查项：

1. **配对完整**：范围内每篇中文文档都有 `.en.md` 与 `.i18n.yaml`；任何残缺的配对（含只剩英文或只剩记录）都会报出。
2. **记录规范且与当前内容一致**：记录可解析、是规范形式、且每条条目等于按当前内容重算的哈希；改了一侧却没重新确认会变红。
3. **切换行**：中文侧与英文侧都必须在 H1 之后带格式正确的切换行。
4. **链接落点**：配对语料内的相对文档链接必须指向本语言版本，query/fragment 原样保留。
5. **结构签名**：标题深度、代码块（info string 与内容）、表格行列数、列表种类/起始/条目数、语义链接目标逐项比对。
6. **排除项无残留**：被排除路径不得存在 `.en.md` 或 `.i18n.yaml`。

## 范围与排除

范围由 [`scripts/translation-pairing.manifest.json`](../../scripts/translation-pairing.manifest.json) 的 `include` 通配决定：目前是 `docs/user/**`、`docs/cookbook/**`、`docs/subsystems/**`、`docs/architecture.md` 与根 `README.md`。**include 是目录/通配级别的，没有逐文件放量清单**；未来新增目录只要落在这些通配下就自动进入范围。

`excluded` 只登记显式排除项，被排除路径**不得**出现 `.en.md` 或 `.i18n.yaml`。本仓排除它们的理由：本仓是内部工程仓，用户可见层（`docs/user/**` 等）才需要双语；内部权威、决策、计划与证据层以中文为准，翻译它们只会增加漂移面而没有外部读者。

| 排除路径 | 理由 |
| --- | --- |
| `docs/AGENTS.md` | agent 指令，只写中文 |
| `docs/design/**` | 内部产品设计权威，中文优先 |
| `docs/plans/**` | 已封存的执行历史 |
| `.agents/notes/**` | 决策记录，中文优先 |
| `docs/ROUTER_RULES.md` | 执行协议，只写中文 |
| `docs/TEST_METHODS.md` | 测试契约，只写中文 |
| `docs/i18n/terminology.md` | 本身按双语构造 |

## 分工

日常对应文件由做事的 agent 在加载 [style-samples.md](style-samples.md) 后一次性直接更新：不调用翻译技能、不生成简报、不另起翻译评审轮、不委派子代理，也不整篇重译。门禁负责机械的一半——配对完整、记录哈希、切换行、链接落点与结构签名；评审负责门禁编码不了的另一半——含义、术语、语气与小节/表格顺序。门禁绿而对应文件潦草，不能通过评审。
