/* Callback forms: native POST to /api/callback (stored in Supabase, email forwarded server-side), submit lock, bfcache guard.
 * On the first valid submit the browser sends the form normally (no fetch / AJAX). Right after that,
 * the submit button is disabled and shows "Sending...", and any later submit is blocked until the page
 * unloads, or until about 10s pass after a back/forward-cache restore, or the visitor edits a field.
 * Input fields are never disabled, so the native submit always carries name and phone.
 * Dispatches ivcs:callback-submitted once on the first valid submit (Google Ads, GA4 and PostHog listen). */
(function () {
  'use strict';

  var COOLDOWN_MS = 10000;
  var SS_LAST_SUBMIT = 'ivcs_callback_last_submit';
  var SS_GADS_FORM = 'ivcs_gads_callback_form';
  var submitPending = false;
  var unlockTimer = null;

  function isCallbackForm(form) {
    if (!form || form.tagName !== 'FORM') return false;
    if (form.id === 'callbackForm') return true;
    return !!(form.classList && form.classList.contains('quick-callback'));
  }

  function formLocation(form) {
    var d = form.getAttribute('data-callback-form');
    if (d) return d;
    if (form.id === 'callbackForm') return 'home-cta';
    return 'contact';
  }

  function getSubmitBtn(form) {
    return form.querySelector('button[type="submit"], input[type="submit"]');
  }

  function lastSubmitAge() {
    try {
      var ts = parseInt(sessionStorage.getItem(SS_LAST_SUBMIT) || '0', 10);
      return ts ? Date.now() - ts : Infinity;
    } catch (e) {
      return Infinity;
    }
  }

  function recentSubmit() {
    return lastSubmitAge() < COOLDOWN_MS;
  }

  function markSubmitStarted() {
    try {
      sessionStorage.setItem(SS_LAST_SUBMIT, String(Date.now()));
    } catch (e) {}
  }

  // Only the submit button is disabled. Never disable inputs/selects: disabled fields are not submitted.
  function lockButton(form, label) {
    form.dataset.ivcsLocked = '1';
    var btn = getSubmitBtn(form);
    if (!btn) return;
    if (!btn.dataset.ivcsLabel) {
      btn.dataset.ivcsLabel = btn.tagName === 'INPUT' ? btn.value : btn.innerHTML;
    }
    btn.disabled = true;
    btn.setAttribute('aria-disabled', 'true');
    if (btn.tagName === 'INPUT') btn.value = label;
    else btn.textContent = label;
  }

  function unlockForm(form) {
    delete form.dataset.ivcsLocked;
    delete form.dataset.ivcsBfcacheLock;
    var btn = getSubmitBtn(form);
    if (btn) {
      btn.disabled = false;
      btn.removeAttribute('aria-disabled');
      if (btn.dataset.ivcsLabel) {
        if (btn.tagName === 'INPUT') btn.value = btn.dataset.ivcsLabel;
        else btn.innerHTML = btn.dataset.ivcsLabel;
      }
    }
  }

  function unlockAll() {
    submitPending = false;
    if (unlockTimer) {
      clearTimeout(unlockTimer);
      unlockTimer = null;
    }
    document.querySelectorAll('form').forEach(function (form) {
      if (isCallbackForm(form)) unlockForm(form);
    });
    try {
      sessionStorage.removeItem(SS_LAST_SUBMIT);
    } catch (e) {}
  }

  function shouldBlock(form) {
    if (submitPending || form.dataset.ivcsLocked === '1') return true;
    return recentSubmit() && form.dataset.ivcsBfcacheLock === '1';
  }

  function fireSubmitted(form) {
    try {
      sessionStorage.setItem(SS_GADS_FORM, '1');
    } catch (e) {}
    try {
      document.dispatchEvent(
        new CustomEvent('ivcs:callback-submitted', {
          detail: {
            form: form,
            formLocation: formLocation(form),
            page: window.location.pathname
          }
        })
      );
    } catch (e) {}
  }

  document.addEventListener(
    'submit',
    function (e) {
      var form = e.target;
      if (!isCallbackForm(form)) return;

      if (shouldBlock(form)) {
        e.preventDefault();
        return;
      }

      if (typeof form.checkValidity === 'function' && !form.checkValidity()) {
        // Browser shows its validation message and does not submit; leave the form usable.
        return;
      }

      // First valid submit: let the native POST proceed (no preventDefault).
      submitPending = true;
      markSubmitStarted();
      form.dataset.ivcsLocked = '1';
      fireSubmitted(form);
      // Disable the button after this event finishes, so the form is serialized untouched.
      setTimeout(function () {
        lockButton(form, 'Sending\u2026');
      }, 0);
    },
    true
  );

  document.addEventListener(
    'input',
    function (e) {
      var form = e.target && e.target.closest && e.target.closest('form');
      if (!form || !isCallbackForm(form)) return;
      if (form.dataset.ivcsBfcacheLock === '1') unlockAll();
    },
    true
  );
  document.addEventListener(
    'change',
    function (e) {
      var form = e.target && e.target.closest && e.target.closest('form');
      if (!form || !isCallbackForm(form)) return;
      if (form.dataset.ivcsBfcacheLock === '1') unlockAll();
    },
    true
  );

  window.addEventListener('pageshow', function (ev) {
    if (!ev.persisted) return;
    // Back/forward from FormSubmit or /thank-you: the page comes back with the button still locked.
    if (!recentSubmit()) {
      if (submitPending || document.querySelector('form[data-ivcs-locked="1"]')) unlockAll();
      return;
    }
    document.querySelectorAll('form').forEach(function (form) {
      if (!isCallbackForm(form)) return;
      form.dataset.ivcsBfcacheLock = '1';
      lockButton(form, 'Sending\u2026');
    });
    var wait = Math.max(0, COOLDOWN_MS - lastSubmitAge());
    if (unlockTimer) clearTimeout(unlockTimer);
    unlockTimer = setTimeout(unlockAll, wait);
  });

  window.ivcsCallbackForm = {
    isCallbackForm: isCallbackForm,
    COOLDOWN_MS: COOLDOWN_MS,
    SS_LAST_SUBMIT: SS_LAST_SUBMIT
  };
})();
