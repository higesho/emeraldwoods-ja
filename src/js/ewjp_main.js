// エメラルドウッズ 日本語化：メインプロセスで最初に読まれる。
// 日本語に直した renderer_bundle.js と data/*.json を作り、ゲームが読むときに差し替える。
// 置き換えは英文のテンプレートと検索式で探すので、ゲームが更新されても、同じ英文の所は日本語になる。
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const appDir = path.join(process.resourcesPath, 'app');
const jpDir = process.env.EWJP_DIR;
const origMain = process.env.EWJP_MAIN || 'main.js';
const logLines = [];
const log = s => logLines.push(s);
const map = new Map(); // 本来のパス（小文字）→ 差し替えのパス

function build() {
  const jaText = fs.readFileSync(path.join(jpDir, 'ja.json'), 'utf8');
  const ja = JSON.parse(jaText);
  const rtText = fs.readFileSync(path.join(jpDir, 'ewjp_rt.js'), 'utf8');
  const patchText = fs.readFileSync(path.join(jpDir, 'ewjp_patch.js'), 'utf8');
  const cache = path.join(jpDir, 'cache');
  fs.mkdirSync(path.join(cache, 'data'), { recursive: true });
  const { patchBundle, patchData } = require(path.join(jpDir, 'ewjp_patch.js'));

  // プログラム（前と同じ元ファイル・同じ訳なら、作ったものを使い回す）
  const bundleSrc = fs.readFileSync(path.join(appDir, 'renderer_bundle.js'), 'utf8');
  const stamp = crypto.createHash('sha1').update(bundleSrc).update(jaText).update(rtText).update(patchText).digest('hex');
  const outBundle = path.join(cache, 'renderer_bundle.js');
  const stampFile = path.join(cache, 'stamp.txt');
  let ok = false;
  try { ok = fs.readFileSync(stampFile, 'utf8') === stamp && fs.existsSync(outBundle); } catch (e) {}
  if (!ok) {
    const acorn = require(path.join(jpDir, 'acorn.js'));
    const walk = require(path.join(jpDir, 'walk.js'));
    const t0 = Date.now();
    const r = patchBundle(bundleSrc, ja, acorn, walk);
    const rt = rtText.replace('__EWJP_FONT__', JSON.stringify(path.join(jpDir, 'ewjp_font.ttf')));
    fs.writeFileSync(outBundle, rt + '\n' + r.src);
    fs.writeFileSync(stampFile, stamp);
    log(`プログラム: ${r.stats.sites} か所、テンプレート ${r.stats.used.size}/${Object.keys(ja.code).length}、${Date.now() - t0}ms`);
    for (const m of r.stats.rxMiss) log('検索式が合わない: ' + m);
  } else log('プログラム: 前回のものを使う');
  map.set(path.join(appDir, 'renderer_bundle.js').toLowerCase(), outBundle);

  // データ
  for (const file of Object.keys(ja.data)) {
    const src = path.join(appDir, 'data', file);
    if (!fs.existsSync(src)) continue;
    const obj = JSON.parse(fs.readFileSync(src, 'utf8'));
    const n = patchData(obj, ja.data[file]);
    const out = path.join(cache, 'data', file);
    fs.writeFileSync(out, JSON.stringify(obj));
    map.set(src.toLowerCase(), out);
    log(`${file}: ${n} 件`);
  }
}

try {
  build();
  const { app, protocol } = require('electron');
  const { fileURLToPath } = require('url');
  app.whenReady().then(() => {
    protocol.interceptFileProtocol('file', (req, cb) => {
      let p;
      try { p = fileURLToPath(req.url.split(/[?#]/)[0]); } catch (e) { p = decodeURIComponent(req.url.replace(/^file:\/\/\/?/, '')); }
      cb({ path: map.get(path.normalize(p).toLowerCase()) || p });
    });
  });
} catch (e) {
  map.clear();
  log('失敗（英語のまま起動します）: ' + (e && e.stack || e));
}
try { fs.writeFileSync(path.join(jpDir, 'ewjp.log'), logLines.join('\n') + '\n'); } catch (e) {}
require(path.join(appDir, origMain));
