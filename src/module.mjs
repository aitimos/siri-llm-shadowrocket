import { ARGUMENTS } from "./arguments.mjs";
import { IMAGE_HOST, OAUTH_HOST, PATTERNS, SIRI_HOST, UNSET_ARG } from "./constants.mjs";

const NAME = "Siri 大模型";
const HOMEPAGE = "https://github.com/aitimos/siri-llm-shadowrocket";
const HOSTS = [SIRI_HOST, OAUTH_HOST, IMAGE_HOST];

/** 四个拦截点：type 默认 http-request，body 为请求/响应体上限（字节），binary 为二进制模式，timeout 单位秒，logOnly 只传日志等级 */
const HOOKS = [
	{ name: "request", pattern: PATTERNS.request, body: 4194304, timeout: 120 },
	{ name: "account", pattern: PATTERNS.account, timeout: 30 },
	// Shadowrocket 在 http-request 提前返回 { response: { body: Uint8Array } } 时会把 Uint8Array 展开成字典（~750KB 图片飙到 75MB+ 触发 50MB 进程被杀）；
	// 改走 http-response + requires-body=1 + binary-body-mode=1 返回顶层 body（与 YouTube 等主流 protobuf 模块同一路径）
	{ name: "image", type: "http-response", pattern: PATTERNS.image, body: 10485760, binary: true, timeout: 30, logOnly: true },
	{ name: "web", pattern: PATTERNS.web, body: 262144, timeout: 70 },
];

const scriptUrl = (scriptBase, version) => name => {
	const file = `SiriLLM.${name}.js`;
	return scriptBase ? `${scriptBase.replace(/\/+$/, "")}/${file}?v=${encodeURIComponent(version)}` : file;
};

/** 图标地址：脚本前缀以 /dist 结尾时替换为同仓库 docs/icon.png */
const iconUrl = scriptBase => (/\/dist\/*$/.test(scriptBase) ? `${scriptBase.replace(/\/dist\/*$/, "")}/docs/icon.png` : "");

/**
 * 生成 Shadowrocket 模块（Siri.LLM.srmodule）。
 * Shadowrocket 会隐藏 #!arguments 中默认值为 "" 的项，空默认项统一用 UNSET_ARG（"-"）占位，脚本解析时还原为空串。
 * @param {{version:string,date:string,scriptBase?:string}} options
 * @returns {string}
 */
export function renderShadowrocket({ version, date, scriptBase = "" }) {
	const at = scriptUrl(scriptBase, version);
	const icon = iconUrl(scriptBase);
	const argument = ARGUMENTS.map(({ name }) => `${name}="{{{${name}}}}"`).join("&");
	const defaults = ARGUMENTS.map(({ name, value }) => `${name}:"${value || UNSET_ARG}"`).join(",");
	const descriptions = ARGUMENTS.map(({ name, value, desc }) => `${name}: ${desc.join("\\n")}${value ? "" : `\\n默认值 ${UNSET_ARG} 表示留空未填，直接填写你的值即可。`}`).join("\\n\\n");
	const scripts = HOOKS.map(({ name, type = "http-request", pattern, body, binary, timeout, logOnly }) => {
		const options = [`type=${type}`, `pattern=${pattern}`, ...(body ? ["requires-body=1", `max-size=${body}`] : []), ...(binary ? ["binary-body-mode=1"] : []), `timeout=${timeout}`, `script-path=${at(name)}`];
		return `SiriLLM.${name} = ${options.join(", ")}, argument=${logOnly ? 'LogLevel="{{{LogLevel}}}"' : argument}`;
	});
	return [
		`#!name = ${NAME}`,
		`#!desc = 把国行 Siri（千问接口）的对话、画图、写作工具和视觉智能改成使用你自己的大模型，每项可单独开关。\\n密钥和模型名在模块参数里填写（默认显示 ${UNSET_ARG} 表示留空未填），也可在内置设置面板修改：iOS 设置 > 千问 > 反馈与申诉。`,
		`#!homepage = ${HOMEPAGE}`,
		"#!category = AI",
		`#!date = ${date}`,
		...(icon ? [`#!icon = ${icon}`] : []),
		`#!version = ${version}`,
		`#!arguments = ${defaults}`,
		`#!arguments-desc = ${descriptions}\\n`,
		"",
		"[Script]",
		...scripts,
		"",
		"[MITM]",
		`hostname = %APPEND% ${HOSTS.join(", ")}`,
		"",
	].join("\n");
}
