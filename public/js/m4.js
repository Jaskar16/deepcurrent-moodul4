// Module 4 additions to module 3's front-end script (public/assets/main-*.js, copied unchanged).
// M3's forms.js validates the forms and then only pretends to send them (a "Saadan..." pause and a
// success message, nothing is sent). In M4 a form that passes M3's checks is really POSTed to the server.

// This file runs before M3's script (views/partials/head-assets.hbs) and hands the forms over to it: forms.js looks for
// data-form, the page has data-m4-form. If this file does not load, forms.js finds no form and the browser submits it
// on its own, so nobody sees a thank-you for a form that was never sent.
document.querySelectorAll('form[data-m4-form]').forEach((form) => { form.dataset.form = form.dataset.m4Form; });

// forms.js handles "submit" on the form and always calls preventDefault(). This listener sits on the document, so it runs
// after it (the event bubbles up). If M3 found no errors (its error summary stays hidden), the form is submitted for real
// with form.submit(), and M3's pending fake-success step is switched off on this form.
// forms.js gives the button back after 400 ms, before a slow server has answered. The buttons then wait on ("Saadan...")
// until RESEND_MS after the press, so the form doesn't go out twice, and nobody presses a button that does nothing.
const RESEND_MS = 10_000;
let sentAt = -Infinity;
let release = () => {};
const submitButtons = () => document.querySelectorAll('form[data-m4-form] [type="submit"]');

function waitForServer(pressed) {
  let label = null;
  const busy = pressed.dataset.busyText;
  // Runs right after every change of the pressed button, before the page is painted: when forms.js puts its label back
  // (or the donation amount changes it), the label is kept for later and the waiting state returns.
  const hold = () => {
    if (pressed.textContent !== busy) { label = pressed.textContent; pressed.textContent = busy; }
    submitButtons().forEach((button) => { if (!button.disabled) button.disabled = true; });
  };
  const watcher = new MutationObserver(hold);
  watcher.observe(pressed, { attributes: true, attributeFilter: ['disabled'], childList: true, characterData: true, subtree: true });
  hold();
  const end = setTimeout(() => release(), RESEND_MS);
  release = () => {
    clearTimeout(end);
    watcher.disconnect();
    if (label !== null) pressed.textContent = label;
    submitButtons().forEach((button) => { button.disabled = false; });
    sentAt = -Infinity;
    release = () => {};
  };
}
// A page the browser kept for Back starts afresh. Firefox also remembers a disabled button on a page it loads again.
addEventListener('pageshow', () => {
  release();
  submitButtons().forEach((button) => { button.disabled = false; });
});
document.addEventListener('submit', (e) => {
  const form = e.target;
  if (!(form instanceof HTMLFormElement) || !form.matches('form[data-m4-form][method="post"]')) return;
  if (!e.defaultPrevented) return; // M3's script did not run: the browser submits normally
  const summary = form.querySelector('[data-form-summary]');
  if (summary && !summary.hidden) return; // M3 found errors and shows them
  const success = form.closest('[data-form-block]')?.querySelector('[data-form-success]');
  // M3's timer would hide the form and show the success block 400 ms later: make both no-ops. The sonar ring (ring.js)
  // skips a hidden block, so it plays only on the page the server sends back after a success.
  Object.defineProperty(form, 'hidden', { configurable: true, get: () => false, set: () => {} });
  if (success) Object.defineProperty(success, 'hidden', { configurable: true, get: () => true, set: () => {} });
  if (performance.now() - sentAt < RESEND_MS) return;
  sentAt = performance.now();
  waitForServer(form.querySelector('[type="submit"]'));
  form.submit();
});

// /ekspeditsioonid/: the server filters, searches, sorts and pages (GET query string). M3's filters.js is
// switched off on this page (the form has data-m4-filters, not data-filters), because it could only
// hide and sort the rows of the current page. Here a changed chip, select or sort loads the query URL
// at once (page 1); the search box waits for Enter or "Näita tulemusi". Without JS the form submits as is.
(() => {
  const form = document.querySelector('form[data-m4-filters]');
  if (!form) return;
  const toggle = form.querySelector('[data-filters-toggle]');
  const panel = form.querySelector('[data-filters-panel]');
  const count = document.querySelector('[data-results-count]');
  const FOCUS_KEY = 'dc-list-focus';

  const go = () => {
    const p = new URLSearchParams();
    for (const [k, v] of new FormData(form)) {
      const value = String(v).trim();
      if (value && !(k === 'jarjesta' && value === 'kuupaev')) p.set(k, value);
    }
    const qs = p.toString();
    try { sessionStorage.setItem(FOCUS_KEY, '1'); } catch { /* private mode: no focus move */ }
    location.assign(qs ? `${form.action.split('?')[0]}?${qs}` : form.action.split('?')[0]);
  };

  form.addEventListener('change', (e) => { if (e.target.name !== 'q') go(); });
  form.addEventListener('submit', (e) => { e.preventDefault(); go(); });

  // Back and Forward: the browser puts the last choices back into the fields, but the list is the one of this address.
  // reset() returns every field to what the server wrote for it.
  addEventListener('pageshow', (e) => {
    if (e.persisted || performance.getEntriesByType('navigation')[0]?.type === 'back_forward') form.reset();
  });

  // Phones: the three filters fold behind "Filtrid", as in M3.
  if (toggle && panel) {
    toggle.hidden = false;
    const setOpen = (open) => {
      toggle.setAttribute('aria-expanded', String(open));
      panel.classList.toggle('is-open', open);
    };
    toggle.addEventListener('click', () => setOpen(toggle.getAttribute('aria-expanded') !== 'true'));
    matchMedia('(max-width: 47.99em)').addEventListener('change', () => setOpen(false));
  }

  // After a filter change, focus the result count (as M3 did) so a screen reader hears "Leitud N ...".
  let moved = false;
  try { moved = sessionStorage.getItem(FOCUS_KEY) === '1'; sessionStorage.removeItem(FOCUS_KEY); } catch { /* ignore */ }
  if (moved && count) {
    count.setAttribute('tabindex', '-1');
    count.focus();
  }
})();
