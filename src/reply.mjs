import { Storage } from "./deps.mjs";
import { randomToken } from "./web-auth.mjs";

/**
 * Shadowrocket 在 POST http-request（requires-body=1 且请求体非空）提前返回时，
 * 会保留 status 和 headers，但把 response.body 替换成原始请求体（如 "{}"）。
 * 这里用单次 303 See Other -> GET（RFC 9110）交付响应：
 * GET 没有请求体，Shadowrocket 会原样返回 response.body，且请求全程留在本地不发往千问。
 * 所有暂存项共用同一个固定键，避免 Shadowrocket 无法删除键导致空键无限累积。
 */
const KEY = "SiriLLMReplies";
const URL_PARTS = /^(https:\/\/[^/?#]+)(\/[^?#]*)(?:\?([^#]*))?/;
const REPLY_PARAM = /(?:^|&)_r=([^&]*)/;
const HEX_32 = /^[0-9a-f]{32}$/;

/** 暂存响应的最长保留时间（毫秒） */
export const REPLY_TTL = 60_000;
/** 最多同时保留几条未取走的响应（防止异常中断堆积） */
const MAX_REPLIES = 4;
/** 保留旧响应时的累计正文字数上限（小响应可并发保留，大图响应单条独享避免叠加撑爆 50MB 沙盒） */
const MAX_TOTAL_CHARS = 256_000;

const parseUrl = url => {
	const match = URL_PARTS.exec(String(url ?? ""));
	return match ? { origin: match[1], path: match[2], query: match[3] ?? "" } : null;
};

const isLive = (entry, now) =>
	Boolean(
		entry &&
			typeof entry === "object" &&
			typeof entry.path === "string" &&
			typeof entry.t === "number" &&
			now - entry.t >= 0 &&
			now - entry.t < REPLY_TTL &&
			typeof entry.status === "number" &&
			typeof entry.body === "string",
	);

const headersOf = value => (value && typeof value === "object" && !Array.isArray(value) ? value : {});

function readMap(now) {
	const saved = Storage.getItem(KEY, null);
	if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
	const live = {};
	for (const [id, entry] of Object.entries(saved)) {
		if (HEX_32.test(id) && isLive(entry, now)) live[id] = entry;
	}
	return live;
}

function writeMap(map) {
	if (Object.keys(map).length === 0) {
		Storage.removeItem(KEY);
		return;
	}
	if (Storage.setItem(KEY, map) === false) throw new Error("无法暂存响应。");
}

/**
 * 读取 URL 查询串里的暂存编号（`_r`）。没带该参数返回 null；带了则返回原始值。
 * @param {string|undefined} url 请求地址
 * @returns {string|null}
 */
export function replyIdOf(url) {
	const parsed = parseUrl(url);
	if (!parsed) return null;
	const match = REPLY_PARAM.exec(parsed.query);
	return match ? match[1] : null;
}

/**
 * 把 POST 响应暂存到本地，返回 303 See Other 跳转到同路径的 `?_r=<id>`（不带原查询串）。
 * @param {string|undefined} url 原请求地址
 * @param {{status:number,headers?:Record<string,string>,body?:string}} response 最终要交付的响应
 * @param {number} [now] 当前毫秒时间戳
 * @returns {{response:{status:303,headers:{Location:string,"Cache-Control":"no-store"},body:""}}}
 */
export function stashReply(url, response, now = Date.now()) {
	const parsed = parseUrl(url);
	if (!parsed) throw new Error("请求地址无效。");
	const body = String(response.body ?? "");
	const next = {};
	let used = body.length;
	const existing = used < MAX_TOTAL_CHARS ? Object.entries(readMap(now)).sort((a, b) => b[1].t - a[1].t) : [];
	for (const [id, entry] of existing) {
		if (Object.keys(next).length >= MAX_REPLIES - 1) break;
		if (used + entry.body.length > MAX_TOTAL_CHARS) continue;
		next[id] = entry;
		used += entry.body.length;
	}
	const id = randomToken(16);
	next[id] = { path: parsed.path, t: now, status: response.status, headers: headersOf(response.headers), body };
	writeMap(next);
	return { response: { status: 303, headers: { Location: `${parsed.origin}${parsed.path}?_r=${id}`, "Cache-Control": "no-store" }, body: "" } };
}

/**
 * 按 URL 中的 `_r` 取出并立即删除一条暂存响应；过期、不存在、路径不匹配时返回 null。
 * @param {string|undefined} url GET 请求地址
 * @param {number} [now] 当前毫秒时间戳
 * @returns {{response:{status:number,headers:Record<string,string>,body:string}}|null}
 */
export function takeReply(url, now = Date.now()) {
	const parsed = parseUrl(url);
	const id = parsed ? REPLY_PARAM.exec(parsed.query)?.[1] : undefined;
	if (!id || !HEX_32.test(id)) return null;
	const map = readMap(now);
	if (!Object.hasOwn(map, id)) return null;
	const entry = map[id];
	if (entry.path !== parsed.path) return null;
	delete map[id];
	writeMap(map);
	return { response: { status: entry.status, headers: headersOf(entry.headers), body: entry.body } };
}
