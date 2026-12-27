# 读我（先看这张）

**档位 T5**（里程碑轮，允许带源码）。题目与状态在 `01-requirements.md`，**本轮要出力的是 `04-data-depth.md` + `05-task.md`**：
围绕数据层深度提可本机证伪的假设，**不要 UI 层建议**。

读的顺序：`01` → `04` → `03` → `02`（需要时查）→ `05`（你要产出什么形状）。

五张正文：01-requirements 71 行/2002 tok · 02-implementation 126 行/2999 tok · 03-current-state 115 行/2681 tok · 04-data-depth 97 行/2579 tok · 05-task 93 行/2051 tok。

`source/` 是全部源码与文档（120 个文件，**脱敏副本**）；`data/` 是"当前截图数据状态"：
字段清单 `fields.json` + 一条真卷宗的脱敏样本（`example-annotation.json` / `.md` / `example-probe.json`）+ 两张我方自起沙箱窗口的截图。

**不含**：`var/`（运行数据：匣子里的真批注、屏幕截图、测试产物）、`.git/`、任何密钥与账号名。
为什么不含、放行了哪几条例外，逐条写在 `00-redaction.md`。

正文不含盘符绝对路径（复算见 `00-redaction.md` 末尾三条 grep）。文件名走 ASCII 是为了过各种解压工具；正文一律中文。
