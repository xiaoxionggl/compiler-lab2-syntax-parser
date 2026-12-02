/* design.js —— “设计思路”页面的静态内容 */
window.DESIGN_HTML = `
<div class="card sec" style="animation-delay:.05s">
  <div class="sec-h"><div class="badge">1</div><div><h2>系统总体架构</h2><div class="sub">算法层与界面层完全解耦：core.js 只做计算，render.js / app.js 只做展示</div></div></div>
  <div class="arch">
    <div class="box"><b>输入层</b><small>文法文本 / 句子</small></div><div class="arrow">➜</div>
    <div class="box"><b>文法解析模块</b><small>parseGrammar<br>符号切分 · 编号</small></div><div class="arrow">➜</div>
    <div class="box"><b>文法变换模块</b><small>消除左递归<br>提取左公因子</small></div><div class="arrow">➜</div>
    <div class="box"><b>分析表构造</b><small>LL(1)：FIRST/FOLLOW/SELECT<br>LR：CLOSURE/GO/DFA</small></div><div class="arrow">➜</div>
    <div class="box"><b>总控驱动程序</b><small>parseLL1 / parseLR<br>记录每一步快照</small></div><div class="arrow">➜</div>
    <div class="box"><b>可视化层</b><small>表格 · 栈 · 语法树<br>DFA · 单步播放器</small></div>
  </div>
  <p>设计要点：驱动程序在运行时把<b>每一步的完整状态</b>（栈内容、剩余输入、所用动作、查表位置、伪代码行号、语法树结点出生时刻）记录为“快照数组”，
  界面层只需根据步骤号 k 渲染第 k 个快照，因而可以任意前进、后退、跳转与自动播放，真实还原分析器的运行过程。</p>
  <div class="tbl-wrap"><table class="tbl">
    <tr><th class="l">文件</th><th class="l">职责</th></tr>
    <tr><td class="l mono">js/core.js</td><td class="l">核心算法：文法解析、文法变换、FIRST/FOLLOW/SELECT、LL(1) 判定与分析表、预测分析、LR(0)/SLR(1) 项目集与分析表、LR 总控程序</td></tr>
    <tr><td class="l mono">js/render.js</td><td class="l">通用可视化组件：语法树布局与绘制（自顶向下/自底向上）、DFA 布局与绘制、单步播放器</td></tr>
    <tr><td class="l mono">js/app.js</td><td class="l">页面逻辑：组织 7 个 LL(1) 步骤与 4 个 LR 步骤的展示，联动高亮</td></tr>
    <tr><td class="l mono">test/test_core.js</td><td class="l">用 Node.js 对核心算法做自动化测试（测试数据 1~4）</td></tr>
  </table></div>
</div>

<div class="card sec" style="animation-delay:.1s">
  <div class="sec-h"><div class="badge">2</div><div><h2>核心数据结构</h2><div class="sub">统一的文法表示是各模块之间的接口</div></div></div>
<pre class="block">Grammar = {
  start : 'E',                         // 开始符号
  nts   : ['E', "E'", 'T', "T'", 'F'],  // 非终结符 VN（有序）
  ts    : ['+', '*', '(', ')', 'i'],    // 终结符 VT
  prods : [ { id: 0, left: 'E', right: ['T', "E'"] },
            { id: 2, left: "E'", right: [] },   // right 为空数组表示 ε 产生式
            ... ]
}
LL1Result = { first: {A: Set}, follow: {A: Set}, select: [{pid, set}],
              table: { A: { a: [pid...] } },   // 预测分析表 M[A,a]，长度 > 1 即冲突
              firstRounds / followRounds       // 每一轮迭代的快照，用于展示求解过程 }
LRResult  = { prods(拓广后), states: [{id, kernel, items:[{p, d}]}],   // 项目 = (产生式号, 圆点位置)
              trans: [{from, sym, to}],                                  // DFA 转移
              action: [ { a: [{type:'s'|'r'|'acc', v}] } ], go: [ { A: j } ] }
Step      = { stack, input, ip, type, text, cell, lines, ... }          // 分析过程的单步快照
TreeNode  = { id, sym, parent, children, born /*出生步骤*/, matched }   // 语法树结点</pre>
</div>

<div class="card sec" style="animation-delay:.15s">
  <div class="sec-h"><div class="badge">3</div><div><h2>LL(1) 部分的算法设计</h2><div class="sub">FIRST → FOLLOW → SELECT → 判定 → 分析表 → 预测分析</div></div></div>
  <div class="grid2">
<div><h3>FIRST / FOLLOW：不动点迭代</h3>
<pre class="block">repeat
  changed := false
  for 每条产生式 A → Y1 Y2 … Yk do
    S := FIRST(Y1 Y2 … Yk)   // 逐个符号累加，遇到不可空符号即停
    if S ⊄ FIRST(A) then FIRST(A) ∪= S; changed := true
until not changed

FOLLOW(S) := {#}
repeat
  for 每条产生式 A → α B β do
    FOLLOW(B) ∪= FIRST(β) − {ε}
    if ε ∈ FIRST(β) then FOLLOW(B) ∪= FOLLOW(A)
until 所有 FOLLOW 集不再变化</pre>
<p>每一轮迭代后保存快照，界面中“迭代过程”视图可以看到每个集合在第几轮加入了哪些元素，直观体现收敛过程。</p>
</div>
<div><h3>预测分析流程</h3>
  <div class="flow">
    <div class="f">初始化：栈 = #S，ip 指向首符号</div><div class="a">↓</div>
    <div class="f dec">取栈顶 X 与当前符号 a</div><div class="a">↓</div>
    <div class="f ok">X = a = #  ⇒  接受</div><div class="a">↓ 否</div>
    <div class="f dec">X 是终结符？ 是：X = a 则弹栈、ip 前进，否则出错</div><div class="a">↓ 否</div>
    <div class="f dec">查 M[X, a]：有产生式 X→Y1…Yk？</div><div class="a">↓ 是</div>
    <div class="f">弹出 X，Yk…Y1 逆序入栈，为 X 创建子结点</div><div class="a">↓</div>
    <div class="f no">M[X, a] 为空 ⇒ 报错，指出期望的符号</div>
  </div>
  <p>语法树与分析栈同步：栈中每个元素都携带它对应的树结点指针，推导时为该结点挂上子结点，匹配时把叶子标记为“已匹配”。</p>
</div>
  </div>
  <h3>文法变换（扩展功能）</h3>
  <p><b>消除左递归：</b>按非终结符顺序 A<sub>1</sub>…A<sub>n</sub>，把 A<sub>i</sub>→A<sub>j</sub>γ (j&lt;i) 中的 A<sub>j</sub> 用其候选式代入（处理间接左递归），再把 A→Aα|β 改写为 A→βA'，A'→αA'|ε，最后删除不可达符号。
  <b>提取左公因子：</b>把同一非终结符中首符号相同的候选式分组，求最长公共前缀 δ，改写为 A→δA'，A'→β<sub>1</sub>|β<sub>2</sub>|…，重复直到没有公共前缀。</p>
</div>

<div class="card sec" style="animation-delay:.2s">
  <div class="sec-h"><div class="badge">4</div><div><h2>LR 部分的算法设计</h2><div class="sub">拓广文法 → 项目集规范族 → ACTION/GOTO → 总控程序</div></div></div>
  <div class="grid2">
<div><h3>项目集规范族（DFA）构造</h3>
<pre class="block">项目 = (产生式编号 p, 圆点位置 d)
CLOSURE(I):
  repeat 对 I 中每个 A→α·Bβ，把所有 B→·γ 加入 I
  until I 不再增大
GO(I, X) = CLOSURE({ A→αX·β | A→α·Xβ ∈ I })

C := { CLOSURE({S'→·S}) }
for C 中每个未处理的 I, 每个圆点后的符号 X do
  J := GO(I, X)
  若 J 不在 C 中（按核心项目集合判重）则加入 C
  记录转移 I —X→ J</pre></div>
<div><h3>分析表与冲突处理</h3>
<pre class="block">A→α·aβ ∈ Ik, GO(Ik,a)=Ij   ⇒ ACTION[k,a] = sj
A→α· ∈ Ik（第 j 条产生式）
   LR(0) : 对所有 a ∈ VT∪{#}   ⇒ ACTION[k,a] = rj
   SLR(1): 仅对 a ∈ FOLLOW(A)   ⇒ ACTION[k,a] = rj
S'→S· ∈ Ik                  ⇒ ACTION[k,#] = acc
GO(Ik, A) = Ij              ⇒ GOTO[k,A]  = j</pre>
<p>“自动”模式先构造 LR(0) 表，若出现移进-归约或归约-归约冲突则自动改用 SLR(1)，并在界面中说明冲突位置；单元格存放动作列表，长度大于 1 即为冲突，以红色标出。</p></div>
  </div>
  <h3>LR 总控程序（与实验指导书算法一致）</h3>
  <p>状态栈、符号栈、语法树结点栈三者同步进出：移进时新建叶子结点；按 A→β 归约时弹出 |β| 个结点作为新结点 A 的孩子，再按 GOTO 表压入新状态——语法树因此自底向上逐步“长”出来，与 DFA 中状态迁移的高亮同步展示。</p>
</div>

<div class="card sec" style="animation-delay:.25s">
  <div class="sec-h"><div class="badge">5</div><div><h2>小组分工建议（与模块接口对应）</h2><div class="sub">可按实际情况填写到实验报告中</div></div></div>
  <div class="tbl-wrap"><table class="tbl">
    <tr><th>角色</th><th class="l">负责内容</th><th class="l">对应接口</th></tr>
    <tr><td>组长</td><td class="l">总体规划、数据结构与接口设计、文法解析与变换、联调与测试</td><td class="l mono">parseGrammar, transformForLL1, test_core.js</td></tr>
    <tr><td>组员 1</td><td class="l">FIRST / FOLLOW / SELECT 集求解与 LL(1) 判定</td><td class="l mono">computeFirst, computeFollow, analyzeLL1</td></tr>
    <tr><td>组员 2</td><td class="l">预测分析表、表驱动预测分析、语法树构造</td><td class="l mono">analyzeLL1.table, parseLL1</td></tr>
    <tr><td>组员 3</td><td class="l">LR 项目集 / 分析表 / 总控程序、可视化前端</td><td class="l mono">buildLR, parseLR, render.js</td></tr>
  </table></div>
</div>`;
