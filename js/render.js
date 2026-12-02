/* =====================================================================
 * render.js —— 通用可视化组件：语法树、LR 项目集 DFA、单步播放器
 * ===================================================================== */
(function () {
  'use strict';
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function chip(sym, nts, extra = '') {
    const cls = sym === 'ε' ? 'eps' : sym === '#' ? 'end' : nts && nts.includes(sym) ? 'nt' : 't';
    return `<span class="chip ${cls} ${extra}">${esc(sym)}</span>`;
  }
  const chips = (arr, nts, newOnes = []) =>
    `<div class="chips">${arr.map(s => chip(s, nts, newOnes.includes(s) ? 'new' : '')).join('')}</div>`;

  /* ---------------- 语法树（支持自顶向下 / 自底向上两种布局） ---------------- */
  function renderTree(box, nodes, k, opts = {}) {
    const vis = n => n.born <= k;
    const kidsOf = n => n.children.filter(c => vis(nodes[c]));
    const roots = nodes.filter(n => vis(n) && (n.parent == null || !vis(nodes[n.parent])));
    const pos = {};
    let slot = 0, maxD = 0;
    const height = {};
    const h = id => {
      if (height[id] != null) return height[id];
      const ks = kidsOf(nodes[id]);
      return (height[id] = ks.length ? 1 + Math.max(...ks.map(h)) : 0);
    };
    const H = roots.length ? Math.max(...roots.map(r => h(r.id))) : 0;
    function lay(id, d) {
      const ks = kidsOf(nodes[id]);
      const y = opts.bottomUp ? H - h(id) : d;
      maxD = Math.max(maxD, y);
      if (!ks.length) pos[id] = { x: slot++, y };
      else {
        ks.forEach(c => lay(c, d + 1));
        pos[id] = { x: (pos[ks[0]].x + pos[ks[ks.length - 1]].x) / 2, y };
      }
    }
    roots.forEach((r, i) => { if (i) slot += 0.4; lay(r.id, 0); });
    const DX = 56, DY = 74, PAD = 34;
    const W = Math.max(1, slot) * DX + PAD * 2 - DX + 40;
    const HH = (maxD + 1) * DY + PAD * 2 - DY + 20;
    const X = id => PAD + 20 + pos[id].x * DX, Y = id => PAD + 10 + pos[id].y * DY;
    let edges = '', ns = '';
    nodes.forEach(n => {
      if (!vis(n) || !pos[n.id]) return;
      kidsOf(n).forEach(c => {
        const isNew = nodes[c].born === k || n.born === k;
        const x1 = X(n.id), y1 = Y(n.id) + 18, x2 = X(c), y2 = Y(c) - 16;
        const my = (y1 + y2) / 2;
        edges += `<path class="tree-edge ${isNew ? 'new' : ''}" d="M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}"/>`;
      });
    });
    nodes.forEach(n => {
      if (!vis(n) || !pos[n.id]) return;
      const x = X(n.id), y = Y(n.id);
      const isNew = n.born === k;
      const matched = n.matched <= k;
      const pending = opts.topDown && n.isNT && !kidsOf(n).length;
      const fs = n.sym.length > 2 ? 11 : 15;
      let shape;
      if (n.isEps) shape = `<circle r="13" fill="rgba(203,213,225,.12)" stroke="rgba(203,213,225,.5)" stroke-dasharray="3 2"/>`;
      else if (n.isNT) shape = `<circle r="19" fill="${pending ? 'rgba(139,123,255,.08)' : 'rgba(139,123,255,.28)'}" stroke="#8b7bff" stroke-width="1.6" ${pending ? 'stroke-dasharray="4 3"' : ''}/>`;
      else shape = `<rect x="-17" y="-15" width="34" height="30" rx="8" fill="${matched || opts.bottomUp ? 'rgba(52,211,153,.25)' : 'rgba(34,197,217,.14)'}" stroke="${matched || opts.bottomUp ? '#34d399' : '#22c5d9'}" stroke-width="1.6"/>`;
      const ring = opts.focus === n.id ? `<circle r="26" fill="none" stroke="#fbbf24" stroke-width="2" stroke-dasharray="5 3"><animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="6s" repeatCount="indefinite"/></circle>` : '';
      const color = n.isEps ? '#cbd5e1' : n.isNT ? '#ebe8ff' : '#d1fae5';
      ns += `<g transform="translate(${x},${y})"><g class="tree-node ${isNew ? 'new' : ''}">${ring}${shape}<text text-anchor="middle" dy="5" font-size="${fs}" fill="${color}" font-weight="600">${esc(n.sym)}</text></g></g>`;
    });
    box.innerHTML = roots.length
      ? `<svg width="${W}" height="${HH}" viewBox="0 0 ${W} ${HH}" style="max-width:100%;height:auto">${edges}${ns}</svg>`
      : '<div style="padding:30px;text-align:center;color:#8f99bd">（暂无结点）</div>';
  }

  /* ---------------- LR 项目集规范族 DFA ---------------- */
  function layoutDFA(g, lr) {
    if (lr._layout) return lr._layout;
    const depth = new Array(lr.states.length).fill(-1);
    depth[0] = 0;
    const q = [0];
    while (q.length) {
      const s = q.shift();
      lr.trans.filter(t => t.from === s).forEach(t => { if (depth[t.to] < 0) { depth[t.to] = depth[s] + 1; q.push(t.to); } });
    }
    const cols = [];
    lr.states.forEach(S => { const d = Math.max(0, depth[S.id]); (cols[d] = cols[d] || []).push(S.id); });
    const boxes = lr.states.map(S => {
      const lines = S.items.map(it => Core.itemText(g, lr, it));
      const w = Math.max(70, ...lines.map(l => l.length * 7.9 + 22));
      return { id: S.id, lines, w, h: 26 + lines.length * 17 + 6, kernelN: S.kernel.length, items: S.items };
    });
    const GAPX = 78, GAPY = 26, PAD = 30;
    let x = PAD;
    const colH = cols.map(c => c.reduce((a, id) => a + boxes[id].h, 0) + GAPY * (c.length - 1));
    const maxH = Math.max(...colH);
    cols.forEach((c, ci) => {
      const cw = Math.max(...c.map(id => boxes[id].w));
      let y = PAD + 30 + (maxH - colH[ci]) / 2;
      c.forEach(id => { const b = boxes[id]; b.x = x + (cw - b.w) / 2; b.y = y; b.col = ci; y += b.h + GAPY; });
      x += cw + GAPX;
    });
    const W = x - GAPX + PAD, H = maxH + PAD * 2 + 90;
    return (lr._layout = { boxes, W, H });
  }

  function renderDFA(box, g, lr, opts = {}) {
    const L = layoutDFA(g, lr);
    const B = L.boxes;
    let edges = '', labels = '';
    const pairCount = {};
    lr.trans.forEach(t => {
      const a = B[t.from], b = B[t.to];
      const key = t.from + '-' + t.to;
      const idx = (pairCount[key] = (pairCount[key] || 0) + 1) - 1;
      const active = opts.edge && opts.edge.from === t.from && opts.edge.sym === t.sym;
      let d, lx, ly;
      if (t.from === t.to) {
        const x0 = a.x + a.w - 22, y0 = a.y;
        d = `M${x0},${y0} C${x0 - 10},${y0 - 44} ${x0 + 34},${y0 - 44} ${x0 + 14},${y0}`;
        lx = x0 + 8; ly = y0 - 36;
      } else if (b.col > a.col) {
        const x1 = a.x + a.w, y1 = a.y + Math.min(a.h / 2, 28) + idx * 10, x2 = b.x, y2 = b.y + Math.min(b.h / 2, 28);
        const cx = (x2 - x1) * 0.5;
        d = `M${x1},${y1} C${x1 + cx},${y1} ${x2 - cx},${y2} ${x2},${y2}`;
        lx = 0.5 * x1 + 0.5 * x2; ly = 0.5 * y1 + 0.5 * y2 - 6;
      } else {
        const x1 = a.x + a.w / 2, y1 = a.y + a.h, x2 = b.x + b.w / 2 + 10, y2 = b.y + b.h;
        const dy = 50 + Math.abs(x2 - x1) * 0.12;
        d = `M${x1},${y1} C${x1},${y1 + dy} ${x2},${y2 + dy} ${x2},${y2}`;
        lx = (x1 + x2) / 2; ly = (y1 + y2) / 2 + dy * 0.75 + 4;
      }
      edges += `<path class="dfa-edge ${active ? 'active' : ''}" d="${d}" marker-end="url(#${active ? 'arrA' : 'arr'})"/>`;
      labels += `<rect x="${lx - 4 - t.sym.length * 4}" y="${ly - 12}" width="${t.sym.length * 8 + 8}" height="16" rx="4" fill="#0b1020" opacity=".85"/><text class="dfa-label" x="${lx}" y="${ly}" text-anchor="middle">${esc(t.sym)}</text>`;
    });
    let ns = '';
    B.forEach(b => {
      const cls = opts.active === b.id ? 'active' : opts.visited && opts.visited.has(b.id) ? 'visited' : '';
      const accept = lr.states[b.id].items.some(it => it.p === 0 && it.d === 1);
      let t = `<text x="${b.x + 8}" y="${b.y + 17}" font-family="Consolas,monospace" font-size="13" font-weight="700" fill="#a5f3fc">I${b.id}${accept ? '  ✔acc' : ''}</text>`;
      b.lines.forEach((ln, i) => {
        const it = b.items[i];
        const done = it.d === lr.prods[it.p].right.length;
        const fill = done ? '#34d399' : i < b.kernelN ? '#ffffff' : '#9aa3c7';
        t += `<text x="${b.x + 10}" y="${b.y + 38 + i * 17}" font-family="Consolas,monospace" font-size="12.5" fill="${fill}">${esc(ln)}</text>`;
      });
      ns += `<g class="dfa-state ${cls}"><rect class="box" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="9" fill="rgba(15,22,48,.95)" stroke="rgba(34,211,238,.45)" stroke-width="1.3"/><line x1="${b.x}" x2="${b.x + b.w}" y1="${b.y + 23}" y2="${b.y + 23}" stroke="rgba(255,255,255,.08)"/>${t}</g>`;
    });
    const start = B[0];
    const startArrow = `<path class="dfa-edge" d="M${start.x - 26},${start.y + 14} L${start.x - 2},${start.y + 14}" marker-end="url(#arr)"/><text x="${start.x - 30}" y="${start.y + 8}" font-size="11" fill="#8f99bd">start</text>`;
    box.innerHTML = `<svg width="${L.W}" height="${L.H}" viewBox="0 0 ${L.W} ${L.H}" style="max-width:${opts.fit ? '100%' : 'none'};height:auto">
      <defs>
        <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="rgba(150,165,220,.8)"/></marker>
        <marker id="arrA" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#fbbf24"/></marker>
      </defs>${edges}${ns}${labels}${startArrow}</svg>`;
  }

  /* ---------------- 单步播放器 ---------------- */
  class Player {
    constructor(el, count, onStep) {
      this.el = el; this.n = count; this.i = 0; this.onStep = onStep; this.timer = null; this.speed = 1;
      el.classList.add('player');
      el.innerHTML = `
        <button data-a="first" title="第一步 (Home)">⏮</button>
        <button data-a="prev" title="上一步 (←)">◀</button>
        <button data-a="play" class="play" title="播放/暂停 (空格)">▶</button>
        <button data-a="next" title="下一步 (→)">▶|</button>
        <button data-a="last" title="最后一步 (End)">⏭</button>
        <input type="range" min="0" max="${count - 1}" value="0"/>
        <span class="lbl"></span>
        <select title="播放速度"><option value="0.5">0.5×</option><option value="1" selected>1×</option><option value="2">2×</option><option value="4">4×</option></select>`;
      el.querySelectorAll('button').forEach(b => b.onclick = () => this.act(b.dataset.a));
      this.range = el.querySelector('input');
      this.range.oninput = () => { this.pause(); this.go(+this.range.value); };
      el.querySelector('select').onchange = e => { this.speed = +e.target.value; if (this.timer) { this.pause(); this.play(); } };
      this.playBtn = el.querySelector('.play');
      this.lbl = el.querySelector('.lbl');
      Player.active = this;
      this.go(0);
    }
    act(a) {
      if (a === 'first') { this.pause(); this.go(0); }
      if (a === 'last') { this.pause(); this.go(this.n - 1); }
      if (a === 'prev') { this.pause(); this.go(this.i - 1); }
      if (a === 'next') { this.pause(); this.go(this.i + 1); }
      if (a === 'play') this.timer ? this.pause() : this.play();
    }
    go(i) {
      this.i = Math.max(0, Math.min(this.n - 1, i));
      this.range.value = this.i;
      this.lbl.textContent = `步骤 ${this.i + 1} / ${this.n}`;
      this.onStep(this.i);
    }
    play() {
      if (this.i >= this.n - 1) this.go(0);
      this.playBtn.textContent = '⏸';
      this.timer = setInterval(() => { if (this.i >= this.n - 1) this.pause(); else this.go(this.i + 1); }, 1300 / this.speed);
    }
    pause() { clearInterval(this.timer); this.timer = null; this.playBtn.textContent = '▶'; }
    destroy() { this.pause(); }
  }

  window.Viz = { esc, chip, chips, renderTree, renderDFA, Player };
})();
