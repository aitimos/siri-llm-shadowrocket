import { base64ToBytes } from "./bytes.mjs";
import { complete, log, setLogLevel } from "./log.mjs";
import { loadArgs } from "./settings.mjs";
import { loadImage } from "./state.mjs";

/** 找不到图片时返回的 404 内容（binary-body-mode 下响应体要是字节） */
const NOT_FOUND = Uint8Array.from("Not Found", char => char.charCodeAt(0));

/**
 * http-response 脚本入口：Siri 请求本地图片地址时，OSS 对随机路径返回极小的 403，
 * 这里把响应替换为存在本地的图片字节（避免 http-request 提前返回嵌套 Uint8Array 触发 Shadowrocket 50MB 内存溢出）。
 * @returns {void}
 */
export function run() {
	try {
		setLogLevel(loadArgs().LogLevel);
		const id = /\/([0-9a-f]+)\.(?:png|jpg|webp)(?:\?.*)?$/.exec(globalThis.$request?.url ?? "")?.[1];
		let image = id ? loadImage(id) : null;
		if (!image) {
			log.warn(`本地没有这张图片：${id ?? "地址格式不对"}`);
			return complete({ status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Content-Length": String(NOT_FOUND.length) }, body: NOT_FOUND });
		}
		const { mime } = image;
		const bytes = base64ToBytes(image.b64);
		// 解码完成后尽早释放 base64 字符串引用，降低 50MB 沙盒峰值内存
		image = null;
		log.info(`返回本地图片 ${id} · ${bytes.length} 字节`);
		complete({ status: 200, headers: { "Content-Type": mime, "Cache-Control": "public, max-age=86400", "Content-Length": String(bytes.length) }, body: bytes });
	} catch (error) {
		log.error(error?.message ?? error);
		complete({});
	}
}
