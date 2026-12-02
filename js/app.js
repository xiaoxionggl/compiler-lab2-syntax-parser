/* =====================================================================
 * app.js —— 页面逻辑：把 core.js 的计算结果组织成“分步骤”的演示界面
 * ===================================================================== */
(function () {
  'use strict';
  const { esc, chip, chips, renderTree, renderDFA, Player } = Viz;
  const C = Core;
  const $ = s => document.querySelector(s);

  /* ---------------- 预置测试数据 ---------------- */
  const LL_PRESETS = [
    { name: '测试数据1：表达式文法（已消除左递归）', g: "E->TE'\nE'->+TE'|ε\nT->FT'\nT'->*FT'|ε\nF->(E)|i", s: 'i*i+i#' },
    { name: '含左递归的表达式文法（可一键变换）', g: 'E->E+T|T\nT->T*F|F\nF->(E)|i', s: 'i+i*i#' },
    { name: '含 ε 候选式的 LL(1) 文法', g: 'S->AaS|BbS|d\nA->a\nB->ε|c', s: 'aabbd#' },
    { name: '需提取左公因子的文法', g: 'S->aSb|aSc|d', s: 'adb#' },
    { name: '非 LL(1) 文法（if-then-else 二义性）', g: 'S->iEtS|iEtSeS|a\nE->b', s: 'ibtaea#' },
    { name: '出错句子演示', g: "E->TE'\nE'->+TE'|ε\nT->FT'\nT'->*FT'|ε\nF->(E)|i", s: 'i*+i#' }
  ];
  const LR_PRESETS = [
    { name: '测试数据3：G[S]  S→aAcBe（LR(0)）', g: 'S->aAcBe\nA->b\nA->Ab\nB->d', s: 'abbcde#' },
    { name: '表达式文法（需 SLR(1)）', g: 'E->E+T|T\nT->T*F|F\nF->(E)|i', s: 'i*i+i#' },
    { name: 'S→BB, B→aB|b（LR(0)）', g: 'S->BB\nB->aB|b', s: 'abab#' },
    { name: '出错句子演示', g: 'S->aAcBe\nA->b\nA->Ab\nB->d', s: 'abcbde#' }
  ];

  const LL_CODE = [
    '<span class="kw">push</span>(#), <span class="kw">push</span>(S)；ip 指向 w 的第一个符号',
    '<span class="kw">repeat</span>  X := 栈顶符号；a := ip 所指符号',
    '  <span class="kw">if</span> X = a = # <span class="kw">then</span> 分析成功 (accept)',
    '  <span class="kw">else if</span> X ∈ VT <span class="kw">then</span>',
    '      <span class="kw">if</span> X = a <span class="kw">then</span> pop(X)；ip 前进   // 匹配',
    '      <span class="kw">else</span> error',
    '  <span class="kw">else if</span> M[X,a] = X→Y1Y2…Yk <span class="kw">then</span>',
    '      pop(X)；<span class="kw">push</span>(Yk…Y2Y1)；建立 X 的子结点',
    '  <span class="kw">else</span> error  // M[X,a] 为空',
    '<span class="kw">until</span> accept 或 error'
  ];
  const LR_CODE = [
    '置 ip 指向输入串 w 的第一个符号',
    '<span class="kw">repeat</span> 令 S 为栈顶状态，a 是 ip 指向的符号',
    '  <span class="kw">if</span> ACTION[S,a] = sj <span class="kw">then</span>',
    '      PUSH j, a (进栈)；ip 前进',
    '  <span class="kw">else if</span> ACTION[S,a] = rj (第 j 条产生式 A→β) <span class="kw">then</span>',
    '      POP |β| 项；令当前栈顶状态为 S\'',
    '      PUSH GOTO[S\',A] 和 A (进栈)',
    '  <span class="kw">else if</span> ACTION[S,a] = acc <span class="kw">then return</span> 成功',
    '  <span class="kw">else</span> error',
    '<span class="kw">until</span> 成功 / error'
  ];

  /* ---------------- 公共小工具 ---------------- */
  const section = (id, n, title, sub, body, delay, right = '') => `
    <div class="card sec" id="${id}" style="animation-delay:${delay}s">
      <div class="sec-h"><div class="badge">${n}</div><div><h2>${title}</h2><div class="sub">${sub}</div></div><div class="right">${right}</div></div>
      ${body}
    </div>`;
  const codeBlock = (lines, id) => `<div class="code" id="${id}">${lines.map((l, i) => `<span class="ln" data-l="${i}">${l}</span>`).join('')}</div>`;
  const hlCode = (id, lines) => document.querySelectorAll(`#${id} .ln`).forEach(el => el.classList.toggle('hl', lines.includes(+el.dataset.l)));
  const tagOf = { expand: '推导', match: '匹配', accept: '接受', error: '出错', shift: '移进', reduce: '归约' };

  function pipeline(el, items, states) {
    el.innerHTML = `<div class="pl-title">分析流程</div>` + items.map((t, i) =>
      `<div class="pl-item ${states[i] || ''}" data-target="${t[1]}"><span class="n">${states[i] === 'done' ? '✓' : states[i] === 'fail' ? '✕' : i + 1}</span>${t[0]}</div>`).join('');
    el.querySelectorAll('.pl-item').forEach(d => d.onclick = () => { const t = document.getElementById(d.dataset.target); t && t.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  }
  function scrollRow(wrap, row) {
    if (!row) return;
    const top = row.offsetTop - wrap.clientHeight / 2 + row.clientHeight;
    wrap.scrollTo({ top, behavior: 'smooth' });
  }
  function setMsg(el, html) { el.innerHTML = html; }

  /* =====================================================================
   * LL(1)
   * ===================================================================== */
  const LL_PIPE = [['文法解析', 'll-s1'], ['求 FIRST 集', 'll-s2'], ['求 FOLLOW 集', 'll-s3'], ['求 SELECT 集', 'll-s4'], ['LL(1) 判定', 'll-s5'], ['构造预测分析表', 'll-s6'], ['预测分析 & 语法树', 'll-s7']];
  let llPlayer = null;

  function setsTable(g, sets, title) {
    return `<div class="tbl-wrap"><table class="tbl"><tr><th>非终结符</th><th class="l">${title}</th></tr>${g.nts.map(A =>
      `<tr><td class="rowh">${esc(A)}</td><td class="l">${chips(sets[A], g.nts)}</td></tr>`).join('')}</table></div>`;
  }
  function roundsTable(g, rounds, isFollow) {
    const head = rounds.map((r, i) => `<th>${r.init ? '初始化' : `第 ${isFollow ? i : i + 1} 轮`}</th>`).join('');
    const body = g.nts.map(A => `<tr><td class="rowh">${esc(A)}</td>${rounds.map(r => `<td class="l">${chips(r.sets[A], g.nts, r.added[A])}</td>`).join('')}</tr>`).join('');
    const last = rounds[rounds.length - 1];
    const stable = g.nts.every(A => !last.added[A].length);
    return `<div class="tbl-wrap"><table class="tbl"><tr><th>非终结符</th>${head}</tr>${body}</table></div>
      <div class="legend"><span><i style="background:transparent;box-shadow:0 0 0 2px #fbbf24"></i>本轮新加入的元素</span>${stable ? `<span>最后一轮没有任何集合发生变化 ⇒ 达到不动点，算法收敛</span>` : ''}</div>`;
  }
  function toggler(id, a, b) {
    return `<button class="toggle active" data-tg="${id}" data-v="0">最终结果</button><button class="toggle" data-tg="${id}" data-v="1">迭代过程</button>`;
  }
  function bindTogglers(root) {
    root.querySelectorAll('.toggle[data-tg]').forEach(btn => btn.onclick = () => {
      const id = btn.dataset.tg;
      root.querySelectorAll(`.toggle[data-tg="${id}"]`).forEach(b => b.classList.toggle('active', b === btn));
      root.querySelectorAll(`[data-pane="${id}"]`).forEach(p => p.style.display = p.dataset.v === btn.dataset.v ? '' : 'none');
    });
  }

  function llTableHTML(g, res, idp) {
    return `<div class="tbl-wrap"><table class="tbl" id="${idp}"><tr><th>M[A,a]</th>${res.cols.map(a => `<th>${esc(a)}</th>`).join('')}</tr>${g.nts.map(A =>
      `<tr><td class="rowh">${esc(A)}</td>${res.cols.map(a => {
        const e = res.table[A][a];
        const txt = e.map(pid => esc(C.prodText(g, g.prods[pid]))).join('<br>');
        return `<td class="mono ${e.length > 1 ? 'conflict' : ''} ${e.length ? '' : 'empty-cell'}" data-a="${esc(A)}" data-t="${esc(a)}">${e.length ? txt : '·'}</td>`;
      }).join('')}</tr>`).join('')}</table></div>`;
  }

  function runLL() {
    const msg = $('#ll-msg');
    const content = $('#ll-content');
    if (llPlayer) llPlayer.destroy();
    llPlayer = null;
    let g;
    try { g = C.parseGrammar($('#ll-grammar').value); }
    catch (e) { setMsg(msg, `<span class="err">✕ ${esc(e.message)}</span>`); return; }
    const res = C.analyzeLL1(g);
    const lr = res.leftRec;
    let d = 0;
    const nx = () => (d += 0.08);

    // ① 文法解析
    let s1 = `<div class="grid2"><div>
        <div class="kv"><span class="k">开始符号</span>${chip(g.start, g.nts)}</div>
        <div class="kv"><span class="k">非终结符 VN</span>${chips(g.nts, g.nts)}</div>
        <div class="kv"><span class="k">终结符 VT</span>${chips(g.ts, g.nts)}</div>
        <div class="kv"><span class="k">产生式数目</span><span>${g.prods.length} 条（已按候选式拆分并编号）</span></div>
      </div><div class="prods">${g.prods.map(p => `<div class="prod"><span class="no">(${p.id + 1})</span>${esc(C.prodText(g, p))}</div>`).join('')}</div></div>`;
    if (lr.direct.length || lr.indirect.length)
      s1 += `<div class="warn">⚠ 检测到左递归：${lr.direct.length ? `直接左递归 ${lr.direct.map(esc).join('、')}` : ''} ${lr.indirect.length ? `间接左递归 ${lr.indirect.map(esc).join('、')}` : ''}。左递归文法一定不是 LL(1) 文法，可点击左侧 “消除左递归 / 提取左因子” 自动变换。</div>`;

    // ② FIRST
    const s2 = `<div class="explain">
        <b>算法思想（不动点迭代）：</b>对每条产生式 X→Y<sub>1</sub>Y<sub>2</sub>…Y<sub>k</sub>：若 Y<sub>1</sub> 为终结符 a，则 a∈FIRST(X)；若 Y<sub>1</sub> 为非终结符，把 FIRST(Y<sub>1</sub>)−{ε} 加入 FIRST(X)，
        若 Y<sub>1</sub>⇒*ε 则继续考察 Y<sub>2</sub>…；若 Y<sub>1</sub>…Y<sub>k</sub> 都能推出 ε，则 ε∈FIRST(X)。反复扫描所有产生式，直到某一轮所有集合都不再增大。共迭代 <b>${res.firstRounds.length}</b> 轮。</div>
      <div data-pane="first" data-v="0">${setsTable(g, res.firstSets, 'FIRST 集')}</div>
      <div data-pane="first" data-v="1" style="display:none">${roundsTable(g, res.firstRounds, false)}</div>`;

    // ③ FOLLOW
    const s3 = `<div class="explain">
        <b>规则：</b>① 把 # 加入 FOLLOW(${esc(g.start)})；② 若有 A→αBβ，则把 FIRST(β)−{ε} 加入 FOLLOW(B)；③ 若有 A→αB 或 A→αBβ 且 β⇒*ε，则把 FOLLOW(A) 加入 FOLLOW(B)。
        反复应用②③直至所有 FOLLOW 集不再增大。共迭代 <b>${res.followRounds.length - 1}</b> 轮。</div>
      <div data-pane="follow" data-v="0">${setsTable(g, res.followSets, 'FOLLOW 集')}</div>
      <div data-pane="follow" data-v="1" style="display:none">${roundsTable(g, res.followRounds, true)}</div>`;

    // ④ SELECT
    const s4 = `<div class="explain"><b>定义：</b>若 α 不能推出 ε，SELECT(A→α) = FIRST(α)；若 α⇒*ε，SELECT(A→α) = (FIRST(α)−{ε}) ∪ FOLLOW(A)。SELECT 集即“当前输入符号为何值时选用该候选式”。</div>
      <div class="tbl-wrap"><table class="tbl"><tr><th>编号</th><th class="l">产生式 A→α</th><th class="l">FIRST(α)</th><th>α ⇒* ε ?</th><th class="l">FOLLOW(A)</th><th class="l">SELECT(A→α)</th></tr>
      ${g.prods.map(p => { const s = res.select[p.id]; return `<tr><td>(${p.id + 1})</td><td class="l mono">${esc(C.prodText(g, p))}</td><td class="l">${chips(s.firstAlpha, g.nts)}</td>
        <td>${s.nullable ? '<span class="yes">是</span>' : '<span style="color:#8f99bd">否</span>'}</td><td class="l">${s.nullable ? chips(res.followSets[p.left], g.nts) : '<span style="color:#555d80">—</span>'}</td><td class="l">${chips(s.set, g.nts)}</td></tr>`; }).join('')}
      </table></div>`;

    // ⑤ 判定
    const s5 = `<div class="explain"><b>判定条件：</b>文法 G 是 LL(1) 文法 ⇔ 对每个非终结符 A 的任意两个候选式 A→α|β，都有 SELECT(A→α) ∩ SELECT(A→β) = ∅。</div>
      ${res.checks.length ? `<div class="tbl-wrap"><table class="tbl"><tr><th>非终结符</th><th class="l">候选式对</th><th class="l">SELECT 交集</th><th>结论</th></tr>
      ${res.checks.map(c => `<tr><td class="rowh">${esc(c.nt)}</td><td class="l mono">${esc(C.prodText(g, g.prods[c.p1]))} &nbsp;vs&nbsp; ${esc(C.prodText(g, g.prods[c.p2]))}</td>
        <td class="l">${c.common.length ? chips(c.common, g.nts) : '<span class="mono">∅</span>'}</td><td>${c.common.length ? '<span class="no">✕ 相交</span>' : '<span class="yes">✓ 不相交</span>'}</td></tr>`).join('')}
      </table></div>` : '<div class="hint">每个非终结符只有一个候选式，无需比较。</div>'}
      <div style="margin-top:12px" class="${res.isLL1 ? 'good' : 'bad'}">${res.isLL1 ? '✔ 结论：文法 G 是 <b>LL(1) 文法</b>，可以构造无冲突的预测分析表。' :
        `✕ 结论：文法 G <b>不是 LL(1) 文法</b>，共有 ${res.conflicts.length} 处 SELECT 集相交，预测分析表中将出现多重定义（红色单元格）。${lr.direct.length || lr.indirect.length ? '建议先消除左递归。' : ''}`}</div>`;

    // ⑥ 预测分析表
    const s6 = `<div class="explain"><b>构造方法：</b>对每条产生式 A→α，对 SELECT(A→α) 中的每个终结符 a，置 M[A, a] = A→α；其余空白单元格表示出错。</div>${llTableHTML(g, res, 'll-table')}`;

    // ⑦ 预测分析
    let s7;
    let parse = null;
    if (!res.isLL1) s7 = `<div class="bad">该文法不是 LL(1) 文法，预测分析表存在冲突，无法进行确定的自顶向下分析。</div>`;
    else {
      const tokens = C.tokenizeSentence(g, $('#ll-sentence').value || '#');
      parse = C.parseLL1(g, res, tokens);
      s7 = `<div class="explain">分析栈初始为 <code>#${esc(g.start)}</code>，每一步根据<b>栈顶符号 X</b>与<b>当前输入符号 a</b>决定动作：X 为终结符则匹配，X 为非终结符则查预测分析表 M[X,a] 进行推导，并同时为 X 生成语法树子结点（自顶向下建树）。</div>
        <div id="ll-player"></div>
        <div class="banner" id="ll-banner"></div>
        <div class="parse-grid">
          <div>
            <div class="panel"><h4>📚 分析栈（执行前，顶部为栈顶）</h4><div class="stack-v" id="ll-stack"></div></div>
            <div class="panel"><h4>📥 剩余输入串</h4><div class="tape-wrap"><div class="tape" id="ll-tape"></div></div></div>
            <div class="panel"><h4>🧩 预测分析算法（当前执行行高亮）</h4>${codeBlock(LL_CODE, 'll-code')}</div>
          </div>
          <div class="panel"><h4>🌳 语法树（自顶向下生长）</h4><div class="svg-box" id="ll-tree"></div>
            <div class="legend"><span><i style="background:rgba(139,123,255,.3);border:1px solid #8b7bff;border-radius:50%"></i>非终结符</span><span><i style="border:1px dashed #8b7bff;border-radius:50%"></i>待展开</span><span><i style="background:rgba(34,197,217,.15);border:1px solid #22c5d9"></i>终结符（未匹配）</span><span><i style="background:rgba(52,211,153,.25);border:1px solid #34d399"></i>已匹配</span><span><i style="border:2px dashed #fbbf24;border-radius:50%"></i>本步处理的结点</span></div>
          </div>
        </div>
        <div class="grid2" style="margin-top:14px">
          <div class="panel"><h4>📝 分析步骤表</h4><div class="steps-wrap tbl-wrap" id="ll-steps-wrap"><table class="tbl" id="ll-steps"><tr><th>步骤</th><th class="l">分析栈</th><th style="text-align:right">剩余输入串</th><th class="l">所用产生式 / 动作</th></tr>
            ${parse.steps.map((s, i) => `<tr data-i="${i}"><td>${i + 1}</td><td class="l mono">${esc(s.stack.join(''))}</td><td class="mono" style="text-align:right">${esc(s.input.join(''))}</td><td class="l mono">${s.type === 'expand' ? esc(C.prodText(g, g.prods[s.pid])) : s.type === 'match' ? `“${esc(s.X)}” 匹配` : s.type === 'accept' ? '<span class="yes">接受 ✔</span>' : '<span class="no">出错 ✕</span>'}</td></tr>`).join('')}
          </table></div></div>
          <div class="panel"><h4>🔎 查表（当前使用的单元格高亮）</h4>${llTableHTML(g, res, 'll-table2')}</div>
        </div>
        <div class="result-line ${parse.status === 'accept' ? 'good' : 'bad'}">${parse.status === 'accept' ? `✔ 输入串 <code>${esc(tokens.join(''))}</code> 是文法 G 的合法句子，共 ${parse.steps.length} 步完成分析。` : `✕ 输入串 <code>${esc(tokens.join(''))}</code> 不是文法 G 的句子：${esc(parse.steps[parse.steps.length - 1].text)}`}</div>`;
    }

    content.innerHTML =
      section('ll-s1', 1, '文法解析', '读入文法 G，拆分候选式，识别终结符与非终结符', s1, nx()) +
      section('ll-s2', 2, 'FIRST 集', 'FIRST(X)：X 能推导出的所有串的首终结符集合', s2, nx(), toggler('first')) +
      section('ll-s3', 3, 'FOLLOW 集', 'FOLLOW(A)：在句型中能紧跟在 A 之后的终结符集合', s3, nx(), toggler('follow')) +
      section('ll-s4', 4, 'SELECT 集', '每条产生式的可选集', s4, nx()) +
      section('ll-s5', 5, 'LL(1) 文法判定', '同一非终结符的各候选式 SELECT 集两两不相交', s5, nx()) +
      section('ll-s6', 6, '预测分析表 M[A, a]', '行：非终结符，列：终结符与 #', s6, nx()) +
      section('ll-s7', 7, '表驱动预测分析 & 语法树', '逐步演示分析栈、输入串、查表与语法树生长', s7, nx());
    bindTogglers(content);
    pipeline($('#ll-pipeline'), LL_PIPE, ['done', 'done', 'done', 'done', res.isLL1 ? 'done' : 'fail', 'done', !parse ? 'fail' : parse.status === 'accept' ? 'done' : 'fail']);
    setMsg(msg, (res.isLL1 ? `<span class="ok">✔ 是 LL(1) 文法</span>` : `<span class="err">✕ 不是 LL(1) 文法</span>`) +
      (parse ? `<br><span class="${parse.status === 'accept' ? 'ok' : 'err'}">${parse.status === 'accept' ? '✔ 句子分析成功' : '✕ 句子分析出错'}（${parse.steps.length} 步）</span>` : ''));

    if (parse) setupLLPlayer(g, res, parse);
  }

  function setupLLPlayer(g, res, parse) {
    const cellsOf = id => { const m = new Map(); document.querySelectorAll(`#${id} td[data-a]`).forEach(td => m.set(td.dataset.a + '\u0001' + td.dataset.t, td)); return m; };
    const maps = [cellsOf('ll-table'), cellsOf('ll-table2')];
    const rows = [...document.querySelectorAll('#ll-steps tr[data-i]')];
    const wrap = $('#ll-steps-wrap');
    rows.forEach(r => r.onclick = () => { llPlayer.pause(); llPlayer.go(+r.dataset.i); });
    const onStep = i => {
      const s = parse.steps[i];
      $('#ll-banner').className = 'banner ' + s.type;
      $('#ll-banner').innerHTML = `<span class="tag">${tagOf[s.type]}</span><span>${esc(s.text)}</span>`;
      $('#ll-stack').innerHTML = s.stack.map((x, j) => `<div class="cell ${x === '#' ? 'end' : C.isNT(g, x) ? 'nt' : 't'} ${j === s.stack.length - 1 ? 'top' : ''}">${esc(x)}${j === s.stack.length - 1 ? ' ← 栈顶 X' : ''}</div>`).join('');
      $('#ll-tape').innerHTML = parse.tokens.map((t, j) => `<span class="tk ${j < s.ip ? 'used' : j === s.ip ? 'cur' : ''}">${esc(t)}</span>`).join('');
      hlCode('ll-code', s.lines);
      renderTree($('#ll-tree'), parse.nodes, i, { topDown: true, focus: s.focus });
      maps.forEach(m => { m.forEach(td => td.classList.remove('cell-hit')); if (s.cell) { const td = m.get(s.cell[0] + '\u0001' + s.cell[1]); td && td.classList.add('cell-hit'); } });
      rows.forEach((r, j) => { r.classList.toggle('cur', j === i); r.classList.toggle('future', j > i); });
      scrollRow(wrap, rows[i]);
    };
    llPlayer = new Player($('#ll-player'), parse.steps.length, onStep);
  }

  function transformLL() {
    const msg = $('#ll-msg');
    try {
      const g = C.parseGrammar($('#ll-grammar').value);
      const t = C.transformForLL1(g);
      if (!t.log.length) { setMsg(msg, '<span class="info">文法中没有左递归与左公因子，无需变换。</span>'); return; }
      $('#ll-grammar').value = C.grammarToText(t.g);
      runLL();
      msg.innerHTML = `<span class="ok">✔ 文法变换完成：</span><ul>${t.log.map(l => `<li>${esc(l)}</li>`).join('')}</ul>` + msg.innerHTML;
    } catch (e) { setMsg(msg, `<span class="err">✕ ${esc(e.message)}</span>`); }
  }

  /* =====================================================================
   * LR
   * ===================================================================== */
  const LR_PIPE = [['拓广文法', 'lr-s1'], ['项目集规范族 / DFA', 'lr-s2'], ['构造 ACTION/GOTO 表', 'lr-s3'], ['LR 分析过程', 'lr-s4']];
  let lrPlayer = null;
  let lrMode = 'auto';

  function lrTableHTML(g, lr, idp) {
    const nts = lr.nts.slice(1);
    return `<div class="tbl-wrap"><table class="tbl" id="${idp}">
      <tr><th rowspan="2">状态</th><th colspan="${lr.terms.length}">ACTION</th><th colspan="${nts.length}">GOTO</th></tr>
      <tr>${lr.terms.map(a => `<th>${esc(a)}</th>`).join('')}${nts.map(A => `<th>${esc(A)}</th>`).join('')}</tr>
      ${lr.states.map(S => `<tr><td class="rowh">${S.id}</td>${lr.terms.map(a => {
        const e = lr.action[S.id][a];
        return `<td data-s="${S.id}" data-t="${esc(a)}" class="${e.length > 1 ? 'conflict' : ''} ${e.length ? '' : 'empty-cell'}">${e.length ? e.map(x => `<span class="${x.type}">${C.actText(x)}</span>`).join('/') : '·'}</td>`;
      }).join('')}${nts.map(A => { const v = lr.go[S.id][A]; return `<td data-s="${S.id}" data-t="${esc(A)}" class="${v === undefined ? 'empty-cell' : ''}">${v === undefined ? '·' : `<span class="g">${v}</span>`}</td>`; }).join('')}</tr>`).join('')}
    </table></div>`;
  }

  function runLR() {
    const msg = $('#lr-msg');
    const content = $('#lr-content');
    if (lrPlayer) lrPlayer.destroy();
    lrPlayer = null;
    let g;
    try { g = C.parseGrammar($('#lr-grammar').value); }
    catch (e) { setMsg(msg, `<span class="err">✕ ${esc(e.message)}</span>`); return; }
    const lr = C.buildLR(g, lrMode);
    let d = 0;
    const nx = () => (d += 0.08);
    const modeName = m => (m === 'LR0' ? 'LR(0)' : 'SLR(1)');

    const s1 = `<div class="explain">在文法 G 中引入新的开始符号 <code>${esc(lr.aug)}</code> 和产生式 <code>${esc(lr.aug)}→${esc(g.start)}</code>，得到拓广文法 G'，使得“接受”状态唯一：当 <code>${esc(lr.aug)}→${esc(g.start)}·</code> 出现且输入为 # 时即为 acc。产生式编号即为归约动作 r<sub>j</sub> 中的 j。</div>
      <div class="grid2"><div class="prods">${lr.prods.map(p => `<div class="prod"><span class="no">(${p.id})</span>${esc(C.prodText(g, p))}</div>`).join('')}</div>
      <div><div class="kv"><span class="k">VN</span>${chips(lr.nts, lr.nts)}</div><div class="kv"><span class="k">VT</span>${chips(g.ts, lr.nts)}</div>
      <div class="tbl-wrap" style="margin-top:8px"><table class="tbl"><tr><th>非终结符</th><th class="l">FOLLOW（SLR(1) 用）</th></tr>${g.nts.map(A => `<tr><td class="rowh">${esc(A)}</td><td class="l">${chips(lr.follow[A], lr.nts)}</td></tr>`).join('')}</table></div></div></div>`;

    const s2 = `<div class="explain"><b>CLOSURE(I)：</b>若 A→α·Bβ ∈ I，则对 B 的每个产生式 B→γ，把 B→·γ 加入 I，重复至不再增大。<br>
      <b>GO(I, X)：</b>= CLOSURE({ A→αX·β | A→α·Xβ ∈ I })。从 I<sub>0</sub> = CLOSURE({${esc(lr.aug)}→·${esc(g.start)}}) 出发，对每个项目集和每个文法符号求 GO，得到 <b>${lr.states.length}</b> 个状态、<b>${lr.trans.length}</b> 条转移的识别活前缀的 DFA。
      <br><span style="color:#fff">白色</span>为核心项目，<span style="color:#9aa3c7">灰色</span>为闭包新增项目，<span style="color:#34d399">绿色</span>为归约项目。</div>
      <div class="svg-box" id="lr-dfa"></div>
      <div class="items-grid">${lr.states.map(S => `<div class="item-card"><div class="h">I${S.id}<span>${S.items.length} 个项目</span></div>${S.items.map((it, i) => {
        const done = it.d === lr.prods[it.p].right.length;
        return `<div class="it ${done ? 'done' : i < S.kernel.length ? 'kernel' : 'closure'}">${esc(C.itemText(g, lr, it))}</div>`;
      }).join('')}${lr.trans.filter(t => t.from === S.id).length ? `<div class="tr">${lr.trans.filter(t => t.from === S.id).map(t => `GO(I${S.id}, ${esc(t.sym)}) = I${t.to}`).join('<br>')}</div>` : ''}</div>`).join('')}</div>`;

    let conflictInfo = '';
    if (lr.requested === 'auto' && lr.lr0Conflicts.length)
      conflictInfo = `<div class="warn">LR(0) 分析表存在 ${lr.lr0Conflicts.length} 处冲突（如状态 ${lr.lr0Conflicts[0].state} 在 “${esc(lr.lr0Conflicts[0].sym)}” 上的${lr.lr0Conflicts[0].kind}），文法不是 LR(0) 文法，已自动改用 <b>SLR(1)</b>：仅在 FOLLOW(A) 上填归约动作。</div>`;
    const s3 = `<div class="explain"><b>构造规则（${modeName(lr.mode)}）：</b>① 若 A→α·aβ ∈ I<sub>k</sub> 且 GO(I<sub>k</sub>, a) = I<sub>j</sub>，置 ACTION[k, a] = s<sub>j</sub>；
      ② 若 A→α· ∈ I<sub>k</sub>（第 j 条产生式），${lr.mode === 'LR0' ? '对所有终结符及 # ' : '对 FOLLOW(A) 中的每个终结符 '}a 置 ACTION[k, a] = r<sub>j</sub>；
      ③ 若 ${esc(lr.aug)}→${esc(g.start)}· ∈ I<sub>k</sub>，置 ACTION[k, #] = acc；④ 若 GO(I<sub>k</sub>, A) = I<sub>j</sub>，置 GOTO[k, A] = j；⑤ 空白为出错。</div>
      ${conflictInfo}${lrTableHTML(g, lr, 'lr-table')}
      <div style="margin-top:12px" class="${lr.ok ? 'good' : 'bad'}">${lr.ok ? `✔ 分析表无冲突，文法 G 是 <b>${modeName(lr.mode)}</b> 文法。` : `✕ ${modeName(lr.mode)} 分析表存在 ${lr.conflicts.length} 处冲突（红色单元格），文法不是 ${modeName(lr.mode)} 文法。${lr.mode === 'LR0' ? '可尝试切换到 SLR(1)。' : ''}`}</div>`;

    let s4, parse = null;
    if (!lr.ok) s4 = `<div class="bad">分析表存在冲突，无法进行确定的 LR 分析。</div>`;
    else {
      const tokens = C.tokenizeSentence(g, $('#lr-sentence').value || '#');
      parse = C.parseLR(g, lr, tokens);
      s4 = `<div class="explain">LR 分析器由<b>状态栈</b>、<b>符号栈</b>、<b>输入串</b>和<b>分析表</b>组成。总控程序每一步依据“栈顶状态 S + 当前输入符号 a”查 ACTION 表：移进则状态与符号进栈；归约则弹出 |β| 项后查 GOTO 表将新状态与 A 进栈，同时把被弹出的子树组合成新结点（自底向上建树）。</div>
        <div id="lr-player"></div>
        <div class="banner" id="lr-banner"></div>
        <div class="parse-grid">
          <div>
            <div class="panel"><h4>📚 状态栈 / 符号栈（执行前，右端为栈顶）</h4><div class="stack-h" id="lr-stack"></div></div>
            <div class="panel"><h4>📥 剩余输入串</h4><div class="tape-wrap"><div class="tape" id="lr-tape"></div></div></div>
            <div class="panel"><h4>🧩 LR 分析总控程序（当前执行行高亮）</h4>${codeBlock(LR_CODE, 'lr-code')}</div>
          </div>
          <div class="panel"><h4>🌳 语法树（自底向上归约构造）</h4><div class="svg-box" id="lr-tree"></div>
            <div class="legend"><span><i style="background:rgba(52,211,153,.25);border:1px solid #34d399"></i>已移进的终结符</span><span><i style="background:rgba(139,123,255,.3);border:1px solid #8b7bff;border-radius:50%"></i>归约得到的非终结符</span><span><i style="background:transparent;box-shadow:0 0 0 2px #fbbf24"></i>本步新增</span></div>
          </div>
        </div>
        <div class="panel" style="margin-top:14px"><h4>🗺 DFA 状态迁移（当前状态与本步转移高亮）</h4><div class="svg-box" id="lr-dfa2"></div></div>
        <div class="grid2" style="margin-top:14px">
          <div class="panel"><h4>📝 分析步骤表</h4><div class="steps-wrap tbl-wrap" id="lr-steps-wrap"><table class="tbl" id="lr-steps"><tr><th>步骤</th><th class="l">状态栈</th><th class="l">符号栈</th><th style="text-align:right">输入串</th><th>ACTION</th><th>GOTO</th></tr>
            ${parse.steps.map((s, i) => `<tr data-i="${i}"><td>${i + 1}</td><td class="l mono">${s.states.join(' ')}</td><td class="l mono">${esc(s.syms.join(''))}</td><td class="mono" style="text-align:right">${esc(s.input.join(''))}</td>
              <td class="mono">${s.type === 'error' ? '<span class="no">error</span>' : s.type === 'accept' ? '<span class="yes">acc</span>' : s.act}</td><td class="mono">${s.type === 'reduce' ? s.to : ''}</td></tr>`).join('')}
          </table></div></div>
          <div class="panel"><h4>🔎 查表（<span style="color:#fbbf24">黄</span>=ACTION，<span style="color:#f472b6">粉</span>=GOTO）</h4>${lrTableHTML(g, lr, 'lr-table2')}</div>
        </div>
        <div class="result-line ${parse.status === 'accept' ? 'good' : 'bad'}">${parse.status === 'accept' ? `✔ 输入串 <code>${esc(tokens.join(''))}</code> 被接受，是文法 G 的合法句子，共 ${parse.steps.length} 步。` : `✕ 输入串 <code>${esc(tokens.join(''))}</code> 分析出错：${esc(parse.steps[parse.steps.length - 1].text)}`}</div>`;
    }

    content.innerHTML =
      section('lr-s1', 1, '拓广文法', '为文法增加新的开始产生式，并给产生式编号', s1, nx()) +
      section('lr-s2', 2, 'LR(0) 项目集规范族 与 DFA', '利用 CLOSURE 与 GO 函数构造识别活前缀的 DFA', s2, nx()) +
      section('lr-s3', 3, `${modeName(lr.mode)} 分析表（ACTION / GOTO）`, '由 DFA 构造 LR 分析表', s3, nx()) +
      section('lr-s4', 4, 'LR 分析过程', '按实验指导书中的 LR 分析算法逐步执行', s4, nx());
    content.classList.add('lrpage');
    renderDFA($('#lr-dfa'), g, lr, {});
    pipeline($('#lr-pipeline'), LR_PIPE, ['done', 'done', lr.ok ? 'done' : 'fail', !parse ? 'fail' : parse.status === 'accept' ? 'done' : 'fail']);
    setMsg(msg, `<span class="${lr.ok ? 'ok' : 'err'}">${lr.ok ? '✔' : '✕'} ${modeName(lr.mode)} 分析表${lr.ok ? '无冲突' : '有冲突'}（${lr.states.length} 个状态）</span>` +
      (parse ? `<br><span class="${parse.status === 'accept' ? 'ok' : 'err'}">${parse.status === 'accept' ? '✔ 句子被接受' : '✕ 句子分析出错'}（${parse.steps.length} 步）</span>` : ''));
    if (parse) setupLRPlayer(g, lr, parse);
  }

  function setupLRPlayer(g, lr, parse) {
    const cellsOf = id => { const m = new Map(); document.querySelectorAll(`#${id} td[data-s]`).forEach(td => m.set(td.dataset.s + '\u0001' + td.dataset.t, td)); return m; };
    const maps = [cellsOf('lr-table'), cellsOf('lr-table2')];
    const rows = [...document.querySelectorAll('#lr-steps tr[data-i]')];
    const wrap = $('#lr-steps-wrap');
    rows.forEach(r => r.onclick = () => { lrPlayer.pause(); lrPlayer.go(+r.dataset.i); });
    const onStep = i => {
      const s = parse.steps[i];
      $('#lr-banner').className = 'banner ' + s.type;
      $('#lr-banner').innerHTML = `<span class="tag">${tagOf[s.type]}</span><span>${esc(s.text)}</span>`;
      const popFrom = s.type === 'reduce' ? s.states.length - s.popN : Infinity;
      $('#lr-stack').innerHTML = s.states.map((st, j) => `<div class="pair"><div class="cell st ${j === s.states.length - 1 ? 'top' : ''}" ${j >= popFrom ? 'style="outline:2px dashed #f87171;outline-offset:1px"' : ''}>${st}</div><div class="cell ${s.syms[j] === '#' ? 'end' : lr.nts.includes(s.syms[j]) ? 'nt' : 't'}">${esc(s.syms[j])}</div></div>`).join('') +
        `<div class="stack-label" style="align-self:center;margin-left:6px">← 上：状态　下：符号${s.type === 'reduce' ? `<br><span style="color:#f87171">虚线框：将被弹出的 ${s.popN} 项</span>` : ''}</div>`;
      $('#lr-tape').innerHTML = parse.tokens.map((t, j) => `<span class="tk ${j < s.ip ? 'used' : j === s.ip ? 'cur' : ''}">${esc(t)}</span>`).join('');
      hlCode('lr-code', s.lines);
      renderTree($('#lr-tree'), parse.nodes, i, { bottomUp: true });
      maps.forEach(m => {
        m.forEach(td => td.classList.remove('cell-hit', 'cell-goto'));
        const a = m.get(s.cell[0] + '\u0001' + s.cell[1]); a && a.classList.add('cell-hit');
        if (s.gotoCell) { const b = m.get(s.gotoCell[0] + '\u0001' + s.gotoCell[1]); b && b.classList.add('cell-goto'); }
      });
      const after = i + 1 < parse.steps.length ? parse.steps[i + 1].states : s.states;
      const edge = s.type === 'shift' ? { from: s.S, sym: s.a } : s.type === 'reduce' ? { from: s.gotoCell[0], sym: s.gotoCell[1] } : null;
      const opt = { active: after[after.length - 1], visited: new Set(after), edge, fit: true };
      renderDFA($('#lr-dfa2'), g, lr, opt);
      renderDFA($('#lr-dfa'), g, lr, opt);
      rows.forEach((r, j) => { r.classList.toggle('cur', j === i); r.classList.toggle('future', j > i); });
      scrollRow(wrap, rows[i]);
    };
    lrPlayer = new Player($('#lr-player'), parse.steps.length, onStep);
  }

  /* =====================================================================
   * 初始化
   * ===================================================================== */
  function initPresets(sel, list, ta, inp, run) {
    sel.innerHTML = list.map((p, i) => `<option value="${i}">${esc(p.name)}</option>`).join('');
    sel.onchange = () => { const p = list[+sel.value]; ta.value = p.g; inp.value = p.s; run(); };
    ta.value = list[0].g; inp.value = list[0].s;
  }
  initPresets($('#ll-preset'), LL_PRESETS, $('#ll-grammar'), $('#ll-sentence'), runLL);
  initPresets($('#lr-preset'), LR_PRESETS, $('#lr-grammar'), $('#lr-sentence'), runLR);
  $('#ll-run').onclick = runLL;
  $('#ll-transform').onclick = transformLL;
  $('#lr-run').onclick = runLR;
  document.querySelectorAll('#lr-mode button').forEach(b => b.onclick = () => {
    document.querySelectorAll('#lr-mode button').forEach(x => x.classList.toggle('active', x === b));
    lrMode = b.dataset.mode; runLR();
  });
  [['#ll-sentence', runLL], ['#lr-sentence', runLR]].forEach(([s, f]) => $(s).addEventListener('keydown', e => { if (e.key === 'Enter') f(); }));

  let curTab = 'll';
  document.querySelectorAll('.tab-btn').forEach(b => b.onclick = () => {
    curTab = b.dataset.tab;
    document.querySelectorAll('.tab-btn').forEach(x => x.classList.toggle('active', x === b));
    document.querySelectorAll('.tab-page').forEach(p => p.classList.toggle('active', p.id === 'page-' + curTab));
    $('.foot').classList.toggle('hidden', curTab === 'design');
    if (curTab === 'lr' && !lrPlayer && !$('#lr-content .sec')) runLR();
    window.scrollTo({ top: 0 });
  });
  document.addEventListener('keydown', e => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
    const p = curTab === 'll' ? llPlayer : curTab === 'lr' ? lrPlayer : null;
    if (!p) return;
    const map = { ArrowRight: 'next', ArrowLeft: 'prev', ' ': 'play', Home: 'first', End: 'last' };
    if (map[e.key]) { e.preventDefault(); p.act(map[e.key]); }
  });
  $('#design-content').innerHTML = window.DESIGN_HTML || '';
  pipeline($('#ll-pipeline'), LL_PIPE, []);
  pipeline($('#lr-pipeline'), LR_PIPE, []);
  runLL();
})();
