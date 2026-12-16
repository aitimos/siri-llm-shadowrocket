import assert from "node:assert/strict";
import { basename } from "node:path";
import { test } from "node:test";
import vm from "node:vm";
import { build } from "esbuild";
import { bundleOptions } from "../bundle-options.mjs";
import { bytesToBase64 } from "../src/bytes.mjs";
import { ENTRY_PATH, OAUTH_HOST, PANEL_PATH, SIRI_HOST, UNSET_ARG } from "../src/constants.mjs";
import { argString, fakePng, followSeeOther, joinDeltas, parseFrames, reply, siriBody, startFakeProvider, startUpstream } from "./helpers.mjs";
import { createShadowrocket } from "./platform-env.mjs";

const { outputFiles } = await build({ ...bundleOptions, write: false, logLevel: "silent" });
const code = Object.fromEntries(outputFiles.map(file => [basename(file.path), file.text]));

const SIRI_URL = `https://${SIRI_HOST}/v1/sessions/responses`;
const ask = JSON.stringify(siriBody([{ type: "text", text: "嘿Siri你好" }]));
const openaiReply = content => ({ choices: [{ message: { content } }] });
const toolCall = args => ({ choices: [{ message: { content: null, tool_calls: [{ type: "function", function: { name: "generate_image", arguments: JSON.stringify(args) } }] } }] });
const relaySettings = up => ({ Provider: "relay", RelayURL: `${up.url}/v1`, RelayModel: "m", RelayKey: "k" });

/** 模拟 Shadowrocket 执行（含 POST 非空请求体提前返回时把 response.body 替换成请求体的真实行为），并跟随 303 -> GET */
async function run(env, file, { argument, body, url = SIRI_URL, headers = {}, method = "POST" } = {}) {
	const once = async req => {
		env.done.length = 0;
		const sandbox = { ...env.globals, console: { log() {} }, $argument: argument, $request: req };
		vm.createContext(sandbox);
		vm.runInContext(code[file], sandbox, { filename: file });
		const out = await env.waitDone();
		if (req.method === "POST" && req.body && out.response) out.response.body = String(req.body);
		return out;
	};
	const first = await once({ url, method, headers, body });
	return followSeeOther(first, location => {
		const site = Object.entries(headers).find(([k]) => k.toLowerCase() === "sec-fetch-site")?.[1];
		return once({ url: location, method: "GET", headers: site ? { "sec-fetch-site": site } : {} });
	});
}

test("Shadowrocket：模块参数（含 UNSET_ARG / 双引号 / 无引号 / 未替换占位符）与 Policy 生效，放行返回 {}", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("来自 Shadowrocket 的回答")));
	t.after(() => up.close());
	const sr = createShadowrocket();

	const missing = await run(sr, "SiriLLM.request.js", { body: ask, argument: argString({ Provider: "grok", GrokKey: UNSET_ARG, ImageProvider: UNSET_ARG, Policy: UNSET_ARG }) });
	assert.equal(joinDeltas(parseFrames(missing.response.body)).json.content, "还没配置好\n原因：Grok 的密钥（GrokKey）没填。\n处理：请在 Shadowrocket 的模块参数里补上，或在设置面板里补上（iOS 设置 > 千问 > 反馈与申诉）。");

	const quoted = argString({ ...relaySettings(up), RelayModel: "m-quoted", Policy: "Proxy", ImageProvider: UNSET_ARG, EnableChat: "1" });
	const out = await run(sr, "SiriLLM.request.js", { body: ask, argument: quoted });
	assert.equal(out.response.status, 200);
	assert.equal(joinDeltas(parseFrames(out.response.body)).json.content, "来自 Shadowrocket 的回答");
	assert.equal(up.requests[0].headers["x-surge-proxy"], "Proxy");

	await run(sr, "SiriLLM.request.js", { body: ask, argument: `Provider=""relay""&RelayURL="${up.url}/v1"&RelayModel="m-double"&RelayKey="k"&ImageProvider="{{{ImageProvider}}}"&Policy="${UNSET_ARG}"` });
	await run(sr, "SiriLLM.request.js", { body: ask, argument: `Provider=relay&RelayURL=${up.url}/v1&RelayModel=m-plain&RelayKey=k` });
	assert.deepEqual(up.requests.map(request => request.body.model), ["m-quoted", "m-double", "m-plain"]);
	assert.equal(up.requests[1].headers["x-surge-proxy"], undefined);

	const off = await run(sr, "SiriLLM.request.js", { body: ask, argument: argString({ ...relaySettings(up), EnableChat: "0" }) });
	assert.equal(JSON.stringify(off), "{}");
	assert.equal(up.requests.length, 3);
});

test("Shadowrocket：内置设置面板识别 UNSET_ARG 为未填写，保存盖过模块参数，恢复写空串后回到模块参数", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("ok")));
	t.after(() => up.close());
	const sr = createShadowrocket();
	const argument = argString({ ...relaySettings(up), GrokKey: UNSET_ARG, RelayModel: "from-srmodule", ImageProvider: UNSET_ARG });

	const origin = `https://${OAUTH_HOST}`;
	const entry = await run(sr, "SiriLLM.web.js", { url: `${origin}${ENTRY_PATH}`, method: "GET", argument });
	const token = new URL(entry.response.headers.Location).searchParams.get("t");
	const page = await run(sr, "SiriLLM.web.js", { url: `${origin}${PANEL_PATH}?t=${token}`, method: "GET", argument });
	assert.ok(page.response.body.includes('"app":"Shadowrocket"'));

	const post = async (action, body) => JSON.parse((await run(sr, "SiriLLM.web.js", { url: `${origin}${PANEL_PATH}api/${action}`, headers: { "x-siri-token": token, "sec-fetch-site": "same-origin" }, body: JSON.stringify(body), argument })).response.body);
	const initial = await post("state", {});
	assert.equal(initial.secrets.GrokKey, null, "UNSET_ARG 视为未填密钥");
	assert.equal(initial.values.ImageProvider, "");

	await run(sr, "SiriLLM.request.js", { body: ask, argument });
	assert.equal((await post("save", { set: { RelayModel: "from-panel" } })).ok, true);
	await run(sr, "SiriLLM.request.js", { body: ask, argument });
	assert.deepEqual(up.requests.map(request => request.body.model), ["from-srmodule", "from-panel"]);

	assert.equal((await post("reset", {})).ok, true);
	assert.equal(sr.store.get("SiriLLMSettings"), "");
	await run(sr, "SiriLLM.request.js", { body: ask, argument });
	assert.equal(up.requests.at(-1).body.model, "from-srmodule");
});

test("Shadowrocket：画图超过 5 张时旧图键被写成空串", async t => {
	const png = fakePng(100, 100, 200);
	const up = await startFakeProvider({
		chat: () => ({ body: toolCall({ prompt: "p", caption: "图" }) }),
		image: () => ({ body: { data: [{ b64_json: bytesToBase64(png) }] } }),
	});
	t.after(() => up.close());
	const sr = createShadowrocket();
	sr.store.set("SiriLLMSettings", JSON.stringify({ ...relaySettings(up), ImageProvider: "relay", ImageModel: "img" }));
	for (let i = 0; i < 7; i++) await run(sr, "SiriLLM.request.js", { body: JSON.stringify(siriBody([{ type: "text", text: `嘿Siri让千问画图${i}` }])) });
	const keys = [...sr.store.keys()].filter(key => key.startsWith("SiriLLMImage_"));
	assert.equal(keys.length, 7);
	assert.equal(keys.filter(key => sr.store.get(key) !== "").length, 5);
});

test("Shadowrocket：POST 经 303 -> GET 交付且不遗留多余暂存键；失效 _r 返回 404 不放行给千问", async t => {
	const up = await startUpstream((_, res) => reply(res, openaiReply("ok")));
	t.after(() => up.close());
	const sr = createShadowrocket();
	const argument = argString(relaySettings(up));
	for (let i = 0; i < 3; i++) await run(sr, "SiriLLM.request.js", { body: ask, argument });
	assert.deepEqual([...sr.store.keys()].filter(k => k.includes("Repl")), ["SiriLLMReplies"]);
	assert.equal(sr.store.get("SiriLLMReplies"), "");
	const stale = await run(sr, "SiriLLM.request.js", { url: `${SIRI_URL}?_r=${"a".repeat(32)}`, method: "GET", argument });
	assert.equal(stale.response.status, 404);
});
