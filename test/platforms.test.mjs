import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { bundleOptions } from "../bundle-options.mjs";
import { ARGUMENTS } from "../src/arguments.mjs";
import { parseArgument, resolveConfig } from "../src/config.mjs";
import { ENTRY_PATH, IMAGE_HOST, IMAGE_PATH, OAUTH_HOST, PANEL_PATH, PATTERNS, SIRI_HOST, UNSET_ARG } from "../src/constants.mjs";
import { renderShadowrocket } from "../src/module.mjs";

const REPO_RAW = "https://raw.example.com/me/repo/main";
const BASE = `${REPO_RAW}/dist`;
const ICON = `${REPO_RAW}/docs/icon.png`;
const sr = renderShadowrocket({ version: "1.2.3", date: "2026-11-05 03:12:00", scriptBase: BASE });
const all = sr.split("\n");
const find = prefix => all.find(line => line.startsWith(prefix));
const names = ARGUMENTS.map(({ name }) => name);
const HOOKS = ["request", "account", "image", "web"];

function section(title) {
	const start = all.indexOf(title);
	assert.ok(start >= 0, `缺少 ${title}`);
	const end = all.findIndex((line, index) => index > start && /^\[.*\]$/.test(line));
	return all.slice(start + 1, end === -1 ? undefined : end).filter(Boolean);
}

test("格式干净：无 emoji、制表符、回车、行尾空格，结尾单个换行，不含 Surge 字段", () => {
	assert.ok(!/\p{Extended_Pictographic}/u.test(sr));
	assert.ok(!/\t|\r| \n/.test(sr));
	assert.ok(sr.endsWith("\n") && !sr.endsWith("\n\n"));
	assert.ok(!sr.includes("Surge"));
	assert.ok(!sr.includes("engine=webview"));
	assert.ok(!sr.includes("type=generic"));
	assert.deepEqual(all.filter(line => /^\[.*\]$/.test(line)), ["[Script]", "[MITM]"]);
});

test("元信息与 #!arguments：所有 29 项均有非空默认值（空项用 UNSET_ARG 占位以防小火箭隐藏），解析后空项还原为空串", () => {
	assert.equal(find("#!name = "), "#!name = Siri 大模型");
	assert.equal(find("#!category = "), "#!category = AI");
	assert.equal(find("#!icon = "), `#!icon = ${ICON}`);
	assert.equal(find("#!version = "), "#!version = 1.2.3");
	assert.equal(find("#!date = "), "#!date = 2026-11-05 03:12:00");

	const declared = [...find("#!arguments = ").matchAll(/([A-Za-z0-9_]+):"([^"]*)"/g)].map(m => [m[1], m[2]]);
	assert.deepEqual(declared, ARGUMENTS.map(({ name, value }) => [name, value || UNSET_ARG]));
	for (const [name, value] of declared) {
		assert.ok(value.trim().length > 0, `${name} 默认值不能为空，否则 Shadowrocket 会隐藏该参数`);
		assert.ok(!/[",]/.test(value), `${name} 默认值不能含引号或逗号`);
	}

	const desc = find("#!arguments-desc = ");
	const entries = desc.slice("#!arguments-desc = ".length).split("\\n\\n");
	assert.deepEqual(entries.map(entry => entry.slice(0, entry.indexOf(": "))), names);

	// 模拟 Shadowrocket 把全部默认值（含 "-"）代入脚本 argument=
	const defaultMap = Object.fromEntries(declared);
	const filled = find("SiriLLM.request = ").split(", argument=")[1].replace(/\{\{\{([A-Za-z0-9_]+)\}\}\}/g, (_, key) => defaultMap[key]);
	const parsed = parseArgument(filled);
	assert.deepEqual(parsed, Object.fromEntries(ARGUMENTS.map(({ name, value }) => [name, value])));
	assert.equal(resolveConfig(parsed).ok, false);
	assert.match(resolveConfig(parsed).error, /GrokKey/);
	const ready = resolveConfig({ ...parsed, GrokKey: "xai-test" });
	assert.equal(ready.ok, true);
	assert.equal(ready.image, null);
	assert.equal(ready.policy, undefined);
});

test("[Script] 与 [MITM]：四条规则与打包入口、拦截正则、超时及 argument 一致", () => {
	const scripts = section("[Script]");
	assert.equal(scripts.length, HOOKS.length);
	const bundled = new Set(Object.keys(bundleOptions.entryPoints).map(name => `${name}.js`));
	const sample = Object.fromEntries(names.map((name, i) => [name, `v${i}&=,+%`]));
	for (const [index, line] of scripts.entries()) {
		const name = HOOKS[index];
		assert.ok(bundled.has(`SiriLLM.${name}.js`));
		const expectedType = name === "image" ? "http-response" : "http-request";
		assert.ok(line.startsWith(`SiriLLM.${name} = type=${expectedType}, pattern=${PATTERNS[name]}, `));
		assert.ok(!PATTERNS[name].includes(","));
		assert.ok(line.includes(`script-path=${BASE}/SiriLLM.${name}.js?v=1.2.3, argument=`));
		const template = line.split(", argument=")[1];
		if (name === "image") assert.equal(template, 'LogLevel="{{{LogLevel}}}"');
		else assert.deepEqual(parseArgument(template.replace(/\{\{\{([A-Za-z0-9_]+)\}\}\}/g, (_, k) => sample[k])), sample);
	}
	assert.ok(Number(/timeout=(\d+)/.exec(find("SiriLLM.request = "))[1]) > resolveConfig({ GrokKey: "k", Timeout: "9999" }).timeout);
	assert.ok(find("SiriLLM.request = ").includes("requires-body=1"));
	assert.ok(find("SiriLLM.web = ").includes("requires-body=1"));
	assert.ok(find("SiriLLM.image = ").includes("requires-body=1") && find("SiriLLM.image = ").includes("max-size=10485760") && find("SiriLLM.image = ").includes("binary-body-mode=1"));
	assert.deepEqual(section("[MITM]"), [`hostname = %APPEND% ${SIRI_HOST}, ${OAUTH_HOST}, ${IMAGE_HOST}`]);

	assert.ok(new RegExp(PATTERNS.request).test(`https://${SIRI_HOST}/v1/sessions/responses`));
	assert.ok(new RegExp(PATTERNS.request).test(`https://${SIRI_HOST}/v1/sessions/sess_1/responses?x=1`));
	assert.ok(!new RegExp(PATTERNS.request).test(`https://${SIRI_HOST}/v1/sessions//responses`));
	assert.ok(new RegExp(PATTERNS.account).test(`https://${OAUTH_HOST}/gateway/oauth2/me`));
	assert.ok(new RegExp(PATTERNS.image).test(`https://${IMAGE_HOST}${IMAGE_PATH}0123456789abcdef0123456789abcdef.png`));
	assert.ok(!new RegExp(PATTERNS.image).test(`https://${IMAGE_HOST}/yabuli/image-generation/prod/final/20261105/a.png`));
	assert.ok(new RegExp(PATTERNS.web).test(`https://${OAUTH_HOST}${ENTRY_PATH}`));
	assert.ok(new RegExp(PATTERNS.web).test(`https://${OAUTH_HOST}${PANEL_PATH}api/state`));
});

test("scriptBase：省略时为相对路径且无图标；以 /dist/ 结尾无双斜杠且指向同仓库 docs/icon.png", () => {
	const local = renderShadowrocket({ version: "1", date: "d" });
	assert.ok(local.includes("script-path=SiriLLM.request.js,"));
	assert.ok(!local.includes("#!icon"));
	const slash = renderShadowrocket({ version: "1", date: "d", scriptBase: `${BASE}/` });
	assert.ok(slash.includes(`${BASE}/SiriLLM.request.js?v=1`) && !slash.includes("dist//"));
	assert.ok(slash.includes(`#!icon = ${ICON}`));
});

test("docs/icon.png：PNG 格式、正方形、带透明通道", () => {
	const png = readFileSync(new URL("../docs/icon.png", import.meta.url));
	assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
	assert.equal(png.readUInt32BE(20), png.readUInt32BE(16));
	assert.equal(png[25], 6);
});
