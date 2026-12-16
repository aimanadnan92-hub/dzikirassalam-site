/* Borang Program Khas: register, then pay by transfer or QR and send the receipt.
   The backend is a Google Apps Script web app (docs/borang-program-khas/Code.gs); its URL and the
   payment details live in assets/js/config.js under programKhas. */
(function () {
  'use strict';
  var cfg = (window.ASSALAM_CONFIG || {}).programKhas || {};
  var root = document.getElementById('pk');
  if (!root) return;
  var SAVE = 'assalam-pk-21dis';
  var MAX = 8 * 1024 * 1024;
  var state = load() || {};
  var pending = null; // the sign-up request while it is still on its way
  var upload = null;  // the receipt upload, started as soon as a file is chosen
  var warmedAt = 0;

  var fDaftar = document.getElementById('pk-daftar');
  var fBayar = document.getElementById('pk-bayar');
  var pasBox = document.getElementById('pk-pasangan-box');
  var pasInput = document.getElementById('pk-pasangan');

  // Payment details from config
  setAll('[data-bank]', cfg.bankName || '');
  setAll('[data-akaun]', cfg.accountName || '');
  setAll('[data-nombor]', cfg.accountNumber || '');
  if (cfg.qrImage) {
    var qr = root.querySelector('.pk-qr');
    qr.querySelector('img').src = cfg.qrImage;
    qr.querySelector('[data-qr-save]').href = cfg.qrImage;
    qr.hidden = false;
  }
  if (cfg.groupUrl) {
    var g = root.querySelector('[data-group]');
    g.href = cfg.groupUrl;
    g.querySelector('[data-group-text]').textContent = 'Sertai group sekarang';
    root.querySelector('[data-group-note]').hidden = false;
  } else {
    // No group link yet: a plain thank-you with a way to reach us, not a step they cannot take.
    root.querySelector('[data-join-title]').textContent = 'Terima kasih';
    root.querySelector('[data-join-why]').hidden = true;
  }

  root.querySelector('[data-copy]').addEventListener('click', function (e) {
    var n = (cfg.accountNumber || '').replace(/\s/g, '');
    var b = e.currentTarget;
    var done = function () { b.textContent = 'Disalin'; setTimeout(function () { b.textContent = 'Salin'; }, 2000); };
    // No clipboard (older browsers, plain http): select the number so a long-press copies it.
    var pick = function () {
      var r = document.createRange();
      r.selectNodeContents(root.querySelector('[data-nombor]'));
      var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(n).then(done, pick);
    else pick();
  });

  // The chosen receipt shows by name, so people can see it took.
  var fileIn = document.getElementById('pk-resit');
  fileIn.addEventListener('change', function () {
    var f = fileIn.files[0];
    root.querySelector('[data-file-text]').textContent = f ? f.name : 'Pilih gambar atau PDF resit';
    root.querySelector('[data-file-hint]').textContent = f ? 'Tekan untuk tukar fail' : 'Tangkap layar resit dari aplikasi bank pun boleh';
    root.querySelector('.pk-file').classList.toggle('has-file', !!f);
    clearErrors(fBayar);
    upload = f ? startUpload(f) : null;
  });

  fDaftar.addEventListener('change', syncPasangan);
  fDaftar.addEventListener('input', function (e) {
    if (e.target.getAttribute('aria-invalid')) {
      e.target.removeAttribute('aria-invalid');
      var er = document.getElementById(e.target.id + '-err');
      if (er) er.hidden = true;
    }
  });
  syncPasangan();

  fDaftar.addEventListener('submit', function (e) {
    e.preventDefault();
    var d = new FormData(fDaftar);
    var nama = String(d.get('nama') || '').trim();
    var wa = String(d.get('wa') || '').trim();
    var pakej = String(d.get('pakej') || '');
    var pasangan = String(d.get('pasangan') || '').trim();
    var tajaan = d.get('tajaan') === '1';
    if (nama.length < 2) return fail(fDaftar, 'Sila isi nama penuh.', 'pk-nama');
    if (!okPhone(wa)) return fail(fDaftar, 'Sila semak nombor WhatsApp, contoh 012 345 6789.', 'pk-wa');
    if (pakej === 'Pasangan' && pasangan.length < 2) return fail(fDaftar, 'Sila isi nama pasangan.', 'pk-pasangan');
    // Payment details do not depend on the reply, so step 2 opens at once while the sign-up
    // finishes in the background (Apps Script takes a few seconds). The reference fills in when it lands.
    state = { jumlah: (pakej === 'Pasangan' ? 150 : 100) + (tajaan ? 100 : 0) };
    show('bayar');
    var p = pending = send({ action: 'daftar', nama: nama, wa: wa, pakej: pakej, pasangan: pasangan, tajaan: tajaan, laman: String(d.get('laman') || '') })
      .then(function (r) {
        if (!r.ok) throw new Error(r.error === 'input' ? 'Sila semak maklumat anda dan cuba lagi.' : '');
        state = { ref: r.ref, key: r.key, jumlah: r.jumlah };
        save();
        if (pending === p) pending = null;
        render();
        return state;
      });
    p.catch(function (err) {
      if (pending !== p) return;
      pending = null;
      upload = null;
      state = {};
      show('daftar');
      fail(fDaftar, err.message || 'Tidak dapat menghantar. Semak internet anda dan cuba lagi.');
    });
  });

  fBayar.addEventListener('submit', function (e) {
    e.preventDefault();
    var file = fileIn.files[0];
    if (!file) return fail(fBayar, 'Sila pilih gambar atau PDF resit.', 'pk-resit');
    busy(fBayar, true, 'Menghantar...');
    // Usually already uploaded while they were looking for the button; if that try failed, go again.
    if (!upload || upload.file !== file || upload.failed) upload = startUpload(file);
    upload.promise
      .then(function () {
        state.sent = true;
        save();
        show('siap');
      })
      .catch(function (err) { fail(fBayar, err.message || 'Tidak dapat memuat naik. Semak internet anda dan cuba lagi.'); })
      .then(function () { busy(fBayar, false, 'Hantar resit'); });
  });

  root.querySelector('[data-again]').addEventListener('click', function () {
    fileIn.value = '';
    upload = null;
    fileIn.dispatchEvent(new Event('change'));
    show('bayar');
  });

  // Register someone else from the same phone: a fresh form, this one's record stays in the sheet.
  root.querySelector('[data-another]').addEventListener('click', function () {
    state = {};
    pending = null;
    upload = null;
    try { localStorage.removeItem(SAVE); } catch (e) {}
    fDaftar.reset();
    fileIn.value = '';
    fileIn.dispatchEvent(new Event('change'));
    clearErrors(fDaftar);
    syncPasangan();
    show('daftar');
  });

  // Wake the Apps Script up before it is needed: a cold start is most of the wait.
  warm();
  root.addEventListener('focusin', warm);
  root.addEventListener('pointerdown', warm);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) warm(); });

  if (!cfg.endpoint) {
    fail(fDaftar, 'Pendaftaran belum dibuka. Sila cuba sebentar lagi.');
    fDaftar.querySelector('.pk-go').disabled = true;
  } else if (state.ref && state.key) {
    show(state.sent ? 'siap' : 'bayar', 'jump'); // back again: straight to their step, past the poster
    // The poster loads after this runs and pushes the card down: land on it again once the page settles.
    window.addEventListener('load', function () { root.scrollIntoView({ block: 'start' }); });
  }

  // ---- helpers ----
  function render() {
    setAll('[data-ref]', state.ref || '...');
    setAll('[data-jumlah]', state.jumlah ? 'RM' + state.jumlah : '');
  }
  function warm() {
    if (!cfg.endpoint || Date.now() - warmedAt < 180000) return;
    warmedAt = Date.now();
    fetch(cfg.endpoint, { mode: 'no-cors', cache: 'no-store' }).catch(function () {});
  }
  function startUpload(file) {
    var hint = root.querySelector('[data-file-hint]');
    var u = { file: file, failed: false };
    hint.textContent = 'Sedang dimuat naik...';
    u.promise = (pending || Promise.resolve(state))
      .then(function () { return prepare(file); })
      .then(function (f) {
        if (f.size > MAX) throw new Error('Fail terlalu besar (had 8 MB). Cuba tangkap layar resit.');
        return toBase64(f).then(function (b64) {
          return send({ action: 'resit', ref: state.ref, key: state.key, type: f.type, data: b64 });
        });
      })
      .then(function (r) {
        if (!r.ok) throw new Error(r.error === 'type' ? 'Hanya gambar atau PDF diterima.' : r.error === 'size' ? 'Fail terlalu besar (had 8 MB).' : '');
        if (upload === u) hint.textContent = 'Sedia. Tekan Hantar resit.';
        return r;
      });
    u.promise.catch(function () {
      u.failed = true;
      if (upload === u) hint.textContent = 'Tekan untuk tukar fail';
    });
    return u;
  }
  function show(step, quiet) {
    root.dataset.step = step;
    render();
    Array.prototype.forEach.call(root.querySelectorAll('.pk-step'), function (el) { el.hidden = el.dataset.for !== step; });
    var h = root.querySelector('.pk-step[data-for="' + step + '"] h2');
    if (h) { h.focus({ preventScroll: true }); root.scrollIntoView({ behavior: quiet === 'jump' ? 'auto' : 'smooth', block: 'start' }); }
  }
  function syncPasangan() {
    var on = fDaftar.querySelector('input[name="pakej"]:checked').value === 'Pasangan';
    pasBox.hidden = !on;
    pasInput.required = on;
    var total = (on ? 150 : 100) + (fDaftar.querySelector('input[name="tajaan"]').checked ? 100 : 0);
    root.querySelector('[data-total]').textContent = 'RM' + total;
  }
  function okPhone(s) {
    var d = s.replace(/\D/g, '');
    if (/^(\+|00)/.test(s)) return d.replace(/^00/, '').length >= 8 && d.length <= 17;
    if (d.charAt(0) === '0') d = '6' + d;
    return /^601\d{8,9}$/.test(d);
  }
  // A field's own problem shows under that field; anything else (network, closed) above the button.
  function fail(form, msg, focusId) {
    clearErrors(form);
    var own = focusId && document.getElementById(focusId + '-err');
    var p = own || form.querySelector('.pk-error');
    p.textContent = msg;
    p.hidden = false;
    if (focusId) {
      var el = document.getElementById(focusId);
      el.setAttribute('aria-invalid', 'true');
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.focus({ preventScroll: true });
      if (!own) p.scrollIntoView({ block: 'nearest' });
    }
  }
  function clearErrors(form) {
    Array.prototype.forEach.call(form.querySelectorAll('.pk-error, .pk-field-error'), function (p) { p.hidden = true; });
    Array.prototype.forEach.call(form.querySelectorAll('[aria-invalid]'), function (el) { el.removeAttribute('aria-invalid'); });
  }
  function busy(form, on, label) {
    var b = form.querySelector('.pk-go');
    b.disabled = on;
    b.textContent = label;
    if (on) clearErrors(form);
  }
  function send(body) {
    // text/plain keeps this a simple request, which Apps Script answers without a preflight.
    return fetch(cfg.endpoint, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow' })
      .then(function (r) { return r.json(); });
  }
  // Photos are shrunk to a clear JPEG (long side 1600px) so uploads stay quick on mobile data.
  function prepare(file) {
    if (file.type === 'application/pdf' || !/^image\//.test(file.type)) return Promise.resolve(file);
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var s = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * s);
        c.height = Math.round(img.naturalHeight * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { resolve(b && b.size < file.size ? b : file); }, 'image/jpeg', 0.82);
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }
  function toBase64(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result).split(',')[1]); };
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
  }
  function setAll(sel, text) { Array.prototype.forEach.call(root.querySelectorAll(sel), function (el) { el.textContent = text; }); }
  function load() { try { return JSON.parse(localStorage.getItem(SAVE)); } catch (e) { return null; } }
  function save() { try { localStorage.setItem(SAVE, JSON.stringify(state)); } catch (e) {} }
})();
