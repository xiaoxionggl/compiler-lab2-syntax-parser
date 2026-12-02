/* =====================================================================
 * core.js —— 语法分析器核心算法（与界面完全解耦，可在浏览器与 Node 中运行）
 *   1. 文法读入与符号切分        parseGrammar / grammarToText
 *   2. 文法变换                  eliminateLeftRecursion / leftFactor
 *   3. LL(1)：FIRST / FOLLOW / SELECT / 判定 / 预测分析表 / 表驱动分析
 *   4. LR   ：拓广文法 / 项目集规范族(DFA) / LR(0)、SLR(1) 分析表 / LR 驱动程序
 * ===================================================================== */
(function (root) {
  'use strict';
  const EPS = 'ε';
  const END = '#';

  /* ------------------------------------------------------------------
   * 一、文法读入
   *   数据结构：Grammar = { start, nts:[VN], ts:[VT], prods:[{id,left,right:[symbols]}] }
   *   right 为空数组表示 ε 产生式
   * ------------------------------------------------------------------ */
  const norm = s => s.replace(/[’‘′`]/g, "'").replace(/→/g, '->');
  const isEpsTok = t => ['ε', '@', 'epsilon', 'eps', 'ϵ'].includes(t);

  // 产生式右部切分：有空格则按空格切分；否则按“最长匹配已知非终结符 + 单字符”切分
  function tokenizeBody(body, lefts) {
    body = body.trim();
    if (!body || isEpsTok(body)) return [];
    if (/\s/.test(body)) return body.split(/\s+/).filter(t => t && !isEpsTok(t));
    const sorted = [...lefts].sort((a, b) => b.length - a.length);
    const out = [];
    let i = 0;
    while (i < body.length) {
      const m = sorted.find(L => body.startsWith(L, i) && body[i + L.length] !== "'");
      if (m) { out.push(m); i += m.length; continue; }
      let c = body[i++];
      while (body[i] === "'") c += body[i++];
      if (c === 'ε' || c === 'ϵ') continue;
      out.push(c);
    }
    return out;
  }

  function parseGrammar(text) {
    const lines = norm(text).split(/\r?\n/)
      .map(s => s.trim().replace(/^G\s*\[\s*[^\]]*\]\s*[:：]?\s*/, ''))
      .filter(s => s && !s.startsWith('//'));
    if (!lines.length) throw new Error('文法为空，请输入产生式');
    // 支持一行写多条带编号的产生式，如 “(1)S->aAcBe (2)A->b”
    const pieces = [];
    for (const line of lines) {
      const parts = line.split(/\s*[（(]\s*\d+\s*[)）]\s*/).filter(s => s.trim());
      pieces.push(...parts);
    }
    const raw = [];
    pieces.forEach((line, k) => {
      const m = line.match(/^(.+?)(->|::=|=>)(.*)$/);
      if (!m) throw new Error(`无法识别的产生式（缺少 "->"）：${line}`);
      const left = m[1].trim().replace(/\s+/g, '');
      if (!left) throw new Error(`产生式左部为空：${line}`);
      raw.push([left, m[3]]);
    });
    const lefts = [...new Set(raw.map(r => r[0]))];
    const rules = new Map(lefts.map(A => [A, []]));
    for (const [L, rhs] of raw)
      for (const alt of rhs.split('|')) rules.get(L).push(tokenizeBody(alt, lefts));
    return buildGrammar(lefts[0], lefts, rules);
  }

  // 由 有序非终结符表 + 规则表 生成规范的 Grammar 对象（去重、编号、求 VT）
  function buildGrammar(start, order, rules) {
    const prods = [];
    const seen = new Set();
    for (const A of order) {
      for (const body of rules.get(A) || []) {
        const key = A + '\u0000' + body.join('\u0001');
        if (seen.has(key)) continue;
        seen.add(key);
        prods.push({ id: prods.length, left: A, right: body.slice() });
      }
    }
    const nts = order.filter(A => prods.some(p => p.left === A));
    const ts = [];
    prods.forEach(p => p.right.forEach(s => { if (!nts.includes(s) && !ts.includes(s)) ts.push(s); }));
    const undefinedNts = []; // 形如 X' 但未定义的符号，提示用户
    return { start, nts, ts, prods, warnings: undefinedNts };
  }

  const isNT = (g, s) => g.nts.includes(s);
  const sepOf = g => (g.ts.some(t => t.length > 1) ? ' ' : '');
  const joinSyms = (g, arr) => (arr.length ? arr.join(sepOf(g)) : EPS);
  const prodText = (g, p, arrow = '→') => `${p.left}${arrow}${joinSyms(g, p.right)}`;

  function grammarToText(g) {
    return g.nts.map(A => `${A}->` + g.prods.filter(p => p.left === A).map(p => joinSyms(g, p.right)).join('|')).join('\n');
  }

  function sortSyms(g, arr) {
    const rank = s => (s === EPS ? 1e6 : s === END ? 1e5 : g.ts.indexOf(s) >= 0 ? g.ts.indexOf(s) : 5e4);
    return [...arr].sort((a, b) => rank(a) - rank(b));
  }

  function rulesOf(g) {
    const m = new Map(g.nts.map(A => [A, []]));
    g.prods.forEach(p => m.get(p.left).push(p.right.slice()));
    return m;
  }

  /* ------------------------------------------------------------------
   * 二、文法变换：消除左递归（含间接）与提取左公因子
   * ------------------------------------------------------------------ */
  function detectLeftRecursion(g) {
    const nullable = computeFirst(g).first;
    // 边 A -> X：A 的某候选式中 X 前面的符号全部可空
    const edges = new Map(g.nts.map(A => [A, new Set()]));
    for (const p of g.prods) {
      for (const X of p.right) {
        if (!isNT(g, X)) break;
        edges.get(p.left).add(X);
        if (!nullable[X].has(EPS)) break;
      }
    }
    const res = { direct: [], indirect: [] };
    for (const A of g.nts) {
      if (g.prods.some(p => p.left === A && p.right[0] === A)) { res.direct.push(A); continue; }
      const seen = new Set(); const stack = [...edges.get(A)];
      while (stack.length) {
        const X = stack.pop();
        if (X === A) { res.indirect.push(A); break; }
        if (seen.has(X)) continue; seen.add(X);
        edges.get(X) && stack.push(...edges.get(X));
      }
    }
    return res;
  }

  function freshNameFactory(g) {
    const used = new Set([...g.nts, ...g.ts]);
    return A => { let n = A + "'"; while (used.has(n)) n += "'"; used.add(n); return n; };
  }

  function eliminateLeftRecursion(g) {
    const log = [];
    const lr = detectLeftRecursion(g);
    const involved = new Set([...lr.direct, ...lr.indirect]);
    if (!involved.size) return { g, log };
    const rules = rulesOf(g);
    const fresh = freshNameFactory(g);
    const order = [...g.nts];
    const newOrder = [];
    for (let i = 0; i < order.length; i++) {
      const Ai = order[i];
      if (involved.has(Ai)) {
        for (let j = 0; j < i; j++) {
          const Aj = order[j];
          if (!involved.has(Aj)) continue;
          const res = [];
          let changed = false;
          for (const body of rules.get(Ai)) {
            if (body[0] === Aj) { changed = true; for (const d of rules.get(Aj)) res.push([...d, ...body.slice(1)]); }
            else res.push(body);
          }
          if (changed) { rules.set(Ai, res); log.push(`将 ${Aj} 的候选式代入 ${Ai} 中以 ${Aj} 开头的候选式（处理间接左递归）`); }
        }
      }
      const bodies = rules.get(Ai);
      const alpha = bodies.filter(b => b[0] === Ai).map(b => b.slice(1)).filter(a => a.length);
      const beta = bodies.filter(b => b[0] !== Ai);
      newOrder.push(Ai);
      if (alpha.length) {
        const N = fresh(Ai);
        rules.set(Ai, beta.map(b => [...b, N]));
        rules.set(N, [...alpha.map(a => [...a, N]), []]);
        newOrder.push(N);
        log.push(`消除 ${Ai} 的直接左递归：${Ai}→β${N}，${N}→α${N}|ε（新增 ${N}）`);
      }
    }
    // 删除不可达的非终结符
    const reach = new Set([g.start]); const st = [g.start];
    while (st.length) {
      const A = st.pop();
      for (const b of rules.get(A) || []) for (const X of b) if (rules.has(X) && !reach.has(X)) { reach.add(X); st.push(X); }
    }
    const fin = newOrder.filter(A => reach.has(A));
    newOrder.filter(A => !reach.has(A)).forEach(A => log.push(`删除不可达的非终结符 ${A}`));
    return { g: buildGrammar(g.start, fin, rules), log };
  }

  function leftFactor(g) {
    const log = [];
    const rules = rulesOf(g);
    const order = [...g.nts];
    const fresh = freshNameFactory(g);
    let changed = true, guard = 0;
    while (changed && guard++ < 100) {
      changed = false;
      for (let idx = 0; idx < order.length && !changed; idx++) {
        const A = order[idx];
        const bodies = rules.get(A);
        const groups = new Map();
        bodies.forEach(b => { if (b.length) { if (!groups.has(b[0])) groups.set(b[0], []); groups.get(b[0]).push(b); } });
        for (const [, grp] of groups) {
          if (grp.length < 2) continue;
          let k = 0;
          while (grp.every(b => b.length > k && b[k] === grp[0][k])) k++;
          const prefix = grp[0].slice(0, k);
          const N = fresh(A);
          rules.set(A, [...bodies.filter(b => !grp.includes(b)), [...prefix, N]]);
          const rest = [];
          grp.forEach(b => { const r = b.slice(k); if (!rest.some(x => x.join('\u0001') === r.join('\u0001'))) rest.push(r); });
          rules.set(N, rest);
          order.splice(idx + 1, 0, N);
          log.push(`提取 ${A} 的左公因子 ${joinSyms(g, prefix)}，新增 ${N}`);
          changed = true;
          break;
        }
      }
    }
    return { g: buildGrammar(g.start, order, rules), log };
  }

  function transformForLL1(g) {
    const a = eliminateLeftRecursion(g);
    const b = leftFactor(a.g);
    return { g: b.g, log: [...a.log, ...b.log] };
  }

  /* ------------------------------------------------------------------
   * 三、LL(1) 分析
   * ------------------------------------------------------------------ */
  // 求符号串 α 的 FIRST(α)
  function firstOfSeq(g, seq, F) {
    const res = new Set();
    for (const X of seq) {
      if (!isNT(g, X)) { res.add(X); return res; }
      F[X].forEach(x => x !== EPS && res.add(x));
      if (!F[X].has(EPS)) return res;
    }
    res.add(EPS);
    return res;
  }

  const snap = (g, S) => Object.fromEntries(g.nts.map(A => [A, sortSyms(g, S[A])]));

  // FIRST 集：不动点迭代，记录每一轮的结果与新增元素
  function computeFirst(g) {
    const F = Object.fromEntries(g.nts.map(A => [A, new Set()]));
    const rounds = [];
    let changed = true;
    while (changed) {
      changed = false;
      const added = Object.fromEntries(g.nts.map(A => [A, []]));
      for (const p of g.prods) {
        for (const x of firstOfSeq(g, p.right, F)) {
          if (!F[p.left].has(x)) { F[p.left].add(x); added[p.left].push(x); changed = true; }
        }
      }
      rounds.push({ sets: snap(g, F), added });
      if (rounds.length > 200) break;
    }
    return { first: F, rounds };
  }

  // FOLLOW 集：① # ∈ FOLLOW(S)  ② A→αBβ：FIRST(β)-{ε} ⊆ FOLLOW(B)  ③ β⇒*ε：FOLLOW(A) ⊆ FOLLOW(B)
  function computeFollow(g, F) {
    const Fo = Object.fromEntries(g.nts.map(A => [A, new Set()]));
    Fo[g.start].add(END);
    const rounds = [{ sets: snap(g, Fo), added: Object.fromEntries(g.nts.map(A => [A, A === g.start ? [END] : []])), init: true }];
    let changed = true;
    while (changed) {
      changed = false;
      const added = Object.fromEntries(g.nts.map(A => [A, []]));
      for (const p of g.prods) {
        p.right.forEach((B, i) => {
          if (!isNT(g, B)) return;
          const fb = firstOfSeq(g, p.right.slice(i + 1), F);
          const add = x => { if (!Fo[B].has(x)) { Fo[B].add(x); added[B].push(x); changed = true; } };
          fb.forEach(x => x !== EPS && add(x));
          if (fb.has(EPS)) [...Fo[p.left]].forEach(add);
        });
      }
      rounds.push({ sets: snap(g, Fo), added });
      if (rounds.length > 200) break;
    }
    return { follow: Fo, rounds };
  }

  function analyzeLL1(g) {
    const { first, rounds: firstRounds } = computeFirst(g);
    const { follow, rounds: followRounds } = computeFollow(g, first);
    // SELECT(A→α) = FIRST(α)            若 α 不能推出 ε
    //             = FIRST(α)-{ε} ∪ FOLLOW(A)  若 α ⇒* ε
    const select = g.prods.map(p => {
      const fa = firstOfSeq(g, p.right, first);
      const nullable = fa.has(EPS);
      const s = new Set([...fa].filter(x => x !== EPS));
      if (nullable) follow[p.left].forEach(x => s.add(x));
      return { pid: p.id, firstAlpha: sortSyms(g, fa), nullable, set: sortSyms(g, s) };
    });
    // 判定：同一非终结符的任意两个候选式 SELECT 集两两不相交
    const checks = [];
    for (const A of g.nts) {
      const ps = g.prods.filter(p => p.left === A);
      for (let i = 0; i < ps.length; i++)
        for (let j = i + 1; j < ps.length; j++) {
          const a = select[ps[i].id].set, b = select[ps[j].id].set;
          const common = a.filter(x => b.includes(x));
          checks.push({ nt: A, p1: ps[i].id, p2: ps[j].id, common });
        }
    }
    const conflicts = checks.filter(c => c.common.length);
    // 预测分析表 M[A, a]
    const cols = [...g.ts, END];
    const table = Object.fromEntries(g.nts.map(A => [A, Object.fromEntries(cols.map(a => [a, []]))]));
    g.prods.forEach(p => select[p.id].set.forEach(a => table[p.left][a].push(p.id)));
    const leftRec = detectLeftRecursion(g);
    return {
      first, follow, firstRounds, followRounds, select, checks, conflicts,
      isLL1: conflicts.length === 0, table, cols, leftRec,
      firstSets: snap(g, first), followSets: snap(g, follow)
    };
  }

  // 输入串切分：按已知终结符最长匹配，自动补 #
  function tokenizeSentence(g, s) {
    s = s.trim();
    let toks;
    if (/\s/.test(s)) toks = s.split(/\s+/).filter(Boolean);
    else {
      const ts = [...g.ts, END].sort((a, b) => b.length - a.length);
      toks = [];
      let i = 0;
      while (i < s.length) {
        const m = ts.find(t => s.startsWith(t, i));
        if (m) { toks.push(m); i += m.length; } else { toks.push(s[i]); i++; }
      }
    }
    if (toks[toks.length - 1] !== END) toks.push(END);
    return toks;
  }

  // 表驱动的预测分析，同时自顶向下构造语法树
  function parseLL1(g, res, tokens) {
    const nodes = [];
    const mk = (sym, parent, born) => {
      const n = { id: nodes.length, sym, parent, children: [], born, matched: Infinity, isNT: isNT(g, sym), isEps: sym === EPS };
      nodes.push(n);
      if (parent != null) nodes[parent].children.push(n.id);
      return n.id;
    };
    const rootId = mk(g.start, null, -1);
    const stack = [{ sym: END, node: null }, { sym: g.start, node: rootId }];
    let ip = 0;
    const steps = [];
    let status = 'running';
    for (let k = 0; k < 2000 && status === 'running'; k++) {
      const top = stack[stack.length - 1];
      const X = top.sym, a = tokens[ip];
      const step = { k, stack: stack.map(e => e.sym), input: tokens.slice(ip), ip, X, a, focus: top.node };
      if (X === END && a === END) {
        Object.assign(step, { type: 'accept', text: '栈顶与当前输入均为 #，分析成功！', lines: [2] });
        status = 'accept';
      } else if (!isNT(g, X)) {
        if (X === a) {
          stack.pop(); ip++;
          if (top.node != null) nodes[top.node].matched = k;
          Object.assign(step, { type: 'match', text: `栈顶终结符 “${X}” 与输入符号匹配，弹栈并读入下一个符号`, lines: [3, 4] });
        } else {
          Object.assign(step, { type: 'error', text: `栈顶终结符 “${X}” 与输入符号 “${a}” 不匹配，出错！`, lines: [3, 5] });
          status = 'error';
        }
      } else {
        const ent = (res.table[X] && res.table[X][a]) || [];
        if (!ent.length) {
          Object.assign(step, { type: 'error', text: `M[${X}, ${a}] 为空（出错）：输入符号 “${a}” 不在 ${X} 任何候选式的 SELECT 集中`, lines: [6, 8], cell: [X, a] });
          status = 'error';
        } else {
          const p = g.prods[ent[0]];
          stack.pop();
          const kids = p.right.length ? p.right.map(s => mk(s, top.node, k)) : [mk(EPS, top.node, k)];
          if (p.right.length) for (let i = p.right.length - 1; i >= 0; i--) stack.push({ sym: p.right[i], node: kids[i] });
          Object.assign(step, {
            type: 'expand', pid: p.id, cell: [X, a],
            text: p.right.length ? `查表 M[${X}, ${a}] = ${prodText(g, p)}，弹出 ${X}，将 ${joinSyms(g, [...p.right].reverse())} 逆序压栈` : `查表 M[${X}, ${a}] = ${prodText(g, p)}，弹出 ${X}（ε 不入栈）`,
            lines: [6, 7]
          });
        }
      }
      steps.push(step);
    }
    return { steps, nodes, rootId, status, tokens };
  }

  /* ------------------------------------------------------------------
   * 四、LR 分析
   * ------------------------------------------------------------------ */
  function buildLR(g, mode = 'auto') {
    let aug = g.start + "'";
    while (g.nts.includes(aug) || g.ts.includes(aug)) aug += "'";
    const prods = [{ id: 0, left: aug, right: [g.start] }, ...g.prods.map((p, i) => ({ id: i + 1, left: p.left, right: p.right }))];
    const nts = [aug, ...g.nts];
    const isN = s => nts.includes(s);
    const key = it => it.p + '.' + it.d;

    // CLOSURE(I)：若 A→α·Bβ ∈ I，则把所有 B→·γ 加入 I
    function closure(items) {
      const res = items.slice();
      const seen = new Set(res.map(key));
      for (let i = 0; i < res.length; i++) {
        const p = prods[res[i].p];
        const B = p.right[res[i].d];
        if (B !== undefined && isN(B)) {
          prods.forEach(q => {
            if (q.left === B) {
              const it = { p: q.id, d: 0 };
              if (!seen.has(key(it))) { seen.add(key(it)); res.push(it); }
            }
          });
        }
      }
      return res;
    }
    // GO(I, X) = CLOSURE({ A→αX·β | A→α·Xβ ∈ I })
    const goKernel = (I, X) => I.filter(it => prods[it.p].right[it.d] === X).map(it => ({ p: it.p, d: it.d + 1 }));
    const sig = items => items.map(key).sort().join(',');

    const states = [];
    const trans = [];
    const index = new Map();
    const add = kernel => {
      const s = sig(kernel);
      if (index.has(s)) return index.get(s);
      const id = states.length;
      states.push({ id, kernel, items: closure(kernel) });
      index.set(s, id);
      return id;
    };
    add([{ p: 0, d: 0 }]);
    for (let i = 0; i < states.length; i++) {
      const I = states[i].items;
      const syms = [];
      I.forEach(it => { const X = prods[it.p].right[it.d]; if (X !== undefined && !syms.includes(X)) syms.push(X); });
      for (const X of syms) trans.push({ from: i, sym: X, to: add(goKernel(I, X)) });
    }

    const { first } = computeFirst(g);
    const { follow } = computeFollow(g, first);
    const followOf = A => (A === aug ? new Set([END]) : follow[A]);
    const terms = [...g.ts, END];

    function makeTable(m) {
      const action = states.map(() => Object.fromEntries(terms.map(a => [a, []])));
      const go = states.map(() => ({}));
      const pushU = (cell, e) => { if (!cell.some(x => x.type === e.type && x.v === e.v)) cell.push(e); };
      trans.forEach(t => {
        if (isN(t.sym)) go[t.from][t.sym] = t.to;
        else pushU(action[t.from][t.sym], { type: 's', v: t.to });
      });
      states.forEach(S => S.items.forEach(it => {
        const p = prods[it.p];
        if (it.d < p.right.length) return;
        if (p.id === 0) { pushU(action[S.id][END], { type: 'acc', v: 0 }); return; }
        const la = m === 'LR0' ? terms : [...followOf(p.left)];
        la.forEach(a => pushU(action[S.id][a], { type: 'r', v: p.id }));
      }));
      const conflicts = [];
      action.forEach((row, i) => terms.forEach(a => {
        if (row[a].length > 1) {
          const kinds = row[a].map(e => e.type);
          conflicts.push({ state: i, sym: a, entries: row[a], kind: kinds.includes('s') ? '移进-归约冲突' : '归约-归约冲突' });
        }
      }));
      return { action, go, conflicts };
    }
    const lr0 = makeTable('LR0');
    let used = mode === 'auto' ? (lr0.conflicts.length ? 'SLR1' : 'LR0') : mode;
    const tbl = used === 'LR0' ? lr0 : makeTable('SLR1');
    return {
      aug, prods, nts, terms, states, trans, mode: used, requested: mode,
      action: tbl.action, go: tbl.go, conflicts: tbl.conflicts, lr0Conflicts: lr0.conflicts,
      follow: Object.fromEntries(g.nts.map(A => [A, sortSyms(g, follow[A])])), ok: tbl.conflicts.length === 0
    };
  }

  const itemText = (g, lr, it) => {
    const p = lr.prods[it.p];
    const r = p.right.slice();
    r.splice(it.d, 0, '·');
    return `${p.left}→${r.join(sepOf(g))}`;
  };
  const actText = e => (e.type === 's' ? 's' + e.v : e.type === 'r' ? 'r' + e.v : 'acc');

  // LR 总控程序（按实验指导书中的算法），同时自底向上构造语法树
  function parseLR(g, lr, tokens) {
    const nodes = [];
    const mk = (sym, born, children = []) => {
      const n = { id: nodes.length, sym, parent: null, children, born, matched: Infinity, isNT: lr.nts.includes(sym), isEps: sym === EPS };
      nodes.push(n);
      children.forEach(c => (nodes[c].parent = n.id));
      return n.id;
    };
    const states = [0], syms = [END], nstack = [null];
    let ip = 0, status = 'running', rootId = null;
    const steps = [];
    for (let k = 0; k < 2000 && status === 'running'; k++) {
      const S = states[states.length - 1], a = tokens[ip];
      const step = { k, states: states.slice(), syms: syms.slice(), input: tokens.slice(ip), ip, S, a, cell: [S, a] };
      const ent = (lr.action[S] && lr.action[S][a]) || [];
      if (!ent.length) {
        Object.assign(step, { type: 'error', text: `ACTION[${S}, ${a}] 为空，出错！`, lines: [1, 8] });
        status = 'error';
      } else {
        const e = ent[0];
        if (e.type === 's') {
          states.push(e.v); syms.push(a); nstack.push(mk(a, k)); ip++;
          Object.assign(step, { type: 'shift', act: 's' + e.v, text: `ACTION[${S}, ${a}] = s${e.v}：状态 ${e.v} 和符号 “${a}” 进栈，ip 前进`, lines: [1, 2, 3], to: e.v });
        } else if (e.type === 'r') {
          const p = lr.prods[e.v];
          const n = p.right.length;
          const kids = n ? nstack.slice(-n) : [mk(EPS, k)];
          states.splice(states.length - n, n); syms.splice(syms.length - n, n); nstack.splice(nstack.length - n, n);
          const S2 = states[states.length - 1];
          const G = lr.go[S2][p.left];
          const nid = mk(p.left, k, kids);
          if (G === undefined) {
            Object.assign(step, { type: 'error', text: `GOTO[${S2}, ${p.left}] 为空，出错！`, lines: [4, 5, 6, 8] });
            status = 'error';
          } else {
            states.push(G); syms.push(p.left); nstack.push(nid);
            Object.assign(step, {
              type: 'reduce', act: 'r' + e.v, pid: e.v, gotoCell: [S2, p.left], to: G, popN: n,
              text: `ACTION[${S}, ${a}] = r${e.v}：用 (${e.v}) ${prodText(g, p)} 归约，弹出 ${n} 项；栈顶状态 ${S2}，GOTO[${S2}, ${p.left}] = ${G}，${G} 和 ${p.left} 进栈`,
              lines: [1, 4, 5, 6]
            });
          }
        } else {
          rootId = nstack[nstack.length - 1];
          Object.assign(step, { type: 'accept', act: 'acc', text: `ACTION[${S}, ${a}] = acc，分析成功！`, lines: [1, 7] });
          status = 'accept';
        }
      }
      steps.push(step);
    }
    return { steps, nodes, rootId, status, tokens };
  }

  const API = {
    EPS, END, parseGrammar, buildGrammar, grammarToText, joinSyms, prodText, sortSyms, isNT,
    detectLeftRecursion, eliminateLeftRecursion, leftFactor, transformForLL1,
    computeFirst, computeFollow, firstOfSeq, analyzeLL1, tokenizeSentence, parseLL1,
    buildLR, itemText, actText, parseLR
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.Core = API;
})(typeof window !== 'undefined' ? window : globalThis);
