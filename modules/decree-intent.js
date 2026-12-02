// «Πρόθεση Διορισμού – Απονομής»: για κάθε Αδελφό ενός Διατάγματος (ΔΙΟΡΙΖΟΜΕΝ / ΑΠΟΝΕΜΕΙ / ΤΜΔ) η επιστολή που του γνωστοποιεί
// την πρόθεση του Μεγάλου Διδασκάλου, με τα τέλη (Κανόνας 270) και σημείωμα αποδοχής. Το κείμενο αλλάζει δυναμικά ανάλογα με το
// Διάταγμα (αξίωμα, πράξη, τεκτονικό έτος) και το «Είδος πρόθεσης» κάθε Αδελφού (προτείνεται αυτόματα από την Επετηρίδα και αλλάζει).
// Οι επιλογές φυλάσσονται στο ίδιο το Διάταγμα (πεδίο intent) — η σελίδα ανοίγει από το Αρχείο Διαταγμάτων («📨 Πρόθεση»).
import { db } from '../core/store.js';
import { module, go, flash, bind, toast, table } from '../core/app.js';
import { esc, today, safeFileName, splitEmails } from '../core/util.js';
import { letterPaper, printPaper } from '../core/paper.js';
import { mailSheet } from '../core/gmail.js';
import { AWARD_MAP, DEC_MAP, officeHonShort } from './decree-catalog.js';
import { decreeMeta, decreePeople } from './decree-sync.js';
import { gmName } from './letter-fill.js';
import { identify } from '../core/people.js';
import { trackTable, saveTrackRow } from './intent-portal.js';

// Είδη πρόθεσης (πίνακας της Μεγάλης Γραμματείας): ρήμα επιστολής, φράση αποδοχής, τέλη, Κανόνας, Αγγλικά
export const INTENT_TYPES = {
  1: { label: 'Διορισμός (όχι πρώτη φορά)', verb: 'διορίσει εις την θέσιν του', accept: 'τον διορισμό μου εις την θέση του', fee: 80, rule: 'Κανόνας 270.2 - διορισμός Μεγάλου Αξιωματικού που έχει ήδη αξίωμα', en: 'appoint you to the office of', kind: 'appoint' },
  2: { label: 'Επαναδιορισμός', verb: 'επαναδιορίσει εις την θέσιν του', accept: 'τον επαναδιορισμό μου εις την θέσιν του', fee: 80, rule: 'Κανόνας 270.2 - επαναδιορισμός', en: 'reappoint you to the office of', kind: 'appoint' },
  3: { label: 'Διορισμός πρώτη φορά', verb: 'διορίσει πρώτη φορά εις την θέσιν του', accept: 'τον διορισμό μου εις την θέση του', fee: 150, rule: 'Κανόνας 270.1 - πρώτος διορισμός', en: 'appoint you to the office of', kind: 'appoint' },
  4: { label: 'Προαγωγή', verb: 'προάγει εις την θέσιν του', accept: 'την προαγωγή μου εις την θέσιν του', fee: 80, rule: 'Κανόνας 270.2 - προαγωγή', en: 'promote you to the office of', kind: 'appoint' },
  5: { label: 'Απονομή αξιώματος (Πρώην)', verb: 'απονείμει το αξίωμα του', accept: 'την απονομή προς εμέ του αξιώματος του', fee: 80, rule: 'Κανόνας 270.2 - απονομή Πρώην Μ.Αξ.', en: 'confer on you the rank of', kind: 'award' },
  6: { label: 'Απονομή Τ.Μ.Δ.', verb: 'απονείμει την διάκριση εις την', accept: 'την τιμητική διάκριση εις την', fee: 50, rule: 'Κανόνας 270.8 - απονομή Τ.Μ.Δ.', en: 'confer on you', kind: 'service_award' },
  7: { label: 'Απονομή αξιώματος πρώτη φορά', verb: 'απονείμει διά πρώτην φοράν το αξίωμα του', accept: 'την απονομή προς εμέ του αξιώματος του', fee: 150, rule: 'Κανόνας 270.2 - απονομή 1η φορά', en: 'confer on you the rank of', kind: 'award' },
  8: { label: 'Ευχαριστίες (αποχώρηση)', thanks: true, kind: 'any' },
};
const TMD = 'Τάξιν του Μεγάλου Διδασκάλου δι’ Υπηρεσίας προς την Τεκτονικήν';
// Γενική των αξιωμάτων που δεν έχουν «Πρώην» στον κατάλογο
const GEN_EXTRA = { 'Μέλος Συμβουλίου Γενικών Υποθέσεων': 'Μέλους του Συμβουλίου Γενικών Υποθέσεων', 'Ψηφολέκτης – εκλογή Μεγάλου Θησαυροφύλακος': 'Ψηφολέκτου για την εκλογή του Μεγάλου Θησαυροφύλακος',
  'Ψηφολέκτης – λοιπές ψηφοφορίες': 'Ψηφολέκτου για τις λοιπές ψηφοφορίες', 'Μέλος Πειθαρχικής Επιτροπής / Καταλόγου Δευτεροβαθμίου Πειθαρχικού Συμβουλίου': 'Μέλους της Πειθαρχικής Επιτροπής' };
export const officeGen = (o) => GEN_EXTRA[o] || String(AWARD_MAP[o] || o).replace(/^Πρώην /, '');
// Αγγλικός τίτλος (Grand Lodge of England ονοματολογία, όπως στον πίνακα της Μεγάλης Γραμματείας)
export const OFFICE_EN = { 'Μέγας Διδάσκαλος': 'Grand Master', 'Αντικαταστάτης Μέγας Διδάσκαλος': 'Pro Grand Master', 'Αναπληρωτής Μέγας Διδάσκαλος': 'Deputy Grand Master', 'Βοηθός Μέγας Διδάσκαλος': 'Assistant Grand Master',
  'Επαρχιακός Μέγας Διδάσκαλος': 'Provincial Grand Master', 'Περιφερειακός Μέγας Διδάσκαλος': 'District Grand Master', 'Αντικαταστάτης Επαρχιακός Μέγας Διδάσκαλος': 'Deputy Provincial Grand Master',
  'Αντικαταστάτης Περιφερειακός Μέγας Διδάσκαλος': 'Deputy District Grand Master', 'Πρώτος Μέγας Επόπτης': 'Senior Grand Warden', 'Δεύτερος Μέγας Επόπτης': 'Junior Grand Warden', 'Μέγας Ευχέτης': 'Grand Chaplain',
  'Πρόεδρος του Συμβουλίου Γενικών Υποθέσεων': 'President of the Board of General Purposes', 'Μέγας Νομοφύλαξ': 'Grand Registrar', 'Μέγας Γραμματεύς': 'Grand Secretary', 'Μέγας Καγκελάριος': 'Grand Chancellor',
  'Μέγας Γραμματεύς Εκπαιδεύσεως': 'Grand Secretary of Instruction', 'Μέγας Θησαυροφύλαξ': 'Grand Treasurer', 'Πρόεδρος του Μεγάλου Αγαθοεργού Σώματος': 'President of the Masonic Charitable Foundation',
  'Μέγας Τελετάρχης': 'Grand Director of Ceremonies', 'Μέγας Ξιφοφόρος': 'Grand Sword Bearer', 'Μέγας Επίτροπος των Έργων': 'Grand Superintendent of Works', 'Μέγας Επιθεωρητής Περιοχής': 'Grand Inspector of Area',
  'Αναπληρωτής Μέγας Γραμματεύς': 'Deputy Grand Secretary', 'Αναπληρωτής Μέγας Καγκελάριος': 'Deputy Grand Chancellor', 'Αναπληρωτής Μέγας Τελετάρχης': 'Deputy Grand Director of Ceremonies',
  'Μέγας Έφορος Βιβλιοθήκης και Μουσείου': 'Grand Superintendent of Museum and Library', 'Πρώτος Μέγας Διάκονος': 'Senior Grand Deacon', 'Δεύτερος Μέγας Διάκονος': 'Junior Grand Deacon',
  'Βοηθός Μέγας Καγκελάριος': 'Assistant Grand Chancellor', 'Βοηθός Μέγας Γραμματεύς': 'Assistant Grand Secretary', 'Μέγας Έφορος επί των Διασήμων': 'Grand Superintendent of Jewels and Regalia',
  'Μέγας Οργανιστής': 'Grand Organist', 'Μέγας Σημαιοφόρος': 'Grand Standard Bearer', 'Μέγας Προσαγωγεύς': 'Grand Pursuivant', 'Μέγας Επιμελητής του Έτους': 'Grand Steward of the Year', 'Μέγας Στεγαστής': 'Grand Tyler' };
const VOC = { 'Σεβτ. Αδ.': 'Σεβασμιώτατε Αδελφέ', 'Πσεβ. Αδ.': 'Πανσεβάσμιε Αδελφέ', 'ΛΣεβ. Αδ.': 'Λίαν Σεβάσμιε Αδελφέ', 'Σεβ. Αδ.': 'Σεβάσμιε Αδελφέ' };
const EN_HON = { 'Σεβτ. Αδ.': 'MW Bro', 'Πσεβ. Αδ.': 'RW Bro', 'ΛΣεβ. Αδ.': 'VW Bro', 'Σεβ. Αδ.': 'WM Bro' };

// Γενική ονόματος (Ιωάννης Μπενετάτος → Ιωάννη Μπενετάτου)
const genName = (n) => String(n).split(/\s+/).map((w) => w.replace(/ος$/, 'ου').replace(/ης$/, 'η').replace(/ας$/, 'α')).join(' ');
const dot = (t) => (/\.$/.test(t) ? t : t + '.');
const parse = (v, f) => { try { return typeof v === 'string' ? JSON.parse(v || 'null') ?? f : v ?? f; } catch { return f; } };
export const intentChoices = (d) => parse(d.intent, {}) || {};
// Κατάθεση τελών: τραπεζικός λογαριασμός (Ρυθμίσεις → «Πρόθεση Διορισμού – Απονομής») και κοινοποίηση κάθε email Πρόθεσης
// (π.χ. στον Μέγα Θησαυροφύλακα)· email, τράπεζα, IBAN και Δικαιούχος μπαίνουν στις Ρυθμίσεις, όχι στον κώδικα
db.defaultSettings({ intent_cc: '', intent_bank: '', intent_iban: '', intent_beneficiary: '' }); // τιμές μόνο στις Ρυθμίσεις (ιδιωτικά δεδομένα), όχι στον δημόσιο κώδικα
// Σύντομη μορφή αξιώματος για την αιτιολογία της κατάθεσης: «Πρώην Πρώτος Μέγας Διάκονος» → «ΠρΑΜΔιάκονος», «Μέγας Γραμματεύς» → «ΜΓραμματεύς»
const ABBR = { Πρώην: 'Πρ', Πρώτος: 'Α', Δεύτερος: 'Β', Μέγας: 'Μ', Αναπληρωτής: 'Αν', Βοηθός: 'Βοηθ', Αντικαταστάτης: 'Αντ', Επαρχιακός: 'Επ', Περιφερειακός: 'Περ' };
export function officeAbbr(office) {
  const o = String(office || '').trim();
  if (/Τάξις του Μεγάλου Διδασκάλου/.test(o)) return 'ΤΜΔ';
  if (/Σεβάσμιος Διδάσκαλος/.test(o)) return (/^Πρώην/.test(o) ? 'Πρ' : '') + 'Σεβ';
  const w = o.split(/\s+/).filter((x) => x && !['του', 'της', 'των', 'και', 'επί'].includes(x));
  let pre = '';
  while (w.length > 1 && ABBR[w[0]]) pre += ABBR[w.shift()];
  return pre + w.join(' ');
}
// «, στην <τράπεζα>, IBAN …, Δικαιούχος: …» από τις Ρυθμίσεις (κενό αν δεν έχουν οριστεί)
const bankText = () => {
  const b = db.setting('intent_bank'), iban = db.setting('intent_iban'), who = db.setting('intent_beneficiary');
  return iban ? `, στην ${b || 'τράπεζα'}, IBAN [b]${iban}[/b]${who ? `, Δικαιούχος: ${who}` : ''}` : '';
};
export const depositRef = (d, a) => `${name(a)} ${officeAbbr(officeOf(d, a).nom)}`.trim();
const name = (a) => `${a.first_name || ''} ${a.last_name || ''}`.trim() || a.full_name || '';
// Τεκτονικό έτος του Διατάγματος («2026-2027»): από το Διάταγμα, αλλιώς έτος Διατάγματος – επόμενο
const year = (d) => { const r = parse(d.rules, {}) || {}; return String(r.period || (d.decree_year ? `${d.decree_year}-${Number(d.decree_year) + 1}` : '')).replace(/\s+/g, ''); };
// Το αξίωμα του Αδελφού στο Διάταγμα (ονομαστική) και στη γενική
export function officeOf(d, a) {
  const m = decreeMeta(d);
  if (m.action === 'service_award') return { nom: 'Τάξις του Μεγάλου Διδασκάλου', gen: TMD, en: 'the Grand Master’s Order of Service to Masonry' };
  if (m.action === 'award') { const o = m.award_office || ''; return { nom: 'Πρώην ' + o, gen: AWARD_MAP[o] || 'Πρώην ' + officeGen(o), en: OFFICE_EN[o] ? 'Past ' + OFFICE_EN[o] : '' }; }
  const o = a.office || m.decree_office || '';
  return { nom: o, gen: officeGen(o), en: OFFICE_EN[o] || '' };
}
// Προτεινόμενο είδος από την Επετηρίδα: ίδιο αξίωμα στο παρελθόν → επαναδιορισμός· κανένα αξίωμα Μεγάλης Στοάς → πρώτη φορά
// Γιατί προτάθηκε αυτό το είδος: το προηγούμενο αξίωμα του Αδελφού (Επετηρίδα / Διατάγματα), π.χ. «Πρώην Πρώτος Μέγας Διάκονος (504/2026)»
export function autoReason(d, a) {
  let mid = a.member_id;
  if (!mid) { try { mid = identify({ surname: a.last_name, first_name: a.first_name, email: a.email, mobile: a.mobile }, db); } catch { mid = null; } }
  const prev = mid ? db.all('member_degrees_offices').filter((o) => o.member_id === mid && o.decree_id !== d.id && (o.record_type === 'appoint' || o.record_type === 'award' || /Μέγ|Μεγάλ|Πρώην/.test(o.office || ''))) : [];
  return prev.length ? 'προηγούμενο αξίωμα: ' + prev.map((o) => `${o.office}${o.decree_no ? ` (${o.decree_no}/${o.decree_year})` : ''}`).join(', ') : 'χωρίς προηγούμενο αξίωμα Μεγάλης Στοάς';
}
export function autoType(d, a) {
  const m = decreeMeta(d);
  if (m.action === 'service_award') return 6;
  let mid = a.member_id;
  if (!mid) { try { mid = identify({ surname: a.last_name, first_name: a.first_name, email: a.email, mobile: a.mobile }, db); } catch { mid = null; } }
  const prev = mid ? db.all('member_degrees_offices').filter((o) => o.member_id === mid && o.decree_id !== d.id && (o.record_type === 'appoint' || o.record_type === 'award' || /Μέγ|Μεγάλ|Πρώην/.test(o.office || ''))) : [];
  if (m.action === 'award') return prev.length ? 5 : 7;
  const office = a.office || m.decree_office || '';
  if (prev.some((o) => String(o.office || '').trim() === office)) return 2;
  return prev.length ? 1 : 3;
}
// Καταγραφή ανά Αδελφό (πεδίο intent_track του Διατάγματος): απάντηση, κατάθεση, ημερομηνία, κινητό, email και «επί τιμή ΜΔ» (μηδενική χρέωση)
export const ANSWERS = { '': 'Δεν έχει απαντήσει', yes: 'ΝΑΙ', no: 'ΟΧΙ' };
export const intentTrack = (d) => parse(d.intent_track, {}) || {};
export const isFree = (d, i) => !!(intentTrack(d)[i] || {}).free;
export function setTrack(tx, d, i, patch) {
  const cur = tx.get('decree_documents', d.id) || d, t = intentTrack(cur);
  t[i] = { ...(t[i] || {}), ...patch };
  tx.update('decree_documents', d.id, { intent_track: JSON.stringify(t) });
}
export const intentType = (d, a, i) => { const t = Number(intentChoices(d)[i]); return INTENT_TYPES[t] ? t : autoType(d, a); };
const isThanks = (t) => !!INTENT_TYPES[t].thanks;
export const intentLabel = (t) => (isThanks(t) ? 'Ευχαριστίες' : INTENT_TYPES[t].kind === 'appoint' ? 'Πρόθεση Διορισμού' : 'Πρόθεση Απονομής');

// Προσφώνηση της Πρόθεσης κατά τον Κανόνα 6: ο τίτλος του αξιώματος που διορίζεται / απονέμεται (εν ενεργεία ή Πρώην — ίδια προσφώνηση),
// π.χ. Πρώην Πρώτος Μέγας Διάκονος → «Σεβ. Αδ.» / «Σεβάσμιε Αδελφέ»· αξίωμα χωρίς προσφώνηση (π.χ. ΤΜΔ, Μέλος ΣΓΥ) → ο τίτλος του Αδελφού
// Το email της Πρόθεσης για τον Αδελφό a: Προς τον Αδελφό, Κοιν. οι παραλήπτες της Ρύθμισης «intent_cc» (π.χ. Μέγας Θησαυροφύλαξ)
export function intentMail(d, a, i) {
  const x = intentLetter(d, a, i), proto = intentProtocol(d), em = (intentTrack(d)[i] || {}).email || a.email; // το διορθωμένο email της καταγραφής
  return { to: em ? [em] : [], cc: [...new Set([...splitEmails(db.setting('intent_cc')), ...splitEmails(db.setting('gm_email'))].map((e) => e.toLowerCase()))].join(', '), /* + πάντα ο Μέγας Διδάσκαλος (Ρυθμίσεις → Email Μεγάλου Διδασκάλου) */ subject: `${proto ? `Αρ. Πρωτ. ${proto} — ` : ''}${x.subject}`, body: freePlain(x.body).replace(/\[\/?[bi]\]/g, ''), kind: 'official' };
}
// Ροή Διατάγματος (μία πηγή: το ίδιο το Διάταγμα — πεδία intent_track και final_at):
//   1. Έκδοση → 2. Πρόθεση (email) → 3. Αποδοχή («ΝΑΙ») → 4. Εξόφληση (επιβεβαίωση Μεγάλου Θησαυροφύλακα, ή «επί τιμή ΜΔ») → 5. Τελικό Διάταγμα
// Μέχρι το 5 το Διάταγμα έχει την κόκκινη ταινία («ΕΚΚΡΕΜΕΙ ΑΠΟΔΟΧΗ» / «ΕΚΚΡΕΜΕΙ ΕΞΟΦΛΗΣΗ»). Οι «Ευχαριστίες» δεν μετρούν.
export function decreeStage(d) {
  if (decreeMeta(d).action === 'general' || d.final_at) return 'final';
  const rows = intentRows(d).filter((r) => !isThanks(r.type));
  const paidUp = (r) => r.due > 0 && r.paid >= r.due;
  if (rows.some((r) => r.answer !== 'yes' && !paidUp(r))) return 'accept';
  if (rows.some((r) => r.due > 0 && r.paid < r.due)) return 'pay';
  return 'final';
}
export const STAGE_BAND = { accept: 'ΕΚΚΡΕΜΕΙ ΑΠΟΔΟΧΗ', pay: 'ΕΚΚΡΕΜΕΙ ΕΞΟΦΛΗΣΗ' };
export const pendingAcceptance = (d) => decreeStage(d) !== 'final';
export function officeHonorific(d, a) {
  const m = decreeMeta(d);
  const o = m.action === 'award' ? m.award_office : m.action === 'appoint' ? a.office || m.decree_office : '';
  return officeHonShort(o) || a.honorific || '';
}
// Η επιστολή (θέμα + κείμενο) για τον Αδελφό a (θέση i) του Διατάγματος d
export function intentLetter(d, a, i) {
  const m = decreeMeta(d), t = intentType(d, a, i), T = INTENT_TYPES[t], off = officeOf(d, a), who = name(a);
  const ao = a.office || m.decree_office, hon = officeHonorific(d, a), yr = m.action === 'appoint' && DEC_MAP[ao] && DEC_MAP[ao].precedence != null ? year(d) : ''; // τεκτονικό έτος μόνο σε διορισμό εν ενεργεία Μεγάλου Αξιωματικού
  const recipient = `${hon ? hon + ' ' : ''}${who}`.trim();
  const greet = (VOC[hon] || 'Αγαπητέ Αδελφέ') + ',';
  if (isThanks(t)) {
    return { type: t, recipient, subject: `Ευχαριστίες του Μεγάλου Διδασκάλου — ${off.nom}`, body: [greet, '',
      `Σας διαβιβάζουμε τις ευχαριστίες του Μεγάλου Διδασκάλου, Σεβτ. Αδ. ${genName(gmName())}, για το έργο το οποίο προσφέρατε στην Εθνική Μεγάλη Στοά της Ελλάδος, από την θέση του ${off.gen}${yr ? ` κατά το τεκτονικόν έτος ${yr} Ε.Κ.` : '.'}`].join('\n') };
  }
  const period = yr ? ` διά τό τεκτονικόν έτος ${yr} Ε.Κ.` : '';
  const what = `${T.verb} ${off.gen}${period}`.replace(/\s+/g, ' ');
  const acc = `${T.accept} ${off.gen}${period}`.replace(/\s+/g, ' ');
  const en = off.en ? `${EN_HON[hon] || 'Bro'} ${who}: the Grand Master intends to ${T.en} ${off.en}${yr ? ` for the masonic year ${yr} A.D.` : '.'}` : '';
  return { type: t, recipient, subject: `${intentLabel(t)} — ${off.nom}${yr ? ` (${yr})` : ''}`, body: [greet, '',
    `Σας γνωρίζουμε ότι ο Μέγας Διδάσκαλος της Εθνικής Μεγάλης Στοάς της Ελλάδος, Σεβτ. Αδ. ${gmName()}, προτίθεται να σας ${dot(what)}`,
    '',
    isFree(d, i) ? `Παρακαλούμε να μας γνωρίσετε την αποδοχή σας, συμπληρώνοντας και υπογράφοντας το κατωτέρω σημείωμα. Τα προβλεπόμενα τέλη ύψους ${FREE_MARK(T.fee)} (${T.rule}) δεν οφείλονται: η ${T.kind === 'appoint' ? 'πράξη γίνεται' : 'απονομή γίνεται'} [b]επί τιμή από τον Μέγα Διδάσκαλο[/b] (μηδενική χρέωση).`
      : `Παρακαλούμε να μας γνωρίσετε την αποδοχή σας, συμπληρώνοντας και υπογράφοντας το κατωτέρω σημείωμα, και να καταθέσετε τα προβλεπόμενα τέλη ύψους [b]${T.fee}€[/b] (${T.rule}), σύμφωνα με την παρούσα επιστολή προθέσεως${bankText()}. Στην αιτιολογία της κατάθεσης παρακαλούμε να αναγράψετε το ονοματεπώνυμό σας και το αξίωμα: «${depositRef(d, a)}».`,
    '', '────────────────────────────────', '[b]ΑΠΟΔΟΧΗ[/b]', '',
    `Ο υπογράφων ${recipient} αποδέχομαι ${dot(acc)}`, '', 'Ημερομηνία: ………………………          Υπογραφή: ………………………',
    ...(en ? ['', `[i]${en}[/i]`] : [])].join('\n') };
}
// «Επί τιμή»: στο έντυπο το προβλεπόμενο ποσό διαγράφεται με κόκκινη διαγώνια γραμμή και δίπλα μπαίνει «ΜΔ»
const FREE_MARK = (fee) => `⟦ΕΠΙΤΙΜΗ:${fee}⟧`;
const FREE_RE = /⟦ΕΠΙΤΙΜΗ:(\d+)⟧/g;
export const freeHtml = (html) => String(html).replace(FREE_RE, '<span class="fee-free" title="Επί τιμή από τον Μέγα Διδάσκαλο — μηδενική χρέωση"><span class="fee-struck">$1€</span><b class="fee-md">ΜΔ</b></span>');
export const freePlain = (text) => String(text).replace(FREE_RE, '$1€ → 0€ (επί τιμή από ΜΔ)');
// Τα τέλη όλων των προθέσεων ενός Διατάγματος (για το σύνολο στη σελίδα)
const feeOf = (t) => (isThanks(t) ? 0 : INTENT_TYPES[t].fee || 0);
// Μία γραμμή καταγραφής ανά Αδελφό: προβλεπόμενο / οφειλόμενο (0 αν επί τιμή) / κατατέθηκε / υπόλοιπο
export function intentRows(d) {
  const tr = intentTrack(d);
  return decreePeople(d).map((a, i) => {
    const t = intentType(d, a, i), T = INTENT_TYPES[t], k = tr[i] || {}, fee = feeOf(t), free = !!k.free, due = free ? 0 : fee, paid = Number(k.paid) || 0;
    return { i, name: name(a), honorific: a.honorific || '', office: officeOf(d, a).nom, type: t, label: isThanks(t) ? T.label : `${intentLabel(t)} · ${T.label}`, fee, free, due, answer: k.answer || '',
      paid, paid_at: k.paid_at || '', sent_at: k.sent_at || '', remainder: Math.max(0, due - paid), mobile: k.mobile ?? a.mobile ?? '', email: k.email ?? a.email ?? '' };
  });
}
// Αρ. πρωτοκόλλου της Πρόθεσης = ο αριθμός πρωτοκόλλου του αντίστοιχου Διατάγματος, με «ΠΡΟΘΕΣΗ» δίπλα (π.χ. «20546 ΠΡΟΘΕΣΗ»)
export const intentProtocol = (d) => (d.protocol_seq ? `${d.protocol_seq} ΠΡΟΘΕΣΗ` : '');
const fileName = (d, a, x) => safeFileName(`${intentProtocol(d) ? intentProtocol(d) + ' - ' : 'ΠΡΟΘΕΣΗ '}ΔΙΑΤΑΓΜΑ ${d.decree_no}-${d.decree_year} ${name(a)} ${x.subject.replace(/^.*? — /, '')}`.toLocaleUpperCase('el'));

function intentPage({ params, query }) {
  const d = db.get('decree_documents', params.id);
  if (!d) return '<h1>Δεν βρέθηκε το Διάταγμα</h1>';
  const m = decreeMeta(d), ppl = decreePeople(d);
  if (m.action === 'general' || !ppl.length) return { title: 'Πρόθεση', html: `<h1>Πρόθεση Διορισμού – Απονομής</h1><p class="muted">Το Διάταγμα ${esc(`${d.decree_no}/${d.decree_year}`)} δεν έχει Αδελφούς για πρόθεση διορισμού/απονομής.</p><a class="btn" href="#/decrees">Αρχείο Διαταγμάτων</a>` };
  const only = query.p != null && ppl[Number(query.p)] ? Number(query.p) : null;
  const xs = ppl.map((a, i) => ({ a, i, x: intentLetter(d, a, i) }));
  const shown = only == null ? xs : [xs[only]];
  const kindOk = (t) => INTENT_TYPES[t].kind === 'any' || INTENT_TYPES[t].kind === m.action;
  const opts = (sel) => Object.entries(INTENT_TYPES).filter(([k]) => kindOk(Number(k))).map(([k, T]) => `<option value="${k}"${Number(k) === sel ? ' selected' : ''}>${k}. ${esc(T.label)}${T.fee ? ` — ${T.fee}€` : ''}</option>`).join('');
  const total = xs.reduce((s, r) => s + (isFree(d, r.i) ? 0 : feeOf(r.x.type)), 0);
  const paper = (r) => freeHtml(letterPaper({ letter_date: d.decree_date || today(), protocol_no: intentProtocol(d) || 'ΠΡΟΘΕΣΗ — το Διάταγμα δεν έχει ακόμη αρ. πρωτοκόλλου', recipient_name: r.x.recipient, subject: r.x.subject, body: r.x.body, signer: 'dimitrios' }));
  return {
    title: `Πρόθεση — Διάταγμα ${d.decree_no}/${d.decree_year}`,
    html: `<div class="hero noprint"><div><h1>Πρόθεση Διορισμού – Απονομής</h1><p class="muted">Διάταγμα <a href="#/decrees/${d.id}"><b class="official-number">${esc(`${d.decree_no}/${d.decree_year}`)}</b></a> · ${esc(d.matter || '')} · Αρ. Πρωτ. Πρόθεσης: <b class="official-number">${esc(intentProtocol(d) || 'δεν έχει δοθεί — δώστε πρώτα αρ. πρωτοκόλλου στο Διάταγμα')}</b> · ${xs.length} ${xs.length === 1 ? 'Αδελφός' : 'Αδελφοί'} · σύνολο τελών <b>${total}€</b></p></div>
<div class="toolbar"><button class="btn primary" data-act="pdf">⬇ PDF / Εκτύπωση${only == null ? ' όλων' : ''}</button>${only == null ? '' : `<a class="btn" href="#/decrees/${d.id}/intent">Όλες οι προθέσεις</a>`}<a class="btn" href="#/decrees/${d.id}">Το Διάταγμα</a><a class="btn" href="#/decrees">Αρχείο Διαταγμάτων</a></div></div>
<div class="noprint intent-list">${intentTable(xs, opts, d)}</div>
<details class="card fold noprint" open><summary><b>📋 Καταγραφή: απάντηση · κατάθεση · υπόλοιπο</b> <small class="muted">— ίδια με τη σελίδα <a href="#/intents">ΕΝΗΜΕΡΩΣΗ ΠΡΟΘΕΣΗΣ ΔΙΟΡΙΣΜΩΝ</a></small></summary>${trackTable(d)}</details>
${only != null && intentMail(d, xs[only].a, only).to.length ? `<section class="card noprint intent-send"><h3>📤 Αποστολή της Πρόθεσης με email — με συνημμένο PDF «${esc(fileName(d, xs[only].a, xs[only].x))}»</h3><div class="mailsheet"></div></section>` : ''}
<div class="print-area">${shown.map(paper).join('')}</div>`,
    mount(el) {
      el.querySelectorAll('input.intent-free').forEach((c) => c.addEventListener('change', async () => {
        await db.save(`Διάταγμα ${d.decree_no}/${d.decree_year}: ${c.checked ? 'επί τιμή ΜΔ' : 'κανονική χρέωση'}`, (tx) => setTrack(tx, d, c.dataset.i, { free: c.checked }));
        toast(c.checked ? 'Επί τιμή από ΜΔ — μηδενική χρέωση.' : 'Κανονική χρέωση.'); go(`/decrees/${d.id}/intent`, query);
      }));
      el.querySelectorAll('select.intent-type').forEach((s) => s.addEventListener('change', async () => {
        await db.save(`Διάταγμα ${d.decree_no}/${d.decree_year}: είδος πρόθεσης`, (tx) => tx.update('decree_documents', d.id, { intent: JSON.stringify({ ...intentChoices(tx.get('decree_documents', d.id) || d), [s.dataset.i]: Number(s.value) }) }));
        toast('Αποθηκεύτηκε το είδος της πρόθεσης.'); go(`/decrees/${d.id}/intent`, query);
      }));
      // Μία Πρόθεση (?p=i): αποστολή από το info@ με το PDF της επιστολής συνημμένο· η αποστολή καταγράφεται (βήμα 2 της ροής)
      if (only != null && el.querySelector('.mailsheet')) {
        const { a, x } = xs[only], name = fileName(d, a, x);
        mailSheet(el, { kind: 'official', pdfName: name, getMsg: () => intentMail(d, a, only),
          onSent: () => db.save(`Διάταγμα ${d.decree_no}/${d.decree_year}: στάλθηκε Πρόθεση`, (tx) => setTrack(tx, d, only, { sent_at: today() })),
          getPdf: async () => ({ blob: await (await import('../core/pdf.js')).paperPdf(el.querySelector('.print-area .paper'), { title: name }), name: name + '.pdf' }) });
      }
      bind(el, {
        pdf: () => printPaper(only == null ? safeFileName(`${intentProtocol(d) ? intentProtocol(d) + ' - ' : ''}ΠΡΟΘΕΣΕΙΣ ΔΙΑΤΑΓΜΑΤΟΣ ${d.decree_no}-${d.decree_year}`) : fileName(d, xs[only].a, xs[only].x)),
        async saveRow(_, b) { await saveTrackRow(b.closest('tr')); go(`/decrees/${d.id}/intent`, query); },
        async reset() { await db.save(`Διάταγμα ${d.decree_no}/${d.decree_year}: αυτόματα είδη πρόθεσης`, (tx) => tx.update('decree_documents', d.id, { intent: '' })); flash('Τα είδη πρόθεσης ξαναϋπολογίστηκαν από την Επετηρίδα.'); go(`/decrees/${d.id}/intent`); },
      });
    },
  };
}
function intentTable(xs, opts, d) {
  const chosen = intentChoices(d);
  return table(['Αδελφός', 'Αξίωμα', 'Είδος πρόθεσης', 'Τέλη', 'Επί τιμή ΜΔ', 'Ενέργειες'], xs.map(({ a, i, x }) => {
    const T = INTENT_TYPES[x.type], free = isFree(d, i);
    return [`<b>${esc(x.recipient)}</b>${a.email ? `<br><small>${esc(a.email)}</small>` : ''}`, esc(officeOf(d, a).nom),
      `<select class="intent-type" data-i="${i}">${opts(x.type)}</select>${chosen[i] ? '' : `<br><small class="muted">αυτόματα από την Επετηρίδα — ${esc(autoReason(d, a))}</small>`}`, T.fee ? (free ? `<s class="vwarn">${T.fee}€</s> <b>0€</b><br><small>επί τιμή από ΜΔ</small>` : `<b>${T.fee}€</b><br><small>${esc(T.rule)}</small>`) : '—',
      T.fee ? `<label class="chk"><input type="checkbox" class="intent-free" data-i="${i}"${free ? ' checked' : ''}> 0€ — επί τιμή</label>` : '—',
      `<a class="btn small primary" href="#/decrees/${d.id}/intent?p=${i}">📄 Μόνο αυτή: PDF / 📤 αποστολή με συνημμένο</a>`];
  })) + `<div class="toolbar"><button type="button" class="btn small" data-act="reset">↺ Αυτόματα είδη από την Επετηρίδα</button><small class="muted">Το «Είδος πρόθεσης» αποθηκεύεται στο Διάταγμα· κάθε αλλαγή του Διατάγματος (αξίωμα, Αδελφοί, έτος) αλλάζει αυτόματα και το κείμενο.</small></div>`;
}

module({ id: 'decree-intent', routes: { '/decrees/:id/intent': intentPage } });
