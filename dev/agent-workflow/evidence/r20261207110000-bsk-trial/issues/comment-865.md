## 复现（`r20261207110000-bsk-trial`，`v0.3.0-trial.49`，rc.5）

还是同一现象，这次列进来的是**本试用轮自己写的证据文件**（由人类 shell 侧的 bsk 截图/VOM 产出，不是 Leader 的改动）：

```text
[在侧边栏查看本轮改动]
  …/dev/agent-workflow/evidence/r20261207110000-bsk-trial/screens/E2-after-deny.png
  …/dev/agent-workflow/evidence/r20261207110000-bsk-trial/vom/E2-after-deny.txt
```

见 `vom/E3-deny-surface.txt` 末尾。用户视角：Leader 只是回答了一个问题，会话末尾却给出"本轮改动"入口，点开是两张审判证据截图，容易误以为 Leader 在改 evidence 目录。

补充：这些路径还是**宿主绝对路径**（`/home/…`），在会话正文里直接展开，长度压过正文。
