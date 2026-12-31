import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { serve } from '../scripts/serve.mjs';

const browser = process.env.BROWSER_PATH || [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium'
].find(existsSync);
assert.ok(browser, 'Install Edge or Chromium, or set BROWSER_PATH to the executable.');

const profile = await mkdtemp(join(tmpdir(), 'vet-browser-test-'));
const server = await serve();
const preview = 'http://127.0.0.1:' + server.address().port;
const url = 'http://pharmacy.test/';
const child = spawn(browser, [
  '--headless=new', '--disable-gpu', '--disable-breakpad', '--disable-crash-reporter',
  '--disable-background-networking', '--no-first-run', '--no-proxy-server',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'
], { stdio: 'ignore' });
let socket;
let commandId = 0;
const pending = new Map();
const errors = [];
const deadline = setTimeout(() => {
  console.error('Browser tests exceeded the global timeout');
  socket?.close();
  child.kill();
  server.close();
  process.exitCode = 1;
}, 45000);

async function until(predicate, description) {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (await predicate()) return;
    await sleep(50);
  }
  throw new Error('Timed out: ' + description);
}

function command(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++commandId;
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Browser command timed out: ' + method));
    }, 4500);
    pending.set(id, response => {
      clearTimeout(timeout);
      if (response.error) reject(new Error(response.error.message));
      else resolve(response.result);
    });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const result = await command('Runtime.evaluate', { expression, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  return result.result.value;
}

async function viewport(width, height = 800) {
  await command('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await until(() => evaluate('innerWidth === ' + width), 'viewport size');
}

function key(key, code, windowsVirtualKeyCode) {
  const params = { key, code, windowsVirtualKeyCode };
  return command('Input.dispatchKeyEvent', { ...params, type: 'keyDown' })
    .then(() => command('Input.dispatchKeyEvent', { ...params, type: 'keyUp' }));
}

async function openPage() {
  const navigation = await command('Page.navigate', { url });
  assert.ok(!navigation.errorText, navigation.errorText);
  await until(() => evaluate('document.querySelector("#live-hours-badge")?.hidden === false'), 'page initialization');
}

try {
  const debugFile = join(profile, 'DevToolsActivePort');
  await until(() => existsSync(debugFile), 'browser startup');
  const port = (await readFile(debugFile, 'utf8')).split(/\r?\n/)[0];
  const pages = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  const page = pages.find(page => page.type === 'page');
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  socket.addEventListener('message', ({ data }) => {
    const response = JSON.parse(data);
    if (response.id) {
      pending.get(response.id)?.(response);
      pending.delete(response.id);
    } else if (response.method === 'Runtime.exceptionThrown') {
      errors.push(response.params.exceptionDetails.exception?.description ?? response.params.exceptionDetails.text);
    } else if (response.method === 'Fetch.requestPaused') {
      respond(response.params).catch(error => errors.push(error.message));
    }
  });
  await Promise.all(['Page.enable', 'Network.enable', 'Runtime.enable'].map(method => command(method)));
  // Serve the same HTTP response through DevTools. This lets browser tests run
  // on hosts where the browser's network process cannot reach localhost.
  async function respond({ requestId, request }) {
    const target = new URL(request.url);
    if (target.origin !== new URL(url).origin) {
      await command('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
      return;
    }
    const response = await fetch(preview + target.pathname + target.search);
    await command('Fetch.fulfillRequest', {
      requestId,
      responseCode: response.status,
      responseHeaders: [...response.headers].map(([name, value]) => ({ name, value })),
      body: Buffer.from(await response.arrayBuffer()).toString('base64')
    });
  }
  await command('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await command('Page.addScriptToEvaluateOnNewDocument', { source: `
    globalThis.policyViolations = [];
    document.addEventListener('securitypolicyviolation', event => policyViolations.push(event.violatedDirective));
    globalThis.testClock = '2026-12-26T04:59:00Z';
    globalThis.refreshIntervals = [];
    if (location.search === '?exception-test') {
      document.addEventListener('DOMContentLoaded', () => {
        const row = document.createElement('div');
        row.dataset.date = '2026-12-26';
        document.querySelector('.hours-table').append(row);
      });
    }
    const originalDate = Date;
    const originalInterval = setInterval;
    globalThis.Date = class extends originalDate {
      constructor(...args) { super(...(args.length ? args : [globalThis.testClock])); }
    };
    globalThis.setInterval = (callback, delay, ...args) => {
      if (delay === 15000) refreshIntervals.push(callback);
      return originalInterval(callback, delay, ...args);
    };
    if (location.protocol === 'http:') {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async value => { globalThis.testClipboard = value; } },
        configurable: true
      });
    }
  ` });
  await viewport(1366);
  await openPage();
  await until(() => evaluate(`[...document.fonts].some(face =>
    face.family === 'Vazirmatn' && face.status === 'loaded')`), 'local Vazirmatn file loads');
  assert.ok(await evaluate(`document.fonts.check('600 16px Vazirmatn', 'داروخانه دامپزشکی') &&
    getComputedStyle(document.body).fontFamily.startsWith('Vazirmatn') &&
    performance.getEntriesByName(location.origin + '/assets/Vazirmatn-Variable.woff2').some(entry => entry.decodedBodySize > 0)`));
  assert.ok(await evaluate(`!document.querySelector('#main-header .brand-logo').textContent.includes('مدیریت') &&
    document.querySelector('.footer-brand-sub').textContent.includes('مدیریت') &&
    parseFloat(getComputedStyle(document.querySelector('.nav-link')).fontSize) > 16`));
  assert.match(await evaluate('document.querySelector("#live-hours-text").textContent'), /امروز ساعت ۸:۳۰/);
  const hours = [
    ['2026-12-26T05:00:00Z', true, /۲۱:۳۰/],
    ['2026-12-26T18:00:00Z', false, /فردا ساعت ۸:۳۰/],
    ['2026-12-31T04:59:00Z', false, /امروز ساعت ۸:۳۰/],
    ['2026-12-31T16:30:00Z', false, /فردا ساعت ۱۰:۰۰/],
    ['2027-01-01T06:29:00Z', false, /امروز ساعت ۱۰:۰۰/],
    ['2027-01-01T06:30:00Z', true, /پذیرش نسخ اورژانسی/],
    ['2027-01-01T10:30:00Z', false, /فردا ساعت ۸:۳۰/]
  ];
  assert.equal(await evaluate('refreshIntervals.length'), 1);
  for (const [time, open, message] of hours) {
    const result = await evaluate(`testClock = ${JSON.stringify(time)}; refreshIntervals[0]();
      [document.querySelector("#live-hours-badge").classList.contains("open"),
       document.querySelector("#live-hours-text").textContent]`);
    assert.equal(result[0], open, time);
    assert.match(result[1], message, time);
  }
  console.log('PASS Tehran hours, opening boundaries, next opening, and periodic update');

  for (const width of [320, 390, 768, 900, 901, 1024, 1150, 1151, 1241, 1366]) {
    await viewport(width);
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'));
    assert.ok(await evaluate(`(() => {
      const nav = document.querySelector('.desktop-nav');
      const toggle = document.querySelector('#mobile-menu-toggle');
      if (innerWidth <= 1150) return nav.getClientRects().length === 0 && toggle.getClientRects().length === 1;
      const brand = document.querySelector('.brand-logo').getBoundingClientRect();
      const action = document.querySelector('.header-actions').getBoundingClientRect();
      const menu = nav.getBoundingClientRect();
      return toggle.getClientRects().length === 0 && menu.right <= brand.left + 1 &&
        menu.left >= action.right - 1 && [...nav.querySelectorAll('.nav-link')].every(link => {
          const range = document.createRange();
          range.selectNodeContents(link);
          return range.getClientRects().length === 1;
        });
    })()`), 'header layout at ' + width + 'px');
  }
  await viewport(390);
  const closedFocus = await evaluate(`document.querySelector('.mobile-nav-link').focus();
    document.activeElement.matches('.mobile-nav-link')`);
  assert.equal(closedFocus, false);
  await evaluate('document.querySelector("#mobile-menu-toggle").focus()');
  assert.equal(await evaluate('document.activeElement.id'), 'mobile-menu-toggle');
  await key(' ', 'Space', 32);
  assert.equal(await evaluate('document.querySelector("#mobile-menu-toggle").getAttribute("aria-expanded")'), 'true');
  assert.match(await evaluate('getComputedStyle(document.querySelector(".mobile-nav-link[aria-current]")).backgroundImage'), /gradient/);
  await key('Escape', 'Escape', 27);
  assert.ok(await evaluate('document.querySelector("#mobile-drawer").hidden && document.activeElement.id === "mobile-menu-toggle"'));
  await evaluate(`document.querySelector('#mobile-menu-toggle').click();
    document.querySelector('.mobile-nav-link[href="#services"]').click()`);
  await until(() => evaluate('document.querySelector(".mobile-nav-link[aria-current]")?.hash === "#services"'), 'mobile active link');
  assert.ok(await evaluate('document.querySelector("#mobile-drawer").hidden && document.activeElement.id === "services"'));
  console.log('PASS responsive widths and mobile menu keyboard behavior');

  await viewport(1366);
  await evaluate(`document.querySelector('.nav-link[href="#hero"]').click()`);
  await until(() => evaluate('document.querySelector("#nav-cat-companion").dataset.target === "#hero" && scrollY === 0'), 'cat at home');
  await evaluate(`document.querySelector('.nav-link[href="#contact"]').click()`);
  await until(() => evaluate('document.querySelector("#nav-cat-companion").dataset.target === "#contact"'), 'direct cat destination');
  assert.equal(await evaluate('document.querySelector("#nav-cat-companion").dataset.motion'), 'jump');
  for (let sample = 0; sample < 16; sample++) {
    assert.deepEqual(await evaluate(`[
      document.querySelector('#nav-cat-companion').dataset.target,
      document.querySelector('.nav-link[aria-current]').hash
    ]`), ['#contact', '#contact']);
    await sleep(45);
  }

  const catBeside = hash => `(() => {
    const link = document.querySelector('.nav-link[href="${hash}"]');
    const cat = document.querySelector('#cat-jump-wrapper').getBoundingClientRect();
    const text = document.createRange();
    text.selectNodeContents(link);
    const label = text.getBoundingClientRect();
    const bounds = link.getBoundingClientRect();
    const gap = cat.left - label.right;
    return cat.width >= 30 && cat.right <= bounds.right + 1 && gap >= -1 && gap <= 2 &&
      Math.abs((cat.top + cat.bottom) - (bounds.top + bounds.bottom)) < 3;
  })()`;
  await until(() => evaluate(catBeside('#contact')), 'cat lands on the right of the clicked text');
  assert.ok(await evaluate(`(() => {
    const selected = document.querySelector('.nav-link[aria-current]');
    const other = document.querySelector('.nav-link:not([aria-current])');
    const cat = document.querySelector('#nav-cat-companion');
    const boxElement = document.querySelector('#nav-active-box');
    const box = boxElement.getBoundingClientRect();
    const link = selected.getBoundingClientRect();
    const figure = cat.getBoundingClientRect();
    const activeStyle = getComputedStyle(selected);
    const boxStyle = getComputedStyle(boxElement);
    return boxStyle.backgroundImage.includes('gradient') && parseFloat(boxStyle.borderRadius) > 0 &&
      getComputedStyle(other).backgroundImage === 'none' &&
      Number(getComputedStyle(cat).zIndex) > Number(boxStyle.zIndex) &&
      Number(activeStyle.zIndex) > Number(boxStyle.zIndex) &&
      Math.abs(box.left - link.left) < 1 && Math.abs(box.width - link.width) < 1 &&
      figure.left >= box.left && figure.right <= box.right && figure.top >= box.top && figure.bottom <= box.bottom;
  })()`));
  console.log('PASS the selected header box contains the cat and the mobile menu shows the same selection style');

  await evaluate(`
    window.rapidClicks = [];
    const cat = document.querySelector('#nav-cat-companion');
    const wrapper = document.querySelector('#cat-jump-wrapper');
    const x = () => cat.getBoundingClientRect().left;
    const y = () => wrapper.getBoundingClientRect().top - cat.parentElement.getBoundingClientRect().top;
    const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    (async () => {
      for (const hash of ['#hero', '#contact', '#services']) {
        const before = [x(), y()];
        document.querySelector('.nav-link[href="' + hash + '"]').click();
        await new Promise(requestAnimationFrame);
        rapidClicks.push({ hash, target: cat.dataset.target, motion: cat.dataset.motion,
          dx: Math.abs(x() - before[0]), dy: Math.abs(y() - before[1]) });
        if (hash !== '#services') await frame();
      }
      const end = document.querySelector('.nav-link[href="#services"]').getBoundingClientRect().right - cat.offsetWidth - 1;
      const start = x();
      window.lastJumpPositions = [start];
      for (let sample = 0; sample < 5; sample++) {
        await frame();
        lastJumpPositions.push(x());
      }
      window.lastJumpDirection = Math.sign(end - start);
      window.rapidClicksFinished = true;
    })();
  `);
  await until(() => evaluate('!!window.rapidClicksFinished'), 'consecutive clicks complete');
  const rapidClicks = await evaluate('rapidClicks');
  assert.equal(rapidClicks.length, 3);
  assert.ok(rapidClicks.every(({ hash, target, motion, dx, dy }) =>
    hash === target && motion === 'jump' && dx < 1.5 && dy < 1.5), JSON.stringify(rapidClicks));
  const [positions, direction] = await evaluate('[lastJumpPositions, lastJumpDirection]');
  assert.ok(direction !== 0 && positions.every((x, i) => !i || direction * (x - positions[i - 1]) >= -1));
  assert.ok(direction * (positions.at(-1) - positions[0]) > 4);
  await until(() => evaluate(catBeside('#services')), 'cat lands at the last option after rapid clicks');
  await until(() => evaluate(`Math.abs(document.querySelector('#services').getBoundingClientRect().top -
    parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-anchor-offset'))) < 3`),
    'the page also reaches the last clicked section');
  console.log('PASS rapid clicks retarget from the current painted position and land on the last choice');

  await evaluate(`document.querySelector('#faq').scrollIntoView({ behavior: 'instant' })`);
  await until(() => evaluate(catBeside('#faq')), 'start wheel test with multiple sections above');
  await evaluate(`{
    window.catScrollTrace = [];
    const cat = document.querySelector('#nav-cat-companion');
    const box = document.querySelector('#nav-active-box');
    window.catScrollObserver = new MutationObserver(() => {
      catScrollTrace.push([cat.dataset.target, document.querySelector('.nav-link[aria-current]').hash, window.scrollY,
        cat.dataset.motion, box.getBoundingClientRect().right - cat.getBoundingClientRect().right]);
    });
    catScrollObserver.observe(cat, { attributes: true, attributeFilter: ['data-target'] });
  }`);
  for (let step = 0; step < 6; step++) {
    await command('Input.dispatchMouseEvent', {
      type: 'mouseWheel', x: 700, y: 500, deltaX: 0, deltaY: -950
    });
    await sleep(55);
  }
  await until(() => evaluate('scrollY === 0 && document.querySelector("#nav-cat-companion").dataset.target === "#hero"'),
    'cat tracks genuine wheel scrolling back to the top');
  const scrollTrace = await evaluate('catScrollObserver.disconnect(); catScrollTrace');
  assert.ok(scrollTrace.some(([target, , y]) => y > 0 && ['#services', '#doctor'].includes(target)));
  assert.ok(scrollTrace.every(([target, active, , motion, spacing]) =>
    target === active && motion === 'glide' && Math.abs(spacing - 1) < 1));

  await evaluate(`document.querySelector('#contact').scrollIntoView({ behavior: 'instant' })`);
  await until(() => evaluate(catBeside('#contact')), 'cat lands by the active label after a fast scroll across several sections')
    .catch(async error => {
      const state = await evaluate(`(() => {
        const cat = document.querySelector('#nav-cat-companion');
        const link = document.querySelector('.nav-link[href="#contact"]');
        const range = document.createRange();
        range.selectNodeContents(link);
        return { active: cat.dataset.target, cat: cat.getBoundingClientRect().toJSON(),
          link: link.getBoundingClientRect().toJSON(), label: range.getBoundingClientRect().toJSON(),
          y: window.scrollY, top: document.querySelector('#contact').getBoundingClientRect().top };
      })()`);
      throw new Error(error.message + ': ' + JSON.stringify(state));
    });
  assert.equal(await evaluate('document.querySelector("#nav-cat-companion").dataset.motion'), 'glide');
  console.log('PASS actual wheel input and a fast scroll update the cat with the current section');

  for (const filter of ['pets', 'livestock', 'equine', 'consultation', 'all']) {
    const visible = await evaluate(`document.querySelector('[data-filter="${filter}"]').click();
      [...document.querySelectorAll('.service-card:not([hidden])')].map(card => card.dataset.category)`);
    if (filter === 'all') assert.equal(visible.length, 4);
    else assert.deepEqual(visible, [filter]);
  }
  await evaluate(`document.querySelector('[data-filter="pets"]').click();
    document.querySelector("#doctor").scrollIntoView({ behavior: "instant" })`);
  await until(() => evaluate('document.querySelector(".nav-link[aria-current]")?.hash === "#doctor"'), 'desktop active link after reflow');
  await evaluate(`document.querySelector('[data-category="pets"] [data-open-category]').click()`);
  assert.equal(await evaluate('document.querySelectorAll("#category-modal-content li").length'), 5);
  await evaluate('document.querySelector("#btn-modal-consult").click()');
  assert.ok(await evaluate('document.querySelector("#consultation-modal").open && !document.querySelector("#category-modal").open'));
  for (let index = 0; index < 5; index++) {
    await key('Tab', 'Tab', 9);
    assert.ok(await evaluate('!!document.activeElement.closest("dialog[open]")'));
  }
  await key('Escape', 'Escape', 27);
  assert.ok(await evaluate('!document.querySelector("dialog[open]") && document.activeElement.matches("[data-open-category]")'));
  await evaluate('document.querySelector("#user-phone").focus()');
  assert.ok(await evaluate('document.activeElement.id !== "user-phone"'));
  console.log('PASS category filters, active section, and dialog keyboard focus');

  await evaluate(`document.querySelector('[data-open-consultation]').click();
    document.querySelector('#pet-type').selectedIndex = 1;
    document.querySelector('#medicine-name').value = 'LOCAL-TEST';
    document.querySelector('#user-note').value = 'PRIVATE-TEST';
    document.querySelector('#user-phone').value = 'bad';
    document.querySelector('#consultation-form').requestSubmit()`);
  assert.ok(await evaluate('document.querySelector("#consult-preview").hidden && !document.querySelector("#user-phone").validity.valid'));
  for (const phone of ['۰۹۱۱۲۳۴۵۶۷۸', '٠٩١١٢٣٤٥٦٧٨', '+۹۸۹۱۱۲۳۴۵۶۷۸', '09112345678', '']) {
    await evaluate(`document.querySelector('#user-phone').value = ${JSON.stringify(phone)};
      document.querySelector('#user-phone').dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#consultation-form').requestSubmit()`);
    assert.ok(await evaluate('!document.querySelector("#consult-preview").hidden'));
    const message = await evaluate('document.querySelector("#consult-message").value');
    assert.match(message, /LOCAL-TEST[\s\S]*PRIVATE-TEST/);
    assert.equal(message.includes('09112345678'), phone !== '');
  }
  assert.equal(await evaluate('location.origin'), new URL(url).origin);
  assert.equal(await evaluate('new URL(document.querySelector("#whatsapp-direct-link").href).search'), '');
  assert.equal(await evaluate('typeof testClipboard'), 'undefined');
  await evaluate('document.querySelector("#copy-consultation").click()');
  await until(() => evaluate('testClipboard.includes("PRIVATE-TEST")'), 'copy consultation');
  await evaluate(`navigator.clipboard.writeText = async () => { throw new Error('Permission denied'); };
    document.execCommand = () => false; document.querySelector('#copy-consultation').click()`);
  await until(() => evaluate('document.activeElement.id === "consult-message" && document.activeElement.selectionEnd > 0'),
    'manual copy fallback when clipboard permission is denied');
  await evaluate('navigator.clipboard.writeText = async value => { testClipboard = value; }');
  await key('Escape', 'Escape', 27);
  await until(() => evaluate('!document.querySelector("#consult-message").value'), 'discard dialog draft');
  await evaluate('document.querySelector("#copy-address").click()');
  await until(() => evaluate('testClipboard === document.querySelector(".method-address").textContent.trim()'), 'copy public address');
  console.log('PASS form validation, optional phone, copy, private draft, and destination URL');

  await viewport(390);
  await evaluate('document.querySelector(".faq-question").click()');
  await viewport(320);
  assert.ok(await evaluate(`(() => {
    const answer = document.querySelector('details[open] .faq-answer');
    return answer.clientHeight >= answer.scrollHeight;
  })()`));
  await evaluate('document.querySelectorAll(".faq-question")[1].click()');
  assert.equal(await evaluate('document.querySelectorAll("details[open]").length'), 1);
  await command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await until(() => evaluate('document.querySelector("#particles-canvas").hidden'), 'reduced motion');
  assert.equal(await evaluate('getComputedStyle(document.documentElement).scrollBehavior'), 'auto');
  assert.ok(await evaluate('!document.querySelector(".google-map-iframe")'));
  await evaluate('document.querySelector("[data-map-src]").click()');
  assert.equal(await evaluate('new URL(document.querySelector(".google-map-iframe").src).hostname'), 'maps.google.com');
  await evaluate('document.querySelector("#site-footer, footer").scrollIntoView({ behavior: "instant" })');
  await until(() => evaluate('!document.querySelector("#back-to-top").hidden'), 'back-to-top button');
  await evaluate('document.querySelector("#back-to-top").click()');
  await until(() => evaluate('scrollY === 0'), 'return to top');
  assert.match(await evaluate('document.querySelector(".hero-img").currentSrc'), /hero-animals-640\.jpg$/);
  assert.equal(await evaluate('document.querySelector(".doctor-avatar-img").naturalWidth'), 560);
  assert.deepEqual(await evaluate('policyViolations'), []);
  assert.deepEqual(errors, []);
  console.log('PASS FAQ resize, reduced motion, opt-in map, back to top, images, and CSP');

  await command('Page.navigate', { url: url + '?exception-test' });
  await until(() => evaluate('document.querySelector("#live-hours-badge")?.hidden === false'), 'exception page');
  await evaluate('testClock = "2026-12-26T05:10:00Z"; refreshIntervals[0]()');
  assert.ok(await evaluate('document.querySelector("#live-hours-badge").classList.contains("closed")'));
  assert.match(await evaluate('document.querySelector("#live-hours-text").textContent'), /فردا ساعت ۸:۳۰/);
  console.log('PASS confirmed holiday overrides ordinary hours');

  await command('Emulation.setScriptExecutionDisabled', { value: true });
  await command('Page.reload');
  await until(() => evaluate('document.readyState === "complete" && document.querySelector("#mobile-menu-toggle").hidden'), 'no-script page');
  assert.ok(await evaluate(`document.querySelectorAll('.service-card:not([hidden])').length === 4 &&
    document.querySelector('a[href^="tel:"]') && document.querySelector('.faq-question')`));
  console.log('PASS static content remains available without JavaScript');
} finally {
  clearTimeout(deadline);
  socket?.close();
  child.kill();
  server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }).catch(() => {});
}
