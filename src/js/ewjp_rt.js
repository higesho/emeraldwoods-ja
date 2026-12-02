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
