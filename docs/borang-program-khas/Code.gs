/*
  Borang Program Khas (21 Dis 2026): the Google Apps Script behind dzikirassalam.com/borang-program-khas/.

  It runs in Aiman's own Google account as a web app ("Execute as: Me", "Who has access: Anyone"):
    - action "daftar": checks the form (Seorang RM100 or Pasangan RM150, plus an optional RM100 "Tajaan"
      seat for someone else), adds one row to the master list Sheet ("Senarai" tab), returns
      the reference (PK-001) and a key that lets this browser upload a receipt to that row only.
    - action "resit": checks the key, saves the receipt into the "Resit Bayaran" Drive folder and
      marks the row "Slip dihantar" with a link to the file.
  Staff check each receipt against the bank and set Status to "Sah" (or "Ditolak") by hand.

  No secrets in this file. The key secret is made on first use and kept in Script Properties.
*/

const SHEET_ID = '1jZf7lbK6M_0J5seWn3KLcLerP7Hxxsp079jIl6_TvgQ';
const RESIT_FOLDER_ID = '1gjpPafcR22z1pZOlKLkxVw39_j4Gb_dF';
const TAB = 'Senarai';
const PRICES = { Seorang: 100, Pasangan: 150 };
const TAJAAN = 100; // optional: sponsor one more seat
const MAX_BYTES = 8 * 1024 * 1024;
const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif', 'application/pdf': 'pdf' };
// Columns in "Senarai" (1-based)
const C = { REF: 1, MASA: 2, NAMA: 3, WA: 4, PAKEJ: 5, PASANGAN: 6, TAJAAN: 7, JUMLAH: 8, STATUS: 9, MASA_RESIT: 10, RESIT: 11 };

function doGet() {
  return out({ ok: true });
}

function doPost(e) {
  let b;
  try { b = JSON.parse(e.postData.contents); } catch (_) { return out({ ok: false, error: 'bad' }); }
  if (b.laman) return out({ ok: true, ref: 'PK-000', key: 'x', jumlah: 0 }); // bot trap field, silently ignored
  try {
    if (b.action === 'daftar') return out(daftar(b));
    if (b.action === 'resit') return out(resit(b));
  } catch (err) {
    console.error(err);
    return out({ ok: false, error: 'server' });
  }
  return out({ ok: false, error: 'bad' });
}

function daftar(b) {
  const nama = clean(b.nama, 80);
  const pakej = b.pakej === 'Pasangan' ? 'Pasangan' : b.pakej === 'Seorang' ? 'Seorang' : null;
  const pasangan = pakej === 'Pasangan' ? clean(b.pasangan, 80) : '';
  const tel = phone(b.wa);
  const tajaan = b.tajaan === true;
  const jumlah = (PRICES[pakej] || 0) + (tajaan ? TAJAAN : 0);
  if (nama.length < 2 || !tel || !pakej || (pakej === 'Pasangan' && pasangan.length < 2)) return { ok: false, error: 'input' };

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = sheet();
    // Same number again (a second try, or back on another day): reuse its row while it is unpaid.
    const found = findRow(sh, C.WA, tel);
    if (found) {
      const status = String(found.values[C.STATUS - 1]);
      if (status === 'Belum bayar') {
        sh.getRange(found.row, C.NAMA, 1, 6).setValues([[safe(nama), "'" + tel, pakej, safe(pasangan), tajaan ? 'Ya' : '', jumlah]]);
      }
      const ref = String(found.values[C.REF - 1]);
      return { ok: true, ref: ref, key: keyFor(ref), jumlah: status === 'Belum bayar' ? jumlah : found.values[C.JUMLAH - 1], status: status };
    }
    const props = PropertiesService.getScriptProperties();
    const n = Number(props.getProperty('next') || '1');
    props.setProperty('next', String(n + 1));
    const ref = 'PK-' + String(n).padStart(3, '0');
    sh.appendRow([ref, new Date(), safe(nama), "'" + tel, pakej, safe(pasangan), tajaan ? 'Ya' : '', jumlah, 'Belum bayar', '', '', '', '']);
    return { ok: true, ref: ref, key: keyFor(ref), jumlah: jumlah, status: 'Belum bayar' };
  } finally {
    lock.releaseLock();
  }
}

function resit(b) {
  const ref = clean(b.ref, 12);
  if (!/^PK-\d{3,}$/.test(ref) || String(b.key || '') !== keyFor(ref)) return { ok: false, error: 'key' };
  const type = String(b.type || '');
  if (!TYPES[type]) return { ok: false, error: 'type' };
  const bytes = Utilities.base64Decode(String(b.data || ''));
  if (!bytes.length || bytes.length > MAX_BYTES) return { ok: false, error: 'size' };

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = sheet();
    const found = findRow(sh, C.REF, ref);
    if (!found) return { ok: false, error: 'key' };
    const nama = String(found.values[C.NAMA - 1]).replace(/^'/, '').replace(/[\\/:*?"<>|]/g, ' ').slice(0, 60);
    const name = ref + ' - ' + nama + ' - ' + Utilities.formatDate(new Date(), 'Asia/Kuala_Lumpur', 'yyyyMMdd-HHmm') + '.' + TYPES[type];
    const file = DriveApp.getFolderById(RESIT_FOLDER_ID).createFile(Utilities.newBlob(bytes, type, name));
    const status = String(found.values[C.STATUS - 1]);
    if (status !== 'Sah') sh.getRange(found.row, C.STATUS).setValue('Slip dihantar');
    sh.getRange(found.row, C.MASA_RESIT).setValue(new Date());
    sh.getRange(found.row, C.RESIT).setFormula('=HYPERLINK("' + file.getUrl() + '","Lihat resit")');
    return { ok: true, ref: ref };
  } finally {
    lock.releaseLock();
  }
}

// ---- helpers ----

function sheet() {
  return SpreadsheetApp.openById(SHEET_ID).getSheetByName(TAB);
}

function findRow(sh, col, value) {
  const last = sh.getLastRow();
  if (last < 2) return null;
  const rows = sh.getRange(2, 1, last - 1, C.RESIT).getValues();
  for (let i = rows.length - 1; i >= 0; i--) {
    if (String(rows[i][col - 1]).replace(/^'/, '') === value) return { row: i + 2, values: rows[i] };
  }
  return null;
}

function clean(s, max) {
  return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

// A value starting with = + - @ would run as a formula in the Sheet; keep it as text.
function safe(s) {
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

// Malaysian mobile (01x...) or an international number written with + or 00. Stored as digits, 60...
function phone(s) {
  const raw = String(s || '').trim();
  let d = raw.replace(/\D/g, '');
  if (/^(\+|00)/.test(raw)) {
    if (raw.startsWith('00')) d = d.slice(2);
    return /^\d{8,15}$/.test(d) ? d : null;
  }
  if (d.startsWith('0')) d = '6' + d;
  return /^601\d{8,9}$/.test(d) ? d : null;
}

function keyFor(ref) {
  const props = PropertiesService.getScriptProperties();
  let secret = props.getProperty('secret');
  if (!secret) {
    secret = Utilities.getUuid() + Utilities.getUuid();
    props.setProperty('secret', secret);
  }
  const sig = Utilities.computeHmacSha256Signature(ref, secret);
  return Utilities.base64EncodeWebSafe(sig).slice(0, 22);
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
