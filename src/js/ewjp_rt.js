// エメラルドウッズ 日本語化：画面側で、ゲームのプログラムより先に動く部分
(function () {
  'use strict';
  // 日本語フォントを読み込む（ファイルから直接）
  try {
    var buf = require('fs').readFileSync(__EWJP_FONT__);
    var face = new FontFace('EWJP', buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    document.fonts.add(face);
    face.load();
  } catch (e) { console.error('EWJP font', e); }


  // 文の組み立ての補助
  var PAST = {
    '食べる': '食べた', 'かじる': 'かじった', '飲む': '飲んだ', 'いただく': 'いただいた', '焼く': '焼いた', 'あぶる': 'あぶった',
    '淹れる': '淹れた', '料理する': '料理した', '作る': '作った', 'ゆでる': 'ゆでた', '焦がす': '焦がした', '炒める': '炒めた'
  };
  var WORDS = {
    MEMO: 'メモ', LETTER: '手紙', ARTICLE: '記事', BOOK: '本', TAPE: 'フィルム',
    map: '地図を見る', till: '耕す', dig: '掘る', sleep: '眠る', paint: '塗る', kill: '仕留める', leash: '引き綱をつける',
    chop: '切り倒す', cut: '刈る', 'break': '壊す', plant: '植える', exchange: '交換する', craft: '作る', cook: '料理する',
    read: '読む', row: 'こぐ', tryUnlock: '開けてみる', unlock: '開ける', transform: '使う', store: '入れる', storeItem: 'しまう',
    viewTape: '見る', fish: '釣る', climb: '登る', rotate: '回す', tame: '手なずける'
  };
  function past(v) {
    v = String(v);
    if (PAST[v]) return PAST[v];
    if (/する$/.test(v)) return v.replace(/する$/, 'した');
    if (/[くぐ]$/.test(v)) return v.slice(0, -1) + (v.slice(-1) === 'く' ? 'いた' : 'いだ');
    if (/[むぶぬ]$/.test(v)) return v.slice(0, -1) + 'んだ';
    if (/す$/.test(v)) return v.slice(0, -1) + 'した';
    if (/[うつ]$/.test(v)) return v.slice(0, -1) + 'った';
    if (/[えけげせてねべめれ]る$|[いきぎしちにびみり]る$/.test(v)) return v.slice(0, -1) + 'た';
    if (/る$/.test(v)) return v.slice(0, -1) + 'った';
    return v;
  }
  window.__ewjp = {
    past: past,
    word: function (w) { return WORDS[w] || WORDS[String(w).toUpperCase()] || w; },
    date: function (d) {
      var M = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      var m = /^([A-Za-z]+) (\d+), (\d+)$/.exec(String(d));
      return m && M.indexOf(m[1]) >= 0 ? m[3] + '年' + (M.indexOf(m[1]) + 1) + '月' + m[2] + '日' : d;
    }
  };

  var CJK = /[⺀-鿿豈-﫿＀-￯　-〿…―]/;
  // 行頭に来てはいけない文字・行末に来てはいけない文字
  var NO_START = '、。，．・：；？！ー～…‥」』）】〉》〕｝]）!?,.:;%％ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ';
  var NO_END = '「『（【〈《〔｛([';

  // PIXI の折り返しを日本語でもできるようにする
  window.__ewjpInit = function (PIXI) {
    if (window.__ewjpDone) return;
    window.__ewjpDone = true;
    var TM = PIXI.TextMetrics;
    var orig = TM.tokenize;
    TM.tokenize = function (text) {
      var toks = orig.call(TM, text), out = [];
      for (var i = 0; i < toks.length; i++) {
        var t = toks[i];
        if (!CJK.test(t)) { out.push(t); continue; }
        // 1 文字ずつに分ける。ただし英数字の続きと禁則は分けない
        var chars = Array.from(t), cur = '';
        for (var j = 0; j < chars.length; j++) {
          var c = chars[j];
          if (cur === '') { cur = c; continue; }
          var prev = cur[cur.length - 1];
          var join = NO_START.indexOf(c) >= 0 || NO_END.indexOf(prev) >= 0 ||
            (/[A-Za-z0-9'\-+]/.test(prev) && /[A-Za-z0-9'\-+%]/.test(c));
          if (join) cur += c; else { out.push(cur); cur = c; }
        }
        if (cur) out.push(cur);
      }
      return out;
    };
  };
})();

// XInput（Xbox 系）のパッドで遊べるようにする。ボタンをキーボードのキーに置き換えて、ゲームのキー入力に渡す。
//   左スティック・十字キー: 移動・選択（斜めはテンキーの 7/9/1/3）
//   A: Enter（決定・道具を使う）  B: Esc（戻る）  X: Space（行動メニュー）  Y: U（使う）
//   LB/RB: 探索中は Shift+Tab/Tab（道具の切り替え）、メニューでは PageUp/PageDown  LT: Shift（押しながら）  RT: R（置く）
//   View: B（建築）  Menu: Esc（設定）  右スティック押し込み: V（表示切替）
(function () {
  var held = {};
  function key(k, down) {
    if (!k || !!held[k] === down) return;
    held[k] = down;
    var f = down ? document.onkeydown : document.onkeyup;
    if (f) try { f.call(document, { keyCode: k, preventDefault: function () {} }); } catch (e) {}
  }
  addEventListener('blur', function () { held = {}; });
  function loop() {
    requestAnimationFrame(loop);
    var ut = window.ut, pads = navigator.getGamepads ? navigator.getGamepads() : [];
    if (!ut || !document.onkeydown) return;
    var BTN = [ut.KEY_ENTER, ut.KEY_ESCAPE, ut.KEY_SPACE, ut.KEY_U, ut.KEY_PAGE_UP, ut.KEY_PAGE_DOWN, ut.KEY_SHIFT, ut.KEY_R,
      ut.KEY_B, ut.KEY_ESCAPE, 0, ut.KEY_V];
    // 探索中の PageUp/PageDown は斜め移動にもなるので、Tab を使う
    var g = window.Game, mode = g && g.input && g.input.peekMode ? g.input.peekMode() : -1;
    if (mode === 3 || mode === 15) { BTN[4] = ut.KEY_TAB; BTN[5] = ut.KEY_TAB; }
    var want = {}, any = false;
    for (var i = 0; i < pads.length; i++) {
      var p = pads[i];
      if (!p || !p.connected || p.mapping !== 'standard') continue;
      any = true;
      var b = p.buttons, dx = 0, dy = 0;
      for (var j = 0; j < BTN.length; j++) if (BTN[j] && b[j] && (b[j].pressed || b[j].value > 0.5)) want[BTN[j]] = 1;
      if (BTN[4] === ut.KEY_TAB && b[4] && b[4].pressed) want[ut.KEY_SHIFT] = 1; // LB = Shift+Tab
      if (b[12] && b[12].pressed) dy = -1;
      if (b[13] && b[13].pressed) dy = 1;
      if (b[14] && b[14].pressed) dx = -1;
      if (b[15] && b[15].pressed) dx = 1;
      var x = p.axes[0] || 0, y = p.axes[1] || 0;
      if (!dx && !dy && x * x + y * y > 0.36) {
        // 8 方向に分ける（45 度ずつ）
        var s = Math.round(Math.atan2(y, x) / (Math.PI / 4));
        dx = Math.round(Math.cos(s * Math.PI / 4));
        dy = Math.round(Math.sin(s * Math.PI / 4));
      }
      if (dx && dy) want[dy < 0 ? (dx < 0 ? ut.KEY_NUMPAD7 : ut.KEY_NUMPAD9) : (dx < 0 ? ut.KEY_NUMPAD1 : ut.KEY_NUMPAD3)] = 1;
      else if (dx) want[dx < 0 ? ut.KEY_LEFT : ut.KEY_RIGHT] = 1;
      else if (dy) want[dy < 0 ? ut.KEY_UP : ut.KEY_DOWN] = 1;
    }
    if (!any && !Object.keys(held).some(function (k) { return held[k]; })) return;
    for (var k in held) if (held[k] && !want[k]) key(+k, false);
    if (want[ut.KEY_SHIFT]) key(ut.KEY_SHIFT, true); // Shift を先に押す
    for (var w in want) key(+w, true);
  }
  requestAnimationFrame(loop);
})();
