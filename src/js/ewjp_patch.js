// エメラルドウッズ 日本語化：renderer_bundle.js を日本語にする部品
// 位置ではなく「英文のテンプレート」と「検索式」で探すので、ゲームが更新されても
// 同じ英文が残っている所はそのまま日本語になる。
'use strict';

// 文字列の組み立て式（"a"+x+"b"、"a".concat(x,"b")、`a${x}b`）かどうか
function isStr(n) { return n && n.type === 'Literal' && typeof n.value === 'string'; }
function isConcat(n) {
  return n && n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && !n.callee.computed &&
    n.callee.property && n.callee.property.name === 'concat' && isStringy(n.callee.object);
}
function isStringy(n) {
  if (!n) return false;
  if (isStr(n) || n.type === 'TemplateLiteral') return true;
  if (n.type === 'BinaryExpression' && n.operator === '+') return isStringy(n.left) || isStringy(n.right);
  return isConcat(n);
}

// 組み立て式を部品に分ける。部品は {s:文字列} か {n:式のノード}
function flatten(n) {
  if (isStr(n)) return [{ s: n.value }];
  if (n.type === 'BinaryExpression' && n.operator === '+' && isStringy(n)) return flatten(n.left).concat(flatten(n.right));
  if (isConcat(n)) {
    let p = flatten(n.callee.object);
    for (const a of n.arguments) p = p.concat(isStringy(a) ? flatten(a) : [{ n: a }]);
    return p;
  }
  if (n.type === 'TemplateLiteral') {
    const p = [];
    n.quasis.forEach((q, i) => { p.push({ s: q.value.cooked }); if (n.expressions[i]) p.push({ n: n.expressions[i] }); });
    return p;
  }
  return [{ n }];
}

// 英文を差し替えてはいけない場所（比較・キー・添字など）
function badContext(n, parent) {
  if (!parent) return false;
  switch (parent.type) {
    case 'Property': return parent.key === n;
    case 'MemberExpression': return parent.property === n;
    case 'SwitchCase': return parent.test === n;
    case 'BinaryExpression': return /^(===|!==|==|!=|in|instanceof)$/.test(parent.operator);
    case 'ExpressionStatement': return !!parent.directive;
    case 'ImportDeclaration': case 'ExportAllDeclaration': case 'ExportNamedDeclaration': return true;
    case 'CallExpression':
      if (parent.callee.type === 'Identifier' && /^(require|i)$/.test(parent.callee.name)) return true;
      if (parent.callee.type === 'MemberExpression' && parent.callee.property &&
        /^(getItem|setItem|removeItem|querySelector|getElementById|createElement|addEventListener|removeEventListener|playSfx|playSfxWithVariation|reportAction|registerClass|register|setMode|indexOf|includes|startsWith|endsWith|split)$/.test(parent.callee.property.name)) return true;
      return false;
  }
  return false;
}

const PH = /\{(\d+)(?::(\w+))?\}/g;
function jsStr(s) { return JSON.stringify(s); }

// ja: { code: {英文テンプレート: 訳}, rx: [[検索式, 置き換え, 期待する回数], ...] }
function patchBundle(src, ja, acorn, walk) {
  const stats = { rxMiss: [], sites: 0, used: new Set(), count: {} };
  // 1. 検索式での置き換え（組み立てが複雑な所）
  for (const [re, rep, want] of ja.rx) {
    const r = new RegExp(re, 'g');
    let n = 0;
    src = src.replace(r, function () { n++; return rep.replace(/\$(\d)/g, (m, d) => arguments[+d]); });
    if (n === 0 || (want && n !== want)) stats.rxMiss.push(`${n}/${want || '?'} ${re.slice(0, 80)}`);
  }
  // 2. 英文テンプレートの置き換え
  const ast = acorn.parse(src, { ecmaVersion: 2022, sourceType: 'script', allowReturnOutsideFunction: true });
  const sites = [];
  walk.fullAncestor(ast, (n, st, ancestors) => {
    if (!(isStr(n) || n.type === 'TemplateLiteral' || (n.type === 'BinaryExpression' && n.operator === '+') || isConcat(n))) return;
    if (!isStringy(n)) return;
    const parent = ancestors[ancestors.length - 2];
    // いちばん外側の組み立て式だけ
    if (parent && parent.type === 'BinaryExpression' && parent.operator === '+' && isStringy(parent)) return;
    if (parent && parent.type === 'MemberExpression' && parent.object === n && parent.property && parent.property.name === 'concat' && isStringy(n)) return;
    if (parent && isConcat(parent) && parent.arguments.includes(n)) return;
    if (parent && parent.type === 'TemplateLiteral') return;
    if (badContext(n, parent)) return;
    const parts = flatten(n);
    const args = [];
    let tpl = '';
    for (const x of parts) {
      if (x.s !== undefined) tpl += x.s.replace(/[{}]/g, m => m + m);
      else { tpl += '{' + args.length + '}'; args.push(x.n); }
    }
    if (!Object.prototype.hasOwnProperty.call(ja.code, tpl)) return;
    sites.push({ start: n.start, end: n.end, tpl, args });
  });
  // 内側（短いもの）から作り、外側の引数に反映させる
  sites.sort((a, b) => (a.end - a.start) - (b.end - b.start));
  const done = [];
  function withInner(start, end) {
    const inner = done.filter(s => start <= s.start && s.end <= end).sort((a, b) => a.start - b.start);
    let out = '', pos = start;
    for (const s of inner) { if (s.start < pos) continue; out += src.slice(pos, s.start) + s.rep; pos = s.end; }
    return out + src.slice(pos, end);
  }
  for (const s of sites) {
    const ja1 = ja.code[s.tpl];
    const t = ja1.replace(/\{\{/g, '\x01').replace(/\}\}/g, '\x02');
    const pieces = [];
    let pos = 0, m;
    PH.lastIndex = 0;
    while ((m = PH.exec(t))) {
      const lit = t.slice(pos, m.index);
      if (lit) pieces.push(jsStr(lit.replace(/\x01/g, '{').replace(/\x02/g, '}')));
      const a = s.args[+m[1]];
      let e = '(' + withInner(a.start, a.end) + ')';
      if (m[2]) e = '__ewjp.' + m[2] + e;
      pieces.push(e);
      pos = PH.lastIndex;
    }
    const lit = t.slice(pos);
    if (lit) pieces.push(jsStr(lit.replace(/\x01/g, '{').replace(/\x02/g, '}')));
    let rep;
    if (!pieces.length) rep = '""';
    else if (pieces.length === 1 && pieces[0][0] === '"') rep = pieces[0];
    else { if (pieces[0][0] !== '"') pieces.unshift('""'); rep = '(' + pieces.join('+') + ')'; }
    s.rep = rep;
    done.push(s);
    stats.used.add(s.tpl);
    stats.count[s.tpl] = (stats.count[s.tpl] || 0) + 1;
  }
  // 外側から順に当てる
  const top = [];
  done.sort((a, b) => a.start - b.start || b.end - a.end);
  let last = -1;
  for (const s of done) { if (s.start >= last) { top.push(s); last = s.end; } }
  let out = '', p = 0;
  for (const s of top) { out += src.slice(p, s.start) + s.rep; p = s.end; }
  out += src.slice(p);
  stats.sites = done.length;
  return { src: out, stats };
}

// data/*.json：最後の2つのキー（例 "data.name"、"edible.verb"）ごとの 英文→訳
function patchData(obj, rules) {
  let n = 0;
  (function walkObj(o, path) {
    if (Array.isArray(o)) { o.forEach((v, i) => { if (typeof v === 'string') return; walkObj(v, path); }); return; }
    if (!o || typeof o !== 'object') return;
    for (const k of Object.keys(o)) {
      const v = o[k], p = path.concat(k);
      if (typeof v === 'string') {
        const key = p.slice(-2).join('.');
        const r = rules[key] || rules[k];
        if (r && Object.prototype.hasOwnProperty.call(r, v)) { o[k] = r[v]; n++; }
      } else walkObj(v, p);
    }
  })(obj, []);
  return n;
}

module.exports = { patchBundle, patchData };
