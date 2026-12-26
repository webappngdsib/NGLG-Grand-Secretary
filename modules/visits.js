// Επισκέψεις Στοών & Εκπρόσωποι ΜΔ — ημερολόγιο Εγκαταστάσεων, εκπρόσωποι και βαθμοί, ενημέρωση εκπροσώπου
// (με πρόσκληση ημερολογίου .ics) και Επαρχίας, αναφορά προγράμματος, εισαγωγή από «Επιστολές Γραμματείας».
// Τα email ανοίγουν έτοιμα στο Gmail από τον λογαριασμό «Γενικά εξερχόμενα» (info@).
import { db } from '../core/store.js';
import { module, onSubmit, go, flash, bind, confirmDo, table, notice, toast } from '../core/app.js';
import { crud } from '../core/crud.js';
import { esc, fold, today, fmtDate, dayStr, parseIso, sortBy, download, EMAIL_RE, splitEmails, grUpper, DAYS, isoDate, parsePasted, readXlsx, outgoingProtocolBtn, addDays } from '../core/util.js';
import { senderBanner, copyText, withLetterCc } from '../core/mail.js';
import { bccWithout } from '../core/gmail.js';
import { reportPaper, printPaper, letterhead, letterPaper, IMG, GS_CLOSING, GS_NAME, GS_TITLE, gsSignatureText } from '../core/paper.js';
import { attachPicker, contactItems, memberItems, noContact, memberTitle } from '../core/pickers.js';
import { provincialChoices, provinceByShort, provinceRoles } from './provinces.js';
import { lodgesAll, lodgeNoKey, lodgeByNumber, cleanLodgeName } from './lodges.js';
import { DEC_MAP, precedenceOf } from './decree-catalog.js';
import { contactOf, person, canonicalId, identify, isDeceased } from '../core/people.js';
import { fillContext, fillPlaceholders, lodgeRecipients, visitRecipients as visitRcpt, gmVisitTemplate, repVisitTemplate, gmName, GM_VISIT, REP_VISIT, setRepInfo, withCcUnderGreeting } from './letter-fill.js';
import { epeteiridaOf, honorificLevel, epeteiridaAll } from './epeteirida-table.js';
import { insertMember } from './members.js';
import { parseRank, matchName, isCurrentRecord, hasActiveList, importEpeteiridaAny, hasEpeteirida } from './epeteirida-import.js';

const MONTHS = ['Ιανουάριος', 'Φεβρουάριος', 'Μάρτιος', 'Απρίλιος', 'Μάιος', 'Ιούνιος', 'Ιούλιος', 'Αύγουστος', 'Σεπτέμβριος', 'Οκτώβριος', 'Νοέμβριος', 'Δεκέμβριος'];
// Ροή των Επισκέψεων ΜΔ: ① Πρόγραμμα → ② Δηλώσεις → ③ Αποφάσεις Μ.Δ. → ④ Ενημερώσεις → ⑤ Αναφορά (μπάρα στην κορυφή κάθε βήματος)
export const VISIT_STEPS = [['#/visits', 'Πρόγραμμα Εγκαταστάσεων'], ['#/declarations', 'Δηλώσεις Διάθεσης'], ['#/visits/decisions', 'Αποφάσεις Μ.Δ.'], ['#/visits/publish', 'Ενημερώσεις'], ['#/visits/report', 'Αναφορά']];
export const visitsFlow = (n) => `<nav class="vflow noprint" aria-label="Ροή Επισκέψεων ΜΔ">${VISIT_STEPS.map(([h, l], i) => `<a href="${h}" class="${i + 1 === n ? 'on' : ''}"${i + 1 === n ? ' aria-current="step"' : ''}><b>${'①②③④⑤'[i]}</b> ${l}</a>`).join('<span class="sep" aria-hidden="true">›</span>')}</nav>`;
// Είδος Εργασίας κάθε επίσκεψης (προεπιλογή: Εγκατάσταση Σεβασμίου)
export const VISIT_KINDS = ['ΕΓΚΑΤΑΣΤΑΣΗ ΣΕΒ', 'ΑΡΧΑΙΡΕΣΙΕΣ', 'ΟΜΙΛΙΑ', 'ΑΛΛΟ'];
export const kindOf = (v) => (VISIT_KINDS.includes(v && v.kind) ? v.kind : VISIT_KINDS[0]);
const kindSelect = (v, cls = 'vkindsel') => `<select class="${cls}" data-id="${v.id || ''}" name="kind" aria-label="ΕΙΔΟΣ ΕΡΓΑΣΙΑΣ">${VISIT_KINDS.map((k) => `<option${k === kindOf(v) ? ' selected' : ''}>${k}</option>`).join('')}</select>`;
db.migrate('visits-kind-default-2026-10', (tx) => { for (const v of tx.all('visits')) if (!VISIT_KINDS.includes(v.kind)) tx.update('visits', v.id, { kind: VISIT_KINDS[0] }); });
export const REP_RANKS = ['Σεβάσμιος Αδ.', 'Λίαν Σεβάσμιος Αδ.', 'Πανσεβάσμιος Αδ.', 'Σεβασμιώτατος Αδ.'];
const REP_DEFAULT_RANKS = { 'Μέγας Διδάσκαλος': 3, 'Αναπληρωτής Μέγας Διδάσκαλος': 2, 'Βοηθός Μέγας Διδάσκαλος': 2, 'Επαρχιακός Μέγας Διδάσκαλος': 2, 'Περιφερειακός Μέγας Διδάσκαλος': 2,
  'Πρώτος Μέγας Επόπτης': 2, 'Δεύτερος Μέγας Επόπτης': 2, 'Μέγας Καγκελάριος': 1, 'Αναπληρωτής Μέγας Καγκελάριος': 1, 'Μέγας Γραμματέας': 1, 'Αναπληρωτής Μέγας Γραμματέας': 1, 'Μέγας Ευχέτης': 1,
  'Μέγας Τελετάρχης': 1, 'Μέγας Επόπτης Έργων': 1, 'Μέγας Ξιφοφόρος': 1, 'Μέγας Επιθεωρητής': 1, 'Πρόεδρος Συμβουλίου Μεγάλης Φιλανθρωπίας': 1, 'Πρόεδρος Μεγάλης Φιλανθρωπίας': 1 };
const PUB_SUBJECT = 'Ενημέρωση Εκπροσώπησης ΜΔ στις Εγκαταστάσεις Σεβασμίων Σ. Στοών της Επαρχίας σας';
db.defaultSettings({ visit_bcc: '', gm_email: '', visits_signer_name: GS_NAME, visits_signer_title: GS_TITLE, visits_rankmap: '{}' });

// Εφάπαξ: Πίνακας Εγκαταστάσεων Σεβασμίων 2026–2027 (seed/installations-2026-2027.json)· ό,τι υπάρχει ήδη (ίδια Στοά, ίδια ημερομηνία) δεν διπλασιάζεται.
db.migrate('installations-2026-2027', async (tx) => {
  const xs = await (await fetch(new URL('../seed/installations-2026-2027.json', import.meta.url))).json();
  const have = new Set(tx.all('visits').map((v) => `${lodgeNoKey(v.lodge_number)}|${v.visit_date}`));
  for (const x of xs) {
    if (have.has(`${lodgeNoKey(x.number)}|${x.date}`)) continue;
    const reg = tx.find('lodges', (l) => lodgeNoKey(l.number) === lodgeNoKey(x.number));
    tx.insert('visits', { visit_date: x.date, lodge: reg ? reg.name : x.lodge, lodge_number: x.number, location: x.location || (reg || {}).meeting_place || '', province: (reg || {}).provincial || '', rep_id: null, notes: x.notes || '' });
  }
});

// Διόρθωση: η Εγκατάσταση της 69 Αντιπλοίαρχος Βλαχάκος είναι 04/01/2027 (όχι 2026)
db.migrate('installation-69-2027', (tx) => {
  const is69 = (v) => lodgeNoKey(v.lodge_number) === '69';
  const ok = tx.all('visits').some((v) => is69(v) && v.visit_date === '2027-01-04');
  for (const v of tx.all('visits').filter((v) => is69(v) && v.visit_date === '2026-01-04')) {
    if (ok) tx.remove('visits', v.id); // υπάρχει ήδη η σωστή
    else tx.update('visits', v.id, { visit_date: '2027-01-04', notes: String(v.notes || '').replace(/\s*·?\s*Η ημερομηνία δόθηκε ως 04\/01\/26\.?/, '').trim() });
  }
});

// Εφάπαξ: ο Μέγας Διδάσκαλος στους εκπροσώπους (για να ορίζεται και ο ίδιος σε μια Εγκατάσταση)
// Ο αποθηκευμένος βαθμός κάθε εκπροσώπου ευθυγραμμίζεται με την Προσφώνηση της Επετηρίδας (εμφανίζεται και στη λίστα Εκπροσώπων)
db.migrate('reps-rank-from-epeteirida-2026-10', (tx) => {
  for (const r of tx.all('reps')) { const k = repRank(r); if (k && k !== r.rep_rank && r.member_id && epeteiridaOf(r.member_id).length) tx.update('reps', r.id, { rep_rank: k }); }
});
db.migrate('reps-grand-master-2026-10', (tx) => {
  if (tx.all('reps').some((r) => baseOffices(r).includes('Μέγας Διδάσκαλος') && !isPast(r))) return;
  const full = String(tx.setting('grand_master_name') || 'Σεβτ. Αδ. Ιωάννης Μπενετάτος').replace(/^.*?Αδ\.\s*/, '').trim().split(/\s+/);
  tx.insert('reps', { name: full.slice(0, -1).join(' '), surname: full.at(-1) || '', rep_rank: 'Σεβασμιώτατος Αδ.', office: 'Μέγας Διδάσκαλος', year: '', email: '', mobile: '', member_id: null, notes: '', ext_id: '' });
});

// Ενιαίο Μητρώο: κάθε Εκπρόσωπος είναι μέλος του Μητρώου (δημιουργείται αν λείπει)· όνομα, email και κινητό
// διαβάζονται μόνο από το Μητρώο — στον Εκπρόσωπο μένουν το αξίωμα, το έτος και οι σημειώσεις.
export function repsIntoRegistry(tx) {
  let n = 0;
  for (const r of tx.all('reps')) {
    if (!r.surname || /ουδεισ/.test(fold(`${r.surname} ${r.name}`))) continue;
    let mid = (r.member_id && canonicalId(r.member_id, tx)) || identify({ surname: r.surname, first_name: r.name, email: r.email, mobile: r.mobile }, tx);
    if (!mid) { // νέο πρόσωπο μόνο αν δεν υπάρχει συνώνυμο μέλος (αλλιώς η επιλογή μένει στον χρήστη)
      const nk = (s) => fold(s).replace(/[^a-zα-ω]/g, ''), same = tx.all('member_registry').some((m) => nk(m.surname) === nk(r.surname) && nk(m.first_name).slice(0, 4) === nk(r.name).slice(0, 4));
      if (same) continue;
      mid = insertMember(tx, { surname: r.surname, first_name: r.name, email: r.email || '', mobile: r.mobile || '', active: 1 });
    }
    const m = tx.get('member_registry', mid);
    if (!m) continue;
    const ems = splitEmails([m.email, m.other_emails].join(' ')).map((e) => e.toLowerCase()), mob = (x) => String(x || '').replace(/\D/g, '').slice(-10);
    const upd = {};
    if (r.email && !ems.includes(String(r.email).toLowerCase())) { if (!m.email) upd.email = r.email; else upd.other_emails = [m.other_emails, r.email].filter(Boolean).join('; '); }
    if (r.mobile && ![m.mobile, ...String(m.other_mobiles || '').split(/[;,]/)].some((x) => mob(x) && mob(x) === mob(r.mobile))) { if (!m.mobile) upd.mobile = r.mobile; else upd.other_mobiles = [m.other_mobiles, r.mobile].filter(Boolean).join('; '); }
    if (Object.keys(upd).length) tx.update('member_registry', mid, upd);
    const want = { member_id: mid, name: m.first_name || r.name, surname: m.surname || r.surname, email: '', mobile: '' };
    if (Object.entries(want).some(([k, v]) => (r[k] ?? '') !== v)) { tx.update('reps', r.id, want); n++; }
  }
  return n;
}
db.migrate('reps-into-registry-2026-10', (tx) => { repsIntoRegistry(tx); });
// Τα ονόματα των Εκπροσώπων ακολουθούν πάντα το Μητρώο
let repSyncFirst = true;
db.on((ev) => {
  const go_ = () => setTimeout(async () => {
    await db.idle();
    const loose = db.all('reps').some((r) => r.surname && !/ουδεισ/.test(fold(`${r.surname} ${r.name}`)) && (!r.member_id || r.email || r.mobile));
    if (loose) await db.save('Εκπρόσωποι: σύνδεση με το Μητρώο', (tx) => { repsIntoRegistry(tx); }).catch((e) => console.warn(e));
    const diff = db.all('reps').filter((r) => r.member_id).map((r) => [r, db.get('member_registry', canonicalId(r.member_id))]).filter(([r, m]) => m && (r.name !== m.first_name || r.surname !== m.surname || r.member_id !== m.id));
    if (diff.length) await db.save('Εκπρόσωποι: ονόματα από το Μητρώο', (tx) => { for (const [r, m] of diff) tx.update('reps', r.id, { member_id: m.id, name: m.first_name, surname: m.surname }); }).catch((e) => console.warn(e));
  }, 900);
  if (ev.type === 'refresh' && repSyncFirst && db.backend) { repSyncFirst = false; go_(); }
  if (ev.type === 'saved' && !/^Εκπρόσωποι: (ονόματα|σύνδεση)/.test(ev.message || '') && (ev.tables || []).some((t) => ['member_registry', 'reps'].includes(t))) go_();
});

// ---------------------------------------------------------------- δεδομένα
// Εκπροσωπήσεις του ΜΔ ενός μέλους του Μητρώου (από τις Επισκέψεις — καμία χωριστή καταγραφή)
export function memberVisits(mid) {
  const id = canonicalId(mid), rs = new Set(db.all('reps').filter((r) => r.member_id && canonicalId(r.member_id) === id).map((r) => r.id));
  return rs.size ? visitsAll().filter((v) => rs.has(Number(v.rep_id))) : [];
}
export const repsAll = () => sortBy(db.all('reps'), (r) => fold(r.surname), (r) => fold(r.name));
export const visitsAll = () => sortBy(db.all('visits'), 'visit_date', (v) => Number(v.lodge_number) || 0);
const repMap = () => Object.fromEntries(db.all('reps').map((r) => [r.id, r]));
const signature = () => gsSignatureText();
const rankmap = () => { try { return JSON.parse(db.setting('visits_rankmap') || '{}'); } catch { return {}; } };
const baseOffices = (r) => String(r.office || '').split(' · ').map((o) => o.replace(/\s*\(\d{4}\)\s*$/, '').replace(/^Πρώην\s+/, '').trim()).filter(Boolean);
// Βαθμός από αξιώματα (π.χ. «Πρώην Δεύτερος Μέγας Επόπτης · Μέγας Γραμματεύς») → 0..3 (−1 χωρίς αξίωμα)
export function officesLevel(office, rm = rankmap()) {
  const os = baseOffices({ office });
  return os.length ? Math.max(...os.map((o) => rm[o] ?? REP_DEFAULT_RANKS[o] ?? HON_IDX[(DEC_MAP[o] || {}).hon_short] ?? EXTRA_RANKS[o] ?? 0)) : -1;
}
// Βαθμός του ίδιου του εκπροσώπου (χωρίς το Μητρώο): ό,τι δόθηκε ρητά, αλλιώς από τα αξιώματά του
export function repOwnLevel(r, rm = rankmap()) {
  if (!r) return -1;
  return Math.max(REP_RANKS.indexOf(r.rep_rank), officesLevel(r.office || '', rm));
}
// Βαθμός (τίτλος) εκπροσώπου — ΜΙΑ πηγή με το Μητρώο: η Προσφώνηση του μέλους (core/pickers memberTitle → namedays titleOf:
// η ΑΝΩΤΕΡΗ από Επετηρίδα, Διατάγματα, αξιώματα) και, αν είναι ανώτερα, τα αξιώματα του εκπροσώπου
export function repRank(r, rm = rankmap()) {
  if (!r) return '';
  const mid = r.member_id || (r.surname && r.id ? identify({ surname: r.surname, first_name: r.name }) : null), m = mid ? db.get('member_registry', canonicalId(mid)) || db.get('member_registry', mid) : null;
  const mine = m ? honorificLevel(memberTitle(m)) ?? -1 : -1;
  const own = m ? officesLevel(r.office || '', rm) : repOwnLevel(r, rm); // με μέλος: η ρητή τιμή του εκπροσώπου δεν υπερισχύει του Μητρώου
  const k = Math.max(mine, own);
  return k >= 0 ? REP_RANKS[k] : '';
}
const HON_IDX = { 'Σεβ. Αδ.': 0, 'ΛΣεβ. Αδ.': 1, 'Πσεβ. Αδ.': 2, 'Σεβτ. Αδ.': 3 };
const EXTRA_RANKS = { 'Μέγας Θησαυροφύλαξ': 1, 'Μέγας Επιθεωρητής Περιοχής': 1, 'Αντικαταστάτης Επαρχιακός Μέγας Διδάσκαλος': 2 };
// Εκπρόσωποι κατά τάξη προβαδίσματος (ο Μέγας Διδάσκαλος πρώτος, μετά οι εν ενεργεία Μεγάλοι Αξιωματικοί, μετά οι Πρώην)
const repPrec = (r) => Math.min(999, ...String(r.office || '').split(' · ').map((o) => precedenceOf(o.replace(/\s*\(\d{4}\)\s*$/, '')) ?? 999));
export const repsByPrecedence = () => sortBy(db.all('reps'), repPrec, (r) => fold(r.surname), (r) => fold(r.name));
// Υποψήφιοι εκπρόσωποι από την Επετηρίδα (εν ενεργεία και Πρώην Μεγάλοι Αξιωματικοί) που δεν είναι ακόμη στους «Εκπροσώπους»
export function repCandidates() {
  const reps = db.all('reps'), nk = (sn, fn) => fold(sn) + '|' + fold(fn).split(' ')[0];
  const haveM = new Set(reps.map((r) => canonicalId(r.member_id)).filter(Boolean)), haveN = new Set(reps.map((r) => nk(r.surname, r.name)));
  const ms = Object.fromEntries(db.all('member_registry').map((m) => [m.id, m])), y0 = Number(masonicYear().from.slice(0, 4)), act = hasActiveList(), by = {};
  for (const o of db.all('member_degrees_offices')) {
    if (!o.office || precedenceOf(o.office.replace(/^Πρώην /, '')) == null) continue;
    const m = o.member_id && ms[canonicalId(o.member_id)];
    if (m && noContact(m)) continue;
    const p = m ? [m.surname, m.first_name] : (() => { const t = String(o.full_name || '').replace(/\(.*?\)/g, ' ').trim().split(/\s+/); return [t[0] || '', t.slice(1).join(' ')]; })();
    if (!p[0] || (m && haveM.has(m.id)) || haveN.has(nk(p[0], p[1]))) continue;
    const key = m ? `m${m.id}` : `n${nk(p[0], p[1])}`, cur = isCurrentRecord(o, act, y0);
    const c = (by[key] ||= { key, member_id: m ? m.id : null, surname: p[0], name: p[1], offices: [], year: '' });
    const label = cur || /^Πρώην /.test(o.office) ? o.office : 'Πρώην ' + o.office;
    if (!c.offices.includes(label)) c.offices.push(label);
    if (Number(o.decree_year) > Number(c.year || 0)) c.year = String(o.decree_year);
    if (o.honorific) c.rank = o.honorific;
  }
  // πρώτα το εν ενεργεία αξίωμα, μετά οι «Πρώην» κατά προβάδισμα
  return Object.values(by).map((c) => ({ ...c, offices: sortBy(c.offices, (o) => (/^Πρώην /.test(o) ? 1 : 0), (o) => precedenceOf(o) ?? 999) }));
}
export const candRep = (c) => ({ name: c.name, surname: c.surname, rep_rank: c.rank || '', office: c.offices.join(' · '), year: c.year, email: '', mobile: '', member_id: c.member_id, notes: 'Από την Επετηρίδα', ext_id: '' });
// Ετικέτα επιλογής: πρώτα ονοματεπώνυμο, μετά αξίωμα(τα), τίτλος, έτος
const RANK_SHORT = { 'Σεβάσμιος Αδ.': 'Σεβ.', 'Λίαν Σεβάσμιος Αδ.': 'ΛΣεβ.', 'Πανσεβάσμιος Αδ.': 'Πσεβ.', 'Σεβασμιώτατος Αδ.': 'Σεβτ.' };
const repOptionLabel = (r, rm) => { const os = String(r.office || '').split(' · ').filter(Boolean); return `${r.surname || ''} ${r.name || ''} — ${os.slice(0, 2).join(' · ')}${os.length > 2 ? ' …' : ''}${repRank(r, rm) ? ' · ' + RANK_SHORT[repRank(r, rm)] : ''}${r.year ? ' · ' + r.year : ''}`; };
// Στοιχεία υποψηφίου (για την καρτέλα κάτω από την επιλογή)
export function repDetails(value) {
  if (!value) return '';
  const c = String(value).startsWith('e:') ? repCandidates().find((x) => 'e:' + x.key === value) : null, r = c ? candRep(c) : db.get('reps', Number(value));
  if (!r) return '';
  const P = r.member_id ? person(r.member_id) : null, [email, mobile] = repContact(r), ls = P ? P.lodges.map((l) => `${l.lodge_name} ${l.lodge_number}`.trim()) : [];
  return `<div class="repinfo"><b>${esc(repRank(r) || 'Αδ.')} ${esc(r.name)} ${esc(r.surname)}</b>${c ? ' <span class="pill">από την Επετηρίδα — θα καταχωρηθεί στους Εκπροσώπους</span>' : ''}
<div>${String(r.office || '').split(' · ').filter(Boolean).map((o) => esc(o)).join('<br>')}</div>
<div class="muted">${[r.year && 'Έτος: ' + esc(r.year), email ? '✉ ' + esc(email) : '<span class="vwarn">χωρίς email</span>', mobile && '☎ ' + esc(mobile), ls.length && 'Στοές: ' + esc(ls.join(', '))].filter(Boolean).join(' · ')}</div></div>`;
}
// Επιλογή εκπροσώπου: ομάδες κατά τάξη προβαδίσματος — ΜΔ, εν ενεργεία, Πρώην, λοιποί
export function repOptions(sel, rm = rankmap()) {
  const items = [...db.all('reps').map((r) => ({ value: String(r.id), r, prec: repPrec(r), past: isPast(r) })),
    ...repCandidates().map((c) => { const r = candRep(c); return { value: 'e:' + c.key, r, prec: repPrec(r), past: isPast(r), ep: true }; })];
  const lab = (it) => repOptionLabel(it.r, rm);
  const groups = [['Μέγας Διδάσκαλος', (it) => it.prec === 1 && !it.past], ['Εν ενεργεία Μεγάλοι Αξιωματικοί', (it) => it.prec < 999 && !it.past], ['Πρώην Μεγάλοι Αξιωματικοί', (it) => it.prec < 999], ['Λοιποί εκπρόσωποι', () => true]];
  const used = new Set();
  const html = groups.map(([g, f]) => {
    const xs = sortBy(items.filter((it) => !used.has(it.value) && f(it)), (it) => it.prec, (it) => fold(it.r.surname), (it) => fold(it.r.name));
    xs.forEach((it) => used.add(it.value));
    return xs.length ? `<optgroup label="${esc(g)}">${xs.map((it) => `<option value="${esc(it.value)}"${g === 'Μέγας Διδάσκαλος' ? ' data-gm="1"' : ''}${String(sel) === it.value ? ' selected' : ''}>${esc(lab(it))}</option>`).join('')}</optgroup>` : '';
  }).join('');
  const none = `<optgroup label="Χωρίς εκπρόσωπο"><option value="${NOBODY}"${String(sel) === String(NOBODY) ? ' selected' : ''}>ΟΥΔΕΙΣ — ο Μέγας Διδάσκαλος δεν έστειλε κανέναν</option></optgroup>`;
  return none + (html || '<option value="" disabled>Δεν υπάρχουν υποψήφιοι — Εκπρόσωποι → «Επικόλληση πίνακα» ή Επετηρίδα → «Εισαγωγή»</option>');
}
// Τιμή επιλογής → id εκπροσώπου (μέσα σε συναλλαγή)· υποψήφιος της Επετηρίδας καταχωρείται πρώτα στους «Εκπροσώπους»
export function repIdIn(tx, value, cands) {
  if (!value) return null;
  if (!String(value).startsWith('e:')) return Number(value) || null;
  const c = cands.find((x) => 'e:' + x.key === value);
  return c ? tx.insert('reps', candRep(c)).id : null;
}
// «ΟΥΔΕΙΣ»: ο Μέγας Διδάσκαλος δεν έστειλε κανέναν εκπρόσωπο (ειδική τιμή rep_id)
export const NOBODY = -1;
const isNobody = (v) => !!v && Number(v.rep_id) === NOBODY;
const firstOffice = (r) => String((r || {}).office || '').split(' · ')[0].replace(/\s*\(\d{4}\)\s*$/, '');
const isPast = (r) => String(r.office || '').startsWith('Πρώην');
export const repLabel = (r, rm) => (r ? [repRank(r, rm), r.surname, r.name].filter(Boolean).join(' ') : '');
const repFull = (r) => { const o = firstOffice(r); return `${repRank(r) || 'Αδ.'} ${r.name || ''} ${r.surname || ''}${o ? ', ' + o : ''}`; };
// Επίσημη επίσκεψη (το κείμενο του ΜΔ): ο ίδιος ο ΜΔ, ο Αναπληρωτής ή ο Βοηθός Μέγας Διδάσκαλος εν ενεργεία
const OFFICIAL_VISITORS = ['Αναπληρωτής Μέγας Διδάσκαλος', 'Βοηθός Μέγας Διδάσκαλος'];
const activeOffices = (r) => String((r || {}).office || '').split(' · ').map((o) => o.replace(/\s*\(\d{4}\)\s*$/, '').trim()).filter((o) => o && !o.startsWith('Πρώην'));
export const officialOffice = (r) => (!r ? '' : isGM(r) ? 'Μέγας Διδάσκαλος' : OFFICIAL_VISITORS.find((o) => activeOffices(r).includes(o)) || '');
setRepInfo((id) => { const r = db.get('reps', id); return r ? { text: repFull(r), email: repContact(r)[0] || '', official: officialOffice(r), who: `${repRank(r) || 'Πανσεβάσμιος Αδ.'} ${r.name || ''} ${r.surname || ''}`.replace(/\s+/g, ' ').trim() } : null; });
const repVocative = (r) => (repRank(r) || 'Αγαπητός Αδ.').replace(/ος Αδ\.$/, 'ε Αδελφέ');
// Επικοινωνία εκπροσώπου: ό,τι έχει δοθεί ειδικά στον εκπρόσωπο, αλλιώς από το Μητρώο Μελών (όλες οι εγγραφές του προσώπου)
function repContact(r) {
  const c = contactOf(r);
  if (c.person && noContact(c.person.member)) return ['', ''];
  return [c.email, c.mobile];
}
const lodgeRef = (v) => `Στοά «${v.lodge || ''}»` + (v.lodge_number ? ` Αρ. ${v.lodge_number}` : '');
const monthTitle = (k) => { const [y, m] = k.split('-'); return `${MONTHS[Number(m) - 1]} ${y}`; };
const provTitle = (p) => { const w = String((p || {}).addressee || '').split(' ')[0]; return w.endsWith('.') ? w : ''; };
const sameRep = (a, b) => (Number(a) || null) === (Number(b) || null);
const repNotified = (v) => !!v.rep_notified_at && v.rep_notified_date === v.visit_date && sameRep(v.rep_notified_rep, v.rep_id);
const provNotified = (v) => !!v.prov_notified_at && v.prov_notified_date === v.visit_date && sameRep(v.prov_notified_rep, v.rep_id);
async function markVisits(ids, kind, repId) {
  await db.save(kind === 'rep' ? 'Επισκέψεις: ενημέρωση εκπροσώπου' : 'Επισκέψεις: ενημέρωση Επαρχίας', (tx) => {
    for (const id of ids) { const v = tx.get('visits', id); if (v) tx.update('visits', id, { [`${kind}_notified_at`]: today(), [`${kind}_notified_date`]: v.visit_date, [`${kind}_notified_rep`]: repId ?? v.rep_id ?? null }); }
  });
}

function icsFor(vs) {
  const q = (s) => String(s || '').replace(/([\\;,])/g, '\\$1').replace(/\n/g, '\\n');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const ev = vs.map((v) => {
    const d = parseIso(v.visit_date), n = new Date(d); n.setDate(n.getDate() + 1);
    const p = provinceByShort(v.province || ''), ymd = (x) => isoDate(x).replace(/-/g, '');
    const desc = 'Εκπροσώπηση του Μεγάλου Διδασκάλου.' + (v.province ? ` ${(p || {}).full_title || v.province}.` : '') + ' Η ώρα έναρξης θα επιβεβαιωθεί από τη Στοά.';
    return ['BEGIN:VEVENT', `UID:visit-${v.id || ymd(d) + '-' + (v.lodge_number || 'x')}@nglg-lodge-visits`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${ymd(d)}`, `DTEND;VALUE=DATE:${ymd(n)}`,
      `SUMMARY:${q('Εγκατάσταση Σεβασμίου — ' + lodgeRef(v))}`, v.location ? `LOCATION:${q(v.location)}` : '', `DESCRIPTION:${q(desc)}`, 'END:VEVENT'].filter(Boolean).join('\r\n');
  });
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//NGLG//Lodge Visits//EL', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', ...ev, 'END:VCALENDAR'].join('\r\n') + '\r\n';
}

function repMail(r, vs) {
  vs = sortBy(vs, 'visit_date');
  const one = vs.length === 1, v = vs[0];
  const item = (x) => { const p = provinceByShort(x.province || ''); let s = `${lodgeRef(x)}\n   Ημερομηνία: ${dayStr(x.visit_date)}`; if (x.location) s += `\n   Τόπος: ${x.location}`; if (x.province) s += `\n   Επαρχία: ${(p || {}).full_title || x.province}` + (p && p.email ? ` (Γραμματεία: ${p.email})` : ''); return s; };
  const items = one ? item(v) : vs.map((x, i) => `${i + 1}. ${item(x)}`).join('\n\n');
  const where = one ? 'στην Εγκατάσταση του Σεβασμίου Διδασκάλου της κάτωθι Στοάς' : 'στις Εγκαταστάσεις των Σεβασμίων Διδασκάλων των κάτωθι Στοών';
  return {
    visits: vs,
    subject: one ? `Ενημέρωση Εκπροσώπησης ΜΔ — Εγκατάσταση Σεβασμίου ${lodgeRef(v)} — ${dayStr(v.visit_date)}` : 'Ενημέρωση Εκπροσώπησης ΜΔ στις Εγκαταστάσεις Σεβασμίων Σ. Στοών',
    body: `${repVocative(r)},\n\nΣας ενημερώνουμε ότι έχετε οριστεί να εκπροσωπήσετε τον Μεγάλο Διδάσκαλο ${where}:\n\n${items}\n\nΗ αρμόδια Επαρχιακή Μεγάλη Στοά ενημερώνεται σχετικά. Παρακαλούμε όπως έλθετε σε επικοινωνία με τη Γραμματεία της Επαρχίας ή με τον Σεβάσμιο της Στοάς για την ώρα έναρξης και τις λεπτομέρειες της τελετής, και όπως μας ενημερώσετε έγκαιρα σε περίπτωση κωλύματος.\n\nΣας ευχαριστούμε θερμά για την εκπροσώπηση.\n\n${signature()}`,
    ics: icsFor(vs), icsName: one ? `egkatastasi-${v.lodge_number || 'stoa'}.ics` : 'egkatastaseis.ics',
  };
}
// Τεκτονικό έτος Εγκαταστάσεων: 1 Σεπτεμβρίου – 31 Αυγούστου
export function masonicYear(d = today()) {
  const y = Number(d.slice(0, 4)) - (Number(d.slice(5, 7)) < 9 ? 1 : 0);
  return { from: `${y}-09-01`, to: `${y + 1}-08-31`, label: `${y}–${y + 1}` };
}
const declaredLodges = (yr = masonicYear()) => new Set(visitsAll().filter((v) => v.visit_date >= yr.from && v.visit_date <= yr.to && v.lodge_number).map((v) => lodgeNoKey(v.lodge_number)));
function provinceMissing(prov) {
  const has = declaredLodges();
  return lodgesAll(true).filter((l) => (l.provincial || '') === prov && !has.has(lodgeNoKey(l.number)));
}
// Σύνοψη ανά Επαρχία: ενεργές Στοές, πόσες δήλωσαν ημερομηνία Εγκατάστασης στο τεκτονικό έτος, ποιες λείπουν
export function provinceSummary(yr = masonicYear()) {
  const has = declaredLodges(yr), out = {};
  for (const l of lodgesAll(true)) {
    const k = l.provincial || '—', o = (out[k] ||= { prov: k, total: 0, declared: 0, missing: [] });
    o.total++;
    if (has.has(lodgeNoKey(l.number))) o.declared++; else o.missing.push(l);
  }
  const order = provincialChoices();
  return Object.values(out).sort((a, b) => ((order.indexOf(a.prov) + 1) || 99) - ((order.indexOf(b.prov) + 1) || 99));
}
function missingPage({ query }) {
  const yr = masonicYear(), sum = provinceSummary(yr).filter((o) => !query.prov || o.prov === query.prov), n = sum.reduce((s, o) => s + o.missing.length, 0);
  const tbl = sum.filter((o) => o.missing.length).map((o) => `<h2>${esc(o.prov)} <small class="muted">${o.missing.length} από ${o.total} Στοές χωρίς ημερομηνία</small></h2>
${table(['Αρ.', 'Στοά', 'Ανατολή', 'Email Στοάς', 'Δήλωση Στοάς (Πύλη)', ''], o.missing.map((l) => [`<b>${esc(l.number)}</b>`, esc(l.name), esc(l.orient || ''), esc(l.email || l.secretary_email || '—'),
    l.next_installation ? `<b>🗓 ${esc(fmtDate(l.next_installation))}</b>` : '<span class="muted">—</span>',
    `<a class="btn small noprint" href="#/visits/new?lodge=${encodeURIComponent(l.number)}${l.next_installation ? '&date=' + encodeURIComponent(l.next_installation) : ''}">+ Ημερομηνία</a>`]))}
${o.prov !== '—' ? `<p class="noprint"><a class="btn small" href="#/visits/publish/compose?${new URLSearchParams({ prov: o.prov, frm: today(), to: '', missing: '1' })}">✉ Υπενθύμιση στην Επαρχία</a></p>` : ''}`).join('');
  return {
    title: 'Στοές χωρίς ημερομηνία Εγκατάστασης',
    html: `<p class="noprint"><a href="#/visits">← Επισκέψεις</a></p><h1>Στοές χωρίς ημερομηνία Εγκατάστασης Σεβασμίου</h1>
<p>Τεκτονικό έτος <b>${yr.label}</b> (${fmtDate(yr.from)} – ${fmtDate(yr.to)}) · <b>${n}</b> Στοές${query.prov ? ` · ${esc(query.prov)}` : ''}</p>
<div class="toolbar noprint"><select id="mProv"><option value="">Όλες οι Επαρχίες</option>${provincialChoices().map((p) => `<option${p === query.prov ? ' selected' : ''}>${esc(p)}</option>`).join('')}</select>
<button class="btn" data-act="print">⬇ PDF / Εκτύπωση</button></div>${tbl || '<div class="card">Όλες οι Στοές έχουν δηλώσει ημερομηνία.</div>'}`,
    mount(el) {
      el.querySelector('#mProv').addEventListener('change', (e) => go('/visits/missing', { prov: e.target.value }));
      bind(el, { print: () => printPaper(`stoes-xoris-egkatastasi-${yr.label}`) });
    },
  };
}
function provinceMail(p, rows, missing) {
  const reps = repMap();
  const lines = rows.map((v, i) => `${i + 1}. ${dayStr(v.visit_date)} — ${lodgeRef(v)}${v.location ? ' — ' + v.location : ''}` + (isGM(reps[v.rep_id]) ? '\n   Επίσημη επίσκεψη του Μεγάλου Διδασκάλου, Σεβασμιωτάτου Αδελφού ' + gmName() : '\n   Εκπρόσωπος ΜΔ: ' + (reps[v.rep_id] ? repFull(reps[v.rep_id]) : isNobody(v) ? 'ΟΥΔΕΙΣ' : 'θα οριστεί και θα σας γνωστοποιηθεί'))).join('\n\n');
  const t = provTitle(p), full = (p || {}).full_title || '';
  let out = `Αγαπητέ Αδελφέ${t ? ' ' + t : ''},\n\nΣας γνωρίζουμε ότι στις Εγκαταστάσεις των Σεβασμίων Διδασκάλων των Στοών της Επαρχίας σας${full ? ` (${full})` : ''} τον Μεγάλο Διδάσκαλο θα εκπροσωπήσουν οι κάτωθι Αδελφοί:\n\n${lines}\n`;
  if (rows.some((v) => !reps[v.rep_id] && !isNobody(v))) out += '\nΓια τις Εγκαταστάσεις όπου δεν έχει ακόμη οριστεί εκπρόσωπος θα ακολουθήσει νεότερη ενημέρωση.\n';
  if (missing.length) out += '\nΔεν μας έχει ακόμη γνωστοποιηθεί η ημερομηνία Εγκατάστασης για τις Στοές: ' + missing.map((l) => `«${l.name}» Αρ. ${l.number}`).join(', ') + '. Παρακαλούμε όπως μας τη γνωστοποιήσετε.\n';
  return out + `\nΠαρακαλούμε όπως ενημερώσετε σχετικά τις Στοές.\n\n${signature()}`;
}

// ---------------------------------------------------------------- σελίδες
function visitCard(v, reps, opts = '', letters) {
  const lt = visitLetter(v, letters), d = parseIso(v.visit_date), r = reps[v.rep_id], p = provinceByShort(v.province || '');
  const oks = (repNotified(v) ? `<span class="vok">✓ Εκπρόσωπος ενημερώθηκε ${esc(fmtDate(v.rep_notified_at))}</span>` : '') + (provNotified(v) ? `<span class="vok">✓ ${r && !isGM(r) ? 'ΕπΜΓρ.' : 'Στοά'} ενημερώθηκε ${esc(fmtDate(v.prov_notified_at))}</span>` : '');
  const brief = r && isGM(r) ? `<span class="pill ok">Επίσημη επίσκεψη ΜΔ</span> <a class="btn small${provNotified(v) ? '' : ' primary'}" href="#/visits/notify?ids=${v.id}&back=list">✉ Email προς Στοά (Επίσημη Επίσκεψη)</a>
<a class="btn small" href="#/letters/new?${new URLSearchParams(provinceLetter(v))}">📄 Επιστολή</a>` : r ? `<a class="btn small${repNotified(v) && provNotified(v) ? '' : ' primary'}" href="#/visits/notify?ids=${v.id}&back=list">✉ Email προς Στοά (${officialOffice(r) ? 'Επίσημη Επίσκεψη' : 'Εκπροσώπηση'})</a>
<a class="btn small" href="#/letters/new?${new URLSearchParams(provinceLetter(v))}">📄 Επιστολή</a>
<a class="btn small" href="#/visits/brief?ids=${v.id}" title="Μόνο στον εκπρόσωπο, με πρόσκληση ημερολογίου">✉ Μόνο εκπρόσωπος</a>` : '';
  return `<div class="vcard${v.visit_date < today() ? ' past' : ''}${r || isNobody(v) ? '' : ' vopen'}"><div class="vdate"><b>${d ? d.getDate() : ''}</b><small>${d ? DAYS[d.getDay()].slice(0, 3) : ''}</small></div>
<div><div class="vlodge"><a href="#/visits/edit/${v.id}">${esc(v.lodge)}</a>${v.lodge_number ? `<span class="no">Αρ. ${esc(v.lodge_number)}</span>` : ''}${lt ? ` <a class="vprot" href="#/letters/${lt.id}" title="Άνοιγμα της επιστολής">Αρ. Πρωτ. ${esc(String(seqOf(lt)))}</a>` : ''}</div><div class="vmeta"><span class="vdfull">${esc(dayStr(v.visit_date))} · </span>${esc(v.location || 'Τόπος —')}</div>
${v.notes ? `<div class="vnote">${esc(v.notes)}</div>` : ''}${v.province ? `<span class="vchip">${esc(v.province)}</span>` : ''}${p && p.email ? ` <span class="vmeta">${esc(p.email)}</span>` : ''}${brief || oks ? `<div>${brief} ${oks}</div>` : ''}</div>
<div class="vrep"><label class="vreplabel vkindlabel" for="vkind${v.id}">ΕΙΔΟΣ ΕΡΓΑΣΙΑΣ</label>${kindSelect(v).replace('class="vkindsel"', `class="vkindsel" id="vkind${v.id}"`)}
${r ? `<b>${esc(repLabel(r))}</b><div class="vmeta">${esc(r.office || '')}</div>` : isNobody(v) ? '<b>ΟΥΔΕΙΣ</b><div class="vmeta">Ο Μέγας Διδάσκαλος δεν έστειλε κανέναν</div>' : '<span class="vwarn">Χωρίς εκπρόσωπο</span>'}
${v.visit_date >= today() ? `<label class="vreplabel" for="vrep${v.id}">ΕΚΠΡΟΣΩΠΟΣ</label><select class="vrepsel${isNobody(v) ? ' nobody' : ''}${isGM(r) ? ' gm' : ''}" id="vrep${v.id}" data-id="${v.id}" aria-label="ΕΚΠΡΟΣΩΠΟΣ"><option value="">${r || isNobody(v) ? '— Αφαίρεση εκπροσώπου —' : '+ Ορισμός ΜΔ / εκπροσώπου…'}</option>${opts.replace(`value="${v.rep_id}"`, `value="${v.rep_id}" selected`)}</select>` : ''}</div></div>`;
}

function visitsPage({ query }) {
  const t = today(), vs = visitsAll(), reps = repMap(), rm = rankmap(), up = vs.filter((v) => v.visit_date >= t);
  const unas = up.filter((v) => !reps[v.rep_id] && !isNobody(v)).length, tobrief = up.filter((v) => reps[v.rep_id] && !repNotified(v)).length, ql = fold(query.q || '');
  const lst = vs.filter((v) => {
    if (!query.past && v.visit_date < t) return false;
    if (query.prov && v.province !== query.prov) return false;
    if (query.rep === '__none' && (reps[v.rep_id] || isNobody(v))) return false;
    if (query.rep && query.rep !== '__none' && String(v.rep_id || '') !== query.rep) return false;
    if (query.notif === 'rep' && !(reps[v.rep_id] && !repNotified(v))) return false;
    if (query.notif === 'prov' && provNotified(v)) return false;
    return !ql || fold([v.lodge, v.lodge_number, v.location, v.province, repLabel(reps[v.rep_id], rm), isNobody(v) ? 'ΟΥΔΕΙΣ' : ''].join(' ')).includes(ql);
  });
  const groups = {}, opts = repOptions(null, rm), letters = db.all('letters');
  for (const v of lst) (groups[v.visit_date.slice(0, 7)] ||= []).push(v);
  const body = !vs.length ? '<div class="card">Δεν υπάρχουν ακόμη επισκέψεις. Πατήστε «Νέα επίσκεψη» ή «Επικόλληση λίστας».</div>' : !lst.length ? '<div class="card">Καμία επίσκεψη δεν ταιριάζει με τα φίλτρα.</div>'
    : Object.entries(groups).map(([k, items]) => `<section class="vmonth"><h2>${monthTitle(k)} <small>${items.length} ${items.length === 1 ? 'επίσκεψη' : 'επισκέψεις'}</small></h2><div class="vtiles">${items.map((v) => visitCard(v, reps, opts, letters)).join('')}</div></section>`).join('');
  const sel = (n, v) => (String(query[n] || '') === String(v) ? ' selected' : '');
  const yr = masonicYear(), summary = provinceSummary(yr), sumAll = summary.reduce((a, o) => ({ total: a.total + o.total, declared: a.declared + o.declared }), { total: 0, declared: 0 });
  return {
    title: 'Καταχώρηση Εργασιών Στοών για Επισκέψεις ΜΔ',
    html: `${visitsFlow(1)}<div class="hero visits-hero"><h1>ΚΑΤΑΧΩΡΗΣΗ ΕΡΓΑΣΙΩΝ ΣΤΟΩΝ ΓΙΑ ΕΠΙΣΚΕΨΕΙΣ ΜΔ</h1><span class="opt2">${outgoingProtocolBtn()}</span></div>${notice(query.msg)}${hasEpeteirida() ? '' : `<div class="card nocontact noprint"><b>Οι υποψήφιοι εκπρόσωποι προέρχονται από την Επετηρίδα, που δεν έχει περαστεί ακόμη σε αυτή τη βάση.</b>
<p style="margin:6px 0">Ανεβάστε το αρχείο Excel της Επετηρίδας (π.χ. «Επετηρίδα 2026») — μετά επικολλήστε και τον κατάλογο εν ενεργεία στην <a href="#/epeteirida?imp=1">Επετηρίδα → Εισαγωγή</a>.</p>
<label class="btn primary" style="cursor:pointer">⬆ Αρχείο Επετηρίδας (.xlsx)<input type="file" id="epFile" accept=".xlsx,.xls" hidden></label></div>`}<div class="toolbar visits-top"><a class="btn primary" href="#/visits/new">+ Νέα επίσκεψη</a><button type="button" class="btn more-toggle">⚙ Περισσότερες επιλογές</button><button type="button" class="btn primary" data-act="listPdf" title="Μία σελίδα A4: Στοές και ημερομηνίες κατά σειρά, με τον εκπρόσωπο (όπως το τρέχον φίλτρο)">⬇ PDF (1 σελίδα)</button><a class="btn" href="#/visits/import">Επικόλληση λίστας</a>
<a class="btn" href="#/visits/publish${query.prov ? '?prov=' + encodeURIComponent(query.prov) : ''}">Ενημέρωση Επαρχίας</a><a class="btn" href="#/visits/report">Αναφορά</a><a class="btn" href="#/reps">Εκπρόσωποι</a><a class="btn" href="#/declarations">🗳 Δηλώσεις διάθεσης</a><a class="btn" href="#/visits/decisions">🗳 Αποφάσεις Μ.Δ.</a><a class="btn${sumAll.total - sumAll.declared ? ' warnbtn' : ''}" href="#/visits/missing${query.prov ? '?prov=' + encodeURIComponent(query.prov) : ''}">⚠ Στοές χωρίς ημερομηνία (${sumAll.total - sumAll.declared})</a></div>
<details class="card fold vsum"${query.sum ? ' open' : ''}><summary><b>Σύνοψη Επαρχιών · τεκτονικό έτος ${yr.label}</b> — ${sumAll.declared} από ${sumAll.total} Στοές δήλωσαν ημερομηνία Εγκατάστασης</summary>
${table(['Επαρχία', 'Ενεργές Στοές', 'Δήλωσαν ημερομηνία', 'Χωρίς ημερομηνία', ''], summary.map((o) => [`<b>${esc(o.prov)}</b>`, o.total,
  `${o.declared} <span class="bar"><i style="width:${o.total ? Math.round(100 * o.declared / o.total) : 0}%"></i></span>`, o.missing.length ? `<span class="vwarn">${o.missing.length}</span>` : '<span class="vok">✓</span>',
  `<a class="btn small" href="#/visits?prov=${encodeURIComponent(o.prov)}">Εγκαταστάσεις</a>${o.missing.length ? ` <a class="btn small" href="#/visits/missing?prov=${encodeURIComponent(o.prov)}">Χωρίς ημερομηνία</a>` : ''}`]))}</details>
<div class="vstats"><span><b>${up.length}</b> προσεχείς επισκέψεις</span><span class="${unas ? 'warn' : ''}"><b>${unas}</b> χωρίς εκπρόσωπο</span><span class="${tobrief ? 'warn' : ''}"><b>${tobrief}</b> εκπρόσωποι προς ενημέρωση</span><span><b>${Object.keys(reps).length}</b> εκπρόσωποι</span></div>
<form class="card filters vfilters" id="flt"><input name="q" value="${esc(query.q || '')}" placeholder="Αναζήτηση Στοάς, αριθμού, τόπου, εκπροσώπου…">
<select name="prov"><option value="">Όλες οι Επαρχίες (${sumAll.declared}/${sumAll.total} Στοές με ημερομηνία)</option>${summary.filter((o) => o.prov !== '—').map((o) => `<option value="${esc(o.prov)}"${sel('prov', o.prov)}>${esc(o.prov)} — ${o.declared}/${o.total} δήλωσαν</option>`).join('')}</select>
<select name="rep"><option value="">Όλοι οι εκπρόσωποι</option><option value="__none"${sel('rep', '__none')}>Χωρίς εκπρόσωπο</option>${repsAll().map((r) => `<option value="${r.id}"${sel('rep', r.id)}>${esc(repLabel(r, rm))}</option>`).join('')}</select>
<select name="notif"><option value="">Όλες οι ενημερώσεις</option><option value="rep"${sel('notif', 'rep')}>Εκπρόσωπος δεν ενημερώθηκε</option><option value="prov"${sel('notif', 'prov')}>Επαρχία δεν ενημερώθηκε</option></select>
<label><input type="checkbox" name="past"${query.past ? ' checked' : ''}> Παλαιότερες</label><button>Φίλτρο</button></form>${body}`,
    mount(el) {
      onSubmit(el.querySelector('#flt'), (d) => go('/visits', { ...d, past: d.past ? '1' : '' }));
      bind(el, { async listPdf(_, b) {
        const old = b.textContent; b.textContent = '⏳ PDF…';
        try {
          const box = Object.assign(document.createElement('div'), { className: 'vlist-render' });
          box.innerHTML = visitsListPaper(lst, reps, query);
          document.body.appendChild(box);
          try { const { paperPdf } = await import('../core/pdf.js'); const name = `EPISKEPSEIS-MD_${t}`; download(name + '.pdf', await paperPdf(box.querySelector('.paper'), { title: name }), 'application/pdf'); }
          finally { box.remove(); }
        } catch (e) { toast(e.message || String(e), 'error'); }
        b.textContent = old;
      } });
      // ενιαία εκπροσώπηση: νέες αποφάσεις της σελίδας Δηλώσεων περνούν στις Επισκέψεις
      import('./gm-decisions.js').then(({ syncDeclDecisions }) => syncDeclDecisions()).then((n) => { if (n && el.isConnected) { flash(`✓ ${n} απόφαση(-εις) από τη σελίδα Δηλώσεων πέρασαν στις Επισκέψεις.`); go('/visits', query); } });
      const ef = el.querySelector('#epFile');
      if (ef) ef.addEventListener('change', async () => {
        try { const r = await importEpeteiridaAny({ file: ef.files[0] }); flash(r.message); go('/visits'); } catch (e) { toast(e.message || String(e), 'error'); }
      });
      el.querySelectorAll('.vkindsel').forEach((s) => s.addEventListener('change', async () => {
        const id = Number(s.dataset.id), v = db.get('visits', id);
        try { await db.save(`Επίσκεψη ${v ? v.lodge : id}: είδος εργασίας`, (tx) => tx.update('visits', id, { kind: s.value })); toast(`${v ? v.lodge : ''}: ${s.value}`); }
        catch (e) { toast(e.message || String(e), 'error'); }
      }));
      el.querySelectorAll('.vrepsel').forEach((s) => s.addEventListener('change', async () => {
        s.classList.toggle('nobody', s.value === String(NOBODY));
        s.classList.toggle('gm', !!(s.selectedOptions[0] && s.selectedOptions[0].dataset.gm));
        const id = Number(s.dataset.id), v = db.get('visits', id), cands = repCandidates();
        let rid = null;
        try { await db.save(`Επίσκεψη ${v ? v.lodge : id}: εκπρόσωπος`, (tx) => { rid = repIdIn(tx, s.value, cands); tx.update('visits', id, { rep_id: rid }); }); }
        catch (e) { toast(e.message || String(e), 'error'); return; }
        const r = rid && db.get('reps', rid);
        toast(r ? `Ορίστηκε: ${repLabel(r)} — ${v ? v.lodge : ''}` : 'Ο εκπρόσωπος αφαιρέθηκε.');
        go('/visits', query);
      }));
    },
  };
}

// Πρόταση τόπου: τόπος συνεδριάσεων της Στοάς, αλλιώς ο τόπος της προηγούμενης Εγκατάστασής της, αλλιώς το Τεκτονικόν Μέγαρον της Ανατολής της
function placeSuggestion(x) {
  const l = x.lodge_number && lodgeByNumber(x.lodge_number);
  if (l && l.meeting_place) return l.meeting_place;
  const prev = x.lodge_number && sortBy(db.all('visits').filter((o) => o.id !== x.id && lodgeNoKey(o.lodge_number) === lodgeNoKey(x.lodge_number) && o.location), (o) => o.visit_date).at(-1);
  if (prev) return prev.location;
  return l && l.orient ? `Τεκτονικόν Μέγαρον ${l.orient}` : '';
}
function visitForm(v, pre = null) {
  const x = v || pre || {}, rm = rankmap(), val = (k) => esc(x[k] ?? '');
  const provs = provincialChoices();
  return {
    title: v ? 'Επίσκεψη' : 'Νέα επίσκεψη',
    html: `<p><a href="#/visits">← Επισκέψεις</a></p><h1>${v ? 'Επίσκεψη · ' + esc(v.lodge) : 'Νέα επίσκεψη'}</h1>
${v ? `<p>${repNotified(v) ? `<span class="vok">✓ Εκπρόσωπος ενημερώθηκε ${esc(fmtDate(v.rep_notified_at))}</span>` : ''}${provNotified(v) ? `<span class="vok">✓ Στοά ενημερώθηκε ${esc(fmtDate(v.prov_notified_at))}</span>` : ''}</p>` : ''}
<form id="vf"><div class="grid card"><div><label>Ημερομηνία</label><input type="date" name="visit_date" value="${val('visit_date')}" required></div>
<div><label>Αριθμός Στοάς</label><input name="lodge_number" id="vNo" value="${val('lodge_number')}" placeholder="π.χ. 32"></div>
<div class="full"><label>Στοά</label><input name="lodge" id="vLodge" list="vLodges" value="${val('lodge')}" required placeholder="Αριθμός ή όνομα — επιλέξτε από τις Συμβολικές Στοές">
<datalist id="vLodges">${lodgesAll(true).map((l) => `<option value="${esc(l.number)} · ${esc(l.name)}">`).join('')}</datalist><small class="muted">Με την επιλογή συμπληρώνονται αριθμός, Επαρχία και τόπος.</small></div>
<div class="full"><label>Τόπος</label><input name="location" id="vLoc" value="${val('location')}" placeholder="${esc(placeSuggestion(x) || 'Τεκτονικόν Μέγαρον …')}"${placeSuggestion(x) ? ` data-suggest="${esc(placeSuggestion(x))}"` : ''}></div>
<div><label>Επαρχιακή Μεγάλη Στοά</label><select name="province" id="vProv"><option value="">—</option>${[...provs, ...(x.province && !provs.includes(x.province) ? [x.province] : [])].map((p) => `<option${p === x.province ? ' selected' : ''}>${esc(p)}</option>`).join('')}</select></div>
<div class="full"><label>ΕΚΠΡΟΣΩΠΟΣ <small class="muted">— ο Μέγας Διδάσκαλος ή εκπρόσωπός του· στις Επιστολές: πεδίο {Εκπρόσωπος}</small></label><input id="repQ" type="search" placeholder="🔎 Αναζήτηση ονοματεπωνύμου ή αξιώματος…" autocomplete="off" style="margin-bottom:6px"><select name="rep_id" id="repSel" class="${Number(x.rep_id) === NOBODY ? 'nobody' : isGM(db.get('reps', Number(x.rep_id))) ? 'gm' : ''}"><option value="">— Χωρίς εκπρόσωπο —</option>${repOptions(x.rep_id, rm)}</select><div id="repInfo">${repDetails(x.rep_id)}</div>${hasEpeteirida() ? '' : '<small class="muted">Για να εμφανιστούν όλοι οι Μεγάλοι Αξιωματικοί: <a href="#/epeteirida?imp=1">Επετηρίδα → Εισαγωγή</a> (αρχείο Excel ή κατάλογος εν ενεργεία).</small>'}</div>
<div><label>ΕΙΔΟΣ ΕΡΓΑΣΙΑΣ</label>${kindSelect(x || {}, 'vkindform')}</div>
<div class="full"><label>Σημειώσεις</label><input name="notes" value="${val('notes')}"></div></div>
<div class="toolbar"><button class="btn primary">💾 Αποθήκευση</button><button class="btn" data-next="brief">✉ Ενημέρωση εκπροσώπου</button>
<button class="btn" data-next="notify">✉ Email προς Στοά</button><button class="btn" data-next="letter">📄 Επιστολή (αρ. πρωτοκόλλου)</button><a class="btn" href="#/visits">Άκυρο</a>${v ? '<button type="button" class="btn danger" data-act="del">Διαγραφή</button>' : ''}</div></form>`,
    mount(el) {
      const RS = el.querySelector('#repSel'), RQ = el.querySelector('#repQ');
      RS.addEventListener('change', () => { el.querySelector('#repInfo').innerHTML = repDetails(RS.value); RS.classList.toggle('nobody', RS.value === String(NOBODY)); RS.classList.toggle('gm', !!(RS.selectedOptions[0] && RS.selectedOptions[0].dataset.gm)); });
      RQ.addEventListener('input', () => {
        const q = fold(RQ.value.trim());
        RS.querySelectorAll('option').forEach((o) => { if (o.value) o.hidden = !!q && !fold(o.textContent).includes(q); });
        RS.querySelectorAll('optgroup').forEach((g) => { g.hidden = ![...g.children].some((o) => !o.hidden); });
        const first = [...RS.querySelectorAll('option')].find((o) => o.value && !o.hidden);
        if (q && first && (!RS.value || RS.selectedOptions[0].hidden)) { RS.value = first.value; RS.dispatchEvent(new Event('change')); }
      });
      const L = el.querySelector('#vLodge');
      const fill = () => { const m = /^\s*(\d{1,4}|Φ)\s*·\s*(.+)$/.exec(L.value); if (!m) return; const l = lodgeByNumber(m[1]); L.value = m[2]; el.querySelector('#vNo').value = m[1];
        if (l && l.provincial) el.querySelector('#vProv').value = l.provincial; if (l && l.meeting_place && !el.querySelector('#vLoc').value) el.querySelector('#vLoc').value = l.meeting_place;
        const sg = placeSuggestion({ lodge_number: m[1] }), loc = el.querySelector('#vLoc'); if (sg) { loc.placeholder = sg; loc.dataset.suggest = sg; } };
      L.addEventListener('change', fill); L.addEventListener('input', fill);
      onSubmit(el.querySelector('#vf'), async (d, sub) => {
        if (!parseIso(d.visit_date)) throw new Error('Συμπληρώστε έγκυρη ημερομηνία.');
        const row = { visit_date: d.visit_date, lodge: cleanVisit(d.lodge), lodge_number: d.lodge_number.trim(), location: d.location.trim(), province: d.province, rep_id: d.rep_id || null, notes: d.notes.trim(), kind: VISIT_KINDS.includes(d.kind) ? d.kind : VISIT_KINDS[0] };
        if (!row.lodge) throw new Error('Συμπληρώστε τη Στοά.');
        const l = row.lodge_number && lodgeByNumber(row.lodge_number);
        if (l) { row.province ||= l.provincial || ''; row.location ||= l.meeting_place || ''; }
        const next = sub && sub.dataset.next;
        if (next === 'brief' && (!row.rep_id || Number(row.rep_id) === NOBODY)) throw new Error('Ορίστε πρώτα εκπρόσωπο.');
        const cands = repCandidates(), rep0 = row.rep_id; // η αρχική τιμή: σε επανάληψη αποθήκευσης (Conflict) δεν κρατιέται id από την ακυρωμένη προσπάθεια
        const id = await db.save(v ? 'Επίσκεψη: ενημέρωση' : 'Νέα επίσκεψη', (tx) => { row.rep_id = repIdIn(tx, rep0, cands); return (v ? tx.update('visits', v.id, row) : tx.insert('visits', row)).id; });
        flash('Η επίσκεψη αποθηκεύτηκε.');
        if (next === 'brief' || next === 'notify') return go(`/visits/${next}`, { ids: String(id) });
        if (next === 'letter') return go('/letters/new', provinceLetter(db.get('visits', id)));
        go('/visits');
      });
      bind(el, { async del() { if (!confirmDo('Διαγραφή της επίσκεψης;')) return; await db.save('Διαγραφή επίσκεψης', (tx) => tx.remove('visits', v.id)); flash('Η επίσκεψη διαγράφηκε.'); go('/visits'); } });
    },
  };
}
const cleanVisit = (s) => String(s || '').replace(/Σ\s*\.\s*Σ\s*\.?/g, '').replace(/Υπ\s*['’΄]?\s*Αρ(ιθ(μ(όν|ον))?)?\s*\.?/gi, '').replace(/\s+/g, ' ').trim();
function parseVisitLine(line) {
  const m = /(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{4})/.exec(line);
  if (!m) return null;
  const d = new Date(+m[3], +m[2] - 1, +m[1]);
  if (d.getMonth() !== +m[2] - 1) return null;
  let rest = cleanVisit(line.slice(m.index + m[0].length).replace(/\b(date|lodge|numbers?|location)\b\s*:?/gi, ' ').replace(/[,;]/g, ' '));
  let lodge = '', number = '', location = '';
  const nm = /\b(\d{1,4})\b/.exec(rest);
  if (nm) { lodge = rest.slice(0, nm.index).trim(); number = nm[1]; location = rest.slice(nm.index + nm[0].length).trim(); }
  else { const i = rest.search(/Τεκτονικ/i); if (i > 0) { lodge = rest.slice(0, i).trim(); location = rest.slice(i).trim(); } else lodge = rest; }
  location = location.replace(/\.$/, '').trim();
  if (!lodge) return null;
  const reg = number && lodgeByNumber(number);
  return { visit_date: isoDate(d), lodge: reg ? reg.name : lodge, lodge_number: number, location: location || (reg || {}).meeting_place || '', province: (reg || {}).provincial || '', rep_id: null, notes: '' };
}

// Σύνθεση email: ο χρήστης βλέπει/διορθώνει, ανοίγει στο Gmail και σημειώνει «στάλθηκε».
function composePage(title, msg, { onSent, hint = '', attach = null, back = '#/visits', kind = 'general', visit = null }) {
  msg = withLetterCc(msg);
  return {
    title,
    html: `<p><a href="${back}">← Επιστροφή</a></p><h1>${esc(title)}</h1>${senderBanner(kind)}${hint ? `<div class="card">${esc(hint)}</div>` : ''}${visit ? '<div class="mailsheet"></div><p class="muted">Παρακάτω μπορείτε να διορθώσετε παραλήπτες, θέμα και κείμενο πριν το άνοιγμα στο Gmail.</p>' : ''}
<form class="card" id="cf"><label>🔎 Παραλήπτης από τον Κατάλογο</label><input id="cPick" placeholder="Επαρχία, Στοά, μέλος…" autocomplete="off">
<label style="margin-top:10px">Προς</label><input name="to" value="${esc(msg.to)}" required><label style="margin-top:10px">Κοινοποίηση (Cc)</label><input name="cc" value="${esc(msg.cc || '')}" placeholder="προαιρετικό"><label style="margin-top:10px">Κρυφή κοινοποίηση (Bcc)</label><input name="bcc" value="${esc(msg.bcc || '')}" placeholder="προαιρετικό">
<label style="margin-top:10px">Θέμα</label><input name="subject" value="${esc(msg.subject)}" required><label style="margin-top:10px">Κείμενο</label><textarea name="body" style="min-height:340px">${esc(msg.body)}</textarea>
${attach ? `<p><button type="button" class="btn" data-act="ics">📅 Λήψη ${esc(attach.name)} (πρόσκληση ημερολογίου)</button> <small class="muted">Επισυνάψτε το στο email.</small></p>` : ''}
<div class="toolbar" style="margin-top:10px"><button type="button" class="btn${visit ? '' : ' primary'}" data-act="gmail">✉ ${visit ? 'Gmail χωρίς συνημμένο' : 'Άνοιγμα στο Gmail'}</button><button type="button" class="btn" data-act="device">📱 Εφαρμογή email</button><button type="button" class="btn" data-act="copy">📋 Αντιγραφή κειμένου</button>
<button class="btn">✓ Σημείωση ως σταλμένο</button></div><small class="muted">Πολλοί παραλήπτες: χωρίστε με κόμμα. Μετά την αποστολή πατήστε «Σημείωση ως σταλμένο».</small></form>`,
    async mount(el) {
      const f = el.querySelector('#cf');
      const { gmailUrl, mailtoUrl } = await import('../core/mail.js');
      const cur = () => {
        if (visit) { const n = withProt(f.subject.value, visitProtocol(visit)); if (n !== f.subject.value.trim()) f.subject.value = n; }
        const m = withLetterCc({ to: f.to.value, cc: f.cc.value, bcc: f.bcc.value, subject: f.subject.value, body: f.body.value, kind });
        if (m.cc !== f.cc.value) f.cc.value = m.cc; // ο κανόνας κοινοποίησης φαίνεται και στο πεδίο
        return m;
      };
      attachPicker(el.querySelector('#cPick'), contactItems, (c) => { if (c.email) f.to.value = [...splitEmails(f.to.value), c.email].join(', '); });
      bind(el, {
        gmail: () => window.open(gmailUrl(cur()), '_blank', 'noopener'),
        device: () => { location.href = mailtoUrl(cur()); },
        async copy() { const { richPlain } = await import('../core/rich.js'); await copyText(richPlain(f.body.value)); toast('Το κείμενο αντιγράφηκε.'); },
        ics: () => download(attach.name, attach.data, 'text/calendar'),
      });
      if (visit) {
        const { mailSheet } = await import('../core/gmail.js'), L = await import('./letters.js');
        const lt = () => sortBy(db.all('letters').filter((l) => l.visit_id === visit.id && l.status === 'ready'), (l) => -(l.protocol_seq || 0))[0];
        const sheet = mailSheet(el, { kind, getMsg: cur, pdfName: lt() ? L.letterFileName(lt()) : 'Επιστολή Επίσκεψης (αρ. πρωτοκόλλου)',
          getPdf: async () => L.letterPdf(await L.ensureVisitLetter(visit)), onSent: () => onSent(cur()) });
        let t = 0; f.addEventListener('input', () => { clearTimeout(t); t = setTimeout(sheet.render, 400); });
      }
      onSubmit(f, async () => { await onSent(cur()); });
    },
  };
}

const ids = (s) => String(s || '').split(/[,\s]+/).map(Number).filter(Boolean);
function briefPage({ query }) {
  const vs = ids(query.ids).map((i) => db.get('visits', i)).filter(Boolean);
  if (!vs.length) return '<h1>Δεν βρέθηκε η επίσκεψη</h1>';
  const r = db.get('reps', vs[0].rep_id);
  if (!r) return '<h1>Η επίσκεψη δεν έχει εκπρόσωπο</h1>';
  const c = repMail(r, vs.filter((v) => Number(v.rep_id) === r.id)), [email] = repContact(r);
  return composePage('Ενημέρωση Εκπροσώπου', { to: email, subject: c.subject, body: c.body }, {
    hint: email ? '' : `Ο ${r.surname} ${r.name} δεν έχει email· συμπληρώστε το εδώ ή στην καρτέλα «Εκπρόσωποι».`, attach: { name: c.icsName, data: c.ics },
    onSent: async () => { await markVisits(c.visits.map((v) => v.id), 'rep', r.id); flash(`Σημειώθηκε η ενημέρωση του ${r.surname} ${r.name}.`); go('/visits'); },
  });
}

// ---- Επιστολή/email μιας Επίσκεψης προς τον Γραμματέα της Στοάς, από τα Πρότυπα Επιστολών:
// ο ίδιος ο ΜΔ → «Επίσημη επίσκεψη του Μεγάλου Διδασκάλου»· άλλος Εκπρόσωπος → «Εκπροσώπηση του Μεγάλου Διδασκάλου»
const repOf = (v) => (v && v.rep_id ? db.get('reps', v.rep_id) : null);
export const isGM = (r) => !!r && !isPast(r) && baseOffices(r).includes('Μέγας Διδάσκαλος');
const visitTpl = (v) => (officialOffice(repOf(v)) ? gmVisitTemplate() : repVisitTemplate());
const visitCtx = (v) => fillContext({ visit: v });
const visitSubject = (v) => fillPlaceholders(visitTpl(v).subject || (officialOffice(repOf(v)) ? GM_VISIT : REP_VISIT).subject, visitCtx(v));
const visitClosing = (v) => visitTpl(v).closing || GM_VISIT.closing;
function visitBody(v, withSignature = true) {
  let b = fillPlaceholders(visitTpl(v).body, visitCtx(v));
  if (withSignature) b += `${/,\s*$/.test(b) ? '\n' : '\n\n'}${visitClosing(v)}\n\n${db.setting('grand_secretary_name') || GS_NAME}\n${db.setting('grand_secretary_title') || GS_TITLE}`;
  return b;
}
// Προς: η Στοά (ο Γραμματέας της)· Κοιν.: η Επαρχιακή Μεγάλη Γραμματεία της Στοάς (στο email και ο Εκπρόσωπος και ο ΜΔ)
function visitRecipients(v) {
  const r = repOf(v);
  return { ...visitRcpt(visitCtx(v)), r, gm: isGM(r), repEmail: visitCtx(v).repEmail || '' };
}
// Θέμα με τον Αρ. Πρωτ. μπροστά (π.χ. «20551 - Επίσημη Επίσκεψη ΜΔ …»), όταν η επιστολή της Επίσκεψης έχει αριθμό
const withProt = (subject, seq) => { const t = String(subject || '').trim(); return !seq || t.startsWith(String(seq)) ? t : `${seq} - ${t}`; };
function notifyPage({ query }) {
  const v = db.get('visits', ids(query.ids)[0]);
  if (!v) return '<h1>Δεν βρέθηκε η επίσκεψη</h1>';
  const g = visitRecipients(v), back = query.back === 'list' ? '#/visits' : `#/visits/edit/${v.id}`;
  const off = officialOffice(g.r);
  return composePage(g.gm ? 'Επίσημη Επίσκεψη του Μεγάλου Διδασκάλου' : off ? `Επίσημη Επίσκεψη του ${off === OFFICIAL_VISITORS[0] ? 'Αναπληρωτή' : 'Βοηθού'} Μεγάλου Διδασκάλου` : 'Εκπροσώπηση του Μεγάλου Διδασκάλου', { to: g.to, cc: g.cc, bcc: bccWithout(db.setting('visit_bcc') || '', g.to, g.cc), subject: withProt(visitSubject(v), visitProtocol(v)), body: withCcUnderGreeting(visitBody(v), g.ccName) }, {
    visit: v, kind: 'general',
    hint: [!g.provMail && 'Η Επαρχία δεν έχει email Επαρχιακής Μ. Γραμματείας (Μητρώα → Επαρχιακές Μεγάλες Στοές) — συμπληρώστε το εδώ.', !g.lodgeMail && 'Η Στοά δεν έχει email (Συμβολικές Στοές → email Στοάς ή Γραμματέα): το email πηγαίνει στην Επαρχιακή Μ. Γραμματεία — ή συμπληρώστε εδώ το email της Στοάς.',
      g.r && !g.gm && !g.repEmail && `Ο εκπρόσωπος ${g.r.surname} ${g.r.name} δεν έχει email — συμπληρώστε το εδώ.`, !g.r && 'Δεν έχει οριστεί εκπρόσωπος.'].filter(Boolean).join(' '),
    back, attach: { name: `episkepsi-${v.lodge_number || 'stoa'}.ics`, data: icsFor([v]) },
    onSent: async () => { await markVisits([v.id], 'prov'); if (g.r && !g.gm) await markVisits([v.id], 'rep', g.r.id); flash((g.r && !g.gm ? 'Σημειώθηκε η ενημέρωση ΕπΜΓρ. και εκπροσώπου' : 'Σημειώθηκε η ενημέρωση της Στοάς') + (g.r && !g.gm ? '.' : '.')); go(back.slice(1)); },
  });
}
// Επιστολή (αρ. πρωτοκόλλου μόλις οριστεί «Έτοιμη») — παράμετροι για τη «Νέα Επιστολή»
export function provinceLetter(v) {
  const g = visitRecipients(v), t = visitTpl(v);
  return { to_name: g.toName, to_email: g.to, cc_email: g.cc, subject: visitSubject(v), body: visitBody(v, false), closing: visitClosing(v), category: 'ΕΠΙΣΚΕΨΗ', template_id: t.id || '', visit_id: v.id, cc_name: g.ccName || '' };
}

// ---- Αναφορά εκπροσώπησης ΜΔ: επίσημη επιστολή της Μεγάλης Γραμματείας προς τους Μεγάλους Αξιωματικούς με το πρόγραμμα
// των επισκέψεων (από σήμερα, κατά ημερομηνία) — μόνο όσες έχουν ορισμένο εκπρόσωπο· όπου «ΟΥΔΕΙΣ» δεν αναφέρεται.
const GMP_SALUTE = 'Σεβασμιώτατοι, Πανσεβάσμιοι, Λίαν Σεβάσμιοι και Σεβάσμιοι Αδελφοί,';
const GMP_TEXT = 'Σας κοινοποιείται το πρόγραμμα των επισκέψεων του Σεβασμιωτάτου Μεγάλου Διδασκάλου, προκειμένου να είστε ενήμεροι και, εφόσον το επιτρέπουν οι υποχρεώσεις σας, να έχετε τη δυνατότητα να τον συνοδεύετε.\n\n'
  + 'Παρακαλείσθε να ενημερώνετε εγκαίρως τον Σεβάσμιο της οικείας Στοάς, εφόσον προτίθεστε να παρευρεθείτε συνοδεύοντας τον Μέγα Διδάσκαλο.';
const MONTH_G = ['Ιανουαρίου', 'Φεβρουαρίου', 'Μαρτίου', 'Απριλίου', 'Μαΐου', 'Ιουνίου', 'Ιουλίου', 'Αυγούστου', 'Σεπτεμβρίου', 'Οκτωβρίου', 'Νοεμβρίου', 'Δεκεμβρίου'];
const longToday = () => { const d = new Date(); return `${d.getDate()} ${MONTH_G[d.getMonth()]} ${d.getFullYear()}`; };
const noRep = (r) => !r || /ουδεις/.test(fold(`${r.surname || ''} ${r.name || ''}`));
// Αριθμός πρωτοκόλλου της επιστολής μιας Επίσκεψης (Έτοιμη): πρώτα όσες φτιάχτηκαν από την Επίσκεψη, αλλιώς επιστολή
// κατηγορίας ΕΠΙΣΚΕΨΗ με τη Στοά (και τον αριθμό της) στο θέμα
const seqOf = (l) => Number(l.protocol_seq) || Number(String(l.protocol_no || '').replace(/\D/g, '')) || 0;
const nrmTxt = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ς/g, 'σ').toUpperCase().replace(/[“”"«»‘’']/g, ' ').replace(/\s+/g, ' ');
const escRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Η επιστολή (έτοιμη, με αρ. πρωτοκόλλου) της επίσκεψης: συνδεδεμένη (visit_id) ή, για παλαιότερες, με το όνομα και τον αριθμό
// της Στοάς στο θέμα ή στο κείμενο· με πολλές, η πιο πρόσφατη πριν από την ημερομηνία της επίσκεψης.
export function visitLetter(v, letters = db.all('letters')) {
  const ready = letters.filter((l) => seqOf(l) && (l.status === 'ready' || l.protocol_seq));
  let xs = ready.filter((l) => l.visit_id === v.id);
  if (!xs.length && v.lodge) {
    const name = new RegExp(`(^|[^Α-ΩA-Z0-9])${escRe(nrmTxt(v.lodge).trim())}([^Α-ΩA-Z0-9]|$)`), no = String(v.lodge_number || '').trim();
    const num = no && new RegExp(`(ΑΡΙΘΜ?\\.?|ΑΡ\\.?|NO\\.?|Ν[ΟO]\\.?|#)\\s*${escRe(no)}(?!\\d)`);
    xs = ready.filter((l) => {
      if (l.visit_id) return false;
      const sub = nrmTxt(l.subject), all = sub + ' ' + nrmTxt(l.body);
      return (name.test(sub) || name.test(all)) && (!num || num.test(all));
    });
    const before = xs.filter((l) => !l.letter_date || !v.visit_date || l.letter_date <= v.visit_date);
    if (before.length) xs = before;
  }
  return sortBy(xs, (l) => -seqOf(l))[0] || null;
}
export const visitProtocol = (v, letters) => { const l = visitLetter(v, letters); return l ? String(seqOf(l)) : ''; };
// Σύνδεσμος της επιστολής: το PDF στο Drive (αν αποθηκεύτηκε) — αλλιώς η επιστολή στην εφαρμογή (για όσους έχουν πρόσβαση)
const APP_URL = 'https://webappngdsib.github.io/NGLG-Grand-Secretary/';
// Δημόσια προεπισκόπηση της επιστολής (programme/letter.html): το έντυπο Α4 χωρίς διευθύνσεις email
const publicLetterUrl = (l) => (l ? `${APP_URL}programme/letter.html?p=${encodeURIComponent(String(seqOf(l)))}` : '');
const ANY_EMAIL = /[^\s<>,;:"'()]+@[^\s<>,;:"'()]+\.[A-Za-z]{2,}/g;
const noEmails = (t) => String(t || '').replace(ANY_EMAIL, '').replace(/[ \t]*(<\s*>|\(\s*\)|[,;:]\s*(?=\n|$))/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
const publicLetterHtml = (l) => letterPaper({ ...l, recipient_name: noEmails(l.recipient_name), cc_name: noEmails(l.cc_name), subject: noEmails(l.subject), body: noEmails(l.body), protocol_seq: seqOf(l) });
export function gmProgrammeRows(frm = today(), to = '') {
  const reps = repMap(), letters = db.all('letters');
  return sortBy(visitsAll().filter((v) => v.visit_date >= (frm || today()) && (!to || v.visit_date <= to) && !noRep(reps[v.rep_id])), 'visit_date', (v) => Number(v.lodge_number) || 0)
    .map((v) => { const l = visitLetter(v, letters); return { v, r: reps[v.rep_id], prot: l ? String(seqOf(l)) : '', letter: l }; });
}
// PDF μίας σελίδας από τη σελίδα Επισκέψεων: Στοές και ημερομηνίες κατά σειρά, με τον εκπρόσωπο· κεφαλίδα ΕΜΣτΕ / Μεγάλη Γραμματεία,
// στο τέλος ο Μέγας Γραμματεύς (όπως το τρέχον φίλτρο της σελίδας)
export function visitsListPaper(list, reps = repMap(), query = {}) {
  const rows = sortBy(list, 'visit_date', (v) => Number(lodgeNoKey(v.lodge_number)) || 1e9);
  const who = (v) => { const r = reps[v.rep_id]; return isNobody(v) ? 'ΟΥΔΕΙΣ' : !r ? '<span class="muted">— (χωρίς εκπρόσωπο)</span>' : isGM(r) ? '<b>Ο Μέγας Διδάσκαλος (αυτοπροσώπως)</b>' : esc(repFull(r)); };
  const d = (iso) => { const x = parseIso(iso); return x ? `<b>${esc(fmtDate(iso))}</b> <small>${esc(DAYS[x.getDay()])}</small>` : esc(iso); };
  const span = rows.length ? `${fmtDate(rows[0].visit_date)} – ${fmtDate(rows[rows.length - 1].visit_date)}` : '';
  const sub = [span, query.prov || '', query.q ? `«${query.q}»` : ''].filter(Boolean).join(' · ');
  const dense = rows.length > 24 ? (rows.length > 40 ? ' vl-dense2' : ' vl-dense') : '';
  return `<article class="paper report gmprog vlist${dense}">${letterhead()}<div class="gmp-office">ΜΕΓΑΛΗ ΓΡΑΜΜΑΤΕΙΑ</div>
<div class="gmp-meta">Εν Αθήναις, ${esc(longToday())}</div>
<p class="gmp-subject"><b>Θέμα:</b> Πρόγραμμα Εργασιών Στοών — Επισκέψεις και εκπρόσωποι του Σεβασμιωτάτου Μεγάλου Διδασκάλου${sub ? ` <small>(${esc(sub)})</small>` : ''}</p>
${rows.length ? `<table class="gmp-table"><thead><tr><th class="n">Α/Α</th><th>Ημερομηνία</th><th>Στοά</th><th>Επαρχία</th><th>Εκπρόσωπος</th></tr></thead><tbody>${rows.map((v, i) => `<tr><td class="n">${i + 1}</td><td class="d">${d(v.visit_date)}</td><td class="l"><b>«${esc(v.lodge || '')}»</b>${v.lodge_number ? ` <small>υπ’ αριθ. ${esc(v.lodge_number)}</small>` : ''}${kindOf(v) !== 'ΕΓΚΑΤΑΣΤΑΣΗ ΣΕΒ' ? ` <small>· ${esc(kindOf(v))}</small>` : ''}</td><td class="p">${esc(v.province || '')}</td><td class="r">${who(v)}</td></tr>`).join('')}</tbody></table>`
    : '<p class="gmp-p muted"><i>Δεν υπάρχουν επισκέψεις.</i></p>'}
<div class="gmp-sign"><img class="signature-img" src="${IMG.signature}" alt=""><div class="signature-line"></div><div>Ο ${esc(db.setting('grand_secretary_title') || GS_TITLE)}</div><b>${esc(db.setting('grand_secretary_name') || GS_NAME)}</b></div></article>`;
}
function gmProgrammePaper(rows, { showRep = true } = {}) {
  const d = (iso) => { const x = parseIso(iso); return x ? `<b>${esc(fmtDate(iso))}</b><small>${esc(DAYS[x.getDay()])}</small>` : esc(iso); };
  const who = (r) => (isGM(r) ? '<b>Ο Μέγας Διδάσκαλος</b>' : `${esc(repFull(r))}`);
  const body = rows.map(({ v, r, prot, letter }, i) => `<tr><td class="n">${i + 1}</td><td class="d">${d(v.visit_date)}</td><td class="l"><b>«${esc(v.lodge || '')}»</b>${v.lodge_number ? `<small>υπ’ αριθ. ${esc(v.lodge_number)}</small>` : ''}</td>`
    + `<td class="p">${esc(v.province || '')}</td>${showRep ? `<td class="r">${who(r)}</td>` : ''}<td class="pr">${prot ? `<a href="#/letters/${letter.id}/preview" title="Άνοιγμα της επιστολής">${esc(prot)}</a>` : '—'}</td></tr>`).join('');
  return `<article class="paper report gmprog">${letterhead()}<div class="gmp-office">ΜΕΓΑΛΗ ΓΡΑΜΜΑΤΕΙΑ</div>
<div class="gmp-meta">Εν Αθήναις, ${esc(longToday())}</div>
<p class="gmp-subject"><b>Θέμα:</b> Πρόγραμμα επισκέψεων του Σεβασμιωτάτου Μεγάλου Διδασκάλου</p>
<p class="gmp-salute">${esc(GMP_SALUTE)}</p>${GMP_TEXT.split('\n\n').map((t) => `<p class="gmp-p">${esc(t)}</p>`).join('')}
${rows.length ? `<table class="gmp-table"><thead><tr><th class="n">Α/Α</th><th>Ημερομηνία</th><th>Στοά</th><th>Επαρχία</th>${showRep ? '<th>Εκπρόσωπος</th>' : ''}<th>Αρ. Πρωτ.</th></tr></thead><tbody>${body}</tbody></table>`
    : '<p class="gmp-p muted"><i>Δεν έχουν οριστεί επισκέψεις για το διάστημα αυτό.</i></p>'}
<p class="gmp-close">${esc(GS_CLOSING)}</p>
<div class="gmp-sign"><img class="signature-img" src="${IMG.signature}" alt=""><div class="signature-line"></div><b>${esc(db.setting('grand_secretary_name') || GS_NAME)}</b><div>${esc(db.setting('grand_secretary_title') || GS_TITLE)}</div></div></article>`;
}
// ---- Δημόσια σελίδα του προγράμματος (programme/): η εφαρμογή γράφει το πρόγραμμα στα δεδομένα (files/public/programme.json)
// μετά από κάθε αλλαγή Επισκέψεων/Εκπροσώπων· η δημοσίευση (GitHub Pages) το παίρνει από εκεί. Μόνο όσα δείχνει η αναφορά.
export const PUBLIC_PROGRAMME_URL = 'https://webappngdsib.github.io/NGLG-Grand-Secretary/programme/';
// «done»: η Επίσκεψη έχει ολοκληρωθεί — εκπρόσωπος και επιστολή με αριθμό πρωτοκόλλου· δεν εκκρεμεί στη σελίδα Δηλώσεων
export function publicProgramme() {
  return { title: 'Πρόγραμμα επισκέψεων του Σεβασμιωτάτου Μεγάλου Διδασκάλου', salute: GMP_SALUTE, text: GMP_TEXT, closing: GS_CLOSING,
    signer: db.setting('grand_secretary_name') || GS_NAME, signer_title: db.setting('grand_secretary_title') || GS_TITLE, organization: db.setting('organization_name') || '',
    letters: Object.fromEntries(gmProgrammeRows(today()).filter((x) => x.letter).map(({ letter }) => [String(seqOf(letter)), { html: publicLetterHtml(letter), pdf: letter.drive_pdf || '' }])),
    rows: gmProgrammeRows(today()).map(({ v, r, prot, letter }) => ({ protocol: prot, letter_url: publicLetterUrl(letter), date: v.visit_date, lodge: v.lodge || '', no: String(v.lodge_number || ''), province: v.province || '', rep: isGM(r) ? 'Ο Μέγας Διδάσκαλος' : repFull(r), gm: isGM(r) ? 1 : 0, id: meetingIdOf(v), kind: kindOf(v), ...(prot ? { done: 1 } : { need: ['protocol'] }) })) };
}
// ---- Ενιαία δομή Επισκέψεων: οι Εργασίες της σελίδας Δηλώσεων (declarations/) είναι οι ίδιες οι Επισκέψεις της εφαρμογής.
// Κωδικός Εργασίας (κοινός με τις δηλώσεις και τις αποφάσεις του ΜΔ): «l<αρ. Στοάς>_<ΕΕΕΕΜΜΗΗ>».
export const meetingIdOf = (v) => `l${String(lodgeNoKey(v.lodge_number) || 'x').toLowerCase().replace(/φ/g, 'f').replace(/[^a-z0-9]/g, '')}_${String(v.visit_date || '').replace(/-/g, '')}`.slice(0, 40);
export const MEETINGS_AHEAD = 120; // ημέρες: οι Εργασίες που δηλώνονται
export function publicMeetings(frm = today()) {
  return visitsAll().filter((v) => v.visit_date >= frm && v.visit_date <= addDays(frm, MEETINGS_AHEAD)).map((v) => {
    const d = parseIso(v.visit_date);
    return { kind: kindOf(v), id: meetingIdOf(v), date: `${DAYS[d.getDay()]} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`, name: v.lodge || '', no: String(v.lodge_number || ''), prov: v.province || '' };
  });
}
// Κατάλογος Μεγάλων Αξιωματικών για τη σελίδα Δηλώσεων — από την Επετηρίδα της εφαρμογής (όχι χωριστή λίστα):
// τάξη προβαδίσματος (Σύνταγμα, άρθρο 5), μέσα στο ίδιο αξίωμα ο αρχαιότερος πρώτος· χωρίς όσους «Μετέστη».
const SAME_TIER = (t) => t.replace(/^(Πρώην )?(Επαρχιακός|Περιφερειακός) Μέγας Διδάσκαλος$/, '$1Επαρχιακός ή Περιφερειακός Μέγας Διδάσκαλος');
// Θέση προβαδίσματος ενός αξιώματος σε οποιαδήποτε γραφή («Ο Αναπληρωτής Μέγας Διδάσκαλος», «ΠρΑ'ΜΕπ», «Πρώην Επαρχιακός ΜΔ Αθηνών»)
const precOf = (t) => { const p = parseRank(String(t || '').replace(/Επαρχιακός ή Περιφερειακός/, 'Επαρχιακός')); return p ? precedenceOf(p.office) : null; };
const officeName = (t) => { const p = parseRank(t); return p ? p.office : String(t || '').trim(); };
// Ανώτατο αξίωμα μιας γραμμής της Επετηρίδας: τίτλος, «Ανώτατο αξίωμα / βαθμός», οι άλλες γραμμές του ίδιου αδελφού
// και τα αξιώματα του Μητρώου (Διατάγματα/εισαγωγές· όσα δεν είναι εν ενεργεία μετρούν ως «Πρώην»)
function highestOf(x, titlePrec) {
  const r = x.r, mid = r.member_id || (r.member_id == null && r.full_name ? matchName(String(r.full_name).replace(/\(.*?\)/g, ' ').replace(/\s+του\s+\S+\s*$/i, ' ')) : null);
  let best = { prec: titlePrec ?? precOf(x.title) ?? 9999, highest: x.title };
  const consider = (text, former) => {
    const p = parseRank(text); if (!p) return;
    const office = former && !p.former ? 'Πρώην ' + p.office : p.office, n = precedenceOf(office);
    if (n != null && n < best.prec) best = { prec: n, highest: office };
  };
  const same = (e) => officeName(e.rank) === officeName(e.title); // «Ανώτατο αξίωμα» ίδιο με τον τίτλο = εν ενεργεία· αλλιώς «Πρώην»
  consider(r.rank, !same(r));
  if (mid) {
    const k = canonicalId(mid), act = hasActiveList();
    for (const e of epeteiridaOf(mid)) if (e !== r) { consider(e.title, false); consider(e.rank, !same(e)); }
    for (const o of db.all('member_degrees_offices')) if (o.member_id && canonicalId(o.member_id) === k && o.office) consider(o.office, !isCurrentRecord(o, act));
  }
  if (best.highest !== x.title) best.highest = officeName(best.highest);
  return best;
}
export function publicOfficers() {
  const fix = (t) => String(t || '').replace(/Αντικαταστάτης Μέγας Διδάσκαλος/g, 'Αναπληρωτής Μέγας Διδάσκαλος').replace(/\s+/g, ' ').trim();
  const rows = epeteiridaAll().filter((r) => String(r.full_name || '').trim() && String(r.title || '').trim() && !/Μετέστη/i.test(r.current || '') && !isDeceased(r.member_id ? db.get('member_registry', r.member_id) : null)).map((r) => {
    const title = fix(r.title), y = (String(r.current || '').match(/\/\s*((?:19|20)\d{2})/) || [])[1];
    return { r, aa: Number(r.aa) || 0, title, name: String(r.full_name).replace(/\s+/g, ' ').trim(), year: (Number(r.active) && fix(r.rank) !== title && y ? Number(y) : Number(r.decree_year)) || null, province: r.province || '' };
  });
  // σειρά αξιωμάτων: όπως στην Επετηρίδα (Α/Α = Τάξις και Προβάδισμα του Συντάγματος) — η πρώτη εμφάνιση κάθε αξιώματος
  const tier = new Map(); for (const x of sortBy(rows, 'aa')) if (!tier.has(SAME_TIER(x.title))) tier.set(SAME_TIER(x.title), tier.size);
  // κάθε τίτλος → θέση προβαδίσματος του Συντάγματος (αξιώματα εκτός τάξης: αμέσως μετά το προηγούμενο της Επετηρίδας)
  const tierPrec = new Map(); let last = 0;
  for (const [t, i] of [...tier.entries()].sort((a, b) => a[1] - b[1])) { const p = precOf(t); last = p != null ? p : last + 0.001; tierPrec.set(t, last); }
  for (const x of rows) Object.assign(x, highestOf(x, tierPrec.get(SAME_TIER(x.title))));
  // Προβάδισμα: το ΑΝΩΤΑΤΟ αξίωμα κάθε αδελφού (Επετηρίδα + Μητρώο/Διατάγματα), όχι μόνο το τρέχον
  const sorted = sortBy(rows, (x) => x.prec, (x) => tier.get(SAME_TIER(x.title)), (x) => (x.year == null ? 1 : 0), (x) => x.year || 0, 'aa');
  const dup = new Set(sorted.map((x) => fold(x.name)).filter((k, i, a) => a.indexOf(k) !== i));
  return sorted.map((x, i) => ({ rank: i + 1, name: x.name, title: x.title, year: x.year, group: SAME_TIER(x.title), ...(x.highest && x.highest !== x.title ? { highest: x.highest } : {}), ...(dup.has(fold(x.name)) && x.province ? { note: x.province } : {}) }));
}
let publishing = null;
// Δημόσια αρχεία (μέσω της δημοσίευσης GitHub Pages): programme.json (πρόγραμμα με εκπροσώπους) και meetings.json (Εργασίες για δηλώσεις)
export async function publishProgramme(force = false) {
  if (publishing || !db.backend) return publishing;
  publishing = (async () => {
    const officers = publicOfficers();
    const files = { 'public/programme.json': publicProgramme(), 'public/meetings.json': { meetings: publicMeetings() }, ...(officers.length >= 20 ? { 'public/officers.json': { officers } } : {}) }, dec = new TextDecoder(), changed = {};
    for (const [path, data] of Object.entries(files)) {
      let cur = null;
      try { const b = await db.file(path); cur = b ? JSON.parse(dec.decode(b)) : null; } catch { cur = null; }
      if (force || !cur || JSON.stringify({ ...cur, updated_at: 0 }) !== JSON.stringify({ ...data, updated_at: 0 })) changed[path] = JSON.stringify({ ...data, updated_at: new Date().toISOString() }, null, 1);
    }
    if (!Object.keys(changed).length) return false;
    await db.save('Δημόσιο πρόγραμμα επισκέψεων: ενημέρωση', (tx) => { for (const [path, json] of Object.entries(changed)) tx.putFile(path, new TextEncoder().encode(json)); });
    return true;
  })().finally(() => { publishing = null; });
  return publishing;
}
let firstPublish = true;
db.on((ev) => {
  // με το άνοιγμα της εφαρμογής: το δημόσιο πρόγραμμα ευθυγραμμίζεται με τα τρέχοντα δεδομένα (μόνο αν άλλαξε κάτι)
  if (ev.type === 'refresh' && firstPublish && db.backend && db.backend.kind === 'github') { firstPublish = false; setTimeout(() => publishProgramme().catch((e) => console.warn('Δημόσιο πρόγραμμα:', e)), 1500); }
  if (ev.type === 'saved' && !/^Δημόσιο πρόγραμμα/.test(ev.message || '') && (ev.tables || []).some((t) => ['visits', 'reps', 'epeteirida', 'member_registry', 'letters', 'member_degrees_offices'].includes(t))) {
    setTimeout(() => publishProgramme().catch((e) => console.warn('Δημόσιο πρόγραμμα:', e)), 400);
  }
});

function gmProgrammePage({ query }) {
  const frm = query.frm || today(), to = query.to || '', showRep = query.rep !== '0', rows = gmProgrammeRows(frm, to);
  const title = `ANAFORA-EKPROSOPISIS-MD_${frm}${to ? '_' + to : ''}`;
  return {
    title: 'Αναφορά εκπροσώπησης ΜΔ',
    html: `<div class="noprint"><h1>📋 Αναφορά εκπροσώπησης ΜΔ</h1><p class="muted">Επίσημη επιστολή της Μεγάλης Γραμματείας με το πρόγραμμα των επισκέψεων, από σήμερα και μετά, κατά ημερομηνία — μόνο όσες έχουν ορισμένο εκπρόσωπο (όπου «ΟΥΔΕΙΣ» δεν αναφέρεται).</p>
<form class="filters" id="gmpf"><label>Από<input type="date" name="frm" value="${esc(frm)}" min="${today()}"></label><label>Έως<input type="date" name="to" value="${esc(to)}"></label>
<label class="chk"><input type="checkbox" name="rep" value="1"${showRep ? ' checked' : ''}> Στήλη «Εκπρόσωπος»</label><button>Ενημέρωση</button></form>
<div class="toolbar"><button class="btn primary" data-act="print">⬇ PDF / Εκτύπωση</button><span class="muted" style="align-self:center">${rows.length} επισκέψεις</span></div>
<div class="card gmp-public"><b>🌐 Δημόσια σελίδα (χωρίς σύνδεση, ενημερώνεται αυτόματα)</b><br><a href="${PUBLIC_PROGRAMME_URL}" target="_blank" rel="noopener">${PUBLIC_PROGRAMME_URL}</a>
<div class="toolbar" style="margin-top:8px"><a class="btn wa-btn" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent('Πρόγραμμα επισκέψεων του Σεβασμιωτάτου Μεγάλου Διδασκάλου: ' + PUBLIC_PROGRAMME_URL)}">WhatsApp: αποστολή συνδέσμου</a>
<button class="btn" data-act="copyPub">📋 Αντιγραφή συνδέσμου</button><button class="btn" data-act="publish">📢 Ενημέρωση τώρα</button></div>
<small class="muted">Κάθε αλλαγή σε Επισκέψεις ή Εκπροσώπους δημοσιεύεται μόνη της· η σελίδα ανανεώνεται μέσα σε λίγα λεπτά. Δείχνει μόνο ημερομηνία, Στοά, Επαρχία και εκπρόσωπο — όχι email ή τηλέφωνα.</small></div><div class="mailsheet"></div></div>
<div class="print-area">${gmProgrammePaper(rows, { showRep })}</div>`,
    async mount(el) {
      onSubmit(el.querySelector('#gmpf'), (d) => go('/visits/gm-programme', { frm: d.frm < today() ? today() : d.frm, to: d.to || '', rep: d.rep ? '1' : '0' }));
      bind(el, { print: () => printPaper(title),
        async copyPub() { await copyText(PUBLIC_PROGRAMME_URL); toast('Ο σύνδεσμος αντιγράφηκε.'); },
        async publish() { await publishProgramme(true); toast('Το πρόγραμμα στάλθηκε για δημοσίευση· η δημόσια σελίδα ενημερώνεται μέσα σε λίγα λεπτά.'); } });
      publishProgramme().catch(() => {});
      const { mailSheet } = await import('../core/gmail.js');
      mailSheet(el, { kind: 'general', pdfName: title, getMsg: () => ({ to: '', cc: '', bcc: db.setting('visit_bcc') || '', subject: 'Πρόγραμμα επισκέψεων του Σεβασμιωτάτου Μεγάλου Διδασκάλου',
        body: `${GMP_SALUTE}\n\n${GMP_TEXT}\n\nΣυνημμένο: το πρόγραμμα των επισκέψεων.\n\n${gsSignatureText()}` }),
        getPdf: async () => ({ blob: await (await import('../core/pdf.js')).paperPdf(el.querySelector('.print-area .paper'), { title }), name: title + '.pdf' }) });
    },
  };
}

const pubRows = (prov, frm, to) => visitsAll().filter((v) => v.province === prov && (!frm || v.visit_date >= frm) && (!to || v.visit_date <= to));
function publishPage({ query }) {
  const provs = provincialChoices(), prov = provs.includes(query.prov) ? query.prov : provs[0] || '', frm = query.frm || today(), to = query.to || '';
  const rows = pubRows(prov, frm, to), miss = provinceMissing(prov), p = provinceByShort(prov), reps = repMap();
  const by = {};
  for (const v of rows) if (reps[v.rep_id]) (by[v.rep_id] ||= []).push(v);
  const repRows = Object.entries(by).map(([rid, vs]) => { const r = reps[rid], [email] = repContact(r), done = vs.every(repNotified);
    return [`<b>${esc(r.surname)} ${esc(r.name)}</b>`, vs.length, esc(email || 'χωρίς email'), `${done ? '<span class="vok">✓ ενημερώθηκε</span> ' : ''}<a class="btn small${done ? '' : ' primary'}" href="#/visits/brief?ids=${vs.map((v) => v.id).join(',')}">✉ Email εκπροσώπου</a>`]; });
  const qs = new URLSearchParams({ prov, frm, to, missing: query.missing || '' }).toString();
  return {
    title: 'Ενημέρωση Επαρχίας',
    html: `${visitsFlow(4)}<h1>Ενημέρωση Επαρχίας</h1>${notice(query.msg)}<form class="card filters vfilters f4" id="flt"><select name="prov">${provs.map((x) => `<option${x === prov ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>
<input type="date" name="frm" value="${esc(frm)}"><input type="date" name="to" value="${esc(to)}"><label><input type="checkbox" name="missing"${query.missing ? ' checked' : ''}> Και Στοές χωρίς ημερομηνία</label><button>Προβολή</button></form>
<div class="card"><p style="margin-top:0">${p && p.email ? `Προς: ${esc(provTitle(p) || 'Γραμματεία')} — <b>${esc(p.email)}</b>` : 'Η Επαρχία δεν έχει email Γραμματείας (Μητρώα → Επαρχιακές Μεγάλες Στοές).'}</p>
<p>${rows.length} ${rows.length === 1 ? 'Εγκατάσταση' : 'Εγκαταστάσεις'} · ${miss.length} Στοές χωρίς ημερομηνία</p>
${table(['Ημερομηνία', 'Στοά', 'Τόπος', 'Εκπρόσωπος ΜΔ'], rows.map((v) => [esc(dayStr(v.visit_date)), `${esc(v.lodge)} ${v.lodge_number ? 'Αρ. ' + esc(v.lodge_number) : ''}`, esc(v.location || '—'),
  (reps[v.rep_id] ? esc(repFull(reps[v.rep_id])) : isNobody(v) ? '<b>ΟΥΔΕΙΣ</b>' : '<span class="vwarn">Δεν έχει οριστεί</span>') + (repNotified(v) ? ' <span class="vok">✓ ενημ.</span>' : '') + (provNotified(v) ? ' <span class="vok">✓ Επαρχία</span>' : '')]), 'Δεν υπάρχουν Εγκαταστάσεις σε αυτό το διάστημα.')}
<div class="toolbar"><a class="btn primary" href="#/visits/publish/compose?${qs}">Email προς Επαρχιακό Γραμματέα</a></div></div>
<div class="card"><h3 style="margin-top:0">Ενημέρωση εκπροσώπων</h3><p class="muted">Ένα email ανά εκπρόσωπο με όλες τις Εγκαταστάσεις του στο διάστημα και πρόσκληση ημερολογίου.</p>
${repRows.length ? table(['Εκπρόσωπος', 'Εγκαταστάσεις', 'Email', 'Ενέργειες'], repRows) : '<p>Δεν έχουν οριστεί εκπρόσωποι σε αυτό το διάστημα.</p>'}</div>`,
    mount(el) { onSubmit(el.querySelector('#flt'), (d) => go('/visits/publish', { ...d, missing: d.missing ? '1' : '' })); },
  };
}
function publishCompose({ query }) {
  const rows = pubRows(query.prov, query.frm, query.to), miss = query.missing ? provinceMissing(query.prov) : [], p = provinceByShort(query.prov);
  if (!rows.length && !miss.length) return '<h1>Δεν υπάρχουν Εγκαταστάσεις για αποστολή σε αυτό το διάστημα.</h1><p><a href="#/visits/publish">← Επιστροφή</a></p>';
  return composePage('Ενημέρωση Επαρχίας', { to: (p || {}).email || '', subject: PUB_SUBJECT, body: provinceMail(p, rows, miss) }, {
    hint: p && p.email ? '' : 'Η Επαρχία δεν έχει email Γραμματείας — συμπληρώστε το εδώ.', back: '#/visits/publish',
    onSent: async () => { await markVisits(rows.map((v) => v.id), 'prov'); flash('Σημειώθηκε η ενημέρωση της Επαρχίας.'); go('/visits', { prov: query.prov }); },
  });
}

function reportPage({ query }) {
  const frm = query.frm || today(), to = query.to || '', prov = query.prov || '', reps = repMap();
  const rows = visitsAll().filter((v) => (!frm || v.visit_date >= frm) && (!to || v.visit_date <= to) && (!prov || v.province === prov));
  const groups = {};
  for (const v of rows) (groups[v.visit_date.slice(0, 7)] ||= []).push(v);
  const letters = db.all('letters');
  // Αρ. πρωτοκόλλου της επιστολής της Επίσκεψης και αν στάλθηκε email (επιστολή «σταλμένη» ή ενημέρωση Επαρχίας / εκπροσώπου)
  const protoCell = (v) => { const l = visitLetter(v, letters); return l ? `<a href="#/letters/${l.id}"><b class="official-number">${esc(String(seqOf(l)))}</b></a>` : '<span class="muted">—</span>'; };
  const mailCell = (v) => {
    const l = visitLetter(v, letters), at = (l && l.sent_at) || (provNotified(v) && v.prov_notified_at) || '';
    const who = [l && l.sent_at ? 'επιστολή' : '', provNotified(v) ? 'Επαρχία' : '', repNotified(v) ? 'εκπρόσωπος' : ''].filter(Boolean);
    return who.length ? `<span class="vok">✓ Στάλθηκε${at ? ' ' + esc(fmtDate(String(at).slice(0, 10))) : ''}</span><br><small class="muted">${esc(who.join(' · '))}</small>` : '<span class="vwarn">Όχι</span>';
  };
  const tbl = `<table><thead><tr><th>Ημερομηνία</th><th>Στοά</th><th>Τόπος · Επαρχία</th><th>Εκπρόσωπος</th><th>Αρ. Πρωτ.</th><th>Email</th></tr></thead><tbody>${Object.entries(groups).map(([k, items]) => `<tr><td colspan="6" style="background:#e7ecf8;color:#1f3f8f;font-weight:bold">${esc(grUpper(monthTitle(k)))} · ${items.length}</td></tr>` + items.map((v) => {
    const r = reps[v.rep_id];
    return `<tr><td>${esc(dayStr(v.visit_date))}</td><td><b>${esc(v.lodge)}</b>${v.lodge_number ? ' Αρ. ' + esc(v.lodge_number) : ''}${v.notes ? `<br><small class="muted">${esc(v.notes)}</small>` : ''}</td><td>${esc(v.location || '—')}<br><small class="muted">${esc(v.province || '')}</small></td>
<td>${r ? esc(repLabel(r)) + (firstOffice(r) ? `<br><small class="muted">${esc(firstOffice(r))}</small>` : '') : isNobody(v) ? '<b>ΟΥΔΕΙΣ</b>' : '<span class="vwarn">Δεν έχει οριστεί</span>'}</td><td>${protoCell(v)}</td><td>${mailCell(v)}</td></tr>`; }).join('')).join('') || '<tr><td colspan="6">Καμία επίσκεψη στο διάστημα αυτό.</td></tr>'}</tbody></table>`;
  const rng = (frm ? 'Από ' + fmtDate(frm) : 'Όλες οι ημερομηνίες') + (to ? ' έως ' + fmtDate(to) : '') + ' · ' + (prov || 'Όλες οι Επαρχίες') + ` · ${rows.length} επισκέψεις`;
  return {
    title: 'Αναφορά επισκέψεων',
    html: `${visitsFlow(5)}<div class="noprint"><h1>Αναφορά επισκέψεων</h1><form class="card filters vfilters f3" id="flt"><input type="date" name="frm" value="${esc(frm)}"><input type="date" name="to" value="${esc(to)}">
<select name="prov"><option value="">Όλες οι Επαρχίες</option>${provincialChoices().map((p) => `<option${p === prov ? ' selected' : ''}>${esc(p)}</option>`).join('')}</select><button>Προβολή</button></form>
<div class="toolbar"><button class="btn primary" data-act="print">⬇ PDF / Εκτύπωση (A4)</button><a class="btn" href="#/visits">Επισκέψεις</a></div></div>
<div class="print-area">${reportPaper('Πρόγραμμα Επισκέψεων στις Στοές', rng, tbl)}</div>`,
    mount(el) { onSubmit(el.querySelector('#flt'), (d) => go('/visits/report', d)); bind(el, { print: () => printPaper(`programma-episkepseon-${frm}${to ? '_' + to : ''}`) }); },
  };
}

// Πίνακας από Excel (ΝΟ, ΣΤΟΑ, Ημερ.Εγκ, Ώρα, Νέος ΣΔ, Τόπος …): μία Εγκατάσταση ανά γραμμή· γραμμές χωρίς ημερομηνία παραλείπονται.
export function parseVisitTable(input) {
  const K = (x) => fold(String(x || '')).replace(/[^\p{L}\p{N}]/gu, '');
  let rows = Array.isArray(input) ? input : parsePasted(input);
  const hi = rows.findIndex((r) => r.some((c) => K(c).startsWith(K('Ημερ'))));
  if (hi > 0) rows = rows.slice(hi);
  const h = (rows[0] || []).map(K), col = (...ks) => h.findIndex((x) => ks.some((k) => x.startsWith(K(k))));
  const ci = { no: col('ΝΟ', 'Αριθμός', 'Αρ', 'No', 'Number'), lodge: col('ΣΤΟΑ', 'Στοά', 'Όνομα'), date: col('Ημερ', 'Ημερομηνία', 'Date'), time: col('Ώρα', 'Ωρα', 'Time'),
    master: col('Νέος', 'ΝέοςΣΔ', 'Νέος Σεβάσμιος'), place: col('Τόπος', 'Χώρος', 'Location'), note: col('Σημειώσεις', 'Σημείωση', 'Notes') };
  if (ci.date < 0 || (ci.no < 0 && ci.lodge < 0)) return null;
  const out = [], skipped = [];
  for (const r of rows.slice(1)) {
    const v = (k) => (ci[k] >= 0 ? String(r[ci[k]] ?? '').trim() : '');
    const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(v('date'));
    const m = iso ? [null, iso[3], iso[2], iso[1]] : /(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{2,4})/.exec(v('date'));
    if (!m) { if (v('no') || v('lodge')) skipped.push(`${v('no')} ${v('lodge')}`.trim()); continue; }
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3], d = new Date(y, +m[2] - 1, +m[1]);
    if (d.getMonth() !== +m[2] - 1) { skipped.push(`${v('no')} ${v('lodge')}: ${v('date')}`); continue; }
    const reg = (v('no') && lodgeByNumber(v('no'))) || (/ΦΟΙΝΙΞ/.test(grUpper(v('lodge'))) && lodgeByNumber('Φ')) || null;
    let place = v('place'), note = v('note');
    if (!place && /^Τεκτονικ\S* Μέγαρ\S* [^.]+\.?$/.test(note)) { place = note.replace(/\.$/, ''); note = ''; }
    const notes = [v('time') && `Ώρα ${v('time')}`, v('master') && `Νέος Σεβάσμιος: ${v('master')}`, note].filter(Boolean).join(' · ');
    out.push({ visit_date: isoDate(d), lodge: reg ? reg.name : cleanLodgeName(v('lodge')), lodge_number: reg ? String(reg.number) : lodgeNoKey(v('no')), location: place || (reg || {}).meeting_place || '',
      province: (reg || {}).provincial || '', rep_id: null, notes });
  }
  return { out, skipped };
}

function importPage() {
  return {
    title: 'Επικόλληση επισκέψεων',
    html: `<h1>Επικόλληση λίστας επισκέψεων</h1><form class="card" id="imf"><p>Μία επίσκεψη ανά γραμμή, π.χ. «Σάββατο 17/10/2026 Σ.Σ. Διώνη Υπ' Αρ 32 Τεκτονικόν Μέγαρον Ιωαννίνων».
Τα «Σ.Σ.» και «Υπ' Αρ» αφαιρούνται αυτόματα· με τον αριθμό συμπληρώνονται από τις Συμβολικές Στοές το όνομα, η Επαρχία και ο τόπος.</p>
<p>Ή επικολλήστε <b>πίνακα από Excel</b> μαζί με τη γραμμή επικεφαλίδων, π.χ. <b>ΝΟ, ΣΤΟΑ, Ημερ.Εγκ, Ώρα, Νέος ΣΔ</b>. Στοές χωρίς ημερομηνία παραλείπονται· Εγκαταστάσεις που υπάρχουν ήδη (ίδια Στοά, ίδια ημερομηνία) δεν διπλασιάζονται.</p><textarea name="text"></textarea><label style="margin-top:10px">ή αρχείο Excel (π.χ. Πίνακας Εγκαταστάσεων)</label><input type="file" name="file" accept=".xlsx,.xls,.csv">
<div class="toolbar"><button class="btn primary">Εισαγωγή</button><a class="btn" href="#/visits">Άκυρο</a></div></form>`,
    mount(el) {
      onSubmit(el.querySelector('#imf'), async (d, _, form) => {
        if (!d.text.trim() && !(d.file && d.file.size)) throw new Error('Επικολλήστε τη λίστα ή επιλέξτε αρχείο Excel.');
        const tbl = d.file && d.file.size ? parseVisitTable((await readXlsx(d.file))[0].rows) : d.text.includes('\t') ? parseVisitTable(d.text) : null;
        if (d.file && d.file.size && !tbl) throw new Error('Δεν βρέθηκαν στήλες Στοάς/Αριθμού και Ημερομηνίας στο αρχείο.');
        if (tbl) {
          const have = new Set(db.all('visits').map((v) => `${lodgeNoKey(v.lodge_number)}|${v.visit_date}`));
          const add = tbl.out.filter((v) => !have.has(`${lodgeNoKey(v.lodge_number)}|${v.visit_date}`));
          if (add.length) await db.save(`Εγκαταστάσεις: επικόλληση ${add.length}`, (tx) => add.forEach((v) => tx.insert('visits', v)));
          flash(`Προστέθηκαν ${add.length} Εγκαταστάσεις${tbl.out.length - add.length ? `, ${tbl.out.length - add.length} υπήρχαν ήδη` : ''}${tbl.skipped.length ? `· ${tbl.skipped.length} Στοές χωρίς ημερομηνία παραλείφθηκαν` : ''}.`);
          go('/visits'); return;
        }
        const ok = [], bad = [];
        for (const line of d.text.split('\n').map((x) => x.trim()).filter(Boolean)) { const v = parseVisitLine(line); if (v) ok.push(v); else bad.push(line); }
        if (ok.length) await db.save(`Επισκέψεις: επικόλληση ${ok.length}`, (tx) => ok.forEach((v) => tx.insert('visits', v)));
        if (bad.length) { form.text.value = bad.join('\n'); toast(`Προστέθηκαν ${ok.length}. Δεν αναγνωρίστηκαν ${bad.length} γραμμές — διορθώστε και ξαναπατήστε «Εισαγωγή».`, 'error'); return; }
        flash(`Προστέθηκαν ${ok.length} επισκέψεις.`); go('/visits');
      });
    },
  };
}

// ---------------------------------------------------------------- Εκπρόσωποι
function ranksPage() {
  const rm = rankmap(), offices = [...new Set([...db.all('reps').flatMap(baseOffices), ...Object.keys(REP_DEFAULT_RANKS)])].sort((a, b) => fold(a).localeCompare(fold(b)));
  return {
    title: 'Βαθμοί ανά αξίωμα',
    html: `<h1>Βαθμοί ανά αξίωμα</h1><div class="card">Ο βαθμός κάθε εκπροσώπου προκύπτει από το αξίωμά του· με περισσότερα αξιώματα ισχύει ο υψηλότερος. Βαθμός που ορίζεται χειροκίνητα στον εκπρόσωπο υπερισχύει.</div>
<form id="rf">${table(['Αξίωμα', 'Βαθμός'], offices.map((o) => [esc(o), `<select name="${esc(o)}">${REP_RANKS.map((x, i) => `<option value="${i}"${(rm[o] ?? REP_DEFAULT_RANKS[o] ?? 0) === i ? ' selected' : ''}>${x}</option>`).join('')}</select>`]))}
<div class="toolbar"><button class="btn primary">💾 Αποθήκευση</button><a class="btn" href="#/reps">Άκυρο</a></div></form>`,
    mount(el) {
      onSubmit(el.querySelector('#rf'), async (d) => {
        const out = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, Number(v)]).filter(([k, v]) => (REP_DEFAULT_RANKS[k] ?? 0) !== v));
        await db.save('Εκπρόσωποι: βαθμοί ανά αξίωμα', (tx) => tx.setting('visits_rankmap', JSON.stringify(out)));
        flash('Οι βαθμοί αποθηκεύτηκαν.'); go('/reps');
      });
    },
  };
}
async function repsFromEpeteirida() {
  let added = 0;
  await db.save('Εκπρόσωποι: συμπλήρωση από Επετηρίδα', (tx) => {
    added = 0;
    const reps = tx.all('reps'), haveM = new Set(reps.map((r) => r.member_id).filter(Boolean)), haveN = new Set(reps.map((r) => fold(r.surname) + '|' + fold(r.name)));
    const latest = {};
    for (const e of tx.all('member_degrees_offices')) {
      if (!e.office || !['appoint', 'historical', '', null, undefined].includes(e.record_type)) continue;
      const k = [e.is_current ? 1 : 0, Number(e.decree_year) || 0], cur = latest[e.member_id];
      if (!cur || k[0] > cur.k[0] || (k[0] === cur.k[0] && k[1] > cur.k[1])) latest[e.member_id] = { k, e };
    }
    for (const [mid, { e }] of Object.entries(latest)) {
      const m = tx.get('member_registry', mid);
      if (!m || !m.surname || haveM.has(Number(mid)) || haveN.has(fold(m.surname) + '|' + fold(m.first_name))) continue;
      tx.insert('reps', { name: m.first_name || '', surname: m.surname, rep_rank: '', office: (e.is_current || /^Πρώην /.test(e.office) ? '' : 'Πρώην ') + e.office, year: String(e.decree_year || ''), email: '', mobile: '', member_id: Number(mid), notes: 'Από την Επετηρίδα', ext_id: '' });
      added++;
    }
  });
  return added;
}

// Πίνακας Μεγάλων Αξιωματικών → εκπρόσωποι (τρέχον αξίωμα + «Πρώην …»), ενημέρωση όσων υπάρχουν ήδη
export async function importGrandOfficerReps(text) {
  const rows = parsePasted(text).filter((r) => r.some((c) => String(c).trim()));
  if (rows.length && /ονοματεπ/i.test(rows[0].join(' '))) rows.shift();
  const items = [], bad = [];
  for (const r of rows) {
    const [full, grade, dec, year, cur] = r.map((x) => String(x ?? '').trim());
    if (!full) continue;
    const parts = full.replace(/\(.*?\)/g, ' ').trim().split(/\s+/);
    const now = cur ? parseRank(cur, false) : null, was = grade ? parseRank(grade) : null;
    if ((cur && !now) || (grade && !was)) bad.push(full);
    const offices = [...new Set([now && now.office, was && was.office !== (now && now.office) && was.office].filter(Boolean))];
    const dm = /(\d+)\s*\/\s*(\d{4})/.exec(cur || '');
    items.push({ full, surname: parts[0], name: parts.slice(1).join(' '), office: offices.join(' · '), year: dm ? dm[2] : /^\d{4}$/.test(year) ? year : '' });
  }
  let added = 0, updated = 0;
  await db.save(`Εκπρόσωποι: πίνακας Μεγάλων Αξιωματικών (${items.length})`, (tx) => {
    added = updated = 0;
    for (const x of items) {
      const ex = tx.find('reps', (r) => fold(r.surname) === fold(x.surname) && fold(r.name).split(' ')[0] === fold(x.name).split(' ')[0]);
      const mid = matchName(x.full);
      if (ex) { tx.update('reps', ex.id, { office: x.office || ex.office, year: x.year || ex.year, member_id: ex.member_id || mid || null }); updated++; }
      else { tx.insert('reps', { name: x.name, surname: x.surname, rep_rank: '', office: x.office, year: x.year, email: '', mobile: '', member_id: mid || null, notes: 'Πίνακας Μεγάλων Αξιωματικών', ext_id: '' }); added++; }
    }
  });
  return { added, updated, bad };
}

// ---------------------------------------------------------------- εισαγωγή «Επιστολές Γραμματείας» (nglg-lodge-visits/1)
export function importVisitsPayload(tx, data) {
  if (!data || data.format !== 'nglg-lodge-visits/1') throw new Error('Μη αναγνωρίσιμο αρχείο: αναμένεται εξαγωγή «nglg-lodge-visits/1».');
  const n = { prov_new: 0, prov_upd: 0, lodge_new: 0, lodge_upd: 0, rep_new: 0, rep_upd: 0, visit_new: 0, visit_skip: 0, greet_new: 0, greet_skip: 0 };
  const s = (x) => String(x ?? '').trim(), em = (x) => (EMAIL_RE.test(s(x)) ? s(x) : '');
  const fillEmpty = (table, row, vals) => { const ch = Object.fromEntries(Object.entries(vals).filter(([k, v]) => v && !String(row[k] || '').trim())); if (Object.keys(ch).length) { tx.update(table, row.id, ch); return 1; } return 0; };
  const memberFor = (email, mobile) => {
    if (email) { const r = tx.find('member_registry', (m) => String(m.email || '').toLowerCase() === email.toLowerCase()); if (r) return r.id; }
    const d = String(mobile || '').replace(/\D/g, '');
    if (d.length >= 10) { const r = tx.find('member_registry', (m) => String(m.mobile || '').replace(/\D/g, '').endsWith(d.slice(-10))); if (r) return r.id; }
    return null;
  };
  for (const p of data.provinces || []) {
    const short = s(p.short); if (!short) continue;
    const ex = tx.find('grand_lodges', (x) => x.short === short);
    if (ex) n.prov_upd += fillEmpty('grand_lodges', ex, { full_title: s(p.full), email: em(p.email), master_name: s(p.gmName), master_email: em(p.gmEmail), secretary_name: s(p.secretaryName), secretary_email: em(p.secretaryEmail), notes: s(p.notes) });
    else { tx.insert('grand_lodges', { short, full_title: s(p.full), kind: short.startsWith('ΕΜΣτΕ') ? 'Εθνική' : short.startsWith('ΠΜΣτ') ? 'Περιφερειακή' : 'Επαρχιακή', email: em(p.email), addressee: `${s(p.title)} ${s(p.full)}`.trim(),
      master_name: s(p.gmName), master_email: em(p.gmEmail), secretary_name: s(p.secretaryName), secretary_email: em(p.secretaryEmail), sort_order: (Number(p.order) || 99) * 10, active: 1, notes: s(p.notes) }); n.prov_new++; }
  }
  for (const l of data.lodges || []) {
    const no = lodgeNoKey(s(l.number)), name = cleanLodgeName(s(l.name)); if (!no || !name) continue;
    const ex = tx.find('lodges', (x) => lodgeNoKey(x.number) === no), vals = { provincial: s(l.province), ritual: s(l.ritual), meeting_place: s(l.location) };
    if (ex) { n.lodge_upd += fillEmpty('lodges', ex, vals); if (l.inactive && ex.status === 'Ενεργή') tx.update('lodges', ex.id, { status: 'Ανενεργή' }); }
    else { tx.insert('lodges', { number: no, name, ...vals, orient: '', email: '', master: '', secretary: '', secretary_email: '', notes: '', status: l.inactive ? 'Ανενεργή' : 'Ενεργή', source: 'Επιστολές Γραμματείας' }); n.lodge_new++; }
  }
  const repIds = {};
  for (const r of data.reps || []) {
    const ext = s(r.ext_id), name = s(r.name), sur = s(r.surname); if (!name || !sur) continue;
    const email = em(r.email), mobile = s(r.mobile);
    const ex = (ext && tx.find('reps', (x) => x.ext_id === ext)) || tx.find('reps', (x) => !x.ext_id && fold(x.surname) === fold(sur) && fold(x.name) === fold(name));
    const vals = { rep_rank: REP_RANKS.includes(s(r.rank)) ? s(r.rank) : '', office: s(r.office), year: s(r.year), email, mobile };
    if (ex) {
      n.rep_upd += fillEmpty('reps', ex, { ...vals, ext_id: ext });
      if (!ex.member_id) { const mid = memberFor(email, mobile); if (mid) tx.update('reps', ex.id, { member_id: mid }); }
      repIds[ext] = ex.id;
    } else { repIds[ext] = tx.insert('reps', { name, surname: sur, ...vals, member_id: memberFor(email, mobile), notes: '', ext_id: ext }).id; n.rep_new++; }
  }
  // παλαιά δεδομένα: ο αριθμός είναι το Member_ID της πηγής (source_member_id μετά τη νέα αρίθμηση από το 1200)
  const byReg = Object.fromEntries(tx.all('member_registry').filter((m) => (m.source_member_id ?? m.registry_no) != null).map((m) => [String(m.source_member_id ?? m.registry_no), m.id]));
  for (const x of data.lodgeMasters || []) {
    const ex = tx.find('lodges', (l) => lodgeNoKey(l.number) === lodgeNoKey(s(x.number))), nm = [s(x.name), s(x.surname)].filter(Boolean).join(' ');
    if (ex && nm && !String(ex.master || '').trim()) { tx.update('lodges', ex.id, { master: nm }); n.lodge_upd++; }
  }
  for (const [ext, reg] of Object.entries(data.repMembers || {})) {
    const mid = byReg[String(reg)], r = mid && tx.find('reps', (x) => x.ext_id === s(ext) && !x.member_id);
    if (r) { tx.update('reps', r.id, { member_id: mid }); n.rep_upd++; }
  }
  for (const g of data.greetings || []) {
    const mid = byReg[String(g.registryNo)], fd = s(g.date);
    if (!mid || !parseIso(fd) || tx.find('greetings_log', (x) => x.member_id === mid && x.feast_date === fd)) { n.greet_skip++; continue; }
    tx.insert('greetings_log', { member_id: mid, registry_no: Number(g.registryNo), feast_date: fd, feast: s(g.feast), name: s(g.name), email: s(g.email), subject: s(g.subject), bcc: (g.bcc || []).join(', '), sent_on: s(g.sentOn) || fd, sent_at: s(g.at), source: 'Επιστολές Γραμματείας' });
    n.greet_new++;
  }
  for (const [k, v] of Object.entries(data.settings || {})) if (k === 'greet_bcc_self' && splitEmails(v).every((e) => EMAIL_RE.test(e)) && !String(tx.setting(k) || '').trim()) tx.setting(k, s(v));
  for (const v of data.visits || []) {
    const ext = s(v.ext_id), d = s(v.date);
    if (!parseIso(d) || !s(v.lodge)) continue;
    if (ext && tx.find('visits', (x) => x.ext_id === ext)) { n.visit_skip++; continue; }
    let rid = repIds[s(v.repId)] || null;
    if (!rid && s(v.repId)) rid = (tx.find('reps', (x) => x.ext_id === s(v.repId)) || {}).id || null;
    const rn = v.repNotified || {}, pn = v.provNotified || {};
    tx.insert('visits', { visit_date: d, lodge: s(v.lodge), lodge_number: s(v.number), location: s(v.location), province: s(v.province), rep_id: rid, notes: s(v.notes),
      rep_notified_at: s(rn.at), rep_notified_date: s(rn.date), rep_notified_rep: rn.at && s(rn.repId) === s(v.repId) ? rid : null,
      prov_notified_at: s(pn.at), prov_notified_date: s(pn.date), prov_notified_rep: pn.at && s(pn.repId) === s(v.repId) ? rid : null, ext_id: ext });
    n.visit_new++;
  }
  return n;
}
export const importVisitsMessage = (n) => `Εισαγωγή ολοκληρώθηκε — Επισκέψεις: ${n.visit_new} νέες (${n.visit_skip} υπήρχαν ήδη) · Εκπρόσωποι: ${n.rep_new} νέοι, ${n.rep_upd} συμπληρώθηκαν · Στοές: ${n.lodge_new} νέες, ${n.lodge_upd} συμπληρώθηκαν · Επαρχίες: ${n.prov_new} νέες, ${n.prov_upd} συμπληρώθηκαν${n.greet_new ? ` · Ευχές (ιστορικό): ${n.greet_new} νέες` : ''}.`;

const repFields = [
  { k: 'member_pick', label: '🔎 Από το Μητρώο Μελών', placeholder: 'επώνυμο, όνομα…', full: true },
  { k: 'name', label: 'Όνομα', required: true }, { k: 'surname', label: 'Επώνυμο', required: true },
  { k: 'office', label: 'Αξίωμα', full: true, placeholder: 'π.χ. Μέγας Καγκελάριος ή Πρώην Μέγας Ευχέτης· πολλά με « · »' },
  { k: 'year', label: 'Έτος' }, { k: 'rep_rank', label: 'Βαθμός', type: 'select', empty: 'Αυτόματα από το αξίωμα', options: REP_RANKS },
  { k: 'email', label: 'Email (καταχωρίζεται στο Μητρώο Μελών)', type: 'email' }, { k: 'mobile', label: 'Κινητό (καταχωρίζεται στο Μητρώο Μελών)' },
  { k: 'member_id', label: 'ID μέλους στο Μητρώο', type: 'number', help: 'Email, κινητό και τίτλος διαβάζονται μόνο από το Μητρώο Μελών. Ό,τι γράψετε εδώ προστίθεται στο μέλος· αν το πρόσωπο δεν υπάρχει, προστίθεται στο Μητρώο.' },
  { k: 'notes', label: 'Σημειώσεις', full: true },
];
const repRoutes = crud({
  table: 'reps', base: '/reps', title: 'Εκπρόσωποι ΜΔ', one: 'Εκπρόσωπος', fields: repFields, name: (r) => `${r.surname} ${r.name}`,
  sort: (xs) => sortBy(xs, (r) => fold(r.surname), (r) => fold(r.name)),
  search: ['surname', 'name', 'office', 'year', 'email', 'mobile'],
  filterHtml: (q) => `<select name="f"><option value="">Όλοι</option><option value="cur"${q.f === 'cur' ? ' selected' : ''}>Εν ενεργεία</option><option value="past"${q.f === 'past' ? ' selected' : ''}>Πρώην</option></select>`,
  filter: (xs, q) => (q.f ? xs.filter((r) => (q.f === 'past') === isPast(r)) : xs),
  tools: () => '<a class="btn" href="#/reps/import">Επικόλληση πίνακα</a><a class="btn" href="#/reps/ranks">Βαθμοί ανά αξίωμα</a><button class="btn" data-act="fromEp">Συμπλήρωση από Επετηρίδα</button><a class="btn" href="#/visits">Επισκέψεις</a>',
  columns: [
    { label: 'Επώνυμο', v: (r) => `<b>${esc(r.surname)}</b><div class="muted">${esc(repRank(r))}</div>` },
    { label: 'Όνομα', v: (r) => `${esc(r.name)}<div class="muted">${esc(repContact(r).filter(Boolean).join(' · '))}</div>` },
    { label: 'Αξίωμα', v: (r) => esc(r.office) }, { label: 'Έτος', v: (r) => esc(r.year) },
    { label: 'Προσεχείς', v: (r) => db.all('visits').filter((v) => Number(v.rep_id) === r.id && v.visit_date >= today()).length },
  ],
  validate(d) {
    delete d.member_pick; if (!REP_RANKS.includes(d.rep_rank)) d.rep_rank = '';
    d.member_id = canonicalId(Number(d.member_id) || identify({ surname: d.surname, first_name: d.name, email: d.email, mobile: d.mobile }) || null) || null;
    const P = d.member_id && person(d.member_id); // όχι αντίγραφα: τα στοιχεία μένουν μόνο στο Μητρώο
    if (P) { d.name = P.member.first_name || d.name; d.surname = P.member.surname || d.surname; }
    return d; // email/κινητό: τα μεταφέρει στο Μητρώο το afterSave (repsIntoRegistry)
  },
  afterSave(tx) { repsIntoRegistry(tx); }, // νέος/αλλαγμένος Εκπρόσωπος → μέλος του Μητρώου
  afterDelete(tx, r) { for (const v of tx.all('visits')) if (Number(v.rep_id) === r.id) tx.update('visits', v.id, { rep_id: null }); },
  mountForm(el) {
    attachPicker(el.querySelector('[name=member_pick]'), memberItems, (m) => {
      const f = (k, v) => { const i = el.querySelector(`[name=${k}]`); if (v) i.value = v; };
      f('name', m.first_name); f('surname', m.surname); f('member_id', m.id);
      const P = person(m.id); for (const [k, v] of [['email', P && P.email], ['mobile', P && P.mobile]]) { const i = el.querySelector(`[name=${k}]`); i.placeholder = v ? `από το Μητρώο: ${v}` : ''; }
    });
    const mid = Number((el.querySelector('[name=member_id]') || {}).value), P = mid && person(mid);
    if (P) for (const [k, v] of [['email', P.email], ['mobile', P.mobile]]) { const i = el.querySelector(`[name=${k}]`); if (v && !i.value) i.placeholder = `από το Μητρώο: ${v}`; }
  },
});
const repsList = repRoutes['/reps'];
repRoutes['/reps'] = (ctx) => {
  const out = repsList(ctx), mount = out.mount;
  return { ...out, mount(el) { mount(el); bind(el, { async fromEp() { if (!confirmDo('Προσθήκη όσων Μεγάλων Αξιωματικών της Επετηρίδας λείπουν;')) return; const n = await repsFromEpeteirida(); flash(`Προστέθηκαν ${n} εκπρόσωποι από την Επετηρίδα.`); go('/reps'); } }); } };
};

module({
  id: 'visits',
  routes: {
    '/visits': visitsPage, '/visits/new': ({ query }) => { const l = query.lodge && lodgeByNumber(query.lodge); return visitForm(null, l ? { lodge: l.name, lodge_number: String(l.number), province: l.provincial || '', location: l.meeting_place || '', ...(/^\d{4}-\d{2}-\d{2}$/.test(query.date || '') ? { visit_date: query.date } : {}) } : null); },
    '/visits/edit/:id': ({ params }) => { const v = db.get('visits', params.id); return v ? visitForm(v) : '<h1>Δεν βρέθηκε η επίσκεψη</h1>'; },
    '/visits/import': importPage, '/visits/brief': briefPage, '/visits/notify': notifyPage, '/visits/missing': missingPage, '/visits/publish': publishPage, '/visits/publish/compose': publishCompose, '/visits/report': reportPage, '/visits/gm-programme': gmProgrammePage,
    ...repRoutes, '/reps/ranks': ranksPage,
    '/reps/import': () => ({
      title: 'Επικόλληση εκπροσώπων',
      html: `<h1>Επικόλληση πίνακα εκπροσώπων</h1><form class="card" id="rif"><p>Επικολλήστε τον <b>πίνακα Μεγάλων Αξιωματικών</b> από Excel μαζί με τις επικεφαλίδες (Ονοματεπώνυμο · Βαθμός Μεγ. Αξιωματικού · Διάταγμα · Έτος · Εν ενεργεία αξίωμα): κάθε πρόσωπο γίνεται εκπρόσωπος με το τρέχον αξίωμά του (και τον βαθμό «Πρώην …»)· όσοι υπάρχουν ήδη ενημερώνονται.</p>
<p class="muted">Ή μία γραμμή ανά πρόσωπο, στήλες: Όνομα · Επώνυμο · Βαθμός · Αξίωμα · Email (προαιρετικό), χωρισμένες με « ; ».</p>
<textarea name="text" required></textarea><div class="toolbar"><button class="btn primary">Εισαγωγή</button><a class="btn" href="#/reps">Άκυρο</a></div></form>`,
      mount(el) {
        onSubmit(el.querySelector('#rif'), async (d, _, form) => {
          if (/ονοματεπ/i.test(d.text.split('\n')[0]) || /\t.*\t.*\t.*\t/.test(d.text)) {
            const r = await importGrandOfficerReps(d.text);
            flash(`Εκπρόσωποι: ${r.added} νέοι, ${r.updated} ενημερώθηκαν${r.bad.length ? `· δεν αναγνωρίστηκαν: ${r.bad.join('· ')}` : ''}.`); go('/reps'); return;
          }
          const ok = [], bad = [];
          for (const line of d.text.split('\n').map((x) => x.trim()).filter(Boolean)) {
            const p = line.split(/\t|;|\|/).map((x) => x.trim());
            if (p.length < 2 || !p[0] || !p[1] || (p[4] && !EMAIL_RE.test(p[4]))) { bad.push(line); continue; }
            ok.push({ name: p[0], surname: p[1], rep_rank: REP_RANKS.includes(p[2]) ? p[2] : '', office: p[3] || '', email: p[4] || '', year: '', mobile: '', member_id: null, notes: '', ext_id: '' });
          }
          if (ok.length) await db.save(`Εκπρόσωποι: επικόλληση ${ok.length}`, (tx) => ok.forEach((r) => tx.insert('reps', r)));
          if (bad.length) { form.text.value = bad.join('\n'); toast(`Προστέθηκαν ${ok.length}. Δεν αναγνωρίστηκαν ${bad.length} γραμμές.`, 'error'); return; }
          flash(`Προστέθηκαν ${ok.length} εκπρόσωποι.`); go('/reps');
        });
      },
    }),
  },
  tile: { order: 30, render: () => {
    const t = today(), up = db.all('visits').filter((v) => v.visit_date >= t), reps = repMap();
    const unas = up.filter((v) => !reps[v.rep_id] && !isNobody(v)).length, tob = up.filter((v) => reps[v.rep_id] && !repNotified(v)).length;
    return `<div class="dtile"><h3><a href="#/visits">Επισκέψεις Στοών</a></h3><div class="big">${up.length} προσεχείς</div>${unas ? `<div class="warn">${unas} χωρίς εκπρόσωπο</div>` : ''}${tob ? `<div class="warn">${tob} εκπρόσωποι προς ενημέρωση</div>` : ''}
<div class="acts"><a class="btn primary" href="#/visits">Επισκέψεις</a><a class="btn" href="#/visits/new">+ Νέα</a><a class="btn" href="#/visits/publish">Ενημέρωση Επαρχίας</a></div></div>`;
  } },
});
