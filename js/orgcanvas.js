/**
 * Option A: Interactive Pan/Zoom Org Chart Canvas Controller (#/dept)
 * Supports drag-to-pan, wheel zoom, Fit-to-Screen, live search highlight + auto-center,
 * collapsible department branches, collapsible Headcount HUD, and interactive Mini-Map.
 */

const MIN_SCALE = 0.35;
const MAX_SCALE = 1.5;

export function mountOrgCanvas(root) {
  const stage = root.querySelector('[data-org-stage]');
  const world = root.querySelector('[data-org-world]');
  const tree = root.querySelector('[data-org-tree]');
  if (!stage || !world || !tree) return;

  const pctEl = root.querySelector('[data-org-zoom-pct]');
  const searchInput = root.querySelector('[data-org-search-input]');
  const searchCount = root.querySelector('[data-org-search-count]');
  const distHud = root.querySelector('[data-org-dist]');
  const distToggle = root.querySelector('[data-org-dist-toggle]');
  const miniCanvas = root.querySelector('[data-org-minimap-canvas]');
  const miniBlocks = root.querySelector('[data-org-minimap-blocks]');
  const miniView = root.querySelector('[data-org-minimap-view]');
  const fsBtn = root.querySelector('[data-org-fullscreen]');
  const orgShell = root.querySelector('[data-org-shell]');
  const linksSvg = tree.querySelector('[data-org-links]');

  let scale = 1;
  let tx = 0;
  let ty = 0;
  let dragging = false;
  let moved = false;
  let startX = 0;
  let startY = 0;
  let origTx = 0;
  let origTy = 0;

  function clampScale(s) {
    return Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));
  }

  function treeSize() {
    return {
      w: Math.max(1, tree.offsetWidth),
      h: Math.max(1, tree.offsetHeight),
    };
  }

  function paintMiniMap() {
    if (!miniCanvas || !miniView) return;
    const { w: tw, h: th } = treeSize();
    const mw = miniCanvas.clientWidth;
    const mh = miniCanvas.clientHeight;
    if (!mw || !mh) return;

    const mScale = Math.min(mw / tw, mh / th);
    const offsetX = (mw - tw * mScale) / 2;
    const offsetY = (mh - th * mScale) / 2;

    // Viewport rectangle in world coords
    const sw = stage.clientWidth;
    const sh = stage.clientHeight;
    const vx = -tx / scale;
    const vy = -ty / scale;
    const vw = sw / scale;
    const vh = sh / scale;

    const left = offsetX + vx * mScale;
    const top = offsetY + vy * mScale;
    const width = Math.max(12, vw * mScale);
    const height = Math.max(8, vh * mScale);

    miniView.style.left = `${left}px`;
    miniView.style.top = `${top}px`;
    miniView.style.width = `${width}px`;
    miniView.style.height = `${height}px`;
  }

  function rebuildMiniBlocks() {
    if (!miniCanvas || !miniBlocks) return;
    const { w: tw, h: th } = treeSize();
    const mw = miniCanvas.clientWidth;
    const mh = miniCanvas.clientHeight;
    if (!mw || !mh) return;
    const mScale = Math.min(mw / tw, mh / th);
    const offsetX = (mw - tw * mScale) / 2;
    const offsetY = (mh - th * mScale) / 2;

    const treeRect = tree.getBoundingClientRect();
    const items = tree.querySelectorAll('.oc2-exec-card, .oc2-mgmt-card, .oc2-col, .oc2-site-lead-card');
    const frag = document.createDocumentFragment();
    items.forEach((el) => {
      const r = el.getBoundingClientRect();
      const rx = (r.left - treeRect.left) / scale;
      const ry = (r.top - treeRect.top) / scale;
      const rw = r.width / scale;
      const rh = r.height / scale;
      const dot = document.createElement('span');
      dot.className = 'oc-minimap-dot';
      dot.style.left = `${offsetX + rx * mScale}px`;
      dot.style.top = `${offsetY + ry * mScale}px`;
      dot.style.width = `${Math.max(2, rw * mScale)}px`;
      dot.style.height = `${Math.max(2, rh * mScale)}px`;
      frag.appendChild(dot);
    });
    miniBlocks.replaceChildren(frag);
  }

  function drawOrgLines() {
    if (!linksSvg) return;
    const tr = tree.getBoundingClientRect();
    const s = scale || 1;
    const boxOf = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return null;
      return {
        left: (r.left - tr.left) / s,
        right: (r.right - tr.left) / s,
        top: (r.top - tr.top) / s,
        bottom: (r.bottom - tr.top) / s,
        cx: (r.left + r.width / 2 - tr.left) / s,
        cy: (r.top + r.height / 2 - tr.top) / s,
      };
    };

    const paths = [];
    const dots = [];
    const seg = (d) => paths.push(`<path d="${d}" fill="none" stroke="#141414" stroke-width="1.5" stroke-linecap="square" stroke-linejoin="miter"/>`);
    const dot = (x, y) => dots.push(`<rect x="${(x - 2.5).toFixed(1)}" y="${(y - 2.5).toFixed(1)}" width="5" height="5" fill="#141414"/>`);

    const exec = boxOf(tree.querySelector('.oc2-exec-card'));
    const mgmts = [...tree.querySelectorAll('.oc2-mgmt-card')].map(boxOf).filter(Boolean);
    const depotBox = tree.querySelector('.oc2-op-box.is-depot');
    const siteBox = tree.querySelector('.oc2-op-box.is-site');
    const depot = boxOf(depotBox);
    const site = boxOf(siteBox);

    // 1. Executive -> Management Pair
    if (exec && mgmts.length) {
      const midY = exec.bottom + (mgmts[0].top - exec.bottom) / 2;
      seg(`M ${exec.cx} ${exec.bottom} V ${midY}`);
      if (mgmts.length > 1) {
        const minX = Math.min(...mgmts.map((m) => m.cx));
        const maxX = Math.max(...mgmts.map((m) => m.cx));
        seg(`M ${minX} ${midY} H ${maxX}`);
      }
      for (const m of mgmts) {
        seg(`M ${m.cx} ${midY} V ${m.top}`);
        dot(m.cx, m.top);
      }
    }

    // 2. Management Pair -> DEPOT OPERATION & SITE OPERATION
    const opBoxes = [depot, site].filter(Boolean);
    if (mgmts.length && opBoxes.length) {
      const mgmtBottom = Math.max(...mgmts.map((m) => m.bottom));
      const opsTop = Math.min(...opBoxes.map((b) => b.top));
      const busY = mgmtBottom + (opsTop - mgmtBottom) * 0.52;
      for (const m of mgmts) {
        seg(`M ${m.cx} ${m.bottom} V ${busY}`);
        dot(m.cx, m.bottom);
      }
      const allX = [...mgmts.map((m) => m.cx), ...opBoxes.map((b) => b.cx)];
      seg(`M ${Math.min(...allX)} ${busY} H ${Math.max(...allX)}`);
      for (const b of opBoxes) {
        seg(`M ${b.cx} ${busY} V ${b.top}`);
        dot(b.cx, b.top);
      }
    }

    // 3. Inside DEPOT OPERATION: black header -> horizontal bus -> all columns
    if (depotBox && !depotBox.classList.contains('is-collapsed')) {
      const head = boxOf(depotBox.querySelector('.oc2-op-head'));
      const cols = [...depotBox.querySelectorAll('.oc2-col-head')].map(boxOf).filter(Boolean);
      if (head && cols.length) {
        const busY = head.bottom + (cols[0].top - head.bottom) * 0.55;
        seg(`M ${head.cx} ${head.bottom} V ${busY}`);
        if (cols.length > 1) {
          seg(`M ${cols[0].cx} ${busY} H ${cols[cols.length - 1].cx}`);
        }
        for (const c of cols) {
          seg(`M ${c.cx} ${busY} V ${c.top}`);
          dot(c.cx, c.top);
        }
      }
    }

    // 4. Inside SITE OPERATION: black header -> 鍾加慶 -> horizontal bus -> Electrical & Plant
    if (siteBox && !siteBox.classList.contains('is-collapsed')) {
      const head = boxOf(siteBox.querySelector('.oc2-op-head'));
      const lead = boxOf(siteBox.querySelector('.oc2-site-lead-card'));
      const cols = [...siteBox.querySelectorAll('.oc2-col-head')].map(boxOf).filter(Boolean);
      if (head && lead) {
        seg(`M ${head.cx} ${head.bottom} V ${lead.top}`);
        dot(lead.cx, lead.top);
      }
      const parent = lead || head;
      if (parent && cols.length) {
        const busY = parent.bottom + (cols[0].top - parent.bottom) * 0.52;
        seg(`M ${parent.cx} ${parent.bottom} V ${busY}`);
        if (cols.length > 1) {
          seg(`M ${cols[0].cx} ${busY} H ${cols[cols.length - 1].cx}`);
        }
        for (const c of cols) {
          seg(`M ${c.cx} ${busY} V ${c.top}`);
          dot(c.cx, c.top);
        }
      }
    }

    linksSvg.setAttribute('viewBox', `0 0 ${Math.ceil(tree.offsetWidth)} ${Math.ceil(tree.offsetHeight)}`);
    linksSvg.innerHTML = paths.join('') + dots.join('');
  }

  function applyTransform() {
    const rx = Math.round(tx);
    const ry = Math.round(ty);
    world.style.transform =
      Math.abs(scale - 1) < 0.005
        ? `translate(${rx}px, ${ry}px)`
        : `translate(${rx}px, ${ry}px) scale(${scale.toFixed(3)})`;
    if (pctEl) pctEl.textContent = `${Math.round(scale * 100)}%`;
    paintMiniMap();
  }

  function resetTo100() {
    scale = 1;
    const { w: tw } = treeSize();
    tx = Math.round((stage.clientWidth - tw) / 2);
    ty = 12;
    applyTransform();
    rebuildMiniBlocks();
    paintMiniMap();
  }

  function fitToStage() {
    const sw = stage.clientWidth;
    const sh = stage.clientHeight;
    const { w: tw, h: th } = treeSize();
    if (!sw || !sh) return;
    const pad = 28;
    const fitScale = clampScale(Math.min((sw - pad) / tw, (sh - pad) / th, 1));
    scale = fitScale;
    tx = Math.round((sw - tw * scale) / 2);
    ty = Math.max(10, Math.round((sh - th * scale) / 2));
    applyTransform();
    rebuildMiniBlocks();
    paintMiniMap();
  }

  function zoomAround(nextScale, cx, cy) {
    const clamped = clampScale(nextScale);
    if (clamped === scale) return;
    const wx = (cx - tx) / scale;
    const wy = (cy - ty) / scale;
    scale = clamped;
    tx = cx - wx * scale;
    ty = cy - wy * scale;
    applyTransform();
  }

  // Drag to pan
  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('.oc2-hud-dist, .oc2-minimap, [data-org-collapse]')) return;
    dragging = true;
    moved = false;
    startX = e.clientX;
    startY = e.clientY;
    origTx = tx;
    origTy = ty;
    stage.classList.add('is-dragging');
  });

  window.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
    tx = origTx + dx;
    ty = origTy + dy;
    applyTransform();
  });

  window.addEventListener('pointerup', () => {
    if (!dragging) return;
    dragging = false;
    stage.classList.remove('is-dragging');
    if (moved) {
      // Suppress accidental button click right after a pan drag
      const blockClick = (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
      };
      stage.addEventListener('click', blockClick, { capture: true, once: true });
      setTimeout(() => stage.removeEventListener('click', blockClick, { capture: true }), 50);
    }
  });

  // Wheel to zoom
  stage.addEventListener(
    'wheel',
    (e) => {
      if (e.target.closest('.oc2-hud-detail')) return;
      e.preventDefault();
      const rect = stage.getBoundingClientRect();
      const factor = e.deltaY < 0 ? 1.1 : 0.91;
      zoomAround(scale * factor, e.clientX - rect.left, e.clientY - rect.top);
    },
    { passive: false },
  );

  // Zoom toolbar buttons
  root.querySelectorAll('[data-org-zoom]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-org-zoom');
      const cx = stage.clientWidth / 2;
      const cy = stage.clientHeight / 2;
      if (mode === 'in') zoomAround(scale * 1.18, cx, cy);
      else if (mode === 'out') zoomAround(scale / 1.18, cx, cy);
      else if (mode === 'reset') {
        resetTo100();
      } else if (mode === 'fit') {
        fitToStage();
      }
    });
  });

  // Collapsible department branches
  root.querySelectorAll('[data-org-collapse]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const branch = btn.closest('[data-org-branch]');
      if (!branch) return;
      const collapsed = branch.classList.toggle('is-collapsed');
      const isBracketed = btn.classList.contains('oc2-col-toggle');
      btn.textContent = isBracketed ? (collapsed ? '[+]' : '[−]') : (collapsed ? '+' : '−');
      drawOrgLines();
      rebuildMiniBlocks();
      paintMiniMap();
    });
  });

  // Headcount HUD collapse toggle
  if (distToggle && distHud) {
    distToggle.addEventListener('click', (e) => {
      e.stopPropagation();
      const collapsed = distHud.classList.toggle('is-collapsed');
      distToggle.textContent = collapsed ? '明細 +' : '明細 −';
    });
  }

  // Click on Mini-Map to pan directly
  if (miniCanvas) {
    miniCanvas.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      const rect = miniCanvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const { w: tw, h: th } = treeSize();
      const mw = miniCanvas.clientWidth;
      const mh = miniCanvas.clientHeight;
      const mScale = Math.min(mw / tw, mh / th);
      const offsetX = (mw - tw * mScale) / 2;
      const offsetY = (mh - th * mScale) / 2;
      const wx = (mx - offsetX) / mScale;
      const wy = (my - offsetY) / mScale;
      tx = stage.clientWidth / 2 - wx * scale;
      ty = stage.clientHeight / 2 - wy * scale;
      applyTransform();
    });
  }

  // Live search highlight + auto-pan to first match
  if (searchInput) {
    const allNodes = [...tree.querySelectorAll('[data-org-node]')];
    searchInput.addEventListener('input', () => {
      const q = searchInput.value.trim().toLowerCase();
      let matches = 0;
      let firstMatch = null;
      for (const el of allNodes) {
        const hay = el.getAttribute('data-org-search') || '';
        const hit = Boolean(q) && hay.includes(q);
        el.classList.toggle('is-match', hit);
        if (hit) {
          matches += 1;
          if (!firstMatch) firstMatch = el;
          const branch = el.closest('[data-org-branch]');
          if (branch?.classList.contains('is-collapsed')) {
            branch.classList.remove('is-collapsed');
            const cbtn = branch.querySelector('[data-org-collapse]');
            if (cbtn) cbtn.textContent = '−';
          }
        }
      }
      if (searchCount) {
        searchCount.textContent = q ? `找到 ${matches} 位符合` : `共 ${allNodes.length} 人`;
      }
      if (firstMatch) {
        const treeRect = tree.getBoundingClientRect();
        const r = firstMatch.getBoundingClientRect();
        const wx = (r.left - treeRect.left + r.width / 2) / scale;
        const wy = (r.top - treeRect.top + r.height / 2) / scale;
        if (scale < 0.85) scale = 0.9;
        tx = stage.clientWidth / 2 - wx * scale;
        ty = stage.clientHeight / 2 - wy * scale;
        applyTransform();
      }
    });
  }

  // Full-screen toggle (keeps toolbar visible + supports Escape to exit)
  if (fsBtn && orgShell) {
    const setFullscreen = (on) => {
      orgShell.classList.toggle('is-fullscreen', on);
      fsBtn.textContent = on ? '退出全螢幕' : '全螢幕';
      requestAnimationFrame(() => {
        drawOrgLines();
        rebuildMiniBlocks();
        paintMiniMap();
      });
    };
    fsBtn.addEventListener('click', () => setFullscreen(!orgShell.classList.contains('is-fullscreen')));
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && orgShell.classList.contains('is-fullscreen')) {
        setFullscreen(false);
      }
    });
  }

  // Initial view: smart fit so the entire mockup-style chart sits crisp & centered (min 0.78x)
  requestAnimationFrame(() => {
    const sw = stage.clientWidth;
    const sh = stage.clientHeight;
    const { w: tw, h: th } = treeSize();
    const ideal = Math.min((sw - 36) / tw, (sh - 36) / th, 1);
    scale = clampScale(Math.max(0.76, ideal));
    tx = Math.round((sw - tw * scale) / 2);
    ty = Math.max(14, Math.round((sh - th * scale) / 2));
    applyTransform();
    drawOrgLines();
    rebuildMiniBlocks();
    paintMiniMap();
  });
}
