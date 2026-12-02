// 核心算法自测：node test/test_core.js
const C = require('../实验二语法分析代码可视化展示12.2/js/core.js');
const assert = require('assert');

let g = C.parseGrammar("E->TE’\nE’->+TE’|ε\nT->FT’\nT’->*FT’|ε\n\nF->(E)|i");
console.log(g.nts, g.ts, g.prods.map(p => C.prodText(g, p)).join(' ; '));
let r = C.analyzeLL1(g);
console.log(r.firstSets, r.followSets, 'LL1=', r.isLL1, r.firstRounds.length, r.followRounds.length);
assert.deepStrictEqual(r.firstSets.E, ['(', 'i']);
assert.deepStrictEqual(r.followSets["T'"], ['+', ')', '#']);
assert(r.isLL1);
let pr = C.parseLL1(g, r, C.tokenizeSentence(g, 'i*i+i#'));
console.log(pr.status, pr.steps.length);
pr.steps.forEach(s => console.log(s.k, s.stack.join(''), s.input.join(''), s.type, s.pid));
assert.strictEqual(pr.status, 'accept');
assert.strictEqual(C.parseLL1(g, r, C.tokenizeSentence(g, 'i*+i#')).status, 'error');

let g2 = C.parseGrammar('E->E+T|T\nT->T*F|F\nF->(E)|i');
let t = C.transformForLL1(g2);
console.log(C.grammarToText(t.g), t.log);
assert(C.analyzeLL1(t.g).isLL1);

let g3 = C.parseGrammar('S->iEtS|iEtSeS|a\nE->b');
t = C.transformForLL1(g3);
console.log(C.grammarToText(t.g), C.analyzeLL1(t.g).conflicts);

let gi = C.parseGrammar('S->Aa|b\nA->Ac|Sd|ε');
t = C.transformForLL1(gi);
console.log('indirect:', C.grammarToText(t.g), t.log);

let g4 = C.parseGrammar('G[S]:(1)S -> a A c B e      (2)A->b      (3)A->Ab       (4)B -> d');
console.log(g4.prods.map(p => C.prodText(g4, p)));
let lr = C.buildLR(g4);
console.log(lr.mode, lr.states.length, lr.conflicts.length);
lr.states.forEach(s => console.log(s.id, s.items.map(it => C.itemText(g4, lr, it)).join('  ')));
let p = C.parseLR(g4, lr, C.tokenizeSentence(g4, 'abbcde#'));
p.steps.forEach(s => console.log(s.k, s.states.join(','), s.syms.join(''), s.input.join(''), s.act));
assert.strictEqual(p.status, 'accept');

let lr2 = C.buildLR(g2);
console.log(lr2.mode, lr2.states.length, lr2.conflicts.length, lr2.lr0Conflicts.length);
assert.strictEqual(C.parseLR(g2, lr2, C.tokenizeSentence(g2, 'i*i+i')).status, 'accept');
console.log('ALL TESTS PASSED');
