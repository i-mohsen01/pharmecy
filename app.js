/**
 * داروخانه دامپزشکی نوریاقدی - دکتر فرهاد بازدار
 * Veterinary Pharmacy Landing Page - Interactive JavaScript Engine
 */

(function () {
  'use strict';


  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const faNumber = new Intl.NumberFormat('fa-IR', { useGrouping: false });
  const faMinute = new Intl.NumberFormat('fa-IR', { minimumIntegerDigits: 2 });
  const tehranClock = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });
  const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const faWeekdays = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنج‌شنبه', 'جمعه', 'شنبه'];

  function isReducedMotionPreferred() {
    return reducedMotion.matches;
  }

  document.addEventListener('DOMContentLoaded', () => {
    initLiveWorkingHours();
    initMobileMenu();
    initCategoryFilter();
    initBackToTop();
    initNavScrollSpy();
    initModalsAndEvents();
    initMap();
    initParallaxAndTilt();
    initParticleSystem();
  });

  function clockMinutes(time) {
    const [hour, minute] = time.split(':').map(Number);
    return hour * 60 + minute;
  }

  function displayTime(minutes) {
    return faNumber.format(Math.floor(minutes / 60)) + ':' +
      faMinute.format(minutes % 60);
  }

  function readShift(row) {
    const [opens, closes] = row.querySelectorAll('time');
    if (!opens || !closes) return null;
    return {
      opens: clockMinutes(opens.dateTime),
      closes: clockMinutes(closes.dateTime),
      emergency: row.hasAttribute('data-emergency')
    };
  }

  function initLiveWorkingHours() {
    const badge = document.getElementById('live-hours-badge');
    const text = document.getElementById('live-hours-text');
    const schedule = document.querySelector('.hours-table');
    const weekly = new Map();
    const exceptions = new Map();
    if (!badge || !text || !schedule) return;

    schedule.querySelectorAll('[data-days]').forEach(row => {
      const shift = readShift(row);
      row.dataset.days.split(' ').forEach(day => weekly.set(day, shift));
    });
    schedule.querySelectorAll('[data-date]').forEach(row => {
      exceptions.set(row.dataset.date, readShift(row));
    });

    function shiftFor(date) {
      const key = date.toISOString().slice(0, 10);
      return exceptions.has(key) ? exceptions.get(key) :
        weekly.get(weekdays[date.getUTCDay()]);
    }

    function refresh() {
      const { year, month, day, hour, minute } = Object.fromEntries(
        tehranClock.formatToParts(new Date()).map(({ type, value }) => [type, Number(value)])
      );
      const today = new Date(Date.UTC(year, month - 1, day));
      const now = hour * 60 + minute;
      const shift = shiftFor(today);
      const open = !!shift && now >= shift.opens && now < shift.closes;
      let message = 'داروخانه هم‌اکنون بسته است';

      if (open) {
        message = (shift.emergency ? 'پذیرش نسخ اورژانسی تا ' : 'داروخانه باز است. پذیرش تا ') +
          displayTime(shift.closes);
      } else {
        for (let offset = 0; offset <= exceptions.size + 7; offset++) {
          const date = new Date(today.getTime());
          date.setUTCDate(date.getUTCDate() + offset);
          const next = shiftFor(date);
          if (!next || (offset === 0 && now >= next.opens)) continue;
          const dayName = offset === 0 ? 'امروز' : offset === 1 ? 'فردا' : faWeekdays[date.getUTCDay()];
          message += '. پذیرش بعدی ' + dayName + ' ساعت ' + displayTime(next.opens);
          break;
        }
      }

      badge.classList.toggle('open', open);
      badge.classList.toggle('closed', !open);
      if (text.textContent !== message) text.textContent = message;
      badge.hidden = false;
    }

    refresh();
    window.setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) refresh();
    });
  }

  /* ==================== UTILS ==================== */
  function throttle(func, limit) {
    let inThrottle;
    return function() {
      const args = arguments;
      const context = this;
      if (!inThrottle) {
        func.apply(context, args);
        inThrottle = true;
        setTimeout(() => inThrottle = false, limit);
      }
    };
  }


  function initMobileMenu() {
    const toggle = document.getElementById('mobile-menu-toggle');
    const drawer = document.getElementById('mobile-drawer');
    const mobile = window.matchMedia('(max-width: 1150px)');

    function setMenu(open, restoreFocus = false) {
      toggle.setAttribute('aria-expanded', String(open));
      toggle.classList.toggle('open', open);
      drawer.hidden = !open;
      if (restoreFocus) toggle.focus();
    }

    toggle.hidden = false;
    toggle.addEventListener('click', () => setMenu(drawer.hidden));
    drawer.querySelectorAll('.mobile-nav-link').forEach(link => {
      link.addEventListener('click', () => {
        setMenu(false);
        document.getElementById(link.hash.slice(1))?.focus({ preventScroll: true });
      });
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !drawer.hidden) {
        event.preventDefault();
        setMenu(false, true);
      }
    });
    document.addEventListener('click', event => {
      if (!drawer.hidden && !drawer.contains(event.target) && !toggle.contains(event.target)) setMenu(false);
    });
    mobile.addEventListener('change', () => {
      if (mobile.matches) return;
      const hadFocus = drawer.contains(document.activeElement) || document.activeElement === toggle;
      setMenu(false);
      if (hadFocus) document.querySelector('.nav-link.active')?.focus();
    });
  }

  /* ==================== 4. 3D TILT & PARALLAX EFFECT ==================== */
  function initParallaxAndTilt() {
    if (isReducedMotionPreferred()) return;

    const heroCard = document.getElementById('hero-visual-card');
    if (!heroCard) return;
    
    let ticking = false;

    heroCard.addEventListener('mousemove', (e) => {
      if (window.innerWidth < 992 || isReducedMotionPreferred()) return;
      if (!ticking) {
        window.requestAnimationFrame(() => {
          const rect = heroCard.getBoundingClientRect();
          const cardCenterX = rect.left + rect.width / 2;
          const cardCenterY = rect.top + rect.height / 2;
          
          const x = (cardCenterX - e.clientX) / 25;
          const y = (cardCenterY - e.clientY) / 25;

          const wrapper = heroCard.querySelector('.hero-card-wrapper');
          if (wrapper) {
            wrapper.style.transform = `rotateY(${-x}deg) rotateX(${y}deg)`;
          }
          ticking = false;
        });
        ticking = true;
      }
    });

    heroCard.addEventListener('mouseleave', () => {
      const wrapper = heroCard.querySelector('.hero-card-wrapper');
      if (wrapper) {
        wrapper.style.transform = 'rotateY(0deg) rotateX(0deg)';
      }
    });
  }


  function initParticleSystem() {
    const canvas = document.getElementById('particles-canvas');
    const ctx = canvas?.getContext('2d');
    if (!ctx || !('IntersectionObserver' in window)) return;
    const narrow = window.matchMedia('(max-width: 479px)');
    let frame = null;
    let visible = false;
    let width, height, particles;

    function resize() {
      width = canvas.width = canvas.clientWidth || window.innerWidth;
      height = canvas.height = canvas.clientHeight || window.innerHeight;
      particles = Array.from({ length: window.innerWidth < 768 ? 15 : 40 }, () => ({
        x: Math.random() * width, y: Math.random() * height,
        radius: Math.random() * 2.5 + 1,
        vx: (Math.random() - 0.5) * 0.35, vy: (Math.random() - 0.5) * 0.35 - 0.15
      }));
    }

    function render() {
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = 'rgba(13, 148, 136, 0.4)';
      particles.forEach(p => {
        p.x = (p.x + p.vx + width) % width;
        p.y = (p.y + p.vy + height) % height;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
      });
      frame = requestAnimationFrame(render);
    }

    function refresh() {
      canvas.hidden = narrow.matches || reducedMotion.matches;
      const playing = !canvas.hidden && visible && !document.hidden;
      if (!playing && frame !== null) {
        cancelAnimationFrame(frame);
        frame = null;
        ctx.clearRect(0, 0, width, height);
      } else if (playing && frame === null) {
        resize();
        frame = requestAnimationFrame(render);
      }
    }

    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      refresh();
    }).observe(canvas);
    reducedMotion.addEventListener('change', refresh);
    narrow.addEventListener('change', refresh);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('resize', throttle(() => {
      if (frame !== null) resize();
    }, 200));
    refresh();
  }

  function initCategoryFilter() {
    const bar = document.querySelector('.supply-finder-bar');
    const buttons = [...bar.querySelectorAll('.tab-btn')];
    const cards = [...document.querySelectorAll('.service-card')];
    const status = document.getElementById('filter-status');
    bar.hidden = false;

    buttons.forEach(button => button.addEventListener('click', () => {
      buttons.forEach(item => {
        item.classList.toggle('active', item === button);
        item.setAttribute('aria-pressed', String(item === button));
      });
      let count = 0;
      cards.forEach(card => {
        const show = button.dataset.filter === 'all' || card.dataset.category === button.dataset.filter;
        card.hidden = !show;
        if (show) count++;
      });
      status.textContent = faNumber.format(count) + ' گروه نمایش داده شد.';
      window.dispatchEvent(new Event('pharmacy-layout-change'));
    }));
  }


  function initBackToTop() {
    const button = document.getElementById('back-to-top');
    const topLink = document.querySelector('.brand-logo') ||
      document.querySelector('.nav-link[href="#hero"]');
    function update() {
      button.hidden = window.scrollY <= 400 && document.activeElement !== button;
      button.classList.toggle('is-visible', !button.hidden);
    }
    window.addEventListener('scroll', update, { passive: true });
    button.addEventListener('blur', update);
    button.addEventListener('click', () => {
      (topLink?.getClientRects().length ? topLink : document.querySelector('#hero')).focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: isReducedMotionPreferred() ? 'instant' : 'smooth' });
    });
    update();
  }

  function initNavScrollSpy() {
    const header = document.querySelector('#main-header');
    const links = [...document.querySelectorAll('.nav-link, .mobile-nav-link')];
    const destinations = new Map(links.map(link => [link.hash, document.getElementById(link.hash.slice(1))]));
    const desktopLinks = new Map(links.filter(link => link.matches('.nav-link')).map(link => [link.hash, link]));
    const renderCat = createNavCat();
    let frame = null;
    let activeHash;
    let anchorOffset = 96;
    let navigation;
    let navigationId = 0;
    let lastScrollY = window.scrollY;
    let lastScrollTime = performance.now();
    let quickUntil = 0;

    function queueRefresh() {
      if (frame === null) frame = requestAnimationFrame(refresh);
    }

    function stopNavigation() {
      navigation = undefined;
      queueRefresh();
    }

    function sectionY(section) {
      const documentLimit = document.documentElement.scrollHeight - window.innerHeight;
      const top = section.getBoundingClientRect().top + window.scrollY - anchorOffset;
      return Math.max(0, Math.min(top, documentLimit));
    }

    function refresh(now) {
      frame = null;
      header.classList.toggle('scrolled', window.scrollY > 40);
      const { bottom, height } = header.getBoundingClientRect();
      const offset = Math.ceil(height) + 32;
      if (offset !== anchorOffset) {
        anchorOffset = offset;
        document.documentElement.style.setProperty('--header-anchor-offset', offset + 'px');
      }

      const destination = navigation;
      if (destination) {
        const progress = isReducedMotionPreferred() ? 1 :
          Math.max(0, Math.min(1, (now - destination.started) / destination.duration));
        const eased = progress * progress * (3 - 2 * progress);
        const y = destination.fromY + (sectionY(destinations.get(destination.hash)) - destination.fromY) * eased;
        window.scrollTo({ top: y, behavior: 'instant' });
        destination.writtenY = window.scrollY;
        if (progress >= 1) navigation = undefined;
      }

      const y = window.scrollY;
      const distance = Math.abs(y - lastScrollY);
      if (distance) {
        const elapsed = Math.max(8, Math.min(32, now - lastScrollTime));
        if (!destination && distance / elapsed >= 1.6) quickUntil = now + 260;
        lastScrollY = y;
        lastScrollTime = now;
      }

      let hash = destination?.hash;
      if (!hash) {
        // Use a line in the readable upper viewport so an incoming section
        // becomes active while it is in view, even under a tall sticky header.
        const activationLine = bottom + Math.min(180, (window.innerHeight - bottom) * 0.24);
        for (const [candidate, section] of destinations) {
          if (!hash || section.getBoundingClientRect().top <= activationLine) hash = candidate;
        }
      }
      if (hash !== activeHash) {
        for (const link of links) {
          const active = link.hash === hash;
          link.classList.toggle('active', active);
          if (active) link.setAttribute('aria-current', 'location');
          else link.removeAttribute('aria-current');
        }
        activeHash = hash;
      }

      if (renderCat(desktopLinks.get(hash), now, destination?.id, now < quickUntil) || navigation) queueRefresh();
    }

    for (const link of links) {
      link.addEventListener('click', event => {
        if (event.defaultPrevented || event.button !== 0 || event.ctrlKey ||
            event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        const fromY = window.scrollY;
        navigation = {
          hash: link.hash, id: ++navigationId, fromY, writtenY: fromY, started: performance.now(),
          duration: Math.min(650, 300 + Math.abs(sectionY(destinations.get(link.hash)) - fromY) / 10)
        };
        if (location.hash !== link.hash) history.pushState(null, '', link.hash);
        queueRefresh();
      });
    }

    window.addEventListener('scroll', () => {
      // A scrollbar drag or another scroll action can override our own scroll even without a wheel event.
      if (navigation && Math.abs(window.scrollY - navigation.writtenY) > 1) stopNavigation();
      else queueRefresh();
    }, { passive: true });
    window.addEventListener('wheel', event => {
      if (navigation && !event.ctrlKey && event.deltaY) stopNavigation();
    }, { passive: true });
    window.addEventListener('touchmove', stopNavigation, { passive: true });
    window.addEventListener('keydown', event => {
      if (!navigation || event.defaultPrevented ||
          event.target.closest?.('input, textarea, select, dialog, [contenteditable]')) return;
      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) stopNavigation();
    });
    window.addEventListener('hashchange', stopNavigation);
    window.addEventListener('popstate', stopNavigation);
    window.addEventListener('resize', queueRefresh);
    window.addEventListener('load', queueRefresh);
    window.addEventListener('pharmacy-layout-change', queueRefresh);
    reducedMotion.addEventListener('change', queueRefresh);
    document.querySelectorAll('details').forEach(item => item.addEventListener('toggle', queueRefresh));
    if ('ResizeObserver' in window) {
      const observer = new ResizeObserver(queueRefresh);
      observer.observe(header);
      destinations.forEach(section => observer.observe(section));
    }
    queueRefresh();
  }

  function createNavCat() {
    const cat = document.getElementById('nav-cat-companion');
    const wrapper = document.getElementById('cat-jump-wrapper');
    const box = document.getElementById('nav-active-box');
    const navElement = cat.parentElement;
    let position;
    let targetHash;
    let jump;
    let lastClick;
    let lastFrame;

    function paint(catWidth, catHeight) {
      cat.style.transform = 'translate3d(' + position.x + 'px,' + position.y + 'px,0)';
      wrapper.style.transform = 'translateY(' + position.lift + 'px) scaleX(-1)';
      const boxLeft = position.x + catWidth + 1 - position.width;
      const boxTop = position.y + (catHeight - position.height) / 2;
      box.style.transform = 'translate3d(' + boxLeft + 'px,' + boxTop + 'px,0)';
      box.style.width = position.width + 'px';
      box.style.height = position.height + 'px';
      if (box.hidden) {
        box.hidden = false;
        navElement.classList.add('has-active-box');
      }
    }

    return function render(link, now, clickId, quick) {
      if (!link?.getClientRects().length) {
        position = jump = targetHash = undefined;
        delete cat.dataset.target;
        box.hidden = true;
        navElement.classList.remove('has-active-box');
        return false;
      }

      if (cat.dataset.target !== link.hash) cat.dataset.target = link.hash;
      const nav = navElement.getBoundingClientRect();
      const label = link.getBoundingClientRect();
      const catWidth = cat.offsetWidth;
      const catHeight = cat.offsetHeight;
      const goal = {
        x: label.right - nav.left - catWidth - 1,
        y: (label.top + label.bottom) / 2 - nav.top - catHeight / 2,
        width: label.width,
        height: label.height
      };
      const elapsed = Math.min(34, Math.max(1, now - (lastFrame ?? now - 16)));
      lastFrame = now;

      if (!position || isReducedMotionPreferred()) {
        position = { ...goal, lift: 0 };
        jump = undefined;
        lastClick = clickId;
        targetHash = link.hash;
        paint(catWidth, catHeight);
        return false;
      }

      if (clickId !== undefined && clickId !== lastClick) {
        const distance = Math.hypot(goal.x - position.x, goal.y - position.y);
        // Start from the last painted coordinates, including the lift of an interrupted jump.
        jump = { from: { ...position }, started: now,
          duration: Math.min(460, Math.max(210, 170 + distance * 0.57)) };
        lastClick = clickId;
      } else if (!clickId && targetHash !== link.hash) {
        jump = undefined;
      }
      targetHash = link.hash;

      if (jump) {
        cat.dataset.motion = 'jump';
        const t = Math.min(1, (now - jump.started) / jump.duration);
        const progress = 1 - (1 - t) ** 2;
        position = {
          x: jump.from.x + (goal.x - jump.from.x) * progress,
          y: jump.from.y + (goal.y - jump.from.y) * progress,
          width: jump.from.width + (goal.width - jump.from.width) * progress,
          height: jump.from.height + (goal.height - jump.from.height) * progress,
          lift: jump.from.lift * (1 - t) - 10 * Math.sin(Math.PI * t)
        };
        if (t >= 1) jump = undefined;
      } else {
        cat.dataset.motion = 'glide';
        const step = 1 - Math.exp(-elapsed / (quick ? 30 : 70));
        position.x += (goal.x - position.x) * step;
        position.y += (goal.y - position.y) * step;
        position.width += (goal.width - position.width) * step;
        position.height += (goal.height - position.height) * step;
        position.lift *= 1 - step;
      }

      const moving = !!jump || Math.hypot(goal.x - position.x, goal.y - position.y,
        goal.width - position.width, goal.height - position.height, position.lift) > 0.65;
      if (!moving) position = { ...goal, lift: 0 };
      paint(catWidth, catHeight);
      return moving;
    };
  }

  function initModalsAndEvents() {
    const consultation = document.getElementById('consultation-modal');
    const category = document.getElementById('category-modal');
    const template = document.getElementById('category-modal-template');
    const content = document.getElementById('category-modal-content');
    const form = document.getElementById('consultation-form');
    const medicine = document.getElementById('medicine-name');
    const phone = document.getElementById('user-phone');
    const note = document.getElementById('user-note');
    const preview = document.getElementById('consult-preview');
    const message = document.getElementById('consult-message');
    let originalTrigger = null;

    function openDialog(dialog, trigger) {
      originalTrigger = trigger;
      dialog.showModal();
      document.body.classList.add('dialog-open');
    }

    function closeDialog(dialog, restoreFocus = true) {
      if (!dialog.open) return;
      dialog.close();
      document.body.classList.remove('dialog-open');
      if (restoreFocus) {
        originalTrigger?.focus();
        originalTrigger = null;
      }
    }

    [consultation, category].forEach(dialog => {
      dialog.querySelector('[data-close-dialog]').addEventListener('click', () => closeDialog(dialog));
      dialog.addEventListener('click', event => {
        if (event.target === dialog) closeDialog(dialog);
      });
      dialog.addEventListener('cancel', event => {
        event.preventDefault();
        closeDialog(dialog);
      });
    });
    consultation.addEventListener('close', () => {
      if (consultation.open) return;
      form.reset();
      medicine.setCustomValidity('');
      phone.setCustomValidity('');
      preview.hidden = true;
      message.value = '';
      consultation.querySelector('.dialog-toast').textContent = '';
    });

    document.querySelectorAll('[data-open-consultation]').forEach(trigger => {
      trigger.setAttribute('aria-haspopup', 'dialog');
      trigger.addEventListener('click', event => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        openDialog(consultation, trigger);
      });
    });

    document.querySelectorAll('[data-open-category]').forEach(trigger => {
      trigger.hidden = false;
      trigger.addEventListener('click', () => {
        const card = trigger.closest('.service-card');
        const clone = template.content.cloneNode(true);
        const icon = card.querySelector('.card-icon-box');
        clone.querySelector('.modal-icon-wrap').className = icon.className.replace('card-icon-box', 'modal-icon-wrap');
        clone.querySelector('.modal-icon-wrap i').className = icon.querySelector('i').className;
        clone.querySelector('.modal-title').textContent = card.querySelector('.card-title').textContent.trim();
        clone.querySelector('.category-modal-description').textContent = card.querySelector('.card-desc').textContent.trim();
        const items = clone.querySelector('.category-modal-items');
        card.querySelectorAll('.card-features li').forEach(source => {
          const item = document.createElement('li');
          item.textContent = source.textContent.trim();
          items.append(item);
        });
        clone.querySelector('#btn-modal-consult').addEventListener('click', () => {
          closeDialog(category, false);
          openDialog(consultation, trigger);
        });
        content.replaceChildren(clone);
        openDialog(category, trigger);
      });
    });

    function normalizePhone(value) {
      return value.trim().replace(/[۰-۹٠-٩]/g, digit => String(digit.charCodeAt(0) - (digit >= '۰' ? 0x06f0 : 0x0660)))
        .replace(/[ \t()-]/g, '').replace(/^(?:\+98|0098)(?=9)/, '0');
    }

    form.addEventListener('input', () => {
      medicine.setCustomValidity('');
      phone.setCustomValidity('');
      preview.hidden = true;
      message.value = '';
    });

    form.addEventListener('submit', event => {
      event.preventDefault();
      const normalizedPhone = normalizePhone(phone.value);
      medicine.setCustomValidity(medicine.value.trim() ? '' : 'نام دارو یا شرح درخواست را بنویسید.');
      phone.setCustomValidity(!normalizedPhone || /^09[0-9]{9}$/.test(normalizedPhone)
        ? '' : 'شماره موبایل را به شکل ۰۹۱۱۲۳۴۵۶۷۸ یا ‎+۹۸۹۱۱۲۳۴۵۶۷۸ وارد کنید.');
      if (!form.reportValidity()) return;

      const pet = document.getElementById('pet-type').value;
      const fields = ['سلام، برای استعلام موجودی دارو پیام می‌دهم.', 'گونه: ' + pet,
        'دارو یا شرح درخواست: ' + medicine.value.trim()];
      if (normalizedPhone) fields.push('شماره تماس: ' + normalizedPhone);
      if (note.value.trim()) fields.push('توضیحات: ' + note.value.trim());
      message.value = fields.join('\n');
      preview.hidden = false;
      message.focus();
    });

    document.getElementById('copy-consultation').addEventListener('click', async () => {
      if (await copyText(message.value)) {
        showToast('متن کپی شد. آن را در گفت‌وگوی واتس‌اپ بچسبانید.');
      } else {
        message.focus();
        message.select();
        showToast('متن آماده را دستی کپی کنید.', 'warning');
      }
    });

    const addressButton = document.getElementById('copy-address');
    addressButton.hidden = false;
    addressButton.addEventListener('click', async () => {
      const address = document.querySelector('.method-address').textContent.trim();
      const copied = await copyText(address);
      showToast(copied ? 'نشانی داروخانه کپی شد.' : 'نشانی را از متن همین کارت دستی کپی کنید.',
        copied ? 'success' : 'warning');
    });
  }

  async function copyText(text) {
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // The browser may deny clipboard permission. Try the selection fallback.
      }
    }

    const focused = document.activeElement;
    const area = document.createElement('textarea');
    area.className = 'clipboard-helper';
    area.readOnly = true;
    area.value = text;
    (focused?.closest('dialog[open]') || document.body).append(area);
    try {
      area.select();
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      area.remove();
      focused?.focus({ preventScroll: true });
    }
  }

  function initMap() {
    const button = document.querySelector('[data-map-src]');
    button.hidden = false;
    button.addEventListener('click', () => {
      const frame = document.createElement('iframe');
      frame.className = 'google-map-iframe';
      frame.title = 'موقعیت داروخانه نوریاقدی در گوگل مپس';
      frame.referrerPolicy = 'no-referrer';
      frame.src = button.dataset.mapSrc;
      button.parentElement.append(frame);
      button.hidden = true;
      frame.focus();
    }, { once: true });
  }

  const toastTimers = new WeakMap();
  function showToast(message, type = 'success') {
    const dialog = document.querySelector('dialog[open]');
    const status = dialog?.querySelector('.dialog-toast') || document.getElementById('toast-container');
    status.classList.toggle('toast-warning', type === 'warning');
    status.textContent = message;
    clearTimeout(toastTimers.get(status));
    toastTimers.set(status, setTimeout(() => { status.textContent = ''; }, 4500));
  }

})();
