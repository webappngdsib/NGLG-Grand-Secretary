// ═══ ΚΕΡΚΥΡΑ 2026 — ΣΥΝΟΨΗ EMAIL (corfu-2026/email-summary.gs) · ΕΚΔΟΣΗ 2 · γράφτηκε 14 Δεκεμβρίου 2026 ═══
/**
 * Κέρκυρα 2026 — «ΣΥΝΟΨΗ ΜΕΤΑΚΙΝΗΣΗΣ ΚΑΙ ΔΙΑΜΟΝΗΣ» για το email «ΠΡΩΙΝΗ ΕΝΗΜΕΡΩΣΗ ΣΥΜΜΕΤΟΧΩΝ».
 * Επικολλάται στο Apps Script του δείπνου (αποθετήριο webappngdsib/nglg-registration-forms).
 * Τη στιγμή της αποστολής διαβάζει τη ΖΩΝΤΑΝΗ λίστα (corfu-2026/attendees.json + overrides.json από τη δημόσια σελίδα)
 * και υπολογίζει τους ίδιους αριθμούς με τη σελίδα (core/corfu-logistics.js). Χωρίς email/ονόματα — μόνο αριθμοί.
 *
 * Χρήση:  const s = corfuSummary_();
 *         htmlBody = ... + s.html + ...      (αμέσως μετά την επικεφαλίδα, πριν το «ΣΥΝΟΛΟ ΣΥΜΜΕΤΟΧΩΝ»)
 *         body     = ... + s.text + ...      (απλό κείμενο)
 */
const CORFU_BASE_ = 'https://webappngdsib.github.io/NGLG-Grand-Secretary/corfu-2026/';
const CORFU_DOUBLE_RATE_ = 45, CORFU_HOSTED_DOUBLE_RATE_ = 90; // ίδια με τη σελίδα (index.html)

function corfuPlain_(v) { return String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('el-GR'); }
function corfuKey_(v) { return corfuPlain_(v).replace(/\s+/g, ' ').trim(); }
function corfuJson_(name) {
  const r = UrlFetchApp.fetch(CORFU_BASE_ + name + '?fresh=' + Date.now(), { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw Error(name + ' HTTP ' + r.getResponseCode());
  return JSON.parse(r.getContentText());
}

// → { bus, total, privateCars, shared, sharedBeds, paid, hostedCost, paidCost, html, text }
function corfuSummary_() {
  const att = corfuJson_('attendees.json').attendees || [];
  let ov = []; try { ov = corfuJson_('overrides.json').overrides || []; } catch (e) { ov = []; }
  const by = {}; ov.forEach(function (o) { by[corfuKey_(o.name)] = o; });
  const rows = att.filter(function (a) { return a && typeof a.name === 'string'; }).map(function (a) {
    const first = by[corfuKey_(a.name)] || {}, name = first.name_fix || a.name;
    return Object.assign({}, a, first, name !== a.name ? (by[corfuKey_(name)] || {}) : {}, { name: name });
  }).filter(function (r) { return r.removed !== true; });
  const isResident = function (r) { return /Κάτοικος/i.test(r.travel || ''); };
  const isUnknown = function (r) { return !String(r.travel || '').trim() || /Δεν δηλώθηκε/i.test(r.travel); };
  const isPrivate = function (r) { return !isResident(r) && /Ιδιωτικ/i.test(r.travel || ''); };
  const isDouble = function (r) { return /^δίκλινο/i.test(r.room || ''); };
  const category = function (r) {
    if (!isDouble(r)) return '';
    if (r.no_charge === true || r.roommate) return 'shared';
    if (r.shared_room_pending || r.price_label || /φιλοξενουμενος/.test(corfuPlain_(r.room))) return 'special';
    return 'paid';
  };
  const s = { total: rows.length, bus: 0, privateCars: 0, sharedBeds: 0, paid: 0 };
  rows.forEach(function (r) {
    if (!isResident(r) && !isPrivate(r) && !isUnknown(r)) s.bus++;
    if (isPrivate(r)) s.privateCars++;
    const c = category(r); if (c === 'shared') s.sharedBeds++; if (c === 'paid') s.paid++;
  });
  s.shared = Math.ceil(s.sharedBeds / 2);
  s.hostedCost = s.shared * CORFU_HOSTED_DOUBLE_RATE_;
  s.paidCost = s.paid * CORFU_DOUBLE_RATE_;
  const cell = function (n, label, strong) {
    return '<td style="padding:8px 12px;border:1px solid #dfe5ee;border-radius:8px;background:' + (strong ? '#eef4ff' : '#ffffff') + ';font-family:Arial,Helvetica,sans-serif">' +
      '<div style="font-size:' + (strong ? '24' : '20') + 'px;font-weight:bold;color:#10223d">' + n + '</div><div style="font-size:12px;color:#64748b">' + label + '</div></td>';
  };
  s.html =
    '<div style="margin:14px 0 8px;font-family:Arial,Helvetica,sans-serif">' +
    '<div style="font-size:15px;font-weight:bold;color:#10223d;margin-bottom:6px">ΣΥΝΟΨΗ ΜΕΤΑΚΙΝΗΣΗΣ ΚΑΙ ΔΙΑΜΟΝΗΣ 19 ΔΕΚΕΜΒΡΙΟΥ ΜΣΥΝ 2026</div>' +
    '<table role="presentation" cellpadding="0" cellspacing="6" border="0"><tr>' +
    cell(s.bus, '🚌 Θέσεις λεωφορείου', true) + cell(s.total, 'Δηλώσεις') + cell(s.privateCars, '🚗 Ιδιωτικά μέσα') + '</tr><tr>' +
    cell(s.shared, 'Δωρεάν δίκλινα ΕΜΣΤΕ · 2 αδελφοί ανά δωμάτιο') + cell(s.paid, 'Δίκλινα 45€ · συνοδός ή ιδιωτικότητα') +
    cell(s.hostedCost + ' €', 'Συνολικό κόστος φιλοξενίας ΕΜΣΤΕ', true) + '</tr></table>' +
    '<div style="font-size:12px;color:#64748b;margin-top:4px">' + s.sharedBeds + ' αδελφοί σε δίκλινα φιλοξενίας' + (s.sharedBeds % 2 ? ' · 1 διαθέσιμη κλίνη' : '') +
    ' · Χρέωση δηλούντων ' + s.paidCost + ' € · <a href="' + CORFU_BASE_ + '" target="_blank" style="color:#123f78;font-weight:bold">Ζωντανά: ' + CORFU_BASE_ + '</a></div></div>';
  s.text = 'ΣΥΝΟΨΗ ΜΕΤΑΚΙΝΗΣΗΣ ΚΑΙ ΔΙΑΜΟΝΗΣ 19 ΔΕΚΕΜΒΡΙΟΥ ΜΣΥΝ 2026\n' +
    '🚌 Θέσεις λεωφορείου: ' + s.bus + '\nΔηλώσεις: ' + s.total + '\n🚗 Ιδιωτικά μέσα: ' + s.privateCars + '\n' +
    'Δωρεάν δίκλινα ΕΜΣΤΕ (2 αδελφοί ανά δωμάτιο): ' + s.shared + '\nΔίκλινα 45€ (συνοδός ή ιδιωτικότητα): ' + s.paid + '\n' +
    'Συνολικό κόστος φιλοξενίας ΕΜΣΤΕ: ' + s.hostedCost + ' €\nΖωντανά: ' + CORFU_BASE_ + '\n';
  return s;
}
