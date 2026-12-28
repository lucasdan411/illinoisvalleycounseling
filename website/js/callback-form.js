/* Callback forms: AJAX via FormSubmit, submit lock, bfcache guard, redirect to /thank-you.
 * Dispatches ivcs:callback-submitted on successful POST (analytics listen for that, not raw submit). */
(function () {
  'use strict';

  var AJAX_URL = 'https://formsubmit.co/ajax/ivcounselingservices@gmail.com';
  var THANK_YOU = '/thank-you';
  var COOLDOWN_MS = 10000;
  var SS_LAST_SUBMIT = 'ivcs_callback_last_submit';
  var SS_GADS_FORM = 'ivcs_gads_callback_form';
  var PHONE = '(815) 993-1614';
  var submitPending = false;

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

  function recentSubmit() {
    try {
      var ts = parseInt(sessionStorage.getItem(SS_LAST_SUBMIT) || '0', 10);
      return ts && Date.now() - ts < COOLDOWN_MS;
    } catch (e) {
      return false;
    }
  }

  function markSubmitStarted() {
    try {
      sessionStorage.setItem(SS_LAST_SUBMIT, String(Date.now()));
    } catch (e) {}
  }

  function lockForm(form, label) {
    form.dataset.ivcsLocked = '1';
    var btn = getSubmitBtn(form);
    if (btn) {
      if (!btn.dataset.ivcsLabel) {
        btn.dataset.ivcsLabel = btn.tagName === 'INPUT' ? btn.value : btn.innerHTML;
      }
      btn.disabled = true;
      btn.setAttribute('aria-disabled', 'true');
      if (btn.tagName === 'INPUT') btn.value = label;
      else btn.textContent = label;
    }
    form.querySelectorAll('input, select, textarea, button').forEach(function (el) {
      if (el.type !== 'hidden') el.disabled = true;
    });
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
    form.querySelectorAll('input, select, textarea, button').forEach(function (el) {
      if (el.type !== 'hidden') el.disabled = false;
    });
    clearError(form);
  }

  function showError(form, message) {
    var el = form.querySelector('.ivcs-callback-error');
    if (!el) {
      el = document.createElement('p');
      el.className = 'ivcs-callback-error';
      el.setAttribute('role', 'alert');
      var btn = getSubmitBtn(form);
      if (btn && btn.parentNode) btn.parentNode.insertBefore(el, btn.nextSibling);
      else form.appendChild(el);
    }
    el.textContent = message;
  }

  function clearError(form) {
    var el = form.querySelector('.ivcs-callback-error');
    if (el) el.remove();
  }

  function payloadFromForm(form) {
    var data = {};
    var fd = new FormData(form);
    fd.forEach(function (value, key) {
      if (key === '_next') return;
      data[key] = value;
    });
    if (!data._subject) data._subject = 'New callback request from Illinois Valley Counseling website';
    if (!data._template) data._template = 'box';
    if (data._captcha === undefined) data._captcha = 'false';
    return data;
  }

  function fireSuccess(form) {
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
    window.location.href = THANK_YOU;
  }

  function submitAjax(form) {
    submitPending = true;
    markSubmitStarted();
    // Read the fields BEFORE locking: disabled inputs are left out of FormData.
    var body = payloadFromForm(form);
    lockForm(form, 'Sending…');
    clearError(form);
    return fetch(AJAX_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify(body)
    })
      .then(function (res) {
        return res.json().catch(function () {
          return {};
        }).then(function (json) {
          // FormSubmit AJAX can answer HTTP 200 with "success": "false" (e.g. form not activated for AJAX).
          var ok = json && (json.success === true || String(json.success).toLowerCase() === 'true');
          if (!res.ok || !ok) {
            var msg = (json && json.message) || res.statusText || 'Request failed';
            throw new Error(msg);
          }
          return json;
        });
      })
      .then(function () {
        fireSuccess(form);
      })
      .catch(function () {
        submitPending = false;
        unlockForm(form);
        try {
          sessionStorage.removeItem(SS_LAST_SUBMIT);
          sessionStorage.removeItem(SS_GADS_FORM);
        } catch (e) {}
        showError(
          form,
          'Something went wrong sending your request. Please call us at ' +
            PHONE +
            ' or try again in a moment.'
        );
      });
  }

  function shouldBlock(form) {
    if (form.dataset.ivcsLocked === '1' || submitPending) return true;
    return recentSubmit() && form.dataset.ivcsBfcacheLock === '1';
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
        return;
      }

      e.preventDefault();
      submitAjax(form);
    },
    true
  );

  document.addEventListener(
    'input',
    function (e) {
      var form = e.target && e.target.closest && e.target.closest('form');
      if (!form || !isCallbackForm(form)) return;
      if (form.dataset.ivcsBfcacheLock === '1') {
        unlockForm(form);
        try {
          sessionStorage.removeItem(SS_LAST_SUBMIT);
        } catch (err) {}
      }
    },
    true
  );

  window.addEventListener('pageshow', function (ev) {
    if (!ev.persisted || !recentSubmit()) return;
    document.querySelectorAll('form').forEach(function (form) {
      if (!isCallbackForm(form)) return;
      form.dataset.ivcsBfcacheLock = '1';
      lockForm(form, 'Sending…');
    });
  });

  window.ivcsCallbackForm = {
    isCallbackForm: isCallbackForm,
    payloadFromForm: payloadFromForm,
    COOLDOWN_MS: COOLDOWN_MS,
    SS_LAST_SUBMIT: SS_LAST_SUBMIT
  };
})();