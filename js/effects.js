/* PriorityFixa samples page: motion add-on.
   Adds animation only. It never changes sizes, spacing or the order of
   anything on the page. */
(() => {
  'use strict';

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canHover = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const isInline = (el) => getComputedStyle(el).display === 'inline';
  const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';

  /* ---------- Scroll progress bar + header shadow ---------- */
  const progress = document.createElement('div');
  progress.className = 'fx-progress';
  progress.setAttribute('aria-hidden', 'true');
  progress.innerHTML = '<span></span>';
  document.body.append(progress);

  const header = $('.site-header');
  let ticking = false;
  const onScroll = () => {
    const y = window.scrollY;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    progress.style.setProperty('--fx-p', max > 0 ? (y / max).toFixed(4) : 0);
    if (header) header.classList.toggle('fx-scrolled', y > 8);
    ticking = false;
  };
  window.addEventListener('scroll', () => {
    if (!ticking) { requestAnimationFrame(onScroll); ticking = true; }
  }, { passive: true });
  onScroll();

  /* ---------- Entrance: items fade and rise in, one after another ---------- */
  if (!reduceMotion) {
    const groups = [
      ['#industries h1', '#industries .lead', '#industries .package', '#industries .other'],
      ['#how-it-works h2', '#how-it-works .trust-list > div'],
    ];
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        io.unobserve(e.target);
        const el = e.target;
        el.classList.remove('fx-hide');
        el.classList.add('fx-show');
        el.addEventListener('animationend', () => el.classList.remove('fx-show'), { once: true });
      });
    }, { threshold: 0, rootMargin: '0px 0px -8% 0px' });

    groups.forEach((selectors) => {
      let i = 0;
      selectors.forEach((sel) => $$(sel).forEach((el) => {
        el.style.setProperty('--fx-i', i++);
        el.classList.add('fx-hide');
        io.observe(el);
      }));
    });
  }

  /* ---------- Cards: pointer spotlight, ring, lift, click ripple ---------- */
  const cards = $$('.package');
  const lift = (el, to) => {
    if (reduceMotion || !el.animate) return;
    el.animate([{ translate: to }], { duration: 350, easing: EASE, fill: 'forwards' });
  };

  cards.forEach((card) => {
    card.classList.add('fx-card');
    // The overlay needs a positioned parent; "relative" does not move the card.
    if (getComputedStyle(card).position === 'static') card.style.position = 'relative';
    const glow = document.createElement('span');
    glow.className = 'fx-glow';
    glow.setAttribute('aria-hidden', 'true');
    card.append(glow);

    card.addEventListener('pointermove', (e) => {
      const r = card.getBoundingClientRect();
      glow.style.setProperty('--fx-x', (e.clientX - r.left) + 'px');
      glow.style.setProperty('--fx-y', (e.clientY - r.top) + 'px');
    });
    if (canHover) {
      card.addEventListener('pointerenter', () => lift(card, '0 -4px'));
      card.addEventListener('pointerleave', () => lift(card, '0 0'));
    }
    card.addEventListener('pointerdown', (e) => {
      if (reduceMotion) return;
      const r = card.getBoundingClientRect();
      const dot = document.createElement('span');
      dot.className = 'fx-ripple';
      dot.style.left = (e.clientX - r.left) + 'px';
      dot.style.top = (e.clientY - r.top) + 'px';
      glow.append(dot);
      dot.addEventListener('animationend', () => dot.remove(), { once: true });
    });
  });

  /* ---------- Automation: the highlight moves from card to card by itself ----------
     It pauses while someone is pointing at or tabbing through the cards. */
  const list = $('.package-list');
  if (list && cards.length > 1 && !reduceMotion) {
    let i = -1;
    let timer = null;
    let paused = false;
    let inView = false;

    const clear = () => cards.forEach((c) => {
      if (c.classList.contains('fx-auto')) { c.classList.remove('fx-auto'); lift(c, '0 0'); }
    });
    const step = () => {
      if (paused || document.hidden) return;
      clear();
      i = (i + 1) % cards.length;
      cards[i].classList.add('fx-auto');
      lift(cards[i], '0 -4px');
    };
    const start = () => { if (!timer) { timer = setInterval(step, 2600); setTimeout(step, 1200); } };
    const stop = () => { clearInterval(timer); timer = null; clear(); };

    new IntersectionObserver(([e]) => {
      inView = e.isIntersecting;
      inView ? start() : stop();
    }, { rootMargin: '-25% 0px -25% 0px' }).observe(list); // any part of the list in the middle of the screen (works for tall one-column lists on phones too)

    const pause = () => { paused = true; clear(); };
    const resume = () => { paused = false; };
    list.addEventListener('pointerenter', pause);
    list.addEventListener('pointerleave', resume);
    list.addEventListener('focusin', pause);
    list.addEventListener('focusout', resume);
  }

  /* ---------- "Start here" badge pulses gently ---------- */
  const badge = $('.package-featured .badge');
  if (badge && !isInline(badge)) badge.classList.add('fx-badge');

  /* ---------- Header WhatsApp link wiggles now and then ---------- */
  const wa = $('.header-link');
  if (wa && !reduceMotion && !isInline(wa)) {
    const wiggle = () => {
      if (document.hidden || window.scrollY > 200) return;
      wa.classList.remove('fx-wiggle');
      void wa.offsetWidth;
      wa.classList.add('fx-wiggle');
    };
    setTimeout(wiggle, 2500);
    setInterval(wiggle, 9000);
  }
})();
