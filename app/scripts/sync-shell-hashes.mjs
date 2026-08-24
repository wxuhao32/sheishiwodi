/**
 * 构建后哈希同步：把 SPA shell 引用的资源哈希与实际构建产物对齐。
 *
 * 背景：CAPACITOR=1 的 SPA 构建以根 index.html 为模板生成 _shell.html；
 * 若模板残留上次构建的哈希引用（被旧产物污染），新 shell 会引用不存在的
 * 旧资源文件 → WebView 加载 404 → 白屏。
 *
 * 本脚本把 _shell.html / webDir index.html / 根 index.html 中的
 * index-* / routes-* / styles-* 引用统一替换为 webDir/assets 中的实际文件名。
 *
 * 用法：vite build 之后、cap sync 之前运行（cwd = app/）：
 *   node scripts/sync-shell-hashes.mjs
 */
import {
  readdirSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  existsSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const appRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const webDir = join(appRoot, ".vercel", "output", "static");
const assetsDir = join(webDir, "assets");
const shellFile = join(webDir, "_shell.html");
const webIndex = join(webDir, "index.html");

if (!existsSync(assetsDir)) {
  console.error(`[sync-shell-hashes] 未找到构建产物目录: ${assetsDir}`);
  console.error("请先运行 vite build（CAPACITOR=1）。");
  process.exit(1);
}

// Capacitor webDir 需要入口 index.html：构建只产出 _shell.html，缺则补齐
if (!existsSync(webIndex) && existsSync(shellFile)) {
  copyFileSync(shellFile, webIndex);
  console.log(`已复制: _shell.html -> index.html`);
}

// 实际产物清单：前缀.扩展名 → 文件名
const actual = {};
for (const f of readdirSync(assetsDir)) {
  const m = f.match(/^(index|routes|styles)-[A-Za-z0-9_-]+\.(js|css)$/);
  if (m) actual[`${m[1]}.${m[2]}`] = f;
}

const REF_RE = /\/assets\/(index|routes|styles)-[A-Za-z0-9_-]+\.(js|css)/g;

function fix(content) {
  return content.replace(REF_RE, (_ref, prefix, ext) => {
    const real = actual[`${prefix}.${ext}`];
    return real ? `/assets/${real}` : _ref;
  });
}

const targets = [
  join(webDir, "_shell.html"),
  join(webDir, "index.html"),
  join(appRoot, "index.html"), // 模板同步，防止下次构建再次脱节
];

for (const file of targets) {
  if (!existsSync(file)) {
    console.log(`跳过（不存在）: ${file}`);
    continue;
  }
  const before = readFileSync(file, "utf8");
  const after = fix(before);
  if (after !== before) {
    writeFileSync(file, after);
    console.log(`已修复: ${file}`);
  } else {
    console.log(`无需修改: ${file}`);
  }
}
