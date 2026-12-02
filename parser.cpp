/* ============================================================================
 * 编译原理实验二：设计与实现一个语法编译器（LL(1) & LR(0)/SLR(1) 独立 C++17 版）
 *   支持编译命令：g++ -std=c++17 -O2 parser.cpp -o parser
 *   功能覆盖：
 *     1. LL(1)：文法解析、FIRST / FOLLOW / SELECT 集、LL(1) 判定、
 *               预测分析表 M[A,a]、表驱动预测分析步骤与自顶向下语法树输出
 *     2. LR   ：拓广文法、CLOSURE / GO 项目集规范族、LR(0)/SLR(1) 自动判定与
 *               ACTION/GOTO 分析表、LR 总控分析步骤与自底向上语法树输出
 *     3. 交互菜单：内置模板测试数据 1~4 + 支持自定义文法与句子输入
 * ============================================================================ */
#include <algorithm>
#include <iomanip>
#include <iostream>
#include <map>
#include <set>
#include <sstream>
#include <stack>
#include <string>
#include <tuple>
#include <vector>

using namespace std;

const string EPS = "ε";
const string END_MARK = "#";

/* ----------------------------------------------------------------------------
 * 一、核心数据结构
 * ---------------------------------------------------------------------------- */
struct Production {
    int id;
    string left;
    vector<string> right; // 空 vector 表示 ε 产生式
};

struct Grammar {
    string start;
    vector<string> nts;          // 非终结符 VN（有序）
    vector<string> ts;           // 终结符 VT（有序）
    vector<Production> prods;

    bool isNT(const string &s) const {
        return find(nts.begin(), nts.end(), s) != nts.end();
    }
};

struct TreeNode {
    string sym;
    vector<TreeNode *> children;
    explicit TreeNode(const string &s) : sym(s) {}
    ~TreeNode() {
        for (auto *c : children) delete c;
    }
};

/* ----------------------------------------------------------------------------
 * 二、辅助工具与文法解析
 * ---------------------------------------------------------------------------- */
string trim(const string &s) {
    size_t l = s.find_first_not_of(" \t\r\n");
    if (l == string::npos) return "";
    size_t r = s.find_last_not_of(" \t\r\n");
    return s.substr(l, r - l + 1);
}

bool isEpsToken(const string &t) {
    return t == EPS || t == "@" || t == "eps" || t == "epsilon";
}

string joinSyms(const vector<string> &arr) {
    if (arr.empty()) return EPS;
    string res;
    for (const auto &s : arr) res += s;
    return res;
}

string prodText(const Production &p) {
    return p.left + "->" + joinSyms(p.right);
}

void printTree(const TreeNode *node, const string &prefix = "", bool isLast = true) {
    if (!node) return;
    cout << prefix << (isLast ? "└── " : "├── ") << node->sym << "\n";
    string nextPrefix = prefix + (isLast ? "    " : "│   ");
    for (size_t i = 0; i < node->children.size(); ++i) {
        printTree(node->children[i], nextPrefix, i + 1 == node->children.size());
    }
}

vector<string> tokenizeBody(const string &rawBody, const vector<string> &lefts) {
    string body = trim(rawBody);
    if (body.empty() || isEpsToken(body)) return {};
    // 若含空格则按空格切分
    if (body.find(' ') != string::npos || body.find('\t') != string::npos) {
        stringstream ss(body);
        vector<string> out;
        string tok;
        while (ss >> tok) {
            if (!isEpsToken(tok)) out.push_back(tok);
        }
        return out;
    }
    // 否则按已知非终结符最长匹配 + 连续撇号绑定切分
    vector<string> sorted = lefts;
    sort(sorted.begin(), sorted.end(), [](const string &a, const string &b) {
        return a.size() > b.size();
    });
    vector<string> out;
    size_t i = 0;
    while (i < body.size()) {
        // 跳过 UTF-8 的 ε (0xCE 0xB5)
        if (body.compare(i, EPS.size(), EPS) == 0) {
            i += EPS.size();
            continue;
        }
        bool matched = false;
        for (const auto &L : sorted) {
            if (body.compare(i, L.size(), L) == 0 &&
                (i + L.size() >= body.size() || body[i + L.size()] != '\'')) {
                out.push_back(L);
                i += L.size();
                matched = true;
                break;
            }
        }
        if (matched) continue;
        string c(1, body[i++]);
        while (i < body.size() && body[i] == '\'') c.push_back(body[i++]);
        if (!isEpsToken(c)) out.push_back(c);
    }
    return out;
}

Grammar parseGrammar(const vector<string> &lines) {
    vector<pair<string, string>> raw;
    vector<string> lefts;
    for (string line : lines) {
        line = trim(line);
        if (line.empty()) continue;
        size_t arrow = line.find("->");
        if (arrow == string::npos) continue;
        string left = trim(line.substr(0, arrow));
        string rhs = line.substr(arrow + 2);
        if (find(lefts.begin(), lefts.end(), left) == lefts.end()) {
            lefts.push_back(left);
        }
        raw.push_back({left, rhs});
    }

    Grammar g;
    if (lefts.empty()) return g;
    g.start = lefts[0];
    g.nts = lefts;

    int pid = 0;
    for (const auto &item : raw) {
        const string &L = item.first;
        const string &rhs = item.second;
        size_t start = 0;
        while (start <= rhs.size()) {
            size_t bar = rhs.find('|', start);
            string alt = (bar == string::npos) ? rhs.substr(start) : rhs.substr(start, bar - start);
            vector<string> body = tokenizeBody(alt, lefts);
            g.prods.push_back({pid++, L, body});
            if (bar == string::npos) break;
            start = bar + 1;
        }
    }
    for (const auto &p : g.prods) {
        for (const auto &s : p.right) {
            if (!g.isNT(s) && find(g.ts.begin(), g.ts.end(), s) == g.ts.end()) {
                g.ts.push_back(s);
            }
        }
    }
    return g;
}

vector<string> tokenizeSentence(const Grammar &g, const string &input) {
    string s = trim(input);
    vector<string> toks;
    if (s.find(' ') != string::npos) {
        stringstream ss(s);
        string t;
        while (ss >> t) toks.push_back(t);
    } else {
        vector<string> ts = g.ts;
        ts.push_back(END_MARK);
        sort(ts.begin(), ts.end(), [](const string &a, const string &b) {
            return a.size() > b.size();
        });
        size_t i = 0;
        while (i < s.size()) {
            bool ok = false;
            for (const auto &t : ts) {
                if (s.compare(i, t.size(), t) == 0) {
                    toks.push_back(t);
                    i += t.size();
                    ok = true;
                    break;
                }
            }
            if (!ok) toks.push_back(string(1, s[i++]));
        }
    }
    if (toks.empty() || toks.back() != END_MARK) toks.push_back(END_MARK);
    return toks;
}

/* ----------------------------------------------------------------------------
 * 三、LL(1) 算法：FIRST / FOLLOW / SELECT / 判定 / 预测分析表 / 表驱动分析
 * ---------------------------------------------------------------------------- */
set<string> firstOfSeq(const Grammar &g, const vector<string> &seq,
                       const map<string, set<string>> &FIRST) {
    set<string> res;
    for (const auto &X : seq) {
        if (!g.isNT(X)) {
            res.insert(X);
            return res;
        }
        const auto &fx = FIRST.at(X);
        for (const auto &t : fx) {
            if (t != EPS) res.insert(t);
        }
        if (!fx.count(EPS)) return res;
    }
    res.insert(EPS);
    return res;
}

map<string, set<string>> computeFirst(const Grammar &g) {
    map<string, set<string>> F;
    for (const auto &A : g.nts) F[A] = {};
    bool changed = true;
    while (changed) {
        changed = false;
        for (const auto &p : g.prods) {
            auto fs = firstOfSeq(g, p.right, F);
            for (const auto &x : fs) {
                if (F[p.left].insert(x).second) changed = true;
            }
        }
    }
    return F;
}

map<string, set<string>> computeFollow(const Grammar &g, const map<string, set<string>> &F) {
    map<string, set<string>> Fo;
    for (const auto &A : g.nts) Fo[A] = {};
    Fo[g.start].insert(END_MARK);
    bool changed = true;
    while (changed) {
        changed = false;
        for (const auto &p : g.prods) {
            for (size_t i = 0; i < p.right.size(); ++i) {
                const string &B = p.right[i];
                if (!g.isNT(B)) continue;
                vector<string> beta(p.right.begin() + i + 1, p.right.end());
                auto fb = firstOfSeq(g, beta, F);
                for (const auto &x : fb) {
                    if (x != EPS && Fo[B].insert(x).second) changed = true;
                }
                if (fb.count(EPS)) {
                    for (const auto &x : Fo[p.left]) {
                        if (Fo[B].insert(x).second) changed = true;
                    }
                }
            }
        }
    }
    return Fo;
}

void printSet(const set<string> &s) {
    cout << "{ ";
    bool first = true;
    for (const auto &x : s) {
        if (!first) cout << ", ";
        cout << x;
        first = false;
    }
    cout << " }";
}

void runLL1Demo(const Grammar &g, const string &sentence) {
    cout << "\n==================== LL(1) 语法分析器 ====================\n";
    cout << "开始符号: " << g.start << " | 产生式数: " << g.prods.size() << "\n";
    for (const auto &p : g.prods) {
        cout << "  (" << (p.id + 1) << ") " << prodText(p) << "\n";
    }

    auto FIRST = computeFirst(g);
    auto FOLLOW = computeFollow(g, FIRST);

    cout << "\n[1] FIRST 集:\n";
    for (const auto &A : g.nts) {
        cout << "  FIRST(" << setw(2) << left << A << ") = ";
        printSet(FIRST[A]);
        cout << "\n";
    }

    cout << "\n[2] FOLLOW 集:\n";
    for (const auto &A : g.nts) {
        cout << "  FOLLOW(" << setw(2) << left << A << ") = ";
        printSet(FOLLOW[A]);
        cout << "\n";
    }

    vector<set<string>> SELECT(g.prods.size());
    cout << "\n[3] SELECT 集:\n";
    for (const auto &p : g.prods) {
        auto fa = firstOfSeq(g, p.right, FIRST);
        set<string> sel;
        for (const auto &x : fa) if (x != EPS) sel.insert(x);
        if (fa.count(EPS)) {
            for (const auto &x : FOLLOW[p.left]) sel.insert(x);
        }
        SELECT[p.id] = sel;
        cout << "  SELECT(" << setw(9) << left << prodText(p) << ") = ";
        printSet(sel);
        cout << "\n";
    }

    // LL(1) 判定与预测分析表构造
    bool isLL1 = true;
    vector<string> cols = g.ts;
    cols.push_back(END_MARK);
    map<string, map<string, vector<int>>> M;
    for (const auto &p : g.prods) {
        for (const auto &a : SELECT[p.id]) {
            M[p.left][a].push_back(p.id);
            if (M[p.left][a].size() > 1) isLL1 = false;
        }
    }

    cout << "\n[4] LL(1) 判定结果: " << (isLL1 ? "✔ 是 LL(1) 文法" : "✕ 不是 LL(1) 文法（存在冲突）") << "\n";
    cout << "\n[5] 预测分析表 M[A, a]:\n  " << setw(7) << left << "M[A,a]";
    for (const auto &a : cols) cout << setw(11) << left << a;
    cout << "\n  " << string(7 + 11 * cols.size(), '-') << "\n";
    for (const auto &A : g.nts) {
        cout << "  " << setw(7) << left << A;
        for (const auto &a : cols) {
            const auto &v = M[A][a];
            if (v.empty()) cout << setw(11) << left << ".";
            else {
                string cell;
                for (size_t i = 0; i < v.size(); ++i) {
                    if (i) cell += "/";
                    cell += prodText(g.prods[v[i]]);
                }
                cout << setw(11) << left << cell;
            }
        }
        cout << "\n";
    }
    if (!isLL1) return;

    // [6] 表驱动预测分析 + 自顶向下建树
    auto tokens = tokenizeSentence(g, sentence);
    cout << "\n[6] 句子 \"" << joinSyms(tokens) << "\" 的预测分析步骤:\n";
    cout << "  " << setw(6) << left << "步骤" << setw(14) << left << "分析栈"
         << setw(14) << right << "剩余输入串" << "   所用产生式 / 动作\n";

    TreeNode *root = new TreeNode(g.start);
    vector<pair<string, TreeNode *>> st = {{END_MARK, nullptr}, {g.start, root}};
    size_t ip = 0;
    int step = 1;
    bool accepted = false;

    while (!st.empty() && step <= 200) {
        string stStr, inStr;
        for (const auto &e : st) stStr += e.first;
        for (size_t j = ip; j < tokens.size(); ++j) inStr += tokens[j];

        auto top = st.back();
        string X = top.first, a = tokens[ip];
        cout << "  " << setw(6) << left << step++ << setw(14) << left << stStr
             << setw(14) << right << inStr << "   ";

        if (X == END_MARK && a == END_MARK) {
            cout << "接受 (accept) ✔\n";
            accepted = true;
            break;
        } else if (!g.isNT(X)) {
            if (X == a) {
                cout << "匹配 \"" << X << "\"，弹栈并 ip 前进\n";
                st.pop_back();
                ip++;
            } else {
                cout << "出错：终结符 \"" << X << "\" 与 \"" << a << "\" 不匹配 ✕\n";
                break;
            }
        } else {
            const auto &ent = M[X][a];
            if (ent.empty()) {
                cout << "出错：M[" << X << ", " << a << "] 为空 ✕\n";
                break;
            }
            const auto &p = g.prods[ent[0]];
            cout << prodText(p) << "\n";
            st.pop_back();
            if (p.right.empty()) {
                top.second->children.push_back(new TreeNode(EPS));
            } else {
                vector<TreeNode *> kids;
                for (const auto &sym : p.right) {
                    TreeNode *child = new TreeNode(sym);
                    top.second->children.push_back(child);
                    kids.push_back(child);
                }
                for (int i = (int)kids.size() - 1; i >= 0; --i) {
                    st.push_back({p.right[i], kids[i]});
                }
            }
        }
    }

    if (accepted) {
        cout << "\n[7] 构造的自顶向下语法树:\n";
        printTree(root);
    }
    delete root;
}

/* ----------------------------------------------------------------------------
 * 四、选作：LR(0) / SLR(1) 项目集规范族、分析表与总控程序
 * ---------------------------------------------------------------------------- */
struct Item {
    int p, d;
    bool operator<(const Item &o) const { return p != o.p ? p < o.p : d < o.d; }
    bool operator==(const Item &o) const { return p == o.p && d == o.d; }
};

struct Action {
    char type; // 's', 'r', 'a'(acc)
    int val;
    bool operator==(const Action &o) const { return type == o.type && val == o.val; }
};

string actionText(const Action &a) {
    if (a.type == 'a') return "acc";
    return string(1, a.type) + to_string(a.val);
}

void runLRDemo(const Grammar &g, const string &sentence) {
    cout << "\n==================== LR(0) / SLR(1) 语法分析器 ====================\n";
    string aug = g.start + "'";
    while (g.isNT(aug)) aug += "'";
    vector<Production> prods;
    prods.push_back({0, aug, {g.start}});
    for (size_t i = 0; i < g.prods.size(); ++i) {
        prods.push_back({(int)i + 1, g.prods[i].left, g.prods[i].right});
    }
    vector<string> nts = {aug};
    nts.insert(nts.end(), g.nts.begin(), g.nts.end());
    auto isN = [&](const string &s) { return find(nts.begin(), nts.end(), s) != nts.end(); };

    auto closure = [&](vector<Item> items) {
        set<Item> seen(items.begin(), items.end());
        for (size_t i = 0; i < items.size(); ++i) {
            const auto &p = prods[items[i].p];
            if (items[i].d < (int)p.right.size()) {
                const string &B = p.right[items[i].d];
                if (isN(B)) {
                    for (const auto &q : prods) {
                        if (q.left == B) {
                            Item ni{q.id, 0};
                            if (seen.insert(ni).second) items.push_back(ni);
                        }
                    }
                }
            }
        }
        return items;
    };

    vector<vector<Item>> states;
    map<set<Item>, int> stateIndex;
    vector<tuple<int, string, int>> trans;

    auto addState = [&](const vector<Item> &kernel) {
        set<Item> key(kernel.begin(), kernel.end());
        auto it = stateIndex.find(key);
        if (it != stateIndex.end()) return it->second;
        int id = (int)states.size();
        stateIndex[key] = id;
        states.push_back(closure(kernel));
        return id;
    };

    addState({{0, 0}});
    for (size_t i = 0; i < states.size(); ++i) {
        vector<string> syms;
        for (const auto &it : states[i]) {
            const auto &p = prods[it.p];
            if (it.d < (int)p.right.size()) {
                const string &X = p.right[it.d];
                if (find(syms.begin(), syms.end(), X) == syms.end()) syms.push_back(X);
            }
        }
        for (const auto &X : syms) {
            vector<Item> k;
            for (const auto &it : states[i]) {
                const auto &p = prods[it.p];
                if (it.d < (int)p.right.size() && p.right[it.d] == X) {
                    k.push_back({it.p, it.d + 1});
                }
            }
            int to = addState(k);
            trans.push_back({(int)i, X, to});
        }
    }

    cout << "[1] LR(0) 项目集规范族（共 " << states.size() << " 个状态）:\n";
    for (size_t i = 0; i < states.size(); ++i) {
        cout << "  I" << i << ": ";
        for (size_t j = 0; j < states[i].size(); ++j) {
            if (j) cout << " ;  ";
            const auto &it = states[i][j];
            const auto &p = prods[it.p];
            cout << p.left << "->";
            for (int k = 0; k <= (int)p.right.size(); ++k) {
                if (k == it.d) cout << "·";
                if (k < (int)p.right.size()) cout << p.right[k];
            }
        }
        cout << "\n";
    }

    vector<string> terms = g.ts;
    terms.push_back(END_MARK);
    auto FIRST = computeFirst(g);
    auto FOLLOW = computeFollow(g, FIRST);

    auto buildTable = [&](bool useSLR1,
                          vector<map<string, vector<Action>>> &ACTION,
                          vector<map<string, int>> &GOTO) {
        ACTION.assign(states.size(), {});
        GOTO.assign(states.size(), {});
        auto addAct = [](vector<Action> &cell, Action a) {
            if (find(cell.begin(), cell.end(), a) == cell.end()) cell.push_back(a);
        };
        for (const auto &e : trans) {
            int u = get<0>(e), v = get<2>(e);
            const string &X = get<1>(e);
            if (isN(X)) GOTO[u][X] = v;
            else addAct(ACTION[u][X], {'s', v});
        }
        for (size_t i = 0; i < states.size(); ++i) {
            for (const auto &it : states[i]) {
                const auto &p = prods[it.p];
                if (it.d < (int)p.right.size()) continue;
                if (p.id == 0) addAct(ACTION[i][END_MARK], {'a', 0});
                else {
                    if (!useSLR1) {
                        for (const auto &a : terms) addAct(ACTION[i][a], {'r', p.id});
                    } else {
                        for (const auto &a : FOLLOW[p.left]) addAct(ACTION[i][a], {'r', p.id});
                    }
                }
            }
        }
        int conflicts = 0;
        for (size_t i = 0; i < states.size(); ++i)
            for (const auto &a : terms)
                if (ACTION[i][a].size() > 1) conflicts++;
        return conflicts;
    };

    vector<map<string, vector<Action>>> ACTION;
    vector<map<string, int>> GOTO;
    bool useSLR1 = false;
    int conflicts = buildTable(false, ACTION, GOTO);
    if (conflicts > 0) {
        useSLR1 = true;
        conflicts = buildTable(true, ACTION, GOTO);
    }

    cout << "\n[2] 构造的 " << (useSLR1 ? "SLR(1)" : "LR(0)") << " 分析表（冲突数=" << conflicts << "）:\n  "
         << setw(6) << left << "状态";
    for (const auto &a : terms) cout << setw(7) << left << a;
    for (const auto &A : g.nts) cout << setw(6) << left << A;
    cout << "\n  " << string(6 + 7 * terms.size() + 6 * g.nts.size(), '-') << "\n";
    for (size_t i = 0; i < states.size(); ++i) {
        cout << "  " << setw(6) << left << i;
        for (const auto &a : terms) {
            const auto &c = ACTION[i][a];
            if (c.empty()) cout << setw(7) << left << ".";
            else {
                string s;
                for (size_t k = 0; k < c.size(); ++k) { if (k) s += "/"; s += actionText(c[k]); }
                cout << setw(7) << left << s;
            }
        }
        for (const auto &A : g.nts) {
            if (GOTO[i].count(A)) cout << setw(6) << left << GOTO[i][A];
            else cout << setw(6) << left << ".";
        }
        cout << "\n";
    }
    if (conflicts > 0) {
        cout << "✕ 分析表存在冲突，无法进行确定分析。\n";
        return;
    }

    // [3] LR 总控分析程序（严格对照实验指导书算法）+ 自底向上语法树
    auto tokens = tokenizeSentence(g, sentence);
    cout << "\n[3] 句子 \"" << joinSyms(tokens) << "\" 的 LR 分析步骤:\n";
    cout << "  " << setw(5) << left << "步" << setw(18) << left << "状态栈"
         << setw(12) << left << "符号栈" << setw(12) << right << "输入串"
         << "   " << setw(8) << left << "ACTION" << "GOTO\n";

    vector<int> stateSt = {0};
    vector<string> symSt = {END_MARK};
    vector<TreeNode *> treeSt = {nullptr};
    size_t ip = 0;
    int step = 1;
    bool accepted = false;

    while (step <= 200) {
        int S = stateSt.back();
        string a = tokens[ip];
        string stStr, syStr, inStr;
        for (size_t j = 0; j < stateSt.size(); ++j) { if (j) stStr += " "; stStr += to_string(stateSt[j]); }
        for (const auto &x : symSt) syStr += x;
        for (size_t j = ip; j < tokens.size(); ++j) inStr += tokens[j];

        cout << "  " << setw(5) << left << step++ << setw(18) << left << stStr
             << setw(12) << left << syStr << setw(12) << right << inStr << "   ";

        const auto &cell = ACTION[S][a];
        if (cell.empty()) {
            cout << "error ✕\n";
            break;
        }
        Action act = cell[0];
        if (act.type == 's') {
            cout << setw(8) << left << actionText(act) << "\n";
            stateSt.push_back(act.val);
            symSt.push_back(a);
            treeSt.push_back(new TreeNode(a));
            ip++;
        } else if (act.type == 'r') {
            const auto &p = prods[act.val];
            size_t k = p.right.size();
            vector<TreeNode *> kids;
            if (k == 0) kids.push_back(new TreeNode(EPS));
            else {
                kids.assign(treeSt.end() - k, treeSt.end());
                stateSt.resize(stateSt.size() - k);
                symSt.resize(symSt.size() - k);
                treeSt.resize(treeSt.size() - k);
            }
            int S2 = stateSt.back();
            int G = GOTO[S2][p.left];
            cout << setw(8) << left << actionText(act) << G << "  (" << prodText(p) << ")\n";
            stateSt.push_back(G);
            symSt.push_back(p.left);
            TreeNode *parent = new TreeNode(p.left);
            parent->children = kids;
            treeSt.push_back(parent);
        } else {
            cout << "acc ✔\n";
            accepted = true;
            break;
        }
    }

    if (accepted && treeSt.back()) {
        cout << "\n[4] 构造的自底向上语法树:\n";
        printTree(treeSt.back());
    }
    for (auto *n : treeSt) delete n;
}

/* ----------------------------------------------------------------------------
 * 五、主菜单（支持模板测试数据 1~4 + 自定义文法与句子）
 * ---------------------------------------------------------------------------- */
int main() {
    while (true) {
        cout << "\n===========================================================\n"
             << "  编译原理实验二：语法分析器（C++17 独立命令行版）\n"
             << "  [1] 模板测试数据 1 & 2（LL(1) 表达式文法 + i*i+i#）\n"
             << "  [2] 模板测试数据 3 & 4（LR(0) G[S] + abbcde#）\n"
             << "  [3] 扩展测试：左递归表达式文法（自动 SLR(1) + i*i+i#）\n"
             << "  [4] 自定义输入（任意文法与句子）\n"
             << "  [0] 退出\n"
             << "请选择: ";
        int choice = 0;
        if (!(cin >> choice)) break;
        cin.ignore();
        if (choice == 0) break;

        if (choice == 1) {
            Grammar g = parseGrammar({"E->TE'", "E'->+TE'|ε", "T->FT'", "T'->*FT'|ε", "F->(E)|i"});
            runLL1Demo(g, "i*i+i#");
        } else if (choice == 2) {
            Grammar g = parseGrammar({"S->aAcBe", "A->b", "A->Ab", "B->d"});
            runLRDemo(g, "abbcde#");
        } else if (choice == 3) {
            Grammar g = parseGrammar({"E->E+T|T", "T->T*F|F", "F->(E)|i"});
            runLRDemo(g, "i*i+i#");
        } else if (choice == 4) {
            cout << "请输入文法产生式（每行一条，空行结束；ε 可用 @ 表示）：\n";
            vector<string> lines;
            string ln;
            while (getline(cin, ln)) {
                if (trim(ln).empty()) break;
                lines.push_back(ln);
            }
            if (lines.empty()) continue;
            Grammar g = parseGrammar(lines);
            cout << "请输入待分析句子（如 i*i+i#）：";
            string sent;
            getline(cin, sent);
            cout << "选择分析方式（1=LL(1), 2=LR(0)/SLR(1)）：";
            int mode = 1;
            cin >> mode;
            if (mode == 1) runLL1Demo(g, sent);
            else runLRDemo(g, sent);
        }
    }
    return 0;
}
