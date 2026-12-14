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

  // Where the flight lands: the number itself, or the Cart link if the number is too small to see
  const cartTarget = () => {
    const r = count.getBoundingClientRect();
    return r.width ? r : cartLink ? cartLink.getBoundingClientRect() : r;
  };

  // The product's own picture flies along an arc to the cart. Falls back to an orange dot.
  const flyToCart = (from) => {
    if (reduceMotion || !count) return null;
    const to = cartTarget();
    if (!to.width) return null;
    const card = from.el && (from.el.closest('#product-grid > *, #upcoming-events-list > *, #event-detail, #event-dialog'));
    const img = card && card.querySelector('img');
    const start = img && img.getBoundingClientRect().width ? img.getBoundingClientRect() : null;
    const size = 64;
    const ghost = document.createElement('div');
    ghost.className = 'fx-fly' + (start ? ' fx-fly-pic' : '');
    if (start) ghost.style.backgroundImage = `url("${img.currentSrc || img.src}")`;
    document.body.append(ghost);
    const x1 = start ? start.left + start.width / 2 : from.x;
    const y1 = start ? start.top + start.height / 2 : from.y;
    const s1 = start ? Math.min(start.width, start.height, 220) / size : 1;
    const x2 = to.left + to.width / 2, y2 = to.top + to.height / 2;
    // lift first, then sweep to the cart; keep the arc on screen when the cart is in the header
    const mx = x1 + (x2 - x1) * 0.35, my = Math.max(Math.min(y1, y2) - 120, y2 + 90);
    const a = ghost.animate([
      { transform: `translate(${x1}px, ${y1}px) scale(${s1})`, opacity: 1, borderRadius: '14px' },
      { transform: `translate(${x1}px, ${y1 - 10}px) scale(${s1 * 0.9})`, opacity: 1, borderRadius: '50%', offset: 0.12 },
      { transform: `translate(${mx}px, ${my}px) scale(0.8)`, opacity: 1, borderRadius: '50%', offset: 0.5 },
      { transform: `translate(${x2}px, ${y2}px) scale(0.22)`, opacity: 0.9, borderRadius: '50%' }
    ], { duration: 850, easing: 'cubic-bezier(0.55, 0, 0.25, 1)', fill: 'forwards' });
    a.onfinish = () => ghost.remove();
    return a;
  };

  // Landing: a ring bursts from the cart, "+1" rises, and the cart link pulses
  const landOnCart = (added) => {
    if (!count) return;
    const to = cartTarget();
    if (!isInline(count)) restart(count, 'fx-bump');
    anim(count, [{ color: accent() }, { color: accent(), offset: 0.6 }, {}], { duration: 900 });
    if (reduceMotion || !to.width) return;
    const cx = to.left + to.width / 2, cy = to.top + to.height / 2;
    const ring = document.createElement('div');
    ring.className = 'fx-cart-ring';
    ring.style.left = cx + 'px'; ring.style.top = cy + 'px';
    const plus = document.createElement('div');
    plus.className = 'fx-cart-plus';
    plus.textContent = '+' + (added || 1);
    plus.style.left = cx + 'px'; plus.style.top = (to.bottom + 2) + 'px';
    document.body.append(ring, plus);
    ring.animate([{ opacity: 0.9, transform: 'translate(-50%,-50%) scale(0.4)' }, { opacity: 0, transform: 'translate(-50%,-50%) scale(2.6)' }], { duration: 600, easing: 'cubic-bezier(.2,.7,.3,1)' }).onfinish = () => ring.remove();
    plus.animate([
      { opacity: 0, transform: 'translate(-50%, 6px) scale(.6)' },
      { opacity: 1, transform: 'translate(-50%, 0) scale(1.1)', offset: 0.25 },
      { opacity: 1, transform: 'translate(-50%, 2px) scale(1)', offset: 0.7 },
      { opacity: 0, transform: 'translate(-50%, 10px) scale(.9)' }
    ], { duration: 1100, easing: 'ease-out' }).onfinish = () => plus.remove();
    if (cartLink) anim(cartLink, [{ backgroundColor: 'transparent' }, { backgroundColor: `rgba(${getComputedStyle(document.documentElement).getPropertyValue('--fx-accent').trim() || '255, 122, 26'}, .18)`, offset: 0.3 }, { backgroundColor: 'transparent' }], { duration: 900 });
  };
  const bumpCount = () => landOnCart(0);

  if (count) {
    let prev = parseInt(count.textContent, 10) || 0;
    let ours = null;     // text we put back while the picture is in the air
    let pageText = null; // the page's real count, shown when the picture lands
    const settleUntil = performance.now() + 1500; // cart.js filling in the saved count on page load is not a change
    new MutationObserver(() => {
      if (ours !== null && count.textContent === ours) return; // our own write
      if (pageText !== null) { pageText = count.textContent; ours = null; } // the page changed it again mid-flight
      const now = parseInt(count.textContent, 10) || 0;
      if (now === prev) return;
      if (performance.now() < settleUntil && !lastAdd) { prev = now; return; }
      const added = now > prev;
      const step = now - prev;
      const shownBefore = String(prev);
      prev = now;
      if (added) {
        const recent = lastAdd && performance.now() - lastAdd.t < 2000;
        const fly = recent ? flyToCart(lastAdd) : null;
        if (fly) {
          // keep showing the old number until the picture arrives, then count up
          pageText = count.textContent;
          if (pageText.trim() !== shownBefore && /^\s*\d+\s*$/.test(pageText)) { ours = shownBefore; count.textContent = ours; }
          let landed = false;
          const land = () => {
            if (landed) return; landed = true;
            if (pageText !== null && count.textContent !== pageText) { ours = pageText; count.textContent = pageText; }
            pageText = null; ours = null;
            landOnCart(step);
          };
          fly.addEventListener('finish', land);
          // Safety net: if the browser pauses the page mid-flight, still show the real number
          setTimeout(land, 1200);
        } else landOnCart(step);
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

  // Payment status boxes: Schools uses .pay-status, the Stall creates #payment-status
  const STATUS_BOXES = '.pay-status, .payment-status, #payment-status';
  if (checkout) {
    new MutationObserver((muts) => {
      if (performance.now() - lastResult < 4000) return;
      for (const m of muts) {
        if (orderBoxes.some((b) => b.contains(m.target))) continue; // cart lines are not payment messages
        const host = m.target.nodeType === 1 ? m.target : m.target.parentElement;
        if (host && host.closest('.data-table')) continue; // report rows are not payment messages
        if (host && host.closest(STATUS_BOXES)) continue;  // status boxes have their own handling
        const nodes = m.type === 'characterData' ? [m.target] : Array.from(m.addedNodes);
        for (const n of nodes) {
          const text = (n.textContent || '').trim();
          if (!text) continue;
          const el = n.nodeType === 1 ? n : n.parentElement;
          if (el && el.closest(STATUS_BOXES)) continue;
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
      if (el.id === 'report-area') return; // its rows carry the entrance (one entrance per container)
      restart(el, 'fx-pop-in');
    })).observe(mainEl, { attributes: true, attributeFilter: ['hidden'], attributeOldValue: true, subtree: true });
  }

  /* =====================================================================
     Schools & churches: the fees and giving flow, told as one story
       lookup  -> card arrives, balance counts, progress bar fills with it
       paying  -> phone badge with pulsing rings on the status box
       paid    -> balance counts down, bar fills, then the stamp lands
       giving  -> hearts rise from the Give button
       report  -> totals count up, balance bars grow, newest payment glows
     Everything is a layer on top of the page: nothing moves or resizes.
     ===================================================================== */
  const rgbAccent = () => getComputedStyle(document.documentElement).getPropertyValue('--fx-accent').trim() || '255, 122, 26';
  const money = (t) => { const m = String(t).replace(/,/g, '').match(/-?\d+(\.\d+)?/); return m ? Number(m[0]) : null; };
  const kesText = (n, like) => (/^\s*KES/i.test(like) ? 'KES ' : '') + Math.round(n).toLocaleString('en-KE');
  const anchor = (el) => { if (getComputedStyle(el).position === 'static') el.style.position = 'relative'; };

  // Count a figure from one amount to another, ending on exactly the page's own text.
  const written = new WeakMap();
  const countTo = (el, from, finalText, ms = 700) => {
    const to = money(finalText);
    if (reduceMotion || from === null || to === null || from === to) return Promise.resolve();
    el.__fxCount = (el.__fxCount || 0) + 1;
    const run = el.__fxCount, t0 = performance.now();
    return new Promise((done) => {
      // Timer-driven (not requestAnimationFrame) so it always finishes,
      // even if the visitor switches tabs while the payment completes.
      const step = () => {
        if (run !== el.__fxCount) return done();          // a newer count took over
        const p = Math.min(1, (performance.now() - t0) / ms), e = 1 - Math.pow(1 - p, 3);
        const text = p < 1 ? kesText(from + (to - from) * e, finalText) : finalText;
        written.set(el, text); el.textContent = text;
        p < 1 ? setTimeout(step, 16) : done();
      };
      step();
    });
  };

  /* ---------- Student card ---------- */
  const card = $('#student-card');
  let stampWanted = 0; // set when a fee payment succeeds; the stamp lands after the count
  if (card) {
    anchor(card);
    const dds = { name: $('#st-name'), fee: $('#st-fee'), paid: $('#st-paid'), bal: $('#st-balance') };
    const bar = document.createElement('div');
    bar.className = 'fx-paybar'; bar.setAttribute('aria-hidden', 'true');
    bar.innerHTML = '<i></i>';
    card.appendChild(bar);
    const stamp = document.createElement('div');
    stamp.className = 'fx-stamp'; stamp.setAttribute('aria-hidden', 'true');
    card.appendChild(stamp);

    const fill = (fromRatio, toRatio, ms) => {
      const i = bar.firstChild;
      i.style.transform = `scaleX(${toRatio})`;
      anim(i, [{ transform: `scaleX(${fromRatio})` }, { transform: `scaleX(${toRatio})` }], { duration: ms });
    };
    const land = (word, thump) => {
      if (stamp.textContent !== word) stamp.textContent = word;
      stamp.classList.toggle('fx-stamp-part', word !== 'PAID');
      stamp.classList.add('on');
      if (thump) anim(stamp, [
        { opacity: 0, scale: 2.2 },
        { opacity: 1, scale: 0.92, offset: 0.7 },
        { opacity: 1, scale: 1 }
      ], { duration: 420, easing: 'cubic-bezier(.3,1.4,.5,1)' });
      if (thump) anim(card, [{ translate: '0 0' }, { translate: '0 2px', offset: 0.75 }, { translate: '0 0' }], { duration: 420 });
    };
    const hideStamp = () => stamp.classList.remove('on');

    let prev = { name: '', paid: null, bal: null, ratio: 0 };
    let queued = false;
    new MutationObserver((muts) => {
      // React only when the page itself writes a figure: ignore our own count-up
      // writes and anything inside our stamp or progress bar.
      const fromPage = muts.some((m) => {
        const el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
        const dd = el && el.closest('dd');
        return dd && card.contains(dd) && written.get(dd) !== dd.textContent;
      });
      if (!fromPage) return;
      if (queued) return; queued = true;
      queueMicrotask(() => {
        queued = false;
        if (card.hidden) return;
        const name = dds.name.textContent, fee = money(dds.fee.textContent);
        const paidT = dds.paid.textContent, balT = dds.bal.textContent;
        const paid = money(paidT), bal = money(balT);
        if (paid === null || bal === null) return;
        const ratio = fee ? Math.max(0, Math.min(1, paid / fee)) : 0;
        const same = name === prev.name;
        if (!same) {
          // New student: the card is the lead; the figures count up with the bar
          hideStamp();
          countTo(dds.paid, 0, paidT, 650);
          fill(0, ratio, 650);
          if (bal <= 0) setTimeout(() => land('PAID', false), 500);
        } else if (paid !== prev.paid || bal !== prev.bal) {
          // Same student after a payment: count down, bar fills, then the stamp lands
          countTo(dds.paid, prev.paid, paidT, 800);
          fill(prev.ratio, ratio, 800);
          countTo(dds.bal, prev.bal, balT, 800).then(() => {
            if (stampWanted && performance.now() - stampWanted < 15000) { stampWanted = 0; land(bal <= 0 ? 'PAID' : 'RECEIVED', true); }
          });
        }
        prev = { name, paid, bal, ratio };
      });
    }).observe(card, { childList: true, characterData: true, subtree: true });
    new MutationObserver(() => { if (card.hidden) { hideStamp(); prev.name = ''; } })
      .observe(card, { attributes: true, attributeFilter: ['hidden'] });
  }

  /* ---------- "Pay full balance" fills the amount: highlight it ---------- */
  const fullBtn = $('#fees-full');
  const amountInput = $('#fees-amount');
  if (fullBtn && amountInput) {
    fullBtn.addEventListener('click', () => setTimeout(() => {
      const tint = `rgba(${rgbAccent()}, 0.2)`;
      anim(amountInput, [{ backgroundColor: tint }, { backgroundColor: tint, offset: 0.4 }, {}], { duration: 1200 });
    }, 0));
  }

  /* ---------- Hearts rising from a button (giving) ---------- */
  const hearts = (from) => {
    if (reduceMotion || !from) return;
    const r = from.getBoundingClientRect();
    const layer = document.createElement('div');
    layer.className = 'fx-hearts'; layer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(layer);
    const n = 14;
    for (let k = 0; k < n; k++) {
      const h = document.createElement('span');
      h.textContent = '♥';
      h.style.left = (r.left + r.width / 2) + 'px';
      h.style.top = (r.top + r.height / 2) + 'px';
      h.style.fontSize = (14 + Math.random() * 14) + 'px';
      layer.appendChild(h);
      const dx = (Math.random() - 0.5) * 220, dy = -(120 + Math.random() * 160), rot = (Math.random() - 0.5) * 50;
      h.animate([
        { opacity: 0, transform: 'translate(-50%,-50%) scale(.4)' },
        { opacity: 1, transform: `translate(calc(-50% + ${dx * 0.3}px), calc(-50% + ${dy * 0.3}px)) scale(1)`, offset: 0.25 },
        { opacity: 0, transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) rotate(${rot}deg) scale(.9)` }
      ], { duration: 1300 + Math.random() * 500, delay: k < 4 ? k * 30 : 120 + Math.random() * 200, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'both' });
    }
    setTimeout(() => layer.remove(), 2400);
  };

  /* ---------- Payment status boxes (.pay-status, #payment-status) ----------
     The page script marks each message "pending", "error" or "success".
     Pending: a phone badge with pulsing rings sits on the box's corner.
     Error: the box shakes. Success: fees -> stamp on the card; giving -> hearts;
     any other page -> confetti. (Wording is used only if a box has no class.) */
  const WAITING = /(check your phone|enter (your )?(m-?pesa )?pin|prompt (has been )?sent|waiting|processing|sending|creating your order)/i;
  const wiredBoxes = new WeakSet();
  const wireStatus = (box) => {
    if (wiredBoxes.has(box)) return;
    wiredBoxes.add(box);
    anchor(box);
    const badge = document.createElement('span');
    badge.className = 'fx-phone'; badge.setAttribute('aria-hidden', 'true');
    badge.style.position = 'absolute'; // never takes space, even if effects.css fails to load
    badge.innerHTML = '<b></b><b></b><svg viewBox="0 0 24 24" width="14" height="14"><rect x="6" y="2" width="12" height="20" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="18" r="1.2" fill="currentColor"/></svg>';
    box.appendChild(badge);
    const form = box.closest('form');
    const button = form && form.querySelector('button[type="submit"]');
    let last = '';
    const update = (muts) => {
      if (muts && muts.every((m) => m.target === badge || badge.contains(m.target) || [...m.addedNodes].includes(badge))) return;
      if (!box.contains(badge)) box.appendChild(badge); // app.js replaces the text, which removes the badge
      const text = box.textContent.trim();
      const cls = box.classList;
      const kind = box.hidden || !text ? 'none'
        : cls.contains('success') ? 'ok'
        : cls.contains('error') ? 'bad'
        : cls.contains('pending') ? 'wait'
        : RX.ok.test(text) ? 'ok' : RX.bad.test(text) ? 'bad' : WAITING.test(text) ? 'wait' : 'none';
      const wasWaiting = badge.classList.contains('on');
      badge.classList.toggle('on', kind === 'wait');
      if (kind === 'wait' && !wasWaiting) anim(badge, [{ opacity: 0, scale: 0.4 }, { opacity: 1, scale: 1 }], { duration: 300, easing: 'cubic-bezier(.3,1.4,.5,1)' });
      const key = kind + '|' + text;
      if (key === last) return;
      last = key;
      if (kind === 'bad') restart(box, 'fx-shake');
      if (kind === 'ok') {
        restart(box, 'fx-pop-in');
        if (box.closest('#give-form')) hearts(button || box);
        else if (box.closest('#fees-form') && card) stampWanted = performance.now();
        else confetti();
      }
    };
    new MutationObserver(update).observe(box, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class'] });
    update();
  };
  $$(STATUS_BOXES).forEach(wireStatus);
  // Status boxes a page script creates later (the Stall adds #payment-status on first use)
  new MutationObserver((muts) => muts.forEach((m) => m.addedNodes.forEach((n) => {
    if (n.nodeType !== 1) return;
    if (n.matches(STATUS_BOXES)) wireStatus(n);
    n.querySelectorAll && n.querySelectorAll(STATUS_BOXES).forEach(wireStatus);
  }))).observe(document.body, { childList: true, subtree: true });

  /* ---------- Report tables ----------
     First time the report opens: rows arrive as a short wave (first six only),
     totals count up, and each balance grows a bar showing how much is owed.
     Later refreshes (after a payment): only new rows move, and they glow. */
  const seenRows = new WeakMap();  // tbody -> Set of row keys already shown
  const lastNum = new Map();       // "tbody#label" -> last number shown
  const GAPS = [0, 45, 80, 105, 125, 140];
  $$('.data-table tbody').forEach((tbody) => {
    let queued = false;
    new MutationObserver(() => {
      if (queued) return; queued = true;
      setTimeout(() => {
        queued = false;
        const rows = [...tbody.rows];
        const keys = rows.map((r) => r.textContent.trim());
        const before = seenRows.get(tbody);
        const first = !before;
        seenRows.set(tbody, new Set(keys));
        if (rows.length === 1 && rows[0].cells.length === 1) return; // "No payments yet"

        rows.forEach((row, i) => {
          const isNew = !first && !before.has(keys[i]);
          if (first) anim(row, [{ opacity: 0, translate: '0 4px' }, { opacity: 1, translate: '0 0' }], { duration: 380, delay: GAPS[Math.min(i, GAPS.length - 1)], fill: 'backwards' });

          // Totals: count from the last shown figure (0 the first time)
          if (tbody.id === 'summary-body') {
            const cell = row.cells[row.cells.length - 1];
            const id = 'sum#' + row.cells[0].textContent;
            const prevN = lastNum.has(id) ? lastNum.get(id) : 0;
            lastNum.set(id, money(cell.textContent));
            countTo(cell, prevN, cell.textContent, first ? 900 : 700);
            if (!first && prevN !== money(cell.textContent)) anim(cell, [{ color: accent() }, { color: accent(), offset: 0.6 }, {}], { duration: 1200 });
          }

          // Fees owed: a bar behind the balance, as long as the share still owed
          if (tbody.id === 'outstanding-body' && row.cells.length >= 6) {
            const fee = money(row.cells[3].textContent), balance = money(row.cells[5].textContent);
            const share = fee ? Math.max(0, Math.min(1, balance / fee)) : 0;
            const td = row.cells[5];
            td.style.backgroundImage = `linear-gradient(rgba(${rgbAccent()}, .18), rgba(${rgbAccent()}, .18))`;
            td.style.backgroundRepeat = 'no-repeat';
            td.style.backgroundPosition = 'right center';
            td.style.backgroundSize = `${share * 100}% 70%`;
            anim(td, [{ backgroundSize: '0% 70%' }, { backgroundSize: `${share * 100}% 70%` }], { duration: 700, delay: 150 + GAPS[Math.min(i, GAPS.length - 1)], fill: 'backwards', easing: 'cubic-bezier(.2,.8,.2,1)' });
          }

          if (isNew) anim(row, [{ backgroundColor: `rgba(${rgbAccent()}, .28)` }, { backgroundColor: `rgba(${rgbAccent()}, .28)`, offset: 0.35 }, { backgroundColor: 'transparent' }], { duration: 2200 });
        });

        // Payments: the newest one glows once the wave has landed
        if (first && tbody.id === 'payments-body' && rows.length > 1) {
          const t = (r) => Date.parse(r.cells[0].textContent) || 0;
          const newest = rows.reduce((a, b) => (t(b) > t(a) ? b : a), rows[0]);
          anim(newest, [{ backgroundColor: 'transparent' }, { backgroundColor: `rgba(${rgbAccent()}, .25)`, offset: 0.3 }, { backgroundColor: 'transparent' }], { duration: 1800, delay: 450 });
        }
      });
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
