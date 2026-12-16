import assert from "node:assert/strict";
import { test } from "node:test";
import { surge } from "./surge-global.mjs";
import { REPLY_TTL, replyIdOf, stashReply, takeReply } from "../src/reply.mjs";

const KEY = "SiriLLMReplies";
const URL_A = "https://oauth2-open.qianwen.com/siri-llm/api/state";
const URL_B = "https://oauth2-open.qianwen.com/siri-llm/api/save";

test("stashReply / takeReply：单次 303 -> GET、剥离原查询串、取后即删且共用固定键", () => {
	surge.reset();
	const now = 1_000_000;
	const redir = stashReply(`${URL_A}?secret=1&x=2#frag`, { status: 201, headers: { "Content-Type": "application/json" }, body: '{"ok":true}' }, now);
	assert.equal(redir.response.status, 303);
	assert.equal(redir.response.headers["Cache-Control"], "no-store");
	assert.equal(redir.response.body, "");
	const loc = redir.response.headers.Location;
	assert.ok(loc.startsWith(`${URL_A}?_r=`) && !loc.includes("secret"));
	assert.match(replyIdOf(loc), /^[0-9a-f]{32}$/);
	assert.equal(replyIdOf(URL_A), null);
	assert.deepEqual([...surge.store.keys()], [KEY]);

	const got = takeReply(loc, now + 100);
	assert.deepEqual(got, { response: { status: 201, headers: { "Content-Type": "application/json" }, body: '{"ok":true}' } });
	assert.equal(takeReply(loc, now + 101), null, "单次消费，不能重复取出");
	assert.equal(surge.store.has(KEY), false, "全部取空后移除存储键");
});

test("takeReply：拒绝错路径、非法编号、过期与时钟倒流，且不破坏有效条目", () => {
	surge.reset();
	const now = 1_000_000;
	const { Location: loc } = stashReply(URL_A, { status: 200, headers: {}, body: "hi" }, now).response.headers;
	const id = replyIdOf(loc);
	assert.equal(takeReply(`${URL_B}?_r=${id}`, now), null);
	assert.equal(takeReply(`${URL_A}?_r=short`, now), null);
	assert.equal(takeReply(`${URL_A}?_r=${"Z".repeat(32)}`, now), null);
	assert.equal(takeReply(loc, now - 1), null);
	assert.equal(takeReply(loc, now + REPLY_TTL), null);
	assert.equal(takeReply(loc, now + REPLY_TTL - 1)?.response.body, "hi");
});

test("stashReply：淘汰过期与超量旧项，损坏或空串存储视为无记录，写入失败抛出", () => {
	surge.reset();
	for (const garbage of ["", "not json", "[]", "null", '"x"']) {
		surge.store.set(KEY, garbage);
		const { Location } = stashReply(URL_A, { status: 200, headers: {}, body: "ok" }, 10_000).response.headers;
		assert.equal(takeReply(Location, 10_000).response.body, "ok");
	}
	const locs = [];
	for (let i = 0; i < 6; i++) {
		locs.push(stashReply(URL_A, { status: 200, headers: {}, body: `v${i}` }, 20_000 + i * 10).response.headers.Location);
	}
	assert.equal(Object.keys(JSON.parse(surge.store.get(KEY))).length, 4);
	assert.equal(takeReply(locs[0], 20_100), null);
	assert.equal(takeReply(locs[1], 20_100), null);
	assert.equal(takeReply(locs[5], 20_100).response.body, "v5");

	// 大正文淘汰旧项且不再读旧暂存；后续小响应也会立即清掉残留大图
	surge.reset();
	const first = stashReply(URL_A, { status: 200, headers: {}, body: "a".repeat(300_000) }, 30_000).response.headers.Location;
	const read = globalThis.$persistentStore.read;
	let reads = 0;
	globalThis.$persistentStore.read = key => {
		reads++;
		return read(key);
	};
	let second;
	try {
		second = stashReply(URL_A, { status: 200, headers: {}, body: "b".repeat(300_000) }, 30_010).response.headers.Location;
	} finally {
		globalThis.$persistentStore.read = read;
	}
	assert.equal(reads, 0, "新响应已达上限时直接覆盖，不再额外读取解析旧大图");
	const small = stashReply(URL_A, { status: 200, headers: {}, body: "ok" }, 30_015).response.headers.Location;
	assert.equal(takeReply(first, 30_020), null);
	assert.equal(takeReply(second, 30_020), null);
	assert.equal(takeReply(small, 30_020).response.body, "ok");

	// 写入返回 false 时抛错
	const write = globalThis.$persistentStore.write;
	globalThis.$persistentStore.write = () => false;
	try {
		assert.throws(() => stashReply(URL_A, { status: 200, headers: {}, body: "x" }), /无法暂存响应/);
	} finally {
		globalThis.$persistentStore.write = write;
	}
});
