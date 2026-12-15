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
    g.textContent = 'Sertai WhatsApp Group program';
    root.querySelector('[data-group-note]').hidden = false;
  }

  root.querySelector('[data-copy]').addEventListener('click', function (e) {
    var n = (cfg.accountNumber || '').replace(/\s/g, '');
    var b = e.currentTarget;
    if (navigator.clipboard) navigator.clipboard.writeText(n).then(function () { b.textContent = 'Disalin'; setTimeout(function () { b.textContent = 'Salin'; }, 2000); });
  });

  fDaftar.addEventListener('change', syncPasangan);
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
    busy(fDaftar, true, 'Menghantar...');
    send({ action: 'daftar', nama: nama, wa: wa, pakej: pakej, pasangan: pasangan, tajaan: tajaan, laman: String(d.get('laman') || '') })
      .then(function (r) {
        if (!r.ok) throw new Error(r.error === 'input' ? 'Sila semak maklumat anda dan cuba lagi.' : '');
        state = { ref: r.ref, key: r.key, jumlah: r.jumlah };
        save();
        show('bayar');
      })
      .catch(function (err) { fail(fDaftar, err.message || 'Tidak dapat menghantar. Semak internet anda dan cuba lagi.'); })
      .then(function () { busy(fDaftar, false, 'Daftar dan teruskan ke bayaran'); });
  });

  fBayar.addEventListener('submit', function (e) {
    e.preventDefault();
    var file = document.getElementById('pk-resit').files[0];
    if (!file) return fail(fBayar, 'Sila pilih gambar atau PDF resit.', 'pk-resit');
    busy(fBayar, true, 'Memuat naik...');
    prepare(file)
      .then(function (f) {
        if (f.size > MAX) throw new Error('Fail terlalu besar (had 8 MB). Cuba tangkap layar resit.');
        return toBase64(f).then(function (b64) {
          return send({ action: 'resit', ref: state.ref, key: state.key, type: f.type, data: b64 });
        });
      })
      .then(function (r) {
        if (!r.ok) throw new Error(r.error === 'type' ? 'Hanya gambar atau PDF diterima.' : r.error === 'size' ? 'Fail terlalu besar (had 8 MB).' : '');
        state.sent = true;
        save();
        show('siap');
      })
      .catch(function (err) { fail(fBayar, err.message || 'Tidak dapat memuat naik. Semak internet anda dan cuba lagi.'); })
      .then(function () { busy(fBayar, false, 'Hantar resit'); });
  });

  root.querySelector('[data-again]').addEventListener('click', function () {
    document.getElementById('pk-resit').value = '';
    show('bayar');
  });

  if (!cfg.endpoint) {
    fail(fDaftar, 'Pendaftaran belum dibuka. Sila cuba sebentar lagi.');
    fDaftar.querySelector('.pk-go').disabled = true;
  } else if (state.ref && state.key) {
    show(state.sent ? 'siap' : 'bayar'); // back again: take them straight to their step, past the poster
  }

  // ---- helpers ----
  function show(step, quiet) {
    root.dataset.step = step;
    setAll('[data-ref]', state.ref || '');
    setAll('[data-jumlah]', state.jumlah ? 'RM' + state.jumlah : '');
    Array.prototype.forEach.call(root.querySelectorAll('.pk-step'), function (el) { el.hidden = el.dataset.for !== step; });
    if (!quiet) {
      var h = root.querySelector('.pk-step[data-for="' + step + '"] h2');
      if (h) { h.focus({ preventScroll: true }); root.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    }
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
  function fail(form, msg, focusId) {
    var p = form.querySelector('.pk-error');
    p.textContent = msg;
    p.hidden = false;
    if (focusId) document.getElementById(focusId).focus();
  }
  function busy(form, on, label) {
    var b = form.querySelector('.pk-go');
    b.disabled = on;
    b.textContent = label;
    if (on) form.querySelector('.pk-error').hidden = true;
  }
  function send(body) {
    // text/plain keeps this a simple request, which Apps Script answers without a preflight.
    return fetch(cfg.endpoint, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow' })
      .then(function (r) { return r.json(); });
  }
  // Photos are shrunk to a clear JPEG (long side 1800px) so uploads stay quick on mobile data.
  function prepare(file) {
    if (file.type === 'application/pdf' || !/^image\//.test(file.type)) return Promise.resolve(file);
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var s = Math.min(1, 1800 / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * s);
        c.height = Math.round(img.naturalHeight * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { resolve(b && b.size < file.size ? b : file); }, 'image/jpeg', 0.85);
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
