import { createSurge } from "./surge-env.mjs";

const quietTimeout = (fn, ms, ...args) => {
	const timer = setTimeout(fn, ms, ...args);
	timer.unref?.();
	return timer;
};

/** Shadowrocket 模拟环境：有 $rocket，无 $environment / $script.startTime；$persistentStore 只收字符串、无删除接口 */
export function createShadowrocket() {
	const base = createSurge();
	const { $environment: _env, ...rest } = base.globals;
	const done = [];
	const waiters = [];
	const store = base.store;
	base.globals = {
		...rest,
		$rocket: "2.2.62",
		$script: undefined,
		setTimeout: quietTimeout,
		clearTimeout,
		$persistentStore: {
			read: key => store.get(key),
			write: (value, key) => {
				if (typeof value !== "string") return false;
				store.set(key, value);
				return true;
			},
		},
		$done: payload => {
			done.push(payload);
			for (const resolve of waiters.splice(0)) resolve(payload);
		},
	};
	base.done = done;
	base.waitDone = () => (done.length ? Promise.resolve(done.at(-1)) : new Promise(resolve => waiters.push(resolve)));
	const reset = base.reset;
	base.reset = () => {
		reset();
		done.length = 0;
	};
	return base;
}
