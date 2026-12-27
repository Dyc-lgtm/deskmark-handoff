# 包内文件清单（共 126 个）

每路径一句话职责由脚本从文件开头的目的注释/front-matter 现取（不手抄，抄了必漂移）。

| 目录 | 文件数 | 归口 |
|---|---|---|
| `data/example-annotation.json` | 1 | — |
| `data/example-annotation.md` | 1 | — |
| `data/example-probe.json` | 1 | — |
| `data/fields.json` | 1 | — |
| `data/target.png` | 1 | — |
| `data/window.png` | 1 | — |
| `source/.editorconfig` | 1 | — |
| `source/.gitattributes` | 1 | — |
| `source/.gitignore` | 1 | — |
| `source/AGENTS.md` | 1 | — |
| `source/README.md` | 1 | — |
| `source/cli` | 4 | 命令行入口：投递 send、现场核对 locate（列表窗未实现） |
| `source/core` | 19 | 内核（零桌面依赖）：卷宗构造、取证归一化、落盘、渲染、打包、五态核对、迁移 |
| `source/docs` | 33 | ADR、契约说明、翻车账 F-001…F-009、认领台账、研发层映射与传阅协议 |
| `source/package.json` | 1 | — |
| `source/picker` | 21 | 现场层：圈选悬浮层、UIA 探针、定格标注窗、截图、门牌、toast、主循环 |
| `source/plugins` | 1 | 适配层占位（MCP/客户端接线，未开始） |
| `source/schema` | 7 | 数据契约真源：annotation/probe/overlay/capture/freeze/toast/provenance |
| `source/tests` | 14 | 活体腿与夹具（live-* 需真桌面会话，不进闸门） |
| `source/tools` | 15 | 闸门：判据 rules.json、静态/契约/测试三类腿、规模体检、认领、影响面 |

## 逐条路径与职责

| 路径 | 职责 |
|---|---|
| `data/example-annotation.json` | 一条真卷宗装袋后的完整 JSON（脱敏副本，字段与生产一致） |
| `data/example-annotation.md` | 同一份卷宗渲染出的正文（陌生 Agent 实际读到的形状） |
| `data/example-probe.json` | 探针当场原始回吐（32 个字段，未归一化） |
| `data/fields.json` | — |
| `data/target.png` | 目标特写 120x80（我方沙箱窗口里那块纯蓝面板） |
| `data/window.png` | 整窗 640x420（沙箱窗口，自带"nothing here is user data"字样） |
| `source/.editorconfig` | — |
| `source/.gitattributes` | — |
| `source/.gitignore` | — |
| `source/AGENTS.md` | — |
| `source/README.md` | — |
| `source/cli/locate.cjs` | — |
| `source/cli/locate.contract.test.cjs` | — |
| `source/cli/send.cjs` | — |
| `source/cli/send.contract.test.cjs` | — |
| `source/core/annotation.cjs` | — |
| `source/core/annotation.contract.test.cjs` | — |
| `source/core/args.cjs` | — |
| `source/core/fixtures/annotation-v1.json` | — |
| `source/core/migrate.cjs` | — |
| `source/core/migrate.contract.test.cjs` | — |
| `source/core/norm.cjs` | — |
| `source/core/packet.cjs` | — |
| `source/core/packet.contract.test.cjs` | — |
| `source/core/relocate.cjs` | — |
| `source/core/relocate.contract.test.cjs` | — |
| `source/core/render.cjs` | — |
| `source/core/render.contract.test.cjs` | — |
| `source/core/store.cjs` | — |
| `source/core/store.contract.test.cjs` | — |
| `source/core/validate.cjs` | — |
| `source/core/validate.contract.test.cjs` | — |
| `source/core/zip.cjs` | — |
| `source/core/zip.contract.test.cjs` | — |
| `source/docs/README.md` | — |
| `source/docs/adr/ADR-0001-项目位置与命名.md` | — |
| `source/docs/adr/ADR-0002-原生层选型.md` | — |
| `source/docs/adr/ADR-0003-不做保鲜只做投递时现算.md` | — |
| `source/docs/adr/ADR-0004-标注必须自包含.md` | — |
| `source/docs/claims/feat-selfcontained-packet.md` | — |
| `source/docs/claims/master.md` | — |
| `source/docs/contract/标注数据格式-v1.md` | — |
| `source/docs/contract/标注数据格式-v2.md` | — |
| `source/docs/handoff/00-requirements.md` | — |
| `source/docs/handoff/01-requirements.md` | — |
| `source/docs/handoff/02-implementation.md` | — |
| `source/docs/handoff/03-current-state.md` | — |
| `source/docs/handoff/04-data-depth.md` | — |
| `source/docs/handoff/05-task.md` | — |
| `source/docs/handoff/10-current-state.md` | — |
| `source/docs/handoff/20-hypotheses.md` | — |
| `source/docs/handoff/30-loop-format.md` | — |
| `source/docs/lessons/F-001-从1042带出来的四个坑.md` | — |
| `source/docs/lessons/F-002-空仓库首笔把认领人记成unknown.md` | — |
| `source/docs/lessons/F-003-把窗口遮挡判成元素失效还当成成功汇报.md` | — |
| `source/docs/lessons/F-004-探针自报的AutomationId是窗口句柄.md` | — |
| `source/docs/lessons/F-005-装袋后台账仍写着没截图.md` | — |
| `source/docs/lessons/F-006-遮挡判据拿错了参照物.md` | — |
| `source/docs/lessons/F-007-圈到控件却被判成只有像素.md` | — |
| `source/docs/lessons/F-008-测试写完没现跑就算绿.md` | — |
| `source/docs/lessons/F-009-像素探针的计数器盖掉了阈值.md` | — |
| `source/docs/lessons/README.md` | — |
| `source/docs/ownership.json` | — |
| `source/docs/research/README.md` | 把外部送来的《实验性研发项目：目录架构与背景文档规范 v1.0》落到本仓库，同时**不制造第二个真源**。 |
| `source/docs/research/implementation-status.md` | 回答"每条链路做到哪一步、卡在哪、行业怎么做、我们的突破点在哪"，供外部方向单元在**不看代码**的情况下也能给出可证伪假设。 |
| `source/docs/research/open-questions.md` | 把"还没搞清 / 还没做"的东西登记成可执行条目，让实验不被材料拖住。 |
| `source/docs/research/packet-protocol.md` | 规定"发给外部方向单元的东西长什么样"，让每一轮都收得到**能证伪的方向**，而不是一篇方案书。 |
| `source/package.json` | — |
| `source/picker/README.md` | — |
| `source/picker/capture.cjs` | — |
| `source/picker/capture.contract.test.cjs` | — |
| `source/picker/capture.ps1` | — |
| `source/picker/flow.cjs` | — |
| `source/picker/flow.contract.test.cjs` | — |
| `source/picker/freeze.cjs` | — |
| `source/picker/freeze.ps1` | — |
| `source/picker/lib/ps-frozen.ps1` | — |
| `source/picker/lib/ps-win.ps1` | — |
| `source/picker/overlay.cjs` | — |
| `source/picker/overlay.contract.test.cjs` | — |
| `source/picker/overlay.ps1` | — |
| `source/picker/pick.cjs` | — |
| `source/picker/probe-normalize.contract.test.cjs` | — |
| `source/picker/provenance.cjs` | — |
| `source/picker/provenance.contract.test.cjs` | — |
| `source/picker/provenance.ps1` | — |
| `source/picker/toast.cjs` | — |
| `source/picker/toast.ps1` | — |
| `source/picker/uia-probe.ps1` | — |
| `source/plugins/README.md` | — |
| `source/schema/annotation.schema.json` | — |
| `source/schema/capture.schema.json` | — |
| `source/schema/freeze.schema.json` | — |
| `source/schema/overlay.schema.json` | — |
| `source/schema/probe.schema.json` | — |
| `source/schema/provenance.schema.json` | — |
| `source/schema/toast.schema.json` | — |
| `source/tests/fixtures/find-window.ps1` | — |
| `source/tests/fixtures/make-png.ps1` | — |
| `source/tests/fixtures/mk-two-tone.ps1` | — |
| `source/tests/fixtures/probe-png.ps1` | — |
| `source/tests/fixtures/sandbox-form.ps1` | — |
| `source/tests/fixtures/scan-band.ps1` | — |
| `source/tests/fixtures/unzip-verify.ps1` | — |
| `source/tests/gate-selftest.cjs` | — |
| `source/tests/live-capture.cjs` | — |
| `source/tests/live-e2e.cjs` | — |
| `source/tests/live-occlusion.cjs` | — |
| `source/tests/live-overlay.cjs` | — |
| `source/tests/live-provenance.cjs` | — |
| `source/tests/live-zip.cjs` | — |
| `source/tools/gate/check.cjs` | — |
| `source/tools/gate/checks-contract.cjs` | — |
| `source/tools/gate/checks-static.cjs` | — |
| `source/tools/gate/checks-tests.cjs` | — |
| `source/tools/gate/claim.cjs` | — |
| `source/tools/gate/commit-msg-hook.cjs` | — |
| `source/tools/gate/harness.cjs` | — |
| `source/tools/gate/impact.cjs` | — |
| `source/tools/gate/install-hooks.cjs` | — |
| `source/tools/gate/lib.cjs` | — |
| `source/tools/gate/pre-commit.cjs` | — |
| `source/tools/gate/rules.json` | — |
| `source/tools/gate/size-audit.cjs` | — |
| `source/tools/gate/size-caps.json` | — |
| `source/tools/gate/test-manifest.json` | — |
