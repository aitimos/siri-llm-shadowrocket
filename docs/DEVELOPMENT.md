# 开发说明

```bash
npm test                                                                            # 全部本地测试（不访问外网）
SCRIPT_BASE=https://raw.githubusercontent.com/d4rw1nz/siri-llm-shadowrocket/main/dist npm run build  # 打包 dist/ 与 Siri.LLM.srmodule
npm run dev                                                                         # 本地预览内置设置面板（http://localhost:5191/）
```

## 构建产物

- `dist/SiriLLM.request.js`：拦截千问对话/追问/写作/视觉智能请求，转发给配置的模型并返回 SSE 文本。
- `dist/SiriLLM.account.js`：替换设置页账号名（含 DeepSeek 余额查询）。
- `dist/SiriLLM.image.js`：以 `binary-body-mode=1` 返回本地缓存的生成图片。
- `dist/SiriLLM.web.js`：内置设置面板与后端 API。
- `Siri.LLM.srmodule`：Shadowrocket 模块配置（`#!arguments` 中空默认项使用 `UNSET_ARG = "-"` 占位，由 `src/config.mjs` 的 `clean()` 还原为空串）。
