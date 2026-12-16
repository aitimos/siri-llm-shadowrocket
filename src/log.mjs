import { Console, done } from "./deps.mjs";

const RANK = { OFF: 0, ERROR: 1, WARN: 2, INFO: 3, DEBUG: 4, ALL: 5 };

/**
 * 按日志等级输出一行日志。
 * util 的 Console.info / warn / error / debug 会自动加 emoji 前缀，
 * 这里统一走 Console.log，自己判断等级，前缀用 [INFO] 这样的纯文字。
 * @param {keyof RANK} level 这条日志的等级
 * @param {unknown[]} parts 日志内容
 */
const write = (level, parts) => {
	if (RANK[Console.logLevel] >= RANK[level]) Console.log(`[${level}]`, ...parts);
};

/** 不带 emoji 的日志函数，等级由模块参数 LogLevel 决定 */
export const log = {
	error: (...parts) => write("ERROR", parts),
	warn: (...parts) => write("WARN", parts),
	info: (...parts) => write("INFO", parts),
	debug: (...parts) => write("DEBUG", parts),
};

/**
 * 应用模块参数里的日志等级；没填就保持默认。
 * @param {string|undefined} level OFF / ERROR / WARN / INFO / DEBUG / ALL
 */
export function setLogLevel(level) {
	if (level) Console.logLevel = level;
}

/**
 * 结束脚本。先关闭 util 的 emoji 结束日志，再把结果交给 `$done`。
 * @param {object} payload 交给 `$done` 的内容
 */
export function complete(payload) {
	Console.logLevel = "OFF";
	done(payload);
}
