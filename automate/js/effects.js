/* PriorityFixa samples: checkout motion add-on (same file for every sample).
   It only WATCHES the page and animates. It does not change how the cart,
   checkout, payment or assistant scripts work, and it never moves or
   resizes anything in the layout. */
(() => {
  'use strict';

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canHover = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const isInline = (el) => getComputedStyle(el).display === 'inline';
  const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
  const SPRING = 'cubic-bezier(0.34, 1.56, 0.64, 1)';
  const accent = () => `rgb(${getComputedStyle(document.documentElement).getPropertyValue('--fx-accent').trim() || '255, 122, 26'})`;
  const anim = (el, frames, opts) => (!reduceMotion && el && el.animate) ? el.animate(frames, { easing: EASE, ...opts }) : null;
  const restart = (el, cls) => { if (!el || reduceMotion) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); el.addEventListener('animationend', () => el.classList.remove(cls), { once: true }); };

  /* =====================================================================
     Toasts (fixed at the bottom, announced to screen readers)
     ===================================================================== */
  const toasts = document.createElement('div');
  toasts.className = 'fx-toasts';
  toasts.setAttribute('role', 'status');
  toasts.setAttribute('aria-live', 'polite');
  document.body.append(toasts);
  const toast = (text, kind = 'ok', ms = 2600) => {
    const t = document.createElement('div');
    t.className = `fx-toast ${kind}`;
    t.innerHTML = `<i aria-hidden="true">${kind === 'ok' ? '✓' : kind === 'bad' ? '!' : 'i'}</i><span></span>`;
    t.querySelector('span').textContent = text;
    toasts.append(t);
    while (toasts.children.length > 3) toasts.firstElementChild.remove();
    setTimeout(() => {
      if (reduceMotion) return t.remove();
      t.classList.add('out');
      t.addEventListener('animationend', () => t.remove(), { once: true });
    }, ms);
  };

  /* =====================================================================
     Scroll progress bar
     ===================================================================== */
  const progress = document.createElement('div');
  progress.className = 'fx-progress';
  progress.setAttribute('aria-hidden', 'true');
  progress.innerHTML = '<span></span>';
  document.body.append(progress);
  let ticking = false;
  window.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      const max = document.documentElement.scrollHeight - innerHeight;
      progress.style.setProperty('--fx-p', max > 0 ? (scrollY / max).toFixed(4) : 0);
      ticking = false;
    });
  }, { passive: true });

  /* =====================================================================
     Entrance: things fade and rise in as you scroll to them
     ===================================================================== */
  const seen = new WeakSet();
  const revealIO = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      revealIO.unobserve(e.target);
      e.target.classList.remove('fx-hide');
      e.target.classList.add('fx-show');
      e.target.addEventListener('animationend', () => e.target.classList.remove('fx-show'), { once: true });
    });
  }, { rootMargin: '0px 0px -6% 0px' });

  const reveal = (els) => {
    if (reduceMotion) return;
    let i = 0;
    els.forEach((el) => {
      if (seen.has(el)) return;
      seen.add(el);
      el.style.setProperty('--fx-i', Math.min(i++, 8));
      el.classList.add('fx-hide');
      revealIO.observe(el);
    });
  };

  reveal($$('.hero-content > *, .hero-media'));
  // Cart and checkout pages
  reveal($$('.page-header > :not(.checkout-steps), .checkout-steps li, .secure-badge, .checkout-grid > *'));
  // Schools & churches sample: plain .section blocks, the sample banner and panels
  reveal($$('.demo-banner, .section > h1, .section > h2, .section > p, .section > .actions, .section > .panel, .section .trust-list > div'));
  $$('.onepage-section').forEach((s) => reveal($$(':scope > h2, :scope > p, .topic-list, .social-row, .trust-list > div, .gallery-item, .faq details, .ai-chat, .checkout-details, #enquiry-form, .map-embed', s)));

  /* =====================================================================
     Cards that the shop and events scripts draw: stagger in + hover lift
     ===================================================================== */
  // #event-detail is the single-event page: its blocks fade in but do not lift.
  const grids = $$('#product-grid, #upcoming-events-list, #past-events-list, #event-detail');
  const hoverLift = (el) => {
    if (!canHover || el.dataset.fxLift) return;
    el.dataset.fxLift = '1';
    el.addEventListener('pointerenter', () => anim(el, [{ translate: '0 -4px' }], { duration: 300, fill: 'forwards' }));
    el.addEventListener('pointerleave', () => anim(el, [{ translate: '0 0' }], { duration: 300, fill: 'forwards' }));
  };
  const born = new WeakMap(); // when each card first appeared
  const drawn = new WeakSet(); // grids whose first batch of cards has been shown
  const handleGrid = (grid) => {
    const kids = Array.from(grid.children);
    if (!kids.length) return;
    kids.forEach((k) => { if (!born.has(k)) born.set(k, performance.now()); });
    // Only the first time the script fills the grid: if it redraws everything
    // later (e.g. after a ticket type changes), the cards must not fade in again.
    if (!drawn.has(grid)) { drawn.add(grid); reveal(kids); }
    if (grid.id !== 'event-detail') kids.forEach(hoverLift);
  };
  grids.forEach((g) => {
    handleGrid(g);
    new MutationObserver(() => handleGrid(g)).observe(g, { childList: true });

    // Numbers that change inside a card (seats left, price for the chosen
    // ticket type or quantity) flash briefly so the shopper notices.
    new MutationObserver((muts) => {
      const done = new Set();
      muts.forEach((m) => {
        if (m.target === g) return; // whole cards added: handled above
        const el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
        // Only short bits of text with a number in them (a price, "12 seats left"), not whole blocks
        if (!el || done.has(el) || !/\d/.test(el.textContent) || el.textContent.trim().length > 60) return;
        let card = el;
        while (card.parentElement && card.parentElement !== g) card = card.parentElement;
        if (performance.now() - (born.get(card) || 0) < 1500) return; // still being drawn
        done.add(el);
        anim(el, [{ color: accent() }, { color: accent(), offset: 0.5 }, {}], { duration: 900 });
      });
    }).observe(g, { childList: true, characterData: true, subtree: true });
  });
  $$('.gallery-item, .trust-list > div').forEach(hoverLift);

  /* =====================================================================
     Press feedback on every button
     ===================================================================== */
  document.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('.btn, button');
    if (!b || isInline(b)) return;
    anim(b, [{ scale: 1 }, { scale: 0.96 }, { scale: 1 }], { duration: 260 });
  }, { passive: true });

  /* =====================================================================
     Add to cart: count bump, dot flies to the cart, toast
     ===================================================================== */
  const count = $('#cart-count');
  const cartLink = count && count.closest('a');
  let lastAdd = null; // where the shopper last clicked inside shop / events / event dialog

  document.addEventListener('click', (e) => {
    const b = e.target.closest('button, .btn, [role="button"]');
    if (b && b.closest('#product-grid, #upcoming-events-list, #event-dialog, #event-detail')) {
      lastAdd = { x: e.clientX, y: e.clientY, t: performance.now(), el: b };
    }
  }, true);

  const flyToCart = (from) => {
    if (reduceMotion || !cartLink) return;
    const to = (isInline(count) ? cartLink : count).getBoundingClientRect();
    if (!to.width) return;
    const dot = document.createElement('div');
    dot.className = 'fx-fly';
    document.body.append(dot);
    const x1 = from.x, y1 = from.y;
    const x2 = to.left + to.width / 2, y2 = to.top + to.height / 2;
    const mx = (x1 + x2) / 2, my = Math.min(y1, y2) - 80; // arc upwards
    const a = dot.animate([
      { transform: `translate(${x1}px, ${y1}px) scale(1)`, opacity: 1 },
      { transform: `translate(${mx}px, ${my}px) scale(1.15)`, opacity: 1, offset: 0.5 },
      { transform: `translate(${x2}px, ${y2}px) scale(0.4)`, opacity: 0.6 },
    ], { duration: 700, easing: 'cubic-bezier(0.5, 0, 0.3, 1)' });
    a.onfinish = () => dot.remove();
    return a;
  };

  const bumpCount = () => {
    if (!count) return;
    if (!isInline(count)) restart(count, 'fx-bump');
    else anim(count, [{ color: accent() }, { color: accent(), offset: 0.6 }, {}], { duration: 900 });
    if (cartLink && !isInline(cartLink)) anim(cartLink, [{ scale: 1 }, { scale: 1.08 }, { scale: 1 }], { duration: 450, easing: SPRING });
  };

  if (count) {
    let prev = parseInt(count.textContent, 10) || 0;
    const settleUntil = performance.now() + 1500; // cart.js filling in the saved count on page load is not a change
    new MutationObserver(() => {
      const now = parseInt(count.textContent, 10) || 0;
      if (now === prev) return;
      if (performance.now() < settleUntil && !lastAdd) { prev = now; return; }
      const added = now > prev;
      prev = now;
      if (added) {
        const recent = lastAdd && performance.now() - lastAdd.t < 2000;
        const fly = recent ? flyToCart(lastAdd) : null;
        if (fly) fly.addEventListener('finish', bumpCount); else bumpCount();
        if (recent) anim(lastAdd.el, [{ scale: 1 }, { scale: 1.06 }, { scale: 1 }], { duration: 400, easing: SPRING });
        toast(recent ? 'Added to your order' : 'Order updated', 'ok', 2200);
        lastAdd = null;
      } else {
        bumpCount();
        toast(now === 0 ? 'Your order is empty' : 'Removed from your order', 'info', 2000);
      }
    }).observe(count, { childList: true, characterData: true, subtree: true });
  }

  /* =====================================================================
     Cart rows: new or changed lines pop in, totals flash
     ===================================================================== */
  // The cart list (#cart-page) and the order summary beside the checkout form
  // (#checkout-summary) are both watched the same way.
  const orderBoxes = $$('#cart-page, #checkout-summary');
  const cartPage = orderBoxes[0] || null;
  orderBoxes.forEach((cartPage) => {
    const rowsOf = () => {
      // A cart line is an <li>/<tr>, or an element whose class ends in item / row / line
      // (e.g. "cart-item", but not "cart-items" or "item-name"). Keep the outermost ones.
      const isRow = (el) => /^(li|tr)$/i.test(el.tagName) ||
        Array.from(el.classList).some((c) => /(^|[-_])(item|row|line)$/i.test(c));
      const marked = $$('*', cartPage).filter(isRow).filter((el) => {
        for (let p = el.parentElement; p && p !== cartPage; p = p.parentElement) if (isRow(p)) return false;
        return true;
      });
      return marked.length ? marked : Array.from(cartPage.children);
    };
    const totalsOf = () => $$('[class*="total"], [id*="total"]', cartPage);
    const keyOf = (el) => el.textContent.replace(/\s+/g, ' ').trim();
    let rowKeys = new Set(rowsOf().map(keyOf));
    let totalKeys = totalsOf().map(keyOf).join('|');
    let queued = false;

    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        const rows = rowsOf();
        const keys = new Set(rows.map(keyOf));
        rows.forEach((r) => { if (!rowKeys.has(keyOf(r))) restart(r, 'fx-pop-in'); });
        rowKeys = keys;

        const tk = totalsOf().map(keyOf).join('|');
        if (tk !== totalKeys) {
          totalsOf().forEach((t) => anim(t, [{ color: accent() }, { color: accent(), offset: 0.5 }, {}], { duration: 1000 }));
        }
        totalKeys = tk;
      });
    }).observe(cartPage, { childList: true, subtree: true, characterData: true });
  });

  /* =====================================================================
     Forms: shake fields the browser says are missing or wrong
     ===================================================================== */
  let shookAt = 0;
  document.addEventListener('invalid', (e) => {
    const f = e.target;
    if (!(f instanceof HTMLElement)) return;
    if (performance.now() - shookAt < 300) return; // only the first bad field per try
    shookAt = performance.now();
    restart(f, 'fx-shake');
  }, true);

  /* =====================================================================
     Payment result: watch the checkout area for messages
     ===================================================================== */
  // One-page samples use #checkout; separate checkout pages use .checkout-grid;
  // otherwise the whole <main> (cart page, payment status page).
  const checkout = $('#checkout') || $('.checkout-grid') || $('main');
  const RX = {
    ok: /(payment (was )?(received|successful|confirmed|complete)|paid successfully|receipt (number|no\.?|code))/i,
    bad: /(payment (failed|was cancelled|was canceled|declined)|failed|cancell?ed|insufficient|timed? ?out|did not go through|not found|no (student|match)|incorrect|invalid|wrong (code|number|name)|is not right|could not|couldn't)/i,
  };
  let lastResult = 0;

  const confetti = () => {
    if (reduceMotion) return;
    const c = document.createElement('canvas');
    c.className = 'fx-confetti';
    c.setAttribute('aria-hidden', 'true');
    const dpr = Math.min(devicePixelRatio || 1, 2);
    c.width = innerWidth * dpr; c.height = innerHeight * dpr;
    document.body.append(c);
    const ctx = c.getContext('2d');
    ctx.scale(dpr, dpr);
    const colors = [accent(), '#16a34a', '#facc15', '#3b82f6', '#ec4899'];
    const bits = Array.from({ length: 140 }, () => ({
      x: innerWidth / 2 + (Math.random() - 0.5) * 160, y: innerHeight * 0.45,
      vx: (Math.random() - 0.5) * 14, vy: -Math.random() * 13 - 4,
      r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.3,
      w: 6 + Math.random() * 6, h: 4 + Math.random() * 4, c: colors[Math.floor(Math.random() * colors.length)],
    }));
    const start = performance.now();
    const frame = (now) => {
      const t = now - start;
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      bits.forEach((b) => {
        b.vy += 0.35; b.vx *= 0.99; b.x += b.vx; b.y += b.vy; b.r += b.vr;
        ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.r);
        ctx.globalAlpha = Math.max(0, 1 - t / 2600);
        ctx.fillStyle = b.c; ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
        ctx.restore();
      });
      if (t < 2600) requestAnimationFrame(frame); else c.remove();
    };
    requestAnimationFrame(frame);
  };

  if (checkout) {
    new MutationObserver((muts) => {
      if (performance.now() - lastResult < 4000) return;
      for (const m of muts) {
        if (orderBoxes.some((b) => b.contains(m.target))) continue; // cart lines are not payment messages
        const host = m.target.nodeType === 1 ? m.target : m.target.parentElement;
        if (host && host.closest('.data-table')) continue; // report rows are not payment messages
        if (host && host.closest('.pay-status')) continue;  // status boxes have their own handling
        const nodes = m.type === 'characterData' ? [m.target] : Array.from(m.addedNodes);
        for (const n of nodes) {
          const text = (n.textContent || '').trim();
          if (!text) continue;
          const el = n.nodeType === 1 ? n : n.parentElement;
          if (RX.ok.test(text)) {
            lastResult = performance.now();
            confetti();
            if (el && !isInline(el)) restart(el, 'fx-pop-in');
            return;
          }
          if (RX.bad.test(text)) {
            lastResult = performance.now();
            if (el && !isInline(el)) restart(el, 'fx-shake');
            return;
          }
        }
      }
    }).observe(checkout, { childList: true, subtree: true, characterData: true });

    // A small "sending" pulse on the pay button when the form is submitted
    const form = $('#checkout-form');
    if (form) form.addEventListener('submit', () => {
      const b = $('button[type="submit"]', form);
      if (b && !isInline(b)) anim(b, [{ scale: 1 }, { scale: 0.95 }, { scale: 1.03 }, { scale: 1 }], { duration: 500, easing: SPRING });
    });
  }

  /* =====================================================================
     Order steps (Cart > Details > Pay): the current step's number pops,
     finished steps tick over, and if checkout.js moves the step along
     (e.g. to "Pay"), the new step pops too.
     ===================================================================== */
  const steps = $$('.checkout-steps li');
  if (steps.length) {
    const badge = (li) => $('span', li) || li;
    const pop = (li, delay = 0) => {
      const b = badge(li);
      if (isInline(b)) return;
      anim(b, [{ scale: 0.6, opacity: 0.4 }, { scale: 1.18, opacity: 1, offset: 0.6 }, { scale: 1 }], { duration: 600, delay, easing: SPRING });
    };
    steps.forEach((li, i) => {
      if (li.classList.contains('is-done')) pop(li, 250 + i * 120);
      if (li.classList.contains('is-current')) pop(li, 400 + i * 120);
    });
    new MutationObserver((muts) => muts.forEach((m) => {
      const li = m.target;
      const was = (m.oldValue || '').split(/\s+/);
      if (li.classList.contains('is-current') && !was.includes('is-current')) pop(li);
      if (li.classList.contains('is-done') && !was.includes('is-done')) pop(li);
    })).observe($('.checkout-steps'), { attributes: true, attributeFilter: ['class'], attributeOldValue: true, subtree: true });
  }

  /* =====================================================================
     Details carried over from the event page: briefly highlight them
     ===================================================================== */
  let carried = false;
  try { carried = !!sessionStorage.getItem('priorityfixa_attendee'); } catch (e) { /* storage blocked */ }
  const filled = carried ? $$('#checkout-form input').filter((i) => i.value && i.type !== 'hidden' && i.type !== 'submit') : [];
  if (filled.length) {
    const tint = `rgba(${getComputedStyle(document.documentElement).getPropertyValue('--fx-accent').trim() || '255, 122, 26'}, 0.18)`;
    filled.forEach((f, i) => anim(f, [{ backgroundColor: tint }, { backgroundColor: tint, offset: 0.4 }, {}], { duration: 1600, delay: 500 + i * 120 }));
    toast('We filled in the details you gave on the event page', 'info', 3400);
  }

  /* =====================================================================
     Panels the page script shows and hides (student card, payment form,
     "paid in full", report): pop in each time they appear
     ===================================================================== */
  const mainEl = $('main');
  if (mainEl) {
    new MutationObserver((muts) => muts.forEach((m) => {
      const el = m.target;
      if (m.oldValue === null || el.hidden) return;          // only hidden -> shown
      if (el.classList.contains('fx-hide') || isInline(el)) return; // its first fade-in handles it
      restart(el, 'fx-pop-in');
    })).observe(mainEl, { attributes: true, attributeFilter: ['hidden'], attributeOldValue: true, subtree: true });
  }

  /* ---------- Student card: figures flash when they change ---------- */
  const card = $('#student-card');
  if (card) {
    new MutationObserver((muts) => {
      const done = new Set();
      muts.forEach((m) => {
        const dd = (m.target.nodeType === 1 ? m.target : m.target.parentElement)?.closest('dd');
        if (!dd || done.has(dd) || card.hidden) return;
        done.add(dd);
        anim(dd, [{ color: accent() }, { color: accent(), offset: 0.5 }, {}], { duration: 900 });
      });
    }).observe(card, { childList: true, characterData: true, subtree: true });
  }

  /* ---------- "Pay full balance" fills the amount: highlight it ---------- */
  const fullBtn = $('#fees-full');
  const amountInput = $('#fees-amount');
  if (fullBtn && amountInput) {
    fullBtn.addEventListener('click', () => setTimeout(() => {
      const tint = `rgba(${getComputedStyle(document.documentElement).getPropertyValue('--fx-accent').trim() || '255, 122, 26'}, 0.2)`;
      anim(amountInput, [{ backgroundColor: tint }, { backgroundColor: tint, offset: 0.4 }, {}], { duration: 1200 });
    }, 0));
  }

  /* ---------- Payment status boxes (.pay-status) ----------
     app.js marks each message "pending", "error" or "success". While pending
     the box breathes gently; an error shakes it; success brings confetti.
     (Wording is used only if a box has none of those classes.) */
  const WAITING = /(check your phone|enter (your )?(m-?pesa )?pin|prompt (has been )?sent|waiting|processing|sending|creating your order)/i;
  $$('.pay-status').forEach((box) => {
    let last = '';
    const update = () => {
      const text = box.textContent.trim();
      const cls = box.classList;
      const kind = box.hidden || !text ? 'none'
        : cls.contains('success') ? 'ok'
        : cls.contains('error') ? 'bad'
        : cls.contains('pending') ? 'wait'
        : RX.ok.test(text) ? 'ok' : RX.bad.test(text) ? 'bad' : WAITING.test(text) ? 'wait' : 'none';
      cls.toggle('fx-waiting', kind === 'wait');
      const key = kind + '|' + text;
      if (key === last) return;
      last = key;
      if (kind === 'ok') { confetti(); restart(box, 'fx-pop-in'); }
      if (kind === 'bad') restart(box, 'fx-shake');
    };
    new MutationObserver(update).observe(box, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    update();
  });

  /* ---------- Report tables: rows slide in one after another ---------- */
  $$('.data-table tbody').forEach((tbody) => {
    new MutationObserver((muts) => {
      let i = 0;
      muts.forEach((m) => m.addedNodes.forEach((row) => {
        if (row.nodeType !== 1) return;
        anim(row, [{ opacity: 0, translate: '0 6px' }, { opacity: 1, translate: '0 0' }], { duration: 400, delay: Math.min(i++, 15) * 40, fill: 'backwards' });
      }));
    }).observe(tbody, { childList: true });
  });

  /* =====================================================================
     Event dialog, AI chat messages, floating WhatsApp
     ===================================================================== */
  const dialog = $('#event-dialog');
  if (dialog) dialog.classList.add('fx-dialog');

  const aiMessages = $('#ai-messages');
  if (aiMessages) {
    new MutationObserver((muts) => muts.forEach((m) => m.addedNodes.forEach((n) => {
      if (n.nodeType === 1 && !isInline(n)) restart(n, 'fx-pop-in');
    }))).observe(aiMessages, { childList: true });
  }

  const fab = $('#whatsapp-float, .whatsapp-float');
  if (fab && !reduceMotion && !isInline(fab)) {
    const nudge = () => { if (!document.hidden) restart(fab, 'fx-nudge'); };
    setTimeout(nudge, 4000);
    setInterval(nudge, 14000);
  }
})();
