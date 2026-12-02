/* =====================================================================
 * app.js —— 实验二语法分析代码可视化展示12.2 主控逻辑
 *   微步级代码追踪（每次高亮 1~3 行）+ 平滑蓝图动画 + 自定义文法与句子输入
 * ===================================================================== */
(function () {
  'use strict';

  const C = Core;
  const CS = CodeSnippets;
  const BP = BlueprintCanvas;
  const $ = s => document.querySelector(s);
  const esc = CS.esc;

  const LL_PRESETS = [
    { name: '测试数据1：表达式文法（LL(1)）', g: "E->TE'\nE'->+TE'|ε\nT->FT'\nT'->*FT'|ε\nF->(E)|i", s: 'i*i+i#' },
    { name: '含左递归表达式（可一键变换）', g: 'E->E+T|T\nT->T*F|F\nF->(E)|i', s: 'i+i*i#' },
    { name: '含 ε 候选式文法', g: 'S->AaS|BbS|d\nA->a\nB->ε|c', s: 'aabbd#' },
    { name: '需提取左公因子文法', g: 'S->aSb|aSc|d', s: 'adb#' },
    { name: '出错句子演示（i*+i#）', g: "E->TE'\nE'->+TE'|ε\nT->FT'\nT'->*FT'|ε\nF->(E)|i", s: 'i*+i#' }
  ];

  const LR_PRESETS = [
    { name: '测试数据3：G[S] S→aAcBe（LR(0)）', g: 'S->aAcBe\nA->b\nA->Ab\nB->d', s: 'abbcde#' },
    { name: '表达式文法（自动 SLR(1)）', g: 'E->E+T|T\nT->T*F|F\nF->(E)|i', s: 'i*i+i#' },
    { name: 'S→BB, B→aB|b（LR(0)）', g: 'S->BB\nB->aB|b', s: 'abab#' },
    { name: '出错句子演示（abcbde#）', g: 'S->aAcBe\nA->b\nA->Ab\nB->d', s: 'abcbde#' }
  ];

  const MOD_META = {
    'll-parse':   { title: 'LL(1) 表驱动预测分析 & 语法树', family: 'll' },
    'll-first':   { title: 'LL(1) FIRST 集不动点迭代', family: 'll' },
    'll-follow':  { title: 'LL(1) FOLLOW 集不动点迭代', family: 'll' },
    'll-select':  { title: 'LL(1) SELECT 集与文法判定', family: 'll' },
    'll-table':   { title: 'LL(1) 预测分析表 M[A,a] 构造', family: 'll' },
    'll-grammar': { title: '文法解析与左递归消除', family: 'll' },
    'lr-parse':   { title: 'LR 总控分析 & 自底向上语法树', family: 'lr' },
    'lr-dfa':     { title: 'LR(0) 项目集规范族与 DFA 构造', family: 'lr' },
    'lr-table':   { title: 'LR ACTION / GOTO 分析表构造', family: 'lr' },
    'design':     { title: '系统总体架构与课程设计分工', family: 'design' }
  };

  const state = {
    mod: 'll-parse',
    lang: 'cpp',
    opTab: 'run',
    llPreset: 0,
    lrPreset: 0,
    llGrammarText: LL_PRESETS[0].g,
    llSentence: LL_PRESETS[0].s,
    lrGrammarText: LR_PRESETS[0].g,
    lrSentence: LR_PRESETS[0].s,
    lrMode: 'auto',
    ll: null,
    lr: null,
    llFrames: [],
    lrFrames: [],
    step: 0,
    total: 1,
    timer: null,
    speed: 1
  };

  const stage = new BP.Stage($('#bp-stage'));

  /* ------------------------------------------------------------------
   * 将 LL(1) 每一步拆解为 1~2 行级微步，做到代码与画布逐行自然衔接
   * ------------------------------------------------------------------ */
  function buildLLMicroSteps(g, res, parse) {
    const frames = [];
    // 初始化微步
    frames.push({
      macroIdx: 0, stack: ['#', g.start], ip: 0, treeK: -1, matchedK: -1,
      focus: parse.rootId, highlightBorn: false, cell: null, codeKey: 'init',
      watch: [['stack', JSON.stringify(['#', g.start])], ['ip', '0'], ['root', g.start]],
      caption: `初始化：将结束符 <b>#</b> 与开始符号 <b>${esc(g.start)}</b> 压入分析栈，创建根节点，ip 指向首符号`
    });

    parse.steps.forEach((s, k) => {
      const mCell = s.cell && res.table[s.cell[0]] && res.table[s.cell[0]][s.cell[1]] && res.table[s.cell[0]][s.cell[1]].length
        ? C.prodText(g, g.prods[res.table[s.cell[0]][s.cell[1]][0]]) : '—';

      // 微步 A：取栈顶 X 与当前输入 a
      frames.push({
        macroIdx: k, stack: s.stack.slice(), ip: s.ip, treeK: k - 1, matchedK: k - 1,
        focus: s.focus, highlightBorn: false, cell: null, codeKey: 'peek',
        watch: [['X (栈顶)', s.X], ['a (输入)', s.a], ['ip', String(s.ip)], ['stack', JSON.stringify(s.stack)]],
        caption: `读取栈顶符号 <b>X = ${esc(s.X)}</b> 与当前输入符号 <b>a = ${esc(s.a)}</b>`
      });

      if (s.type === 'accept') {
        frames.push({
          macroIdx: k, stack: s.stack.slice(), ip: s.ip, treeK: k, matchedK: k,
          focus: null, highlightBorn: false, cell: null, codeKey: 'accept',
          watch: [['X', '#'], ['a', '#'], ['结果', 'accept ✔']],
          caption: `栈顶 <b>X = #</b> 且当前输入 <b>a = #</b>，输入串分析成功！`
        });
      } else if (s.type === 'match') {
        frames.push({
          macroIdx: k, stack: s.stack.slice(), ip: s.ip, treeK: k - 1, matchedK: k - 1,
          focus: s.focus, highlightBorn: false, cell: null, codeKey: 'matchCheck',
          watch: [['X (终结符)', s.X], ['a (输入)', s.a], ['匹配', 'X == a ✔']],
          caption: `栈顶 <b>${esc(s.X)}</b> 为终结符，且与当前输入 <b>${esc(s.a)}</b> 相等，准备匹配`
        });
        frames.push({
          macroIdx: k, stack: s.stack.slice(0, -1), ip: s.ip + 1, treeK: k, matchedK: k,
          focus: s.focus, highlightBorn: false, cell: null, codeKey: 'matchPop',
          watch: [['动作', `pop(${s.X}), ip++`], ['新 ip', String(s.ip + 1)], ['stack', JSON.stringify(s.stack.slice(0, -1))]],
          caption: `弹出终结符 <b>${esc(s.X)}</b>，输入指针 <b>ip</b> 平滑右移，语法树叶子标记为已匹配`
        });
      } else if (s.type === 'expand') {
        const p = g.prods[s.pid];
        const pTxt = C.prodText(g, p);
        const popped = s.stack.slice(0, -1);
        const pushed = p.right.length ? [...popped, ...[...p.right].reverse()] : popped;

        frames.push({
          macroIdx: k, stack: s.stack.slice(), ip: s.ip, treeK: k - 1, matchedK: k - 1,
          focus: s.focus, highlightBorn: false, cell: s.cell, codeKey: 'lookup',
          watch: [['X', s.X], ['a', s.a], [`M[${s.X}, ${s.a}]`, pTxt]],
          caption: `查预测分析表 <b>M[${esc(s.X)}, ${esc(s.a)}] = ${esc(pTxt)}</b>`
        });
        frames.push({
          macroIdx: k, stack: popped, ip: s.ip, treeK: k - 1, matchedK: k - 1,
          focus: s.focus, highlightBorn: false, cell: s.cell, codeKey: 'popNT',
          watch: [['动作', `pop(${s.X})`], ['产生式', pTxt], ['stack', JSON.stringify(popped)]],
          caption: `将非终结符 <b>${esc(s.X)}</b> 弹出分析栈`
        });
        if (!p.right.length) {
          frames.push({
            macroIdx: k, stack: popped, ip: s.ip, treeK: k, matchedK: k - 1,
            focus: s.focus, highlightBorn: true, cell: s.cell, codeKey: 'addEps',
            watch: [['产生式', pTxt], ['建树', `${s.X} → ε`], ['stack', JSON.stringify(popped)]],
            caption: `产生式右部为 <b>ε</b>：为 <b>${esc(s.X)}</b> 挂上 <b>ε</b> 叶子结点，不压栈`
          });
        } else {
          frames.push({
            macroIdx: k, stack: popped, ip: s.ip, treeK: k, matchedK: k - 1,
            focus: s.focus, highlightBorn: true, cell: s.cell, codeKey: 'addKids',
            watch: [['产生式', pTxt], ['新增子结点', p.right.join(' , ')], ['stack', JSON.stringify(popped)]],
            caption: `自顶向下建树：为 <b>${esc(s.X)}</b> 生成子结点 <b>${esc(p.right.join(' '))}</b>`
          });
          frames.push({
            macroIdx: k, stack: pushed, ip: s.ip, treeK: k, matchedK: k - 1,
            focus: s.focus, highlightBorn: false, cell: s.cell, codeKey: 'pushKids',
            watch: [['逆序压栈', [...p.right].reverse().join(' → ')], ['新栈顶', pushed[pushed.length - 1]], ['stack', JSON.stringify(pushed)]],
            caption: `将右部符号逆序 <b>${esc([...p.right].reverse().join(' '))}</b> 依次压入分析栈`
          });
        }
      } else {
        const isMatchErr = !C.isNT(g, s.X);
        frames.push({
          macroIdx: k, stack: s.stack.slice(), ip: s.ip, treeK: k, matchedK: k,
          focus: s.focus, highlightBorn: false, cell: s.cell || null,
          codeKey: isMatchErr ? 'errorMatch' : 'errorTable',
          watch: [['X', s.X], ['a', s.a], ['M[X,a]', mCell], ['结果', 'error ✕']],
          caption: esc(s.text)
        });
      }
    });
    return frames;
  }

  /* ------------------------------------------------------------------
   * 将 LR 每一步拆解为 1~3 行级微步
   * ------------------------------------------------------------------ */
  function buildLRMicroSteps(g, lr, parse) {
    const frames = [];
    frames.push({
      macroIdx: 0, states: [0], syms: ['#'], ip: 0, treeK: -1, popN: 0,
      highlightBorn: false, cell: null, gotoCell: null, codeKey: 'init',
      watch: [['stateSt', '[0]'], ['symSt', '["#"]'], ['ip', '0']],
      caption: '初始化：状态 <b>0</b> 与符号 <b>#</b> 进栈，输入指针 <b>ip</b> 指向第一个符号'
    });

    parse.steps.forEach((s, k) => {
      frames.push({
        macroIdx: k, states: s.states.slice(), syms: s.syms.slice(), ip: s.ip, treeK: k - 1, popN: 0,
        highlightBorn: false, cell: s.cell, gotoCell: null, codeKey: 'peek',
        watch: [['S (栈顶状态)', String(s.S)], ['a (当前输入)', s.a], [`ACTION[${s.S},${s.a}]`, s.type === 'error' ? 'error' : s.act]],
        caption: `取栈顶状态 <b>S = ${s.S}</b>、当前输入 <b>a = ${esc(s.a)}</b>，查表得 <b>ACTION[${s.S}, ${esc(s.a)}] = ${s.type === 'error' ? '空' : esc(s.act)}</b>`
      });

      if (s.type === 'shift') {
        const nextSt = [...s.states, s.to], nextSyms = [...s.syms, s.a];
        frames.push({
          macroIdx: k, states: s.states.slice(), syms: s.syms.slice(), ip: s.ip, treeK: k - 1, popN: 0,
          highlightBorn: false, cell: s.cell, gotoCell: null, codeKey: 'shiftCheck',
          watch: [[`ACTION[${s.S},${s.a}]`, s.act], ['动作', `移进状态 ${s.to}`]],
          caption: `ACTION 表项为移进 <b>${esc(s.act)}</b>，准备将状态 <b>${s.to}</b> 与符号 <b>${esc(s.a)}</b> 进栈`
        });
        frames.push({
          macroIdx: k, states: nextSt, syms: nextSyms, ip: s.ip, treeK: k, popN: 0,
          highlightBorn: true, cell: s.cell, gotoCell: null, codeKey: 'shiftPush',
          watch: [['PUSH', `状态 ${s.to}, 符号 ${s.a}`], ['stateSt', JSON.stringify(nextSt)]],
          caption: `状态 <b>${s.to}</b> 与符号 <b>${esc(s.a)}</b> 压栈，同时在画布中新建叶子结点 <b>${esc(s.a)}</b>`
        });
        frames.push({
          macroIdx: k, states: nextSt, syms: nextSyms, ip: s.ip + 1, treeK: k, popN: 0,
          highlightBorn: false, cell: s.cell, gotoCell: null, codeKey: 'shiftAdv',
          watch: [['ip', `${s.ip} → ${s.ip + 1}`], ['下一输入', parse.tokens[s.ip + 1] || '#']],
          caption: `输入指针 <b>ip</b> 平滑右移至下一个输入符号`
        });
      } else if (s.type === 'reduce') {
        const p = lr.prods[s.pid], pTxt = C.prodText(g, p);
        const poppedSt = s.states.slice(0, s.states.length - s.popN);
        const poppedSyms = s.syms.slice(0, s.syms.length - s.popN);
        const nextSt = [...poppedSt, s.to], nextSyms = [...poppedSyms, p.left];

        frames.push({
          macroIdx: k, states: s.states.slice(), syms: s.syms.slice(), ip: s.ip, treeK: k - 1, popN: s.popN,
          highlightBorn: false, cell: s.cell, gotoCell: null, codeKey: 'redCheck',
          watch: [[`ACTION[${s.S},${s.a}]`, s.act], ['产生式', `(${s.pid}) ${pTxt}`], ['待弹出项数 |β|', String(s.popN)]],
          caption: `按第 (${s.pid}) 条产生式 <b>${esc(pTxt)}</b> 归约，红框标出即将弹出的 <b>${s.popN}</b> 项`
        });
        frames.push({
          macroIdx: k, states: poppedSt, syms: poppedSyms, ip: s.ip, treeK: k - 1, popN: 0,
          highlightBorn: false, cell: s.cell, gotoCell: null, codeKey: 'redPop',
          watch: [['POP', `${s.popN} 项`], ['当前栈顶 S\'', String(poppedSt[poppedSt.length - 1])], ['stateSt', JSON.stringify(poppedSt)]],
          caption: `弹出栈顶 <b>${s.popN}</b> 项，露出新的栈顶状态 <b>S' = ${poppedSt[poppedSt.length - 1]}</b>`
        });
        frames.push({
          macroIdx: k, states: poppedSt, syms: poppedSyms, ip: s.ip, treeK: k - 1, popN: 0,
          highlightBorn: false, cell: s.cell, gotoCell: s.gotoCell, codeKey: 'redGoto',
          watch: [['S\'', String(s.gotoCell[0])], ['归约左部 A', p.left], [`GOTO[${s.gotoCell[0]},${p.left}]`, String(s.to)]],
          caption: `查 GOTO 表得 <b>GOTO[${s.gotoCell[0]}, ${esc(p.left)}] = ${s.to}</b>`
        });
        frames.push({
          macroIdx: k, states: nextSt, syms: nextSyms, ip: s.ip, treeK: k, popN: 0,
          highlightBorn: true, cell: s.cell, gotoCell: s.gotoCell, codeKey: 'redPush',
          watch: [['PUSH', `状态 ${s.to}, 符号 ${p.left}`], ['自底向上建树', pTxt], ['stateSt', JSON.stringify(nextSt)]],
          caption: `压入状态 <b>${s.to}</b> 与 <b>${esc(p.left)}</b>，将弹出子树归约为父结点 <b>${esc(p.left)}</b>`
        });
      } else if (s.type === 'accept') {
        frames.push({
          macroIdx: k, states: s.states.slice(), syms: s.syms.slice(), ip: s.ip, treeK: k, popN: 0,
          highlightBorn: false, cell: s.cell, gotoCell: null, codeKey: 'accept',
          watch: [[`ACTION[${s.S},${s.a}]`, 'acc'], ['结果', '分析成功 ✔']],
          caption: `查表得 <b>ACTION[${s.S}, #] = acc</b>，输入串被接受，语法树构造完成！`
        });
      } else {
        frames.push({
          macroIdx: k, states: s.states.slice(), syms: s.syms.slice(), ip: s.ip, treeK: k, popN: 0,
          highlightBorn: false, cell: s.cell, gotoCell: null, codeKey: 'error',
          watch: [[`ACTION[${s.S},${s.a}]`, '空'], ['结果', 'error ✕']],
          caption: esc(s.text)
        });
      }
    });
    return frames;
  }

  /* ------------------------------------------------------------------
   * 计算 LL(1) / LR 数据并生成微步序列
   * ------------------------------------------------------------------ */
  function computeAll() {
    try {
      const g = C.parseGrammar(state.llGrammarText);
      const res = C.analyzeLL1(g);
      let parse = null;
      state.llFrames = [];
      if (res.isLL1) {
        const toks = C.tokenizeSentence(g, state.llSentence || '#');
        parse = C.parseLL1(g, res, toks);
        state.llFrames = buildLLMicroSteps(g, res, parse);
      }
      state.ll = { g, res, parse, error: null };
    } catch (e) {
      state.ll = { error: e.message };
      state.llFrames = [];
    }

    try {
      const g = C.parseGrammar(state.lrGrammarText);
      const lr = C.buildLR(g, state.lrMode);
      let parse = null;
      state.lrFrames = [];
      if (lr.ok) {
        const toks = C.tokenizeSentence(g, state.lrSentence || '#');
        parse = C.parseLR(g, lr, toks);
        state.lrFrames = buildLRMicroSteps(g, lr, parse);
      }
      state.lr = { g, lr, parse, error: null };
    } catch (e) {
      state.lr = { error: e.message };
      state.lrFrames = [];
    }
  }

  function getTotalSteps() {
    const m = state.mod;
    if (m === 'design') return 1;
    if (m.startsWith('ll-')) {
      if (!state.ll || state.ll.error) return 1;
      const { g, res } = state.ll;
      if (m === 'll-parse') return Math.max(1, state.llFrames.length);
      if (m === 'll-first') return res.firstRounds.length;
      if (m === 'll-follow') return res.followRounds.length;
      if (m === 'll-select' || m === 'll-table') return g.prods.length + 1;
      return 1;
    } else {
      if (!state.lr || state.lr.error) return 1;
      if (m === 'lr-parse') return Math.max(1, state.lrFrames.length);
      if (m === 'lr-dfa' || m === 'lr-table') return state.lr.lr.states.length;
      return 1;
    }
  }

  /* ------------------------------------------------------------------
   * 代码区渲染与 1~3 行精确红框定位
   * ------------------------------------------------------------------ */
  function renderCode() {
    const snip = CS.SNIPPETS[state.mod] || CS.SNIPPETS['ll-parse'];
    const code = snip[state.lang] || snip.cpp;
    const lines = code.split('\n');
    $('#code-inner').innerHTML = `<div class="code-hl-box" id="code-hl-box" style="display:none"></div>` +
      lines.map((ln, idx) => `<div class="code-line"><span class="ln-no">${idx + 1}</span><span class="ln-code">${CS.highlightLine(state.lang, ln)}</span></div>`).join('');
  }

  function highlightCodeKey(key) {
    const snip = CS.SNIPPETS[state.mod];
    const box = $('#code-hl-box');
    if (!snip || !box) return;
    const range = snip.map && snip.map[key] && snip.map[key][state.lang];
    if (!range) { box.style.display = 'none'; return; }
    const [s, e] = range;
    const LH = 22, PAD = 8;
    const top = PAD + (s - 1) * LH - 1;
    const height = (e - s + 1) * LH + 2;
    box.style.display = 'block';
    box.style.top = top + 'px';
    box.style.height = height + 'px';
    const viewer = $('#code-viewer');
    const vt = viewer.scrollTop, vb = vt + viewer.clientHeight;
    if (top < vt + 24 || top + height > vb - 24) {
      viewer.scrollTo({ top: Math.max(0, top - viewer.clientHeight / 3), behavior: 'smooth' });
    }
  }

  function setWatch(entries) {
    const el = $('#watch-body');
    if (!entries || !entries.length) { el.innerHTML = '<span style="opacity:.7">暂无变量</span>'; return; }
    el.innerHTML = entries.map(([k, v]) => `<div><span class="wk">${esc(k)}</span> = <span class="wv">${esc(v)}</span></div>`).join('');
  }

  /* ------------------------------------------------------------------
   * 渲染当前步骤
   * ------------------------------------------------------------------ */
  function renderStep(resetCamera = false) {
    const k = state.step, m = state.mod;
    const pct = state.total > 1 ? ((k + 1) / state.total) * 100 : 100;
    $('#progress-fill').style.width = pct.toFixed(1) + '%';
    $('#progress-text').textContent = `${k + 1}/${state.total}`;
    $('#mod-title').textContent = MOD_META[m].title;
    updateVerdict();

    if (m === 'design') {
      BP.renderArchitecture(stage, resetCamera);
      setWatch([['版本', '12.2 微步演示版'], ['语言支持', 'C/C++ & Python'], ['核心引擎', 'LL(1) + LR(0)/SLR(1)']]);
      $('#caption-box').innerHTML = '系统采用 <b>算法核心与视图解耦</b> 设计，右侧代码按 <b>1~3 行微步</b> 与画布动画实时联动';
      highlightCodeKey('all');
      syncBottomTables();
      return;
    }

    if (m.startsWith('ll-')) {
      if (state.ll.error) {
        $('#bp-stage').innerHTML = `<div style="color:#fecaca;padding:40px;text-align:center">文法解析错误：${esc(state.ll.error)}</div>`;
        setWatch([['error', state.ll.error]]);
        $('#caption-box').textContent = '请点击下方“自定义输入”修正产生式格式';
        return;
      }
      const { g, res, parse } = state.ll;
      if (m === 'll-parse') {
        if (!res.isLL1) {
          BP.renderSelectOrTable(stage, g, res, g.prods.length, 'table', resetCamera);
          setWatch([['isLL1', 'false'], ['冲突数', `${res.conflicts.length} 处`]]);
          $('#caption-box').innerHTML = '当前文法 <b>不是 LL(1) 文法</b>，请点击下方 <b>一键消除左递归/左因子</b> 后再演示';
          highlightCodeKey('errorTable');
        } else {
          const frame = state.llFrames[k];
          BP.renderLLParse(stage, g, parse, frame, resetCamera);
          setWatch(frame.watch);
          $('#caption-box').innerHTML = frame.caption;
          highlightCodeKey(frame.codeKey);
        }
      } else if (m === 'll-first') {
        const r = res.firstRounds[k];
        BP.renderSetRounds(stage, g, res.firstRounds, k, 'FIRST 集不动点迭代', resetCamera);
        const added = g.nts.filter(A => r.added[A].length).map(A => [`+FIRST(${A})`, `{${r.added[A].join(', ')}}`]);
        setWatch([['round', `${k + 1}/${res.firstRounds.length}`], ['changed', added.length ? 'true' : 'false'], ...added]);
        $('#caption-box').innerHTML = added.length ? `第 <b>${k + 1}</b> 轮扫描所有产生式，新增元素以 <b>金色</b> 标出` : `所有 FIRST 集不再增大 ⇒ 达到不动点 ✔`;
        highlightCodeKey(added.length ? 'iterate' : 'done');
      } else if (m === 'll-follow') {
        const r = res.followRounds[k];
        BP.renderSetRounds(stage, g, res.followRounds, k, 'FOLLOW 集不动点迭代', resetCamera);
        const added = g.nts.filter(A => r.added[A].length).map(A => [`+FOLLOW(${A})`, `{${r.added[A].join(', ')}}`]);
        setWatch([['stage', r.init ? '初始化' : `第 ${k} 轮`], ['changed', added.length ? 'true' : 'false'], ...added]);
        $('#caption-box').innerHTML = r.init ? `初始化：将 <b>#</b> 加入开始符号 <b>FOLLOW(${esc(g.start)})</b>` : added.length ? `第 <b>${k}</b> 轮扩展 FOLLOW 集，新增元素以 <b>金色</b> 标出` : '所有 FOLLOW 集不再增大 ⇒ 收敛 ✔';
        highlightCodeKey(r.init ? 'init' : added.length ? 'iterate' : 'done');
      } else if (m === 'll-select') {
        BP.renderSelectOrTable(stage, g, res, k, 'select', resetCamera);
        if (k < g.prods.length) {
          const p = g.prods[k], s = res.select[p.id];
          setWatch([['产生式', C.prodText(g, p)], ['FIRST(α)', `{${s.firstAlpha.join(', ')}}`], ['α ⇒* ε', String(s.nullable)], ['SELECT', `{${s.set.join(', ')}}`]]);
          $('#caption-box').innerHTML = s.nullable ? `产生式 <b>${esc(C.prodText(g, p))}</b> 可推 ε，并入 <b>FOLLOW(${esc(p.left)})</b>` : `产生式 <b>${esc(C.prodText(g, p))}</b> 不可空，SELECT = FIRST(α)`;
          highlightCodeKey(s.nullable ? 'nullable' : 'nonNull');
        } else {
          setWatch([['结论', res.isLL1 ? '是 LL(1) 文法' : '非 LL(1) 文法'], ['冲突数', String(res.conflicts.length)]]);
          $('#caption-box').innerHTML = res.isLL1 ? '✔ 同一非终结符各候选式 SELECT 集两两不相交 ⇒ <b>LL(1) 文法</b>' : `✕ 存在 <b>${res.conflicts.length}</b> 处 SELECT 集相交`;
          highlightCodeKey('verify');
        }
      } else if (m === 'll-table') {
        BP.renderSelectOrTable(stage, g, res, k, 'table', resetCamera);
        if (k < g.prods.length) {
          const p = g.prods[k], s = res.select[p.id];
          setWatch([['产生式', C.prodText(g, p)], ['行 A', p.left], ['填入列', s.set.join(', ')]]);
          $('#caption-box').innerHTML = `对 a ∈ {<b>${esc(s.set.join(', '))}</b>}，填入 <b>M[${esc(p.left)}, a] = ${esc(C.prodText(g, p))}</b>`;
          highlightCodeKey('fill');
        } else {
          setWatch([['冲突数', String(res.conflicts.length)], ['状态', res.isLL1 ? '构造完成 ✔' : '存在冲突 ✕']]);
          $('#caption-box').innerHTML = res.isLL1 ? '✔ 预测分析表 <b>M[A, a]</b> 构造完成且无冲突' : '✕ 分析表存在多重定义（红色单元格）';
          highlightCodeKey(res.isLL1 ? 'done' : 'conflict');
        }
      } else if (m === 'll-grammar') {
        BP.renderGrammarOverview(stage, g, res, resetCamera);
        setWatch([['开始符号', g.start], ['VN', g.nts.join(', ')], ['VT', g.ts.join(', ')]]);
        $('#caption-box').innerHTML = '已自动拆分候选式并识别 <b>VN / VT</b>；可在下方自定义任意文法';
        highlightCodeKey(res.leftRec.direct.length || res.leftRec.indirect.length ? 'parse' : 'done');
      }
    } else {
      if (state.lr.error) {
        $('#bp-stage').innerHTML = `<div style="color:#fecaca;padding:40px;text-align:center">文法解析错误：${esc(state.lr.error)}</div>`;
        return;
      }
      const { g, lr, parse } = state.lr;
      if (m === 'lr-parse') {
        if (!lr.ok) {
          BP.renderLRTable(stage, g, lr, 0, resetCamera);
          setWatch([['模式', lr.mode], ['冲突数', String(lr.conflicts.length)]]);
          $('#caption-box').innerHTML = `当前 <b>${lr.mode}</b> 存在冲突，请切换为 <b>SLR(1)</b>`;
          highlightCodeKey('error');
        } else {
          const frame = state.lrFrames[k];
          BP.renderLRParse(stage, g, lr, parse, frame, resetCamera);
          setWatch(frame.watch);
          $('#caption-box').innerHTML = frame.caption;
          highlightCodeKey(frame.codeKey);
        }
      } else if (m === 'lr-dfa') {
        BP.renderLRDFA(stage, g, lr, k, resetCamera);
        const S = lr.states[k];
        setWatch([['状态', `I${S.id} (${k + 1}/${lr.states.length})`], ['核心项目', S.kernel.map(it => C.itemText(g, lr, it)).join(' ; ')]]);
        $('#caption-box').innerHTML = k === 0 ? `构造初始项目集 <b>I0 = CLOSURE({${esc(lr.aug)}→·${esc(g.start)}})</b>` : `由 GO 函数扩展得到状态 <b>I${S.id}</b>`;
        highlightCodeKey(k === 0 ? 'init' : k === lr.states.length - 1 ? 'done' : 'expand');
      } else if (m === 'lr-table') {
        BP.renderLRTable(stage, g, lr, k, resetCamera);
        const S = lr.states[k], hasRed = S.items.some(it => it.d === lr.prods[it.p].right.length);
        setWatch([['模式', lr.mode === 'LR0' ? 'LR(0)' : 'SLR(1)'], ['状态行', `I${S.id}`], ['含归约项', String(hasRed)]]);
        $('#caption-box').innerHTML = `填充状态 <b>I${S.id}</b> 的 ACTION / GOTO 行`;
        highlightCodeKey(hasRed ? 'reduce' : 'shift');
      }
    }
    syncBottomTables();
  }

  function updateVerdict() {
    const pill = $('#verdict-pill');
    if (state.mod === 'design') { pill.className = 'verdict-pill ok'; pill.textContent = '✔ LL(1) & LR 双引擎'; return; }
    if (state.mod.startsWith('ll-')) {
      if (!state.ll || state.ll.error) { pill.className = 'verdict-pill err'; pill.textContent = '✕ 文法有误'; return; }
      const ok = state.ll.res.isLL1;
      pill.className = 'verdict-pill ' + (ok ? 'ok' : 'err');
      pill.textContent = ok ? '✔ LL(1) 文法' : '✕ 非 LL(1) 文法';
    } else {
      if (!state.lr || state.lr.error) { pill.className = 'verdict-pill err'; pill.textContent = '✕ 文法有误'; return; }
      const lr = state.lr.lr;
      pill.className = 'verdict-pill ' + (lr.ok ? 'ok' : 'err');
      pill.textContent = lr.ok ? `✔ ${lr.mode === 'LR0' ? 'LR(0)' : 'SLR(1)'} 无冲突` : `✕ ${lr.mode} 有冲突`;
    }
  }

  /* ------------------------------------------------------------------
   * 底部操作栏（支持自定义文法 + 自定义句子）
   * ------------------------------------------------------------------ */
  function renderBottomOp() {
    const panel = $('#op-panel');
    const isLR = state.mod.startsWith('lr-');
    if (state.opTab === 'run') {
      const presets = isLR ? LR_PRESETS : LL_PRESETS;
      const curIdx = isLR ? state.lrPreset : state.llPreset;
      const sent = isLR ? state.lrSentence : state.llSentence;
      panel.innerHTML = `<div class="op-row">
        <select class="op-select" id="op-preset">${presets.map((p, i) => `<option value="${i}" ${i === curIdx ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
        <input class="op-input" id="op-sent" value="${esc(sent)}" placeholder="自定义输入句子，如 i*i+i#" style="width:165px"/>
        <button class="op-btn primary" id="op-run">▶ 运行并播放</button>
        <button class="op-btn" id="op-custom-btn">✎ 自定义文法</button>
        ${isLR
          ? `<button class="op-btn ${state.lrMode === 'auto' ? 'active' : ''}" data-lrm="auto">自动</button>
             <button class="op-btn ${state.lrMode === 'LR0' ? 'active' : ''}" data-lrm="LR0">LR(0)</button>
             <button class="op-btn ${state.lrMode === 'SLR1' ? 'active' : ''}" data-lrm="SLR1">SLR(1)</button>`
          : `<button class="op-btn" id="op-transform">⚙ 消除左递归/左因子</button>`}
      </div>`;
      $('#op-preset').onchange = e => {
        const idx = +e.target.value;
        if (isLR) { state.lrPreset = idx; state.lrGrammarText = LR_PRESETS[idx].g; state.lrSentence = LR_PRESETS[idx].s; }
        else { state.llPreset = idx; state.llGrammarText = LL_PRESETS[idx].g; state.llSentence = LL_PRESETS[idx].s; }
        refreshAll(true);
      };
      const doRun = () => {
        if (isLR) state.lrSentence = $('#op-sent').value;
        else state.llSentence = $('#op-sent').value;
        refreshAll(false);
        play();
      };
      $('#op-run').onclick = doRun;
      $('#op-sent').onkeydown = e => { if (e.key === 'Enter') doRun(); };
      $('#op-custom-btn').onclick = () => switchOpTab('grammar');
      if (isLR) {
        panel.querySelectorAll('[data-lrm]').forEach(b => b.onclick = () => { state.lrMode = b.dataset.lrm; refreshAll(true); });
      } else {
        $('#op-transform').onclick = () => {
          try {
            const g = C.parseGrammar(state.llGrammarText);
            const t = C.transformForLL1(g);
            if (!t.log.length) { $('#caption-box').textContent = '当前文法不含左递归与左公因子，无需变换'; return; }
            state.llGrammarText = C.grammarToText(t.g);
            refreshAll(true);
            $('#caption-box').innerHTML = `✔ 已自动变换文法：<b>${esc(t.log.join('；'))}</b>`;
          } catch (err) { $('#caption-box').textContent = '变换失败：' + err.message; }
        };
      }
    } else if (state.opTab === 'grammar') {
      const txt = isLR ? state.lrGrammarText : state.llGrammarText;
      const sent = isLR ? state.lrSentence : state.llSentence;
      panel.innerHTML = `<div style="display:grid;grid-template-columns:1.4fr 1fr;gap:10px;align-items:start">
        <div>
          <div style="font-size:12px;color:var(--muted);margin-bottom:4px">自定义文法 G（每行一条，候选式用 | 分隔，ε 可写 ε 或 @）</div>
          <textarea class="op-textarea" id="op-gtext" spellcheck="false">${esc(txt)}</textarea>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px">
          <div>
            <div style="font-size:12px;color:var(--muted);margin-bottom:4px">自定义待分析句子（末尾自动补 #）</div>
            <input class="op-input" id="op-gsent" value="${esc(sent)}" style="width:100%" placeholder="例如：i+i*i#"/>
          </div>
          <div class="op-row">
            <button class="op-btn primary" id="op-apply-g">▶ 应用自定义输入并播放</button>
            <button class="op-btn" id="op-reset-g">恢复默认</button>
          </div>
          <div id="op-custom-msg" style="font-size:12px;color:var(--muted)">支持现场输入任意测试文法与句子进行演示</div>
        </div>
      </div>`;
      const applyCustom = () => {
        const gVal = $('#op-gtext').value;
        const sVal = $('#op-gsent').value;
        try {
          C.parseGrammar(gVal); // 先校验
          if (isLR) { state.lrGrammarText = gVal; state.lrSentence = sVal; }
          else { state.llGrammarText = gVal; state.llSentence = sVal; }
          refreshAll(false);
          $('#op-custom-msg').innerHTML = '<span style="color:#10b981;font-weight:600">✔ 自定义文法与句子已生效</span>';
          play();
        } catch (err) {
          $('#op-custom-msg').innerHTML = `<span style="color:#ef4444;font-weight:600">✕ ${esc(err.message)}</span>`;
        }
      };
      $('#op-apply-g').onclick = applyCustom;
      $('#op-gsent').onkeydown = e => { if (e.key === 'Enter') applyCustom(); };
      $('#op-reset-g').onclick = () => {
        if (isLR) { state.lrGrammarText = LR_PRESETS[0].g; state.lrSentence = LR_PRESETS[0].s; state.lrPreset = 0; }
        else { state.llGrammarText = LL_PRESETS[0].g; state.llSentence = LL_PRESETS[0].s; state.llPreset = 0; }
        refreshAll(true);
      };
    } else if (state.opTab === 'table') {
      renderMiniMatrix(panel, isLR);
    } else if (state.opTab === 'steps') {
      renderMiniSteps(panel, isLR);
    }
  }

  function switchOpTab(tab) {
    state.opTab = tab;
    document.querySelectorAll('.op-tab').forEach(x => x.classList.toggle('active', x.dataset.op === tab));
    renderBottomOp();
  }

  function renderMiniMatrix(panel, isLR) {
    if (!isLR) {
      if (!state.ll || state.ll.error) { panel.innerHTML = '暂无数据'; return; }
      const { g, res } = state.ll;
      panel.innerHTML = `<table class="mini-tbl" id="mini-mat"><thead><tr><th>M[A,a]</th>${res.cols.map(a => `<th>${esc(a)}</th>`).join('')}</tr></thead><tbody>` +
        g.nts.map(A => `<tr><th>${esc(A)}</th>${res.cols.map(a => {
          const e = res.table[A][a];
          return `<td data-a="${esc(A)}" data-t="${esc(a)}" class="${e.length > 1 ? 'conf' : ''}">${e.length ? e.map(id => esc(C.prodText(g, g.prods[id]))).join('<br>') : '·'}</td>`;
        }).join('')}</tr>`).join('') + `</tbody></table>`;
    } else {
      if (!state.lr || state.lr.error) { panel.innerHTML = '暂无数据'; return; }
      const { lr } = state.lr, nts = lr.nts.slice(1);
      panel.innerHTML = `<table class="mini-tbl" id="mini-mat"><thead><tr><th>状态</th>${lr.terms.map(a => `<th>${esc(a)}</th>`).join('')}${nts.map(A => `<th>${esc(A)}</th>`).join('')}</tr></thead><tbody>` +
        lr.states.map(S => `<tr><th>${S.id}</th>${lr.terms.map(a => {
          const e = lr.action[S.id][a];
          return `<td data-s="${S.id}" data-t="${esc(a)}" class="${e.length > 1 ? 'conf' : ''}">${e.length ? e.map(C.actText).join('/') : '·'}</td>`;
        }).join('')}${nts.map(A => { const v = lr.go[S.id][A]; return `<td data-s="${S.id}" data-t="${esc(A)}">${v === undefined ? '·' : v}</td>`; }).join('')}</tr>`).join('') + `</tbody></table>`;
    }
    syncBottomTables();
  }

  function renderMiniSteps(panel, isLR) {
    if (!isLR) {
      if (!state.ll || !state.ll.parse) { panel.innerHTML = '当前文法无法生成 LL(1) 分析步骤'; return; }
      const { g, parse } = state.ll;
      panel.innerHTML = `<table class="mini-tbl" id="mini-steps"><thead><tr><th>步</th><th class="l">分析栈</th><th>剩余输入</th><th class="l">所用产生式 / 动作</th></tr></thead><tbody>` +
        parse.steps.map((s, i) => `<tr class="clickable" data-i="${i}"><td>${i + 1}</td><td class="l">${esc(s.stack.join(''))}</td><td>${esc(s.input.join(''))}</td><td class="l">${s.type === 'expand' ? esc(C.prodText(g, g.prods[s.pid])) : s.type === 'match' ? `匹配 ${esc(s.X)}` : s.type === 'accept' ? '接受 ✔' : '出错 ✕'}</td></tr>`).join('') + `</tbody></table>`;
    } else {
      if (!state.lr || !state.lr.parse) { panel.innerHTML = '当前文法无法生成 LR 分析步骤'; return; }
      const { parse } = state.lr;
      panel.innerHTML = `<table class="mini-tbl" id="mini-steps"><thead><tr><th>步</th><th class="l">状态栈</th><th class="l">符号栈</th><th>输入串</th><th>ACTION</th><th>GOTO</th></tr></thead><tbody>` +
        parse.steps.map((s, i) => `<tr class="clickable" data-i="${i}"><td>${i + 1}</td><td class="l">${s.states.join(' ')}</td><td class="l">${esc(s.syms.join(''))}</td><td>${esc(s.input.join(''))}</td><td>${s.type === 'error' ? 'error' : s.act}</td><td>${s.type === 'reduce' ? s.to : ''}</td></tr>`).join('') + `</tbody></table>`;
    }
    panel.querySelectorAll('#mini-steps tr[data-i]').forEach(tr => tr.onclick = () => {
      pause();
      const macroIdx = +tr.dataset.i;
      const frames = isLR ? state.lrFrames : state.llFrames;
      const target = frames.findIndex(f => f.macroIdx === macroIdx);
      if (target >= 0) goStep(target);
    });
    syncBottomTables();
  }

  function syncBottomTables() {
    const k = state.step;
    const mat = $('#mini-mat');
    if (mat) {
      mat.querySelectorAll('td').forEach(td => td.classList.remove('hit', 'goto'));
      if (state.mod === 'll-parse' && state.llFrames[k] && state.llFrames[k].cell) {
        const c = state.llFrames[k].cell;
        const td = [...mat.querySelectorAll('td[data-a]')].find(el => el.dataset.a === c[0] && el.dataset.t === c[1]);
        td && td.classList.add('hit');
      } else if (state.mod === 'lr-parse' && state.lrFrames[k]) {
        const f = state.lrFrames[k];
        if (f.cell) { const td = [...mat.querySelectorAll('td[data-s]')].find(el => el.dataset.s === String(f.cell[0]) && el.dataset.t === f.cell[1]); td && td.classList.add('hit'); }
        if (f.gotoCell) { const td2 = [...mat.querySelectorAll('td[data-s]')].find(el => el.dataset.s === String(f.gotoCell[0]) && el.dataset.t === f.gotoCell[1]); td2 && td2.classList.add('goto'); }
      }
    }
    const stbl = $('#mini-steps');
    if (stbl && (state.mod === 'll-parse' || state.mod === 'lr-parse')) {
      const f = state.mod === 'll-parse' ? state.llFrames[k] : state.lrFrames[k];
      const curMacro = f ? f.macroIdx : -1;
      stbl.querySelectorAll('tr[data-i]').forEach(tr => {
        const cur = +tr.dataset.i === curMacro;
        tr.classList.toggle('cur', cur);
        if (cur) tr.scrollIntoView({ block: 'nearest' });
      });
    }
  }

  /* ------------------------------------------------------------------
   * 播放器控制（自然流畅的微步节奏：900ms/微步）
   * ------------------------------------------------------------------ */
  function goStep(i, resetCamera = false) {
    state.step = Math.max(0, Math.min(state.total - 1, i));
    renderStep(resetCamera);
  }

  function play() {
    if (state.total <= 1) return;
    if (state.step >= state.total - 1) goStep(0);
    pause();
    $('#btn-play').textContent = '⏸ 暂停';
    state.timer = setInterval(() => {
      if (state.step >= state.total - 1) pause();
      else goStep(state.step + 1);
    }, 920 / state.speed);
  }

  function pause() {
    if (state.timer) clearInterval(state.timer);
    state.timer = null;
    $('#btn-play').textContent = '▶ 播放';
  }

  function refreshAll(rerenderOp = true) {
    pause();
    computeAll();
    state.total = getTotalSteps();
    state.step = 0;
    renderCode();
    if (rerenderOp) renderBottomOp();
    renderStep(true);
  }

  function switchModule(mod) {
    state.mod = mod;
    document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.mod === mod));
    refreshAll(true);
  }

  /* ------------------------------------------------------------------
   * 事件绑定
   * ------------------------------------------------------------------ */
  document.querySelectorAll('.nav-item').forEach(b => b.onclick = () => switchModule(b.dataset.mod));
  $('#btn-demo-ll').onclick = () => { state.llPreset = 0; state.llGrammarText = LL_PRESETS[0].g; state.llSentence = LL_PRESETS[0].s; switchModule('ll-parse'); };
  $('#btn-demo-lr').onclick = () => { state.lrPreset = 0; state.lrGrammarText = LR_PRESETS[0].g; state.lrSentence = LR_PRESETS[0].s; switchModule('lr-parse'); };

  $('#btn-collapse').onclick = () => {
    const m = $('#left-menu');
    m.classList.toggle('collapsed');
    $('#btn-collapse').textContent = m.classList.contains('collapsed') ? '>|' : '|<';
  };
  $('#btn-theme').onclick = () => {
    document.body.classList.toggle('dark');
    $('#btn-theme').textContent = document.body.classList.contains('dark') ? '☀ 亮色' : '◐ 暗色';
  };

  document.querySelectorAll('.lang-btn').forEach(b => b.onclick = () => {
    state.lang = b.dataset.lang;
    document.querySelectorAll('.lang-btn').forEach(x => x.classList.toggle('active', x === b));
    renderCode();
    renderStep(false);
  });
  document.querySelectorAll('.op-tab').forEach(b => b.onclick = () => switchOpTab(b.dataset.op));

  $('#btn-play').onclick = () => (state.timer ? pause() : play());
  $('#btn-prev').onclick = () => { pause(); goStep(state.step - 1); };
  $('#btn-next').onclick = () => { pause(); goStep(state.step + 1); };
  $('#sel-speed').onchange = e => { state.speed = +e.target.value; if (state.timer) play(); };
  $('#progress-pill').onclick = e => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    pause();
    goStep(Math.round(ratio * (state.total - 1)));
  };

  $('#btn-zoom-in').onclick = () => stage.zoomBy(1.18);
  $('#btn-zoom-out').onclick = () => stage.zoomBy(0.84);
  $('#btn-reset-view').onclick = () => stage.reset();
  $('#btn-fullscreen').onclick = () => {
    const box = $('#blueprint-box');
    if (!document.fullscreenElement) box.requestFullscreen && box.requestFullscreen();
    else document.exitFullscreen && document.exitFullscreen();
  };

  (() => {
    const sp = $('#splitter'), ws = $('#workspace'), pc = $('#pane-canvas');
    let dragging = false;
    sp.addEventListener('pointerdown', e => { dragging = true; sp.classList.add('dragging'); e.preventDefault(); });
    window.addEventListener('pointermove', e => {
      if (!dragging) return;
      const rect = ws.getBoundingClientRect();
      const pct = Math.max(38, Math.min(76, ((e.clientX - rect.left) / rect.width) * 100));
      pc.style.width = pct.toFixed(1) + '%';
    });
    window.addEventListener('pointerup', () => { dragging = false; sp.classList.remove('dragging'); });
  })();

  document.addEventListener('keydown', e => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); pause(); goStep(state.step + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); pause(); goStep(state.step - 1); }
    else if (e.key === ' ') { e.preventDefault(); state.timer ? pause() : play(); }
    else if (e.key === 'Home') { e.preventDefault(); pause(); goStep(0); }
    else if (e.key === 'End') { e.preventDefault(); pause(); goStep(state.total - 1); }
  });

  refreshAll(true);
})();
