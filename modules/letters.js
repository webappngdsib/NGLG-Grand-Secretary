import { hasDecreeTitle, decreeProfile } from './decree-templates.js';
// Επιστολές — νέα (με πρότυπο ή «πάνω σε» παλαιότερη), προβολή στο επίσημο έντυπο, PDF/εκτύπωση, αποστολή, αρχείο.
// Και τα Πρότυπα Επιστολών.
import { db } from '../core/store.js';
import { module, onSubmit, go, flash, toast, bind, confirmDo, table, notice, actor, ACTORS } from '../core/app.js';
import { crud } from '../core/crud.js';
import { esc, foldName, today, fmtDate, matches, sortBy, safeFileName, latinFileName, EMAIL_RE, splitEmails, download, outgoingProtocolBtn } from '../core/util.js';
import { richPlain, insertLink } from '../core/rich.js';
import { approvalBlock, approvalImage } from '../core/approval-mail.js';
import { regHistoryText, letterPaper, printPaper, signerProfile, GM_SIGNER, isGmSigner, GM_BUREAU, GM_CLOSING, letterClosing, protoLabel, gmJewelAnchors, IMG, fitPaper, letterFields, LETTER_FIELDS, protocolImage, hasProtocolField, PAGE_MODES, pageMode, paginatePaper, overflowsPage } from '../core/paper.js';
import { makeDocx, letterBlocks } from '../core/docx.js';
import { docTitle, driveBox, saveDocToDrive, driveMaxProtocol, hasDriveToken, driveReady } from '../core/drive.js';
import { mailButtons, senderBanner, withLetterCc, senderFor, MAIL_SENDERS, GM_MAIL_HEADER } from '../core/mail.js';
// Υπογράφοντες επιστολής: όσοι υπογράφουν από τη συσκευή + ο Μέγας Διδάσκαλος (υπογραφή του, επιστολόχαρτο «Ο ΜΕΓΑΣ ΔΙΔΑΣΚΑΛΟΣ»)
const LETTER_SIGNERS = () => ({ ...ACTORS, [GM_SIGNER]: `Ο Μέγας Διδάσκαλος — ${signerProfile(GM_SIGNER).name}` });
import { sgyEmails, SGY_TO_NAME } from './sgy.js';
import { mailSheet, bccWithout } from '../core/gmail.js';
import { attachPicker, contactItems, memberItems, recipientGroup } from '../core/pickers.js';
import { epeteiridaOf } from './epeteirida-table.js';
import { nextProtocol, askProtocol, askNextProtocol, claimProtocol, setNextProtocol, suggestedProtocol, legacyDecreeLetterIds, protocolBook, checkProtocol } from './protocol.js';
import { lodgesAll, lodgeByNumber } from './lodges.js';
import { openLodgeNumbers } from './lodge-numbers.js';
// «ℹ ΣΤΟΕΣ ΑΡ» δίπλα στον τίτλο (Νέα Επιστολή & Επεξεργασία): εκτός φόρμας, type="button" — δεν αγγίζει όσα έχουν γραφτεί
const lodgeNosTitle = (h1) => `<div class="ln-titlebar">${h1}<button type="button" class="btn small ln-btn noprint" id="lodgeNosBtn" title="Ενεργές Στοές με τον αριθμό τους — για σωστή γραφή στην επιστολή">ℹ ΣΤΟΕΣ ΑΡ</button></div>`;
const bindLodgeNos = (el) => el.querySelector('#lodgeNosBtn').addEventListener('click', (e) => { e.preventDefault(); openLodgeNumbers(); });
import { provinceLetter } from './visits.js';
import { activeOfficers } from './grand-stewards.js';
import { lodgeOfficer, provinceOfLodge, provinceOfficer } from '../core/officers.js';
import { person } from '../core/people.js';
import { primaryEmailOf } from '../core/pickers.js';
import { PLACEHOLDERS, hasPlaceholders, fillPlaceholders, fillContext, lodgeRecipients, missingPlaceholders, GM_VISIT, REP_VISIT, visitRecipients, withCcUnderGreeting, dayWithArticle, dateWords } from './letter-fill.js';

const TEMPLATE_SEED = [['Ελεύθερη επιστολή', ''], ['Επίσκεψη ΜΔ', 'Αγαπητοί Αδελφοί,\n\n[Κορμός επιστολής επίσκεψης Μεγάλου Διδασκάλου]'], ['Επίσκεψη ΜΔ με εκπρόσωπο', 'Αγαπητοί Αδελφοί,\n\n[Κορμός επιστολής επίσκεψης με εκπρόσωπο]'],
  ['Συλλυπητήρια', 'Αγαπητοί Αδελφοί,\n\n[Εγκεκριμένο πρότυπο συλλυπητηρίων]'], ['Συγχαρητήρια', 'Αγαπητοί Αδελφοί,\n\n[Εγκεκριμένο πρότυπο συγχαρητηρίων]'], ['Ευχαριστήρια', 'Αγαπητοί Αδελφοί,\n\n[Εγκεκριμένο πρότυπο ευχαριστηρίων]'],
  ['Πρόσκληση', 'Αγαπητοί Αδελφοί,\n\n[Εγκεκριμένο πρότυπο πρόσκλησης]'], ['Ανακοίνωση', 'Αγαπητοί Αδελφοί,\n\n[Εγκεκριμένο πρότυπο ανακοίνωσης]']];
db.seed('letter_templates', () => TEMPLATE_SEED.map(([name, body], i) => ({ id: i + 1, name, body, active: 1 })));

const PH_HELP = 'Πεδία που συμπληρώνονται από τη βάση: ' + PLACEHOLDERS.map(([k, d]) => `{${k}} = ${d}`).join(' · ') + ' · Πεδία της επιστολής: ' + LETTER_FIELDS.map(([k, d]) => `{${k}} = ${d}`).join(' · ');
const templates = () => sortBy(db.all('letter_templates').filter((t) => t.active && t.name !== 'ΔΙΑΤΑΓΜΑΤΑ' && !hasDecreeTitle(t) && t.kind !== 'decree' && t.kind !== 'diploma'), 'id');
export const lettersAll = () => { const dec = legacyDecreeLetterIds(); return db.all('letters').filter((l) => !dec.has(l.id)); };
const STATUS = { draft: 'Πρόχειρη', ready: 'Έτοιμη' };
const statusPill = (s) => `<span class="pill ${s === 'ready' ? 'ok' : 'warn'}">${STATUS[s] || esc(s)}</span>`;
// Όνομα αρχείου (PDF, Word, Drive): «20545 - ΕΠΙΣΤΟΛΗ Θέμα» — κατηγορία ΕΠΙΣΤΟΛΗ ή ΕΠΙΣΚΕΨΗ
export const LETTER_CATEGORIES = { ΕΠΙΣΤΟΛΗ: 'Επιστολή', ΕΠΙΣΚΕΨΗ: 'Επίσκεψη', ΣΓΥ: 'ΣΓΥ' };
// Σε κάθε νέα επιστολή: σταθεροί παραλήπτες (Προς) και κρυφή κοινοποίηση (Bcc) — Ρυθμίσεις → Κοινοποίηση επιστολών.
// Προεπιλογή μόνο οι υπηρεσιακές διευθύνσεις· τα προσωπικά email γράφονται στις Ρυθμίσεις (ιδιωτικά δεδομένα), όχι στον κώδικα.
db.defaultSettings({ letter_default_to: 'athens.secretary@nglgreece.gr, piraeus.secretary@nglgreece.gr, ionian.secretary@nglgreece.gr, nglgr.prov.cent.north@gmail.com, secretary.pr.pwg.nglgreece@gmail.com',
  letter_default_bcc: 'administration@nglgreece.gr' });
// Κρυφή Κοιν. (Bcc) της επιστολής: το πεδίο της φόρμας· παλιές επιστολές χωρίς πεδίο → η προεπιλογή των Ρυθμίσεων
const letterBcc = (x) => (typeof x.bcc_email === 'string' ? x.bcc_email : db.setting('letter_default_bcc') || '');
// Επιστολή με υπογράφοντα τον ΜΔ: πάντα Κοιν. (Cc) στο email του ΜΔ (Ρυθμίσεις → «Email Μεγάλου Διδασκάλου»)
const gmCcOf = () => splitEmails(db.setting('gm_email')).filter((e) => EMAIL_RE.test(e)).join(', ');
const letterCcEmails = (x) => (isGmSigner(x.signer) ? mergeEmails(x.cc_email || '', gmCcOf()) : x.cc_email || '');
const mergeEmails = (...xs) => { const seen = new Set(); return xs.flatMap((x) => splitEmails(x)).filter((e) => { const k = e.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).join(', '); };
const category = (x) => (LETTER_CATEGORIES[x.category] ? x.category : 'ΕΠΙΣΤΟΛΗ');
// Ο αριθμός πρωτοκόλλου δίνεται μόνο όταν η επιστολή οριστεί «Έτοιμη»· οι πρόχειρες δεν δεσμεύουν αριθμό.
// Ενέργειες αριθμού πρωτοκόλλου (σελίδα επιστολής και Αρχείο): προσθήκη (η επιστολή γίνεται Έτοιμη) ή αλλαγή
async function readyLetter(x, back, query) {
  const manual = x.protocol_seq ? 0 : askProtocol({ table: 'letters', id: x.id });
  if (manual === null) return;
  await db.save(`Επιστολή ${x.subject}: έτοιμη`, (tx) => { tx.update('letters', x.id, { status: 'ready' }); assignProtocol(tx, x.id, manual); });
  flash('Η επιστολή είναι έτοιμη και πήρε αριθμό πρωτοκόλλου.'); go(back, query);
}
async function changeLetterProtocol(x, back, query) {
  const n = askProtocol({ table: 'letters', id: x.id }, Number(x.protocol_seq));
  if (!n) return;
  await db.save(`Επιστολή ${x.subject}: αρ. πρωτοκόλλου ${n}`, (tx) => { claimProtocol(tx, n); tx.update('letters', x.id, { protocol_seq: n, protocol_no: String(n) }); });
  flash(`Ο αριθμός πρωτοκόλλου άλλαξε σε ${n}.`); go(back, query);
}
async function deleteLetter(x, back, query) {
  const what = [x.protocol_no && `αρ. πρωτ. ${x.protocol_no}`, x.subject && `«${x.subject}»`].filter(Boolean).join(' ');
  if (!confirmDo(`Οριστική διαγραφή της επιστολής${what ? ' ' + what : ''}; Η ενέργεια δεν αναιρείται (μένει μόνο στο ιστορικό του GitHub).`)) return;
  await db.save(`Διαγραφή επιστολής ${x.protocol_no || x.subject || x.id}`, (tx) => { tx.remove('letters', x.id); for (const l of tx.all('letters')) if (l.source_letter_id === x.id) tx.update('letters', l.id, { source_letter_id: null }); });
  flash('Η επιστολή διαγράφηκε.'); go(back, query);
}
function assignProtocol(tx, id, manual = 0) {
  const r = tx.get('letters', id);
  if (!r || r.protocol_seq) return r;
  const p = nextProtocol(tx, 'Επιστολή', '', manual);
  return tx.update('letters', id, { protocol_seq: p.seq, protocol_year: p.year, protocol_no: p.no, letter_date: r.letter_date_manual && r.letter_date ? r.letter_date : today() }); // ημερομηνία που όρισε ο χρήστης μένει
}
const fileName = (x) => (x.protocol_seq ? docTitle(protoLabel(x), category(x), letterFields(x.subject, x)) : safeFileName(`${category(x)} ${letterFields(x.subject, x)}`));

// Word (.docx) για επεξεργασία, με το επιστολόχαρτο της ΕΜΣτΕ
export async function letterDocxBlob(x) {
  const S = (k) => db.setting(k) || '', p = signerProfile(x.signer);
  const blocks = letterBlocks({ org: S('organization_name'), founded: S('founded_year'), gmTitle: isGmSigner(x.signer) ? 'Ο ΜΕΓΑΣ ΔΙΔΑΣΚΑΛΟΣ' : S('grand_master_title'), gmName: S('grand_master_name'),
    number: protoLabel(x), date: fmtDate(x.letter_date || today()), place: 'Εν Αθήναις', to: x.recipient_name, cc: x.cc_name || '', subject: letterFields(x.subject, x),
    paragraphs: [{ text: letterFields(x.body, x) }, ...(regHistoryText(x) ? [{ text: regHistoryText(x) }] : [])], closing: letterClosing(x), signature: p.img, signer: p.name, signerTitle: p.title, protoImg: protocolImage(x), office: isGmSigner(x.signer) ? GM_BUREAU : '' });
  return makeDocx(blocks, { title: letterFields(x.subject, x), author: p.name, headerAnchors: isGmSigner(x.signer) ? await gmJewelAnchors() : [], pageFooter: isGmSigner(x.signer) ? 'B18A43' : '' });
}
export async function letterDocx(x) { download(fileName(x) + '.docx', await letterDocxBlob(x)); }
// Άνοιγμα στο Ψηφιακό Έντυπο (diatagma/) με τα στοιχεία της επιστολής
export function openInDigitalForm(x) {
  const p = signerProfile(x.signer);
  try {
    localStorage.setItem('nglg-diatagma-prefill', JSON.stringify({ num: protoLabel(x), date: x.letter_date || today(), place: 'Εν Αθήναις', doctype: 'ΕΠΙΣΤΟΛΗ', subject: letterFields(x.subject, x),
      p0: [x.recipient_name && `Προς: ${x.recipient_name}`, x.cc_name && `Κοιν.: ${x.cc_name}`].filter(Boolean).join('\n'), p1: richPlain(letterFields(x.body, x)), p2: '', greet: letterClosing(x) || '', signer: p.name, sigtitle: p.title,
      useSig: p.img === IMG.signature, mailto: x.recipient_email || '' }));
  } catch { /* χωρίς localStorage: ανοίγει κενό */ }
  location.href = 'diatagma/';
}

function visitOf(q) {
  if (q.visit_id) return db.get('visits', q.visit_id);
  if (!/θα εκπροσωπήσουν οι κάτωθι|Κοινοποιείται στον/.test(q.body || '') && !/^Εκπροσώπηση ΜΔ — Εγκατάσταση/.test(q.subject || '')) return null;
  const m = /Αρ\. (\S+) — \S+ (\d{2})\/(\d{2})\/(\d{4})/.exec(q.subject || '');
  return m ? db.all('visits').find((v) => String(v.lodge_number) === m[1] && v.visit_date === `${m[4]}-${m[3]}-${m[2]}`) || null : null;
}
// Συλλυπητήρια / Αναγγελία εκδημίας (π.χ. πρότυπα 4, 9, 18): απλή φόρμα — χωρίς «Συμπλήρωση από τη βάση» και ΕΙΚΟΝΑ ΠΡΩΤΟΚΟΛΛΟΥ,
// Κοιν. όλες οι Επαρχιακές/Περιφερειακή Μ. Γραμματείες και οι Στοές Κέντρου, και επιλογή του Αδελφού από το Μητρώο
const upPlainL = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
export const isCondolence = (t) => !!t && /ΑΙΩΝΙΑΝ ΑΝΑΤΟΛΗΝ|ΑΙΩΝΙΑ ΑΝΑΤΟΛΗ|ΕΚΔΗΜΙΑΣ/.test(upPlainL([t.name, t.subject, t.body].join(' ')));
export const condolenceCc = () => [...new Set(['prov_secretariats', 'centre_lodges'].flatMap((k) => recipientGroup(k).emails))];
// Στοιχεία του Αδελφού που μετέστη: ονοματεπώνυμο, ιδιότητα/αξίωμα, η Στοά του (πλήρους συνδρομής, αλλιώς η 1η ως Τακτικό μέλος), ημερομηνία εκδημίας
export function deceasedInfo(m) {
  const ls = sortBy(db.all('member_lodges').filter((l) => l.member_id === m.id), 'seq', 'id');
  const mother = ls.find((l) => Number(l.fee_rank) === 1) || ls.find((l) => l.capacity === 'Τακτικό' || /ΤΑΚΤΙΚ/.test(upPlainL(l.member_status))) || ls.find((l) => !/ΔΙΑΓΡΑΦ/.test(upPlainL(l.member_status))) || ls[0] || null;
  const lodge = mother ? lodgeByNumber(mother.lodge_number) : null;
  const ep = epeteiridaOf(m.id)[0];
  const office = mother && String(mother.wm_date || '').trim() ? 'Πρώην Σεβάσμιος Διδάσκαλος' : ep ? String(ep.rank || ep.title || '').replace(/^Ο\s+/, '') : '';
  return { name: `${m.first_name || ''} ${m.surname || ''}`.replace(/\s+/g, ' ').trim(), office: office || 'μέλος', lodge: lodge ? lodge.name : mother ? mother.lodge_name || '' : '', no: mother ? String(mother.lodge_number || '') : '',
    died: m.death_date ? `${dayWithArticle(m.death_date)} ${dateWords(m.death_date)}` : '' };
}
const DEAD_TOKENS = [['name', /\[Ονοματεπώνυμο\]/g], ['office', /\[ιδιότητα[^\]]*\]/g], ['lodge', /\[Όνομα Στοάς\]/g], ['no', /\[ΧΧ\]/g], ['died', /\[ημέρα και ημερομηνία εκδημίας[^\]]*\]/g]];
// Αντικαθιστά τα [ ] του προτύπου (ή τα στοιχεία του προηγούμενου επιλεγμένου Αδελφού) με τα νέα
export function fillDeceased(text, info, prev = null) {
  let out = String(text || '');
  for (const [k, re] of DEAD_TOKENS) {
    if (!info[k]) continue;
    out = out.replace(re, info[k]);
    if (prev && prev[k] && prev[k] !== info[k]) out = out.split(prev[k]).join(info[k]);
  }
  return out;
}
const deadBox = (x) => {
  const t = x.template_id ? db.get('letter_templates', x.template_id) : null, m = x.deceased_member_id ? db.get('member_registry', x.deceased_member_id) : null;
  return `<div class="full card dead-box" id="deadBox"${isCondolence(t) ? '' : ' hidden'}><label>✝ Ο Αδελφός που μετέστη εις την Αιωνίαν Ανατολήν — αναζήτηση στο Μητρώο Μελών</label>
<input id="deadPick" placeholder="🔎 επώνυμο, όνομα, Αρ. Μητρώου ή Στοά…" autocomplete="off"><input type="hidden" name="deceased_member_id" value="${esc(x.deceased_member_id || '')}">
<p class="muted" id="deadState">${m ? `✓ ${esc(`${m.first_name || ''} ${m.surname || ''}`.trim())}` : 'Με την επιλογή συμπληρώνονται στο κείμενο και στο θέμα: [Ονοματεπώνυμο], [ιδιότητα / αξίωμα], «[Όνομα Στοάς]», [ΧΧ] (και η ημερομηνία εκδημίας, αν είναι καταχωρισμένη).'}</p></div>`;
};

// Πλαίσιο «Συμπλήρωση από τη βάση» για πρότυπα με πεδία {…}: από Επίσκεψη ή από Στοά + ημερομηνία
const upcomingVisits = () => sortBy(db.all('visits').filter((v) => v.visit_date >= today()), 'visit_date');
const visitLabel = (v) => `${fmtDate(v.visit_date)} — «${v.lodge || ''}»${v.lodge_number ? ' αρ. ' + v.lodge_number : ''}`;
function fillPanel(x, query) {
  const t = x.template_id ? db.get('letter_templates', x.template_id) : null, show = !!t && !isCondolence(t) && hasPlaceholders([t.body, t.subject].join(' '));
  const sel = Number(query.visit_id) || 0, sv = sel ? db.get('visits', sel) : null, vs = [...(sv && sv.visit_date < today() ? [sv] : []), ...upcomingVisits()];
  return `<div class="full card fill-box" id="fillBox"${show ? '' : ' hidden'}><b>⚙ Συμπλήρωση από τη βάση</b> <small class="muted">— τα πεδία του προτύπου (${PLACEHOLDERS.map(([k]) => '{' + esc(k) + '}').join(', ')}) γεμίζουν αυτόματα.</small>
<div class="grid"><div class="full"><label>Από Επίσκεψη (επόμενες)</label><select id="fillVisit"><option value="">— ή επιλέξτε Στοά και ημερομηνία παρακάτω —</option>${vs.map((v) => `<option value="${v.id}"${v.id === sel ? ' selected' : ''}>${esc(visitLabel(v))}</option>`).join('')}</select></div>
<div><label>Στοά</label><input id="fillLodge" list="fillLodges" placeholder="αριθμός ή όνομα" autocomplete="off"><datalist id="fillLodges">${lodgesAll(true).map((l) => `<option value="${esc(l.number)} · ${esc(l.name)}">`).join('')}</datalist></div>
<div><label>Ημερομηνία εργασιών</label><input id="fillDate" type="date"></div></div>
<p class="muted" id="fillState"></p></div>`;
}

// «ΕΙΚΟΝΑ ΠΡΩΤΟΚΟΛΛΟΥ» (π.χ. το εγκεκριμένο πρωτόκολλο-σφραγίδα): φορτώνεται στην επιστολή όταν το πρότυπο τη ζητά·
// μπαίνει κάτω από τη σφραγίδα, στο κέντρο (~400×200)· αποθηκεύεται ως PNG (και για το Word)
export const asksProtoImage = (t) => !!t && (String(t.ask_proto_image ?? '') === '1' || (String(t.ask_proto_image ?? '') === '' && hasProtocolField([t.subject, t.body].join(' '))));
async function pngDataUrl(file, max = 800) {
  const img = await createImageBitmap(file), k = Math.min(1, max / Math.max(img.width, img.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(img.width * k)), height: Math.max(1, Math.round(img.height * k)) });
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/png');
}
const protoPreview = (v) => (v ? `<img class="proto-img" src="${esc(v)}" alt="ΕΙΚΟΝΑ ΠΡΩΤΟΚΟΛΛΟΥ">` : '<span class="warn">Δεν έχει φορτωθεί ακόμη εικόνα.</span>');
function protoImageBox(x) {
  const t = x.template_id ? db.get('letter_templates', x.template_id) : null;
  return `<div class="full card proto-card" id="protoBox"${!isCondolence(t) && (x.protocol_image || x.reg_file || asksProtoImage(t)) ? '' : ' hidden'}><b>🖼 ΕΙΚΟΝΑ ΠΡΩΤΟΚΟΛΛΟΥ</b> <small class="muted">— φορτώστε την εικόνα του εγκεκριμένου πρωτοκόλλου (σφραγίδα)· μπαίνει κάτω από τη σφραγίδα της ΕΜΣτΕ, στο κέντρο, ~400×200, χωρίς να καλύπτει κείμενο.</small>
<input type="hidden" name="protocol_image" value="${esc(x.protocol_image || '')}"><input type="hidden" name="approval_lodge" value="${esc(x.approval_lodge || '')}"><div class="proto-preview">${protoPreview(x.protocol_image)}</div>
<div class="toolbar"><button type="button" class="btn primary" data-act="approvalStamp">🏛 ΕΙΔΙΚΟ ΣΗΜΑ ΕΓΚΡΙΣΗΣ ΕΣΩΤ. ΚΑΝΟΝΙΣΜΟΥ</button><label class="btn">📤 Φόρτωση εικόνας<input type="file" id="protoImgFile" accept="image/*" hidden></label><button type="button" class="btn danger" data-act="protoImgDel">Αφαίρεση</button></div>
<div class="reg-pdf"><label><b>📜 Σύντομο ιστορικό εγκρίσεων Εσωτερικού Κανονισμού</b> <small class="muted">— προηγούμενες εγκρίσεις/αλλαγές· μπαίνει στην επιστολή (εξώφυλλο του εγκεκριμένου Κανονισμού) και στο email. Κενό = δεν εμφανίζεται.</small></label>
<textarea name="reg_history" rows="3" style="min-height:0" placeholder="π.χ. 1η φορά ενεκρίθη υπό του Μεγάλου Διδασκάλου κατά τον μήνα Οκτώβριο του έτους 2024.">${esc(x.reg_history || '')}</textarea></div>
<div class="reg-pdf"><b>📎 Εγκεκριμένος Εσωτερικός Κανονισμός (PDF)</b> <small class="muted">— δεύτερο PDF της επιστολής· επισυνάπτεται στο email όταν το επιλέξετε και φαίνεται στο Αρχείο Επιστολών μαζί με την επιστολή.</small>
<div class="reg-name">${regLabel(x)}</div><input type="hidden" name="reg_remove" value="">
<div class="toolbar"><label class="btn">📤 Επιλογή PDF Κανονισμού<input type="file" id="regFile" accept="application/pdf,.pdf" hidden></label><button type="button" class="btn danger" data-act="regDel">Αφαίρεση PDF</button></div></div></div>`;
}
const regLabel = (x, pending) => (pending ? `📄 <b>${esc(pending)}</b> <small class="muted">(θα αποθηκευτεί με την επιστολή)</small>` : x.reg_file ? `📄 <b>${esc(x.reg_name || 'Εσωτερικός Κανονισμός.pdf')}</b>${regFinal(x) ? ` <span class="ok">✓ τελικό PDF: «${esc(x.reg_final_name || '')}» — εξώφυλλο η επιστολή έγκρισης, ειδικό σήμα σε κάθε σελίδα</span>` : ' <small class="muted">— με την «Αποθήκευση» (και αριθμό πρωτοκόλλου) γίνεται το τελικό PDF: εξώφυλλο η επιστολή έγκρισης και το ειδικό σήμα στο κάτω μέρος κάθε σελίδας</small>'}` : '<span class="muted">Δεν έχει επισυναφθεί PDF.</span>');
// Η επιστολή στάλθηκε με email: σημείωση στην επιστολή και, αν ανήκει σε Επίσκεψη, «ενημερώθηκε» στην Επίσκεψη (ενιαία κατάσταση)
async function markLetterSent(x) {
  await db.save(`Επιστολή ${x.protocol_no || x.id}: στάλθηκε με email`, (tx) => {
    tx.update('letters', x.id, { sent_at: today() });
    const v = x.visit_id ? tx.get('visits', x.visit_id) : null;
    if (v) tx.update('visits', v.id, { prov_notified_at: today(), prov_notified_date: v.visit_date, prov_notified_rep: v.rep_id ?? null });
  });
}
// Πρότυπο «Έγκριση Εσωτερικού Κανονισμού» (ενεργό, όχι αντίγραφο· αλλιώς το πρώτο που ταιριάζει)
const isKanonismos = (t) => !!t && !t.kind && foldName(t.name).includes('εγκρισ') && foldName(t.name).includes('εσωτερικου κανονισμου');
export function kanonismosTemplate() {
  const ts = sortBy(db.all('letter_templates').filter(isKanonismos), 'id');
  return ts.find((t) => t.active && !/αντιγραφο/.test(foldName(t.name))) || ts.find((t) => t.active) || ts[0] || null;
}
// Κείμενο του προτύπου «Έγκριση Εσωτερικού Κανονισμού» (κανόνας 136)
export const KANONISMOS_BODY = `Φίλτατε Αδ. Γραμματέα,
Σας ενημερώνουμε ότι συμφώνως προς τον κανόνα 136 του Βιβλίου των Γενικών Νόμων και Κανονισμών της Εθνικής Μεγάλης Στοάς της Ελλάδος, ο υποβληθείς προς έγκριση Εσωτερικός Κανονισμός της Στοάς σας, [b]ενεκρίθη υπό του Σεβασμιωτάτου Μεγάλου Διδασκάλου της Εθνικής Μεγάλης Στοάς της Ελλάδος, Σεβτ. Αδ. Ιωάννη Μπενετάτου[/b].

Σας υπενθυμίζεται, ότι ο αριθμός Πρωτοκόλλου [b][size=16]{Αριθμός Πρωτοκόλλου}[/size][/b] και η ημερομηνία εγκρίσεως {Ημερομηνία επιστολής} θα πρέπει να αναγραφεί στα τυπωμένα ή φωτοτυπημένα αντίτυπα, οπως το ειδικό σήμα που αναγράφεται παρακάτω. Δέον όπως διανείμετε εις τα μέλη της Στοάς σας καθως και εις την Μεγάλη Γραμματεία το εγκεκριμένο αντίγραφο.
Στον εγκεκριμμένο εσωτερικό κανονισμό δέον οπως στο τέλος του εγγράφου υπάρχει το κάτωθι κείμενο:
ΕΘΝΙΚΗ ΜΕΓΑΛΗ ΣΤΟΑ ΤΗΣ ΕΛΛΑΔΟΣ
Εν Αθήναις την {Ημερομηνία επιστολής}

Ουδέν εκ των οριζομένων εις τον παρόντα Εσωτερικόν Κανονισμόν δύναται να ερμηνευθεί ως αντικατάστασις ή τροποποίησις των κανόνων του Βιβλίου Γενικών Νόμων και Κανονισμών δια την διακυβέρνησιν της Συντεχνίας, οι οποίοι μνημονεύονται εις το παρόν, ενώ εις περίπτωσιν αντιφάσεως, υπερισχύει πάντοτε το Βιβλίον των Συνταγμάτων.

Ο παρών Εσωτερικός Κανονισμός ενεκρίθη υπό του Σεβτ. Μεγάλου Διδασκάλου με την υπ’ αριθμόν πρωτ. [b][size=16]{Αριθμός Πρωτοκόλλου}[/size][/b], επιστολή εγκρίσεώς του.


Ο Μέγας Γραμματεύς                                                                         Ο Μέγας Διδάσκαλος
ΠΣεβ. Αδ. Δημήτριος Σκιαδόπουλος                             Σεβτ. Αδ. Ιωάννης Μπενετάτος`;
db.migrate('template-kanonismos-body-2026-10', (tx) => {
  const ts = tx.all('letter_templates').filter(isKanonismos);
  if (ts.length) for (const t of ts) { if (!/αντιγραφο/.test(foldName(t.name))) tx.update('letter_templates', t.id, { body: KANONISMOS_BODY }); }
  else tx.insert('letter_templates', { name: 'Έγκριση Εσωτερικού Κανονισμού', subject: 'Έγκριση Εσωτερικού Κανονισμού', body: KANONISMOS_BODY, active: 1 });
});
// Ο εγκεκριμένος Εσωτερικός Κανονισμός (PDF) μιας επιστολής → { blob, name }
// Μετά την «Αποθήκευση»: το τελικό PDF (εξώφυλλο + ειδικό σήμα σε κάθε σελίδα)· αλλιώς (ή { original: true }) το αρχικό
export const regFinal = (x) => !!(x && x.reg_final_file && x.reg_final_of === x.reg_file);
export async function regPdf(x, { original = false } = {}) {
  if (!original && regFinal(x)) { const fb = await db.file(x.reg_final_file); if (fb) return { blob: new Blob([fb], { type: 'application/pdf' }), name: x.reg_final_name || x.reg_name || 'Εσωτερικός Κανονισμός.pdf' }; }
  const bytes = x && x.reg_file ? await db.file(x.reg_file) : null;
  if (!bytes) throw new Error('Δεν βρέθηκε το PDF του Εσωτερικού Κανονισμού.');
  return { blob: new Blob([bytes], { type: 'application/pdf' }), name: x.reg_name || 'Εσωτερικός Κανονισμός.pdf' };
}
// Παραλήπτες της Έγκρισης Εσωτερικού Κανονισμού: ΜΟΝΟ η αρμόδια Επαρχιακή Μεγάλη Γραμματεία της Στοάς και η Γραμματεία της Στοάς
// (όχι οι άλλες Επαρχίες)· Κοιν.: Μέγας Διδάσκαλος, Αναπληρωτής Μ.Δ., Βοηθός Μ.Δ. (εν ενεργεία, Επετηρίδα → κύριο email Μητρώου)
export const KAN_CC_OFFICES = [['Μέγας Διδάσκαλος', 'ΜΔ'], ['Αναπληρωτής Μέγας Διδάσκαλος', 'ΑνΜΔ'], ['Βοηθός Μέγας Διδάσκαλος', 'ΒθΜΔ']];
export function kanonismosRecipients(no) {
  const l = lodgeByNumber(String(no || '').trim());
  if (!l) return null;
  const T = (v) => String(v ?? '').trim(), p = provinceOfLodge(l), missing = [];
  const prov = p ? T(p.email) || T(provinceOfficer(p, 'gs')?.email) : '';
  if (!prov) missing.push(`Επαρχιακή Μ. Γραμματεία${p ? ' ' + T(p.short) : ''}`);
  const so = lodgeOfficer(l, 'secretary'), sec = T(so && so.email) || T(l.email);
  if (!sec) missing.push(`Γραμματέας Στοάς ${l.number}`);
  const offs = activeOfficers(), cc = [], ccNames = [];
  for (const [office, abbr] of KAN_CC_OFFICES) {
    const o = offs.find((x) => T(x.title).replace(/\s*\(.*\)\s*$/, '') === office), pp = o && o.member_id ? person(o.member_id) : null;
    const em = (pp && (primaryEmailOf(pp.member) || pp.email)) || (abbr === 'ΜΔ' ? splitEmails(db.setting('gm_email'))[0] || '' : '');
    if (em) cc.push(em); else missing.push(abbr);
    ccNames.push(office);
  }
  const uniq = (a) => [...new Map(a.filter(Boolean).map((e) => [e.toLowerCase(), e])).values()].join(', ');
  return { to: uniq([prov, ...splitEmails(sec)]), cc: uniq(cc), missing,
    toName: `${p ? `την Επαρχιακή Μεγάλη Γραμματεία της ${T(p.short)} και ` : ''}τον Γραμματέα της Στοάς «${T(l.name)}» υπ’ αριθ. ${l.number}`,
    ccName: ccNames.join('\n') };
}
// «Αποθήκευση» επιστολής Έγκρισης Εσωτερικού Κανονισμού (με αριθμό πρωτοκόλλου):
//   1. ο αριθμός πρωτοκόλλου, η ημερομηνία και η Στοά γράφονται μόνιμα στο θέμα και στο κείμενο (αντί για {πεδία})
//   2. το ΕΙΔΙΚΟ ΣΗΜΑ ξαναφτιάχνεται με τον τελικό αριθμό πρωτοκόλλου (η Στοά: όπως επιλέχθηκε στο σήμα)
//   3. τελικό PDF Κανονισμού: εξώφυλλο η επιστολή έγκρισης + ο Κανονισμός με το σήμα στο κάτω μέρος κάθε σελίδας
export async function finalizeKanonismos(id, { lodgeNo = '', onStep = null } = {}) {
  const r = db.get('letters', id), t = r && r.template_id ? db.get('letter_templates', r.template_id) : null;
  if (!r || isExt(r) || !(isKanonismos(t) || r.reg_file || r.approval_lodge)) return null;
  if (!r.protocol_seq) return { pending: true };
  const { approvalLodge, approvalDataUrl } = await import('./approval-stamp.js');
  const no = String(r.approval_lodge || (approvalLodge(lodgeNo) ? lodgeNo : '') || '').trim(), al = no ? approvalLodge(no) : null;
  const c = no ? fillContext({ lodge_number: no }) : {};
  const fill = (s) => fillPlaceholders(letterFields(s, r), c);
  const patch = {};
  if (no && no !== String(r.approval_lodge || '')) patch.approval_lodge = no;
  // παραλήπτες της Στοάς του σήματος (μία φορά ανά Στοά· οι χειροκίνητες αλλαγές μετά μένουν)
  let missing = [];
  if (no && String(r.rcpt_lodge || '') !== no) { const k = kanonismosRecipients(no); if (k) { missing = k.missing; Object.assign(patch, { recipient_name: k.toName, recipient_email: k.to, cc_name: k.ccName, cc_email: k.cc, rcpt_lodge: no }); } }
  for (const k of ['subject', 'body']) { const v = fill(r[k]); if (v !== r[k]) patch[k] = v; }
  if (al && (r.protocol_image || isKanonismos(t))) { const img = await approvalDataUrl({ protocol: String(r.protocol_seq), date: r.letter_date, lodge: al }); if (img && img !== r.protocol_image) patch.protocol_image = img; }
  const x = { ...r, ...patch };
  let final = null, pages = 0, err = null;
  if (x.reg_file) try {
    if (onStep) onStep('⏳ Ετοιμάζεται το PDF του Εσωτερικού Κανονισμού (εξώφυλλο + ειδικό σήμα σε κάθε σελίδα)…');
    const reg = await db.file(x.reg_file);
    if (!reg) throw new Error('δεν βρέθηκε το PDF του Κανονισμού');
    const { stampedRegulation } = await import('./kanonismos-pdf.js');
    const cover = await letterPdf(x);
    const ab = approvalBlock(letterFields(x.body, x)), endImg = ab ? await approvalImage(ab.block) : null; // «Εικόνα έγκρισης ΜΔ» στο τέλος του Κανονισμού
    final = await stampedRegulation({ cover: await cover.blob.arrayBuffer(), regulation: reg, stamp: protocolImage(x), endImage: endImg ? endImg.dataUrl : '', title: `${x.protocol_seq} - Εγκεκριμένος Εσωτερικός Κανονισμός`, author: db.setting('organization_name') || '' });
    pages = (await window.PDFLib.PDFDocument.load(final)).getPageCount();
  } catch (e) { err = e; final = null; } // ο αριθμός πρωτοκόλλου γράφεται παντού ακόμη κι αν το PDF δεν γίνει
  if (Object.keys(patch).length || final) await saveFinal();
  if (err) throw err;
  return { pages, patch, missing };
  async function saveFinal() {
  return db.save(`Επιστολή ${x.protocol_no || id}: Εσωτ. Κανονισμός με αρ. πρωτ. παντού${final ? ' + τελικό PDF' : ''}`, (tx) => {
    if (Object.keys(patch).length) tx.update('letters', id, patch);
    if (final) {
      const path = `letters/kanonismos-${id}-final.pdf`, base = String(x.reg_name || 'Εσωτερικός Κανονισμός.pdf').replace(/\.pdf$/i, '');
      tx.putFile(path, final);
      tx.update('letters', id, { reg_final_file: path, reg_final_of: x.reg_file, reg_final_name: `${x.protocol_seq} - ΕΓΚΕΚΡΙΜΕΝΟΣ - ${base}.pdf` });
    }
  });
  }
}
// Οι επιστολές έγκρισης που έχουν ήδη PDF Κανονισμού: η Στοά του σήματος από το όνομα του αρχείου («… αρ. 107.pdf»)
// Εφάπαξ: η επιστολή Επίσκεψης με Αρ. Πρωτ. 20618 στη νέα μορφή παραληπτών (Προς η Στοά · Κοιν. η Επαρχιακή Μεγάλη Γραμματεία της)·
// το κείμενό της μένει όπως διορθώθηκε
db.migrate('visit-letter-20618-recipients-2026-12', (tx) => {
  const x = tx.all('letters').find((l) => Number(l.protocol_seq) === 20618 && l.category === 'ΕΠΙΣΚΕΨΗ' && l.visit_id);
  const v = x && tx.get('visits', x.visit_id); if (!v) return;
  const r = visitRecipients(fillContext({ visit: v }));
  tx.update('letters', x.id, { recipient_name: r.toName, recipient_email: r.to, cc_email: r.cc, cc_name: r.ccName });
});
db.migrate('kanonismos-approval-lodge-2026-12', (tx) => {
  for (const l of tx.all('letters')) {
    if (!l.reg_file || l.approval_lodge) continue;
    const m = /(?:αρ|αριθ)\.?\s*(\d{1,3})(?!\d)/iu.exec(String(l.reg_name || ''));
    if (m) tx.update('letters', l.id, { approval_lodge: m[1] });
  }
});
// Ολικό PDF Έγκρισης Κανονισμού (εισαγωγική επιστολή + εγκεκριμένος Κανονισμός με σήμα σε κάθε σελίδα + Εικόνα έγκρισης ΜΔ)·
// αν δεν έχει ακόμη παραχθεί (ή άλλαξε το αρχείο), παράγεται τώρα
export const isKanFull = (x) => !!(x && x.reg_file && !isExt(x));
const kanDriveTitle = (x) => String((regFinal(x) && x.reg_final_name) || `${x.protocol_seq || ''} - ΕΓΚΕΚΡΙΜΕΝΟΣ - ${String(x.reg_name || 'Εσωτερικός Κανονισμός').replace(/\.pdf$/i, '')}`).replace(/\.pdf$/i, '');
export async function kanFullPdf(x) {
  if (!regFinal(x)) {
    if (!x.protocol_seq) throw new Error('Το ολικό PDF γίνεται αφού η επιστολή πάρει αριθμό πρωτοκόλλου («✅ Έτοιμη»).');
    await finalizeKanonismos(x.id, { lodgeNo: x.approval_lodge || '', onStep: (t) => toast(t) });
    x = db.get('letters', x.id);
  }
  if (!regFinal(x)) throw new Error('Δεν έγινε το ολικό PDF του Εσωτερικού Κανονισμού.');
  return regPdf(x);
}
async function saveKanToDrive(x) {
  const { uploadFile } = await import('../core/drive.js');
  const r = await kanFullPdf(x), y = db.get('letters', x.id) || x, title = kanDriveTitle(y);
  const p = await uploadFile(r.blob, title + '.pdf', 'application/pdf');
  const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
  await db.save(`Drive: ${title}`, (tx) => tx.update('letters', x.id, { drive_docx: '', drive_pdf: p.webViewLink || '', drive_saved_at: now, drive_title: title }));
}
async function downloadReg(x, b, opt = {}) {
  const old = b && b.textContent; if (b) { b.disabled = true; b.textContent = '⏳'; }
  try { const r = await regPdf(x, opt); download(r.name, r.blob, 'application/pdf'); } catch (e) { toast(e.message || String(e), 'error'); } finally { if (b) { b.disabled = false; b.textContent = old; } }
}

// «📂 ΑΡΧΕΙΟ ΕΞΕΡΧΟΜΕΝΩΝ ΜΕΓΑΛΗΣ ΓΡΑΜΜΑΤΕΙΑΣ» (φάκελος Drive) και ο τελευταίος αριθμός πρωτοκόλλου (Βιβλίο Πρωτοκόλλου / φάκελος Drive)
const lastProtocol = () => (protocolBook()[0] || {}).protocol_seq || null;
const outgoingBar = () => `<div class="toolbar outgoing-bar noprint opt2">${outgoingProtocolBtn('📂 ΑΡΧΕΙΟ ΕΞΕΡΧΟΜΕΝΩΝ ΜΕΓΑΛΗΣ ΓΡΑΜΜΑΤΕΙΑΣ', 'protogreen')}
<span class="muted" style="align-self:center">Τελευταίος αρ. πρωτ.: <b class="official-number" id="lastProto">${esc(lastProtocol() || '—')}</b> <small id="lastProtoSrc">(Βιβλίο Πρωτοκόλλου)</small></span>
${driveReady() ? '<button type="button" class="btn small" data-act="driveLast" title="Ο μεγαλύτερος αριθμός στα αρχεία του φακέλου Εξερχομένων στο Drive">🔄 Έλεγχος στο Drive</button>' : ''}</div>`;
async function refreshDriveLast(el) {
  const b = el.querySelector('#lastProto'), src = el.querySelector('#lastProtoSrc');
  if (!b) return;
  const n = await driveMaxProtocol(), book = lastProtocol();
  const best = Math.max(n || 0, book || 0) || null;
  b.textContent = best || '—';
  src.textContent = n == null ? '(Drive: κανένα αρχείο με αριθμό)' : n >= (book || 0) ? `(φάκελος Drive · ${new Date().toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' })})` : `(Βιβλίο Πρωτοκόλλου · Drive: ${n})`;
}

// «📄 Σελιδοποίηση εγγράφου»: Συνεχόμενο (ένα φύλλο, όπως πάντα) ή Σελιδοποίηση Α4 (σελίδες με μικρά περιθώρια).
// Η επιλογή αποθηκεύεται με την επιστολή (page_mode) και ορίζει τι εκτυπώνεται, γίνεται PDF, αποθηκεύεται στο Drive και στέλνεται.
const pageModeBox = (x, cls = 'full') => `<div class="${cls} pagemode noprint"><b>📄 Σελιδοποίηση εγγράφου:</b><span class="seg" role="radiogroup">${Object.entries(PAGE_MODES).map(([k, v]) =>
  `<label title="${k === 'a4' ? 'Κανονικές σελίδες Α4 με μικρά περιθώρια — για σωστή εκτύπωση πολυσέλιδου κειμένου' : 'Ένα φύλλο Α4· το μακρύ κείμενο σμικρύνεται για να χωρέσει'}"><input type="radio" name="page_mode" value="${k}"${pageMode(x) === k ? ' checked' : ''}>${k === 'a4' ? '📑' : '📜'} ${esc(v)}</label>`).join('')}</span><small class="muted pm-note"></small></div>`;
// Σημείωση κάτω από την επιλογή: πόσες σελίδες βγαίνουν / αν το κείμενο ξεπερνά τη μία σελίδα
async function pageNote(paper, note) {
  if (!paper || !note) return;
  if (paper.classList.contains('paged')) {
    const n = await paginatePaper(paper);
    note.innerHTML = `✓ Σελιδοποίηση Α4: <b>${n} ${n === 1 ? 'σελίδα' : 'σελίδες'}</b> — έτσι εκτυπώνεται, γίνεται PDF, αποθηκεύεται και στέλνεται.`;
  } else note.innerHTML = overflowsPage(paper)
    ? '<span class="warn">⚠ Το κείμενο ξεπερνά τη μία σελίδα: στο «Συνεχόμενο» σμικρύνεται για να χωρέσει σε ένα φύλλο. Για εκτύπωση σε κανονικές σελίδες επιλέξτε «📑 Σελιδοποίηση Α4».</span>'
    : 'Το κείμενο χωρά σε μία σελίδα Α4.';
}

function letterForm(x, query = {}) {
  const tpl = templates();
  return `<form id="lf" class="grid card">
<div><label>Πρότυπο / Περίπτωση</label><select name="template_id" id="tplSel"><option value="">— Επιλογή —</option>${tpl.map((t) => `<option value="${t.id}"${Number(x.template_id) === t.id ? ' selected' : ''}>${t.id}. ${esc(t.name)}</option>`).join('')}</select></div>
<div class="opt2"><label>Ημερομηνία</label><input type="date" name="letter_date" value="${esc(x.letter_date || today())}"></div>
${deadBox(x)}
${fillPanel(x, query)}
<div class="full"><label>🔎 Παραλήπτης από τον Κατάλογο / Μητρώο</label><input id="rcptPick" placeholder="Επαρχία, Στοά, ΕπΜΔ, όνομα μέλους…" autocomplete="off"></div>
<input type="hidden" name="recipient_member_id" value="${esc(x.recipient_member_id || '')}"><input type="hidden" name="visit_id" value="${esc(x.visit_id || '')}"><input type="hidden" name="category" value="${esc(category(x))}">
<div><label>Παραλήπτης («Προς»)</label><input name="recipient_name" value="${esc(x.recipient_name || '')}"></div>
<div><label>Email παραλήπτη</label><input name="recipient_email" value="${esc(x.recipient_email || '')}" inputmode="email" placeholder="πολλά με κόμμα"><input id="emailPick" class="subpick" placeholder="+ Προσθήκη email από επαφή ή ομάδα…" autocomplete="off"></div>
<div class="full opt2"><label>Κοιν. (στο έντυπο, κάτω από το «Προς»)</label><input id="ccPick" class="subpick" placeholder="🔎 Κοιν.: επαφή ή ομάδα (μπαίνει στο έντυπο και το email της στους παραλήπτες)…" autocomplete="off"><textarea name="cc_name" rows="2" style="min-height:0">${esc(x.cc_name || '')}</textarea>
<label style="margin-top:6px">Email Κοιν. (Cc)</label><input name="cc_email" value="${esc(x.cc_email || '')}" inputmode="email" placeholder="email με κόμμα — στην Κοιν. του email"><input type="hidden" name="rcpt_lodge" value="${esc(x.rcpt_lodge || '')}"></div>
<div class="full opt2"><label>Κρυφή Κοιν. (BCC)</label><input name="bcc_email" value="${esc(letterBcc(x))}" inputmode="email" placeholder="email με κόμμα"><small class="muted">Μόνο στην αποστολή email (Bcc)· δεν εμφανίζεται στο έντυπο / PDF. Προεπιλογή σε κάθε νέα επιστολή: Ρυθμίσεις → Κοινοποίηση επιστολών → «Κρυφή κοινοποίηση (Bcc)».</small></div>
<div class="full"><label>Θέμα</label><input name="subject" value="${esc(x.subject || '')}" required></div>
<div class="full"><label>Κείμενο</label><textarea name="body" required>${esc(x.body || '')}</textarea><div class="toolbar noprint opt2" style="margin-top:4px"><button type="button" class="btn small" data-act="linkword" title="Επιλέξτε μια λέξη στο Κείμενο και πατήστε">🔗 Link σε λέξη</button></div><small class="muted">Επιλέξτε μια λέξη (π.χ. ΔΗΛΩΣΗ) και πατήστε «🔗 Link σε λέξη»: γράφεται [ΔΗΛΩΣΗ](https://…) και στο PDF/στην επιστολή η λέξη γίνεται σύνδεσμος που ανοίγει με κλικ. Και οι σύνδεσμοι (https://… ή www.…) μένουν ενεργοί στο τελικό έγγραφο.</small></div>
${protoImageBox(x)}
<div class="opt2"><label>Κατάσταση</label><select name="status"><option value="draft"${x.status !== 'ready' ? ' selected' : ''}>Πρόχειρη</option><option value="ready"${x.status === 'ready' ? ' selected' : ''}>Έτοιμη</option></select></div>
<div class="opt2"><label>Υπογράφων</label><select name="signer">${Object.entries(LETTER_SIGNERS()).map(([k, v]) => `<option value="${k}"${(x.signer || actor()) === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
<div class="opt2"><label>Χαιρετισμός (αποφώνηση)</label><input name="closing" value="${esc(letterClosing(x))}" list="closingList" placeholder="π.χ. Με αδελφική αγάπη και εκτίμηση," data-help="Η φράση πριν από την υπογραφή — αλλάζει ελεύθερα· με την αλλαγή Υπογράφοντα μπαίνει η προεπιλογή του (αν δεν την έχετε αλλάξει).">
<datalist id="closingList">${[...new Set([GM_CLOSING, String(db.setting('closing') || '').trim(), 'Με αδελφικούς χαιρετισμούς,', 'Με τιμή και αδελφική αγάπη,', 'Με εκτίμηση,'].filter(Boolean))].map((c) => `<option value="${esc(c)}">`).join('')}</datalist></div>
<div class="opt2"><label>Αποστολή email από</label><select name="mail_kind" data-help="Από ποιον λογαριασμό θα σταλεί το email της επιστολής. Προεπιλογή: info@· για ειδικές περιπτώσεις (π.χ. επιστολή του ΜΔ) επιλέξτε grand.secretary@.">${[['', `${senderFor('general')} — προεπιλογή`], ...Object.entries(MAIL_SENDERS).filter(([k]) => senderFor(k) !== senderFor('general')).map(([k, v]) => [k, `${senderFor(k)} — ${v.label}`])].map(([k, v]) => `<option value="${k}"${(MAIL_KINDS[x.mail_kind] && senderFor(x.mail_kind) !== senderFor('general') ? x.mail_kind : '') === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
${pageModeBox(x, 'full opt2')}
<div class="full more-row"><button type="button" class="btn more-toggle" data-more="Ημερομηνία · Κοιν. · BCC · Υπογράφων · Χαιρετισμός · Αποστολέας · Σελιδοποίηση">⚙ Περισσότερες επιλογές</button></div>
<div class="full toolbar form-actions"><button class="btn${x.protocol_seq ? ' primary' : ''}">💾 Αποθήκευση</button>${x.protocol_seq ? '' : '<button type="button" class="btn primary" data-act="ready">✅ Έτοιμη: Αποθήκευση & απόδοση αρ. πρωτοκόλλου</button>'}<button type="button" class="btn" data-act="preview">👁 Προεπισκόπηση</button><button type="button" class="btn" data-act="form">🖋 Ψηφιακό Έντυπο</button><button type="button" class="btn" data-act="word">⬇ Word</button>
<a class="btn" href="${x.id ? '#/letters/' + x.id : '#/letters'}">Ακύρωση</a></div></form>
<section id="pv" class="print-area" hidden></section>`;
}

function mountLetterForm(el, x, isNew) {
  const f = el.querySelector('#lf');
  // Σταθεροί παραλήπτες νέας επιστολής (Ρυθμίσεις): μένουν όταν το πρότυπο / η επιλογή παραλήπτη συμπληρώνει τα δικά του email
  const defTo = isNew ? db.setting('letter_default_to') || '' : '', defSet = new Set(splitEmails(defTo).map((e) => e.toLowerCase()));
  const withDef = (v) => (defTo ? mergeEmails(v, defTo) : v);
  const onlyDef = () => splitEmails(f.recipient_email.value).every((e) => defSet.has(e.toLowerCase()));
  // Χαιρετισμός (αποφώνηση): επεξεργάσιμος· με αλλαγή Υπογράφοντα μπαίνει η προεπιλογή του (ΜΔ: «Με αδελφική αγάπη και εκτίμηση,»)
  // μόνο αν το πεδίο είναι κενό ή έχει ακόμη την προηγούμενη προεπιλογή — ό,τι γράψατε εσείς μένει
  if (f.signer && f.closing) {
    let prevAuto = letterClosing({ signer: f.signer.value });
    f.signer.addEventListener('change', () => {
      const auto = letterClosing({ signer: f.signer.value }), cur = f.closing.value.trim();
      if (!cur || cur === prevAuto) { f.closing.value = auto; f.closing.dispatchEvent(new Event('input', { bubbles: true })); }
      prevAuto = auto;
    });
  }
  // Υπογράφων ο Μέγας Διδάσκαλος (νέα επιστολή): χωρίς τους σταθερούς παραλήπτες και το Bcc της Γραμματείας· επιστροφή σε άλλον υπογράφοντα → ξανά οι προεπιλογές
  if (isNew && f.signer) {
    const defBcc = db.setting('letter_default_bcc') || '';
    f.signer.addEventListener('change', () => {
      if (isGmSigner(f.signer.value)) {
        if (onlyDef()) f.recipient_email.value = '';
        if (!f.bcc_email.value.trim() || f.bcc_email.value.trim() === defBcc.trim()) f.bcc_email.value = '';
        if (f.cc_email) f.cc_email.value = mergeEmails(f.cc_email.value, gmCcOf());
      } else {
        if (f.cc_email) { const g = new Set(splitEmails(gmCcOf()).map((e) => e.toLowerCase())); f.cc_email.value = splitEmails(f.cc_email.value).filter((e) => !g.has(e.toLowerCase())).join(', '); }
        if (!f.recipient_email.value.trim() && defTo) f.recipient_email.value = defTo;
        if (!f.bcc_email.value.trim() && defBcc) f.bcc_email.value = defBcc;
      }
      f.recipient_email.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  attachPicker(el.querySelector('#rcptPick'), contactItems, (c) => {
    f.recipient_name.value = c.name || ''; f.recipient_email.value = withDef(c.email || ''); f.recipient_member_id.value = c.member_id || '';
    const l = c.lodge_number && lodgeByNumber(c.lodge_number); // Στοά ως παραλήπτης → και τα {Στοά}, {Αρ. Στοάς} του προτύπου (θέμα, κείμενο)
    if (l) { fv.value = ''; fl.value = `${l.number} · ${l.name}`; apply(false); }
  });
  // Προσθήκη (όχι αντικατάσταση): email παραληπτών και Κοιν. από επαφές/ομάδες
  const addEmails = (v) => { f.recipient_email.value = [...new Set([...splitEmails(f.recipient_email.value), ...splitEmails(v)])].join(', '); f.recipient_email.dispatchEvent(new Event('input', { bubbles: true })); };
  attachPicker(el.querySelector('#emailPick'), contactItems, (c) => addEmails(c.email));
  attachPicker(el.querySelector('#ccPick'), contactItems, (c) => {
    const lines = f.cc_name.value.split('\n').map((s) => s.trim()).filter(Boolean);
    if (c.name && !lines.includes(c.name)) f.cc_name.value = [...lines, c.name].join('\n');
    addEmails(c.email); f.cc_name.dispatchEvent(new Event('input', { bubbles: true }));
  });
  // Πρότυπο + στοιχεία από τη βάση → κείμενο, θέμα, παραλήπτες
  const box = el.querySelector('#fillBox'), fv = el.querySelector('#fillVisit'), fl = el.querySelector('#fillLodge'), fd = el.querySelector('#fillDate'), state = el.querySelector('#fillState');
  let tpl = x.template_id ? db.get('letter_templates', x.template_id) : null, auto = { body: f.body.value, subject: f.subject.value }, autoRcpt = null;
  const ctx = () => {
    const v = fv.value ? db.get('visits', fv.value) : null;
    if (v) return fillContext({ visit: v });
    const no = String(fl.value).split('·')[0].trim(), l = no ? lodgeByNumber(no) : null;
    return fillContext({ lodge_number: l ? l.number : '', date: fd.value });
  };
  const apply = (force) => {
    if (!tpl) return;
    const c = ctx(); if (c.visit_id) f.visit_id.value = c.visit_id;
    const body = fillPlaceholders(tpl.body, c), subject = tpl.subject ? fillPlaceholders(tpl.subject, c) : f.subject.value;
    const edited = (f.body.value.trim() && f.body.value !== auto.body) || (f.subject.value.trim() && f.subject.value !== auto.subject);
    if (!force && edited && !confirmDo('Αντικατάσταση του κειμένου με το πρότυπο συμπληρωμένο από τη βάση;')) return;
    f.body.value = body; f.subject.value = subject; auto = { body, subject };
    if (tpl.closing) f.closing.value = tpl.closing;
    if (LETTER_CATEGORIES[tpl.category]) f.category.value = tpl.category;
    if (tpl.category === 'ΣΓΥ' && !f.recipient_name.value.trim()) f.recipient_name.value = SGY_TO_NAME; // παραλήπτες: όλα τα μέλη σε Bcc
    if (c.lodge && (tpl.key === REP_VISIT.key || tpl.key === GM_VISIT.key)) { // Επίσκεψη: Προς η Στοά · Κοιν. η Επαρχιακή Μεγάλη Γραμματεία
      const r = visitRecipients(c);
      f.recipient_name.value = r.toName; f.recipient_email.value = r.to; f.cc_email.value = r.cc; f.cc_name.value = r.ccName; f.recipient_member_id.value = ''; autoRcpt = f.recipient_email.value;
    } else if (c.lodge && (onlyDef() || f.recipient_email.value === autoRcpt)) {
      const r = lodgeRecipients(c);
      const repMail = c.repEmail && /\{\s*Εκπρόσωπος\s*\}/.test(tpl.body + (tpl.subject || '')) ? c.repEmail : '';
      f.recipient_name.value = r.toName; f.recipient_email.value = withDef([...new Set([r.to, r.cc, repMail].join(', ').split(/\s*,\s*/).filter(Boolean))].join(', ')); f.recipient_member_id.value = ''; autoRcpt = f.recipient_email.value;
    }
    const miss = missingPlaceholders(body + ' ' + subject);
    state.innerHTML = c.lodge ? `✓ Στοά «${esc(c.lodge)}»${c.lodge_number ? ' αρ. ' + esc(c.lodge_number) : ''}${c.date ? ` · ${esc(dayWithArticle(c.date))}, ${esc(dateWords(c.date))}` : ''}${c.rep ? ` · Εκπρόσωπος: ${esc(c.rep)}` : ''}`
      + (miss.length ? ` — <span class="warn">λείπουν: ${miss.map((k) => '{' + esc(k) + '}').join(', ')}</span>` : '')
      + (tpl.key === GM_VISIT.key && c.lodge && !lodgeRecipients(c).lodgeMail ? ' — <span class="warn">η Στοά δεν έχει email (Συμβολικές Στοές)</span>' : '') : 'Επιλέξτε Επίσκεψη ή Στοά και ημερομηνία.';
  };
  // Έγκριση Εσωτ. Κανονισμού: παραλήπτες από τη Στοά του σήματος (Προς: Επαρχιακή Μ. Γραμματεία + Γραμματεία Στοάς · Κοιν.: ΜΔ, ΑνΜΔ, ΒθΜΔ)
  const setKanRcpt = (n) => { const r = kanonismosRecipients(n); if (!r) return;
    f.recipient_name.value = r.toName; f.recipient_email.value = r.to; f.cc_name.value = r.ccName; f.cc_email.value = r.cc; f.recipient_member_id.value = ''; f.rcpt_lodge.value = String(n);
    if (r.missing.length) toast(`Λείπει email: ${r.missing.join(', ')} — συμπληρώστε το χειροκίνητα.`, 'error'); };
  const pbox = el.querySelector('#protoBox'), setProto = (v) => { f.protocol_image.value = v; pbox.querySelector('.proto-preview').innerHTML = protoPreview(v); };
  el.querySelector('#protoImgFile').addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try { setProto(await pngDataUrl(file)); } catch { toast('Δεν διαβάστηκε η εικόνα· δοκιμάστε PNG ή JPG.'); }
    e.target.value = '';
  });
  let regPending = null; // { name, bytes } — νέο PDF Κανονισμού, αποθηκεύεται μαζί με την επιστολή
  el.querySelector('#regFile').addEventListener('change', async (e) => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (String.fromCharCode(...bytes.slice(0, 4)) !== '%PDF') { toast('Το αρχείο δεν είναι PDF.', 'error'); return; }
    regPending = { name: file.name.replace(/\.pdf$/i, '') + '.pdf', bytes }; f.reg_remove.value = '';
    pbox.querySelector('.reg-name').innerHTML = regLabel(x, regPending.name);
  });
  el.querySelector('#tplSel').addEventListener('change', (e) => {
    tpl = db.get('letter_templates', e.target.value);
    const cond = isCondolence(tpl);
    pbox.hidden = cond || !(f.protocol_image.value || x.reg_file || asksProtoImage(tpl));
    box.hidden = cond || !(tpl && hasPlaceholders([tpl.body, tpl.subject].join(' ')));
    dbox.hidden = !cond; if (cond) addCondCc();
    if (tpl) apply(false);
    // «Έγκριση Εσωτερικού Κανονισμού»: ανοίγει αμέσως το ΕΙΔΙΚΟ ΣΗΜΑ ΕΓΚΡΙΣΗΣ (αν δεν έχει ήδη εικόνα)
    if (isKanonismos(tpl) && !f.protocol_image.value) el.querySelector('[data-act=approvalStamp]').click();
  });
  // Συλλυπητήρια: Κοιν. (email) όλες οι Επαρχιακές / Περιφερειακή Μ. Γραμματείες και οι Στοές Κέντρου · επιλογή του Αδελφού από το Μητρώο
  const dbox = el.querySelector('#deadBox');
  const addCondCc = () => { const add = condolenceCc(); if (add.length) f.cc_email.value = mergeEmails(f.cc_email.value, add.join(', ')); };
  let deadPrev = x.deceased_member_id && db.get('member_registry', x.deceased_member_id) ? deceasedInfo(db.get('member_registry', x.deceased_member_id)) : null;
  attachPicker(el.querySelector('#deadPick'), memberItems, (m) => {
    const info = deceasedInfo(m);
    f.body.value = fillDeceased(f.body.value, info, deadPrev).replace(/\[σημερινή ημερομηνία\]/g, dateWords(f.letter_date.value || today()));
    f.subject.value = fillDeceased(f.subject.value, info, deadPrev);
    f.deceased_member_id.value = m.id; deadPrev = info;
    el.querySelector('#deadState').innerHTML = `✓ <b>${esc(info.name)}</b> — ${esc(info.office)}${info.lodge ? ` · Στοά «${esc(info.lodge)}» υπ’ αρ. ${esc(info.no)}` : ' · <span class="warn">χωρίς Στοά στο Μητρώο</span>'}${info.died ? ` · ✝ ${esc(info.died)}` : ''}`;
  });
  if (!x.id && isCondolence(tpl)) addCondCc();
  fv.addEventListener('change', () => { if (fv.value) { fl.value = ''; fd.value = ''; } apply(true); });
  for (const i of [fl, fd]) i.addEventListener('change', () => { fv.value = ''; apply(true); });
  if (tpl && (!box.hidden || isCondolence(tpl)) && (fv.value || !f.body.value.trim() || hasPlaceholders(f.body.value))) apply(true);
  if (!x.id && isKanonismos(tpl) && !f.protocol_image.value) setTimeout(() => { const b = el.querySelector('[data-act=approvalStamp]'); if (b && b.isConnected) b.click(); }, 0); // νέα επιστολή από το μενού «+ Έγκριση Εσωτ. Κανονισμού»
  const cur = () => ({ ...x, ...Object.fromEntries(new FormData(f)), letter_date: f.letter_date.value || x.letter_date || today() });
  if (hasDriveToken()) refreshDriveLast(el).catch(() => {}); // ήδη συνδεδεμένοι στο Drive: ζωντανά, χωρίς παράθυρο
  bind(el, { driveLast: () => refreshDriveLast(el), linkword: () => insertLink(f.body),
    protoImgDel: () => setProto(''),
    regDel() { regPending = null; f.reg_remove.value = '1'; pbox.querySelector('.reg-name').innerHTML = '<span class="muted">Δεν έχει επισυναφθεί PDF.</span>'; },
    async approvalStamp() { // η εφαρμογή «Έγκριση Εσωτερικού Κανονισμού»: η εικόνα μπαίνει ως ΕΙΚΟΝΑ ΠΡΩΤΟΚΟΛΛΟΥ
      if (document.querySelector('.approval-app')) return; // ήδη ανοιχτό (π.χ. αυτόματο άνοιγμα με την επιλογή του προτύπου)
      const { openApprovalStamp } = await import('./approval-stamp.js');
      const no = String(fl.value).split('·')[0].trim() || (/(?:αριθ|αρ)\S*\s*(\d+)\s*$/i.exec(f.recipient_name.value) || [])[1] || '';
      const v = await openApprovalStamp({ protocol: String(x.protocol_seq || suggestedProtocol()), date: f.letter_date.value || x.letter_date || today(), lodge: f.approval_lodge.value || no, onDate: (d) => { f.letter_date.value = d; }, onLodge: (n) => { f.approval_lodge.value = n; setKanRcpt(n); } });
      if (v) { setProto(v); toast('Το ειδικό σήμα μπήκε ως ΕΙΚΟΝΑ ΠΡΩΤΟΚΟΛΛΟΥ.'); }
    }, ready() { f.status.value = 'ready'; f.requestSubmit(); }, form: () => openInDigitalForm(cur()), word: () => letterDocx(cur()), preview() {
    const d = Object.fromEntries(new FormData(f));
    const pv = el.querySelector('#pv');
    pv.innerHTML = letterPaper({ ...x, ...d, letter_date: d.letter_date || x.letter_date || today() });
    pv.hidden = false; pv.scrollIntoView({ behavior: 'smooth' });
    pageNote(pv.querySelector('.paper'), f.querySelector('.pm-note'));
  } });
  // Αλλαγή σελιδοποίησης: η προεπισκόπηση δείχνει αμέσως τη νέα εκδοχή
  for (const r of f.querySelectorAll('[name=page_mode]')) r.addEventListener('change', () => el.querySelector('[data-act=preview]').click());
  onSubmit(f, async (d) => {
    const emails = splitEmails(d.recipient_email), bad = emails.filter((e) => !EMAIL_RE.test(e));
    const bccs = splitEmails(d.bcc_email), badB = bccs.filter((e) => !EMAIL_RE.test(e));
    const badC = splitEmails(d.cc_email).filter((e) => !EMAIL_RE.test(e));
    if (bad.length || badB.length || badC.length) throw new Error('Μη έγκυρο email: ' + [...bad, ...badB, ...badC].join(', '));
    const row = { bcc_email: bccs.join(', '), subject: d.subject.trim(), body: d.body.trim(), template_id: d.template_id ? Number(d.template_id) : null, recipient_name: d.recipient_name.trim(),
      recipient_email: emails.join(', '), recipient_member_id: d.recipient_member_id ? Number(d.recipient_member_id) : null, visit_id: Number(d.visit_id) || x.visit_id || null, cc_name: String(d.cc_name || '').trim(), closing: String(d.closing || '').trim(), category: LETTER_CATEGORIES[d.category] ? d.category : 'ΕΠΙΣΤΟΛΗ', status: d.status, signer: d.signer, protocol_image: String(d.protocol_image || ''), approval_lodge: String(d.approval_lodge || '').trim(), cc_email: splitEmails(d.cc_email).join(', '), reg_history: String(d.reg_history || '').trim(), rcpt_lodge: String(d.rcpt_lodge || '').trim(), deceased_member_id: Number(d.deceased_member_id) || null, page_mode: pageMode(d) };
    if ('mail_kind' in d) row.mail_kind = MAIL_KINDS[d.mail_kind] ? d.mail_kind : ''; // '' = προεπιλογή (info@ ή του προτύπου)
    // Ημερομηνία: επεξεργάσιμη· αν αλλάξει από τον χρήστη μένει και όταν δοθεί αριθμός πρωτοκόλλου
    const ld = /^\d{4}-\d{2}-\d{2}$/.test(String(d.letter_date || '')) ? d.letter_date : (x.letter_date || today());
    row.letter_date = ld;
    if (ld !== (x.letter_date || today())) row.letter_date_manual = true;
    // «Έτοιμη» χωρίς αριθμό: πρόταση του επόμενου αριθμού πρωτοκόλλου ή χειροκίνητος
    const manualProtocol = row.status === 'ready' && !x.protocol_seq ? askProtocol({ table: 'letters', id: x.id }) : 0;
    if (manualProtocol === null) return;
    const id = await db.save(isNew ? `Νέα Επιστολή: ${row.subject}` : `Επιστολή ${x.protocol_no || x.id}: ενημέρωση`, (tx) => {
      const r = isNew ? tx.insert('letters', { ...row, source_letter_id: x.source_letter_id || null, visit_id: row.visit_id || x.visit_id || null }) : tx.update('letters', x.id, row);
      if (regPending) { const path = `letters/kanonismos-${r.id}-${Date.now()}.pdf`; tx.putFile(path, regPending.bytes); tx.update('letters', r.id, { reg_file: path, reg_name: regPending.name }); }
      else if (d.reg_remove) tx.update('letters', r.id, { reg_file: '', reg_name: '', reg_final_file: '', reg_final_name: '', reg_final_of: '' });
      if (row.status === 'ready') assignProtocol(tx, r.id, manualProtocol);
      return r.id;
    });
    // Έγκριση Εσωτερικού Κανονισμού: ο αριθμός πρωτοκόλλου παντού + τελικό PDF (εξώφυλλο + ειδικό σήμα σε κάθε σελίδα)
    let fin = null;
    try { fin = await finalizeKanonismos(id, { lodgeNo: String(fl.value).split('·')[0].trim(), onStep: (t) => toast(t) }); }
    catch (e) { toast(`Το τελικό PDF του Κανονισμού δεν δημιουργήθηκε: ${e.message || e}`, 'error'); }
    flash((d.status === 'ready' ? 'Η επιστολή είναι έτοιμη και πήρε αριθμό πρωτοκόλλου.' : isNew ? 'Η επιστολή αποθηκεύτηκε ως πρόχειρη (χωρίς αριθμό πρωτοκόλλου).' : 'Αποθηκεύτηκε.')
      + (fin && fin.missing && fin.missing.length ? ` ⚠ Λείπει email: ${fin.missing.join(', ')} — συμπληρώστε το στον κατάλογο (Συμβολικές Στοές / Επαρχίες / Επετηρίδα) ή στην επιστολή.` : '')
      + (fin && fin.pages ? ` Το PDF του Εσωτερικού Κανονισμού ετοιμάστηκε: εξώφυλλο η επιστολή έγκρισης και το ειδικό σήμα σε κάθε σελίδα (${fin.pages} σελίδες).` : fin && fin.pending ? ' Το τελικό PDF του Κανονισμού θα γίνει όταν η επιστολή πάρει αριθμό πρωτοκόλλου («Έτοιμη»).' : ''));
    go(`/letters/${id}`);
  });
}

// Αποστολή: λογαριασμός και Bcc — οι Επιστολές Επισκέψεων από τα γενικά εξερχόμενα (info@) με το Bcc των Επισκέψεων
// Κείμενο του email: το κείμενο της επιστολής, ο χαιρετισμός (αποφώνηση) και η υπογραφή, όπως στο έντυπο
const mailBody = (x) => { const p = signerProfile(x.signer);
  // Επιστολή Επίσκεψης: «Κοιν.: Επαρχιακή Μεγάλη Γραμματεία …» κάτω από την προσφώνηση
  const body = category(x) === 'ΕΠΙΣΚΕΨΗ' ? withCcUnderGreeting(letterFields(x.body, x), x.cc_name) : letterFields(x.body, x), hist = regHistoryText(x), m = hist ? /^[ \t]*Στον εγκεκριμ/mu.exec(body) : null; // ιστορικό: πριν από το «Στον εγκεκριμένο…»
  return [isGmSigner(x.signer) ? GM_MAIL_HEADER : '', m ? `${body.slice(0, m.index).replace(/\s+$/, '')}\n\n${hist}\n\n${body.slice(m.index)}` : body, m ? '' : hist, letterClosing(x), [p.name, p.title, db.setting('organization_name')].filter(Boolean).join('\n')].filter((t) => String(t || '').trim()).join('\n\n'); };
// Λογαριασμός αποστολής: της επιστολής (επιλογή στην καρτέλα αποστολής) → του προτύπου → όλες οι επιστολές από info@ (γενικά εξερχόμενα)
const MAIL_KINDS = { official: 1, general: 1, secretary: 1 };
const mailKind = (x) => { const t = x.template_id ? db.get('letter_templates', x.template_id) : null;
  return MAIL_KINDS[x.mail_kind] ? x.mail_kind : t && MAIL_KINDS[t.mail_kind] ? t.mail_kind : 'general'; };
// ΣΓΥ: όλα τα μέλη του Συμβουλίου σε Bcc (όχι ορατά μεταξύ τους)· Επίσκεψη: οι σταθεροί παραλήπτες Bcc των Ρυθμίσεων
const mailBcc = (x, to = '', cc = '') => bccWithout(mergeEmails(category(x) === 'ΕΠΙΣΚΕΨΗ' ? db.setting('visit_bcc') || '' : category(x) === 'ΣΓΥ' ? sgyEmails().join(', ') : '', letterBcc(x)), to, cc);
// PDF μιας επιστολής (χωρίς να είναι ανοιχτή στην οθόνη)
export const letterFileName = (x) => fileName(x);
export async function letterPdf(x) {
  if (isExt(x)) return extPdf(x); // έτοιμη επιστολή από εκτός εφαρμογής: το πρωτότυπο PDF
  const { paperPdf } = await import('../core/pdf.js');
  const host = Object.assign(document.createElement('div'), { className: 'print-area', innerHTML: letterPaper(x) });
  Object.assign(host.style, { position: 'fixed', left: '-10000px', top: '0' });
  document.body.appendChild(host);
  try { const p = host.querySelector('.paper'); fitPaper(p); return { blob: await paperPdf(p, { title: fileName(x) }), name: fileName(x) + '.pdf' }; }
  finally { host.remove(); }
}
// WhatsApp με το PDF της επιστολής: κινητό/tablet → κοινοποίηση του αρχείου (διαλέγετε WhatsApp ή WhatsApp Business)· υπολογιστής → λήψη PDF + WhatsApp έτοιμο για επισύναψη
const waText = (x) => fileName(x); // το μήνυμα είναι το όνομα του αρχείου, π.χ. «20545 - ΕΠΙΣΤΟΛΗ Θέμα»
export async function waSendPdf(x, b) {
  const old = b && b.textContent;
  if (b) { b.disabled = true; b.textContent = '⏳ Ετοιμάζεται το PDF…'; }
  try {
    const { blob } = await letterPdf(x);
    const name = latinFileName(fileName(x)) + '.pdf'; // λατινικό όνομα: τα ελληνικά αλλοιώνονται στο WhatsApp
    const file = new File([blob], name, { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name, text: waText(x) }); } catch (e) { if (e && e.name !== 'AbortError') throw e; }
    } else {
      download(name, blob, 'application/pdf');
      window.open('https://wa.me/?text=' + encodeURIComponent(waText(x)), '_blank', 'noopener');
      toast('Το PDF κατέβηκε· επισυνάψτε το (📎) στη συνομιλία του WhatsApp που άνοιξε.');
    }
  } finally { if (b) { b.disabled = false; b.textContent = old; } }
}
// Η επιστολή μιας Επίσκεψης (Έτοιμη, με αρ. πρωτοκόλλου)· αν δεν υπάρχει, καταχωρίζεται τώρα
export async function ensureVisitLetter(v) {
  const has = sortBy(db.all('letters').filter((l) => l.visit_id === v.id && l.status === 'ready'), (l) => -(l.protocol_seq || 0))[0];
  if (has) return has;
  const manual = askProtocol({}, 0, 'Για να επισυναφθεί το PDF, η επιστολή της Επίσκεψης θα καταχωριστεί ως «Έτοιμη» με αριθμό πρωτοκόλλου.');
  if (manual === null) throw new Error('Ακυρώθηκε.');
  const q = provinceLetter(v);
  const id = await db.save(`Νέα Επιστολή: ${q.subject}`, (tx) => {
    const r = tx.insert('letters', { subject: q.subject, body: q.body, template_id: q.template_id ? Number(q.template_id) : null, recipient_name: q.to_name, recipient_email: q.to_email, cc_email: q.cc_email || '',
      recipient_member_id: null, cc_name: q.cc_name || '', closing: q.closing || '', category: q.category || 'ΕΠΙΣΚΕΨΗ', status: 'ready', signer: actor(), letter_date: today(), visit_id: v.id });
    assignProtocol(tx, r.id, manual);
    return r.id;
  });
  return db.get('letters', id);
}

// ---------------------------------------------------------------- Έτοιμη επιστολή (PDF) από εκτός εφαρμογής
// Επιστολή που φτιάχτηκε αλλού και έχει ήδη αριθμό πρωτοκόλλου: καταχωρίζεται με το PDF της, τον αριθμό και την ημερομηνία της,
// ώστε το Αρχείο Επιστολών και το Βιβλίο Πρωτοκόλλου να είναι πλήρη. Το PDF μένει στα ιδιωτικά δεδομένα (letters/ext-…pdf).
export const isExt = (x) => !!(x && x.ext_pdf);
export async function extPdf(x) {
  const b = await db.file(x.ext_pdf);
  if (!b) throw new Error('Δεν βρέθηκε το PDF της επιστολής.');
  return { blob: new Blob([b], { type: 'application/pdf' }), name: fileName(x) + '.pdf' };
}
// «20575 - ΕΠΙΣΤΟΛΗ Θέμα.pdf» → { seq: 20575, subject: 'Θέμα' }
export function parseExtName(name) {
  const t = String(name || '').replace(/\.pdf$/i, '').replace(/_/g, ' ').trim(), m = /^\s*(\d{4,6})(?!\d)\s*[-–—.]?\s*(.*)$/.exec(t);
  if (!m) return { seq: '', subject: t };
  return { seq: m[1], subject: m[2].replace(/^(ΕΠΙΣΤΟΛΗ|ΕΠΙΣΚΕΨΗ|ΣΓΥ)\s+/i, '').trim() };
}
async function saveExtToDrive(x) {
  const { uploadFile } = await import('../core/drive.js');
  const { blob, name } = await extPdf(x), p = await uploadFile(blob, name, 'application/pdf');
  const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
  await db.save(`Drive: ${fileName(x)}`, (tx) => tx.update('letters', x.id, { drive_docx: '', drive_pdf: p.webViewLink || '', drive_saved_at: now, drive_title: fileName(x) }));
}
function extForm(x) {
  return `<h1>📎 Καταχώριση έτοιμης επιστολής (PDF)</h1>
<p class="muted">Για επιστολή που έγινε <b>εκτός εφαρμογής</b> και έχει ήδη αριθμό πρωτοκόλλου: επισυνάψτε το PDF, γράψτε τον αριθμό και την ημερομηνία της.
Μπαίνει στο <a href="#/letters">Αρχείο Επιστολών</a> και στο <a href="#/database/protocol">Βιβλίο Πρωτοκόλλου</a> όπως όλες (λήψη, email, WhatsApp, Drive με το πρωτότυπο PDF).
Από όνομα αρχείου «20575 - Θέμα.pdf» συμπληρώνονται αυτόματα αριθμός και θέμα.</p>
<form id="xf" class="grid card">
<div class="full"><label>PDF της επιστολής</label><input type="file" name="file" id="xFile" accept="application/pdf,.pdf"><small class="muted" id="xName">${x.ext_pdf_name ? `Τρέχον: ${esc(x.ext_pdf_name)} — επιλέξτε άλλο μόνο για αντικατάσταση.` : 'Δεν έχει επισυναφθεί PDF.'}</small></div>
<div><label>Αριθμός πρωτοκόλλου</label><input name="protocol_seq" inputmode="numeric" required value="${esc(x.protocol_seq || '')}" placeholder="π.χ. 20575"></div>
<div><label>Ημερομηνία επιστολής</label><input type="date" name="letter_date" required value="${esc(x.letter_date || today())}"></div>
<div class="full"><label>Θέμα</label><input name="subject" required value="${esc(x.subject || '')}"></div>
<div><label>Παραλήπτης («Προς»)</label><input name="recipient_name" value="${esc(x.recipient_name || '')}"></div>
<div><label>Email παραλήπτη</label><input name="recipient_email" value="${esc(x.recipient_email || '')}" inputmode="email" placeholder="πολλά με κόμμα"></div>
<div><label>Κατηγορία πρωτοκόλλου</label><select name="category">${Object.keys(LETTER_CATEGORIES).map((k) => `<option${k === category(x) ? ' selected' : ''}>${k}</option>`).join('')}</select></div>
<div><label class="chk"><input type="checkbox" name="sent"${x.sent_at ? ' checked' : ''}> Έχει ήδη σταλεί</label></div>
<div class="full"><label>Σημείωση (προαιρετική)</label><textarea name="ext_note" class="short">${esc(x.ext_note || '')}</textarea></div>
<div class="toolbar full"><button class="btn primary">💾 Καταχώριση στο Αρχείο &amp; στο Πρωτόκολλο</button>${x.id ? `<a class="btn" href="#/letters/${x.id}">Άκυρο</a>` : '<a class="btn" href="#/letters">Άκυρο</a>'}</div></form>`;
}
function mountExtForm(el, x) {
  const f = el.querySelector('#xf');
  let pending = null;
  el.querySelector('#xFile').addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (String.fromCharCode(...bytes.slice(0, 4)) !== '%PDF') { e.target.value = ''; pending = null; toast('Το αρχείο δεν είναι PDF.', 'error'); return; }
    pending = { name: file.name.replace(/\.pdf$/i, '') + '.pdf', bytes };
    el.querySelector('#xName').textContent = `Νέο PDF: ${pending.name} (${Math.round(bytes.length / 1024)} KB)`;
    const g = parseExtName(file.name);
    if (g.seq && !f.protocol_seq.value) f.protocol_seq.value = g.seq;
    if (g.subject && !f.subject.value) f.subject.value = g.subject;
  });
  onSubmit(f, async (d) => {
    if (!pending && !x.ext_pdf) throw new Error('Επισυνάψτε το PDF της επιστολής.');
    const n = parseInt(String(d.protocol_seq).replace(/\D/g, ''), 10);
    if (!n) throw new Error('Συμπληρώστε τον αριθμό πρωτοκόλλου.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.letter_date || ''))) throw new Error('Συμπληρώστε την ημερομηνία.');
    const subject = String(d.subject || '').trim();
    if (!subject) throw new Error('Συμπληρώστε το θέμα.');
    const emails = splitEmails(d.recipient_email), bad = emails.filter((e) => !EMAIL_RE.test(e));
    if (bad.length) throw new Error('Μη έγκυρο email: ' + bad.join(', '));
    const old = Number(x.protocol_seq) || 0;
    if (n !== old && checkProtocol(n, { table: 'letters', id: x.id }, old) === null) return;
    const row = { subject, recipient_name: String(d.recipient_name || '').trim(), recipient_email: emails.join(', '), category: LETTER_CATEGORIES[d.category] ? d.category : 'ΕΠΙΣΤΟΛΗ',
      status: 'ready', protocol_seq: n, protocol_no: String(n), protocol_year: Number(d.letter_date.slice(0, 4)), letter_date: d.letter_date, letter_date_manual: true, source: 'external',
      ext_note: String(d.ext_note || '').trim(), body: `Σας αποστέλλουμε συνημμένη την επιστολή μας με αριθμό πρωτοκόλλου ${n}, ημερομηνίας ${fmtDate(d.letter_date)}, με θέμα «${subject}».`,
      sent_at: d.sent ? (x.sent_at || d.letter_date) : '' };
    const id = await db.save(x.id ? `Έτοιμη επιστολή ${n}: ενημέρωση` : `Έτοιμη επιστολή (PDF) ${n}: ${subject}`, (tx) => {
      const r = x.id ? tx.update('letters', x.id, row) : tx.insert('letters', { ...row, signer: actor() });
      if (n !== old) claimProtocol(tx, n);
      if (pending) { const path = `letters/ext-${n}-${Date.now()}.pdf`; tx.putFile(path, pending.bytes); tx.update('letters', r.id, { ext_pdf: path, ext_pdf_name: pending.name }); }
      return r.id;
    });
    flash(x.id ? 'Η επιστολή ενημερώθηκε.' : `Η επιστολή καταχωρίστηκε με αρ. πρωτ. ${n}.`); go(`/letters/${id}`);
  });
}

function viewLetter({ params }) {
  const x = db.get('letters', params.id);
  if (!x) return '<h1>Δεν βρέθηκε η επιστολή</h1>';
  const ext = isExt(x);
  const wa = 'https://wa.me/?text=' + encodeURIComponent(`Παρακαλώ να ελέγξετε το email σας και στα spam.\n\n${db.setting('organization_name')}\nΑρ. Πρωτ.: ${x.protocol_no}\nΘέμα: ${letterFields(x.subject, x)}`);
  return {
    title: letterFields(x.subject, x),
    html: `<section class="card send-panel noprint"><h3>Αποστολή & Αποθήκευση</h3>${senderBanner(mailKind(x))}
<div class="toolbar">${isKanFull(x) ? `<span class="pdf-choice"><select name="pdf_scope" aria-label="Ποιο PDF" title="Ποιο PDF / εκτύπωση"><option value="full">Ολικό PDF: εισαγωγική επιστολή + εγκεκριμένος Κανονισμός</option><option value="intro">Μόνο η εισαγωγική επιστολή</option></select><button class="btn primary" data-act="pdfpick">⬇ PDF / Εκτύπωση</button></span>` : `<button class="btn primary" data-act="${ext ? 'extdl' : 'pdf'}">⬇ PDF${ext ? ' (πρωτότυπο)' : ' / Εκτύπωση'}</button>`}${mailButtons(withLetterCc({ to: x.recipient_email, cc: letterCcEmails(x), bcc: mailBcc(x, x.recipient_email, letterCcEmails(x)), subject: letterFields(x.subject, x), body: mailBody(x), kind: mailKind(x) }), '✉ Αποστολή με Email')}
${x.reg_file ? `<button class="btn" data-act="regpdf">📎 Εσωτ. Κανονισμός (PDF${regFinal(x) ? ' με εξώφυλλο & σήμα' : ''})</button>${regFinal(x) ? '<button class="btn" data-act="regorig">📄 Αρχικό PDF Κανονισμού</button>' : ''}` : ''}${ext ? '' : `<button class="btn" data-act="word">⬇ Word (επεξεργασία)</button><button class="btn" data-act="form">🖋 Ψηφιακό Έντυπο</button>`}
<button class="btn" data-act="wapdf">🟢 WhatsApp / Business με PDF</button><a class="btn" target="_blank" rel="noopener" href="${wa}">WhatsApp μήνυμα</a>${x.status === 'ready' ? '' : '<button class="btn primary" data-act="ready">✅ Έτοιμη: απόδοση αρ. πρωτοκόλλου</button>'}</div>
${ext ? '' : pageModeBox(x, 'pm-view')}
${x.status === 'ready' ? `<p class="noprint">${x.sent_at ? `<span class="vok">✓ Στάλθηκε με email ${esc(fmtDate(x.sent_at))}</span>` : '<button class="btn small" data-act="markSent" title="Για email που στάλθηκε εκτός εφαρμογής (π.χ. «Άνοιγμα στο Gmail»)">✓ Σημείωση ως σταλμένη</button>'}</p><div class="mailsheet"></div>` : '<p class="send-help">Για αποστολή με συνημμένο PDF ορίστε πρώτα την επιστολή «✅ Έτοιμη» (αριθμός πρωτοκόλλου).</p>'}${isKanFull(x) ? driveBox(x, kanDriveTitle(x)).replace('Όνομα αρχείου:', 'Ολικό PDF (επιστολή + Κανονισμός) · Όνομα αρχείου:') : driveBox(x, fileName(x))}</section>
<div class="toolbar noprint"><a class="btn" href="${ext ? `#/letter-import?id=${x.id}` : `#/letters/${x.id}/edit`}">Επεξεργασία</a>${ext ? '' : `<a class="btn" href="#/letters/new?copy_from=${x.id}">Νέα πάνω σε αυτή</a>`}<a class="btn" href="#/letters">Αρχείο Επιστολών</a>
${x.protocol_seq ? '<button class="btn" data-act="protocol">✏ Αλλαγή αρ. πρωτοκόλλου</button>' : ''}<button class="btn danger" data-act="del">Διαγραφή</button> ${statusPill(x.status)}</div>
${ext ? `<div class="card ext-pdf"><p class="muted" style="margin-top:0">📎 Έτοιμη επιστολή από εκτός εφαρμογής: <b>${esc(x.ext_pdf_name || 'PDF')}</b> · Αρ. Πρωτ. <b class="official-number">${esc(x.protocol_no)}</b> · ${esc(fmtDate(x.letter_date))}${x.ext_note ? ` · ${esc(x.ext_note)}` : ''}</p><iframe id="extFrame" title="PDF της επιστολής" style="width:100%;height:80vh;border:1px solid #e3e6ee;border-radius:8px"></iframe></div>` : `<div class="print-area">${letterPaper(x)}</div>`}`,
    mount(el) {
      if (ext) db.file(x.ext_pdf).then((b) => { const fr = el.querySelector('#extFrame'); if (b && fr) fr.src = URL.createObjectURL(new Blob([b], { type: 'application/pdf' })); }).catch(() => {});
      if (x.status === 'ready') mailSheet(el, { kind: mailKind(x), pdfName: fileName(x),
        extras: x.reg_file ? [{ label: `Εσωτερικός Κανονισμός: ${(regFinal(x) && x.reg_final_name) || x.reg_name || 'PDF'}`, name: (regFinal(x) && x.reg_final_name) || x.reg_name || 'Εσωτερικός Κανονισμός.pdf', load: () => regPdf(x) }] : [],
        // μετά την αποστολή: η επιστολή σημειώνεται «στάλθηκε» και, αν ανήκει σε Επίσκεψη, η Επίσκεψη «ενημερώθηκε» (ενιαία κατάσταση)
        onSent: () => markLetterSent(x),
        onKind: async (k) => { await db.save(`Επιστολή ${x.protocol_no || x.id}: λογαριασμός αποστολής`, (tx) => { tx.update('letters', x.id, { mail_kind: k }); }); toast(`Η επιστολή θα στέλνεται από ${senderFor(k)}.`); go(`/letters/${x.id}`); }, getMsg: () => withLetterCc({ to: x.recipient_email, cc: letterCcEmails(x), bcc: mailBcc(x, x.recipient_email, letterCcEmails(x)), subject: letterFields(x.subject, x), body: mailBody(x), stamp: protocolImage(x) }),
        getPdf: async () => (ext ? extPdf(x) : { blob: await (await import('../core/pdf.js')).paperPdf(el.querySelector('.print-area .paper'), { title: fileName(x) }), name: fileName(x) + '.pdf' }) });
      if (!ext) {
        pageNote(el.querySelector('.print-area .paper'), el.querySelector('.pm-note'));
        for (const r of el.querySelectorAll('.pm-view [name=page_mode]')) r.addEventListener('change', async () => {
          await db.save(`Επιστολή ${x.protocol_no || x.id}: ${PAGE_MODES[pageMode({ page_mode: r.value })]}`, (tx) => { tx.update('letters', x.id, { page_mode: pageMode({ page_mode: r.value }) }); });
          toast(r.value === 'a4' ? 'Σελιδοποίηση Α4: εκτύπωση, PDF, Drive και αποστολή σε σελίδες.' : 'Συνεχόμενο: ένα φύλλο Α4.'); go(`/letters/${x.id}`);
        });
      }
      bind(el, {
        pdf: () => printPaper(fileName(x)),
        async pdfpick(_, b) {
          if (el.querySelector('[name=pdf_scope]').value === 'intro') return printPaper(fileName(x));
          const old = b.textContent; b.disabled = true; b.textContent = '⏳ Ολικό PDF…';
          try { const r = await kanFullPdf(db.get('letters', x.id) || x); download(r.name, r.blob, 'application/pdf'); } catch (e) { toast(e.message || String(e), 'error'); } finally { b.disabled = false; b.textContent = old; }
        },
        async extdl() { const r = await extPdf(x); download(r.name, r.blob, 'application/pdf'); },
        word: () => letterDocx(x),
        wapdf: (_, b) => waSendPdf(x, b),
        regpdf: (_, b) => downloadReg(x, b), regorig: (_, b) => downloadReg(x, b, { original: true }),
        async markSent() { await markLetterSent(x); flash('Η επιστολή σημειώθηκε ως σταλμένη.'); go(`/letters/${x.id}`); },
        async drive(_, b) {
          b.disabled = true; b.textContent = '☁ Αποθήκευση…';
          try { if (ext) await saveExtToDrive(x); else if (isKanFull(x)) await saveKanToDrive(db.get('letters', x.id) || x); else await saveDocToDrive('letters', x.id, fileName(x), null, el.querySelector('.print-area .paper')); flash(isKanFull(x) ? 'Αποθηκεύτηκε στο Drive το ολικό PDF (εισαγωγική επιστολή + εγκεκριμένος Κανονισμός).' : 'Αποθηκεύτηκε στο Drive (Word + PDF).'); go(`/letters/${x.id}`); }
          catch (e) { b.disabled = false; b.textContent = '☁ Αποθήκευση στο Drive (PDF)'; throw e; }
        },
        form: () => openInDigitalForm(x),
        ready: () => readyLetter(x, `/letters/${x.id}`),
        protocol: () => changeLetterProtocol(x, `/letters/${x.id}`),
        del: () => deleteLetter(x, '/letters'),
      });
    },
  };
}

function archive({ query }) {
  let xs = sortBy(lettersAll(), (x) => -(x.protocol_seq || 0));
  if (query.q) xs = xs.filter((x) => matches(query.q, x.protocol_no, x.subject, x.recipient_name, x.recipient_email));
  if (LETTER_CATEGORIES[query.category]) xs = xs.filter((x) => category(x) === query.category);
  if (query.from) xs = xs.filter((x) => (x.letter_date || '') >= query.from);
  if (query.to) xs = xs.filter((x) => (x.letter_date || '') <= query.to);
  // Διατάγματα (ενιαία αρίθμηση πρωτοκόλλου): εμφανίζονται κι αυτά στο Αρχείο, με μπλε χρώμα
  let ds = LETTER_CATEGORIES[query.category] ? [] : db.all('decree_documents').filter((d) => d.protocol_seq != null);
  if (query.q) ds = ds.filter((d) => matches(query.q, d.protocol_no, d.subject, d.matter, d.recipient_name));
  if (query.from) ds = ds.filter((d) => (d.decree_date || '') >= query.from);
  if (query.to) ds = ds.filter((d) => (d.decree_date || '') <= query.to);
  // Πρώτα τα Πρόχειρα (πιο πρόσφατα επάνω), μετά τα Έτοιμα κατά αριθμό πρωτοκόλλου (νεότερα επάνω)
  const isDraft = (r) => r.x.status !== 'ready', when = (r) => -(Date.parse(r.x.updated_at || r.x.created_at || '') || 0);
  const all = sortBy([...xs.map((x) => ({ x })), ...ds.map((d) => ({ d, x: d }))], (r) => (isDraft(r) ? 0 : 1), (r) => (isDraft(r) ? when(r) : 0), (r) => -(r.x.protocol_seq || 0));
  const shown = all.slice(0, 500);
  const decreeRow = (d) => [`<span class="official-number decree-mark">${esc(d.protocol_no || d.protocol_seq)}</span> <span class="decree-tag">ΔΙΑΤΑΓΜΑ</span>`, esc(fmtDate(d.decree_date)),
    esc(d.subject || `ΔΙΑΤΑΓΜΑ υπ’ αριθμ. ${d.decree_no}/${d.decree_year}`), esc(d.recipient_name || ''), statusPill(d.status), `<a href="#/decrees/${d.id}">Άνοιγμα Διατάγματος</a>`];
  return {
    title: 'Αρχείο Επιστολών',
    html: `<div class="hero"><h1>Αρχείο Επιστολών</h1><div class="toolbar"><a class="btn primary" href="#/letters/new">+ Νέα Επιστολή</a><a class="btn opt2" href="#/letter-import">📎 Καταχώριση έτοιμης επιστολής (PDF)</a><span class="opt2">${outgoingProtocolBtn('📂 ΑΡΧΕΙΟ ΕΞΕΡΧΟΜΕΝΩΝ', 'protogreen')}</span><button type="button" class="btn more-toggle">⚙ Περισσότερες επιλογές</button></div></div>${notice(query.msg)}
<div class="card protonext opt2"><span>Επόμενος αριθμός πρωτοκόλλου: <b class="official-number" id="protonext">${suggestedProtocol()}</b></span><button type="button" class="btn small" data-act="nextproto">✏ Αλλαγή επόμενου αριθμού</button>
<small class="muted">Ενιαία αρίθμηση Επιστολών και Διαταγμάτων. Όταν γράφετε αριθμό σε ένα έγγραφο, η αρίθμηση συνεχίζει από εκεί· οι αριθμοί που υπάρχουν ήδη παραλείπονται.</small></div>
<form class="filters" id="flt"><input name="q" value="${esc(query.q || '')}" placeholder="Αρ. πρωτ., θέμα, παραλήπτης" autofocus><input type="date" name="from" class="opt2" value="${esc(query.from || '')}"><input type="date" name="to" class="opt2" value="${esc(query.to || '')}"><button>Αναζήτηση</button></form>
<p class="muted">${xs.length} επιστολές${ds.length ? ` και <span class="decree-tag">${ds.length} διατάγματα</span> (με μπλε)` : ''}${all.length > 500 ? ' (εμφανίζονται οι 500 πιο πρόσφατες)' : ''}</p>
<div class="dec-dense let-dense">${table(['Αρ. Πρωτ.', 'Ημερομηνία', 'Θέμα', 'Παραλήπτης', 'Κατάσταση', 'Ενέργειες'], shown.map(({ x, d }) => d ? decreeRow(d) : [`<span class="official-number">${esc(x.protocol_seq ? protoLabel(x) : x.protocol_no)}</span> <button type="button" class="btn small" data-act="dlpdf" data-id="${x.id}" title="Λήψη PDF">⬇ PDF</button>${x.reg_file ? ` <button type="button" class="btn small" data-act="regpdf" data-id="${x.id}" title="${esc(x.reg_name || '')}">📎 Κανονισμός</button>` : ''}`, esc(fmtDate(x.letter_date)), esc(letterFields(x.subject, x)), esc(x.recipient_name), statusPill(x.status),
  `<a href="#/letters/${x.id}">Άνοιγμα</a> · <a href="#/letters/${x.id}/edit">Επεξεργασία</a> · <a class="opt2" href="#/letters/new?copy_from=${x.id}">Νέα πάνω σε αυτή</a> · ${x.protocol_seq ? `<button type="button" class="btn small opt2" data-act="proto" data-id="${x.id}">✏ Αλλαγή αρ. πρωτ.</button>` : `<button type="button" class="btn small" data-act="addproto" data-id="${x.id}">➕ Αρ. πρωτοκόλλου</button>`} · <button type="button" class="btn wa-btn" data-act="wapdf" data-id="${x.id}">🟢 WhatsApp / Business PDF</button> · <button type="button" class="btn small danger opt2" data-act="dellet" data-id="${x.id}">🗑 Διαγραφή</button>`]), 'Δεν βρέθηκαν επιστολές.')}</div>`,
    mount(el) {
      onSubmit(el.querySelector('#flt'), (d) => go('/letters', d));
      const back = () => ['/letters', query];
      bind(el, {
        wapdf: (d, b) => waSendPdf(db.get('letters', d.id), b),
        regpdf: (d, b) => downloadReg(db.get('letters', d.id), b),
        async dlpdf(d, b) { // λήψη του PDF της επιστολής από το αρχείο
          const old = b.textContent; b.disabled = true; b.textContent = '⏳';
          try { const r = await letterPdf(db.get('letters', d.id)); download(r.name, r.blob, 'application/pdf'); } finally { b.disabled = false; b.textContent = old; }
        },
        proto: (d) => changeLetterProtocol(db.get('letters', d.id), ...back()),
        dellet: (d) => deleteLetter(db.get('letters', d.id), ...back()),
        addproto(d) {
          if (!confirmDo('Η επιστολή θα οριστεί «Έτοιμη» και θα πάρει αριθμό πρωτοκόλλου. Συνέχεια;')) return;
          return readyLetter(db.get('letters', d.id), ...back());
        },
        async nextproto() {
          const n = askNextProtocol();
          if (!n) return;
          await db.save(`Επόμενος αριθμός πρωτοκόλλου: ${n}`, (tx) => setNextProtocol(tx, n));
          flash(`Ο επόμενος αριθμός πρωτοκόλλου είναι ${suggestedProtocol()}.`); go(...back());
        },
      });
    },
  };
}

module({
  id: 'letters',
  routes: {
    '/letters': archive,
    // «📎 Καταχώριση έτοιμης επιστολής (PDF)» (νέα ή ?id= για διόρθωση)
    '/letter-import': ({ query }) => { const x = query.id ? db.get('letters', query.id) : null; if (query.id && !x) return '<h1>Δεν βρέθηκε η επιστολή</h1>';
      return { title: 'Έτοιμη επιστολή (PDF)', html: extForm(x || {}), mount: (el) => mountExtForm(el, x || {}) }; },
    '/letters/new': ({ query }) => {
      // Επιστολή Επίσκεψης: πάντα από το τρέχον πρότυπο (και από παλιούς συνδέσμους με το παλιό κείμενο προς τον ΕπΜΓρ.)
      const vis = visitOf(query);
      if (vis) query = { ...query, ...provinceLetter(vis) };
      // Μενού «Έγγραφα → + Έγκριση Εσωτερικού Κανονισμού»: το ενεργό πρότυπο με αυτό το όνομα (όποιος κι αν είναι ο αριθμός του)
      if (query.template === 'kanonismos') { const t = kanonismosTemplate(); if (t) query = { ...query, template_id: String(t.id) }; }
      let x = { status: 'draft', signer: actor(), bcc_email: db.setting('letter_default_bcc') || '' }; // Κρυφή Κοιν.: προεπιλογή των Ρυθμίσεων
      if (query.copy_from) { const s = db.get('letters', query.copy_from); if (s) x = { ...x, template_id: s.template_id, subject: s.subject, body: s.body, recipient_name: s.recipient_name, recipient_email: s.recipient_email, recipient_member_id: s.recipient_member_id, cc_name: s.cc_name || '', bcc_email: letterBcc(s), closing: s.closing || '', category: s.category || 'ΕΠΙΣΤΟΛΗ', page_mode: pageMode(s), source_letter_id: s.id }; }
      else if (query.template_id) { const t = db.get('letter_templates', query.template_id); if (t) x = { ...x, template_id: t.id, body: t.body, subject: t.subject || '', closing: t.closing || '', category: t.category || 'ΕΠΙΣΤΟΛΗ' }; }
      if (query.template_id && !x.template_id && db.get('letter_templates', query.template_id)) x.template_id = Number(query.template_id);
      if (query.to_name || query.to_email) Object.assign(x, { recipient_name: query.to_name || '', recipient_email: query.to_email || '' });
      if (query.subject || query.body) Object.assign(x, { subject: query.subject || '', body: query.body || '' });
      if (query.closing) x.closing = query.closing;
      if (query.cc_name) x.cc_name = query.cc_name;
      if (query.cc_email) x.cc_email = query.cc_email;
      if (query.visit_id) x.visit_id = Number(query.visit_id);
      if (LETTER_CATEGORIES[query.category]) x.category = query.category;
      // σταθεροί παραλήπτες κάθε νέας επιστολής — όχι στην επιστολή Επίσκεψης (Προς μόνο η Στοά · Κοιν. η Επαρχιακή Μ. Γραμματεία της)
      if (!query.copy_from && !vis) x.recipient_email = mergeEmails(x.recipient_email, db.setting('letter_default_to') || '');
      return { title: 'Νέα Επιστολή', html: `${lodgeNosTitle('<h1>Νέα Επιστολή</h1>')}<div class="card signer-card noprint opt2"><label for="topSigner"><b>Υπογράφων:</b></label> <select id="topSigner" aria-label="Υπογράφων">${Object.entries(LETTER_SIGNERS()).map(([k, v]) => `<option value="${k}"${(x.signer || actor()) === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></div>${outgoingBar()}${letterForm(x, query)}`,
        mount: (el) => { bindLodgeNos(el);
          // Υπογράφων στην κορυφή ↔ πεδίο «Υπογράφων» της φόρμας (ίδια τιμή· π.χ. «Ο Μέγας Διδάσκαλος»)
          const top = el.querySelector('#topSigner'), inForm = el.querySelector('select[name=signer]');
          if (top && inForm) {
            top.addEventListener('change', () => { inForm.value = top.value; inForm.dispatchEvent(new Event('change', { bubbles: true })); inForm.dispatchEvent(new Event('input', { bubbles: true })); });
            inForm.addEventListener('change', () => { if (top.value !== inForm.value) top.value = inForm.value; });
          }
          return mountLetterForm(el, x, true); } };
    },
    '/letters/:id': viewLetter,
    // Μόνο το έντυπο της επιστολής (χωρίς μενού, αποστολή, παραλήπτες email) — π.χ. από τον Αρ. Πρωτ. της Αναφοράς εκπροσώπησης
    '/letters/:id/preview': ({ params }) => {
      const x = db.get('letters', params.id);
      if (!x) return { title: 'Επιστολή', bare: true, html: '<p class="lmsg">Δεν βρέθηκε η επιστολή.</p>' };
      return { title: `Επιστολή ${x.protocol_seq || ''}`, bare: true,
        html: `<div class="lbar noprint"><a class="back" href="javascript:history.back()">← Πίσω</a><span>Αρ. Πρωτ. ${esc(String(x.protocol_seq || x.protocol_no || ''))}</span>${isKanFull(x) ? '<select name="pdf_scope" aria-label="Ποιο PDF" title="Ποιο PDF / εκτύπωση"><option value="full">Ολικό PDF: εισαγωγική επιστολή + εγκεκριμένος Κανονισμός</option><option value="intro">Μόνο η εισαγωγική επιστολή</option></select>' : ''}<button type="button" class="btn" data-act="print">🖨 Εκτύπωση</button><button type="button" class="btn" data-act="pdf">⬇ PDF</button></div>
<div class="print-area lwrap">${letterPaper(x)}</div>`,
        mount(el) {
          const p = el.querySelector('.paper'); if (p) fitPaper(p);
          // Έγκριση Κανονισμού: επιλογή εισαγωγικής επιστολής ή ολικού PDF (επιστολή + εγκεκριμένος Κανονισμός)
          const full = () => { const sc = el.querySelector('[name=pdf_scope]'); return !!sc && sc.value === 'full'; };
          const busy = async (b, fn) => { const old = b.textContent; b.disabled = true; b.textContent = '⏳'; try { await fn(); } catch (e) { toast(e.message || String(e), 'error'); } finally { b.disabled = false; b.textContent = old; } };
          bind(el, {
            print: (_, b) => (full() ? busy(b, async () => {
              const r = await kanFullPdf(db.get('letters', x.id) || x), f = document.createElement('iframe');
              f.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0'; f.className = 'kan-print-frame';
              f.onload = () => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch { download(r.name, r.blob, 'application/pdf'); } };
              f.src = URL.createObjectURL(r.blob); document.body.appendChild(f);
            }) : window.print()),
            pdf: (_, b) => busy(b, async () => { const r = full() ? await kanFullPdf(db.get('letters', x.id) || x) : await letterPdf(x); download(r.name, r.blob, 'application/pdf'); }),
          });
        } };
    },
    '/letters/:id/edit': ({ params }) => {
      const x = db.get('letters', params.id);
      if (!x) return '<h1>Δεν βρέθηκε η επιστολή</h1>';
      if (isExt(x)) return { title: 'Έτοιμη επιστολή (PDF)', html: extForm(x), mount: (el) => mountExtForm(el, x) };
      return { title: 'Επεξεργασία επιστολής', html: `${lodgeNosTitle(`<h1>Επεξεργασία <span class="official-number">${esc(x.protocol_no)}</span></h1>`)}${outgoingBar()}${letterForm(x)}`, mount: (el) => { bindLodgeNos(el); return mountLetterForm(el, x, false); } };
    },
    ...crud({
      table: 'letter_templates', base: '/templates', title: 'Πρότυπα Επιστολών', one: 'Πρότυπο', name: (t) => t.name,
      fields: [{ k: 'name', label: 'Όνομα', required: true, full: true }, { k: 'subject', label: 'Θέμα (προαιρετικό)', full: true, help: PH_HELP },
        { k: 'body', label: 'Κορμός επιστολής', type: 'textarea', full: true, help: PH_HELP }, { k: 'closing', label: 'Αποφώνηση (προαιρετική)', placeholder: 'π.χ. Με εκτίμηση και αδελφική αγάπη,' },
        { k: 'category', label: 'Κατηγορία πρωτοκόλλου', type: 'select', options: Object.entries(LETTER_CATEGORIES).map(([k]) => [k, k]) }, { k: 'active', label: 'Ενεργό', type: 'select', options: [[1, 'Ναι'], [0, 'Όχι']] },
        { k: 'mail_kind', label: 'Αποστολή email από', type: 'select', options: () => [['', 'Αυτόματα (όλες οι επιστολές: γενικά εξερχόμενα — info@)'], ...Object.entries(MAIL_SENDERS).map(([k, v]) => [k, `${senderFor(k)} — ${v.label}`])], help: 'Αλλάζει και ανά επιστολή, στην καρτέλα «Αποστολή».' },
        { k: 'ask_proto_image', label: 'ΕΙΚΟΝΑ ΠΡΩΤΟΚΟΛΛΟΥ: ζητείται στη νέα επιστολή', type: 'select', options: [['', 'Αυτόματα — όταν το κείμενο έχει {Αρ. Πρωτ.}'], ['1', 'Ναι, πάντα'], ['0', 'Όχι']], help: 'Η εικόνα (π.χ. το εγκεκριμένο πρωτόκολλο-σφραγίδα) φορτώνεται σε κάθε επιστολή και μπαίνει κάτω από τη σφραγίδα, στο κέντρο, ~400×200.' }],
      defaults: { active: 1 },
      // Νέο αντίγραφο: χωρίς το κλειδί (key), ώστε τα Διατάγματα/Δίπλωμα να συνεχίζουν να βρίσκουν το αρχικό πρότυπο
      copy: { omit: ['key'], prepare: (r, source) => ({ ...r, name: `${r.name} (αντίγραφο)`,
        ...(r.kind === 'decree' ? { decree_profile: decreeProfile(source || r) } : {}) }) },
      sort: (xs) => sortBy(xs.filter((t) => t.name !== 'ΔΙΑΤΑΓΜΑΤΑ'), 'id'),
      // Κατηγορίες: Επιστολές · Επισκέψεις · ΣΓΥ · Διατάγματα (και τα πρότυπα ΣΓΥ μαζί στη σελίδα ΣΓΥ)
      filter: (xs, q) => (q.category === 'ΔΙΑΤΑΓΜΑ' ? xs.filter((t) => t.kind === 'decree' || t.kind === 'diploma' || hasDecreeTitle(t)) : LETTER_CATEGORIES[q.category] ? xs.filter((t) => !t.kind && !hasDecreeTitle(t) && (t.category || 'ΕΠΙΣΤΟΛΗ') === q.category) : xs),
      intro: () => { const q = (location.hash.split('?')[1] || '').match(/category=([^&]+)/), cur = q ? decodeURIComponent(q[1]) : '';
        return `<div class="toolbar tpl-cats">${[['', 'Όλα'], ['ΕΠΙΣΤΟΛΗ', 'Επιστολές'], ['ΕΠΙΣΚΕΨΗ', 'Επισκέψεις'], ['ΣΓΥ', '🏛 ΣΓΥ'], ['ΔΙΑΤΑΓΜΑ', '📜 Διατάγματα & Δίπλωμα']].map(([k, l]) => `<a class="btn small${k === cur ? ' primary' : ''}" href="#/templates${k ? '?category=' + encodeURIComponent(k) : ''}">${l}</a>`).join('')}</div>`; },
      validate: (d) => ({ ...d, active: Number(d.active) ? 1 : 0 }),
      columns: [{ label: 'Αρ.', v: (t) => `<b>${t.id}</b>` }, { label: 'Όνομα', v: (t) => `<b>${esc(t.name)}</b>${(t.kind === 'decree' || hasDecreeTitle(t)) ? ' <span class="pill">📜 Διάταγμα</span><br><a class="btn small" href="#/templates/' + t.id + '/design">🎨 Σχεδίαση σελίδας</a>' : t.kind === 'diploma' ? ` <span class="pill">🎓 Δίπλωμα A3</span><br><a class="btn small" href="#/templates/${t.id}/diploma">🎨 Σχεδίαση Διπλώματος</a> <a class="btn small" href="#/members/diploma">🖨 Έκδοση</a>` : ''}${t.category === 'ΣΓΥ' && !t.kind ? ` <span class="pill">🏛 ΣΓΥ</span><br><a class="btn small" href="#/letters/new?category=ΣΓΥ&template_id=${t.id}&to_name=${encodeURIComponent(SGY_TO_NAME)}">✉ Νέα επιστολή ΣΓΥ</a>` : ''}${hasPlaceholders([t.body, t.subject].join(' ')) ? ' <span class="pill ok">⚙ από τη βάση</span>' : ''}` }, { label: 'Κορμός', v: (t) => `<small class="muted">${esc(String(t.body || '').slice(0, 120))}</small>` }, { label: 'Ενεργό', v: (t) => (t.active ? '✓' : '—') }],
    }),
  },
  tile: { order: 10, render: () => {
    const xs = lettersAll(), drafts = xs.filter((x) => x.status !== 'ready').length, last = sortBy(xs, (x) => -(x.protocol_seq || 0))[0];
    return `<div class="dtile green"><h3><a href="#/letters">Επιστολές</a></h3><div class="big">${xs.length}</div>${drafts ? `<div class="warn">${drafts} πρόχειρες</div>` : ''}
${last ? `<div class="muted">Τελευταία: ${esc(last.protocol_no)}</div>` : ''}<div class="acts"><a class="btn primary" href="#/letters/new">+ Νέα</a><a class="btn" href="#/letters">Αρχείο</a></div></div>`;
  } },
});
