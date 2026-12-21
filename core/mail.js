// Email: όλα τα μηνύματα ανοίγουν έτοιμα στο Gmail (παραλήπτες, θέμα, κείμενο) από τον σωστό λογαριασμό·
// ο χρήστης πατά «Αποστολή». Δύο λογαριασμοί αποστολής (Ρυθμίσεις):
//   official → Διατάγματα · general → Επιστολές και όλα τα υπόλοιπα — και τα δύο από το info@nglgreece.gr (αλλάζει στις Ρυθμίσεις)
import { db } from './store.js';
import { esc, EMAIL_RE, splitEmails } from './util.js';
import { richPlain } from './rich.js';

export const MAIL_SENDERS = {
  official: { key: 'mail_from_official', def: 'info@nglgreece.gr', label: 'Διατάγματα' },
  general: { key: 'mail_from_general', def: 'info@nglgreece.gr', label: 'Γενικά εξερχόμενα' },
  // ειδικές περιπτώσεις (π.χ. επιστολή του Μεγάλου Διδασκάλου): επιλέγεται ανά επιστολή — η προεπιλογή μένει το info@
  secretary: { key: 'mail_from_secretary', def: 'grand.secretary@nglgreece.gr', label: 'Μεγάλη Γραμματεία — ειδικές περιπτώσεις (π.χ. επιστολές ΜΔ)' },
};
// Κανόνες κοινοποίησης επιστολών: όταν ένα email είναι στους παραλήπτες (Προς/Κοιν.), μπαίνει πάντα και το άλλο στην Κοιν.
// (χωρίς προεπιλεγμένο κανόνα — ορίζονται, αν χρειαστεί, στις Ρυθμίσεις)
export const LETTER_CC_RULES_DEFAULT = '';
db.defaultSettings({ mail_from_official: MAIL_SENDERS.official.def, mail_from_general: MAIL_SENDERS.general.def, mail_from_secretary: MAIL_SENDERS.secretary.def, letter_cc_rules: LETTER_CC_RULES_DEFAULT });
// Εφάπαξ: καταργείται η μόνιμη κοινοποίηση των επιστολών της Επαρχίας Ιονίων Νήσων σε προσωπικό email (ο κανόνας του 2026)
db.migrate('letter-cc-no-ionian-personal-2026-12', (tx) => {
  const v = String(tx.setting('letter_cc_rules') || ''), keep = v.split(/\n/).filter((l) => !/^\s*ionian\.secretary@nglgreece\.gr\s*(=>|→|->)\s*(cc\s*:)?\s*spiros@/i.test(l)).join('\n');
  if (keep !== v) tx.setting('letter_cc_rules', keep.trim());
});
// Όλα τα email από το info@nglgreece.gr (και όσα είχαν αποθηκευτεί με grand.secretary@ για τα Διατάγματα)
db.migrate('mail-all-from-info-2026-11', (tx) => { for (const k of ['mail_from_official', 'mail_from_general']) tx.setting(k, 'info@nglgreece.gr'); });

// «αν υπάρχει Χ => Υ» ανά γραμμή → [ifs, add, kind]· με «cc:» μπροστά στο Υ ορατή κοινοποίηση, αλλιώς η προεπιλογή (def)
export function parseCcRules(v, def = 'bcc') {
  return String(v || '').split(/\n+/).map((l) => l.split(/\s*(?:=>|→|->)\s*/)).filter((p) => p.length === 2)
    .map(([a, b]) => [splitEmails(a).map((e) => e.toLowerCase()), splitEmails(b.replace(/^\s*(cc|bcc)\s*:/i, '')).filter((e) => EMAIL_RE.test(e)), /^\s*cc\s*:/i.test(b) ? 'cc' : /^\s*bcc\s*:/i.test(b) ? 'bcc' : def])
    .filter(([a, b]) => a.length && b.length);
}
// Εφαρμογή των κανόνων κοινοποίησης επιστολών σε ένα μήνυμα (χωρίς διπλά email)
export function withLetterCc(msg, rules = db.setting('letter_cc_rules')) {
  const has = (x) => splitEmails(x).map((e) => e.toLowerCase());
  let cc = splitEmails(msg.cc), bcc = splitEmails(msg.bcc);
  for (const [ifs, add, kind] of parseCcRules(rules, 'cc')) {
    const all = [...has(msg.to), ...has(cc.join(','))];
    if (!ifs.some((e) => all.includes(e))) continue;
    const seen = new Set([...all, ...has(bcc.join(','))]), extra = add.filter((e) => !seen.has(e.toLowerCase()));
    if (kind === 'cc') cc = [...cc, ...extra]; else bcc = [...bcc, ...extra];
  }
  return { ...msg, cc: cc.join(', '), bcc: bcc.join(', ') };
}

export function senderFor(kind = 'general') {
  const s = MAIL_SENDERS[kind], v = String(db.setting(s.key) || '').trim();
  return EMAIL_RE.test(v) ? v : s.def;
}

// Κάθε κείμενο email ξεκινά με την επικεφαλίδα του Τεκτονικού Σώματος
export const MAIL_HEADER = 'ΕΘΝΙΚΗ ΜΕΓΑΛΗ ΣΤΟΑ ΤΗΣ ΕΛΛΑΔΟΣ\nΜΕΓΑΛΗ ΓΡΑΜΜΑΤΕΙΑ';
// Επιστολή με υπογράφοντα τον Μέγα Διδάσκαλο: κεφαλίδα «Ο ΜΕΓΑΣ ΔΙΔΑΣΚΑΛΟΣ» αντί για «ΜΕΓΑΛΗ ΓΡΑΜΜΑΤΕΙΑ»
export const GM_MAIL_HEADER = 'ΕΘΝΙΚΗ ΜΕΓΑΛΗ ΣΤΟΑ ΤΗΣ ΕΛΛΑΔΟΣ\nΟ ΜΕΓΑΣ ΔΙΔΑΣΚΑΛΟΣ';
export const withMailHeader = (body) => { const b = String(body || '').replace(/^\s+/, ''); return b.startsWith(MAIL_HEADER) || b.startsWith(GM_MAIL_HEADER) ? b : `${MAIL_HEADER}\n\n${b}`; };

const list = (x) => (Array.isArray(x) ? x : splitEmails(x)).filter(Boolean).join(',');
export function gmailUrl({ to = '', cc = '', bcc = '', subject = '', body = '', kind = 'general' }) {
  const p = new URLSearchParams({ authuser: senderFor(kind), view: 'cm', fs: '1', to: list(to) });
  if (list(cc)) p.set('cc', list(cc));
  if (list(bcc)) p.set('bcc', list(bcc));
  p.set('su', subject); p.set('body', richPlain(withMailHeader(body)));
  return 'https://mail.google.com/mail/u/?' + p.toString().replace(/\+/g, '%20');
}
export function mailtoUrl({ to = '', cc = '', bcc = '', subject = '', body = '' }) {
  const q = [cc && 'cc=' + encodeURIComponent(list(cc)), bcc && 'bcc=' + encodeURIComponent(list(bcc)), 'subject=' + encodeURIComponent(subject), 'body=' + encodeURIComponent(richPlain(withMailHeader(body)))].filter(Boolean);
  return 'mailto:' + encodeURIComponent(list(to)).replace(/%40/g, '@').replace(/%2C/g, ',') + '?' + q.join('&');
}

export function senderBanner(kind) {
  return `<div class="card sender-box"><b>✉ Αποστολή από: ${esc(senderFor(kind))}</b> <span class="muted">(${esc(MAIL_SENDERS[kind].label)})</span><br>
<small class="muted">Ανοίγει το Gmail με αυτόν τον λογαριασμό — βεβαιωθείτε ότι είστε συνδεδεμένοι σε αυτόν. Αλλαγή: Διαχείριση → Ρυθμίσεις.</small></div>`;
}

// Κουμπιά αποστολής: Gmail (κύριο) και εναλλακτικά η εφαρμογή email της συσκευής.
export function mailButtons(msg, label = '✉ Άνοιγμα στο Gmail') {
  return `<a class="btn primary" target="_blank" rel="noopener" href="${esc(gmailUrl(msg))}">${esc(label)}</a>
<a class="btn" href="${esc(mailtoUrl(msg))}">📱 Εφαρμογή email συσκευής</a>`;
}

// Αντιγραφή μορφοποιημένου μηνύματος (HTML) για επικόλληση στο Gmail (π.χ. ευχές με τη «πλακέτα»).
export async function copyHtml(html, text) {
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text || ''], { type: 'text/plain' }) })]);
    return true;
  } catch {
    const div = Object.assign(document.createElement('div'), { innerHTML: html, contentEditable: 'true' });
    Object.assign(div.style, { position: 'fixed', left: '-9999px' });
    document.body.appendChild(div);
    const r = document.createRange(); r.selectNodeContents(div);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    const ok = document.execCommand('copy'); div.remove(); s.removeAllRanges();
    return ok;
  }
}
export async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch { prompt('Αντιγραφή:', t); return false; }
}
