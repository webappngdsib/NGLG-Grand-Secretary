// Έξυπνα πρότυπα επιστολών: πεδία σε άγκιστρα ({Στοά}, {Αρ. Στοάς}, {ημέρα}, {ημερομηνία}, {Μέγας Διδάσκαλος}, {Εκπρόσωπος})
// συμπληρώνονται από τη βάση — Στοά από τις Συμβολικές Στοές, ημέρα/ημερομηνία από την Επίσκεψη (ή όποια δοθεί).
import { lodgeOfficer } from '../core/officers.js';
import { db } from '../core/store.js';
import { parseIso, DAYS } from '../core/util.js';
import { lodgeByNumber } from './lodges.js';
import { provinceByShort, provinceRoles } from './provinces.js';
import { identify } from '../core/people.js';
import { titledName } from '../core/pickers.js';

export const MONTHS_GEN = ['Ιανουαρίου', 'Φεβρουαρίου', 'Μαρτίου', 'Απριλίου', 'Μαΐου', 'Ιουνίου', 'Ιουλίου', 'Αυγούστου', 'Σεπτεμβρίου', 'Οκτωβρίου', 'Νοεμβρίου', 'Δεκεμβρίου'];
// «το Σάββατο» / «την Τρίτη»
export const dayWithArticle = (iso) => { const d = parseIso(iso); if (!d) return ''; const day = DAYS[d.getDay()]; return `${day === 'Σάββατο' ? 'το' : 'την'} ${day}`; };
// «16 Οκτωβρίου 2027»
export const dateWords = (iso) => { const d = parseIso(iso); return d ? `${d.getDate()} ${MONTHS_GEN[d.getMonth()]} ${d.getFullYear()}` : ''; };
export const gmName = () => String(db.setting('grand_master_name') || 'Σεβτ. Αδ. Ιωάννης Μπενετάτος').replace(/^.*?Αδ\.\s*/, '').trim();

export const PLACEHOLDERS = [
  ['Στοά', 'όνομα της Στοάς', (c) => c.lodge],
  ['Αρ. Στοάς', 'αριθμός της Στοάς', (c) => c.lodge_number],
  ['ημέρα', 'ημέρα με άρθρο, π.χ. «το Σάββατο», «την Τρίτη»', (c) => dayWithArticle(c.date)],
  ['ημερομηνία', 'π.χ. «16 Οκτωβρίου 2027»', (c) => dateWords(c.date)],
  ['Μέγας Διδάσκαλος', 'όνομα του Μεγάλου Διδασκάλου (Ρυθμίσεις)', () => gmName()],
  ['Εκπρόσωπος', 'ο Εκπρόσωπος της Επίσκεψης με τίτλο και αξίωμα, π.χ. «Πανσεβάσμιος Αδ. Αθανάσιος Νικολαΐδης, Βοηθός Μέγας Διδάσκαλος»', (c) => c.rep],
];
// Ο Εκπρόσωπος (κείμενο, email) — ορίζεται από τις Επισκέψεις, που γνωρίζουν τίτλους και αξιώματα
let repInfo = () => null;
export const setRepInfo = (fn) => { repInfo = fn; };
const RE = /\{([^{}\n]{1,30})\}/g;
const FN = new Map(PLACEHOLDERS.map(([k, , f]) => [k.toLowerCase(), f]));
export const hasPlaceholders = (s) => [...String(s || '').matchAll(RE)].some((m) => FN.has(m[1].trim().toLowerCase()));
// Ό,τι δεν είναι γνωστό μένει ως {πεδίο}, ώστε να φαίνεται τι λείπει
// Το {ημέρα} φέρει ήδη άρθρο: «την {ημέρα}» / «το {ημέρα}» δεν γίνεται «την την Τρίτη»
const DAY_ART = /(?<!\p{L})(?:[Ττ]ην|[Ττ]η|[Ττ]ο)\s+(\{\s*ημέρα\s*\})/gu;
// Επίσημη επίσκεψη από τον Αναπληρωτή ή τον Βοηθό Μέγα Διδάσκαλο: το κείμενο του ΜΔ, με τον ίδιο στη θέση του ΜΔ
// («… θα παραστεί επισήμως ο Αναπληρωτής Μέγας Διδάσκαλος της Εθνικής Μεγάλης Στοάς της Ελλάδος, Πανσεβάσμιος Αδ. …»)
// (με το πεδίο {Μέγας Διδάσκαλος} ή με το όνομα γραμμένο στο πρότυπο)
const GM_PHRASE = /ο Μέγας Διδάσκαλος της Εθνικής Μεγάλης Στοάς της Ελλάδος,\s*Σεβασμιώτατος Αδ\.\s*(?:\{\s*Μέγας Διδάσκαλος\s*\}|[^.\n{}]+)/g;
const OFFICIAL_SUBJ = { 'Αναπληρωτής Μέγας Διδάσκαλος': 'Αναπληρωτή ΜΔ', 'Βοηθός Μέγας Διδάσκαλος': 'Βοηθού ΜΔ' };
export const asOfficialVisitor = (s, ctx = {}) => (!OFFICIAL_SUBJ[ctx.official] || !ctx.officialWho ? String(s || '')
  : String(s || '').replace(GM_PHRASE, `ο ${ctx.official} της Εθνικής Μεγάλης Στοάς της Ελλάδος, ${ctx.officialWho}`).replace(/Επίσημη Επίσκεψη ΜΔ/g, `Επίσημη Επίσκεψη ${OFFICIAL_SUBJ[ctx.official]}`));
export const fillPlaceholders = (s, ctx = {}) => asOfficialVisitor(s, ctx).replace(DAY_ART, '$1').replace(RE, (all, k) => { const f = FN.get(k.trim().toLowerCase()); const v = f ? f(ctx) : ''; return v ? String(v) : all; });
export const missingPlaceholders = (s) => [...new Set([...String(s || '').matchAll(RE)].map((m) => m[1].trim()).filter((k) => FN.has(k.toLowerCase())))];

// Στοιχεία από Επίσκεψη ή από Στοά + ημερομηνία
// (Στοά + ημερομηνία: αν υπάρχει Επίσκεψη εκείνη την ημέρα, λαμβάνεται και ο Εκπρόσωπός της)
export function fillContext({ visit, lodge_number, date } = {}) {
  if (!visit && lodge_number && date) visit = db.all('visits').find((v) => String(v.lodge_number) === String(lodge_number) && v.visit_date === date) || null;
  const no = visit ? visit.lodge_number : lodge_number, l = no ? lodgeByNumber(no) : null, r = visit && visit.rep_id ? repInfo(visit.rep_id) : null;
  return { lodge: (visit && visit.lodge) || (l && l.name) || '', lodge_number: no ? String(no) : '', date: (visit && visit.visit_date) || date || '',
    province: (visit && visit.province) || (l && l.provincial) || '', lodgeRec: l, rep: r ? r.text : '', repEmail: r ? r.email : '', visit_id: visit ? visit.id : null,
    official: r ? r.official || '' : '', officialWho: r ? r.who || '' : '' };
}
// Γραμματέας με τον τίτλο του, όταν ταυτοποιείται στο Μητρώο (π.χ. «Αδ. Νικόλαος Παπαδόπουλος»)
const secretaryName = (s) => { if (/Αδ\./.test(s)) return s; const id = identify({ full_name: s }), m = id && db.get('member_registry', id); return m ? titledName(m) : s; };
// Κείμενο email Επίσκεψης: «Κοιν.: …» ακριβώς κάτω από την προσφώνηση («Αγαπητέ Αδ. Γραμματεύ,»)· χωρίς προσφώνηση, στην αρχή
export function withCcUnderGreeting(body, ccName) {
  const cc = String(ccName || '').trim().split(/\n+/).filter(Boolean).join(', '), b = String(body || '');
  if (!cc || b.includes(`Κοιν.: ${cc}`)) return b;
  const m = /^([ \t]*[^\n]{1,80},)[ \t]*\n/.exec(b);
  return m ? `${m[1]}\nΚοιν.: ${cc}\n${b.slice(m[0].length)}` : `Κοιν.: ${cc}\n\n${b}`;
}
// Η Επαρχιακή (ή Περιφερειακή) Μεγάλη Γραμματεία της Στοάς: όνομα για το «Κοιν.» (π.χ. «Επαρχιακή Μεγάλη Γραμματεία Ιονίων Νήσων») και email
export function provSecretariat(c) {
  const p = provinceByShort(c.province || ''); if (!p) return null;
  const gs = provinceRoles(p)[1], kind = /^Περιφερειακ/.test(p.kind || p.full_title || '') ? 'Περιφερειακή' : 'Επαρχιακή';
  const region = String(p.full_title || '').replace(/^\S+\s+Μεγάλη\s+Στοά\s*/, '').trim() || p.short;
  return { name: `${kind} Μεγάλη Γραμματεία ${region}`, email: (gs && gs.email) || p.email || '' };
}
// Επιστολή Επίσκεψης (ΜΔ, ΑνΜΔ, ΒθΜΔ ή Εκπρόσωπος): Προς η Στοά (ο Γραμματέας της)· Κοιν. η Επαρχιακή Μεγάλη Γραμματεία της Στοάς·
// στο email ενημερώνονται επίσης ο Εκπρόσωπος και ο ΜΔ. Στοά χωρίς email: Προς την Επαρχιακή Μ. Γραμματεία (να τη διαβιβάσει).
export function visitRecipients(c) {
  const l = lodgeRecipients(c), ps = provSecretariat(c), gm = String(db.setting('gm_email') || '').trim();
  const cc = [...new Set([ps && ps.email, c.repEmail, gm].map((e) => String(e || '').trim()).filter((e) => e && e !== l.lodgeMail))];
  const to = l.lodgeMail || cc.shift() || '';
  return { lodgeMail: l.lodgeMail, to, toName: l.toName, cc: cc.filter((e) => e !== to).join(', '), ccName: ps ? ps.name : '', provMail: ps ? ps.email : '' };
}
// Γραμματέας της Στοάς (Προς)· Επαρχιακός Μέγας Γραμματέας και ΜΔ (Κοιν.)
export function lodgeRecipients(c) {
  const l = c.lodgeRec, p = provinceByShort(c.province || ''), gs = p ? provinceRoles(p)[1] : null;
  const so = l ? lodgeOfficer(l, 'secretary') : null; // Γραμματέας από το Μητρώο Μελών
  const lodgeMail = l ? (String(l.secretary_email || '').trim() || String(l.email || '').trim()) : '';
  return { lodgeMail, to: lodgeMail, toName: `τον Γραμματέα της Στοάς «${c.lodge}»${c.lodge_number ? ` υπ’ αριθ. ${c.lodge_number}` : ''}${so && so.name ? `, ${so.member ? titledName(so.member) : secretaryName(so.name)}` : ''}`,
    cc: [gs ? gs.email : '', String(db.setting('gm_email') || '').trim()].filter(Boolean).join(', ') };
}

// Το πρότυπο της Επίσημης Επίσκεψης του Μεγάλου Διδασκάλου (μία πηγή: Επιστολές και Επισκέψεις)
export const GM_VISIT = {
  key: 'gm-visit', name: 'Επίσημη επίσκεψη του Μεγάλου Διδασκάλου', category: 'ΕΠΙΣΚΕΨΗ', closing: 'Με αφοσίωση και εκτίμηση,',
  subject: 'Επίσημη Επίσκεψη ΜΔ εις την Στοάν «{Στοά}» υπ’ αριθμ. {Αρ. Στοάς} {ημέρα}, {ημερομηνία}',
  body: 'Αγαπητέ Αδ. Γραμματεύ,\n\n'
    + 'Κατ’ εντολήν του Μεγάλου Διδασκάλου, σας γνωρίζουμε ότι κατά τις προσεχείς εργασίες της Στοάς «{Στοά}» υπ’ αρ. {Αρ. Στοάς}, {ημέρα}, {ημερομηνία}, και ώρα συμφώνως με την πρόσκλησή σας, θα παραστεί επισήμως ο Μέγας Διδάσκαλος της Εθνικής Μεγάλης Στοάς της Ελλάδος, Σεβασμιώτατος Αδ. {Μέγας Διδάσκαλος}.\n\n'
    + 'Η επίσκεψη πραγματοποιείται σύμφωνα με τον Κανόνα 122 του Συντάγματος της ΕΜΣτΕ, ο οποίος προβλέπει την επίσημη επίσκεψη Στοών από τον Μέγα Διδάσκαλο και καθορίζει τις σχετικές εξουσίες του κατά την παρουσία του στις εργασίες της Στοάς. Παρακαλείσθε όπως ενημερώσετε σχετικώς τον Σεβάσμιο Διδάσκαλο, τον Τελετάρχη και τους αρμοδίους Αξιωματικούς της Στοάς, προς την προσήκουσα προετοιμασία της επισήμου επισκέψεως.\n\n'
    + 'Υπενθυμίζεται ότι, σύμφωνα με τον Κανόνα 144 του Συντάγματος, στα Πρακτικά της Συνεδρίας καταχωρίζονται τα ονόματα όλων των επισκεπτών, μετά των Τεκτονικών αξιωμάτων τους, καθώς και τα πεπραγμένα των εργασιών της Στοάς. Ως εκ τούτου, παρακαλείσθε όπως η επίσημη παρουσία του Μεγάλου Διδασκάλου, καθώς και των τυχόν συνοδευόντων Μεγάλων Αξιωματικών, καταχωρισθεί προσηκόντως στα Πρακτικά της Συνεδρίας.\n\n'
    + 'Παρακαλούμε για την επιβεβαίωση λήψεως της παρούσης.\n\n'
    + 'Κατ’ εντολήν του Μεγάλου Διδασκάλου,',
};
// Το πρότυπο της Εκπροσώπησης του Μεγάλου Διδασκάλου (Επίσκεψη με Εκπρόσωπο άλλον από τον ΜΔ)
export const REP_VISIT = {
  key: 'rep-visit', name: 'Εκπροσώπηση του Μεγάλου Διδασκάλου', category: 'ΕΠΙΣΚΕΨΗ', closing: 'Με αφοσίωση και εκτίμηση,',
  subject: 'Εκπροσώπηση ΜΔ εις την Στοάν «{Στοά}» υπ’ αριθμ. {Αρ. Στοάς} {ημέρα}, {ημερομηνία}',
  body: 'Αγαπητέ Αδ. Γραμματεύ,\n\n'
    + 'Κατ’ εντολήν του Μεγάλου Διδασκάλου, σας γνωρίζουμε ότι κατά τις προσεχείς εργασίες της Στοάς {Στοά} υπ’ αρ. {Αρ. Στοάς}, {ημέρα}, {ημερομηνία}, και ώρα συμφώνως με την πρόσκλησή σας, θα παραστεί επισήμως ο εκπρόσωπος του Μεγάλου Διδασκάλου της Εθνικής Μεγάλης Στοάς της Ελλάδος, {Εκπρόσωπος}.\n\n'
    + 'Παρακαλείσθε\n'
    + '- όπως ενημερώσετε σχετικώς τον Σεβάσμιο Διδάσκαλο, τον Τελετάρχη και τους αρμοδίους Αξιωματικούς της Στοάς.\n'
    + '- όπως η επίσημη παρουσία του εκπροσώπου του Μεγάλου Διδασκάλου, καθώς και των τυχόν συνοδευόντων Μεγάλων Αξιωματικών, καταχωρισθεί προσηκόντως στα Πρακτικά της Συνεδρίας.\n\n'
    + 'Η εκπροσώπηση πραγματοποιείται σύμφωνα με τον Κανόνα 123 του Συντάγματος της ΕΜΣτΕ, κατά τον οποίο ο Μέγας Διδάσκαλος δύναται να αποστείλει εν ενεργεία ή πρώην Μέγα Αξιωματικό, προκειμένου να επισκεφθεί οποιαδήποτε Στοά επ’ ονόματί του. Σύμφωνα με τον ίδιο Κανόνα, ο ούτω επισκεπτόμενος Μέγας Αξιωματικός καταλαμβάνει θέση αμέσως δεξιά του προεδρεύοντος Αδελφού.\n\n'
    + 'Περαιτέρω, σύμφωνα με τον Κανόνα 144 του Συντάγματος, παρακαλείσθε όπως η παρουσία του εκπροσώπου του Μεγάλου Διδασκάλου καταχωρισθεί προσηκόντως στα Πρακτικά της Συνεδρίας, με αναφορά στο ονοματεπώνυμο, το Τεκτονικό αξίωμα και την ιδιότητά του ως επισήμου εκπροσώπου του Μεγάλου Διδασκάλου. Ο ίδιος Κανόνας επιβάλλει την καταχώριση των επισκεπτών, των Τεκτονικών αξιωμάτων τους και των πεπραγμένων των εργασιών της Στοάς.\n\n'
    + 'Παρακαλούμε για την επιβεβαίωση λήψεως της παρούσης.',
};
export const repVisitTemplate = () => db.all('letter_templates').find((t) => t.key === REP_VISIT.key && t.active) || REP_VISIT;
db.migrate('template-rep-visit-2026-10', (tx) => {
  const row = { key: REP_VISIT.key, name: REP_VISIT.name, subject: REP_VISIT.subject, body: REP_VISIT.body, closing: REP_VISIT.closing, category: REP_VISIT.category, active: 1 };
  const ex = tx.all('letter_templates').find((t) => t.key === REP_VISIT.key || /^Εκπροσώπηση του Μεγάλου Διδασκάλου|^Επίσκεψη ΜΔ με εκπρόσωπο/i.test(t.name || ''));
  if (ex) tx.update('letter_templates', ex.id, row); else tx.insert('letter_templates', row);
});
// Οι γραμμές με παύλα («Παρακαλείσθε / - όπως …») των προτύπων Επίσκεψης τελειώνουν με τελεία
export const bulletPeriods = (b) => String(b || '').replace(/^([ \t]*-[^\n]*?[^.;:,·\s])[ \t]*$/gm, '$1.');
db.migrate('visit-templates-bullet-period-2026-12', (tx) => {
  for (const t of tx.all('letter_templates')) {
    if (t.key !== GM_VISIT.key && t.key !== REP_VISIT.key) continue;
    const b = bulletPeriods(t.body);
    if (b !== t.body) tx.update('letter_templates', t.id, { body: b });
  }
});
export const gmVisitTemplate = () => db.all('letter_templates').find((t) => t.key === GM_VISIT.key && t.active) || GM_VISIT;

db.migrate('template-gm-visit-smart-2026-10', (tx) => {
  const row = { key: GM_VISIT.key, name: GM_VISIT.name, subject: GM_VISIT.subject, body: GM_VISIT.body, closing: GM_VISIT.closing, category: GM_VISIT.category, active: 1 };
  const ex = tx.all('letter_templates').find((t) => t.key === GM_VISIT.key || /^Επίσημη επίσκεψη του Μεγάλου Διδασκάλου/i.test(t.name || ''));
  if (ex) tx.update('letter_templates', ex.id, row); else tx.insert('letter_templates', row);
});
