import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { build } from "esbuild";
import { bundleOptions } from "./bundle-options.mjs";
import { renderShadowrocket } from "./src/module.mjs";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
const scriptBase = process.env.SCRIPT_BASE ?? "";

mkdirSync("dist", { recursive: true });
await build({ ...bundleOptions, logLevel: "info" });

const pad = n => String(n).padStart(2, "0");
const now = new Date();
const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
writeFileSync("Siri.LLM.srmodule", renderShadowrocket({ version, date, scriptBase }));
console.log(`已生成 Siri.LLM.srmodule（脚本路径：${scriptBase ? `${scriptBase}/…` : "文件名"}）`);
