<p align="center">
  <img src="docs/icon.png" width="160" alt="Siri 大模型">
</p>

<h1 align="center">Siri 大模型（Shadowrocket）</h1>

Shadowrocket 独立模块：把国行 Apple Intelligence（千问接口）的 Siri 对话、画图、写作工具「撰写」和视觉智能改成使用你自己的大模型，无需服务器、无需 BoxJs。

支持 Grok、Claude、ChatGPT、Gemini、DeepSeek，以及 OpenAI 兼容 / Claude 格式中转，每项能力均可单独开关（关闭的原样交给千问）。

## 安装

1. 在 Shadowrocket 开启 **HTTPS 解密（MITM）** 并信任 CA 证书（`配置 → 当前配置右侧 i → HTTPS 解密`，并在 iPhone `设置 → 通用 → 关于本机 → 证书信任设置` 中开启完全信任）。
2. 进入 `配置 → 模块 → 右上角 +`，导入：

```text
https://raw.githubusercontent.com/d4rw1nz/siri-llm-shadowrocket/main/Siri.LLM.srmodule
```

3. 勾选启用模块，建议重连一次首页开关。

## 配置（API Key 仅保存在本机）

### 方式一：模块参数（推荐）

在 `配置 → 模块` 点 `Siri 大模型` 右侧 `i` → 编辑参数：

> Shadowrocket 会隐藏默认值为空的模块参数，因此本模块将所有留空项的默认值设为 `-`（脚本解析时会自动当作未填写）。直接输入你的值即可；如需清空，删除或改回 `-`。

- **服务商**：`Provider`（`grok` / `claude` / `openai` / `gemini` / `deepseek` / `relay`）
- **密钥与模型**：填写对应服务商的 `xxxKey`（必填）与 `xxxModel`；用中转时 `Provider` 填 `relay`，并填 `RelayURL`（到 `/v1`）、`RelayKey`、`RelayModel`、`RelayFormat`（`openai` 或 `anthropic`）
- **画图（可选）**：`ImageProvider`（`grok` / `openai` / `gemini` / `relay`，默认 `-` 不画图）与 `ImageModel`，复用对应服务商密钥
- **代理策略（可选）**：`Policy` 填节点或策略组名，留空（`-`）按分流规则自动路由
- **接管开关**：`EnableChat` / `EnableCompose` / `EnableVision` / `EnableAccount`（`1` 接管，`0` 交给千问）
- **调试**：`LogLevel`（`OFF` / `ERROR` / `WARN` / `INFO` / `DEBUG` / `ALL`），日志不会输出密钥

### 方式二：内置设置面板（可选）

启用模块并开启 MITM 后，打开 iPhone `设置 → 千问 → 反馈与申诉`，会跳转到模块内置的本地设置页，支持：
- 测试模型连通性与拉取模型列表
- 填写带双引号或换行的提示词
- 添加自定义服务商

内置面板中单独修改的项优先级高于模块参数，可在面板「维护」中点「恢复为模块参数」重置。

## 构建与测试

```bash
npm ci
npm test
SCRIPT_BASE=https://raw.githubusercontent.com/d4rw1nz/siri-llm-shadowrocket/main/dist npm run build
```

## License

基于 [MIT License](LICENSE) 发布（`Copyright (c) 2026 baby (Yu9191)`）。打包包含 `@nsnanocat/util`（Apache-2.0），见 [NOTICE](NOTICE) 与 [NSNanoCat-util.txt](licenses/NSNanoCat-util.txt)。
