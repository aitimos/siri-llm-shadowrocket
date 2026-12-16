import { $app } from "@nsnanocat/util/lib/app.mjs";
import { Storage as BaseStorage } from "@nsnanocat/util/polyfill/Storage.mjs";

/**
 * 统一从 util（@nsnanocat/util）取用工具，业务代码不直接写 util 的深层路径。
 *
 * 注意：故意不用包入口 `@nsnanocat/util`（index.mjs）。
 * 包入口会在 import 时执行 lib/argument.mjs：
 * - 它在 LogLevel 为 DEBUG 时会把整个 `$argument`（含 API 密钥）打进日志；
 * - 它用的 qs 解析会截断含 `=` 的值，遇到单独的 `%` 还会直接抛错，不适合装密钥和提示词。
 * 所以参数由 src/config.mjs 自己解析，这里只按需引入具体模块。
 */
export { done } from "@nsnanocat/util/lib/done.mjs";
export { time } from "@nsnanocat/util/lib/time.mjs";
export { wait } from "@nsnanocat/util/lib/wait.mjs";
export { Console } from "@nsnanocat/util/polyfill/Console.mjs";
export { fetch } from "@nsnanocat/util/polyfill/fetch.mjs";

/** util 的 Storage 在 Shadowrocket 上删不掉键，改为写成空串（读取的地方都认空值） */
export class Storage extends BaseStorage {
	static removeItem(keyName) {
		if (keyName.startsWith("@")) return super.removeItem(keyName);
		if ($app === "Shadowrocket") return globalThis.$persistentStore.write("", keyName);
		return super.removeItem(keyName);
	}
}
