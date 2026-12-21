// Module 4 additions to module 3's front-end script (public/assets/main-*.js, copied unchanged).
// M3's forms.js validates the forms and then only pretends to send them (a "Saadan..." pause and a
// success message, nothing is sent). In M4 a form that passes M3's checks is really POSTed to the server.
//
// How: forms.js handles "submit" on the form and always calls preventDefault(). This listener sits on
// the document, so it runs after it (the event bubbles up). If M3 found no errors (its error summary
// stays hidden), the form is submitted for real with form.submit(), and M3's pending fake-success step
// is switched off on this form so it can never show a success that did not happen.
document.addEventListener('submit', (e) => {
  const form = e.target;
  if (!(form instanceof HTMLFormElement) || !form.matches('form[data-form][method="post"]')) return;
  if (!e.defaultPrevented) return; // M3's script did not run: the browser submits normally
  const summary = form.querySelector('[data-form-summary]');
  if (summary && !summary.hidden) return; // M3 found errors and shows them
  const success = form.closest('[data-form-block]')?.querySelector('[data-form-success]');
  // M3's timer would hide the form and show the success block 400 ms later: make both no-ops.
  Object.defineProperty(form, 'hidden', { configurable: true, get: () => false, set: () => {} });
  if (success) Object.defineProperty(success, 'hidden', { configurable: true, get: () => true, set: () => {} });
  form.submit();
});
