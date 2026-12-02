/* =====================================================================
 * code_snippets.js —— C/C++ 与 Python 双语言代码 + 精确到 1~3 行的微步映射
 * ===================================================================== */
(function (root) {
  'use strict';

  const KW = {
    cpp: new Set(['void','int','bool','char','string','auto','const','struct','class','vector','map','set','stack','pair','if','else','for','while','do','return','break','continue','true','false','nullptr','NULL']),
    py:  new Set(['def','class','if','elif','else','for','while','in','not','and','or','return','break','continue','True','False','None','set','dict','list','len','reversed'])
  };

  function esc(s) {
    return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  function highlightLine(lang, line) {
    const kws = KW[lang] || KW.cpp;
    let comment = '', code = line;
    const cIdx = lang === 'py' ? line.indexOf('#') : line.indexOf('//');
    if (cIdx >= 0) {
      const before = line.slice(0, cIdx);
      if (((before.match(/['"]/g) || []).length) % 2 === 0) {
        code = before;
        comment = line.slice(cIdx);
      }
    }
    const tokens = [];
    const re = /('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|\b\d+\b|\b[A-Za-z_]\w*\b)/g;
    let last = 0, m;
    while ((m = re.exec(code))) {
      if (m.index > last) tokens.push(esc(code.slice(last, m.index)));
      const tok = m[0];
      if (tok[0] === "'" || tok[0] === '"') tokens.push(`<span class="tok-str">${esc(tok)}</span>`);
      else if (/^\d+$/.test(tok)) tokens.push(`<span class="tok-num">${tok}</span>`);
      else if (kws.has(tok)) tokens.push(`<span class="tok-kw">${tok}</span>`);
      else if (code[m.index + tok.length] === '(') tokens.push(`<span class="tok-fn">${esc(tok)}</span>`);
      else tokens.push(esc(tok));
      last = m.index + tok.length;
    }
    if (last < code.length) tokens.push(esc(code.slice(last)));
    if (comment) tokens.push(`<span class="tok-cm">${esc(comment)}</span>`);
    return tokens.join('') || '&nbsp;';
  }

  /* ------------------------------------------------------------------
   * 精简行宽（适配大屏与分栏，不横向裁切）+ 精确 1~3 行微步映射
   * ------------------------------------------------------------------ */
  const SNIPPETS = {
    'll-parse': {
      cpp: `// LL(1) 表驱动预测分析总控程序
bool LL1_Parse(Grammar &G, Table &M, vector<string> &w) {
    stack<Node*> st;
    Node* root = createNode(G.start);
    st.push(createNode("#"));
    st.push(root);
    int ip = 0;

    while (!st.empty()) {
        Node* top = st.top();
        string X = top->sym, a = w[ip];

        if (X == "#" && a == "#") {
            return true;               // 接受 (accept)
        }
        else if (!G.isNT(X)) {         // X 为终结符
            if (X == a) {
                st.pop(); ip++;        // 匹配并前移
                top->matched = true;
            } else {
                return false;          // 终结符不匹配
            }
        }
        else if (M.has(X, a)) {        // 查预测分析表
            Prod p = M.get(X, a);
            st.pop();                  // 弹出栈顶 X
            if (p.right.empty()) {
                addChild(top, "ε");    // 挂 ε 叶子
            } else {
                auto kids = addChildren(top, p.right);
                for (int i = kids.size()-1; i >= 0; i--)
                    st.push(kids[i]);  // 逆序压栈
            }
        }
        else {
            return false;              // M[X,a] 为空
        }
    }
    return false;
}`,
      py: `# LL(1) 表驱动预测分析总控程序
def ll1_parse(G, M, w):
    root = Node(G.start)
    stack = [Node('#'), root]
    ip = 0

    while stack:
        top = stack[-1]
        X, a = top.sym, w[ip]

        if X == '#' and a == '#':
            return True, root          # 接受 (accept)

        elif X not in G.nts:           # X 为终结符
            if X == a:
                stack.pop(); ip += 1   # 匹配并前移
                top.matched = True
            else:
                return False, root     # 终结符不匹配

        elif (X, a) in M:              # 查预测分析表
            p = M[(X, a)]
            stack.pop()                # 弹出栈顶 X
            if not p.right:
                top.add_child(Node('ε'))
            else:
                kids = top.add_children(p.right)
                for node in reversed(kids):
                    stack.append(node) # 逆序压栈
        else:
            return False, root         # M[X,a] 为空
    return False, root`,
      map: {
        init:       { cpp: [3, 7],   py: [3, 5] },
        peek:       { cpp: [10, 11], py: [8, 9] },
        accept:     { cpp: [13, 14], py: [11, 12] },
        matchCheck: { cpp: [16, 17], py: [14, 15] },
        matchPop:   { cpp: [18, 19], py: [16, 17] },
        lookup:     { cpp: [24, 25], py: [21, 22] },
        popNT:      { cpp: [26, 26], py: [23, 23] },
        addEps:     { cpp: [27, 28], py: [24, 25] },
        addKids:    { cpp: [30, 30], py: [27, 27] },
        pushKids:   { cpp: [31, 32], py: [28, 29] },
        errorMatch: { cpp: [20, 21], py: [18, 19] },
        errorTable: { cpp: [35, 36], py: [30, 31] }
      }
    },

    'll-first': {
      cpp: `// 求文法 G 的 FIRST 集（不动点迭代）
map<string, set<string>> computeFIRST(Grammar &G) {
    map<string, set<string>> FIRST;
    bool changed = true;

    while (changed) {
        changed = false;
        for (auto &p : G.prods) {
            bool allNull = true;
            for (auto &Y : p.right) {
                if (!G.isNT(Y)) {      // 遇终结符直接加入
                    changed |= insert(FIRST[p.left], Y);
                    allNull = false; break;
                }
                // 加入 FIRST(Y) - {ε}
                changed |= addNonEps(FIRST[p.left], FIRST[Y]);
                if (!FIRST[Y].count("ε")) {
                    allNull = false; break;
                }
            }
            if (allNull)               // 全部可空则加入 ε
                changed |= insert(FIRST[p.left], "ε");
        }
    }
    return FIRST;
}`,
      py: `# 求文法 G 的 FIRST 集（不动点迭代）
def compute_first(G):
    FIRST = {A: set() for A in G.nts}
    changed = True

    while changed:
        changed = False
        for p in G.prods:
            all_null = True
            for Y in p.right:
                if Y not in G.nts:     # 遇终结符直接加入
                    changed |= add_sym(FIRST[p.left], Y)
                    all_null = False; break
                # 加入 FIRST(Y) - {ε}
                changed |= add_non_eps(FIRST[p.left], FIRST[Y])
                if 'ε' not in FIRST[Y]:
                    all_null = False; break
            if all_null:               # 全部可空则加入 ε
                changed |= add_sym(FIRST[p.left], 'ε')
    return FIRST`,
      map: {
        init:    { cpp: [3, 4],   py: [3, 4] },
        iterate: { cpp: [15, 16], py: [14, 15] },
        done:    { cpp: [25, 25], py: [20, 20] }
      }
    },

    'll-follow': {
      cpp: `// 求文法 G 的 FOLLOW 集（不动点迭代）
map<string, set<string>> computeFOLLOW(Grammar &G, FirstMap &F) {
    map<string, set<string>> FOLLOW;
    FOLLOW[G.start].insert("#");       // 规则①：# ∈ FOLLOW(S)

    bool changed = true;
    while (changed) {
        changed = false;
        for (auto &p : G.prods) {      // 扫描 A -> α B β
            for (int i = 0; i < p.right.size(); i++) {
                string B = p.right[i];
                if (!G.isNT(B)) continue;
                auto fb = firstOfSeq(p.right, i + 1, F);
                // 规则②：FIRST(β) - {ε} ⊆ FOLLOW(B)
                changed |= addNonEps(FOLLOW[B], fb);
                // 规则③：若 β =>* ε，FOLLOW(A) ⊆ FOLLOW(B)
                if (fb.count("ε"))
                    changed |= addAll(FOLLOW[B], FOLLOW[p.left]);
            }
        }
    }
    return FOLLOW;
}`,
      py: `# 求文法 G 的 FOLLOW 集（不动点迭代）
def compute_follow(G, F):
    FOLLOW = {A: set() for A in G.nts}
    FOLLOW[G.start].add('#')           # 规则①：# ∈ FOLLOW(S)

    changed = True
    while changed:
        changed = False
        for p in G.prods:              # 扫描 A -> α B β
            for i, B in enumerate(p.right):
                if B not in G.nts: continue
                fb = first_of_seq(p.right[i + 1:], F)
                # 规则②：FIRST(β) - {ε} ⊆ FOLLOW(B)
                changed |= add_non_eps(FOLLOW[B], fb)
                # 规则③：若 β =>* ε，FOLLOW(A) ⊆ FOLLOW(B)
                if 'ε' in fb:
                    changed |= add_all(FOLLOW[B], FOLLOW[p.left])
    return FOLLOW`,
      map: {
        init:    { cpp: [4, 4],   py: [4, 4] },
        iterate: { cpp: [14, 18], py: [13, 17] },
        done:    { cpp: [22, 22], py: [18, 18] }
      }
    },

    'll-select': {
      cpp: `// 求 SELECT 集并判定是否为 LL(1) 文法
bool checkLL1(Grammar &G, FirstMap &F, FollowMap &Fo) {
    vector<set<string>> SELECT(G.prods.size());

    for (auto &p : G.prods) {
        auto fa = firstOfSeq(p.right, F);
        if (!fa.count("ε")) {
            SELECT[p.id] = fa;         // α 不可空
        } else {
            fa.erase("ε");             // α 可空：并入 FOLLOW(A)
            SELECT[p.id] = unionSet(fa, Fo[p.left]);
        }
    }
    // 判定：同一非终结符候选式 SELECT 两两不相交
    for (auto &A : G.nts)
        if (!pairwiseDisjoint(G.prodsOf(A), SELECT))
            return false;
    return true;
}`,
      py: `# 求 SELECT 集并判定是否为 LL(1) 文法
def check_ll1(G, F, Fo):
    SELECT = {}
    for p in G.prods:
        fa = first_of_seq(p.right, F)
        if 'ε' not in fa:
            SELECT[p.id] = fa          # α 不可空
        else:
            # α 可空：并入 FOLLOW(A)
            SELECT[p.id] = (fa - {'ε'}) | Fo[p.left]

    # 判定：同一非终结符候选式 SELECT 两两不相交
    for A in G.nts:
        if not pairwise_disjoint(G.prods_of(A), SELECT):
            return False, SELECT
    return True, SELECT`,
      map: {
        nonNull:  { cpp: [7, 8],   py: [6, 7] },
        nullable: { cpp: [10, 11], py: [9, 10] },
        verify:   { cpp: [15, 18], py: [13, 16] }
      }
    },

    'll-table': {
      cpp: `// 由 SELECT 集构造预测分析表 M[A, a]
Table buildLL1Table(Grammar &G, SelectList &SELECT) {
    Table M;
    for (auto &p : G.prods) {
        string A = p.left;
        for (auto &a : SELECT[p.id]) {
            M[A][a].push_back(p.id);   // 填入 M[A, a] = A -> α
            if (M[A][a].size() > 1)
                reportConflict(A, a);  // 多重定义冲突
        }
    }
    return M;
}`,
      py: `# 由 SELECT 集构造预测分析表 M[A, a]
def build_ll1_table(G, SELECT):
    M = init_table(G)
    for p in G.prods:
        A = p.left
        for a in SELECT[p.id]:
            M[A][a].append(p.id)       # 填入 M[A, a] = A -> α
            if len(M[A][a]) > 1:
                report_conflict(A, a)  # 多重定义冲突
    return M`,
      map: {
        fill:     { cpp: [6, 7],   py: [6, 7] },
        conflict: { cpp: [8, 9],   py: [8, 9] },
        done:     { cpp: [12, 12], py: [10, 10] }
      }
    },

    'll-grammar': {
      cpp: `// 消除直接左递归：A -> Aα | β  ==>  A -> βA', A' -> αA' | ε
void eliminateDirectLR(Grammar &G, string A) {
    vector<Body> alpha, beta;
    for (auto &b : G.rules[A]) {
        if (!b.empty() && b[0] == A) alpha.push_back(slice(b, 1));
        else beta.push_back(b);
    }
    if (alpha.empty()) return;

    string A2 = A + "'";               // 引入新非终结符 A'
    G.rules[A]  = appendSym(beta, A2);
    G.rules[A2] = appendSym(alpha, A2);
    G.rules[A2].push_back({});         // 加入 ε 产生式
}`,
      py: `# 消除直接左递归：A -> Aα | β  ==>  A -> βA', A' -> αA' | ε
def eliminate_direct_lr(G, A):
    alpha = [b[1:] for b in G.rules[A] if b and b[0] == A]
    beta  = [b for b in G.rules[A] if not b or b[0] != A]
    if not alpha: return

    A2 = A + "'"                       # 引入新非终结符 A'
    G.rules[A]  = [b + [A2] for b in beta]
    G.rules[A2] = [a + [A2] for a in alpha] + [[]]`,
      map: {
        parse: { cpp: [4, 6],  py: [3, 4] },
        done:  { cpp: [10, 13], py: [7, 9] }
      }
    },

    'lr-parse': {
      cpp: `// LR 语法分析总控程序（实验指导书参考算法）
bool LR_Parse(LRTable &T, vector<string> &w) {
    stack<int> stateSt; stack<string> symSt;
    stack<Node*> treeSt;
    stateSt.push(0); symSt.push("#");
    int ip = 0;

    while (true) {
        int S = stateSt.top();
        string a = w[ip];
        Action act = T.ACTION[S][a];

        if (act.type == SHIFT) {       // ACTION[S,a] = Sj
            stateSt.push(act.val);
            symSt.push(a);
            treeSt.push(createLeaf(a));
            ip++;                      // ip 前进
        }
        else if (act.type == REDUCE) { // ACTION[S,a] = rj
            Prod p = T.prods[act.val];
            int k = p.right.size();
            auto kids = popN(stateSt, symSt, treeSt, k);
            int S2 = stateSt.top();
            int G = T.GOTO[S2][p.left];
            stateSt.push(G);
            symSt.push(p.left);
            treeSt.push(createParent(p.left, kids));
        }
        else if (act.type == ACCEPT) { // ACTION[S,a] = acc
            return true;
        }
        else {
            return false;              // error
        }
    }
}`,
      py: `# LR 语法分析总控程序（实验指导书参考算法）
def lr_parse(T, w):
    state_st, sym_st, tree_st = [0], ['#'], [None]
    ip = 0

    while True:
        S = state_st[-1]
        a = w[ip]
        act = T.ACTION[S].get(a)

        if act and act.type == 's':    # ACTION[S,a] = Sj
            state_st.append(act.val)
            sym_st.append(a)
            tree_st.append(Node(a))
            ip += 1                    # ip 前进
        elif act and act.type == 'r':  # ACTION[S,a] = rj
            p = T.prods[act.val]
            k = len(p.right)
            kids = pop_n(state_st, sym_st, tree_st, k)
            S2 = state_st[-1]
            G = T.GOTO[S2][p.left]
            state_st.append(G)
            sym_st.append(p.left)
            tree_st.append(Node(p.left, kids))
        elif act and act.type == 'acc':
            return True, tree_st[-1]   # 成功
        else:
            return False, None         # error`,
      map: {
        init:       { cpp: [3, 6],   py: [3, 4] },
        peek:       { cpp: [9, 11],  py: [7, 9] },
        shiftCheck: { cpp: [13, 13], py: [11, 11] },
        shiftPush:  { cpp: [14, 16], py: [12, 14] },
        shiftAdv:   { cpp: [17, 17], py: [15, 15] },
        redCheck:   { cpp: [19, 21], py: [16, 18] },
        redPop:     { cpp: [22, 22], py: [19, 19] },
        redGoto:    { cpp: [23, 24], py: [20, 21] },
        redPush:    { cpp: [25, 27], py: [22, 24] },
        accept:     { cpp: [29, 30], py: [25, 26] },
        error:      { cpp: [32, 33], py: [27, 28] }
      }
    },

    'lr-dfa': {
      cpp: `// 构造 LR(0) 项目集规范族与 DFA
DFA buildLR0_DFA(Grammar &G) {
    // 拓广文法：S' -> S
    ItemSet I0 = CLOSURE({ Item(0, 0) });
    vector<ItemSet> C = { I0 };

    for (int i = 0; i < C.size(); i++) {
        for (auto &X : symbolsAfterDot(C[i])) {
            ItemSet J = GO(C[i], X);   // 求转移后闭包
            int to = findOrAdd(C, J);  // 判重并加入规范族
            addEdge(i, X, to);         // 记录 DFA 转移边
        }
    }
    return { C, edges };
}`,
      py: `# 构造 LR(0) 项目集规范族与 DFA
def build_lr0_dfa(G):
    # 拓广文法：S' -> S
    I0 = closure([(0, 0)])
    C, edges = [I0], []

    for i, I in enumerate(C):
        for X in symbols_after_dot(I):
            J = go(I, X)               # 求转移后闭包
            to = find_or_add(C, J)     # 判重并加入规范族
            edges.append((i, X, to))   # 记录 DFA 转移边
    return C, edges`,
      map: {
        init:   { cpp: [4, 5],   py: [4, 5] },
        expand: { cpp: [9, 11],  py: [9, 11] },
        done:   { cpp: [14, 14], py: [12, 12] }
      }
    },

    'lr-table': {
      cpp: `// 由 DFA 构造 LR(0) / SLR(1) 分析表
LRTable buildLRTable(DFA &dfa, FollowMap &Fo, bool slr1) {
    LRTable T;
    for (auto &e : dfa.edges) {
        if (isNT(e.sym)) T.GOTO[e.from][e.sym] = e.to;
        else T.ACTION[e.from][e.sym] = Shift(e.to);
    }
    for (auto &I : dfa.states) {
        for (auto &it : I.items) {
            if (it.dot < prods[it.p].right.size()) continue;
            if (it.p == 0) T.ACTION[I.id]["#"] = Accept();
            else {
                auto la = slr1 ? Fo[prods[it.p].left] : allTerms;
                for (auto &a : la) T.ACTION[I.id][a] = Reduce(it.p);
            }
        }
    }
    return T;
}`,
      py: `# 由 DFA 构造 LR(0) / SLR(1) 分析表
def build_lr_table(dfa, Fo, slr1=False):
    ACTION, GOTO = {}, {}
    for u, sym, v in dfa.edges:
        if is_nt(sym): GOTO[(u, sym)] = v
        else: ACTION[(u, sym)] = ('s', v)

    for I in dfa.states:
        for p, d in I.items:
            if d < len(prods[p].right): continue
            if p == 0: ACTION[(I.id, '#')] = ('acc', 0)
            else:
                la = Fo[prods[p].left] if slr1 else all_terms
                for a in la: ACTION[(I.id, a)] = ('r', p)
    return ACTION, GOTO`,
      map: {
        shift:  { cpp: [5, 6],   py: [5, 6] },
        reduce: { cpp: [13, 14], py: [13, 14] },
        done:   { cpp: [18, 18], py: [15, 15] }
      }
    },

    'design': {
      cpp: `// 实验二：语法分析器核心数据结构
struct Production {
    int id;
    string left;
    vector<string> right;  // 空数组表示 ε
};

struct Grammar {
    string start;          // 开始符号 S
    vector<string> nts;    // 非终结符 VN
    vector<string> ts;     // 终结符 VT
    vector<Production> prods;
};

struct TreeNode {
    int id; string sym;
    int parent; vector<int> children;
    int bornStep;          // 支持任意步微步动画回放
};`,
      py: `# 实验二：语法分析器核心数据结构
class Production:
    def __init__(self, pid, left, right):
        self.id = pid
        self.left = left
        self.right = right  # 空列表表示 ε

class Grammar:
    def __init__(self, start, nts, ts, prods):
        self.start = start  # 开始符号 S
        self.nts = nts      # 非终结符 VN
        self.ts = ts        # 终结符 VT
        self.prods = prods`,
      map: {
        all: { cpp: [8, 13], py: [8, 13] }
      }
    }
  };

  root.CodeSnippets = { SNIPPETS, highlightLine, esc };
})(window);
