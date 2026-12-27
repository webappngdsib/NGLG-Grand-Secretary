// Εορτολόγιο — εορτάζοντες μέλη (σταθερές και κινητές εορτές από το Πάσχα), ευχές με «πλακέτα» ΕΜΣτΕ ανά πρόσωπο
// (σωστή προσφώνηση από το αξίωμα, κρυφή κοινοποίηση στην Επαρχία), ιστορικό ευχών, αναφορά στον ΜΔ, εορτολόγιο ονομάτων.
import { officesOf } from '../core/officers.js';
import { db } from '../core/store.js';
import { module, onSubmit, go, bind, notice, toast, table, confirmDo } from '../core/app.js';
import { crud } from '../core/crud.js';
import { esc, foldName, today, addDays, parseIso, isoDate, dayStr, fmtDate, longDate, sortBy, EMAIL_RE, splitEmails, exportXlsx, DAYS, MONTHS_GEN } from '../core/util.js';
import { richPlain } from '../core/rich.js';
import { senderBanner, gmailUrl, copyHtml, mailButtons, senderFor, parseCcRules } from '../core/mail.js';
import { reportPaper, printPaper, gsSignatureText } from '../core/paper.js';
import { noContact, setMemberTitle } from '../core/pickers.js';
import { person } from '../core/people.js';
import { epeteiridaOf, honorificLevel, pendingEpLinks } from './epeteirida-table.js';
import { lodgesByMember, memberLodgesLine } from './members.js';
import { lodgeByNumber } from './lodges.js';
import { provinceByShort, provinceRoles, provincesAll } from './provinces.js';
import { officesLevel, repOwnLevel } from './visits.js';

const RULES = { '': '—', george: 'Αγ. Γεωργίου (μετά το Πάσχα αν πέφτει πριν)', mark: 'Αγ. Μάρκου (μετά το Πάσχα αν πέφτει πριν)' };
const RK = ['Αδ.', 'Σεβ.', 'Λίαν Σεβ.', 'Πσεβ.', 'Σεβτ.'], TITLE = ['Αδ.', 'Σεβ. Αδ.', 'Λίαν Σεβ. Αδ.', 'Πσεβ. Αδ.', 'Σεβτ. Αδ.'];
const VOC = ['Αδελφέ', 'Σεβάσμιε Αδελφέ', 'Λίαν Σεβάσμιε Αδελφέ', 'Πανσεβάσμιε Αδελφέ', 'Σεβασμιώτατε Αδελφέ'];
const SUBJECT_OLD = 'Χρόνια πολλά για την ονομαστική σας εορτή';
const SUBJECT_PREV = '{Τίτλος} {Όνομα} {Επώνυμο} - Ευχές για την ονομαστική σας εορτή από τον Μέγα Διδάσκαλο';
const SUBJECT_V1 = '{Τίτλος} {Όνομα} {Επώνυμο} - Ευχές του Μεγάλου Διδασκάλου για την ονομαστική σας εορτή';
const SUBJECT_DEFAULT = '{Τίτλος} {Όνομα} {Επώνυμο} - Ευχές του Μεγάλου Διδασκάλου για την ονομαστική σου εορτή';
const BODY_OLD = 'Προς: {Τίτλος} {Όνομα} {Επώνυμο}\n\nΑγαπητέ {Προσφώνηση},\n\nΣας μεταφέρω, με ιδιαίτερη χαρά, τις θερμότερες ευχές του Σεβτ. Αδ. Ιωάννη Μπενετάτου, Μεγάλου Διδασκάλου της Εθνικής Μεγάλης Στοάς της Ελλάδος, για την ονομαστική σας εορτή.\n\nΕύχεται από καρδιάς υγεία, χαρά, οικογενειακή ευτυχία και κάθε καλό στη ζωή και στο έργο σας.\n\nΟ Μέγας Γραμματεύς\nΠσεβ. Αδ. Δημήτριος Σκιαδόπουλος';
const BODY_PREV = 'Προς: {Τίτλος} {Όνομα} {Επώνυμο}\n\nΑθήνα, {Σήμερα}\n\nΑγαπητέ {Προσφώνηση},\n\n{Αναφορά Εορτής}\n\nΣας μεταφέρω, με ιδιαίτερη χαρά, τις θερμότερες ευχές του [b]Σεβτ. Αδ. Ιωάννη Μπενετάτου[/b], Μεγάλου Διδασκάλου της Εθνικής Μεγάλης Στοάς της Ελλάδος, για την ονομαστική σας εορτή της {Ημερομηνία Εορτής}.\n\nΕύχεται από καρδιάς υγεία, χαρά, οικογενειακή ευτυχία και κάθε καλό στη ζωή και στο έργο σας.\n\nΜε αφοσίωση και εκτίμηση,\n\nΠσεβ. Αδ. Δημήτριος Σκιαδόπουλος\nΜέγας Γραμματεύς';
// Από 27/12/2026 (εντολή Μεγάλου Γραμματέως): οι ευχές σε Α΄ πρόσωπο — ο Μέγας Διδάσκαλος απευθύνεται ο ίδιος στον εορτάζοντα και υπογράφει
const BODY_V1 = 'Προς: {Τίτλος} {Όνομα} {Επώνυμο}\n\nΑθήνα, {Σήμερα}\n\nΑγαπητέ {Προσφώνηση},\n\n{Αναφορά Εορτής}\n\nΜε ιδιαίτερη χαρά σας απευθύνω τις θερμότερες ευχές μου για την ονομαστική σας εορτή της {Ημερομηνία Εορτής}.\n\nΣας εύχομαι από καρδιάς υγεία, χαρά, οικογενειακή ευτυχία και κάθε καλό στη ζωή και στο έργο σας.\n\nΜε αδελφική αγάπη,\n\nΣεβτ. Αδ. Ιωάννης Μπενετάτος\nΜέγας Διδάσκαλος';
// Από 27/12/2026 (β΄): άμεσο, ζεστό, αδελφικό — σε α΄ ενικό («Αγαπημένε μου … σου εύχομαι …»)
const BODY_V2 = 'Προς: {Τίτλος} {Όνομα} {Επώνυμο}\n\nΑθήνα, {Σήμερα}\n\nΑγαπημένε μου {Προσφώνηση},\n\n{Αναφορά Εορτής}\n\nΜε μεγάλη χαρά σου στέλνω τις πιο θερμές μου ευχές για την ονομαστική σου εορτή. Χρόνια πολλά!\n\nΣου εύχομαι από καρδιάς υγεία, χαρά, οικογενειακή ευτυχία και κάθε καλό στη ζωή και στο έργο σου.\n\nΜε αδελφική αγάπη,\n\nΣεβτ. Αδ. Ιωάννης Μπενετάτος\nΜέγας Διδάσκαλος';
// Από 27/12/2026 (γ΄): προσφώνηση με το μικρό όνομα στην κλητική («Αγαπημένε μου Δημήτριε,»)
const BODY_DEFAULT = 'Προς: {Τίτλος} {Όνομα} {Επώνυμο}\n\nΑθήνα, {Σήμερα}\n\nΑγαπημένε μου {Κλητική},\n\n{Αναφορά Εορτής}\n\nΜε μεγάλη χαρά σου στέλνω τις πιο θερμές μου ευχές για την ονομαστική σου εορτή. Χρόνια πολλά!\n\nΣου εύχομαι από καρδιάς υγεία, χαρά, οικογενειακή ευτυχία και κάθε καλό στη ζωή και στο έργο σου.\n\nΜε αδελφική αγάπη,\n\nΣεβτ. Αδ. Ιωάννης Μπενετάτος\nΜέγας Διδάσκαλος';
db.defaultSettings({ greet_subject: SUBJECT_DEFAULT, greet_body: BODY_DEFAULT, greet_bcc_self: '', greet_cc_rules: '' });
// Κανόνες κοινοποίησης ευχών (Ρυθμίσεις): «αν το email περιέχει Χ => Υ» → κρυφή κοινοποίηση (Bcc) στο Υ·
// με «cc:» μπροστά (π.χ. «Χ => cc: Υ») → ορατή κοινοποίηση (Κοιν.). → [ifs, add, kind]
export const ccRules = (v = db.setting('greet_cc_rules')) => parseCcRules(v);
// Νέο κείμενο ευχών: «Αθήνα, σημερινή ημερομηνία», ΜΔ με έντονα, ημερομηνία της εορτής
db.migrate('greet-signature-unified-2026-10', (tx) => { // ενιαία αποφώνηση/υπογραφή και στις ευχές
  const v = String(tx.setting('greet_body') || ''); const n = v.replace(/\n*Ο Μέγας Γραμματεύς\s*\n\s*Πσεβ\. Αδ\. Δημήτριος Σκιαδόπουλος\s*$/, '\n\nΜε αφοσίωση και εκτίμηση,\n\nΠσεβ. Αδ. Δημήτριος Σκιαδόπουλος\nΜέγας Γραμματεύς');
  if (n !== v) tx.setting('greet_body', n);
});
// Αναφορά στην εορτή της ημέρας («Σήμερα, 22 Νοεμβρίου, είναι η μνήμη του Οσίου Ιακώβου του εν Ευβοία.») μετά την προσφώνηση
db.migrate('greet-feast-reference-2026-11', (tx) => {
  const v = String(tx.setting('greet_body') || '');
  if (v && !v.includes('{Αναφορά Εορτής}') && v.includes('Αγαπητέ {Προσφώνηση},\n\n')) tx.setting('greet_body', v.replace('Αγαπητέ {Προσφώνηση},\n\n', 'Αγαπητέ {Προσφώνηση},\n\n{Αναφορά Εορτής}\n\n'));
});
db.migrate('greet-subject-title-2026-10', (tx) => { const v = tx.setting('greet_subject'); if (!v || v === SUBJECT_OLD) tx.setting('greet_subject', SUBJECT_DEFAULT); });
db.migrate('greet-body-date-2026-10', (tx) => { const v = tx.setting('greet_body'); if (!v || v === BODY_OLD || !/\{Σήμερα\}/.test(v)) tx.setting('greet_body', BODY_DEFAULT); });
// Α΄ πρόσωπο: όπου ισχύει ακόμη το προηγούμενο αρχικό κείμενο / θέμα (όχι δικό σας προσαρμοσμένο), μπαίνει το νέο
db.migrate('greet-first-person-gm-2026-12', (tx) => { const b = tx.setting('greet_body'), t = tx.setting('greet_subject'); if (!b || b === BODY_PREV) tx.setting('greet_body', BODY_DEFAULT); if (!t || t === SUBJECT_PREV) tx.setting('greet_subject', SUBJECT_DEFAULT); });
// Α΄ ενικό: όπου ισχύει κάποιο από τα προηγούμενα αρχικά κείμενα / θέματα (όχι δικό σας προσαρμοσμένο), μπαίνει το νέο
db.migrate('greet-singular-warm-2026-12', (tx) => { const b = tx.setting('greet_body'), t = tx.setting('greet_subject'); if (!b || b === BODY_PREV || b === BODY_V1) tx.setting('greet_body', BODY_DEFAULT); if (!t || t === SUBJECT_PREV || t === SUBJECT_V1) tx.setting('greet_subject', SUBJECT_DEFAULT); });
db.migrate('greet-first-name-vocative-2026-12', (tx) => { const b = tx.setting('greet_body'); if (!b || b === BODY_PREV || b === BODY_V1 || b === BODY_V2) tx.setting('greet_body', BODY_DEFAULT); });

const ndKey = (first) => (first ? foldName(String(first).split(' ')[0].split('-')[0]) : '');
db.seed('namedays', async () => {
  const xs = await (await fetch('seed/namedays.json')).json();
  return xs.map((x, i) => ({ id: i + 1, name: x.name, name_key: ndKey(x.name), official: x.official || '', md: x.md || '', easter: x.easter ?? null, rule: x.rule || '', note: x.note || '' }));
});
db.seed('greetings_log', () => []);
// Εφάπαξ: συμπλήρωση του εορτολογίου (ονόματα χωρίς ημερομηνία, χαϊδευτικά, ξενόγλωσσα) από seed/namedays-complete.json.
// Ονόματα που έχουν ήδη ημερομηνία (π.χ. διορθωμένα από τον χρήστη) δεν αλλάζουν.
db.migrate('namedays-complete-2026-10', async (tx) => {
  const xs = await (await fetch('seed/namedays-complete.json')).json();
  for (const x of xs) {
    const k = ndKey(x.name), row = { official: x.official || x.name, md: x.md || '', easter: x.easter ?? null, rule: x.rule || '' };
    const ex = tx.all('namedays').filter((n) => n.name_key === k);
    if (!ex.length) tx.insert('namedays', { name: x.name, name_key: k, ...row, note: 'Συμπληρωματικό εορτολόγιο' });
    else for (const n of ex) if (!n.md && (n.easter == null || n.easter === '')) tx.update('namedays', n.id, { ...row, note: '' });
  }
});

export function orthodoxEaster(y) {
  const a = y % 4, b = y % 7, c = y % 19, d = (19 * c + 15) % 30, e = (2 * a + 4 * b - d + 34) % 7, mo = Math.floor((d + e + 114) / 31), da = ((d + e + 114) % 31) + 1;
  const r = new Date(y, mo - 1, da); r.setDate(r.getDate() + 13); return r;
}
export function namedayIn(it, y) {
  if (it.easter != null && it.easter !== '' && /^-?\d+$/.test(String(it.easter))) { const d = orthodoxEaster(y); d.setDate(d.getDate() + Number(it.easter)); return d; }
  if (!/^\d{2}-\d{2}$/.test(it.md || '')) return null;
  const [m, dd] = it.md.split('-').map(Number), d = new Date(y, m - 1, dd);
  if (d.getMonth() !== m - 1) return null;
  const E = orthodoxEaster(y);
  if (it.rule === 'george' && d < E) { const x = new Date(E); x.setDate(x.getDate() + 1); return x; }
  if (it.rule === 'mark' && d < E) { const x = new Date(E); x.setDate(x.getDate() + 2); return x; }
  return d;
}
const label = (it) => it.official || it.name || '';
// Η εορτή/μνήμη της ημέρας, για την αναφορά στις ευχές («Σήμερα, 22 Νοεμβρίου, είναι η μνήμη του Οσίου Ιακώβου του εν Ευβοία.»).
// Πρώτα το πεδίο «Εορτή / μνήμη» της γραμμής του Εορτολογίου (διορθώνεται από τον χρήστη), αλλιώς οι γνωστές σταθερές εορτές παρακάτω.
export const FEASTS = {
  'Ιάκωβος|11-22': 'η μνήμη του Οσίου Ιακώβου του εν Ευβοία', 'Ιάκωβος|10-23': 'η μνήμη του Αγίου Αποστόλου Ιακώβου του Αδελφοθέου',
  'Μάριος|11-21': 'η εορτή των Εισοδίων της Θεοτόκου', 'Γεώργιος|04-23': 'η μνήμη του Αγίου Μεγαλομάρτυρος Γεωργίου του Τροπαιοφόρου',
  'Δημήτριος|10-26': 'η μνήμη του Αγίου Μεγαλομάρτυρος Δημητρίου του Μυροβλήτου', 'Νικόλαος|12-06': 'η μνήμη του Αγίου Νικολάου, Αρχιεπισκόπου Μύρων της Λυκίας',
  'Ιωάννης|01-07': 'η Σύναξη του Τιμίου Προδρόμου και Βαπτιστού Ιωάννου', 'Κωνσταντίνος|05-21': 'η μνήμη των Αγίων Ισαποστόλων Κωνσταντίνου και Ελένης',
  'Παναγιώτης|08-15': 'η εορτή της Κοιμήσεως της Θεοτόκου', 'Βασίλειος|01-01': 'η μνήμη του Αγίου Βασιλείου του Μεγάλου',
  'Αθανάσιος|01-18': 'η μνήμη των Αγίων Αθανασίου και Κυρίλλου, Αρχιεπισκόπων Αλεξανδρείας', 'Αντώνιος|01-17': 'η μνήμη του Οσίου Αντωνίου του Μεγάλου',
  'Χαράλαμπος|02-10': 'η μνήμη του Αγίου Ιερομάρτυρος Χαραλάμπους', 'Ευάγγελος|03-25': 'η εορτή του Ευαγγελισμού της Θεοτόκου',
  'Χρήστος|12-25': 'η εορτή της Γεννήσεως του Χριστού', 'Σπυρίδων|12-12': 'η μνήμη του Αγίου Σπυρίδωνος του Θαυματουργού',
  'Στυλιανός|11-26': 'η μνήμη του Οσίου Στυλιανού του Παφλαγόνος', 'Ανδρέας|11-30': 'η μνήμη του Αγίου Αποστόλου Ανδρέου του Πρωτοκλήτου',
  'Μιχαήλ|11-08': 'η Σύναξη των Αρχαγγέλων Μιχαήλ και Γαβριήλ', 'Γαβριήλ|11-08': 'η Σύναξη των Αρχαγγέλων Μιχαήλ και Γαβριήλ',
  'Πέτρος|06-29': 'η μνήμη των Αγίων Αποστόλων Πέτρου και Παύλου', 'Παύλος|06-29': 'η μνήμη των Αγίων Αποστόλων Πέτρου και Παύλου',
  'Ηλίας|07-20': 'η μνήμη του Προφήτου Ηλιού του Θεσβίτου', 'Παντελεήμων|07-27': 'η μνήμη του Αγίου Μεγαλομάρτυρος Παντελεήμονος του Ιαματικού',
  'Σταύρος|09-14': 'η εορτή της Υψώσεως του Τιμίου Σταυρού', 'Φώτιος|02-06': 'η μνήμη του Αγίου Φωτίου του Μεγάλου, Πατριάρχου Κωνσταντινουπόλεως',
  'Γρηγόριος|01-25': 'η μνήμη του Αγίου Γρηγορίου του Θεολόγου', 'Λουκάς|10-18': 'η μνήμη του Αποστόλου και Ευαγγελιστού Λουκά',
  'Ματθαίος|11-16': 'η μνήμη του Αποστόλου και Ευαγγελιστού Ματθαίου', 'Φίλιππος|11-14': 'η μνήμη του Αγίου Αποστόλου Φιλίππου',
  'Ελευθέριος|12-15': 'η μνήμη του Αγίου Ιερομάρτυρος Ελευθερίου', 'Στέφανος|12-27': 'η μνήμη του Αγίου Πρωτομάρτυρος και Αρχιδιακόνου Στεφάνου',
  'Νεκτάριος|11-09': 'η μνήμη του Αγίου Νεκταρίου, Επισκόπου Πενταπόλεως', 'Μηνάς|11-11': 'η μνήμη του Αγίου Μεγαλομάρτυρος Μηνά',
  'Σάββας|12-05': 'η μνήμη του Οσίου Σάββα του Ηγιασμένου', 'Χριστόφορος|05-09': 'η μνήμη του Αγίου Μάρτυρος Χριστοφόρου',
  'Ευστράτιος|12-13': 'η μνήμη των Αγίων Πέντε Μαρτύρων Ευστρατίου, Αυξεντίου, Ευγενίου, Μαρδαρίου και Ορέστου',
};
export function feastOf(lbl, date) {
  const md = String(date || '').slice(5), y = Number(String(date || '').slice(0, 4));
  const row = db.all('namedays').find((it) => it.feast && label(it) === lbl && (() => { const d = namedayIn(it, y); return d && isoDate(d) === date; })());
  return (row && row.feast) || FEASTS[`${lbl}|${md}`] || '';
}
// «Σήμερα, 22 Νοεμβρίου, είναι η μνήμη …» (ή «Στις 22 Νοεμβρίου είναι/ήταν …» αν οι ευχές στέλνονται άλλη μέρα)
export function feastSentence(lbl, date) {
  const f = feastOf(lbl, date), d = parseIso(date);
  if (!f || !d) return '';
  const dm = `${d.getDate()} ${MONTHS_GEN[d.getMonth()]}`, t = today();
  return date === t ? `Σήμερα, ${dm}, είναι ${f}.` : `Στις ${dm} ${date < t ? 'ήταν' : 'είναι'} ${f}.`;
}
export const greetEmail = (m) => noContact(m) ? '' : [m.email || '', ...splitEmails(m.other_emails)].map((e) => e.trim()).find((e) => EMAIL_RE.test(e)) || '';
// Πριν από κάθε αποστολή: φρέσκια ανάγνωση του αρχείου ευχών (και από άλλες συσκευές/παράθυρα) → ποτέ δεύτερο email στο ίδιο μέλος
async function sentElsewhere(memberId, date) {
  try { await db.refresh(); } catch (e) { console.warn(e); }
  return sentMap()[`${memberId}|${date}`] || null;
}
const sentMap = () => Object.fromEntries(db.all('greetings_log').filter((g) => g.member_id).map((g) => [`${g.member_id}|${g.feast_date}`, g.sent_on]));

const hasDay = (it) => !!it && (/^\d{2}-\d{2}$/.test(it.md || '') || (it.easter != null && it.easter !== '' && /^-?\d+$/.test(String(it.easter))));
// Ένα όνομα → η εγγραφή με ημερομηνία (οι σύνθετες χωρίς ημερομηνία δεν «κρύβουν» την κύρια)
function namedayIndex() {
  const idx = {};
  for (const it of sortBy(db.all('namedays'), 'name_key')) if (!idx[it.name_key] || (!hasDay(idx[it.name_key]) && hasDay(it))) idx[it.name_key] = it;
  return idx;
}
// Όλες οι ημερομηνίες εορτής ενός ονόματος (π.χ. Μάριος: 13/3 και 21/11) — μία φορά η καθεμία. Η κύρια εγγραφή όπως πριν,
// και επιπλέον μόνο εγγραφές του ΑΠΛΟΥ ονόματος (όχι σύνθετων, π.χ. «Μάριος-Θρασύβουλος», που δεν δίνουν εορτή σε όλους τους Μάριους)
function namedaysByKey() {
  const main = namedayIndex(), by = {};
  const sig = (x) => `${x.md || ''}|${x.easter ?? ''}|${x.rule || ''}`;
  for (const [k, it] of Object.entries(main)) if (hasDay(it)) by[k] = [it];
  for (const it of sortBy(db.all('namedays'), 'id')) {
    if (!hasDay(it) || foldName(it.name) !== it.name_key) continue;
    const list = (by[it.name_key] ||= []);
    if (!list.some((x) => sig(x) === sig(it))) list.push(it);
  }
  return by;
}
// Δεύτερη ημερομηνία εορτής για τον Μάριο: 21 Νοεμβρίου (Εισόδια της Θεοτόκου), πέρα από τις 13 Μαρτίου
db.migrate('nameday-marios-21-11-2026-11', (tx) => {
  if (!tx.all('namedays').some((n) => n.name_key === ndKey('Μάριος') && n.md === '11-21'))
    tx.insert('namedays', { name: 'Μάριος', name_key: ndKey('Μάριος'), official: 'Μάριος', md: '11-21', easter: null, rule: '', note: 'Δεύτερη εορτή: Εισόδια της Θεοτόκου (21 Νοεμβρίου)' });
});
// Δεύτερη ημερομηνία εορτής για τον Ιάκωβο (και το James): 22 Νοεμβρίου — Όσιος Ιάκωβος ο εν Ευβοία (Τσαλίκης), πέρα από τις 23 Οκτωβρίου
db.migrate('nameday-iakovos-22-11-2026-11', (tx) => {
  for (const name of ['Ιάκωβος', 'James'])
    if (!tx.all('namedays').some((n) => n.name_key === ndKey(name) && n.md === '11-22'))
      tx.insert('namedays', { name, name_key: ndKey(name), official: 'Ιάκωβος', md: '11-22', easter: null, rule: '', note: 'Δεύτερη εορτή: Όσιος Ιάκωβος ο εν Ευβοία (22 Νοεμβρίου)' });
});
// Κάλυψη: πόσα ενεργά μέλη του Μητρώου έχουν γνωστή ονομαστική εορτή, και ποια ονόματα λείπουν
export function coverage() {
  const idx = namedayIndex(), ms = db.all('member_registry').filter((x) => x.active !== 0 && !noContact(x)), miss = {};
  let ok = 0;
  for (const m of ms) { if (hasDay(idx[ndKey(m.first_name)])) ok++; else { const n = String(m.first_name || '').split(' ')[0].trim(); if (n) miss[n] = (miss[n] || 0) + 1; } }
  return { members: ms.length, ok, missing: Object.entries(miss).sort((a, b) => b[1] - a[1]) };
}

// Κενό διάστημα: ποια ονόματα εορτάζουν τότε (ώστε να φαίνεται ότι ο έλεγχος έγινε) και ποιοι είναι οι επόμενοι εορτάζοντες
function emptyRange(frm, to) {
  const d0 = parseIso(frm), d1 = parseIso(to), names = [];
  for (const it of db.all('namedays')) for (let y = d0.getFullYear(); y <= d1.getFullYear(); y++) { const d = namedayIn(it, y); if (d && d >= d0 && d <= d1) names.push(`${label(it)} (${fmtDate(isoDate(d)).slice(0, 5)})`); }
  // αυστηρά μόνο το διάστημα που επιλέχθηκε (όχι «επόμενοι» εκτός διαστήματος — μπερδεύουν)
  return `<div class="card"><b>Κανένα ενεργό μέλος του Μητρώου δεν εορτάζει από ${esc(fmtDate(frm))} έως ${esc(fmtDate(to))}.</b>
<p class="muted">Ονόματα που εορτάζουν σε αυτό το διάστημα: ${esc([...new Set(names)].join(', ') || '—')}.</p></div>`;
}

export function celebrants(frm, to) {
  const idx = namedaysByKey();
  const d0 = parseIso(frm), d1 = parseIso(to), groups = {}, byM = lodgesByMember();
  for (const m of db.all('member_registry').filter((x) => x.active !== 0 && !noContact(x))) {
    for (const it of idx[ndKey(m.first_name)] || []) for (let y = d0.getFullYear(); y <= d1.getFullYear(); y++) {
      const d = namedayIn(it, y);
      if (!d || d < d0 || d > d1) continue;
      const k = isoDate(d) + '|' + label(it);
      (groups[k] ||= { date: isoDate(d), label: label(it), movable: it.easter != null || !!it.rule, members: [] }).members.push({ ...m, lodges: byM[m.id] || [] });
    }
  }
  const out = sortBy(Object.values(groups), 'date', (g) => foldName(g.label));
  for (const g of out) g.members = sortBy(g.members, (m) => foldName(m.surname), (m) => foldName(m.first_name));
  return out;
}

// Προσφώνηση: από τον υψηλότερο βαθμό (εκπρόσωπος, Επετηρίδα, Σεβάσμιος Στοάς)
const HON_K = { 'Σεβ. Αδ.': 0, 'ΛΣεβ. Αδ.': 1, 'Λίαν Σεβ. Αδ.': 1, 'Πσεβ. Αδ.': 2, 'Σεβτ. Αδ.': 3 };
function rankIdx(m) {
  // Η Προσφώνηση στην Επετηρίδα είναι η επίσημη πηγή· αλλιώς από εκπροσώπους, αξιώματα, Σεβάσμιο Στοάς
  // ΜΙΑ πηγή, ο ΑΝΩΤΕΡΟΣ βαθμός από: Προσφώνηση και ανώτατο αξίωμα της Επετηρίδας, αξιώματα των Διαταγμάτων, αξιώματα ως εκπροσώπου.
  // (Παλαιότερη Προσφώνηση της Επετηρίδας δεν «κρύβει» νεότερο Διάταγμα — π.χ. ΛΣεβ. → Πρώην Δεύτερος Μέγας Επόπτης = Πσεβ.)
  const eps = epeteiridaOf(m.id), ep = eps.map((r) => honorificLevel(r.honorific)).filter((h) => h != null);
  let k = ep.length ? Math.max(...ep) : -1;
  for (const r of eps) k = Math.max(k, officesLevel(r.rank || ''), officesLevel(r.title || ''));
  const ids = new Set((person(m.id) || { ids: [m.id] }).ids); // όλες οι εγγραφές του ίδιου προσώπου
  for (const r of db.all('reps').filter((r) => ids.has(r.member_id))) k = Math.max(k, ep.length ? officesLevel(r.office || '') : repOwnLevel(r));
  for (const o of db.all('member_degrees_offices').filter((o) => ids.has(o.member_id))) {
    k = Math.max(k, 0, officesLevel(o.office || ''));
    if (HON_K[o.honorific] != null) k = Math.max(k, HON_K[o.honorific]);
  }

  const names = [foldName(`${m.first_name} ${m.surname}`), foldName(`${m.surname} ${m.first_name}`)];
  if (officesOf(m.id).some((o) => o.kind === 'master') || db.all('lodges').some((l) => !l.master_id && l.master && names.includes(foldName(l.master)))) k = Math.max(k, 0);
  return k;
}
// Τίτλος για το «Προς»: Αδ., Σεβ. Αδ., Λίαν Σεβ. Αδ., Πσεβ. Αδ., Σεβτ. Αδ.
export const titleOf = (m) => TITLE[rankIdx(m) + 1];
setMemberTitle(titleOf);
// Ενιαίο Μητρώο: ο Τίτλος (Αδ., Σεβ. Αδ., Λίαν Σεβ. Αδ., Πσεβ. Αδ., Σεβτ. Αδ.) γράφεται σε κάθε μέλος, με σύμβουλο την Επετηρίδα
// (υπερισχύει) και μετά τα αξιώματα των Διαταγμάτων / Σεβάσμιο Στοάς. Ενημερώνεται μόνο όπου αλλάζει.
export async function syncMemberTitles() {
  await db.idle();
  // πρώτα: μόνιμη σύνδεση των γραμμών της Επετηρίδας με το Μητρώο (βέβαιη αντιστοίχιση ονόματος)
  const links = pendingEpLinks();
  if (links.length) await db.save(`Μητρώο: τίτλοι — σύνδεση Επετηρίδας (${links.length})`, (tx) => { for (const [id, mid] of links) tx.update('epeteirida', id, { member_id: mid }); });
  // τίτλος από την Επετηρίδα + ονόματα με τόνους (εορτολόγιο / Επετηρίδα)
  const diff = db.all('member_registry').map((m) => { const n = properName(m), u = {};
    if (m.title !== titleOf(m)) u.title = titleOf(m);
    if (n.first_name && n.first_name !== m.first_name) u.first_name = n.first_name;
    if (n.surname && n.surname !== m.surname) u.surname = n.surname;
    return [m.id, u]; }).filter(([, u]) => Object.keys(u).length);
  if (!diff.length) return 0;
  await db.save(`Μητρώο: τίτλοι και ορθή γραφή ονομάτων (${diff.length})`, (tx) => { for (const [id, u] of diff) tx.update('member_registry', id, u); });
  return diff.length;
}
let titlesTimer = 0, titlesFirst = true;
db.on((ev) => {
  const run = () => { clearTimeout(titlesTimer); titlesTimer = setTimeout(() => syncMemberTitles().catch((e) => console.warn('Τίτλοι Μητρώου:', e)), 800); };
  if (ev.type === 'refresh' && titlesFirst && db.backend) { titlesFirst = false; run(); }
  if (ev.type === 'saved' && !/^Μητρώο: τίτλοι/.test(ev.message || '') && (ev.tables || []).some((t) => ['epeteirida', 'member_registry', 'member_degrees_offices', 'reps', 'lodges', 'namedays'].includes(t))) run();
});
function bccProvince(m, own = '') {
  const out = [];
  for (const l of m.lodges || []) {
    if (String(l.member_status || '').toUpperCase().includes('ΔΙΑΓΡΑΦ')) continue;
    const p = provinceByShort((lodgeByNumber(l.lodge_number || '') || {}).provincial || '');
    if (!p) continue;
    for (const e of [p.email || '', provinceRoles(p)[0].email]) if (e && EMAIL_RE.test(e) && e.toLowerCase() !== own.toLowerCase() && !out.includes(e)) out.push(e);
  }
  return out;
}
// Τονισμός ονομάτων από το επίσημο εορτολόγιο (π.χ. «Λουκας» → «Λουκάς»): μόνο όταν τα γράμματα ταυτίζονται ακριβώς
const hasAcc = (w) => /[\u0300-\u036f]/.test(String(w).normalize('NFD'));
let accMemo = { head: null, map: null };
function accentMap() {
  if (accMemo.map && accMemo.head === db.head) return accMemo.map;
  const map = new Map();
  for (const r of db.all('namedays')) for (const w of `${r.name || ''} ${r.official || ''}`.split(/[\s,;\/()«»·-]+/)) if (w && hasAcc(w) && !map.has(foldName(w))) map.set(foldName(w), w);
  accMemo = { head: db.head, map };
  return map;
}
// caps: και τα γραμμένα με ΚΕΦΑΛΑΙΑ γίνονται «Όνομα» με τόνο (για τη μόνιμη διόρθωση του Μητρώου)
export function accentName(v, { caps = false } = {}) {
  return String(v || '').split(/([\s-]+)/).map((w) => {
    if (!w.trim() || /^[\s-]+$/.test(w) || hasAcc(w)) return w;
    const a = accentMap().get(foldName(w));
    if (!a) return w;
    return w === w.toUpperCase() && !caps ? w : a.charAt(0).toUpperCase() + a.slice(1);
  }).join('');
}
// Ορθή γραφή μέλους για το Μητρώο: όνομα από το εορτολόγιο, επώνυμο από την Επετηρίδα (όπου έχει τόνους)
export function properName(m) {
  const first = accentName(m.first_name, { caps: true }), e = epName(m).last;
  const last = e && hasAcc(e) && foldName(e) === foldName(m.surname) ? e : m.surname;
  return { first_name: first || m.first_name || '', surname: last || m.surname || '' };
}
db.migrate('namedays-accents-2026-10', (tx) => { // τα ονόματα του εορτολογίου με τόνους, από την επίσημη ονομασία
  const map = new Map();
  for (const r of tx.all('namedays')) for (const w of `${r.name || ''} ${r.official || ''}`.split(/[\s,;\/()«»·-]+/)) if (w && hasAcc(w) && !map.has(foldName(w))) map.set(foldName(w), w);
  for (const r of tx.all('namedays')) {
    if (!r.name || hasAcc(r.name)) continue;
    const n = r.name.split(/([\s-]+)/).map((w) => (w.trim() && !hasAcc(w) && map.get(foldName(w))) || w).join('');
    if (n !== r.name) tx.update('namedays', r.id, { name: n });
  }
});
// Όνομα/Επώνυμο όπως γράφονται στην Επετηρίδα (υπερισχύει), αλλιώς από το Μητρώο — με τόνους από το εορτολόγιο
const tok = (x) => foldName(x).replace(/[^a-zα-ω0-9]/g, '');
export function epName(m) {
  const r = epeteiridaOf(m.id).find((x) => x.full_name), out = { first: accentName(m.first_name), last: accentName(m.surname) };
  if (!r) return out;
  const ws = String(r.full_name).replace(/\s+/g, ' ').trim().split(' '), F = tok(m.first_name || ''), L = tok(m.surname || '');
  const li = ws.findIndex((w) => tok(w) === L);
  if (li < 0) return out;
  const rest = ws.filter((_, i) => i !== li), fi = rest.findIndex((w) => tok(w) === F || (F && tok(w).startsWith(F.slice(0, 3))));
  return { first: fi >= 0 ? accentName(rest[fi]) : out.first, last: accentName(ws[li]) };
}
// Κλητική του μικρού ονόματος για την προσφώνηση: Δημήτριος → Δημήτριε, Νικόλαος → Νικόλαε, Γιώργος → Γιώργο, Πέτρος → Πέτρο,
// Ανδρέας → Ανδρέα, Ιωάννης → Ιωάννη, Λουκάς → Λουκά· ονόματα σε -ων (Ιάσων), ξένα ή με λατινικούς χαρακτήρες μένουν όπως είναι.
const VOWEL_RUN = /[αεηιουωάέήίόύώϊϋΐΰ]+/gi;
function vocativeWord(w) {
  if (!/[α-ωά-ώ]/i.test(w) || w.length < 3) return w;
  const up = w === w.toUpperCase(), low = w.toLowerCase();
  const end = (n, e) => w.slice(0, w.length - n) + (up ? e.toUpperCase() : e);
  if (/(ας|άς|ης|ής|ες|ές|ους|ούς)$/.test(low)) return w.slice(0, -1);
  if (/ός$/.test(low)) return end(2, 'έ');
  if (/ος$/.test(low)) {
    if (/ιος$/.test(low)) return /^(στέλιος|στελιος)$/.test(low) ? end(2, 'ο') : end(2, 'ε');
    const runs = low.match(VOWEL_RUN) || []; // δισύλλαβα παροξύτονα (Γιώργος, Νίκος, Πέτρος, Παύλος, Σπύρος, Χρήστος) → -ο
    return !up && runs.length === 2 && /[άέήίόύώ]/.test(runs[0]) ? end(2, 'ο') : end(2, 'ε');
  }
  return w;
}
export const vocativeName = (name) => String(name || '').split(/(\s+|-)/).map((x) => (/^(\s+|-)$/.test(x) ? x : vocativeWord(x))).join('');
const fill = (t, m, rk, lbl, d) => { const n = epName(m); return t.replaceAll('{Προσφώνηση}', VOC[rk + 1]).replaceAll('{Τίτλος}', TITLE[rk + 1]).replaceAll('{Κλητική}', vocativeName(n.first)).replaceAll('{Όνομα}', n.first).replaceAll('{Επώνυμο}', n.last)
  .replaceAll('{Αναφορά Εορτής}', feastSentence(lbl, d)).replaceAll('{Εορτή}', lbl || '').replaceAll('{Ημερομηνία Εορτής}', longDate(d)).replaceAll('{Ημερομηνία}', dayStr(d)).replaceAll('{Σήμερα}', longDate(today())).replace(/\n{3,}/g, '\n\n'); };
const PLAQUE = '<table width="100%" cellpadding="0" cellspacing="0" style="border:6px ridge #c9a54e;border-collapse:separate;margin:0 0 26px"><tr><td bgcolor="#14234a" align="center" style="background-color:#14234a;padding:6px">'
  + '<table width="100%" cellpadding="0" cellspacing="0" bgcolor="#14234a" style="border:1px solid #c9a54e;border-collapse:separate;background-color:#14234a"><tr><td align="center" bgcolor="#14234a" style="padding:12px 10px 12px;text-align:center;background-color:#14234a">'
  + '<div style="color:#c9a54e;font-size:12px;letter-spacing:8px">✦ ✦ ✦</div><div style="font-family:Georgia,\'Times New Roman\',serif;font-size:27px;font-weight:bold;letter-spacing:5px;line-height:1.3;color:#f0d78c;margin-top:4px">ΕΘΝΙΚΗ ΜΕΓΑΛΗ ΣΤΟΑ</div>'
  + '<div style="font-family:Georgia,\'Times New Roman\',serif;font-size:20px;font-weight:bold;letter-spacing:8px;line-height:1.4;color:#f0d78c">ΤΗΣ ΕΛΛΑΔΟΣ</div><div style="font-family:Georgia,\'Times New Roman\',serif;font-size:14px;font-weight:bold;letter-spacing:6px;line-height:1.4;color:#c9a54e;margin-top:8px">Ο ΜΕΓΑΣ ΔΙΔΑΣΚΑΛΟΣ</div><div style="color:#c9a54e;font-size:12px;letter-spacing:8px;margin-top:4px">✦ ✦ ✦</div></td></tr></table></td></tr></table>';
// Έμβλημα «ΕΓΩ ΕΙΜΙ Ο ΩΝ» στην κεφαλίδα των ευχών: με απόλυτο σύνδεσμο (για «Άνοιγμα στο Gmail» με επικόλληση)·
// στην άμεση αποστολή / Πρόχειρο μέσω Gmail API ενσωματώνεται στο μήνυμα (cid — core/gmail.js), ώστε να φαίνεται χωρίς «Εμφάνιση εικόνων»
export const GREET_EMBLEM_URL = 'https://webappngdsib.github.io/NGLG-Grand-Secretary/img/greet_emblem.jpg';
const EMBLEM_HEAD = `<div style="text-align:center;margin:0 0 14px"><img src="${GREET_EMBLEM_URL}" alt="Εθνική Μεγάλη Στοά της Ελλάδος" width="200" style="width:200px;max-width:60%;height:auto;display:block;margin:0 auto;border:0"></div>`;
// Φωτογραφία του Μεγάλου Διδασκάλου μέσα στο email των ευχών (όχι στις επιστολές): χωρίς φόντο (διαφανές PNG), στα αριστερά του κειμένου.
// Το αρχείο ζει ΜΟΝΟ στο ιδιωτικό αποθετήριο δεδομένων (files/templates/gm-portrait.png)· στην αποστολή ενσωματώνεται στο μήνυμα (cid).
export const GM_PHOTO_FILE = 'templates/gm-portrait.png';
// Υπογραφή του Μεγάλου Διδασκάλου πάνω από το όνομά του (εικόνα της εφαρμογής, ενσωματώνεται στο μήνυμα όπως το έμβλημα)
export const GM_SIGN_URL = 'https://webappngdsib.github.io/NGLG-Grand-Secretary/img/signature_grand_master.png';
const gmPhoto = () => (db.hasFile(GM_PHOTO_FILE) ? `<img data-dfile="${GM_PHOTO_FILE}" alt="Ο Μέγας Διδάσκαλος" width="140" style="width:140px;max-width:100%;height:auto;display:block;border:0">` : '');
const GM_SIGN_IMG = `<img src="${GM_SIGN_URL}" alt="" width="170" style="width:170px;max-width:50%;height:auto;border:0;display:inline-block;margin:0 0 2px"><br>`;
// για «Άνοιγμα στο Gmail» με επικόλληση: η ιδιωτική φωτογραφία δεν μπορεί να επικολληθεί (δεν έχει δημόσιο σύνδεσμο) → αφαιρείται
export const withoutPrivateImages = (html) => String(html).replace(/<td data-gmphoto="1"[\s\S]*?<\/td>/g, '');
export function greetHtml(text) {
  const ps = esc(text.trim()).split(/\n{2,}/), last = ps.length - 1;
  const out = ps.map((p, i) => {
    p = /\[b\]/.test(p) ? p.replace(/\[b\]([\s\S]*?)\[\/b\]/g, '<b style="color:#1f3f8f">$1</b>') : p.replace('Σεβτ. Αδ. Ιωάννη Μπενετάτου', '<b style="color:#1f3f8f">Σεβτ. Αδ. Ιωάννη Μπενετάτου</b>');
    p = p.replace(/\[i\]([\s\S]*?)\[\/i\]/g, '<i>$1</i>').replace(/\[size=(\d{1,2})\]([\s\S]*?)\[\/size\]/g, '<span style="font-size:$1pt">$2</span>').replace(/\[\/?(b|i|size)(=\d{1,2})?\]/g, '');
    if (/^(Αθήνα|Εν Αθήναις)\b/.test(p)) return `<p style="margin:0 0 18px;text-align:right;color:#4a5068">${p}</p>`;
    const br = p.replace(/\n/g, '<br>');
    if (/^Προς(\s|:)/.test(p)) return `<p style="margin:0 0 20px;font-size:18px"><span style="font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:#7a6a3a">Προς</span><br><b style="color:#1d2f5e">${br.replace(/^Προς\s*:?\s*/, '')}</b></p>`;
    if (i === last && last > 1) { const [t, ...rest] = p.split('\n'); // υπογραφή: «Όνομα / Τίτλος» (ή παλαιά «Ο Τίτλος / Όνομα»)
      if (/^Ο\s/.test(t)) return `<p style="margin:30px 0 0;text-align:right;line-height:1.5">${rest.length ? `<span style="font-style:italic;color:#4a5068">${t}</span><br><b>${rest.join('<br>')}</b>` : t}</p>`;
      return `<p style="margin:8px 0 0;text-align:right;line-height:1.5">${/Μέγας Διδάσκαλος/.test(rest.join(' ')) ? GM_SIGN_IMG : ''}<b>${t}</b>${rest.length ? `<br><span style="color:#4a5068">${rest.join('<br>')}</span>` : ''}</p>`; }
    if (i === last - 1 && /^Με\s.*,\s*$/.test(p)) return `<p style="margin:26px 0 0;text-align:right;font-style:italic;color:#4a5068">${br}</p>`;
    return `<p style="margin:0 0 14px;${/^Αγαπ(ητ|ημέν)/.test(p) ? '' : 'text-align:justify'}">${br}</p>`;
  }).join('');
  const photo = gmPhoto(); // η φωτογραφία του ΜΔ στα αριστερά, το κείμενο δεξιά (πίνακας δύο στηλών: δουλεύει σε όλα τα προγράμματα email)
  return `<div style="max-width:620px;margin:0 auto;font-family:Georgia,'Times New Roman',serif;color:#1b1f2a;font-size:16px;line-height:1.6">${EMBLEM_HEAD}${PLAQUE}${photo ? `<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr><td data-gmphoto="1" width="150" valign="top" style="width:150px;padding:4px 14px 0 0;vertical-align:top">${photo}</td><td valign="top" style="vertical-align:top;font-family:Georgia,'Times New Roman',serif;color:#1b1f2a;font-size:16px;line-height:1.6">${out.replaceAll('text-align:justify', 'text-align:left')}</td></tr></table>` : out}</div>`;
}

// Εορτολόγιο: μόνο η κύρια Στοά (η πρώτη ενεργή κατά σειρά), ώστε κάθε μέλος να πιάνει μία γραμμή· οι υπόλοιπες ως «+N» με tooltip
const goneLodge = (l) => /ΔΙΑΓΡΑΦ|ΜΕΤΕΣΘ/.test(String(l.member_status || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase());
export function mainLodge(ls) {
  const xs = (ls || []).filter((l) => l.lodge_name || l.lodge_number);
  return xs.find((l) => !goneLodge(l)) || xs[0] || null;
}
function mainLodgeCell(ls) {
  const xs = (ls || []).filter((l) => l.lodge_name || l.lodge_number), m = mainLodge(xs);
  if (!m) return '<span class="muted">—</span>';
  const rest = xs.length - 1;
  return `<span class="muted ndlodge" title="${esc(memberLodgesLine(xs))}">${esc(`${m.lodge_name || ''} ${m.lodge_number || ''}`.trim())}${rest > 0 ? ` <small>+${rest}</small>` : ''}</span>`;
}

function range(q) {
  // χωρίς ημερομηνίες: μόνο σήμερα· με «Από» χωρίς «Έως»: μόνο εκείνη η ημέρα
  const t = today(), frm = parseIso(q.frm) ? q.frm : t, to = parseIso(q.to) ? q.to : frm;
  return [frm, to < frm ? frm : to];
}

function listPage({ query }) {
  const [frm, to] = range(query), sent = sentMap();
  const gs = celebrants(frm, to).filter((g) => g.date >= frm && g.date <= to).map((g) => ({ ...g, members: g.members.filter((m) => (!query.mail || greetEmail(m)) && !(query.hide && sent[`${m.id}|${g.date}`])) })).filter((g) => g.members.length);
  const cov = coverage();
  const covHtml = !cov.members ? '<div class="card nocontact">Το Μητρώο Μελών είναι κενό σε αυτή τη βάση — κάντε πρώτα «Εισαγωγή μελών» (Μητρώα → Μητρώο Μελών).</div>'
    : `<p class="muted">Μητρώο: <b>${cov.members}</b> ενεργά μέλη · <b>${cov.ok}</b> με γνωστή ονομαστική εορτή${cov.missing.length ? ` · <b>${cov.members - cov.ok}</b> χωρίς (π.χ. ${cov.missing.slice(0, 12).map(([n, c]) => `${esc(n)} ${c}`).join(', ')}) — <a href="#/namedays/calendar">συμπλήρωση στο Εορτολόγιο ονομάτων</a>` : ''}.</p>`;
  const people = gs.reduce((s, g) => s + g.members.length, 0), withMail = gs.reduce((s, g) => s + g.members.filter(greetEmail).length, 0);
  let last = '';
  const body = gs.map((g) => {
    const head = g.date !== last ? `<h2 class="ndday">${esc(dayStr(g.date))}${g.date === today() ? ' · Σήμερα' : ''}</h2>` : '';
    last = g.date;
    const rows = g.members.map((m) => [greetEmail(m) ? `<input type="checkbox" name="k" value="${m.id}|${g.date}|${esc(g.label)}" style="width:auto">` : '',
      `<b>${esc(m.surname)}</b> ${esc(m.first_name)}${sent[`${m.id}|${g.date}`] ? ` <span class="vok">✓ Ευχές ${esc(fmtDate(sent[`${m.id}|${g.date}`]))}</span>` : ''}`,
      mainLodgeCell(m.lodges), esc(m.mobile || '—'), esc(greetEmail(m) || '—')]);
    return `${head}<div class="card" style="margin:8px 0"><h3 style="margin-top:0">${esc(g.label)} <small class="muted">${g.members.length} ${g.members.length === 1 ? 'μέλος' : 'μέλη'}${g.movable ? ' · κινητή εορτή' : ''}</small></h3>${table(['✓', 'Ονοματεπώνυμο', 'Στοά', 'Κινητό', 'Email'], rows)}</div>`;
  }).join('') || emptyRange(frm, to);
  return {
    title: 'Εορτολόγιο',
    html: `<h1>🎉 Εορτολόγιο</h1>${notice(query.msg)}<div class="opt2">${covHtml}</div><div class="more-row"><button type="button" class="btn more-toggle">⚙ Περισσότερες επιλογές</button></div><div class="toolbar opt2"><a class="btn" href="#/namedays/report">Αναφορά ευχών σήμερα (ΜΔ)</a><button class="btn" data-act="xlsx">⬇ Excel εορταζόντων</button><a class="btn" href="#/namedays/calendar">Εορτολόγιο ονομάτων</a></div>
<form class="card ndf" id="flt"><label>Από <input type="date" name="frm" value="${esc(frm)}"></label><label>Έως <input type="date" name="to" value="${esc(to)}"></label>
<label class="opt2"><input type="checkbox" name="mail"${query.mail ? ' checked' : ''}> Μόνο με email</label><label class="opt2"><input type="checkbox" name="hide"${query.hide ? ' checked' : ''}> Απόκρυψη όσων έλαβαν ευχές</label><button>Προβολή</button></form>
<p class="ndrange">📅 Εορτάζοντες <b>από ${esc(dayStr(frm))}${to !== frm ? ` έως ${esc(dayStr(to))}` : ''}</b> — μόνο αυτό το διάστημα</p>
<p><b>${people}</b> εορτάζοντες · <b>${new Set(gs.map((g) => g.date)).size}</b> ημέρες · <b>${withMail}</b> με email · <b>${gs.length}</b> εορτές</p>
<form id="sel"><div class="toolbar nd-actions"><button class="btn primary">✉ Ευχές στους επιλεγμένους</button><button type="button" class="btn" data-act="all">Επιλογή όλων</button></div>${body}</form>`,
    mount(el) {
      onSubmit(el.querySelector('#flt'), (d) => go('/namedays', { frm: d.frm, to: d.to, mail: d.mail ? '1' : '', hide: d.hide ? '1' : '' }));
      // αλλαγή ημερομηνίας/φίλτρου → η λίστα ενημερώνεται αμέσως (χωρίς «Προβολή»)· «Έως» πριν από «Από» → ίδια ημέρα
      const flt = el.querySelector('#flt'), apply = () => { const f = flt.frm.value, t2 = flt.to.value; if (!parseIso(f)) return;
        go('/namedays', { frm: f, to: parseIso(t2) && t2 >= f ? t2 : f, mail: flt.mail.checked ? '1' : '', hide: flt.hide.checked ? '1' : '' }); };
      flt.querySelectorAll('input').forEach((i) => i.addEventListener('change', apply));
      el.querySelector('#sel').addEventListener('submit', (e) => {
        e.preventDefault();
        const ks = [...el.querySelectorAll('input[name=k]:checked')].map((c) => c.value);
        if (!ks.length) { toast('Επιλέξτε τουλάχιστον έναν εορτάζοντα με email.', 'error'); return; }
        sessionStorage.setItem('nglg-greet', JSON.stringify(ks)); go('/namedays/greet');
      });
      bind(el, {
        all: () => el.querySelectorAll('input[name=k]').forEach((c) => (c.checked = true)),
        xlsx: () => exportXlsx(`eortazontes-${frm}-${to}.xlsx`, 'ΕΟΡΤΑΖΟΝΤΕΣ', ['Ημερομηνία', 'Ημέρα', 'Εορτή', 'Επώνυμο', 'Όνομα', 'Στοές', 'Email', 'Κινητό', 'Ευχές'],
          gs.flatMap((g) => g.members.map((m) => [fmtDate(g.date), DAYS[parseIso(g.date).getDay()], g.label, m.surname, m.first_name, memberLodgesLine(m.lodges), greetEmail(m), m.mobile || '', sent[`${m.id}|${g.date}`] ? fmtDate(sent[`${m.id}|${g.date}`]) : ''])), [12, 10, 18, 20, 16, 40, 30, 16, 12]),
      });
    },
  };
}

function greetPage() {
  let keys = [];
  try { keys = JSON.parse(sessionStorage.getItem('nglg-greet') || '[]'); } catch { /* */ }
  const ms = Object.fromEntries(db.all('member_registry').map((m) => [m.id, m])), byM = lodgesByMember(), sent = sentMap();
  const items = keys.map((k) => { const [mid, d, ...l] = k.split('|'); const m = ms[mid]; return m && !noContact(m) && parseIso(d) ? { k, m: { ...m, lodges: byM[m.id] || [] }, date: d, label: l.join('|'), email: greetEmail(m) } : null; }).filter(Boolean);
  if (!items.length) return '<h1>Δεν επιλέχθηκαν εορτάζοντες</h1><p><a href="#/namedays">← Εορτολόγιο</a></p>';
  items.forEach((it) => (it.rk = rankIdx(it.m)));
  const selfBcc = splitEmails(db.setting('greet_bcc_self')), gmCc = splitEmails(db.setting('gm_email')).filter((e) => EMAIL_RE.test(e));
  const rows = items.map((it, i) => [`<input type="checkbox" class="gsel" data-i="${i}"${sent[`${it.m.id}|${it.date}`] ? ' data-sent="1"' : ''} style="width:auto"${it.email ? (sent[`${it.m.id}|${it.date}`] ? '' : ' checked') : ' disabled'} aria-label="Επιλογή για μαζική αποστολή">`, `<b>${esc(epName(it.m).last)} ${esc(epName(it.m).first)}</b><br><small class="muted">${esc(it.label)} · ${esc(dayStr(it.date))}</small>${sent[`${it.m.id}|${it.date}`] ? `<br><span class="vwarn">έλαβε ήδη ευχές ${esc(fmtDate(sent[`${it.m.id}|${it.date}`]))}</span>` : ''}`,
    `${esc(it.email)}<br><small class="muted">Κρυφή κοιν. Επαρχίας: ${esc(bccProvince(it.m, it.email).join(', ') || '—')}</small>`,
    `<select data-rk="${i}" style="width:auto">${RK.map((x, j) => `<option value="${j - 1}"${it.rk === j - 1 ? ' selected' : ''}>${x}</option>`).join('')}</select>`,
    `<div class="toolbar"><button type="button" class="btn small" data-act="preview" data-i="${i}">👁 Προεπισκόπηση</button><button type="button" class="btn small primary" data-act="send" data-i="${i}"${it.email ? '' : ' disabled title="Χωρίς email"'}>📤 Αποστολή τώρα από ${esc(senderFor('general'))}</button>
<details class="altsend"><summary class="muted">ή χειροκίνητα στο Gmail</summary><button type="button" class="btn small" data-act="open" data-i="${i}">1. 📋 Αντιγραφή & Gmail</button><button type="button" class="btn small" data-act="done" data-i="${i}">2. ✓ Στάλθηκε</button></details></div><span data-res="${i}"></span>`]);
  return {
    title: 'Ευχές',
    html: `<p><a href="#/namedays">← Εορτολόγιο</a></p><h1>Ευχές ονομαστικής εορτής</h1>
<p class="greet-steps"><b>①</b> Επιλέξτε εορτάζοντες → <b>②</b> «📤 Αποστολή στους επιλεγμένους» → ο καθένας παίρνει το προσωπικό του email. <small class="muted">Το κείμενο και οι κοινοποιήσεις αλλάζουν στο «✎ Κείμενο ευχών & κοινοποιήσεις» παρακάτω.</small></p>
<h3>Παραλήπτες (${items.length})</h3><div class="gtbl">${table(['✓', 'Εορτάζων', 'Email', 'Προσφώνηση', 'Ενέργειες'], rows)}</div>
<div class="card bulk-send"><div class="toolbar"><label class="chk"><input type="checkbox" id="gAll" style="width:auto"> Επιλογή όλων</label>
<button type="button" class="btn opt2" data-act="pickUnsent">☑ Μόνο όσοι δεν έχουν λάβει ευχές (<span id="gU">0</span>)</button>
<button type="button" class="btn primary big" data-act="sendAll">📤 Αποστολή στους επιλεγμένους (<span id="gN">0</span>)</button></div>
<small class="muted opt2">Κάθε εορτάζων παίρνει το <b>δικό του προσωπικό</b> email (με τις κοινοποιήσεις του), ένα-ένα αυτόματα από ${esc(senderFor('general'))}, με μία μόνο επιβεβαίωση. Όσοι έλαβαν ήδη ευχές για την ίδια εορτή δεν επιλέγονται αρχικά.</small>
<div id="gProg" class="muted" style="margin-top:6px"></div></div>
<h3 id="sampleTitle">Προεπισκόπηση: όπως θα φτάσει${items.length ? ` στον ${esc(epName(items[0].m).first)} ${esc(epName(items[0].m).last)}` : ''}</h3><div class="card" id="sample"></div>
<details class="card fold greet-tpl" id="greetTpl" open><summary><b>✎ Κείμενο ευχών & κοινοποιήσεις</b> <small class="muted">— θέμα, κείμενο, Κοιν. / κρυφή κοιν., αποστολέας</small></summary>${senderBanner('general')}
<div class="card"><p class="muted" style="margin-top:0">Για κάθε εορτάζοντα: <b>1.</b> πατήστε «Αντιγραφή & Gmail» — αντιγράφεται το μορφοποιημένο μήνυμα (με την πλακέτα) και ανοίγει το Gmail με παραλήπτη, κρυφή κοινοποίηση και θέμα· στο Gmail πατήστε <b>Επικόλληση</b> (Ctrl+V) στο κείμενο και «Αποστολή». <b>2.</b> Πατήστε «Στάλθηκε» για το ιστορικό.
Τα {Τίτλος}, {Προσφώνηση}, {Όνομα}, {Κλητική} (το μικρό όνομα στην κλητική, π.χ. «Δημήτριε»), {Επώνυμο} (από την Επετηρίδα, όπου υπάρχει), {Εορτή}, {Ημερομηνία Εορτής}, {Σήμερα} και {Αναφορά Εορτής} (π.χ. «Σήμερα, 22 Νοεμβρίου, είναι η μνήμη του Οσίου Ιακώβου του εν Ευβοία.» — από το πεδίο «Εορτή / μνήμη» του Εορτολογίου) συμπληρώνονται αυτόματα.</p>
<label>Θέμα</label><input id="gSubj" value="${esc(db.setting('greet_subject'))}"><label style="margin-top:10px">Κείμενο</label><textarea id="gBody" data-rich style="min-height:240px">${esc(db.setting('greet_body'))}</textarea>
<div style="margin:8px 0;display:flex;flex-wrap:wrap;gap:6px 18px"><label class="chk"><input type="checkbox" id="gGm"${gmCc.length ? ' checked' : ' disabled'}> Κοινοποίηση (Κοιν.) στον Μέγα Διδάσκαλο: ${esc(gmCc.join(', ') || '— (Ρυθμίσεις → «Email Μεγάλου Διδασκάλου»)')}</label>
<label class="chk"><input type="checkbox" id="gProv" checked> Κρυφή κοινοποίηση στη Γραμματεία και στον ΕπΜΔ της Επαρχίας</label>
<label class="chk"><input type="checkbox" id="gSelf"${selfBcc.length ? ' checked' : ' disabled'}> Κρυφή κοινοποίηση και σε: ${esc(selfBcc.join(', ') || '— (ορίζεται στις Ρυθμίσεις)')}</label></div>
<div class="toolbar"><button type="button" class="btn" data-act="saveTpl">Αποθήκευση κειμένου ως προτύπου</button><button type="button" class="btn" data-act="resetTpl">Επαναφορά αρχικού κειμένου</button></div></div>
</details>`,
    mount(el) {
      const S = el.querySelector('#gSubj'), B = el.querySelector('#gBody');
      if (window.innerWidth <= 1180) el.querySelector('#greetTpl').open = false; // κινητό / Fold: πρώτα παραλήπτες και αποστολή
      const rk = (i) => Number(el.querySelector(`[data-rk="${i}"]`).value);
      const msg = (i) => { const it = items[i], r = rk(i), text = fill(B.value, it.m, r, it.label, it.date);
        const bcc = [...new Set([...(el.querySelector('#gProv').checked ? bccProvince(it.m, it.email) : []), ...(el.querySelector('#gSelf').checked ? selfBcc : [])])].filter((e) => e.toLowerCase() !== it.email.toLowerCase());
        let cc = el.querySelector('#gGm').checked ? gmCc.filter((e) => e.toLowerCase() !== it.email.toLowerCase()) : [];
        const all = [it.email, ...cc, ...bcc].map((e) => e.toLowerCase());
        let extraBcc = [];
        for (const [ifs, add, kind] of ccRules()) if (ifs.some((e) => all.includes(e))) { if (kind === 'cc') cc = [...cc, ...add]; else extraBcc = [...extraBcc, ...add]; }
        cc = [...new Map(cc.filter((e) => e.toLowerCase() !== it.email.toLowerCase()).map((e) => [e.toLowerCase(), e])).values()];
        const bccAll = [...new Map([...bcc, ...extraBcc].filter((e) => e.toLowerCase() !== it.email.toLowerCase()).map((e) => [e.toLowerCase(), e])).values()];
        return { to: it.email, cc, bcc: bccAll.filter((e) => !cc.some((c) => c.toLowerCase() === e.toLowerCase())), subject: richPlain(fill(S.value, it.m, r, it.label, it.date)), text: richPlain(text), html: greetHtml(text) }; };
      let cur = 0;
      const sample = () => { const m = msg(cur), n = epName(items[cur].m);
        el.querySelector('#sampleTitle').textContent = `Προεπισκόπηση: όπως θα φτάσει στον ${n.first} ${n.last} (${m.to || 'χωρίς email'})`;
        el.querySelector('#sample').innerHTML = `<p class="muted" style="margin-top:0"><b>Από:</b> ${esc(senderFor('general'))} · <b>Προς:</b> ${esc(m.to)}${m.cc.length ? ` · <b>Κοιν.:</b> ${esc(m.cc.join(', '))}` : ''} · <b>Θέμα:</b> ${esc(m.subject)}${m.bcc.length ? ` · <b>Bcc:</b> ${esc(m.bcc.join(', '))}` : ''}</p>${m.html}`;
        import('../core/paper.js').then(({ resolveFileImages }) => resolveFileImages(el.querySelector('#sample'))).catch(() => {}); };
      const logSent = async (i) => { const it = items[i], m = msg(i), nm = epName(it.m);
        await db.save(`Ευχές: ${nm.last} ${nm.first}`, (tx) => tx.insert('greetings_log', { member_id: it.m.id, registry_no: it.m.registry_no ?? null, feast_date: it.date, feast: it.label, name: `${nm.last} ${nm.first}`, email: it.email, subject: m.subject, bcc: [...m.cc, ...m.bcc].join(', '), sent_on: today(), sent_at: new Date().toISOString().slice(0, 19), source: 'app' }));
        el.querySelector(`[data-res="${i}"]`).innerHTML = '<span class="vok">✓ Στάλθηκε και καταχωρίστηκε</span>';
        const cb = el.querySelector(`.gsel[data-i="${i}"]`); if (cb) { cb.dataset.sent = '1'; cb.checked = false; } count(); };
      const outOf = (m) => ({ to: m.to, cc: m.cc.join(', '), bcc: m.bcc.join(', '), subject: m.subject, body: m.text, htmlBody: `<!doctype html><html><body style="margin:0;padding:16px 8px;background:#fff">${m.html}</body></html>` });
      const boxes = () => [...el.querySelectorAll('.gsel:not(:disabled)')];
      const picked = () => boxes().filter((c) => c.checked).map((c) => Number(c.dataset.i));
      function count() { const n = picked().length; el.querySelector('#gN').textContent = n; el.querySelector('#gAll').checked = n > 0 && n === boxes().length;
        el.querySelector('#gU').textContent = boxes().filter((c) => !c.dataset.sent).length; }
      el.querySelectorAll('.gsel').forEach((c) => c.addEventListener('change', count));
      el.querySelector('#gAll').addEventListener('change', (e) => { boxes().forEach((c) => (c.checked = e.target.checked)); count(); });
      count();
      sample(); B.addEventListener('input', sample); el.querySelectorAll('[data-rk], #gGm, #gProv, #gSelf').forEach((s) => s.addEventListener('change', sample));
      bind(el, {
        // επιλογή μόνο όσων ΔΕΝ έχουν λάβει ακόμη ευχές (με email)· όσοι στάλθηκαν ξεεπιλέγονται
        pickUnsent() { boxes().forEach((c) => (c.checked = !c.dataset.sent)); count(); },
        preview(d) { // παράθυρο πάνω από τη σελίδα με το email ακριβώς όπως θα φτάσει
          cur = Number(d.i); sample();
          const ov = Object.assign(document.createElement('div'), { className: 'gprev' });
          ov.innerHTML = `<div class="gprev-box" role="dialog" aria-label="Προεπισκόπηση email"><div class="gprev-bar"><b>${esc(el.querySelector('#sampleTitle').textContent)}</b><button type="button" class="btn small" data-x>✕ Κλείσιμο</button></div>${el.querySelector('#sample').innerHTML}</div>`;
          import('../core/paper.js').then(({ resolveFileImages }) => resolveFileImages(ov)).catch(() => {});
          const close = () => { ov.remove(); document.removeEventListener('keydown', esc_); };
          const esc_ = (e) => { if (e.key === 'Escape') close(); };
          ov.addEventListener('click', (e) => { if (e.target === ov || e.target.closest('[data-x]')) close(); });
          document.addEventListener('keydown', esc_);
          document.body.append(ov);
        },
        async send(d, b) {
          const i = Number(d.i), it = items[i], m = msg(i), res = el.querySelector(`[data-res="${i}"]`);
          const { driveReady } = await import('../core/drive.js');
          if (!driveReady()) { res.innerHTML = '<span class="warn">Για άμεση αποστολή χρειάζεται το Google Client ID (Ρυθμίσεις → Google). Μέχρι τότε: «ή χειροκίνητα στο Gmail».</span>'; return; }
          const { sendNow, confirmSend } = await import('../core/gmail.js');
          const out = outOf(m);
          if (!await confirmSend({ from: senderFor('general'), msg: out })) return;
          res.innerHTML = '⏳ Αποστολή…';
          const was = await sentElsewhere(it.m.id, it.date);
          if (was && !confirmDo(`Ο ${epName(it.m).last} ${epName(it.m).first} έχει ήδη λάβει ευχές (${fmtDate(was)}). Να σταλεί ξανά;`)) { res.innerHTML = `<span class="vok">✓ Έχει ήδη λάβει ευχές ${esc(fmtDate(was))} — δεν στάλθηκε ξανά</span>`; return; }
          try {
            await sendNow(out, [], 'general');
            await logSent(i);
          } catch (e) { res.innerHTML = `<span class="warn">${esc(e.message || e)}</span>`; }
        },
        // Μαζική αποστολή: ένα προσωπικό email ανά επιλεγμένο εορτάζοντα, διαδοχικά, με μία επιβεβαίωση
        async sendAll(d, b) {
          const sel = picked();
          if (!sel.length) { toast('Επιλέξτε τουλάχιστον έναν εορτάζοντα.', 'error'); return; }
          const { driveReady } = await import('../core/drive.js');
          const prog = el.querySelector('#gProg');
          if (!driveReady()) { prog.innerHTML = '<span class="warn">Για αυτόματη αποστολή χρειάζεται το Google Client ID (Ρυθμίσεις → Google).</span>'; return; }
          const { sendNow, confirmSend } = await import('../core/gmail.js');
          cur = sel[0]; sample();
          if (!await confirmSend({ from: senderFor('general'), msg: outOf(msg(sel[0])), note: `Θα σταλούν αυτόματα ${sel.length} email, ένα σε κάθε επιλεγμένο εορτάζοντα με το δικό του όνομα και προσφώνηση: ${sel.map((i) => `${epName(items[i].m).last} ${epName(items[i].m).first}`).join(', ')}. Παραπάνω το πρώτο από αυτά.` })) return;
          b.disabled = true; let ok = 0, skipped = 0; const bad = [];
          for (const [n, i] of sel.entries()) {
            const res = el.querySelector(`[data-res="${i}"]`), nm = epName(items[i].m);
            prog.textContent = `⏳ Αποστολή ${n + 1} από ${sel.length}: ${nm.last} ${nm.first}…`; res.innerHTML = '⏳ Αποστολή…';
            const was = await sentElsewhere(items[i].m.id, items[i].date);
            if (was) { // στάλθηκε ήδη (π.χ. από άλλη συσκευή/παράθυρο που στέλνει ταυτόχρονα) → παράλειψη
              res.innerHTML = `<span class="vok">✓ Έχει ήδη λάβει ευχές ${esc(fmtDate(was))} — παραλείφθηκε</span>`; skipped++;
              const c = el.querySelector(`.gsel[data-i="${i}"]`); if (c) { c.checked = false; c.dataset.sent = '1'; } count(); continue;
            }
            try {
              await sendNow(outOf(msg(i)), [], 'general'); await logSent(i); ok++;
              const c = el.querySelector(`.gsel[data-i="${i}"]`); if (c) c.checked = false;
            } catch (e) {
              res.innerHTML = `<span class="warn">${esc(e.message || e)}</span>`; bad.push(`${nm.last} ${nm.first}`);
              if (/λογαριασμός Google|401|403/.test(String(e.message || e))) break; // λάθος λογαριασμός/δικαιώματα: σταματά αμέσως
            }
            await new Promise((r) => setTimeout(r, 400));
          }
          b.disabled = false; count();
          prog.innerHTML = `<span class="${bad.length ? 'warn' : 'vok'}">✓ Στάλθηκαν ${ok} από ${sel.length}${skipped ? ` · ${skipped} παραλείφθηκαν (είχαν ήδη λάβει ευχές)` : ''}${bad.length ? ` · δεν στάλθηκαν: ${esc(bad.join(', '))}` : ''}</span>`;
          toast(`Στάλθηκαν ${ok} ευχές.`);
        },
        async open(d) { const m = msg(Number(d.i)); await copyHtml(withoutPrivateImages(m.html), 'Εθνική Μεγάλη Στοά της Ελλάδος\n\n' + m.text); window.open(gmailUrl({ to: m.to, cc: m.cc, bcc: m.bcc, subject: m.subject, body: '', kind: 'general' }), '_blank', 'noopener'); toast('Αντιγράφηκε — επικολλήστε το στο Gmail.'); },
        async done(d) { await logSent(Number(d.i)); },
        async saveTpl() { await db.save('Ευχές: πρότυπο κειμένου', (tx) => { tx.setting('greet_subject', S.value); tx.setting('greet_body', B.value); }); toast('Το πρότυπο αποθηκεύτηκε.'); },
        resetTpl() { S.value = SUBJECT_DEFAULT; B.value = BODY_DEFAULT; sample(); },
      });
    },
  };
}

// Ερώτηση πριν από το PDF της Αναφοράς ευχών: με ή χωρίς τη στήλη «Ώρα» → true (απόκρυψη) / false / null (άκυρο)
function askHideTime() {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'card rptask';
    dlg.innerHTML = `<form method="dialog"><h3 style="margin-top:0">Αναφορά σε ΜΔ — PDF</h3><p>Να εμφανίζεται η στήλη <b>«Ώρα»</b> (ώρα αποστολής κάθε email);</p>
<div class="toolbar"><button class="btn primary" value="hide">Χωρίς τη στήλη «Ώρα»</button><button class="btn" value="show">Με τη στήλη «Ώρα»</button><button class="btn" value="cancel">Άκυρο</button></div></form>`;
    document.body.appendChild(dlg);
    dlg.addEventListener('close', () => { resolve(dlg.returnValue === 'hide' ? true : dlg.returnValue === 'show' ? false : null); dlg.remove(); });
    dlg.showModal();
  });
}

function reportPage({ query }) {
  // Μόνο όσοι έλαβαν email ευχών τη συγκεκριμένη ημέρα — ένας ανά μέλος και εορτή (η πρώτη αποστολή)
  const d = query.d && parseIso(query.d) ? query.d : today(), seen = new Set();
  const rows = sortBy(db.all('greetings_log').filter((g) => g.sent_on === d && g.email), 'sent_at', 'name')
    .filter((g) => { const k = `${g.member_id || g.name}|${g.feast_date}`; if (seen.has(k)) return false; seen.add(k); return true; });
  const nat = provincesAll().find((p) => p.kind === 'Εθνική'), gm = nat ? provinceRoles(nat)[0].email : '';
  // Ένας κεντρικός τίτλος: «Ευχές σήμερα, 6 Δεκεμβρίου 2026, για την ονομαστική εορτή του Αγίου Νικολάου, …»
  const feasts = {};
  for (const r of rows) if (r.feast_date) (feasts[r.feast_date] ||= new Set()).add(String(r.feast || '').trim());
  const of = (date) => { const ls = [...feasts[date]].filter(Boolean), f = ls.map((l) => feastOf(l, date)).find(Boolean) || '';
    return f ? f.replace(/^η\s+(μνήμη|εορτή|σύναξη)\s+/i, '') : `των εορταζόντων ${ls.join(', ')}`; };
  const fk = Object.keys(feasts).sort(), n = rows.length, dd = parseIso(d);
  const when = `${d === today() ? 'σήμερα' : 'της'} ${dd.getDate()} ${MONTHS_GEN[dd.getMonth()]} ${dd.getFullYear()}`;
  const title = fk.length ? `Ευχές ${when} για την ονομαστική εορτή ${fk.map(of).join(' και ')}` : `Ευχές ${when}`;
  // Σύντομο κείμενο: η αναλυτική λίστα είναι στο συνημμένο PDF (ο μακρύς σύνδεσμος του Gmail δεν άνοιγε)
  const body = `Σεβασμιώτατε Μεγάλε Διδάσκαλε,\n\nσας υποβάλλω συνημμένα την αναφορά αποστολής ευχών ονομαστικής εορτής εκ μέρους σας: ${title}.\n\nΑπεστάλησαν ${n} email ευχών — αναλυτικά στο συνημμένο PDF.\n\n${gsSignatureText()}`;
  const pdfName = `Anafora_Eyxon_${d}`;
  const tbl = `<table><thead><tr><th>Α/Α</th><th>Ονοματεπώνυμο</th><th>Email</th><th class="c-time">Ώρα</th></tr></thead><tbody>${rows.map((r, i) => `<tr><td>${i + 1}</td><td><b>${esc(r.name)}</b></td><td>${esc(r.email)}</td><td class="c-time">${esc(String(r.sent_at || '').slice(11, 16))}</td></tr>`).join('') || '<tr><td colspan="4">Δεν στάλθηκαν ευχές αυτή την ημέρα.</td></tr>'}</tbody></table>`;
  return {
    title: 'Αναφορά ευχών',
    html: `<div class="noprint"><h1>Αναφορά ευχών</h1><form class="toolbar" id="df"><input type="date" name="d" value="${esc(d)}" style="width:auto"><button class="btn">Προβολή</button><button type="button" class="btn primary" data-act="print">⬇ PDF / Εκτύπωση</button><a class="btn" href="#/namedays">Εορτολόγιο</a></form>
${rows.length ? `<section class="card"><h3 style="margin-top:0">📤 Αποστολή στον Μεγάλο Διδάσκαλο — με συνημμένο PDF της Αναφοράς</h3>${gm ? '' : '<p class="warn">Δεν έχει οριστεί email ΜΔ (εγγραφή «ΕΜΣτΕ» στις Επαρχίες) — συμπληρώστε το «Προς».</p>'}<div class="mailsheet"></div></section>` : ''}</div>
<div class="print-area">${reportPaper(title, `${n} ${n === 1 ? 'μέλος' : 'μέλη'} έλαβαν email ευχών`, tbl)}</div>`,
    mount(el) {
      onSubmit(el.querySelector('#df'), (x) => go('/namedays/report', x));
      if (el.querySelector('.mailsheet')) import('../core/gmail.js').then(({ mailSheet }) => mailSheet(el, { kind: 'general', pdfName,
        getMsg: () => ({ to: gm, cc: '', bcc: '', subject: title, body }),
        getPdf: async () => ({ blob: await (await import('../core/pdf.js')).paperPdf(el.querySelector('.print-area .paper'), { title: pdfName }), name: pdfName + '.pdf' }) }));
      bind(el, { async print() {
      const hide = await askHideTime(); if (hide === null) return;
      el.querySelector('.print-area').classList.toggle('no-time', hide);
      printPaper(`anafora-eyxon-${d}`);
    } }); },
  };
}

const y = () => new Date().getFullYear();
module({
  id: 'namedays',
  routes: {
    '/namedays': listPage, '/namedays/greet': greetPage, '/namedays/report': reportPage,
    ...crud({
      table: 'namedays', base: '/namedays/calendar', title: 'Εορτολόγιο ονομάτων', one: 'Όνομα', name: (x) => x.name,
      intro: () => '<p class="muted">Η αντιστοίχιση γίνεται με το <b>πρώτο όνομα</b> του μέλους (χωρίς τόνους). Οι κινητές εορτές ορίζονται ως ημέρες από το Πάσχα (π.χ. «0» = Πάσχα).</p>',
      fields: [{ k: 'name', label: 'Όνομα (όπως γράφεται στο Μητρώο)', required: true }, { k: 'official', label: 'Επίσημη ονομασία εορτής', placeholder: 'π.χ. Γεώργιος' },
        { k: 'md', label: 'Σταθερή ημερομηνία (ΜΜ-ΗΗ)', placeholder: 'π.χ. 04-23' }, { k: 'easter', label: 'Ή κινητή: ημέρες από το Πάσχα', placeholder: 'π.χ. 0 ή 50' },
        { k: 'rule', label: 'Κανόνας', type: 'select', options: Object.entries(RULES) }, { k: 'feast', label: 'Εορτή / μνήμη (για την αναφορά στις ευχές)', placeholder: 'π.χ. η μνήμη του Οσίου Ιακώβου του εν Ευβοία', full: true }, { k: 'note', label: 'Σημείωση', full: true }],
      sort: (xs) => sortBy(xs, 'name_key'), search: ['name', 'official', 'note', 'feast'],
      columns: [{ label: 'Όνομα', v: (x) => `<b>${esc(x.name)}</b>` }, { label: 'Εορτή', v: (x) => esc(x.official) + (x.feast || FEASTS[`${label(x)}|${x.md}`] ? `<br><small class="muted">${esc(x.feast || FEASTS[`${label(x)}|${x.md}`])}</small>` : '') },
        { label: 'Φέτος', v: (x) => { const d = namedayIn(x, y()); return d ? esc(dayStr(isoDate(d))) : '<span class="muted">χωρίς εορτή</span>'; } },
        { label: 'Κανόνας', v: (x) => (x.easter != null && x.easter !== '' ? `Πάσχα ${Number(x.easter) >= 0 ? '+' : ''}${x.easter}` : esc(x.md)) + (x.rule ? ' · ' + esc(RULES[x.rule]) : '') }],
      validate(d) {
        if (d.md) { const m = /^(\d{2})-(\d{2})$/.exec(d.md), dt = m && new Date(2024, m[1] - 1, m[2]); if (!m || dt.getMonth() !== m[1] - 1) throw new Error('Η ημερομηνία πρέπει να είναι έγκυρη, στη μορφή ΜΜ-ΗΗ (π.χ. 04-23).'); }
        d.easter = /^-?\d+$/.test(d.easter) ? Number(d.easter) : null;
        if (!(d.rule in RULES)) d.rule = '';
        return { ...d, name_key: ndKey(d.name) };
      },
    }),
  },
  banner: () => {
    const t = today(), gs = celebrants(t, addDays(t, 7));
    if (!gs.length) return '';
    const by = {};
    for (const g of gs) { const x = (by[g.date] ||= [0, []]); x[0] += g.members.length; x[1].push(g.label); }
    const nm = (d) => { const k = Math.round((parseIso(d) - parseIso(t)) / 864e5); return k === 0 ? 'Σήμερα' : k === 1 ? 'Αύριο' : k === 2 ? 'Μεθαύριο' : dayStr(d).slice(0, -5); };
    return `<div class="card noprint" style="border-left:5px solid #b18a43">🎉 <b>Εορτάζοντες:</b> ${Object.entries(by).sort().map(([d, [n, ls]]) => `<b>${esc(nm(d))}</b> ${n} ${n === 1 ? 'μέλος' : 'μέλη'} <span class="muted">(${esc(ls.join(', '))})</span>`).join(' · ')} <a class="btn small" href="#/namedays">Εορτολόγιο &amp; ευχές</a></div>`;
  },
  tile: { order: 35, render: () => {
    const t = today(), todays = celebrants(t, t), sent = sentMap(), pending = todays.reduce((s, g) => s + g.members.filter((m) => greetEmail(m) && !sent[`${m.id}|${g.date}`]).length, 0);
    const n7 = celebrants(t, addDays(t, 7)).reduce((s, g) => s + g.members.length, 0);
    return `<div class="dtile gold"><h3><a href="#/namedays">🎉 Εορτολόγιο</a></h3><div class="big">${todays.reduce((s, g) => s + g.members.length, 0)} εορτάζουν σήμερα</div><div class="muted">${n7} τις επόμενες 7 ημέρες</div>${pending ? `<div class="warn">${pending} χωρίς ευχές σήμερα</div>` : ''}
<div class="acts"><a class="btn primary" href="#/namedays?frm=${t}&to=${addDays(t, 7)}">Εορτάζοντες & ευχές</a><a class="btn" href="#/namedays/report">Αναφορά ΜΔ</a></div></div>`;
  } },
});

