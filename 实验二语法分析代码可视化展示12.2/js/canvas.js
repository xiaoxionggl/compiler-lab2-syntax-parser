/* =====================================================================
 * canvas.js —— 蓝图风格平滑动画 SVG 引擎
 *   核心特性：
 *   1. 持久 SVG DOM + 按 key 复用元素：节点平滑滑行，绝不整图闪白重绘
 *   2. 预计算最终视口尺寸：树生长过程中画布不突然跳变缩放
 *   3. 新节点从父节点平滑“生长”而出，箭头端点随节点逐帧平滑插值，始终紧贴
 *   4. ip 指针平滑滑动，栈元素平滑推入/弹出
 * ===================================================================== */
(function (root) {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function svgEl(tag, attrs = {}) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  }

  /* ------------------------------------------------------------------
   * 画布视口与持久图层管理器
   * ------------------------------------------------------------------ */
  class Stage {
    constructor(hostEl) {
      this.host = hostEl;
      this.tx = 0; this.ty = 0; this.scale = 1;
      this.dragging = false; this.sx = 0; this.sy = 0;
      this.sceneKey = null;
      this.svg = null;
      this.vp = null;
      this.layers = {};
      this.edgeAnimFrame = null;
      this.edgeCoords = new Map(); // edgeKey -> {x1,y1,x2,y2}
      this.nodeCoords = new Map(); // nodeKey -> {x,y}
      this._bindEvents();
    }

    _bindEvents() {
      this.host.addEventListener('pointerdown', e => {
        if (e.target.closest('button, input, .canvas-overlay')) return;
        this.dragging = true;
        this.sx = e.clientX - this.tx;
        this.sy = e.clientY - this.ty;
        this.host.classList.add('grabbing');
      });
      window.addEventListener('pointermove', e => {
        if (!this.dragging) return;
        this.tx = e.clientX - this.sx;
        this.ty = e.clientY - this.sy;
        this._apply();
      });
      window.addEventListener('pointerup', () => {
        if (!this.dragging) return;
        this.dragging = false;
        this.host.classList.remove('grabbing');
      });
      this.host.addEventListener('wheel', e => {
        e.preventDefault();
        this.zoomBy(e.deltaY < 0 ? 1.12 : 0.89);
      }, { passive: false });
    }

    zoomBy(f) { this.scale = Math.max(0.35, Math.min(2.6, this.scale * f)); this._apply(); }
    reset() { this.tx = 0; this.ty = 0; this.scale = 1; this._apply(); }
    _apply() {
      if (this.vp) this.vp.setAttribute('transform', `translate(${this.tx.toFixed(1)}, ${this.ty.toFixed(1)}) scale(${this.scale.toFixed(3)})`);
    }

    ensureScene(sceneKey, vbW, vbH, resetCamera = false) {
      if (resetCamera) { this.tx = 0; this.ty = 0; this.scale = 1; }
      if (this.sceneKey === sceneKey && this.svg) {
        this.svg.setAttribute('viewBox', `0 0 ${vbW} ${vbH}`);
        return false; // 复用现有 DOM
      }
      if (this.edgeAnimFrame) cancelAnimationFrame(this.edgeAnimFrame);
      this.sceneKey = sceneKey;
      this.edgeCoords.clear();
      this.nodeCoords.clear();
      const defs = `
        <defs>
          <marker id="bp-arr" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
            <path d="M0,1 L9,5 L0,9 z" fill="#ffffff"/>
          </marker>
          <marker id="bp-arr-gold" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,1 L9,5 L0,9 z" fill="#fbbf24"/>
          </marker>
        </defs>`;
      this.host.innerHTML = `<svg class="bp-svg" viewBox="0 0 ${vbW} ${vbH}" preserveAspectRatio="xMidYMid meet">${defs}
        <g class="bp-vp" transform="translate(${this.tx.toFixed(1)}, ${this.ty.toFixed(1)}) scale(${this.scale.toFixed(3)})">
          <g class="layer-tape"></g>
          <g class="layer-stack"></g>
          <g class="layer-edges"></g>
          <g class="layer-nodes"></g>
        </g></svg>`;
      this.svg = this.host.querySelector('svg');
      this.vp = this.host.querySelector('.bp-vp');
      this.layers = {
        tape:  this.svg.querySelector('.layer-tape'),
        stack: this.svg.querySelector('.layer-stack'),
        edges: this.svg.querySelector('.layer-edges'),
        nodes: this.svg.querySelector('.layer-nodes')
      };
      return true;
    }

    // 静态一次性场景（如 DFA、表格、架构图）
    renderStatic(sceneKey, vbW, vbH, innerMarkup, resetCamera = false) {
      if (resetCamera) { this.tx = 0; this.ty = 0; this.scale = 1; }
      this.sceneKey = sceneKey + '-static';
      if (this.edgeAnimFrame) cancelAnimationFrame(this.edgeAnimFrame);
      const defs = `
        <defs>
          <marker id="bp-arr" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
            <path d="M0,1 L9,5 L0,9 z" fill="#ffffff"/>
          </marker>
          <marker id="bp-arr-gold" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,1 L9,5 L0,9 z" fill="#fbbf24"/>
          </marker>
        </defs>`;
      this.host.innerHTML = `<svg class="bp-svg" viewBox="0 0 ${vbW} ${vbH}" preserveAspectRatio="xMidYMid meet">${defs}
        <g class="bp-vp" transform="translate(${this.tx.toFixed(1)}, ${this.ty.toFixed(1)}) scale(${this.scale.toFixed(3)})">${innerMarkup}</g></svg>`;
      this.svg = this.host.querySelector('svg');
      this.vp = this.host.querySelector('.bp-vp');
    }

    // 平滑插值所有边的端点（420ms cubic-out，与 CSS 节点滑行完全同步）
    animateEdges(targetEdges) {
      if (this.edgeAnimFrame) cancelAnimationFrame(this.edgeAnimFrame);
      const layer = this.layers.edges;
      const keep = new Set(targetEdges.map(e => e.key));
      // 移除不再存在的边
      [...layer.children].forEach(el => {
        if (!keep.has(el.dataset.key)) {
          this.edgeCoords.delete(el.dataset.key);
          el.remove();
        }
      });

      const animList = [];
      targetEdges.forEach(e => {
        let line = layer.querySelector(`[data-key="${e.key}"]`);
        let from;
        if (!line) {
          line = svgEl('line', { 'data-key': e.key, class: 'bp-edge' });
          layer.appendChild(line);
          // 新边从起点生长到终点！
          from = { x1: e.x1, y1: e.y1, x2: e.x1, y2: e.y1 };
        } else {
          from = this.edgeCoords.get(e.key) || { x1: e.x1, y1: e.y1, x2: e.x2, y2: e.y2 };
        }
        line.setAttribute('stroke', e.isNew ? '#fbbf24' : '#ffffff');
        line.setAttribute('stroke-width', e.isNew ? '2.3' : '1.45');
        line.setAttribute('marker-end', `url(#${e.isNew ? 'bp-arr-gold' : 'bp-arr'})`);
        animList.push({ el: line, key: e.key, from, to: e });
      });

      const dur = 420;
      const t0 = performance.now();
      const ease = t => 1 - Math.pow(1 - t, 3);
      const tick = now => {
        const p = Math.min(1, (now - t0) / dur);
        const k = ease(p);
        animList.forEach(a => {
          const x1 = a.from.x1 + (a.to.x1 - a.from.x1) * k;
          const y1 = a.from.y1 + (a.to.y1 - a.from.y1) * k;
          const x2 = a.from.x2 + (a.to.x2 - a.from.x2) * k;
          const y2 = a.from.y2 + (a.to.y2 - a.from.y2) * k;
          a.el.setAttribute('x1', x1.toFixed(1));
          a.el.setAttribute('y1', y1.toFixed(1));
          a.el.setAttribute('x2', x2.toFixed(1));
          a.el.setAttribute('y2', y2.toFixed(1));
          this.edgeCoords.set(a.key, { x1, y1, x2, y2 });
        });
        if (p < 1) this.edgeAnimFrame = requestAnimationFrame(tick);
      };
      this.edgeAnimFrame = requestAnimationFrame(tick);
    }
  }

  /* ------------------------------------------------------------------
   * 持久输入串数组条（ip 指针平滑滑行）
   * ------------------------------------------------------------------ */
  function updateInputTape(stage, tokens, ip, centerX, topY) {
    const layer = stage.layers.tape;
    const cw = 46, ch = 34;
    const startX = centerX - (tokens.length * cw) / 2;

    tokens.forEach((tok, idx) => {
      const key = `tk-${idx}`;
      const x = startX + idx * cw;
      const isUsed = idx < ip;
      const isCur = idx === ip;
      const fill = isCur ? '#8b5cf6' : isUsed ? '#6d28d9' : 'rgba(14, 34, 92, 0.55)';
      const stroke = isCur ? '#fbbf24' : '#ffffff';
      const sw = isCur ? '2.4' : '1.1';
      let g = layer.querySelector(`[data-key="${key}"]`);
      if (!g) {
        g = svgEl('g', { 'data-key': key });
        g.appendChild(svgEl('rect', { x, y: topY, width: cw, height: ch, class: 'bp-cell' }));
        const t1 = svgEl('text', { x: x + cw / 2, y: topY + 22, 'text-anchor': 'middle', fill: '#fff', 'font-family': 'Consolas,monospace', 'font-size': 15, 'font-weight': 700 });
        t1.textContent = tok;
        const t2 = svgEl('text', { x: x + cw / 2, y: topY + ch + 15, 'text-anchor': 'middle', fill: 'rgba(255,255,255,0.75)', 'font-family': 'Consolas,monospace', 'font-size': 11 });
        t2.textContent = idx;
        g.appendChild(t1); g.appendChild(t2);
        layer.appendChild(g);
      }
      const rect = g.querySelector('rect');
      rect.setAttribute('fill', fill);
      rect.setAttribute('stroke', stroke);
      rect.setAttribute('stroke-width', sw);
    });

    // ip 指针平滑滑动
    const curIdx = Math.min(ip, tokens.length - 1);
    const px = startX + curIdx * cw + cw / 2;
    let ptr = layer.querySelector('[data-key="ip-ptr"]');
    if (!ptr) {
      ptr = svgEl('g', { 'data-key': 'ip-ptr', class: 'smooth-move' });
      const lbl = svgEl('text', { x: 0, y: topY - 18, 'text-anchor': 'middle', fill: '#fbbf24', 'font-family': 'Consolas,monospace', 'font-size': 14, 'font-weight': 700 });
      lbl.textContent = 'ip';
      const arr = svgEl('path', { d: `M0,${topY - 13} L0,${topY - 3}`, stroke: '#fbbf24', 'stroke-width': 2, 'marker-end': 'url(#bp-arr-gold)' });
      ptr.appendChild(lbl); ptr.appendChild(arr);
      ptr.style.transform = `translate(${px}px, 0px)`;
      layer.appendChild(ptr);
    } else {
      ptr.style.transform = `translate(${px}px, 0px)`;
    }
  }

  /* ------------------------------------------------------------------
   * 预计算完整树尺寸（避免树生长时画面缩放跳变）
   * ------------------------------------------------------------------ */
  function measureTreeBounds(nodes, DX, DY) {
    if (!nodes.length) return { w: 400, h: 300 };
    const roots = nodes.filter(n => n.parent == null);
    let leaves = 0, maxD = 0;
    function dfs(id, d) {
      maxD = Math.max(maxD, d);
      const ks = nodes[id].children;
      if (!ks.length) leaves++;
      else ks.forEach(c => dfs(c, d + 1));
    }
    roots.forEach(r => dfs(r.id, 0));
    return { w: Math.max(1, leaves) * DX, h: (maxD + 1) * DY };
  }

  /* ------------------------------------------------------------------
   * 场景 1：LL(1) 表驱动预测分析（微步平滑动画）
   * ------------------------------------------------------------------ */
  function renderLLParse(stage, g, parse, frame, resetCamera) {
    const DX = 62, DY = 72;
    const bounds = measureTreeBounds(parse.nodes, DX, DY);
    const stackAreaW = 132;
    const vbW = Math.max(820, stackAreaW + bounds.w + 150);
    const vbH = Math.max(520, bounds.h + 235);
    const sceneKey = `ll-parse-${parse.tokens.join(',')}-${parse.nodes.length}`;
    stage.ensureScene(sceneKey, vbW, vbH, resetCamera);

    // 1. 顶部输入串（避开右上角主要变量框）
    updateInputTape(stage, parse.tokens, frame.ip, vbW * 0.42, 42);

    // 2. 左侧分析栈（带平滑入栈/出栈过渡）
    const stLayer = stage.layers.stack;
    const stX = 36, stBaseY = Math.min(vbH - 90, 420), stW = 68, stH = 31;
    if (!stLayer.querySelector('[data-key="st-title"]')) {
      const tt = svgEl('text', { 'data-key': 'st-title', x: stX + stW / 2, y: 112, 'text-anchor': 'middle', fill: 'rgba(255,255,255,0.85)', 'font-size': 12.5, 'font-weight': 600 });
      tt.textContent = '分析栈';
      stLayer.appendChild(tt);
    }
    const showSt = frame.stack.length > 9 ? frame.stack.slice(-9) : frame.stack;
    const keepSt = new Set(['st-title']);
    showSt.forEach((sym, i) => {
      const key = `st-${i}-${sym}`;
      keepSt.add(key);
      const y = stBaseY - i * (stH + 4);
      const isTop = i === showSt.length - 1;
      const isNT = Core.isNT(g, sym);
      const fill = isTop ? '#8b5cf6' : sym === '#' ? 'rgba(245,158,11,0.28)' : isNT ? 'rgba(124,58,237,0.48)' : 'rgba(14,34,92,0.6)';
      let el = stLayer.querySelector(`[data-key="${key}"]`);
      if (!el) {
        el = svgEl('g', { 'data-key': key, class: 'smooth-node' });
        el.appendChild(svgEl('rect', { x: 0, y: 0, width: stW, height: stH, rx: 4, class: 'bp-cell' }));
        const tx = svgEl('text', { x: stW / 2, y: 20, 'text-anchor': 'middle', fill: '#fff', 'font-family': 'Consolas,monospace', 'font-size': 14, 'font-weight': 700 });
        tx.textContent = sym;
        const ptr = svgEl('text', { class: 'top-lbl', x: stW + 8, y: 20, fill: '#fbbf24', 'font-size': 11.5, 'font-weight': 700 });
        el.appendChild(tx); el.appendChild(ptr);
        // 新压栈元素从上方 22px 平滑落入
        el.style.transform = `translate(${stX}px, ${y - 22}px)`;
        el.style.opacity = '0';
        stLayer.appendChild(el);
        requestAnimationFrame(() => {
          el.style.transform = `translate(${stX}px, ${y}px)`;
          el.style.opacity = '1';
        });
      } else {
        el.style.transform = `translate(${stX}px, ${y}px)`;
        el.style.opacity = '1';
      }
      const r = el.querySelector('rect');
      r.setAttribute('fill', fill);
      r.setAttribute('stroke', isTop ? '#fbbf24' : '#ffffff');
      r.setAttribute('stroke-width', isTop ? '2.2' : '1.1');
      el.querySelector('.top-lbl').textContent = isTop ? '← X' : '';
    });
    [...stLayer.children].forEach(ch => { if (!keepSt.has(ch.dataset.key)) ch.remove(); });

    // 3. 语法树布局（仅绘制已出生节点 frame.treeK）
    const nodes = parse.nodes;
    const tk = frame.treeK;
    const vis = n => n.born <= tk;
    const kidsOf = n => n.children.filter(c => vis(nodes[c]));
    const roots = nodes.filter(n => vis(n) && (n.parent == null || !vis(nodes[n.parent])));

    const pos = {};
    let slot = 0;
    function lay(id, d) {
      const ks = kidsOf(nodes[id]);
      if (!ks.length) pos[id] = { x: slot++, y: d };
      else {
        ks.forEach(c => lay(c, d + 1));
        pos[id] = { x: (pos[ks[0]].x + pos[ks[ks.length - 1]].x) / 2, y: d };
      }
    }
    roots.forEach(r => lay(r.id, 0));

    const curW = Math.max(1, slot) * DX;
    const originX = stackAreaW + (vbW - stackAreaW - curW) / 2 + DX / 2;
    const originY = 148;
    const X = id => originX + pos[id].x * DX;
    const Y = id => originY + pos[id].y * DY;

    // 更新边（平滑端点插值）
    const targetEdges = [];
    nodes.forEach(n => {
      if (!vis(n) || !pos[n.id]) return;
      kidsOf(n).forEach(c => {
        targetEdges.push({
          key: `e-${n.id}-${c}`,
          x1: X(n.id), y1: Y(n.id) + 19,
          x2: X(c), y2: Y(c) - (nodes[c].isEps ? 13 : 19),
          isNew: frame.highlightBorn && (nodes[c].born === tk)
        });
      });
    });
    stage.animateEdges(targetEdges);

    // 更新树节点（新节点从父节点平滑生长而出，旧节点平滑滑行重排）
    const nLayer = stage.layers.nodes;
    const keepNodes = new Set();
    nodes.forEach(n => {
      if (!vis(n) || !pos[n.id]) return;
      const key = `tn-${n.id}`;
      keepNodes.add(key);
      const x = X(n.id), y = Y(n.id);
      const isFocus = frame.focus === n.id;
      const isNew = frame.highlightBorn && n.born === tk;
      const matched = n.matched <= frame.matchedK;
      const pending = n.isNT && !kidsOf(n).length;

      let gEl = nLayer.querySelector(`[data-key="${key}"]`);
      if (!gEl) {
        gEl = svgEl('g', { 'data-key': key, class: 'smooth-node' });
        if (n.isEps) {
          gEl.appendChild(svgEl('rect', { class: 'shape', x: -18, y: -12, width: 36, height: 24, rx: 4, fill: '#ef4444', stroke: '#fff', 'stroke-width': 1.2 }));
        } else if (n.isNT) {
          gEl.appendChild(svgEl('circle', { class: 'ring', r: 24, fill: 'none', stroke: '#fbbf24', 'stroke-width': 2, 'stroke-dasharray': '5 3', opacity: 0 }));
          gEl.appendChild(svgEl('circle', { class: 'shape', r: 19 }));
        } else {
          gEl.appendChild(svgEl('rect', { class: 'shape', x: -20, y: -15, width: 40, height: 30, rx: 5 }));
        }
        const tx = svgEl('text', { 'text-anchor': 'middle', dy: 5, fill: '#fff', 'font-family': 'Consolas,monospace', 'font-size': n.sym.length > 2 ? 12 : 15, 'font-weight': 700 });
        tx.textContent = n.sym;
        gEl.appendChild(tx);

        // 出生动画：从父节点坐标以 scale(0.35) 平滑滑行到目标坐标
        const pCoord = n.parent != null ? stage.nodeCoords.get(`tn-${n.parent}`) : null;
        const sx = pCoord ? pCoord.x : x;
        const sy = pCoord ? pCoord.y : y - 20;
        gEl.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) scale(0.35)`;
        gEl.style.opacity = '0';
        nLayer.appendChild(gEl);
        requestAnimationFrame(() => {
          gEl.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(1)`;
          gEl.style.opacity = '1';
        });
      } else {
        gEl.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(1)`;
        gEl.style.opacity = '1';
      }
      stage.nodeCoords.set(key, { x, y });

      // 更新颜色与聚焦环
      const shape = gEl.querySelector('.shape');
      if (n.isNT) {
        const ring = gEl.querySelector('.ring');
        ring.setAttribute('opacity', isFocus ? '1' : '0');
        shape.setAttribute('fill', isFocus ? '#8b5cf6' : pending ? 'rgba(14,34,92,0.58)' : '#6d28d9');
        shape.setAttribute('stroke', isNew || isFocus ? '#fbbf24' : '#ffffff');
        shape.setAttribute('stroke-width', isNew || isFocus ? '2.3' : '1.4');
        if (pending) shape.setAttribute('stroke-dasharray', '4 3');
        else shape.removeAttribute('stroke-dasharray');
      } else if (!n.isEps) {
        shape.setAttribute('fill', matched ? '#10b981' : isFocus ? '#8b5cf6' : 'rgba(14,34,92,0.65)');
        shape.setAttribute('stroke', isFocus || isNew ? '#fbbf24' : '#ffffff');
        shape.setAttribute('stroke-width', isFocus || isNew ? '2.3' : '1.4');
      }
    });
    [...nLayer.children].forEach(ch => {
      if (!keepNodes.has(ch.dataset.key)) { stage.nodeCoords.delete(ch.dataset.key); ch.remove(); }
    });
  }

  /* ------------------------------------------------------------------
   * 场景 2：LR 分析过程（微步平滑动画）
   * ------------------------------------------------------------------ */
  function renderLRParse(stage, g, lr, parse, frame, resetCamera) {
    const DX = 64, DY = 70;
    const bounds = measureTreeBounds(parse.nodes, DX, DY);
    const vbW = Math.max(840, bounds.w + 180);
    const vbH = Math.max(540, bounds.h + 275);
    const sceneKey = `lr-parse-${parse.tokens.join(',')}-${parse.nodes.length}`;
    stage.ensureScene(sceneKey, vbW, vbH, resetCamera);

    // 1. 顶部输入串
    updateInputTape(stage, parse.tokens, frame.ip, vbW * 0.42, 38);

    // 2. 状态栈与符号栈（平滑进出）
    const stLayer = stage.layers.stack;
    const pairW = 46, stY = 112;
    const stStartX = Math.max(96, vbW * 0.44 - (frame.states.length * pairW) / 2);
    if (!stLayer.querySelector('[data-key="lr-lbl"]')) {
      const lbl = svgEl('g', { 'data-key': 'lr-lbl' });
      const t1 = svgEl('text', { x: 84, y: stY + 18, 'text-anchor': 'end', fill: 'rgba(255,255,255,0.85)', 'font-size': 12 });
      t1.textContent = '状态栈';
      const t2 = svgEl('text', { x: 84, y: stY + 48, 'text-anchor': 'end', fill: 'rgba(255,255,255,0.85)', 'font-size': 12 });
      t2.textContent = '符号栈';
      lbl.appendChild(t1); lbl.appendChild(t2);
      stLayer.appendChild(lbl);
    }
    const keepSt = new Set(['lr-lbl']);
    const popFrom = frame.popN ? frame.states.length - frame.popN : Infinity;
    frame.states.forEach((st, idx) => {
      const sym = frame.syms[idx];
      const key = `lrp-${idx}-${st}-${sym}`;
      keepSt.add(key);
      const x = stStartX + idx * pairW;
      const isTop = idx === frame.states.length - 1;
      const popping = idx >= popFrom;
      let el = stLayer.querySelector(`[data-key="${key}"]`);
      if (!el) {
        el = svgEl('g', { 'data-key': key, class: 'smooth-node' });
        el.appendChild(svgEl('rect', { class: 'r1 bp-cell', x: 0, y: 0, width: pairW - 4, height: 26, rx: 4 }));
        const t1 = svgEl('text', { x: (pairW - 4) / 2, y: 18, 'text-anchor': 'middle', fill: '#fff', 'font-family': 'Consolas,monospace', 'font-size': 13.5, 'font-weight': 700 });
        t1.textContent = st;
        el.appendChild(svgEl('rect', { class: 'r2 bp-cell', x: 0, y: 30, width: pairW - 4, height: 26, rx: 4 }));
        const t2 = svgEl('text', { x: (pairW - 4) / 2, y: 48, 'text-anchor': 'middle', fill: '#fff', 'font-family': 'Consolas,monospace', 'font-size': 13.5, 'font-weight': 700 });
        t2.textContent = sym;
        el.appendChild(t1); el.appendChild(t2);
        el.style.transform = `translate(${x + 24}px, ${stY}px)`;
        el.style.opacity = '0';
        stLayer.appendChild(el);
        requestAnimationFrame(() => {
          el.style.transform = `translate(${x}px, ${stY}px)`;
          el.style.opacity = '1';
        });
      } else {
        el.style.transform = `translate(${x}px, ${stY}px)`;
        el.style.opacity = '1';
      }
      const r1 = el.querySelector('.r1'), r2 = el.querySelector('.r2');
      r1.setAttribute('fill', popping ? 'rgba(239,68,68,0.48)' : isTop ? '#8b5cf6' : 'rgba(14,34,92,0.6)');
      r1.setAttribute('stroke', popping ? '#fca5a5' : isTop ? '#fbbf24' : '#ffffff');
      r1.setAttribute('stroke-width', isTop || popping ? '2' : '1.1');
      if (popping) r1.setAttribute('stroke-dasharray', '4 2'); else r1.removeAttribute('stroke-dasharray');
      r2.setAttribute('fill', popping ? 'rgba(239,68,68,0.48)' : lr.nts.includes(sym) ? '#6d28d9' : 'rgba(14,34,92,0.6)');
      r2.setAttribute('stroke', popping ? '#fca5a5' : '#ffffff');
      r2.setAttribute('stroke-width', popping ? '1.8' : '1.1');
      if (popping) r2.setAttribute('stroke-dasharray', '4 2'); else r2.removeAttribute('stroke-dasharray');
    });
    [...stLayer.children].forEach(ch => { if (!keepSt.has(ch.dataset.key)) ch.remove(); });

    // 3. 自底向上语法树
    const nodes = parse.nodes;
    const tk = frame.treeK;
    const vis = n => n.born <= tk;
    const kidsOf = n => n.children.filter(c => vis(nodes[c]));
    const roots = nodes.filter(n => vis(n) && (n.parent == null || !vis(nodes[n.parent])));

    const height = {};
    const h = id => {
      if (height[id] != null) return height[id];
      const ks = kidsOf(nodes[id]);
      return (height[id] = ks.length ? 1 + Math.max(...ks.map(h)) : 0);
    };
    const H = roots.length ? Math.max(...roots.map(r => h(r.id))) : 0;
    const pos = {};
    let slot = 0;
    function lay(id) {
      const ks = kidsOf(nodes[id]);
      const y = H - h(id);
      if (!ks.length) pos[id] = { x: slot++, y };
      else {
        ks.forEach(lay);
        pos[id] = { x: (pos[ks[0]].x + pos[ks[ks.length - 1]].x) / 2, y };
      }
    }
    roots.forEach((r, i) => { if (i) slot += 0.35; lay(r.id); });

    const curW = Math.max(1, slot) * DX;
    const originX = (vbW - curW) / 2 + DX / 2;
    const originY = 205;
    const X = id => originX + pos[id].x * DX;
    const Y = id => originY + pos[id].y * DY;

    const targetEdges = [];
    nodes.forEach(n => {
      if (!vis(n) || !pos[n.id]) return;
      kidsOf(n).forEach(c => {
        targetEdges.push({
          key: `lre-${n.id}-${c}`,
          x1: X(n.id), y1: Y(n.id) + 19,
          x2: X(c), y2: Y(c) - (nodes[c].isEps ? 13 : 19),
          isNew: frame.highlightBorn && n.born === tk
        });
      });
    });
    stage.animateEdges(targetEdges);

    const nLayer = stage.layers.nodes;
    const keepNodes = new Set();
    nodes.forEach(n => {
      if (!vis(n) || !pos[n.id]) return;
      const key = `lrn-${n.id}`;
      keepNodes.add(key);
      const x = X(n.id), y = Y(n.id);
      const isNew = frame.highlightBorn && n.born === tk;
      let gEl = nLayer.querySelector(`[data-key="${key}"]`);
      if (!gEl) {
        gEl = svgEl('g', { 'data-key': key, class: 'smooth-node' });
        if (n.isEps) gEl.appendChild(svgEl('rect', { class: 'shape', x: -18, y: -12, width: 36, height: 24, rx: 4, fill: '#ef4444', stroke: '#fff', 'stroke-width': 1.2 }));
        else if (n.isNT) gEl.appendChild(svgEl('circle', { class: 'shape', r: 19 }));
        else gEl.appendChild(svgEl('rect', { class: 'shape', x: -20, y: -15, width: 40, height: 30, rx: 5 }));
        const tx = svgEl('text', { 'text-anchor': 'middle', dy: 5, fill: '#fff', 'font-family': 'Consolas,monospace', 'font-size': 14.5, 'font-weight': 700 });
        tx.textContent = n.sym;
        gEl.appendChild(tx);
        gEl.style.transform = `translate(${x.toFixed(1)}px, ${(y + 22).toFixed(1)}px) scale(0.4)`;
        gEl.style.opacity = '0';
        nLayer.appendChild(gEl);
        requestAnimationFrame(() => {
          gEl.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(1)`;
          gEl.style.opacity = '1';
        });
      } else {
        gEl.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(1)`;
        gEl.style.opacity = '1';
      }
      const shape = gEl.querySelector('.shape');
      if (n.isNT) {
        shape.setAttribute('fill', isNew ? '#8b5cf6' : '#6d28d9');
        shape.setAttribute('stroke', isNew ? '#fbbf24' : '#ffffff');
        shape.setAttribute('stroke-width', isNew ? '2.4' : '1.4');
      } else if (!n.isEps) {
        shape.setAttribute('fill', isNew ? '#8b5cf6' : '#10b981');
        shape.setAttribute('stroke', isNew ? '#fbbf24' : '#ffffff');
        shape.setAttribute('stroke-width', isNew ? '2.4' : '1.4');
      }
    });
    [...nLayer.children].forEach(ch => { if (!keepNodes.has(ch.dataset.key)) ch.remove(); });
  }

  /* ------------------------------------------------------------------
   * 其他场景：FIRST / FOLLOW / SELECT / TABLE / DFA / GRAMMAR / ARCH
   * ------------------------------------------------------------------ */
  function renderSetRounds(stage, g, rounds, k, title, reset) {
    const r = rounds[Math.min(k, rounds.length - 1)];
    const rowH = 54, startY = 86;
    const vbW = 840, vbH = Math.max(440, startY + g.nts.length * rowH + 90);
    let svg = `<text x="48" y="48" fill="#ffffff" font-size="16" font-weight="700">${esc(title)} — ${r.init ? '初始化' : `第 ${k + (rounds[0].init ? 0 : 1)} 轮扫描`}</text>`;
    const totalNew = g.nts.reduce((a, A) => a + r.added[A].length, 0);
    svg += `<text x="48" y="70" fill="${totalNew ? '#fbbf24' : '#6ee7b7'}" font-size="13">${totalNew ? `本轮新增 ${totalNew} 个元素（金色高亮）` : '本轮无新增元素，集合已达到不动点 ✔'}</text>`;
    g.nts.forEach((A, idx) => {
      const y = startY + idx * rowH, items = r.sets[A], added = r.added[A];
      svg += `<rect x="48" y="${y}" width="84" height="36" rx="5" fill="${added.length ? '#7c3aed' : 'rgba(14,34,92,0.6)'}" stroke="${added.length ? '#fbbf24' : '#ffffff'}" stroke-width="${added.length ? 2 : 1.2}"/>`;
      svg += `<text x="90" y="${y + 23}" text-anchor="middle" fill="#ffffff" font-family="Consolas,monospace" font-size="15" font-weight="700">${esc(A)}</text>`;
      svg += `<path d="M132,${y + 18} L172,${y + 18}" stroke="#ffffff" stroke-width="1.4" marker-end="url(#bp-arr)"/>`;
      if (!items.length) {
        svg += `<rect x="180" y="${y}" width="64" height="36" rx="5" fill="rgba(14,34,92,0.35)" stroke="rgba(255,255,255,0.45)" stroke-dasharray="4 3"/><text x="212" y="${y + 23}" text-anchor="middle" fill="rgba(255,255,255,0.7)" font-family="Consolas,monospace" font-size="14">∅</text>`;
      } else {
        items.forEach((sym, j) => {
          const bx = 180 + j * 56, isNew = added.includes(sym);
          const fill = sym === 'ε' ? '#ef4444' : isNew ? '#d97706' : '#6d28d9';
          svg += `<rect x="${bx}" y="${y}" width="48" height="36" rx="5" fill="${fill}" stroke="${isNew ? '#fde68a' : '#ffffff'}" stroke-width="${isNew ? 2.2 : 1.2}"/>`;
          svg += `<text x="${bx + 24}" y="${y + 23}" text-anchor="middle" fill="#ffffff" font-family="Consolas,monospace" font-size="14" font-weight="700">${esc(sym)}</text>`;
        });
      }
    });
    stage.renderStatic('sets', vbW, vbH, svg, reset);
  }

  function renderSelectOrTable(stage, g, res, k, mode, reset) {
    if (mode === 'select') {
      const rowH = 44, startY = 72, vbW = 860, vbH = Math.max(460, startY + g.prods.length * rowH + 100);
      let svg = `<text x="40" y="42" fill="#ffffff" font-size="15.5" font-weight="700">SELECT 集逐条计算与 LL(1) 判定</text>`;
      g.prods.forEach((p, idx) => {
        const y = startY + idx * rowH, done = idx <= k, cur = idx === k, s = res.select[p.id];
        svg += `<rect x="40" y="${y}" width="210" height="34" rx="5" fill="${cur ? '#7c3aed' : 'rgba(14,34,92,0.55)'}" stroke="${cur ? '#fbbf24' : '#ffffff'}" stroke-width="${cur ? 2 : 1.1}"/>`;
        svg += `<text x="54" y="${y + 22}" fill="#ffffff" font-family="Consolas,monospace" font-size="14" font-weight="600">(${p.id + 1}) ${esc(Core.prodText(g, p))}</text>`;
        svg += `<path d="M250,${y + 17} L288,${y + 17}" stroke="${cur ? '#fbbf24' : '#ffffff'}" stroke-width="1.4" marker-end="url(#${cur ? 'bp-arr-gold' : 'bp-arr'})"/>`;
        if (done) {
          s.set.forEach((sym, j) => {
            const bx = 296 + j * 50;
            svg += `<rect x="${bx}" y="${y}" width="42" height="34" rx="5" fill="${cur ? '#d97706' : '#6d28d9'}" stroke="#ffffff" stroke-width="1.1"/><text x="${bx + 21}" y="${y + 22}" text-anchor="middle" fill="#ffffff" font-family="Consolas,monospace" font-size="13.5" font-weight="700">${esc(sym)}</text>`;
          });
        } else svg += `<text x="300" y="${y + 22}" fill="rgba(255,255,255,0.4)" font-size="12">待计算…</text>`;
      });
      if (k >= g.prods.length) {
        const by = startY + g.prods.length * rowH + 14;
        svg += `<rect x="40" y="${by}" width="760" height="40" rx="6" fill="${res.isLL1 ? 'rgba(16,185,129,0.35)' : 'rgba(239,68,68,0.4)'}" stroke="${res.isLL1 ? '#6ee7b7' : '#fca5a5'}" stroke-width="1.6"/>`;
        svg += `<text x="420" y="${by + 25}" text-anchor="middle" fill="#ffffff" font-size="14" font-weight="700">${res.isLL1 ? '✔ 同一非终结符各候选式 SELECT 集两两不相交 ⇒ 文法 G 是 LL(1) 文法' : `✕ 检测到 ${res.conflicts.length} 处 SELECT 集相交 ⇒ 非 LL(1) 文法`}</text>`;
      }
      stage.renderStatic('select', vbW, vbH, svg, reset);
      return;
    }
    const cols = res.cols, cw = Math.max(88, Math.floor(640 / cols.length)), rh = 44, ox = 110, oy = 84;
    const vbW = Math.max(820, ox + cols.length * cw + 60), vbH = Math.max(460, oy + (g.nts.length + 1) * rh + 90);
    const activeProd = k < g.prods.length ? g.prods[k] : null;
    let svg = `<text x="44" y="42" fill="#ffffff" font-size="15.5" font-weight="700">LL(1) 预测分析表 M[A, a] 构造过程</text>`;
    svg += `<text x="44" y="64" fill="#fde68a" font-size="12.5">${activeProd ? `正在填入 (${activeProd.id + 1}) ${esc(Core.prodText(g, activeProd))}` : '✔ 预测分析表构造完成'}</text>`;
    svg += `<rect x="44" y="${oy}" width="${ox - 44}" height="${rh}" fill="rgba(14,34,92,0.75)" stroke="#ffffff"/><text x="${44 + (ox - 44) / 2}" y="${oy + 27}" text-anchor="middle" fill="#ffffff" font-family="Consolas,monospace" font-size="13" font-weight="700">M[A,a]</text>`;
    cols.forEach((a, ci) => {
      const x = ox + ci * cw;
      svg += `<rect x="${x}" y="${oy}" width="${cw}" height="${rh}" fill="rgba(14,34,92,0.75)" stroke="#ffffff"/><text x="${x + cw / 2}" y="${oy + 27}" text-anchor="middle" fill="#fbbf24" font-family="Consolas,monospace" font-size="14" font-weight="700">${esc(a)}</text>`;
    });
    g.nts.forEach((A, ri) => {
      const y = oy + (ri + 1) * rh;
      svg += `<rect x="44" y="${y}" width="${ox - 44}" height="${rh}" fill="rgba(14,34,92,0.7)" stroke="#ffffff"/><text x="${44 + (ox - 44) / 2}" y="${y + 27}" text-anchor="middle" fill="#ffffff" font-family="Consolas,monospace" font-size="14" font-weight="700">${esc(A)}</text>`;
      cols.forEach((a, ci) => {
        const x = ox + ci * cw, filled = res.table[A][a].filter(pid => pid <= k);
        const isJust = activeProd && activeProd.left === A && res.select[activeProd.id].set.includes(a);
        const fill = filled.length > 1 ? '#ef4444' : isJust ? '#d97706' : filled.length ? '#6d28d9' : 'rgba(14,34,92,0.38)';
        svg += `<rect x="${x}" y="${y}" width="${cw}" height="${rh}" fill="${fill}" stroke="${isJust ? '#fde68a' : 'rgba(255,255,255,0.75)'}" stroke-width="${isJust ? 2.2 : 1}"/>`;
        if (filled.length) {
          const txt = filled.map(pid => Core.prodText(g, g.prods[pid])).join(' / ');
          svg += `<text x="${x + cw / 2}" y="${y + 27}" text-anchor="middle" fill="#ffffff" font-family="Consolas,monospace" font-size="${txt.length > 9 ? 11 : 13}" font-weight="600">${esc(txt)}</text>`;
        }
      });
    });
    stage.renderStatic('lltable', vbW, vbH, svg, reset);
  }

  function renderLRDFA(stage, g, lr, maxStateId, reset) {
    const depth = new Array(lr.states.length).fill(-1); depth[0] = 0; const q = [0];
    while (q.length) { const s = q.shift(); lr.trans.filter(t => t.from === s).forEach(t => { if (depth[t.to] < 0) { depth[t.to] = depth[s] + 1; q.push(t.to); } }); }
    const cols = []; lr.states.forEach(S => { const d = Math.max(0, depth[S.id]); (cols[d] = cols[d] || []).push(S.id); });
    const boxes = lr.states.map(S => {
      const lines = S.items.map(it => Core.itemText(g, lr, it));
      return { id: S.id, lines, w: Math.max(96, ...lines.map(l => l.length * 8.4 + 24)), h: 28 + lines.length * 18 + 8, kernelN: S.kernel.length, items: S.items };
    });
    const GAPX = 76, GAPY = 24, PAD = 42; let x = PAD;
    const colH = cols.map(c => c.reduce((a, id) => a + boxes[id].h, 0) + GAPY * (c.length - 1)), maxH = Math.max(...colH);
    cols.forEach((c, ci) => {
      const cw = Math.max(...c.map(id => boxes[id].w)); let y = PAD + 56 + (maxH - colH[ci]) / 2;
      c.forEach(id => { const b = boxes[id]; b.x = x + (cw - b.w) / 2; b.y = y; b.col = ci; y += b.h + GAPY; });
      x += cw + GAPX;
    });
    const W = Math.max(840, x - GAPX + PAD), H = Math.max(500, maxH + PAD * 2 + 120);
    let edges = '', labels = '', ns = '';
    lr.trans.forEach(t => {
      if (t.from > maxStateId || t.to > maxStateId) return;
      const a = boxes[t.from], b = boxes[t.to], active = t.to === maxStateId || t.from === maxStateId;
      let d, lx, ly;
      if (t.from === t.to) { const x0 = a.x + a.w - 22, y0 = a.y; d = `M${x0},${y0} C${x0 - 12},${y0 - 44} ${x0 + 34},${y0 - 44} ${x0 + 14},${y0}`; lx = x0 + 8; ly = y0 - 36; }
      else if (b.col > a.col) { const x1 = a.x + a.w, y1 = a.y + Math.min(a.h / 2, 28), x2 = b.x, y2 = b.y + Math.min(b.h / 2, 28), cx = (x2 - x1) * 0.5; d = `M${x1},${y1} C${x1 + cx},${y1} ${x2 - cx},${y2} ${x2},${y2}`; lx = (x1 + x2) / 2; ly = (y1 + y2) / 2 - 7; }
      else { const x1 = a.x + a.w / 2, y1 = a.y + a.h, x2 = b.x + b.w / 2 + 10, y2 = b.y + b.h, dy = 48 + Math.abs(x2 - x1) * 0.12; d = `M${x1},${y1} C${x1},${y1 + dy} ${x2},${y2 + dy} ${x2},${y2}`; lx = (x1 + x2) / 2; ly = (y1 + y2) / 2 + dy * 0.74; }
      edges += `<path d="${d}" stroke="${active ? '#fbbf24' : '#ffffff'}" stroke-width="${active ? 2.2 : 1.4}" fill="none" marker-end="url(#${active ? 'bp-arr-gold' : 'bp-arr'})"/>`;
      labels += `<rect x="${lx - 11}" y="${ly - 12}" width="22" height="17" rx="4" fill="#1664e8" stroke="${active ? '#fbbf24' : 'rgba(255,255,255,0.6)'}"/><text x="${lx}" y="${ly + 1}" text-anchor="middle" fill="#fbbf24" font-family="Consolas,monospace" font-size="12.5" font-weight="700">${esc(t.sym)}</text>`;
    });
    boxes.forEach(b => {
      if (b.id > maxStateId) return;
      const isNew = b.id === maxStateId, accept = lr.states[b.id].items.some(it => it.p === 0 && it.d === 1);
      ns += `<g><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="7" fill="rgba(14,34,92,0.82)" stroke="${isNew ? '#fbbf24' : '#ffffff'}" stroke-width="${isNew ? 2.4 : 1.3}"/>`;
      ns += `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="24" rx="7" fill="${isNew ? '#7c3aed' : 'rgba(124,58,237,0.55)'}"/>`;
      ns += `<text x="${b.x + 10}" y="${b.y + 17}" fill="#ffffff" font-family="Consolas,monospace" font-size="13" font-weight="700">I${b.id}${accept ? ' ✔acc' : ''}</text>`;
      b.lines.forEach((ln, i) => {
        const it = b.items[i], done = it.d === lr.prods[it.p].right.length;
        ns += `<text x="${b.x + 10}" y="${b.y + 42 + i * 18}" fill="${done ? '#6ee7b7' : i < b.kernelN ? '#ffffff' : 'rgba(255,255,255,0.72)'}" font-family="Consolas,monospace" font-size="12.5">${esc(ln)}</text>`;
      });
      ns += `</g>`;
    });
    stage.renderStatic('dfa', W, H, edges + ns + labels, reset);
  }

  function renderLRTable(stage, g, lr, k, reset) {
    const nts = lr.nts.slice(1), allCols = [...lr.terms, ...nts];
    const cw = Math.max(54, Math.floor(680 / allCols.length)), rh = 34, ox = 86, oy = 84;
    const vbW = Math.max(840, ox + allCols.length * cw + 40), vbH = Math.max(460, oy + (lr.states.length + 2) * rh + 60);
    let svg = `<text x="40" y="40" fill="#ffffff" font-size="15.5" font-weight="700">${lr.mode === 'LR0' ? 'LR(0)' : 'SLR(1)'} ACTION / GOTO 分析表</text>`;
    svg += `<text x="40" y="62" fill="${lr.ok ? '#6ee7b7' : '#fca5a5'}" font-size="12.5">${lr.ok ? `✔ 共 ${lr.states.length} 个状态，分析表无冲突` : `✕ 存在 ${lr.conflicts.length} 处冲突`}</text>`;
    svg += `<rect x="40" y="${oy}" width="${ox - 40}" height="${rh * 2}" fill="rgba(14,34,92,0.8)" stroke="#ffffff"/><text x="${40 + (ox - 40) / 2}" y="${oy + rh + 5}" text-anchor="middle" fill="#ffffff" font-size="13" font-weight="700">状态</text>`;
    svg += `<rect x="${ox}" y="${oy}" width="${lr.terms.length * cw}" height="${rh}" fill="rgba(124,58,237,0.55)" stroke="#ffffff"/><text x="${ox + (lr.terms.length * cw) / 2}" y="${oy + 22}" text-anchor="middle" fill="#ffffff" font-size="13" font-weight="700">ACTION</text>`;
    svg += `<rect x="${ox + lr.terms.length * cw}" y="${oy}" width="${nts.length * cw}" height="${rh}" fill="rgba(16,185,129,0.4)" stroke="#ffffff"/><text x="${ox + lr.terms.length * cw + (nts.length * cw) / 2}" y="${oy + 22}" text-anchor="middle" fill="#ffffff" font-size="13" font-weight="700">GOTO</text>`;
    allCols.forEach((c, ci) => { const x = ox + ci * cw; svg += `<rect x="${x}" y="${oy + rh}" width="${cw}" height="${rh}" fill="rgba(14,34,92,0.75)" stroke="#ffffff"/><text x="${x + cw / 2}" y="${oy + rh + 22}" text-anchor="middle" fill="#fbbf24" font-family="Consolas,monospace" font-size="13" font-weight="700">${esc(c)}</text>`; });
    lr.states.forEach((S, ri) => {
      const y = oy + (ri + 2) * rh, hi = ri === k;
      svg += `<rect x="40" y="${y}" width="${ox - 40}" height="${rh}" fill="${hi ? '#7c3aed' : 'rgba(14,34,92,0.7)'}" stroke="${hi ? '#fbbf24' : '#ffffff'}"/><text x="${40 + (ox - 40) / 2}" y="${y + 22}" text-anchor="middle" fill="#ffffff" font-family="Consolas,monospace" font-size="13" font-weight="700">${S.id}</text>`;
      lr.terms.forEach((a, ci) => {
        const x = ox + ci * cw, e = lr.action[S.id][a];
        const fill = e.length > 1 ? '#ef4444' : hi && e.length ? '#d97706' : e.length ? 'rgba(109,40,217,0.55)' : 'rgba(14,34,92,0.35)';
        svg += `<rect x="${x}" y="${y}" width="${cw}" height="${rh}" fill="${fill}" stroke="rgba(255,255,255,0.65)"/>`;
        if (e.length) svg += `<text x="${x + cw / 2}" y="${y + 22}" text-anchor="middle" fill="#ffffff" font-family="Consolas,monospace" font-size="12.5" font-weight="700">${esc(e.map(Core.actText).join('/'))}</text>`;
      });
      nts.forEach((A, ci) => {
        const x = ox + (lr.terms.length + ci) * cw, v = lr.go[S.id][A];
        svg += `<rect x="${x}" y="${y}" width="${cw}" height="${rh}" fill="${v !== undefined ? (hi ? '#059669' : 'rgba(16,185,129,0.35)') : 'rgba(14,34,92,0.35)'}" stroke="rgba(255,255,255,0.65)"/>`;
        if (v !== undefined) svg += `<text x="${x + cw / 2}" y="${y + 22}" text-anchor="middle" fill="#ffffff" font-family="Consolas,monospace" font-size="13" font-weight="700">${v}</text>`;
      });
    });
    stage.renderStatic('lrtable', vbW, vbH, svg, reset);
  }

  function renderGrammarOverview(stage, g, res, reset) {
    const vbW = 840, vbH = 480;
    let svg = `<text x="44" y="44" fill="#ffffff" font-size="16" font-weight="700">文法 G 结构解析概览</text>`;
    svg += `<text x="44" y="72" fill="#fde68a" font-size="13">开始符号 S = ${esc(g.start)}　|　VN (${g.nts.length})：${esc(g.nts.join(', '))}　|　VT (${g.ts.length})：${esc(g.ts.join(', '))}</text>`;
    const cols = 2, cw = 350, ch = 42, ox = 44, oy = 100;
    g.prods.forEach((p, i) => {
      const x = ox + (i % cols) * (cw + 28), y = oy + Math.floor(i / cols) * (ch + 12);
      svg += `<rect x="${x}" y="${y}" width="${cw}" height="${ch}" rx="6" fill="rgba(14,34,92,0.65)" stroke="#ffffff" stroke-width="1.2"/>`;
      svg += `<rect x="${x}" y="${y}" width="46" height="${ch}" rx="6" fill="#7c3aed"/><text x="${x + 23}" y="${y + 26}" text-anchor="middle" fill="#ffffff" font-family="Consolas,monospace" font-size="13" font-weight="700">(${p.id + 1})</text>`;
      svg += `<text x="${x + 62}" y="${y + 26}" fill="#ffffff" font-family="Consolas,monospace" font-size="15" font-weight="600">${esc(Core.prodText(g, p))}</text>`;
    });
    const lr = res.leftRec, hasLR = lr.direct.length || lr.indirect.length;
    const statusY = oy + Math.ceil(g.prods.length / cols) * (ch + 12) + 20;
    svg += `<rect x="44" y="${statusY}" width="728" height="44" rx="6" fill="${hasLR ? 'rgba(239,68,68,0.38)' : 'rgba(16,185,129,0.32)'}" stroke="${hasLR ? '#fca5a5' : '#6ee7b7'}" stroke-width="1.5"/>`;
    svg += `<text x="408" y="${statusY + 27}" text-anchor="middle" fill="#ffffff" font-size="13.5" font-weight="700">${hasLR ? `⚠ 检测到左递归（${[...lr.direct, ...lr.indirect].join(', ')}），可点击下方“一键消除左递归”` : '✔ 文法无左递归，可直接进行 LL(1) 集合求解与预测分析'}</text>`;
    stage.renderStatic('grammar', vbW, vbH, svg, reset);
  }

  function renderArchitecture(stage, reset) {
    const vbW = 860, vbH = 480;
    const boxes = [
      { x: 40,  y: 90, w: 150, t: '1. 文法输入层', s: 'parseGrammar\n符号切分 / 编号' },
      { x: 240, y: 90, w: 155, t: '2. 文法预处理', s: '消除直接/间接左递归\n提取左公因子' },
      { x: 445, y: 90, w: 165, t: '3. 集合与分析表', s: 'FIRST / FOLLOW / SELECT\nLR(0) DFA & SLR(1)' },
      { x: 660, y: 90, w: 160, t: '4. 总控驱动与树', s: '表驱动 LL(1) / LR\n微步快照 + 语法树' }
    ];
    let svg = `<text x="40" y="48" fill="#ffffff" font-size="16" font-weight="700">实验二：语法分析器系统总体架构（算法层与可视化层解耦）</text>`;
    boxes.forEach((b, i) => {
      svg += `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="88" rx="8" fill="#6d28d9" stroke="#ffffff" stroke-width="1.6"/>`;
      svg += `<text x="${b.x + b.w / 2}" y="${b.y + 30}" text-anchor="middle" fill="#fbbf24" font-size="13.5" font-weight="700">${b.t}</text>`;
      b.s.split('\n').forEach((ln, j) => { svg += `<text x="${b.x + b.w / 2}" y="${b.y + 54 + j * 18}" text-anchor="middle" fill="#ffffff" font-size="11.5">${ln}</text>`; });
      if (i < boxes.length - 1) svg += `<path d="M${b.x + b.w},${b.y + 44} L${boxes[i + 1].x - 4},${b.y + 44}" stroke="#ffffff" stroke-width="2" marker-end="url(#bp-arr)"/>`;
    });
    const roles = [
      ['组长', '总体架构、数据结构与接口、文法解析与变换、集成测试', 'parseGrammar / transformForLL1'],
      ['组员 1', 'FIRST / FOLLOW / SELECT 集不动点迭代与 LL(1) 判定', 'computeFirst / computeFollow'],
      ['组员 2', '预测分析表构造、表驱动预测分析与自顶向下语法树', 'analyzeLL1 / parseLL1'],
      ['组员 3', 'LR(0)/SLR(1) 项目集 DFA、LR 总控程序与可视化展示', 'buildLR / parseLR / canvas.js']
    ];
    svg += `<text x="40" y="232" fill="#fde68a" font-size="14" font-weight="700">小组分工与模块接口对应（可直接填入实验报告）</text>`;
    roles.forEach((r, idx) => {
      const y = 248 + idx * 46;
      svg += `<rect x="40" y="${y}" width="780" height="38" rx="6" fill="rgba(14,34,92,0.65)" stroke="rgba(255,255,255,0.75)" stroke-width="1.1"/>`;
      svg += `<rect x="40" y="${y}" width="84" height="38" rx="6" fill="#7c3aed"/><text x="82" y="${y + 24}" text-anchor="middle" fill="#ffffff" font-size="13" font-weight="700">${r[0]}</text>`;
      svg += `<text x="140" y="${y + 24}" fill="#ffffff" font-size="12.5">${r[1]}</text>`;
      svg += `<text x="805" y="${y + 24}" text-anchor="end" fill="#fbbf24" font-family="Consolas,monospace" font-size="11.5">${r[2]}</text>`;
    });
    stage.renderStatic('arch', vbW, vbH, svg, reset);
  }

  root.BlueprintCanvas = {
    Stage, renderLLParse, renderSetRounds, renderSelectOrTable,
    renderLRDFA, renderLRParse, renderLRTable, renderGrammarOverview, renderArchitecture
  };
})(window);
