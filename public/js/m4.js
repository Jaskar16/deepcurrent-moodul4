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
// forms.js gives the button back after 400 ms, before a slow server has answered. The pressed button then waits on
// ("Saadan...") until RESEND_MS after the press, and this form can't be sent again meanwhile. The page's other form stays
// usable. The button is aria-disabled, not disabled: a disabled button loses the focus, and a keyboard user their place.
const RESEND_MS = 10_000;
const waiting = new Map(); // form -> the function that ends its wait

function waitForServer(form) {
  const button = form.querySelector('[type="submit"]');
  const busy = button.dataset.busyText;
  let label = null;
  // Runs right after every change of the button's text, before the page is painted: when forms.js puts its label back
  // (or the donation amount changes it), the label is kept for later and the waiting text returns.
  const hold = () => {
    if (button.textContent !== busy) { label = button.textContent; button.textContent = busy; }
  };
  const watcher = new MutationObserver(hold);
  watcher.observe(button, { childList: true, characterData: true, subtree: true });
  hold();
  button.disabled = false; // forms.js has just disabled it
  button.setAttribute('aria-disabled', 'true');
  const end = setTimeout(() => waiting.get(form)?.(), RESEND_MS);
  waiting.set(form, () => {
    clearTimeout(end);
    watcher.disconnect();
    if (label !== null) button.textContent = label;
    button.removeAttribute('aria-disabled');
    waiting.delete(form);
  });
}
// Read by the page that answers the form (below).
const SENT_KEY = 'dc-form-sent';
const markSent = () => { try { sessionStorage.setItem(SENT_KEY, '1'); } catch { /* private mode: no focus move */ } };
// A page the browser kept for Back starts afresh.
addEventListener('pageshow', () => waiting.forEach((release) => release()));
// Pressed again (or Enter in a field) while its form waits: stopped here, before forms.js sees it.
document.addEventListener('submit', (e) => {
  if (!waiting.has(e.target)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
}, true);
document.addEventListener('submit', (e) => {
  const form = e.target;
  if (!(form instanceof HTMLFormElement) || !form.matches('form[data-m4-form][method="post"]')) return;
  if (!e.defaultPrevented) return markSent(); // M3's script did not run: the browser submits normally
  const summary = form.querySelector('[data-form-summary]');
  if (summary && !summary.hidden) return; // M3 found errors and shows them
  const success = form.closest('[data-form-block]')?.querySelector('[data-form-success]');
  // M3's timer would hide the form and show the success block 400 ms later: make both no-ops. The sonar ring (ring.js)
  // skips a hidden block, so it plays only on the page the server sends back after a success.
  Object.defineProperty(form, 'hidden', { configurable: true, get: () => false, set: () => {} });
  if (success) Object.defineProperty(success, 'hidden', { configurable: true, get: () => true, set: () => {} });
  waitForServer(form);
  markSent();
  form.submit();
});

// The page the server sent back after a form: the focus goes to its message (the thank-you, or the error summary), as
// forms.js does with its own. The form leaves a mark when it is sent, and only the page that answers it finds the mark: a
// plain load, a reload or Back leaves the focus alone (Safari calls the reload of a refused form a new visit).
(() => {
  let sent = false;
  try { sent = sessionStorage.getItem(SENT_KEY) === '1'; sessionStorage.removeItem(SENT_KEY); } catch { /* ignore */ }
  if (!sent || performance.getEntriesByType('navigation')[0]?.type !== 'navigate') return;
  // Read now, before forms.js can show an error of its own.
  const answers = [...document.querySelectorAll('[data-form-success]:not([hidden]), [data-form-summary]:not([hidden])')];
  if (!answers.length) return;
  // After "load" and the next frame: the browser first focuses the section named in the address (#ekspeditsioon, #annetus).
  // Chrome does that just before it draws a frame, on a fast page after "load", and would take the focus back. A visitor
  // who is already somewhere else on the page by then stays there.
  addEventListener('load', () => requestAnimationFrame(() => setTimeout(() => {
    const section = document.getElementById(location.hash.slice(1));
    if (![document.body, section].includes(document.activeElement)) return;
    // Two answers when a second form went out before the first one's page came: the one of this address.
    const answer = answers.find((el) => section?.contains(el)) ?? answers[0];
    answer.focus();
    // Safari's own focus scroll can stop just below the message (as in forms.js).
    if (answer.getBoundingClientRect().top < 0) answer.scrollIntoView({ block: 'center' });
  })));
})();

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
