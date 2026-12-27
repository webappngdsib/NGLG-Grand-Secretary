// Διατάγματα — ΔΙΟΡΙΖΟΜΕΝ / ΑΠΟΝΕΜΕΙ / ΕΥΑΡΕΣΤΟΥΜΕΘΑ ΝΑ ΑΠΟΝΕΙΜΩΜΕΝ: σύνταξη κειμένου, αρίθμηση (Διατάγματος και
// πρωτοκόλλου), επίσημο έντυπο, PDF/εκτύπωση, αποστολή, αρχείο. Κάθε Διάταγμα ενημερώνει αυτόματα την Επετηρίδα.
import { db } from '../core/store.js';
import { module, onSubmit, go, flash, bind, confirmDo, table, notice, toast } from '../core/app.js';
import { esc, today, fmtDate, matches, sortBy, safeFileName, parseIso, MONTHS_GEN, download, splitEmails, EMAIL_RE, protocolGreenBtn } from '../core/util.js';
import { makeDocx, letterBlocks } from '../core/docx.js';
import { richHtml } from '../core/rich.js';
import { docTitle, driveBox, saveDocToDrive, driveReady } from '../core/drive.js';
import { GM_SIGNER, isGmSigner, GM_BUREAU, gmJewelAnchors, letterhead, IMG, printPaper, pageLayers, layoutTop, customHead, defaultHead, headOn, HEAD_COLORS, resolveFileImages, dfileUrl } from '../core/paper.js';
import { senderBanner, gmailUrl } from '../core/mail.js';
import { mailSheet } from '../core/gmail.js';
import { archiveDecreePdf } from './decree-archive.js';
import { historyRows } from './office-history.js';
import { attachPicker, memberItems, contactItems } from '../core/pickers.js';
import { DECREE_KINDS, DECREE_PLACEHOLDERS, GENERAL_BODY, PROVINCIAL_OFFICES, keyFor, decreeKey, decreeTemplate, layoutOf, decreeChoices, templateKey, decreeProfile, isAffiliation, isGeneralDecree, hasDecreeTitle } from './decree-templates.js';
import { planDecreeSync, planChanges, planText, applyDecreeSync, revertDecreeSync, syncInfo, EP_LABEL, decreePeople, placeByPrecedence } from './decree-sync.js';
import { lodgesAll, lodgeTitle } from './lodges.js';
import { gmName, lodgeRecipients } from './letter-fill.js';
import { nextProtocol, askProtocol, claimProtocol, suggestedProtocol, formProtocol, setProtocol } from './protocol.js';
import { findMember, insertMember } from './members.js';
import { identify } from '../core/people.js';
import { jewelFor, jewelThumb, JEWEL_CATALOG, JEWEL_CATEGORIES } from './jewel-catalog.js';
import { officeGen } from './decree-intent.js';
import { decreeStage, STAGE_BAND, intentMail, intentLetter, intentRows, setTrack, intentTrack } from './decree-intent.js';
import { DEC_OFFICES, AWARD_OFFICES, AWARD_MAP, DEC_MAP, DEC_BASIS, HON_ACC_BY_SHORT, HONORIFIC_OPTIONS, OFFICE_FORMS, DEGREE_CC_DEFAULT, PRECEDENCE, precedenceOf, officeHonShort, HON_NOM_BY_SHORT } from './decree-catalog.js';

db.defaultSettings({ decree_cc: DEGREE_CC_DEFAULT.join(', '), decree_first_no: '513', decree_open_intent: 'ναι', treasurer_email: '' });
const SECRETARY_TITLE = 'Ο ΜΕΓΑΣ ΓΡΑΜΜΑΤΕΥΣ';
const ACTIONS = { appoint: 'ΔΙΟΡΙΖΟΜΕΝ', award: 'ΑΠΟΝΕΜΟΜΕΝ', service_award: 'ΕΥΑΡΕΣΤΟΥΜΕΘΑ ΝΑ ΑΠΟΝΕΙΜΩΜΕΝ' };
const SERVICE_MATTER = 'Απονομή της Τάξεως του Μεγάλου Διδασκάλου δι’ Υπηρεσίας προς την Τεκτονικήν';

// ---------------------------------------------------------------- κείμενο
const proper = (v) => String(v || '').trim().split(/\s+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(' ');
const splitName = (v) => { const p = String(v || '').trim().split(/\s+/).filter(Boolean); return [p[0] || '', p.slice(1).join(' ')]; };
const accName = (name) => proper(String(name || '').trim().split(/\s+/).map((w) => w.endsWith('ος') ? w.slice(0, -2) + 'ον' : w.endsWith('ης') ? w.slice(0, -2) + 'ην' : w.endsWith('ας') ? w.slice(0, -2) + 'αν' : w.endsWith('ων') ? w.slice(0, -2) + 'ωνα' : w).join(' '));
function displayName(a) {
  const dfn = String(a.decree_first_name || '').trim(), dln = String(a.decree_last_name || '').trim();
  if (dfn || dln) return proper(`${dfn} ${dln}`);
  if (String(a.decree_name || '').trim()) return proper(a.decree_name);
  let fn = String(a.first_name || '').trim(), ln = String(a.last_name || '').trim();
  if (!fn && !ln) [fn, ln] = splitName(a.full_name);
  return accName(`${fn} ${ln}`);
}
const gdate = (iso) => { const d = parseIso(iso || today()); return `${d.getDate()}ην ${MONTHS_GEN[d.getMonth()]} ${d.getFullYear()}`; };
// Γενικό Διάταγμα: κείμενο από το πρότυπο με τα πεδία συμπληρωμένα
export const fillGeneral = (text, { matter = '', date = today(), no = '' } = {}) => String(text || '')
  .replace(/\{\s*Περί\s*\}/g, matter || '……').replace(/\{\s*ημερομηνία\s*\}/g, gdate(date)).replace(/\{\s*Μέγας Διδάσκαλος\s*\}/g, gmName()).replace(/\{\s*Αρ\. Διατάγματος\s*\}/g, no || '……');

// Προοίμιο ΔΙΟΡΙΖΟΜΕΝ / ΑΠΟΝΕΜΟΜΕΝ: δύο παράγραφοι με πλήρη στοίχιση (σε όλο το πλάτος), χωρίς κενή γραμμή ανάμεσα
const PREAMBLE = (rules, prev = '') => [`Ο Σεβασμιώτατος Αδελφός ${gmName()}, Μέγας Διδάσκαλος της Εθνικής Μεγάλης Στοάς της Ελλάδος, λαβόντες υπ’ όψιν τας διατάξεις ${rules.length > 1 ? 'των Κανόνων ' + rules.join(' και ') : 'του Κανόνος ' + (rules[0] || '……')} του Βιβλίου των Γενικών Νόμων και Κανονισμών${prev} και ενασκούντες τας εκ του Αξιώματος Ημών απορρεούσας εξουσίας,`]; // μία παράγραφος, χωρίς αλλαγή γραμμής
const JUSTIFY_RE = /^(Ο Σεβασμιώτατος Αδελφός [^\n]*|λαβόντες υπ’ όψιν τας διατάξεις [^\n]*)\n?/gm;
// Και στα ήδη εκδομένα: «… της Ελλάδος,» και «λαβόντες υπ’ όψιν τας διατάξεις …» ενώνονται σε μία παράγραφο (χωρίς κενό ανάμεσα)
const joinPreamble = (t) => String(t || '').replace(/(Μέγας Διδάσκαλος της Εθνικής Μεγάλης Στοάς της Ελλάδος,)[ \t]*\n(?:[ \t]*\n)?[ \t]*(λαβόντες υπ’ όψιν τας διατάξεις)/, '$1 $2');
export const withPeriod = (office) => !!(DEC_MAP[office] && DEC_MAP[office].precedence != null);
// Το τελευταίο Διάταγμα του Αδελφού πριν από το παρόν (Διατάγματα / Επετηρίδα) και ο τίτλος του σε γενική:
// «και το Διάταγμα 504/2026, ημερ. 12/03/2026, με τον τίτλον του Πρώην Πρώτου Μεγάλου Διακόνου» — ώστε να φαίνεται τι είχε και τι γίνεται
const titleGen = (o) => { const t = String(o || '').trim(), p = t.replace(/^Πρώην\s+/, ''); return /^Πρώην\s/.test(t) ? AWARD_MAP[p] || 'Πρώην ' + officeGen(p) : officeGen(t); };
export function previousDecree(a, self = {}) {
  let mid = a.member_id && db.get('member_registry', a.member_id) ? a.member_id : null;
  if (!mid && a.last_name && !/…/.test(a.last_name)) { try { mid = identify({ surname: a.last_name, first_name: a.first_name, email: a.email, mobile: a.mobile }, db); } catch { mid = null; } }
  if (!mid) return null;
  const sd = self.id != null ? db.get('decree_documents', self.id) : null;
  const isSelf = (no, yr) => (Number(no) === Number(self.no) && Number(yr) === Number(self.year)) || (sd && Number(no) === Number(sd.decree_no) && Number(yr) === Number(sd.decree_year));
  const xs = db.all('member_degrees_offices').filter((o) => o.member_id === mid && o.decree_no && o.office && !/Τάξις του Μεγάλου Διδασκάλου/.test(o.office)
    && (self.id == null || o.decree_id !== self.id) && !isSelf(o.decree_no, o.decree_year));
  const ep = db.all('epeteirida').find((e) => e.member_id === mid && e.decree_no && e.rank);
  if (ep && !isSelf(ep.decree_no, ep.decree_year)) xs.push({ office: ep.rank, decree_no: ep.decree_no, decree_year: ep.decree_year });
  const all = sortBy(xs, (o) => Number(o.decree_year) || 0, (o) => Number(o.decree_no) || 0), last = all.pop();
  if (!last) return null;
  const info = (o) => {
    const doc = (o.decree_id && db.get('decree_documents', o.decree_id)) || db.all('decree_documents').find((x) => Number(x.decree_no) === Number(o.decree_no) && Number(x.decree_year) === Number(o.decree_year));
    return { no: o.decree_no, year: o.decree_year, date: doc ? doc.decree_date : '', office: o.office, gen: titleGen(o.office) };
  };
  // και ο προηγούμενος τίτλος (άλλο Διάταγμα, άλλος τίτλος) πριν από τον τελευταίο
  const prior = all.reverse().find((o) => o.office !== last.office && !(Number(o.decree_no) === Number(last.decree_no) && Number(o.decree_year) === Number(last.decree_year)));
  return { ...info(last), prior: prior ? info(prior) : null };
}
const prevClause = (apps, self) => {
  const ps = apps.map((a) => ({ a, p: previousDecree(a, self) })).filter((x) => x.p);
  const dec = (p) => `${p.no}/${p.year}${p.date ? `, ημερ. ${fmtDate(p.date)}` : ''}, με τον τίτλον του ${p.gen}`;
  const one = (p) => `το Διάταγμα ${dec(p)}${p.prior ? ` και το προηγούμενον Διάταγμα ${dec(p.prior)}` : ''}`;
  if (!ps.length) return '';
  if (apps.length === 1) return ` και ${one(ps[0].p)}`;
  return ` και ${ps.length === 1 ? '' : 'τα Διατάγματα: '}${ps.map((x) => `${one(x.p)} (Αδελφός ${displayName(x.a)})`).join('· ')}`;
};
export function decreeBody(matter, apps, iso, action = 'appoint', awardOffice = '', period = '', self = {}) {
  const rules = action === 'appoint' ? [...new Set(apps.map((a) => a.rule || (DEC_MAP[a.office] || {}).rule).filter(Boolean))] : ['19'];
  const end = 'Εγένετο εν τω Τεκτονικώ Μεγάρω της πόλεως των Αθηνών, την ' + gdate(iso) + '.';
  if (action === 'service_award') {
    return { rules, body: ['ΗΜΕΙΣ', 'Ο Μέγας Διδάσκαλος της Εθνικής Μεγάλης Στοάς της Ελλάδος,', `Σεβασμιώτατος Αδελφός ${gmName()}`, '', 'λαβόντες υπ’ όψιν τον Κανόνα 19 του Βιβλίου Γενικών Νόμων και', 'Κανονισμών,', '',
      'ΕΥΑΡΕΣΤΟΥΜΕΘΑ ΝΑ ΑΠΟΝΕΙΜΩΜΕΝ', '', 'την Τάξιν του Μεγάλου Διδασκάλου', '', 'δι’ Υπηρεσίας προς την Τεκτονικήν, ' + (apps.length === 1 ? 'στον Αδελφόν:' : 'στους Αδελφούς:'), '',
      ...apps.map((a) => '• ' + displayName(a)), '', end].join('\n').trim() };
  }
  const out = ['ΗΜΕΙΣ', ...PREAMBLE(rules, prevClause(apps, self)), ''];
  if (action === 'award') {
    // ΑΠΟΝΕΜΟΜΕΝ (Πρώην): «εις τον <προσφώνηση κατά τον Κανόνα 6 του τίτλου> Αδελφόν …» και «τον τίτλον του Πρώην … της Εθνικής Μεγάλης Στοάς της Ελλάδος.»
    const hon = (a) => HON_ACC_BY_SHORT[officeHonShort(awardOffice) || a.honorific] || '';
    const who = (a) => `τον ${hon(a) ? hon(a) + ' ' : ''}Αδελφόν\n${displayName(a)}`; // το όνομα σε νέα γραμμή, έντονο, στο κέντρο
    return { rules, body: ['ΗΜΕΙΣ', ...PREAMBLE(rules, prevClause(apps, self)), '',
      'ΑΠΟΝΕΜΟΜΕΝ', '', ...(apps.length === 1 ? ['εις ' + who(apps[0])] : ['εις τους κάτωθι Αδελφούς:', ...apps.map(who)]), '',
      'τον τίτλον του', (AWARD_MAP[awardOffice] || awardOffice), 'της Εθνικής Μεγάλης Στοάς της Ελλάδος.', '', '', end].join('\n').trim() }; // μία κενή γραμμή παραπάνω, να μην ακουμπά το κόσμημα
  } else {
    out.push('ΔΙΟΡΙΖΟΜΕΝ', '');
    for (const a of apps) {
      const m = DEC_MAP[a.office] || {}, hon = m.hon_acc || HON_ACC_BY_SHORT[a.honorific] || '';
      // «δια την Τεκτονικήν Περίοδον …» μόνο στον διορισμό εν ενεργεία Μεγάλου Αξιωματικού (με θέση προβαδίσματος)· αλλιώς η γραμμή παραλείπεται
      out.push('ως', m.acc || String(a.office || '').toUpperCase(), hon ? `τον ${hon} Αδελφόν` : 'τον Αδελφόν', ...(withPeriod(a.office) ? [displayName(a), 'δια την Τεκτονικήν Περίοδον ' + period + '.'] : [displayName(a) + '.']), '');
    }
  }
  out.push('', end); // μία κενή γραμμή παραπάνω, να μην ακουμπά το κόσμημα
  return { rules, body: out.join('\n').trim() };
}

const meta = (d) => {
  let r = d.rules || {};
  try { if (typeof r === 'string') r = JSON.parse(r || '{}'); } catch { r = {}; }
  if (Array.isArray(r)) r = { rules: r };
  return { rules: r.rules || [], action: r.action || 'appoint', award_office: r.award_office || '', decree_office: r.decree_office || '', period: r.period || `${d.decree_year} - ${Number(d.decree_year) + 1}` };
};
const apps = (d) => { try { return typeof d.appointments === 'string' ? JSON.parse(d.appointments || '[]') : d.appointments || []; } catch { return []; } };
const decreeNo = (d) => `${d.decree_no}/${d.decree_year}`;
// «… και με αριθμ. πρωτ. 20601» μετά τον αριθμό/ημερομηνία του Διατάγματος (ενιαία αρίθμηση με τις Επιστολές — Βιβλίο Πρωτοκόλλου)
const protoPhrase = (d) => (d.protocol_seq ? ` και με αριθμ. πρωτ. ${d.protocol_seq}` : '');
// Ονόματα των Αδελφών στο Διάταγμα (η γραμμή μετά το «… Αδελφόν» και οι γραμμές «• …»): έντονα, 20px
const NAME_AFTER = /^((?:εις )?τον [^\n]*Αδελφόν\n)([^\n]+)$/gm, NAME_BULLET = /^(• )(?!τον )([^\n]+)$/gm, NAME_INLINE = /^((?:εις |• )τον [^\n]*?Αδελφόν )([^\n]+)$/gm;
// Χωρίς κενή γραμμή ανάμεσα στο «… Κανονισμών,» και στο «περί …» (και στα ήδη αποθηκευμένα Διατάγματα)
const tightPeri = (t) => String(t || '').replace(/(Γενικών Νόμων και Κανονισμών,)[ \t]*\n\s*\n(\s*περί )/, '$1\n$2');
// ο τίτλος της απονομής / το αξίωμα του διορισμού: έντονα, ένα μέγεθος μεγαλύτερο από το όνομα
const TITLE_AFTER = /^((?:<[^>]+>|[ \t])*(?:τον τίτλον του|ως)(?:<\/[^>]+>|[ \t])*\n)([^\n]+)$/gm; // απονομή: μετά το «τον τίτλον του» · διορισμός: το αξίωμα μετά το «ως»
const markTitle = (text, wrap) => String(text || '').replace(TITLE_AFTER, (_, a, t) => a + wrap(t));
const markNames = (text, wrap) => String(text || '').replace(NAME_AFTER, (_, a, n) => a + wrap(n)).replace(NAME_BULLET, (_, a, n) => a + wrap(n)).replace(NAME_INLINE, (_, a, n) => a + wrap(n));
// Όνομα αρχείου: «20575 - ΔΙΑΤΑΓΜΑ 518 2026 ΕΥΘΥΜΙΟΣ ΤΣΙΓΚΑΣ ΠΡΩΤΟΣ ΜΕΓΑΣ ΕΠΟΠΤΗΣ» — Αδελφοί + Αξίωμα (Γενικό Διάταγμα: το «Περί»)
const capsGr = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleUpperCase('el');
export function decreeFileSubject(d) {
  let apps = [], r = {};
  try { apps = JSON.parse(d.appointments || '[]') || []; } catch { /* */ }
  try { r = (typeof d.rules === 'string' ? JSON.parse(d.rules || '{}') : d.rules) || {}; } catch { /* */ }
  const names = apps.map((a) => `${a.first_name || ''} ${a.last_name || ''}`.trim()).filter(Boolean);
  if (!names.length || r.action === 'general') return capsGr(d.matter);
  const who = names.length > 3 ? `${names.slice(0, 3).join(', ')} ΚΑΙ ΑΛΛΟΙ ${names.length - 3}` : names.join(', ');
  const office = r.action === 'award' ? (r.award_office ? 'Πρώην ' + r.award_office : '') : r.action === 'appoint' ? (r.decree_office || apps[0].office || '') : d.matter;
  return capsGr(`${who} ${office || ''}`);
}
// Αρχείο Διαταγμάτων: το αξίωμα (διορισμός) ή ο τίτλος «Πρώην …» (απονομή) κάθε Αδελφού του Διατάγματος
export function decreeOfficeCell(d) {
  let r = {}; try { r = (typeof d.rules === 'string' ? JSON.parse(d.rules || '{}') : d.rules) || {}; } catch { /* */ }
  const xs = apps(d); if (!xs.length || r.action === 'general') return '<span class="muted">—</span>';
  const labels = [...new Set(xs.map((a) => epOfficeLabel(r, a)).filter(Boolean))];
  return labels.length ? labels.map((t) => `<span class="${/^Πρώην\s/.test(t) ? 'dec-proin' : 'dec-office'}">${esc(t)}</span>`).join('<br>') : '<span class="muted">—</span>';
}
const fileName = (d) => (d.protocol_seq ? docTitle(d.protocol_seq, 'ΔΙΑΤΑΓΜΑ', `${decreeNo(d)} ${decreeFileSubject(d)}`) : safeFileName(`ΔΙΑΤΑΓΜΑ ${decreeNo(d)} ${decreeFileSubject(d)}`));
// Εικόνα της Σχεδίασης σελίδας ως PNG (το Word δέχεται με ασφάλεια PNG)
async function layerPng(path) {
  const bytes = await db.file(path);
  if (!bytes) return null;
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return bytes;
  const bmp = await createImageBitmap(new Blob([bytes])).catch(async () => {
    const img = new Image();
    img.src = await dfileUrl(path);
    await img.decode();
    return img;
  });
  const c = Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
  c.getContext('2d').drawImage(bmp, 0, 0);
  return new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/png'))).arrayBuffer());
}
// Word του Διατάγματος (με επιστολόχαρτο ή με τη Σχεδίαση σελίδας του προτύπου), για λήψη και Drive
// Λέξεις του Διατάγματος που γράφονται ως καλλιγραφική εικόνα (cls: θέση/μέγεθος στο css, word: πλάτος στο Word σε cm)
const DECREE_ARTWORK = { 'ΕΥΑΡΕΣΤΟΥΜΕΘΑ ΝΑ ΑΠΟΝΕΙΜΩΜΕΝ': { img: IMG.evarestoumetha, cls: 'evarest', word: 7 }, ΗΜΕΙΣ: { img: IMG.hmeis, cls: 'hmeis', word: 3.3 }, ΔΙΟΡΙΖΟΜΕΝ: { img: IMG.diorizomen, cls: 'diorizomen', word: 2.6 },
  ΑΠΟΝΕΜΕΙ: { img: IMG.aponemei, cls: 'aponemei', word: 3.1 }, ΑΠΟΝΕΜΟΜΕΝ: { img: 'img/aponemomen.png', cls: 'aponemomen', word: 4 } };
const FORM_ART = {
  hmeis: { label: 'ΗΜΕΙΣ', word: 5, img: IMG.hmeis },
  characterize: { label: 'ΧΑΡΑΚΤΗΡΙΖΟΜΕΝ', word: 8, img: 'img/charaktirizomen.png' },
};
const REGULATIONS_END = /(?<!\p{L})και\s+Κανονισμών(?:[ \t]*[,.;·:])?(?!\p{L})/iu;
const CHARACTERIZATION_MARK = /(?:^|\n)ΧΑΡΑΚΤΗΡΙΖΟΜΕΝ(?:\n|$)/;
const OPENING_WORD = /^\s*(?:\[b\])?ΗΜΕΙΣ(?:\[\/b\])?\s*(?:\n|$)/i;
const CHARACTERIZATION_PREAMBLE = `Ο Μέγας Διδάσκαλος της Εθνικής Μεγάλης Στοάς της Ελλάδος,
Σεβασμιώτατος Αδελφός {Μέγας Διδάσκαλος},
λαβόντες υπ’ όψιν τους Κανόνας 61, 62 και 128 περί Ερευνητικών, Στοών
Κέντρου και Επαρχιακών ή Περιφερειακών Μεγάλων Στοών, του Βιβλίου
των Συνταγμάτων και Κανονισμών,`;
const PREAMBLE_ALIGN = { left: 'Αριστερά', center: 'Κέντρο', right: 'Δεξιά', justify: 'Πλήρης στοίχιση' };
function preambleLayout(value = {}) {
  const mm = (n) => Math.min(70, Math.max(0, Number(n) || 0));
  return { align: Object.hasOwn(PREAMBLE_ALIGN, value.align) ? value.align : 'center',
    left: mm(value.left), right: mm(value.right), top: mm(value.top) };
}
function preambleSection(body) {
  const start = OPENING_WORD.exec(body)?.[0].length || 0;
  const end = REGULATIONS_END.exec(body);
  const marker = CHARACTERIZATION_MARK.exec(body);
  const stop = marker ? marker.index : end ? end.index + end[0].length : start;
  return { opening: body.slice(0, start).trim(), text: body.slice(start, stop).trim(), rest: body.slice(stop).trim() };
}
function decreeArtwork(d, previews = {}) {
  const { artwork = {}, characterize, hmeisWidth, hmeisOffset } = storedForm(d);
  return Object.fromEntries(Object.entries(FORM_ART).filter(([k]) => k === 'characterize' ? characterize : characterize || hmeisWidth || hmeisOffset || artwork[k] || previews[k])
    .map(([k, art]) => [k, { ...art, word: k === 'hmeis' && hmeisWidth ? hmeisWidth / 10 : art.word, offset: k === 'hmeis' ? Number(hmeisOffset) || 0 : 0, file: artwork[k], url: previews[k] || (!artwork[k] ? art.img : '') }]));
}
function defaultCharacterization(lodge) {
  return lodge ? `την Στοάν ${lodge.name || '……'} υπ’ αρ. ${lodge.number || '……'} με έδραν την πόλιν των Αθηνών, ως\n\nΣτοάν Κέντρου.` : '';
}
function characterizeBody(body, sentence = '', previous = sentence) {
  const text = body.replace(/^[ \t]*(?:\[b\])?(?:ΑΠΟΦΑΣΙΖΟΜΕΝ|ΧΑΡΑΚΤΗΡΙΖΟΜΕΝ)(?:\[\/b\])?[ \t]*$/gmi, '')
    .replace(/\n{3,}/g, '\n\n');
  const end = REGULATIONS_END.exec(text);
  if (!end) return body;
  const index = end.index + end[0].length;
  const rest = text.slice(index).trimStart();
  const remainder = previous && rest.startsWith(previous) ? rest.slice(previous.length).trimStart() : rest;
  return [text.slice(0, index), 'ΧΑΡΑΚΤΗΡΙΖΟΜΕΝ', sentence, remainder].filter(Boolean).join('\n\n');
}
function artworkBody(body, art) {
  let text = joinPreamble(body);
  if (art.hmeis) text = 'ΗΜΕΙΣ\n\n' + text.replace(OPENING_WORD, '').trimStart();
  return art.characterize && !CHARACTERIZATION_MARK.test(text) ? characterizeBody(text) : text;
}
function characterizationSection(d, body) {
  const form = storedForm(d);
  if (!form.characterize) return null;
  const text = form.characterizationText ?? defaultCharacterization(form.lodge);
  const marker = 'ΧΑΡΑΚΤΗΡΙΖΟΜΕΝ\n\n';
  const index = body.indexOf(marker + text);
  if (!text || index < 0) return null;
  const start = index + marker.length;
  return { text, before: body.slice(0, start), after: body.slice(start + text.length) };
}

function characterizationWidth(logo) {
  if (!logo) return null;
  const right = Number(logo.x) + Number(logo.w);
  const edge = right <= 105 ? right : Number(logo.x) >= 105 ? 210 - Number(logo.x) : null;
  return edge === null ? null : Math.max(20, Math.min(115, 210 - 2 * (edge + 4)));
}

// «ΔΙΟΡΙΖΟΜΕΝ» (εικόνα της πράξης): πλάτος/ύψος σε mm, πάντα στο κέντρο, κάθετη μετατόπιση dy (mm)·
// προαιρετικά δική του εικόνα ανά πρότυπο (Σχεδίαση σελίδας → layout.dior.file)
export const DIOR_DEFAULT = { w: 45, h: 20.7, dy: 0 }, DIOR_RATIO = 0.4608;
const diorOf = (L) => ({ ...DIOR_DEFAULT, ...((L && L.dior) || {}) });
const diorStyle = (o) => `width:${Math.max(5, +o.w || DIOR_DEFAULT.w)}mm;height:${Math.max(3, +o.h || DIOR_DEFAULT.h)}mm;top:${+o.dy || 0}mm`;
function diorHtml(L, urls = {}) {
  const o = diorOf(L), src = urls.dior ? ` src="${esc(urls.dior)}"` : o.file ? ` data-dfile="${esc(o.file)}"` : ` src="${IMG.diorizomen}"`;
  return `<span class="act-art diorizomen" role="img" aria-label="ΔΙΟΡΙΖΟΜΕΝ" style="${diorStyle(o)}"><img alt=""${src}></span>`;
}
async function decreeDocxBlob(d) {
  const S = (k) => db.setting(k) || '', L = layoutOf(decreeTemplate(decreeKey(d))), top = layoutTop(L), dio = diorOf(L);
  const dioPng = dio.file ? await layerPng(dio.file) : null, dioImg = dioPng ? URL.createObjectURL(new Blob([dioPng], { type: 'image/png' })) : IMG.diorizomen;
  const anchors = [];
  for (const k of ['bg', 'header']) {
    const x = L[k];
    if (!x || !x.file) continue;
    const bytes = await layerPng(x.file);
    if (bytes) anchors.push({ bytes, x: +x.x || 0, y: +x.y || 0, w: +x.w || 210, h: +x.h || 297, behind: k === 'bg', opacity: k === 'bg' ? (x.opacity ?? 1) : null });
  }
  const logo = storedForm(d).logo;
  if (logo?.file) {
    const bytes = await layerPng(logo.file);
    if (bytes) {
      const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      anchors.push({ bytes, x: logo.x, y: logo.y, w: logo.w, h: logo.w * bmp.height / bmp.width });
      bmp.close();
    }
  }
  const art = decreeArtwork(d);
  const wordArt = Object.fromEntries(Object.entries(DECREE_ARTWORK).map(([w, a]) => [w, w === 'ΔΙΟΡΙΖΟΜΕΝ'
    ? { img: dioImg, width: Math.max(5, +dio.w) / 10 } : { img: a.img, width: a.word }]));
  const temporary = [];
  if (dioPng) temporary.push(dioImg);
  for (const a of Object.values(art)) {
    const png = a.file && await layerPng(a.file);
    const img = png ? URL.createObjectURL(new Blob([png], { type: 'image/png' })) : a.img;
    if (png) temporary.push(img);
    wordArt[a.label] = { img, width: a.word, offset: a.offset };
  }
  const body = artworkBody(d.body, art);
  const section = characterizationSection(d, body), width = characterizationWidth(logo?.file ? logo : null);
  const form = storedForm(d), layout = form.preamble, PT = 72 / 25.4, MARGIN_TOP = 1000 / 1440 * 25.4;
  const sections = section ? [[section.before], [section.text, width], [section.after]] : [[body]];
  const paragraphs = sections.flatMap(([text, narrow], i) => {
    const formatted = isGeneralDecree(d) ? text : markTitle(markNames(tightPeri(text), (n) => `[b][size=16]${n}[/size][/b]`), (t) => `[b][size=16]${t}[/size][/b]`);
    const indent = narrow ? (210 - 2 * (1250 / 1440 * 25.4) - narrow) / 2 : 0;
    if (layout && i === 0) {
      const intro = preambleSection(formatted), position = preambleLayout(layout);
      return [{ text: intro.opening, align: 'center' },
        { text: intro.text, align: position.align === 'justify' ? 'both' : position.align, before: position.top * PT,
          indentLeft: position.left, indentRight: position.right },
        { text: intro.rest, align: 'center' }];
    }
    return formatted.split(/\n\s*\n/).map((t) => ({
      text: t.trim(), align: /^Ο Σεβασμιώτατος Αδελφός /.test(t.trim()) ? 'both' : 'center', indent, bold: /^(ΗΜΕΙΣ|ΔΙΟΡΙΖΟΜΕΝ|ΑΠΟΝΕΜΕΙ|ΑΠΟΝΕΜΟΜΕΝ|ΕΥΑΡΕΣΤΟΥΜΕΘΑ)/.test(t.trim()),
    }));
  });
  const blocks = letterBlocks({ noHead: top != null, topSpace: top != null ? (top - MARGIN_TOP) * PT : 0, org: S('organization_name'), founded: S('founded_year'), gmTitle: isGmSigner(d.signer) ? 'Ο ΜΕΓΑΣ ΔΙΔΑΣΚΑΛΟΣ' : S('grand_master_title'), gmName: S('grand_master_name'),
    number: d.protocol_seq ? String(d.protocol_seq) : (d.protocol_no || ''), date: fmtDate(d.decree_date), place: 'Εν Αθήναις', title: `ΔΙΑΤΑΓΜΑ υπ’ αριθμ. ${decreeNo(d)}${protoPhrase(d)}`,
    paragraphs,
    artwork: wordArt,
    ...(isGmSigner(d.signer) ? { signature: IMG.grandMaster, signer: gmName(), signerTitle: 'Ο Μέγας Διδάσκαλος' } : { signature: IMG.signature, signer: 'Δημήτριος Σκιαδόπουλος', signerTitle: SECRETARY_TITLE }),
    office: isGmSigner(d.signer) ? GM_BUREAU : '',
    head: headOn(L.head) ? { ...L.head, lines: L.head.lines.map((l) => ({ ...l, hex: (HEAD_COLORS[l.color] || HEAD_COLORS.navy).slice(1).toUpperCase() })) } : null });
  try { return await makeDocx(blocks, { title: d.subject, author: isGmSigner(d.signer) ? 'Ο Μέγας Διδάσκαλος' : 'Μεγάλη Γραμματεία', anchors, headerAnchors: isGmSigner(d.signer) ? await gmJewelAnchors() : [], pageFooter: isGmSigner(d.signer) ? 'B18A43' : '' }); }
  finally { for (const url of temporary) URL.revokeObjectURL(url); }
}
// Προτεινόμενος αριθμός: ο επόμενος του μεγαλύτερου (ή ο αρχικός των Ρυθμίσεων)· ο αριθμός αλλάζει ελεύθερα στη φόρμα και το επόμενο Διάταγμα έπεται του μεγαλύτερου
export const suggestDecreeNo = (src = db) => Math.max(src.all('decree_documents').reduce((m, d) => Math.max(m, Number(d.decree_no) || 0), 0) + 1, Number(db.setting('decree_first_no')) || 513);
// Ημερομηνία Διατάγματος από τη φόρμα (π.χ. 2026-10-21 → «21ην Οκτωβρίου 2026» στο κείμενο)
function formDecreeDate(data, d) {
  const v = String(data.decree_date || '').trim();
  if (!v) return d ? d.decree_date : today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error('Μη έγκυρη ημερομηνία Διατάγματος.');
  return v;
}
// Αριθμός/έτος από τη φόρμα· έλεγχος ότι δεν υπάρχει άλλο Διάταγμα με τον ίδιο αριθμό στο ίδιο έτος
function formDecreeNo(tx, data, d) {
  const no = Number(String(data.decree_no ?? '').trim()), year = Number(String(data.decree_year ?? '').trim()) || (d ? d.decree_year : new Date().getFullYear());
  if (!Number.isInteger(no) || no < 1) throw new Error('Ο αριθμός Διατάγματος πρέπει να είναι θετικός ακέραιος.');
  const other = tx.find('decree_documents', (x) => Number(x.decree_no) === no && Number(x.decree_year) === year && (!d || x.id !== d.id));
  if (other) throw new Error(`Υπάρχει ήδη Διάταγμα ${no}/${year}${other.matter ? ` (περί ${other.matter})` : ''}.`);
  return { no, year };
}

// Έντυπο Διατάγματος· η σελίδα (φόντο/κεφαλίδα) από τη «Σχεδίαση σελίδας» του προτύπου του
// opts: { layout, urls } για ζωντανή προβολή στη σχεδίαση πριν την αποθήκευση
// Υπογραφές Διατάγματος: Μ. Γραμματεύς + σφραγίδα + Μέγας Διδάσκαλος (προεπιλογή)· «Μόνο ο Μέγας Διδάσκαλος» → σφραγίδα + ΜΔ
const gmSig = () => `<div><div class="t">Ο ΜΕΓΑΣ ΔΙΔΑΣΚΑΛΟΣ</div><img class="signature-img" src="${IMG.grandMaster}" alt=""><div class="signature-line"></div><b>${esc(gmName())}</b></div>`;
export const decreeSignatures = (d) => (isGmSigner(d && d.signer)
  ? `<div class="decsig decsig-gm"><div></div><div><img class="seal-img" src="${IMG.seal}" alt=""></div>${gmSig()}</div>`
  : `<div class="decsig"><div><div class="t">${SECRETARY_TITLE}</div><img class="signature-img" src="${IMG.signature}" alt=""><div class="signature-line"></div><b>Δημήτριος Σκιαδόπουλος</b></div>
<div><img class="seal-img" src="${IMG.seal}" alt=""></div>${gmSig()}</div>`);
export function decreePaper(d, opts = {}) {
  const action = meta(d).action, general = isGeneralDecree(d);
  const L = opts.layout || layoutOf(decreeTemplate(decreeKey(d))), urls = opts.urls || {}, layers = pageLayers(L, urls), top = layoutTop(L, urls);
  const art = decreeArtwork(d, urls.formArtwork), body = artworkBody(d.body, art);
  const toHtml = (text) => general ? richHtml(text, { links: false }).replace(/^([Α-ΩΆ-Ώ][Α-ΩΆ-ΏΪΫ ’'΄-]{3,})$/gm, '<b>$1</b>')
    : markTitle(markNames(richHtml(tightPeri(text), { links: false }).replace(/^(ΗΜΕΙΣ|ΔΙΟΡΙΖΟΜΕΝ|ΑΠΟΝΕΜΕΙ|ΑΠΟΝΕΜΟΜΕΝ|ΕΥΑΡΕΣΤΟΥΜΕΘΑ ΝΑ ΑΠΟΝΕΙΜΩΜΕΝ)$/gm, '<b>$1</b>'), (n) => `<span class="dec-name">${n}</span>`), (t) => `<span class="dec-titlename">${t}</span>`);
  const logo = storedForm(d).logo;
  const section = characterizationSection(d, body);
  const width = characterizationWidth(logo?.file || urls.lodgeLogo ? logo : null);
  const layout = storedForm(d).preamble;
  const before = (text) => {
    if (!layout) return toHtml(text);
    const intro = preambleSection(text), position = preambleLayout(layout);
    return `${toHtml(intro.opening)}\n\n<span class="decree-preamble" style="display:block;text-align:${position.align};margin:${position.top}mm ${position.right}mm 0 ${position.left}mm">${toHtml(intro.text)}</span>\n${toHtml(intro.rest)}`;
  };
  const bodyHtml = (section
    ? `${before(section.before.trimEnd())}\n<span class="decree-characterization"${width ? ` style="max-width:${width}mm"` : ''}>${toHtml(section.text)}</span>\n${toHtml(section.after.trimStart())}`
    : before(body)).replace(JUSTIFY_RE, '<span class="dec-just">$1</span>'); // προοίμιο: πλήρης στοίχιση σε όλο το πλάτος
  // «ΗΜΕΙΣ» / «ΔΙΟΡΙΖΟΜΕΝ»: καλλιγραφικές εικόνες, μεγάλες και πίσω από το κείμενο (πιάνουν λίγο ύψος — το κεφαλαίο απλώνεται προς τα πάνω)
  // η γραμμή μόνο με τη λέξη (ό,τι μορφοποίηση κι αν έχει: έντονα, μέγεθος, κενά) γίνεται εικόνα
  const custom = Object.fromEntries(Object.entries(art).map(([k, a]) => [a.label, { ...a, cls: k }]));
  const hmeisHtml = Object.entries({ ...DECREE_ARTWORK, ...custom }).reduce((h, [w, a]) => h.replace(new RegExp(`^(?:<[^>]+>|[ \\t])*${w}(?:</[^>]+>|[ \\t])*$`, 'm'),
    custom[w] ? `<span class="dec-form-art" role="img" aria-label="${w}"><img alt="" ${a.url ? `src="${esc(a.url)}"` : `data-dfile="${esc(a.file)}"`} style="width:${a.word}cm${a.offset ? `;position:relative;top:${a.offset}mm` : ''}"></span>`
      : w === 'ΔΙΟΡΙΖΟΜΕΝ' ? diorHtml(L, urls) : `<span class="${a.cls}" role="img" aria-label="${w}"><img src="${a.img}" alt=""></span>`), bodyHtml);
  const logoSrc = urls.lodgeLogo ? ` src="${esc(urls.lodgeLogo)}"` : logo?.file ? ` data-dfile="${esc(logo.file)}"` : '';
  const logoHtml = logo && logoSrc ? `<img class="decree-lodge-logo" alt="Λογότυπο Στοάς" draggable="false"${logoSrc} style="left:${+logo.x}mm;top:${+logo.y}mm;width:${+logo.w}mm">` : '';
  const { jewelDy = JEWEL_DY, jewelSize = JEWEL_SIZE, bodyDy } = storedForm(d);
  const withOffice = officeImage(hmeisHtml, L, urls, { dy: jewelDy, size: jewelSize });
  // Κόκκινη διάφανη διαγώνια ταινία (4 εκ.) μέχρι την αποδοχή και την εξόφληση (επιβεβαίωση Μεγάλου Θησαυροφύλακα) — βλ. decreeStage
  const stage = general || opts.noPending ? 'final' : decreeStage(d);
  const pending = STAGE_BAND[stage] ? `<div class="dec-pending" aria-label="${STAGE_BAND[stage]}"><span>${STAGE_BAND[stage]}</span></div>` : '';
  return `<article class="paper decree${layers ? ' has-layers' : ''}"${top != null ? ` style="--pt:${top}mm"` : ''}>${pending}${layers}${logoHtml}${top != null ? '' : headOn(L.head) ? customHead(L.head) : letterhead(d.signer)}<div class="dec-title">ΔΙΑΤΑΓΜΑ</div>
<div class="dec-no official-number">${action === 'service_award' ? 'υπ’ αριθ. ' : 'υπ’ αριθμ. '}${esc(decreeNo(d))}, ημερ. ${esc(fmtDate(d.decree_date))}${esc(protoPhrase(d))}</div>
<div class="decbody"${+bodyDy ? ` style="margin-top:${+bodyDy}mm"` : ''}>${withOffice}</div>
${decreeSignatures(d)}</article>`;
}

// «Εικόνα αξιώματος» της Σχεδίασης σελίδας: δίπλα στη γραμμή του αξιώματος (μετά το «ως» του ΔΙΟΡΙΖΟΜΕΝ ή «τον Τίτλον του …»),
// κεντραρισμένη κάθετα στη γραμμή, στο κέντρο-δεξιά του Α4 (x = αριστερή άκρη σε mm από την άκρη της σελίδας), ώστε να μην ακουμπά το κείμενο·
// dy = κάθετη μετατόπιση (mm) από το κέντρο της γραμμής
export const OFFICE_DEFAULT = { size: 90, x: 150, dy: 0 };
// Προεπιλογή κοσμήματος σε κάθε Διάταγμα (αλλάζει στη φόρμα): 16 mm πάνω, 150 px
export const JEWEL_DY = -16, JEWEL_SIZE = 150;
const officeStyle = (px, x, dy, w = 1) => `width:${Math.round(px * w)}px;height:${px}px;left:calc(${x}mm - var(--padl, 16mm));transform:translateY(calc(-50% + .75em + ${dy}mm))`;
// Κοσμήματα αξιωμάτων/τίτλων της εφαρμογής: μπαίνουν αυτόματα δίπλα στη γραμμή τους, όταν το πρότυπο δεν έχει δική του εικόνα αξιώματος
export const JEWELS = [{ text: 'την Τάξιν του Μεγάλου Διδασκάλου', src: 'img/jewels/taxis-md-metallio.png', label: 'Κόσμημα Τάξεως Μεγάλου Διδασκάλου', size: 180 },
  // Πρώτος / Δεύτερος Μέγας Διάκονος — απονομή «Πρώην» και διορισμός εν ενεργεία: το κόσμημα του Διακόνου (περιστέρι με κλαδί ελαίας)
  { text: '(?:τον [Ττ]ίτλον του )?Πρώην (?:Πρώτου|Δευτέρου) Μεγάλου Διακόνου', src: 'img/jewels/diakonos-peristeri.png', label: 'Κόσμημα Μεγάλου Διακόνου', size: 150, shift: 4 }, // η μακριά φράση 4 χαρακτήρες αριστερά, να μην την κρύβει το περιστέρι
  { text: '(?:ΠΡΩΤΟΝ|ΔΕΥΤΕΡΟΝ) ΜΕΓΑΝ ΔΙΑΚΟΝΟΝ', src: 'img/jewels/diakonos-peristeri.png', label: 'Κόσμημα Μεγάλου Διακόνου', size: 150 },
  // Σεβάσμιος / Πρώην Σεβάσμιος Διδάσκαλος: το κόσμημα του Πρώην Σεβασμίου (γνώμων με το 47ο πρόβλημα του Ευκλείδη) — ΑΣΗΜΕΝΙΟ (κόσμημα Στοάς, όχι Μεγάλης Στοάς)
  { text: '(?:τον [Ττ]ίτλον του )?(?:Πρώην )?Σεβασμίου Διδασκάλου', src: 'img/jewels/sevasmios-proin-asimi.png', label: 'Κόσμημα Πρώην Σεβασμίου Διδασκάλου (ασημένιο)', size: 150, w: 1.2, x: 145, shift: 3 }, // w: πλατύτερο πλαίσιο (το κόσμημα είναι οριζόντιο)· x: λίγο αριστερότερα, να χωρά ολόκληρο
  { text: 'ΣΕΒΑΣΜΙΟΝ ΔΙΔΑΣΚΑΛΟΝ', src: 'img/jewels/sevasmios-proin-asimi.png', label: 'Κόσμημα Σεβασμίου Διδασκάλου (ασημένιο)', size: 150, w: 1.2, x: 145 },
  // Όλα τα υπόλοιπα αξιώματα / τίτλοι «Πρώην …» με κόσμημα στον κατάλογο (modules/jewel-catalog.js — αντιστοίχιση από τον φάκελο Drive):
  // διορισμός → η γραμμή του αξιώματος σε αιτιατική (π.χ. ΜΕΓΑΝ ΞΙΦΟΦΟΡΟΝ)· απονομή → «τον Τίτλον του Πρώην Μεγάλου Ξιφοφόρου»
  ...catalogJewels()];
function catalogJewels() {
  const re = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), out = [], seen = new Set();
  const add = (text, office, extra = {}) => {
    const j = jewelFor(office);
    if (!j || seen.has(text)) return;
    seen.add(text);
    out.push({ text, src: j.file, label: 'Κόσμημα ' + office, size: 120, ...extra });
  };
  // απονομή: το κόσμημα στο ύψος των δύο γραμμών του τίτλου («τον τίτλον του …» / «της Εθνικής Μεγάλης Στοάς …»), όχι πάνω στο όνομα
  for (const [o, gen] of AWARD_OFFICES) { add(re(gen), o, { size: 110 }); add('τον [Ττ]ίτλον του ' + re(gen), o, { dy: 3, size: 110 }); } // νέα μορφή (τίτλος σε δική του γραμμή) και παλαιά
  for (const [, o] of DEC_OFFICES) if (OFFICE_FORMS[o]) add(re(OFFICE_FORMS[o][0]), o);
  return out;
}
// Η γραμμή του κοσμήματος, όποια μορφοποίηση κι αν έχει (έντονα, μέγεθος, κενά στην αρχή/τέλος)
const jewelRe = (k) => new RegExp(`^((?:<[^>]+>|[ \\t])*)(${k.text})((?:</[^>]+>|[ \\t])*)$`, 'gm');
// adj: ρύθμιση του συγκεκριμένου Διατάγματος (φόρμα) — dy: κατακόρυφη μετατόπιση σε mm (+ κάτω / − πάνω), size: μέγεθος σε px
export function officeImage(html, L, urls = {}, adj = {}) {
  const o = L && L.office, own = !!(o && (o.file || urls.office)), j = o || {}, ady = +adj.dy || 0, asz = +adj.size || 0;
  // 1. Τα κοσμήματα της εφαρμογής (Τάξις Μ.Δ., Μέγας Διάκονος, Μεγάλοι Αξιωματικοί) έχουν πάντα προτεραιότητα — και όταν το πρότυπο έχει δική του εικόνα αξιώματος
  const st = (k) => officeStyle(Math.min(300, Math.max(20, asz || (own ? 0 : +j.size) || k.size || OFFICE_DEFAULT.size)), +j.x || k.x || OFFICE_DEFAULT.x, (+j.dy || 0) + (+k.dy || 0) + ady, k.w);
  html = JEWELS.reduce((h, k) => h.replace(jewelRe(k), (_, a, t, b) => `${a}<span class="dec-office"${k.shift ? ` style="position:relative;left:-${k.shift}ch"` : ''}>${t}</span>${b}<img class="dec-office-img dec-jewel" data-layer="office" alt="${esc(k.label)}" src="${k.src}"${k.w ? ` data-w="${k.w}"` : ''} style="${st(k)}">`), html);
  if (!own) return html;
  // 2. Η εικόνα αξιώματος του προτύπου στις υπόλοιπες γραμμές αξιώματος
  const px = Math.min(300, Math.max(20, asz || +o.size || OFFICE_DEFAULT.size)), x = +o.x || OFFICE_DEFAULT.x, dy = (+o.dy || 0) + ady;
  const src = urls.office ? ` src="${esc(urls.office)}"` : ` data-dfile="${esc(o.file)}"`;
  const img = `<img class="dec-office-img" data-layer="office" alt=""${src} style="${officeStyle(px, x, dy)}">`;
  return html.replace(/^(ως\n)(?!(?:<[^>]+>|[ \t])*<span class="dec-office">)([^\n]+)$/gm, `$1<span class="dec-office">$2</span>${img}`).replace(/^(τον [Ττ]ίτλον του [^\n]+)$/m, (m) => (m.includes('dec-office') ? m : `<span class="dec-office">${m}</span>${img}`));
}

// Εφάπαξ: όσα Διατάγματα (απονομής / διορισμού / ΤΜΔ) δεν είχαν περάσει ποτέ στην Επετηρίδα περνούν τώρα, με χρονολογική σειρά.
// Μόνο αναβαθμίσεις (ανώτερο αξίωμα / Προσφώνηση· «Εν ενεργεία» από το νεότερο διορισμό) και με καταγραφή στο Διάταγμα (αναίρεση από τη σελίδα του).
// Εφάπαξ: όσα Διατάγματα υπήρχαν πριν από τη ροή Πρόθεση → Αποδοχή → Εξόφληση θεωρούνται τελικά (χωρίς κόκκινη ταινία)
db.migrate('decrees-final-legacy-2026-12', (tx) => {
  for (const d of tx.all('decree_documents')) if (!d.final_at) tx.update('decree_documents', d.id, { final_at: d.sent_at || d.decree_date || today() });
});
// Εφάπαξ διόρθωση: Διάταγμα που δεν είναι ΤΕΛΙΚΟ δεν μπορεί να έχει «✓ Στάλθηκε email» (π.χ. 523/2026)
db.migrate('decree-sent-before-final-2026-12', (tx) => {
  for (const d of tx.all('decree_documents')) {
    let open = false; try { open = !!d.sent_at && !d.final_at && decreeStage(d) !== 'final'; } catch { open = false; }
    if (open) tx.update('decree_documents', d.id, { sent_at: '' });
  }
});
// Εφάπαξ διόρθωση (Δεκ. 2026, κατ’ εντολή Μ. Γραμματέα): μέλος #1571 — το Διάταγμα 414/2024 ήταν «Πρώην Μέγας Ευχέτης», όχι «Πρώην Μέγας Ξιφοφόρος»
// (Επετηρίδα και ιστορικό αξιωμάτων)· αλλάζει μόνο αν η εγγραφή είναι ακόμη η λανθασμένη
db.migrate('ep-fix-1571-414-2024-2026-12', (tx) => {
  const wrong = (x) => x.member_id === 1571 && Number(x.decree_no) === 414 && Number(x.decree_year) === 2024;
  for (const e of tx.all('epeteirida').filter((e) => wrong(e) && e.rank === 'Πρώην Μέγας Ξιφοφόρος')) {
    tx.update('epeteirida', e.id, { rank: 'Πρώην Μέγας Ευχέτης', title: e.title === 'Πρώην Μέγας Ξιφοφόρος' ? 'Πρώην Μέγας Ευχέτης' : e.title });
    placeByPrecedence(tx, e.id);
  }
  for (const o of tx.all('member_degrees_offices').filter((o) => wrong(o) && o.office === 'Πρώην Μέγας Ξιφοφόρος')) tx.update('member_degrees_offices', o.id, { office: 'Πρώην Μέγας Ευχέτης', notes: 'ΠρΜΕυχ' });
});
db.migrate('decrees-to-epeteirida-all-2026-11', (tx) => {
  const ds = tx.all('decree_documents').filter((d) => !isGeneralDecree(d) && !syncInfo(d))
    .sort((a, b) => (Number(a.decree_year) || 0) - (Number(b.decree_year) || 0) || (Number(a.decree_no) || 0) - (Number(b.decree_no) || 0));
  for (const d of ds) if (planChanges(planDecreeSync(d, decreePeople(d), tx, d.id)).length) applyDecreeSync(tx, d);
});
// Επετηρίδα: κάθε Διάταγμα γράφει τα αξιώματα/τίτλους στο member_degrees_offices (δημιουργεί μέλος αν λείπει).
export const epOfficeLabel = (m, a) => (m.action === 'appoint' ? a.office || m.decree_office || '' : m.action === 'award' ? (m.award_office ? 'Πρώην ' + m.award_office : '') : 'Τάξις του Μεγάλου Διδασκάλου δι’ Υπηρεσίας');
function syncOffices(tx, d) {
  tx.remove('member_degrees_offices', (o) => o.decree_id === d.id);
  const m = meta(d);
  const list = apps(d);
  for (const a of list) {
    let mid = a.member_id && tx.get('member_registry', a.member_id) ? a.member_id : null;
    const cand = { surname: a.last_name, first_name: a.first_name, email: a.email, mobile: a.mobile };
    if (!mid) { mid = identify(cand, tx) || findMember(tx, cand) || insertMember(tx, cand); a.member_id = mid; }
    tx.insert('member_degrees_offices', { member_id: mid, record_type: m.action, degree: '', office: epOfficeLabel(m, a), decree_id: d.id, decree_no: d.decree_no, decree_year: d.decree_year, valid_from: '', valid_to: '', is_current: 1, notes: '' });
  }
  // ο Αδελφός μένει συνδεδεμένος με το μέλος του Μητρώου που βρέθηκε/δημιουργήθηκε (ενιαίο Μητρώο)
  if (list.some((a) => a.member_id)) tx.update('decree_documents', d.id, { appointments: JSON.stringify(list) });
}

// ---------------------------------------------------------------- φόρμα
// Αξιώματα ανά πρότυπο: «Επαρχιακού/Περιφερειακού» μόνο αυτά τα δύο, «Μεγάλων Αξιωματικών» όλα τα υπόλοιπα
const officeOpts = (sel, key = 'decree-appoint') => '<option value="">— Επιλογή ενεργού αξιώματος —</option>' + DEC_OFFICES.filter(([, o]) => PROVINCIAL_OFFICES.includes(o) === (key === 'decree-provincial')).map(([p, o, r]) => `<option value="${esc(o)}"${o === sel ? ' selected' : ''}>${esc(o)} — Καν. ${r}${p == null ? ' — χωρίς αριθμό προβαδίσματος' : ''}</option>`).join('');
// Όλα τα πρώην αξιώματα (Σύνταγμα / Επετηρίδα), με τη σειρά προβαδίσματος
const awardOpts = (sel) => '<option value="">— Επιλογή πρώην Μεγάλου Αξιωματικού —</option>' + [...AWARD_OFFICES].sort((a, b) => (precedenceOf('Πρώην ' + a[0]) || 99) - (precedenceOf('Πρώην ' + b[0]) || 99)).map(([o]) => `<option value="${esc(o)}"${o === sel ? ' selected' : ''}>${esc('Πρώην ' + o)}</option>`).join('');
function personRow(a = {}) {
  let fn = a.first_name || '', ln = a.last_name || '';
  if (!fn && !ln) [fn, ln] = splitName(a.full_name);
  let dfn = a.decree_first_name || '', dln = a.decree_last_name || '';
  if (!dfn && !dln && a.decree_name) [dfn, dln] = splitName(a.decree_name);
  const v = (x) => esc(x || '');
  return `<div class="card dec-person"><div class="grid">
<div class="full"><label>🔎 Αναζήτηση στο Μητρώο Μελών</label><input class="registry-search" placeholder="Επώνυμο, όνομα, email ή κινητό" autocomplete="off"><small class="muted">Επιλέξτε Αδελφό από το Μητρώο ή συμπληρώστε χειροκίνητα.</small></div>
<input type="hidden" class="mid" value="${v(a.member_id)}">
<div><label>Όνομα</label><input class="fn" value="${v(fn)}" required></div><div><label>Επώνυμο</label><input class="ln" value="${v(ln)}" required></div>
<div class="member-honorific"><label>Τίτλος</label><select class="hon"><option value="">— Επιλογή —</option>${HONORIFIC_OPTIONS.map((o) => `<option${o === a.honorific ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></div>
<div class="member-former-office"><label>Πρώην αξίωμα</label><input class="former" value="${v(a.former_office)}"></div>
<div><label>Email</label><input class="em" value="${v(a.email)}" inputmode="email" required></div><div><label>Κινητό</label><input class="mob" value="${v(a.mobile)}" inputmode="tel" required></div>
<div><label>Όνομα στο Διάταγμα (αιτιατική — προαιρετικό)</label><input class="dfn" value="${v(dfn)}" placeholder="π.χ. Δημήτριον"></div>
<div><label>Επώνυμο στο Διάταγμα (αιτιατική — προαιρετικό)</label><input class="dln" value="${v(dln)}" placeholder="π.χ. Σκιαδόπουλον"></div></div>
<div style="text-align:right"><button type="button" class="btn small" data-act="rmPerson">Αφαίρεση</button></div></div>`;
}

// Κανόνας 6 του Συντάγματος: προσφωνήσεις, συντομογραφίες και χαιρετισμοί ανά βαθμό
const ADDRESS_RANKS = [
  ['Σεβασμιώτατος', 'Σεβτ. Αδ.', 'Ο Μέγας Διδάσκαλος, ο Αντικαταστάτης Μέγας Διδάσκαλος, οι Πρώην Μεγάλοι Διδάσκαλοι και οι Πρώην Αντικαταστάται Μεγάλοι Διδάσκαλοι.', 'ένδεκα (11)'],
  ['Πανσεβάσμιος', 'Πσεβ. Αδ.', 'Οι εν ενεργεία και πρώην Αναπληρωταί Μεγάλοι Διδάσκαλοι, Βοηθοί Μεγάλοι Διδάσκαλοι, Επαρχιακοί και Περιφερειακοί Μεγάλοι Διδάσκαλοι, Αντικαταστάται Επαρχιακοί και Περιφερειακοί Μεγάλοι Διδάσκαλοι και Μεγάλοι Επόπται.', 'Αναπληρωταί και Βοηθοί Μεγάλοι Διδάσκαλοι (εν ενεργεία και πρώην): εννέα (9)<br>Λοιποί Πσεβ. Αδελφοί: επτά (7)'],
  ['Λίαν Σεβάσμιος', 'ΛΣεβ. Αδ.', 'Οι εν ενεργεία και πρώην: Μεγάλοι Ευχέται, Πρόεδροι του Συμβουλίου Γενικών Υποθέσεων, Μεγάλοι Νομοφύλακες, Μεγάλοι Γραμματείς, Μεγάλοι Καγκελάριοι, Μεγάλοι Γραμματείς Εκπαιδεύσεως, Μεγάλοι Θησαυροφύλακες, Πρόεδροι του Μεγάλου Αγαθοεργού Σώματος, Μεγάλοι Τελετάρχαι, Μεγάλοι Ξιφοφόροι, Μεγάλοι Επίτροποι των Έργων και Μεγάλοι Επιθεωρηταί.', 'πέντε (5)'],
  ['Σεβάσμιος', 'Σεβ. Αδ.', 'Οι λοιποί Μεγάλοι Αξιωματικοί, εν ενεργεία και πρώην, και οι Σεβάσμιοι των Στοών, εν ενεργεία και πρώην.', 'Λοιποί Μεγάλοι Αξιωματικοί (εν ενεργεία και πρώην): τρεις (3)'],
  ['Αδελφός', '—', 'Πάντες οι λοιποί Αδελφοί αποκαλούν αλλήλους «Αδελφέ» και μόνον.', '—'],
];
function infoTables() {
  const hon = (o) => (OFFICE_FORMS[o] ? `${esc(OFFICE_FORMS[o][1])} <small class="muted">(${esc(OFFICE_FORMS[o][2])})</small>` : '<small class="muted">«Αδελφέ» / κατά τον βαθμό του</small>');
  const rows = sortBy(DEC_OFFICES, (x) => (x[0] == null ? 9999 : x[0]), (x) => x[1]).map(([p, o, r]) => [`<b>${p ?? '—'}</b>`, jewelThumb(o, 32) + esc(o), `<b>Καν. ${r}</b>`, hon(o)]);
  const groups = {};
  for (const [, o, r] of DEC_OFFICES) (groups[r] ||= []).push(o);
  const grows = [[`<b>Καν. 19</b>`, `<b>ΑΠΟΝΕΜΟΜΕΝ</b><br><small>${esc(DEC_BASIS['19'])}</small>`], ...sortBy(Object.keys(groups), Number).map((r) => [`<b>Καν. ${r}</b>`, `<small>${esc(DEC_BASIS[r] || '')}</small><div>${groups[r].map((o) => '• ' + esc(o)).join('<br>')}</div>`])];
  return `<details class="card fold"><summary><b>Πίνακες: Προβάδισμα — Αξίωμα — Κανόνας · Ομαδοποιήσεις κατά Κανόνα</b></summary><div class="cols2" style="margin-top:10px">
${table(['Προβάδισμα', 'Αξίωμα / Διορισμός', 'Κανόνας', 'Προσφώνηση'], rows)}${table(['Κανόνας', 'Ομαδοποίηση'], grows)}</div></details>
<details class="card fold" id="dec-addresses"><summary><b>Προσφωνήσεις ανά βαθμό (Κανόνας 6 — Τίτλοι, προσφωνήσεις και συντομογραφίαι)</b></summary>
<p class="muted" style="margin-top:10px">Τα μέλη της Μεγάλης Στοάς, αναλόγως προς την τάξιν αυτών, προσφωνώνται υπό των Αδελφών όπως παρακάτω. Ο τίτλος ισχύει για τον <b>εν ενεργεία και τον πρώην</b> κάτοχο του αξιώματος· στο Διάταγμα γράφεται σε αιτιατική (π.χ. «τον Λίαν Σεβάσμιον Αδελφόν»).</p>
${table(['Προσφώνηση', 'Συντομογραφία', 'Ποιοι (Κανόνας 6)', 'Χαιρετισμοί'], ADDRESS_RANKS.map(([t, a, w, g]) => [`<b>${esc(t)}</b>`, `<b>${esc(a)}</b>`, esc(w), g]))}
<p class="muted"><small><b>Χαιρετισμοί εντός της ιδίας Επαρχίας/Περιφέρειας:</b> εν ενεργεία Αναπληρωταί και Βοηθοί Επαρχιακοί/Περιφερειακοί Μεγάλοι Διδάσκαλοι πέντε (5)· λοιποί Επαρχιακοί/Περιφερειακοί Μεγάλοι Αξιωματικοί, εν ενεργεία και πρώην, τρεις (3)· πρώην Αναπληρωταί ή Βοηθοί Επαρχιακοί/Περιφερειακοί Μεγάλοι Διδάσκαλοι πέντε (5), εφόσον υπηρέτησαν τουλάχιστον δύο έτη στην Περιφέρεια.</small></p>
<p class="muted"><small>Παράδειγμα: ο Μέγας Γραμματεύς είναι «Λίαν Σεβάσμιος» (ΛΣεβ. Αδ.) εν ενεργεία και ως πρώην· ο Μέγας Διάκονος «Σεβάσμιος» (Σεβ. Αδ.)· ο Επαρχιακός Μέγας Διδάσκαλος «Πανσεβάσμιος» (Πσεβ. Αδ.). Πλήρες κείμενο: <a href="constitution/index.html" target="_blank" rel="noopener">Σύνταγμα — Κανόνας 6</a>.</small></p></details>
<details class="card fold" id="dec-jewels"><summary><b>Κοσμήματα ↔ Αξιώματα / Τίτλοι (αντιστοίχιση από τον φάκελο Drive)</b></summary>
<p class="muted" style="margin-top:10px">Κάθε κόσμημα εμφανίζεται αυτόματα στο Διάταγμα δίπλα στο αξίωμα (διορισμός) ή στον τίτλο «Πρώην …» (απονομή), καθώς και στο ιστορικό αξιωμάτων του Αδελφού. Όνομα αρχείου στο Drive (αγγλικά) → αξίωμα (ελληνικά). Πίνακας για εισαγωγή: <a href="img/jewels/kosmimata.csv" download>kosmimata.csv</a>.</p>
${table(['Κόσμημα', 'Αρχείο Drive', 'Αξίωμα / Τίτλος', 'Κατηγορία'], JEWEL_CATALOG.map((j) => [`<img src="${j.file}" alt="" loading="lazy" style="width:56px;height:56px;object-fit:contain">`, esc(j.drive), (j.offices.length ? j.offices.map(esc).join('<br>') : '—') + (j.note ? `<br><small class="muted">${esc(j.note)}</small>` : ''), esc(JEWEL_CATEGORIES[j.category] || '')]))}</details>
<details class="card fold"><summary><b>Τάξις και προβάδισμα των μελών της Μεγάλης Στοάς (άρθρο 5)</b></summary><ol style="margin-top:10px">${PRECEDENCE.map((t) => `<li>${esc(t)}</li>`).join('')}</ol></details>`;
}

function storedForm(d) {
  try { return (typeof d?.rules === 'string' ? JSON.parse(d.rules) : d?.rules) || {}; }
  catch { return {}; }
}

function mountDecreeArtwork(f, source, preview) {
  const saved = { ...storedForm(source).artwork }, pending = {};
  for (const input of f.querySelectorAll('[data-decree-art]')) {
    const key = input.dataset.decreeArt, remove = input.parentElement.nextElementSibling;
    const refresh = () => { remove.hidden = !saved[key] && !pending[key]; };
    input.addEventListener('change', () => {
      const file = input.files[0];
      if (!file) return;
      if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 5 * 1024 * 1024) {
        input.value = '';
        toast('Επιλέξτε εικόνα PNG, JPG ή WEBP έως 5 MB.');
        return;
      }
      const reader = new FileReader(), item = { file };
      pending[key] = item;
      refresh();
      reader.onload = async () => {
        const img = new Image();
        img.src = reader.result;
        try { await img.decode(); }
        catch {
          if (pending[key] === item) {
            delete pending[key];
            input.value = '';
            refresh();
            toast('Το αρχείο δεν ανοίγει ως εικόνα.');
          }
          return;
        }
        item.url = reader.result;
        if (pending[key] === item) preview();
      };
      reader.readAsDataURL(file);
    });
    remove.addEventListener('click', () => {
      delete saved[key];
      delete pending[key];
      input.value = '';
      refresh();
      preview();
    });
    refresh();
  }
  return {
    saved: () => ({ ...saved }),
    previews: () => Object.fromEntries(Object.entries(pending).filter(([, a]) => a.url).map(([k, a]) => [k, a.url])),
    async prepare(body, characterize, width, offset) {
      const artwork = { ...saved }, files = [], chosen = Object.entries(pending);
      if (characterize && !CHARACTERIZATION_MARK.test(body) && !REGULATIONS_END.test(body)) {
        throw new Error('Στο κείμενο χρειάζεται η φράση «και Κανονισμών» για τη θέση του ΧΑΡΑΚΤΗΡΙΖΟΜΕΝ.');
      }
      for (const [k, a] of chosen) {
        if (!a.url) {
          const bmp = await createImageBitmap(a.file);
          bmp.close();
        }
        const ext = a.file.type.split('/')[1].replace('jpeg', 'jpg');
        const path = `decrees/artwork/${crypto.randomUUID()}.${ext}`;
        artwork[k] = path;
        files.push({ path, bytes: new Uint8Array(await a.file.arrayBuffer()) });
      }
      return { artwork, files, characterize, hmeisWidth: Number(width) || undefined, hmeisOffset: Number(offset) || undefined };
    },
  };
}

const LOGO_DEFAULT = { x: 170, y: 15, w: 25 };
const TOKENS = /\{([^{}\n]+)\}/g;
const lodgeFields = (l) => ({
  'Στοά': l?.name, 'Αρ. Στοάς': l?.number, 'Ανατολή': l?.orient,
  'Επαρχία': l?.provincial, 'Email Στοάς': l?.secretary_email || l?.email,
});

function mountTemplateFields(f, source, key) {
  const fields = f.querySelector('#decreeFields'), lodgeBox = f.querySelector('#decreeLodge');
  const { g_body: body, g_matter: matter, lodge_id: lodgeSelect, logo_mode: logoMode } = f.elements;
  const fileInput = f.querySelector('#dLogoFile'), uploadLabel = f.querySelector('#dLogoUpload');
  const details = f.querySelector('#dLodgeDetails'), logoBox = f.querySelector('#dLodgeLogo');
  const phrasing = f.elements.characterization_text, phrasingBox = f.querySelector('#dCharacterization');
  const lodgeValue = f.querySelector('#dCharacterizationLodge');
  const preambleBox = f.querySelector('#dPreamble'), preambleSource = f.elements.preamble_text;
  const isCharacterize = () => f.elements.action.value === 'characterize';
  const syncLodge = () => {
    const visible = affiliation || isCharacterize();
    lodgeBox.hidden = !visible;
    lodgeSelect.required = visible;
    logoBox.hidden = !visible;
    phrasingBox.hidden = phrasing.disabled = !isCharacterize();
    phrasing.required = isCharacterize();
    preambleBox.hidden = preambleBox.disabled = !isCharacterize();
    lodgeValue.textContent = lodge ? `${lodge.name} · αρ. ${lodge.number}` : '—';
    if (isCharacterize() && !phrasing.value) phrasing.value = defaultCharacterization(lodge || {});
    const automatic = lodgeFields();
    for (const input of fields.querySelectorAll('[data-decree-field]')) {
      input.disabled = isCharacterize() && Object.hasOwn(automatic, input.dataset.decreeField);
      input.parentElement.hidden = input.disabled;
    }
  };
  const saved = storedForm(source);
  let affiliation, lodge, upload, savedLogo, preview = () => {};
  const logoInputs = Object.fromEntries(Object.keys(LOGO_DEFAULT).map((k) => [k, f.elements['logo_' + k]]));
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const position = () => {
    const w = clamp(logoInputs.w.valueAsNumber || LOGO_DEFAULT.w, 5, 210);
    return { w, x: clamp(logoInputs.x.valueAsNumber || 0, 0, 210 - w), y: clamp(logoInputs.y.valueAsNumber || 0, 0, 292) };
  };
  const refreshLogo = () => { uploadLabel.hidden = logoMode.value !== 'upload'; };
  const showLodge = () => { details.textContent = lodge ? [lodge.provincial, lodge.secretary_email || lodge.email].filter(Boolean).join(' · ') : ''; };
  const loadTemplate = (keep = false) => {
    const tpl = decreeTemplate(key());
    affiliation = isAffiliation(tpl) || (keep && !saved.characterize && Boolean(saved.logo));
    if (!keep) {
      body.value = tpl.body || GENERAL_BODY;
      matter.value = tpl.subject || '';
      if (lodge) {
        const previous = lodgeRecipients({ lodge: lodge.name, lodge_number: lodge.number, lodgeRec: lodge });
        if (f.g_to_name.value === previous.toName) f.g_to_name.value = '';
        if (f.g_to_email.value === previous.to) f.g_to_email.value = '';
      }
    }
    const automatic = new Set(DECREE_PLACEHOLDERS.map(([k]) => k));
    if (affiliation) for (const k of Object.keys(lodgeFields())) automatic.add(k);
    const names = [...new Set([...(`${body.value}\n${matter.value}`).matchAll(TOKENS)].map((m) => m[1].trim()))];
    fields.innerHTML = names.filter((n) => !automatic.has(n)).map((n) =>
      `<label>${esc(n)}<input data-decree-field="${esc(n)}" value="${esc(keep && Object.hasOwn(saved.fields || {}, n) ? saved.fields[n] : '')}" required></label>`).join('');
    lodge = keep ? saved.lodge || null : null;
    if (lodge && ![...lodgeSelect.options].some((o) => o.value === String(lodge.id))) lodgeSelect.add(new Option(lodgeTitle(lodge, 'Συμβολική Στοά'), lodge.id));
    lodgeSelect.value = lodge?.id || '';
    savedLogo = keep ? saved.logo : null;
    const original = preambleSection(body.value).text;
    preambleSource.value = keep && saved.preamble ? saved.preamble.source
      : original && (keep && saved.characterize || original !== preambleSection(GENERAL_BODY).text) ? original : CHARACTERIZATION_PREAMBLE;
    const layout = preambleLayout(keep ? saved.preamble : undefined);
    for (const [k, v] of Object.entries(layout)) f.elements['preamble_' + k].value = v;
    phrasing.value = keep ? saved.characterizationSource ?? saved.characterizationText ?? defaultCharacterization(lodge) : '';
    logoMode.value = savedLogo?.mode || 'lodge';
    for (const [k, input] of Object.entries(logoInputs)) input.value = savedLogo?.[k] ?? LOGO_DEFAULT[k];
    upload = null;
    fileInput.value = '';
    refreshLogo();
    showLodge();
    syncLodge();
  };
  lodgeSelect.addEventListener('change', () => {
    const old = lodge;
    const previous = lodge ? lodgeRecipients({ lodge: lodge.name, lodge_number: lodge.number, lodgeRec: lodge }) : null;
    const l = db.get('lodges', lodgeSelect.value);
    lodge = l && { id: l.id, name: l.name, number: l.number, orient: l.orient, provincial: l.provincial,
      email: l.email, secretary_email: l.secretary_email, logo_file: l.logo_file };
    const next = lodge ? lodgeRecipients({ lodge: lodge.name, lodge_number: lodge.number, lodgeRec: lodge }) : null;
    for (const [name, prop] of [['g_to_name', 'toName'], ['g_to_email', 'to']]) {
      const input = f.elements[name];
      if (!input.value || input.value === previous?.[prop]) input.value = next?.[prop] || '';
    }
    if (savedLogo?.mode === 'lodge') savedLogo = null;
    if (isCharacterize()) {
      if (!phrasing.value || phrasing.value === defaultCharacterization(old || {})) {
        phrasing.value = defaultCharacterization(lodge || {});
      } else if (old && lodge) {
        phrasing.value = phrasing.value.replace(`${old.name} υπ’ αρ. ${old.number}`, () => `${lodge.name} υπ’ αρ. ${lodge.number}`);
      }
    }
    showLodge();
    syncLodge();
  });
  logoMode.addEventListener('change', refreshLogo);
  fileInput.addEventListener('change', () => {
    const file = fileInput.files[0];
    upload = null;
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 5 * 1024 * 1024) {
      toast('Επιλέξτε εικόνα PNG, JPG ή WEBP έως 5 MB.');
      fileInput.value = '';
      return;
    }
    const chosen = upload = { file };
    const reader = new FileReader();
    reader.onload = async () => {
      const img = new Image();
      img.src = reader.result;
      try {
        await img.decode();
        if (upload === chosen) { chosen.url = reader.result; preview(); }
      } catch { if (upload === chosen) toast('Το αρχείο λογοτύπου δεν ανοίγει ως εικόνα.'); }
    };
    reader.readAsDataURL(file);
  });
  if ((source ? isGeneralDecree(source) : decreeProfile(decreeTemplate(key())) === 'decree-general')) loadTemplate(Boolean(source));

  const capture = () => {
    const values = Object.fromEntries([...fields.querySelectorAll('input')].map((input) => [input.dataset.decreeField, input.value.trim()]));
    const mode = logoMode.value, useLogo = affiliation || isCharacterize();
    const file = mode === 'none' ? '' : savedLogo?.mode === mode ? savedLogo.file : mode === 'lodge' ? lodge?.logo_file : '';
    return {
      key: key(), values, affiliation, lodge: affiliation || isCharacterize() ? lodge : undefined,
      logo: useLogo ? { ...position(), file, mode } : undefined,
      upload: useLogo && mode === 'upload' ? upload : null,
    };
  };

  const row = (data, no, year, date, form) => {
    const { values, affiliation, lodge, logo } = form;
    const extras = affiliation || data.action === 'characterize' ? { ...values, ...lodgeFields(lodge) } : values;
    const fill = (text, ctx) => String(text || '').replace(TOKENS, (all, name) => {
      const k = name.trim();
      return Object.hasOwn(extras, k) ? extras[k] || '……' : fillGeneral(all, ctx);
    });
    const matterSrc = String(data.g_matter || '').trim(), src = String(data.g_body || '').trim();
    const ctx = { date, no: `${no}/${year}` }, subject = fill(matterSrc, ctx);
    const text = fill(src, { ...ctx, matter: subject });
    const characterizationSource = data.action === 'characterize' ? String(data.characterization_text || '').trim() : undefined;
    const characterizationText = characterizationSource === undefined ? undefined
      : fill(characterizationSource, ctx).replace(/\n{3,}/g, '\n\n').trim();
    let bodyText = text, preamble;
    if (characterizationText !== undefined) {
      preamble = { source: String(data.preamble_text || '').trim(), ...preambleLayout({
        align: data.preamble_align, top: data.preamble_top, left: data.preamble_left, right: data.preamble_right,
      }) };
      const intro = preambleSection(text);
      const previous = saved.characterizationText ?? defaultCharacterization(saved.lodge);
      let rest = intro.rest.replace(CHARACTERIZATION_MARK, '').trim();
      if (previous && rest.startsWith(previous)) rest = rest.slice(previous.length).trimStart();
      rest = rest.replace(/^[ \t]*(?:\[b\])?ΑΠΟΦΑΣΙΖΟΜΕΝ(?:\[\/b\])?[ \t]*$/gmi, '').replace(/\n{3,}/g, '\n\n');
      bodyText = [intro.opening || 'ΗΜΕΙΣ', fill(preamble.source, { ...ctx, matter: subject }),
        'ΧΑΡΑΚΤΗΡΙΖΟΜΕΝ', characterizationText, rest].filter(Boolean).join('\n\n');
    }
    return { template_key: form.key, decree_no: no, decree_year: year, decree_date: date, matter: subject,
      subject: `ΔΙΑΤΑΓΜΑ υπ’ αριθμ. ${no}/${year} – ${subject}`, body: bodyText, body_src: src,
      rules: JSON.stringify({ action: 'general', matter_src: matterSrc, fields: values, lodge, logo, characterizationSource, characterizationText, preamble }), appointments: '[]' };
  };
  return {
    loadTemplate, row, capture, syncLodge,
    previewUrl: () => (affiliation || isCharacterize()) && logoMode.value === 'upload' ? upload?.url : '',
    async prepare(form) {
      if (form.affiliation && !form.lodge) throw new Error('Επιλέξτε Στοά από τη βάση.');
      if (form.logo?.mode !== 'upload') return null;
      if (!form.upload && !form.logo.file) throw new Error('Επιλέξτε αρχείο λογοτύπου.');
      if (!form.upload) return null;
      const { file, url } = form.upload;
      if (!url) {
        const bitmap = await createImageBitmap(file);
        bitmap.close();
      }
      const ext = file.type.split('/')[1].replace('jpeg', 'jpg');
      const path = `decrees/logos/${crypto.randomUUID()}.${ext}`;
      form.logo.file = path;
      return { path, bytes: new Uint8Array(await file.arrayBuffer()) };
    },
    onPreview(render, root) {
      preview = render;
      root.addEventListener('pointerdown', (e) => {
        const img = e.target.closest('.decree-lodge-logo');
        if (!img || e.button !== 0) return;
        e.preventDefault();
        const start = position(), rect = img.getBoundingClientRect(), mm = start.w / rect.width;
        img.setPointerCapture(e.pointerId);
        const move = (event) => {
          logoInputs.x.value = clamp(start.x + (event.clientX - e.clientX) * mm, 0, 210 - start.w).toFixed(1);
          logoInputs.y.value = clamp(start.y + (event.clientY - e.clientY) * mm, 0, 292).toFixed(1);
          const { x, y } = position();
          img.style.left = x + 'mm'; img.style.top = y + 'mm';
        };
        img.addEventListener('pointermove', move);
        img.addEventListener('lostpointercapture', () => { img.removeEventListener('pointermove', move); preview(); }, { once: true });
      });
    },
  };
}

function decreeForm(d, query = {}) {
  const m = d ? meta(d) : { action: ['appoint', 'award', 'service_award'].includes(query.action) ? query.action : { 'decree-provincial': 'award', 'decree-service': 'service_award' }[query.kind] || 'appoint', award_office: '', decree_office: '', period: `${new Date().getFullYear()} - ${new Date().getFullYear() + 1}` };
  const list = d ? apps(d) : [];
  if (m.action === 'appoint' && !m.decree_office && list.length) m.decree_office = list[0].office || '';
  const choices = decreeChoices(), available = new Set(choices.map(templateKey));
  const preferred = query.kind || keyFor(query.action === 'characterize' ? 'general' : m.action);
  const key = d ? decreeKey(d) : available.has(preferred) ? preferred : available.has('decree-general') ? 'decree-general' : templateKey(choices[0] || { id: '' });
  const tpl = decreeTemplate(key), gen = d ? isGeneralDecree(d) : decreeProfile(tpl) === 'decree-general';
  if (d && !available.has(key)) choices.unshift({ ...tpl, name: tpl.name || d.template_key, formKey: key });
  if (!choices.length) return { html: '<p>Δεν υπάρχουν ενεργά πρότυπα με τη λέξη «Διάταγμα». <a href="#/templates">Πρότυπα</a></p>' };
  const gBody = d && gen ? d.body_src || d.body : tpl.body || GENERAL_BODY;
  m.source = d;
  const guide = `<div class="card noprint dec-guide opt2"><b>✅ Βήματα:</b> <span class="on">① Σύνταξη</span> → <span class="on">② Προεπισκόπηση (δεξιά)</span> → <span class="on">③ Διορθώσεις</span> → ④ Αποθήκευση${d && d.id ? '' : ' / Έκδοση'} (αρ. Διατάγματος + Πρωτοκόλλου) → ⑤ Drive → ⑥ Πρόθεση → ⑦ Αποδοχή → ⑧ Μ. Θησαυροφύλαξ → ⑨ OK → ⑩ Τελικό στο Drive → ⑪ Αποστολή
<small class="muted">Μετά την αποθήκευση, η σελίδα του Διατάγματος δείχνει τη <b>Λίστα ελέγχου</b> με το κουμπί κάθε βήματος.</small></div>`;
  return { m, html: `${guide}<div class="dec-split"><div class="dec-formcol"><form id="df">
<div class="card dec-kind"><label for="dTemplate">Είδος Διατάγματος (Πρότυπο)</label><select id="dTemplate" name="template_key"${d?.id ? ' disabled' : ''}>
${choices.map((t) => { const k = t.formKey || templateKey(t); return `<option value="${esc(k)}"${k === key ? ' selected' : ''}>${esc(t.name)}</option>`; }).join('')}</select>
<small class="muted">${d && d.id ? 'Το είδος δεν αλλάζει σε εκδομένο Διάταγμα. ' : ''}Σελίδα (φόντο, κεφαλίδα): <a href="#/templates">Πρότυπα</a> → «🎨 Σχεδίαση σελίδας».</small>
<div class="dec-noedit"><label>Αρ. Διατάγματος</label><div class="dec-norow"><input name="decree_no" type="number" min="1" step="1" inputmode="numeric" value="${esc(d && d.id ? d.decree_no : suggestDecreeNo())}" required>
<span>/</span><input name="decree_year" type="number" min="1900" max="2999" inputmode="numeric" value="${esc(d && d.id ? d.decree_year : new Date().getFullYear())}" required></div>
<label style="margin-top:10px">Ημερομηνία Διατάγματος</label><input name="decree_date" type="date" class="dec-date-in" value="${esc(d && d.id ? d.decree_date || today() : today())}" required>
<small class="muted">${d && d.id ? 'Μπορείτε να διορθώσετε τον αριθμό.' : 'Προτείνεται ο επόμενος· μπορείτε να τον αλλάξετε.'} Το επόμενο Διάταγμα θα προταθεί αμέσως μετά τον μεγαλύτερο αριθμό.</small>
<label style="margin-top:14px">Αρ. Πρωτοκόλλου</label><div class="dec-norow"><input name="protocol_seq" type="number" min="1" step="1" inputmode="numeric" value="${esc((d && d.id && d.protocol_seq) || suggestedProtocol())}" required></div>
<small class="muted">${d && d.id && d.protocol_seq ? 'Ο αριθμός του Διατάγματος στο Βιβλίο Πρωτοκόλλου· μπορείτε να τον διορθώσετε.' : 'Προτείνεται ο επόμενος ελεύθερος του Βιβλίου Πρωτοκόλλου· γράψτε τον τελικό αριθμό.'} Ενιαία αρίθμηση Επιστολών και Διαταγμάτων: η αρίθμηση συνεχίζει από τον αριθμό που γράφετε.</small></div></div>
<div class="card"><label for="dAction">Πράξη Διατάγματος</label>
<select name="action" id="dAction">${Object.entries({ ...ACTIONS, general: 'Γενική πράξη', characterize: 'ΧΑΡΑΚΤΗΡΙΖΟΜΕΝ' }).map(([k, v]) =>
  `<option value="${k}"${k === (gen ? (storedForm(d).characterize || query.action === 'characterize' ? 'characterize' : 'general') : m.action) ? ' selected' : ''}>${v}</option>`).join('')}</select>
<label for="dSigner" style="margin-top:10px">Υπογραφές</label><select name="signer" id="dSigner"><option value="">Μέγας Γραμματεύς και Μέγας Διδάσκαλος</option><option value="${GM_SIGNER}"${d && isGmSigner(d.signer) ? ' selected' : ''}>Μόνο ο Μέγας Διδάσκαλος (επιστολόχαρτο «Ο ΜΕΓΑΣ ΔΙΔΑΣΚΑΛΟΣ»)</option></select></div>
<div class="card opt2"><div class="grid">${Object.entries(FORM_ART).map(([k, a]) =>
  `<div data-art-field="${k}"><label>Εικόνα «${a.label}»<input type="file" data-decree-art="${k}" accept="image/png,image/jpeg,image/webp"></label><button type="button" class="btn small" hidden>Αφαίρεση εικόνας «${a.label}»</button></div>`).join('')}
<label>Πλάτος «ΗΜΕΙΣ» (mm)<input name="hmeis_width" type="number" min="5" max="175" step="any" placeholder="Προεπιλογή" value="${esc(storedForm(d).hmeisWidth ?? '')}"></label>
<label>Κατακόρυφη μετατόπιση «ΗΜΕΙΣ» (mm)<input name="hmeis_offset" type="number" step="any" value="${esc(storedForm(d).hmeisOffset ?? 0)}"><small class="muted">Θετική τιμή προς τα κάτω, αρνητική προς τα πάνω.</small></label></div>
<div class="grid" style="margin-top:8px"><label>Κατακόρυφη μετατόπιση κειμένου Διατάγματος (mm)<input name="body_dy" type="number" step="0.5" value="${esc(storedForm(d).bodyDy ?? 0)}"><small class="muted">Μετακινεί όλο το κείμενο («Ο Μέγας Διδάσκαλος … Εγένετο …») μαζί με τις υπογραφές: αρνητική τιμή πάνω, θετική κάτω.</small></label>
<label>Κατακόρυφη μετατόπιση κοσμήματος αξιώματος (mm)<input name="jewel_dy" type="number" step="0.5" value="${esc(storedForm(d).jewelDy ?? JEWEL_DY)}"><small class="muted">Ανεβάζει (αρνητική τιμή) ή κατεβάζει (θετική) το κόσμημα δίπλα στο αξίωμα/τίτλο, π.χ. ώστε να στέκεται σωστά κάτω από το «ΗΜΕΙΣ».</small></label>
<label>Μέγεθος κοσμήματος (px)<input name="jewel_size" type="number" min="20" max="300" step="1" value="${esc(storedForm(d).jewelSize ?? JEWEL_SIZE)}"></label></div>
<small class="muted">Το ΗΜΕΙΣ κεντράρεται κάτω από τον τίτλο. Το ΧΑΡΑΚΤΗΡΙΖΟΜΕΝ ακολουθεί τη φράση «και Κανονισμών».</small></div>
<fieldset class="plainfs" id="generalPart"${gen ? '' : ' disabled hidden'}><div class="card"><div class="grid">
<div class="full" id="decreeLodge" hidden><label for="dLodge">Στοά από τη βάση</label><select id="dLodge" name="lodge_id"><option value="">— Επιλογή Στοάς —</option>${lodgesAll().map((l) => `<option value="${l.id}">${esc(lodgeTitle(l, 'Συμβολική Στοά'))}</option>`).join('')}</select>
<div id="dLodgeDetails" class="muted"></div><div id="dLodgeLogo" hidden>
<label for="dLogoMode">Λογότυπο Στοάς</label><select id="dLogoMode" name="logo_mode"><option value="lodge">Από τη βάση της Στοάς</option><option value="upload">Από αρχείο για το Διάταγμα</option><option value="none">Χωρίς λογότυπο</option></select>
<label id="dLogoUpload" hidden>Αρχείο λογοτύπου (PNG, JPG, WEBP)<input type="file" id="dLogoFile" accept="image/png,image/jpeg,image/webp"></label>
<div class="grid"><label>Οριζόντια θέση (mm)<input type="number" name="logo_x" min="0" max="205" step="any" value="170"></label>
<label>Κάθετη θέση (mm)<input type="number" name="logo_y" min="0" max="292" step="any" value="15"></label>
<label>Πλάτος (mm)<input type="number" name="logo_w" min="5" max="210" step="any" value="25"></label></div>
<small class="muted">Μετακινήστε το λογότυπο στην προεπισκόπηση ή ορίστε τη θέση του σε χιλιοστά.</small></div></div>
<fieldset id="dPreamble" class="full plainfs" hidden disabled>
<label for="dPreambleText">Εισαγωγικό κείμενο πριν από το «ΧΑΡΑΚΤΗΡΙΖΟΜΕΝ»</label>
<textarea id="dPreambleText" name="preamble_text" rows="7" data-rich required></textarea>
<div class="grid">
<label>Στοίχιση<select name="preamble_align">${Object.entries(PREAMBLE_ALIGN).map(([key, label]) => `<option value="${key}">${label}</option>`).join('')}</select></label>
${[['top', 'Κενό πάνω'], ['left', 'Αριστερή εσοχή'], ['right', 'Δεξιά εσοχή']].map(([key, label]) => `<label>${label} (mm)<input type="number" name="preamble_${key}" min="0" max="70" step="any" value="0"></label>`).join('')}
</div></fieldset>
<div id="dCharacterization" class="full" hidden>
<label for="dCharacterizationText">Διατύπωση κάτω από το «ΧΑΡΑΚΤΗΡΙΖΟΜΕΝ»</label>
<small class="muted">Ποια Στοά: <output id="dCharacterizationLodge"></output>. Μπορείτε επίσης να γράψετε {Στοά} και {Αρ. Στοάς} για αυτόματη συμπλήρωση.</small>
<textarea name="characterization_text" id="dCharacterizationText" rows="4" data-rich disabled></textarea>
<div class="toolbar"><button type="button" id="saveCharacterization" class="btn primary">Αποθήκευση διατάγματος</button></div></div>
<div id="decreeFields" class="full grid"></div>
<div class="full"><label>Περί</label><input name="g_matter" value="${esc(d && gen ? storedForm(d).matter_src ?? d.matter : tpl.subject || '')}" placeholder="π.χ. ιδρύσεως της Στοάς «……»"></div>
<div class="full"><label>Κείμενο Διατάγματος</label><textarea name="g_body" style="min-height:320px">${esc(gBody)}</textarea><small class="muted">Αυτόματα πεδία: ${DECREE_PLACEHOLDERS.map(([k, h]) => `{${esc(k)}} = ${esc(h)}`).join(' · ')}. Γραμμές με ΚΕΦΑΛΑΙΑ τυπώνονται έντονα.</small></div>
<div class="full"><label>🔎 Παραλήπτες από τον Κατάλογο (Στοές, Επαρχίες, μέλη)</label><input id="gPick" placeholder="Στοά, Επαρχία, όνομα…" autocomplete="off"></div>
<div><label>Προς (για το email)</label><input name="g_to_name" value="${esc(d && gen ? d.recipient_name : '')}"></div><div><label>Email παραληπτών</label><input name="g_to_email" value="${esc(d && gen ? d.recipient_email : '')}" placeholder="πολλά με κόμμα"></div>
</div></div></fieldset>
<fieldset class="plainfs" id="appointPart"${gen ? ' disabled hidden' : ''}><div class="card"><div class="grid"><div id="matterWrap"><label>Περί</label><input name="matter" value="${esc(d ? d.matter : '')}"></div></div></div>
<div class="card" id="officeCard"><label id="officeLabel">Ενεργός Μέγας Αξιωματικός</label><select name="office" id="dOffice"></select></div>
<div class="card" id="periodCard"><label>Τεκτονική Περίοδος</label><input name="period" value="${esc(m.period)}" placeholder="2026 - 2027"></div>
<div class="card" id="serviceText" hidden><h3 style="margin-top:0">Σταθερό κείμενο — Τάξις του Μεγάλου Διδασκάλου</h3><p style="text-align:center;white-space:pre-line"><b>ΗΜΕΙΣ</b>
Ο Μέγας Διδάσκαλος της Εθνικής Μεγάλης Στοάς της Ελλάδος, Σεβασμιώτατος Αδελφός ${esc(gmName())}
λαβόντες υπ’ όψιν τον Κανόνα 19 του Βιβλίου Γενικών Νόμων και Κανονισμών,
<b>ΕΥΑΡΕΣΤΟΥΜΕΘΑ ΝΑ ΑΠΟΝΕΙΜΩΜΕΝ</b> <b>την Τάξιν του Μεγάλου Διδασκάλου</b> δι’ Υπηρεσίας προς την Τεκτονικήν</p>
<p class="muted">Δεν απαιτείται αξίωμα, τίτλος ή Τεκτονική Περίοδος· εισάγονται μόνο τα στοιχεία του Αδελφού.</p></div>
<h2 id="peopleHead">Διοριζόμενοι Αδελφοί</h2><div id="people">${(list.length ? list : [{}]).map(personRow).join('')}</div></fieldset>
<div class="more-row"><button type="button" class="btn more-toggle">⚙ Περισσότερες επιλογές</button></div>
<div class="toolbar form-actions"><button type="button" class="btn" data-act="addPerson"${gen ? ' hidden' : ''}>+ Προσθήκη Αδελφού</button><button type="button" class="btn mob-only" data-act="toPrev">👁 Προεπισκόπηση</button><button class="btn primary">${d && d.id ? '💾 Αποθήκευση Διατάγματος' : 'Έκδοση Διατάγματος'}</button>
<a class="btn" href="${d && d.id ? '#/decrees/' + d.id : '#/decrees'}">Ακύρωση</a></div></form></div>
<aside class="dec-live" id="dec-live"><div class="dec-live-head">👁 Προεπισκόπηση <small class="muted">— ενημερώνεται καθώς συμπληρώνετε</small></div><div id="dprev" aria-live="polite"></div></aside></div>${infoTables()}` };
}

function mountDecreeForm(el, d, m0) {
  const f = el.querySelector('#df');
  if (!f) return;
  const sel = el.querySelector('#dOffice'), act = el.querySelector('#dAction');
  let mode = null;
  const templateSelect = f.elements.template_key;
  const kindNow = () => templateSelect.value;
  const initialKey = kindNow();
  const profileNow = () => {
    const tpl = decreeTemplate(kindNow());
    if (m0.source && kindNow() === initialKey && !tpl.id) {
      return keyFor(isGeneralDecree(m0.source) ? 'general' : m0.action, m0.decree_office);
    }
    return decreeProfile(tpl);
  };
  const sync = () => {
    const a = act.value, service = a === 'service_award', award = a === 'award';
    const k = profileNow(), mk = `${a}|${k}`;
    if (mode !== mk && !service) { sel.innerHTML = award ? awardOpts(mode === null ? m0.award_office : '') : officeOpts(mode === null ? m0.decree_office : '', k === 'decree-general' ? 'decree-appoint' : k); }
    mode = mk;
    el.querySelector('#officeCard').hidden = service;
    el.querySelector('#officeLabel').textContent = award ? 'Πρώην Μέγας Αξιωματικός' : 'Ενεργός Μέγας Αξιωματικός';
    el.querySelector('#periodCard').hidden = a !== 'appoint' || (!!sel.value && !withPeriod(sel.value));
    el.querySelector('#matterWrap').hidden = service;
    const mt = f.querySelector('[name=matter]'); // ΔΙΟΡΙΖΟΜΕΝ → «περί Διορισμού Μεγάλων Αξιωματικών»
    // «Περί» ανά πράξη: ΔΙΟΡΙΖΟΜΕΝ → «Διορισμού Μεγάλων Αξιωματικών» · ΑΠΟΝΕΜΕΙ (Πρώην) → «Απονομής Αξιώματος Πρώην Μεγάλου Αξιωματικού»
    const auto = { appoint: APPOINT_MATTER, award: AWARD_MATTER }, autoVals = Object.values(auto), want = auto[a] || '';
    if (!mt.value.trim() || (autoVals.includes(mt.value) && mt.value !== want)) { if (mt.value !== want) { mt.value = want; mt.dispatchEvent(new Event('input', { bubbles: true })); } }
    el.querySelector('#serviceText').hidden = !service;
    el.querySelectorAll('.member-honorific,.member-former-office').forEach((x) => (x.hidden = service));
    el.querySelector('#peopleHead').textContent = service ? 'Στοιχεία Αδελφού που θα λάβει την Τάξη του Μεγάλου Διδασκάλου' : award ? 'Αδελφοί προς Απονομή' : 'Διοριζόμενοι Αδελφοί';
    syncHon();
  };
  const syncHon = () => { if (act.value !== 'appoint') return; const t = (OFFICE_FORMS[sel.value] || [])[2]; if (t) el.querySelectorAll('.dec-person .hon').forEach((h) => (h.value = t)); };
  const wire = (row) => attachPicker(row.querySelector('.registry-search'), memberItems, (mm) => {
    row.querySelector('.mid').value = mm.id; row.querySelector('.fn').value = mm.first_name || ''; row.querySelector('.ln').value = mm.surname || '';
    row.querySelector('.em').value = mm.email || ''; row.querySelector('.mob').value = mm.mobile || ''; syncHon(); showHist(row);
  });
  // το ιστορικό αξιωμάτων του Αδελφού (όλα τα Διατάγματα και οι τίτλοι του) κάτω από τα στοιχεία του
  const showHist = (row) => {
    const mid = Number(row.querySelector('.mid').value) || 0, rows = mid ? historyRows(mid) : [];
    let box = row.querySelector('.dec-hist');
    if (!rows.length) { if (box) box.remove(); return; }
    if (!box) { box = document.createElement('details'); box.className = 'dec-hist'; box.open = true; row.append(box); }
    box.innerHTML = `<summary><b>📜 Ιστορικό αξιωμάτων του Αδελφού</b> <span class="muted">(${rows.length})</span></summary><table class="dec-hist-t">${rows.map((r) => `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join('')}</table>`;
  };
  el.querySelectorAll('.dec-person').forEach((row) => { wire(row); showHist(row); });
  act.addEventListener('change', () => {
    const general = ['general', 'characterize'].includes(act.value);
    const allowed = DECREE_KINDS[profileNow()].actions;
    if (!(general ? isGen() : allowed.includes(act.value)) && !d) {
      const next = keyFor(general ? 'general' : act.value);
      if ([...templateSelect.options].some((option) => option.value === next)) {
        templateSelect.value = next;
        if (general) extra.loadTemplate();
      }
    }
    syncKind();
  });
  sel.addEventListener('change', syncHon);
  sel.addEventListener('change', () => { el.querySelector('#periodCard').hidden = act.value !== 'appoint' || (!!sel.value && !withPeriod(sel.value)); });
  // Είδος Διατάγματος: Γενικό (ελεύθερο κείμενο) ή Διορισμού ΜΑΞ (πρόσωπα)
  const isGen = () => profileNow() === 'decree-general';
  // Είδος (πρότυπο) → επιτρεπτές πράξεις και αξιώματα
  const syncKind = () => {
    const g = isGen(), gp = el.querySelector('#generalPart'), ap = el.querySelector('#appointPart');
    gp.disabled = gp.hidden = !g; ap.disabled = ap.hidden = g; el.querySelector('[data-act=addPerson]').hidden = g;
    for (const option of act.options) {
      const textAction = ['general', 'characterize'].includes(option.value);
      const target = keyFor(textAction ? 'general' : option.value);
      option.disabled = d ? textAction !== g || (!g && !DECREE_KINDS[profileNow()].actions.includes(option.value))
        : textAction !== g && ![...templateSelect.options].some((t) => t.value === target);
    }
    if (g && !['general', 'characterize'].includes(act.value)) act.value = 'general';
    if (!g) { const allowed = DECREE_KINDS[profileNow()].actions; if (!allowed.includes(act.value)) act.value = allowed[0]; sync(); }
    extra.syncLodge();
    f.querySelector('[data-art-field=characterize]').hidden = act.value !== 'characterize';
  };
  // «ΠΡΩΗΝ» → πράξη «ΑΠΟΝΕΜΕΙ» με όλα τα πρώην αξιώματα (ο διορισμός Επαρχιακού/Περιφερειακού Μ.Δ. επιλέγεται από την «Πράξη»)
  const extra = mountTemplateFields(f, m0.source, kindNow);
  templateSelect.addEventListener('change', () => {
    if (profileNow() === 'decree-provincial') act.value = 'award';
    syncKind();
    if (isGen()) extra.loadTemplate();
  });
  syncKind();
  attachPicker(el.querySelector('#gPick'), contactItems, (c) => {
    if (c.email) f.g_to_email.value = [...new Set([...splitEmails(f.g_to_email.value), c.email])].join(', ');
    if (c.name) f.g_to_name.value = [f.g_to_name.value, c.name].filter(Boolean).join(' · ');
  });
  bind(el, {
    toPrev() { const a = el.querySelector('#dec-live'); if (a) a.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
    addPerson() { const z = document.createElement('div'); z.innerHTML = personRow(); const r = z.firstElementChild; el.querySelector('#people').appendChild(r); wire(r); sync(); },
    rmPerson(_, b) { b.closest('.dec-person').remove(); },
  });
  // Ζωντανή προεπισκόπηση: το Διάταγμα όπως θα εκδοθεί, με «……» όπου λείπει κάτι
  const DOTS = '……';
  const draft = () => {
    const data = Object.fromEntries(new FormData(f)), action = data.action, service = action === 'service_award';
    if (isGen()) {
      const date = data.decree_date || today(), year = Number(data.decree_year) || new Date().getFullYear();
      const no = Number(data.decree_no) || suggestDecreeNo();
      return { ...extra.row(data, no, year, date, extra.capture()), protocol_seq: Number(data.protocol_seq) || 0 };
    }
    const office = service ? '' : data.office || '', period = String(data.period || '').trim() || DOTS;
    const matter = service ? SERVICE_MATTER : String(data.matter || '').trim() || DOTS;
    const people = [...el.querySelectorAll('.dec-person')].map((r) => {
      const q = (c) => String((r.querySelector(c) || {}).value || '').trim();
      return { first_name: proper(q('.fn')) || DOTS, last_name: proper(q('.ln')) || DOTS, decree_first_name: proper(q('.dfn')), decree_last_name: proper(q('.dln')),
        honorific: q('.hon'), office: action === 'appoint' ? office || DOTS : '', rule: action === 'appoint' ? (DEC_MAP[office] || {}).rule || '' : '19' };
    });
    const date = data.decree_date || (d ? d.decree_date : today()), year = Number(data.decree_year) || (d ? d.decree_year : new Date().getFullYear());
    const no = Number(data.decree_no) || (d ? d.decree_no : suggestDecreeNo());
    const { body } = decreeBody(matter, people.length ? people : [{ first_name: DOTS, last_name: DOTS }], date, action, action === 'award' ? office || DOTS : '', period, { id: d && d.id ? d.id : null, no, year });
    return { template_key: kindNow(), decree_no: no, decree_year: year, decree_date: date, protocol_seq: Number(data.protocol_seq) || 0, body, rules: JSON.stringify({ action }) };
  };
  // αλλαγή ημερομηνίας → το έτος του αριθμού ακολουθεί (αλλάζει και χωριστά)
  const dIn = f.querySelector('[name=decree_date]'), yIn = f.querySelector('[name=decree_year]');
  if (dIn && yIn) dIn.addEventListener('change', () => { const y = String(dIn.value).slice(0, 4); if (/^\d{4}$/.test(y)) yIn.value = y; });
  const pv = el.querySelector('#dprev');
  // κόσμημα αξιώματος: κατακόρυφη μετατόπιση / μέγεθος του συγκεκριμένου Διατάγματος
  const num = (x) => (Number.isFinite(x?.valueAsNumber) ? x.valueAsNumber : undefined); // 0 είναι έγκυρη τιμή
  const jewelAdj = () => ({ jewelDy: num(f.elements.jewel_dy), jewelSize: num(f.elements.jewel_size), bodyDy: f.elements.body_dy?.valueAsNumber || undefined });
  let tmr;
  const preview = () => {
    clearTimeout(tmr);
    tmr = setTimeout(() => {
      try {
        const doc = draft();
        doc.signer = f.elements.signer && f.elements.signer.value === GM_SIGNER ? GM_SIGNER : '';
        doc.rules = JSON.stringify({ ...storedForm(doc), artwork: artwork.saved(), characterize: act.value === 'characterize', hmeisWidth: f.elements.hmeis_width.valueAsNumber || undefined, hmeisOffset: f.elements.hmeis_offset.valueAsNumber || undefined, ...jewelAdj() });
        pv.innerHTML = decreePaper(doc, { urls: { lodgeLogo: extra.previewUrl(), formArtwork: artwork.previews() } });
        resolveFileImages(pv).catch(console.warn);
      } catch (e) { console.warn(e); }
    }, 120);
  };
  const artwork = mountDecreeArtwork(f, m0.source, preview);
  const saveArtwork = (tx, row, art) => {
    row.signer = f.elements.signer && f.elements.signer.value === GM_SIGNER ? GM_SIGNER : ''; // Υπογραφές: '' = ΜΓ + ΜΔ · grandmaster = μόνο ΜΔ
    row.rules = JSON.stringify({ ...storedForm(row), artwork: art.artwork, characterize: art.characterize, hmeisWidth: art.hmeisWidth, hmeisOffset: art.hmeisOffset, ...jewelAdj() });
    for (const file of art.files) tx.putFile(file.path, file.bytes);
  };
  f.addEventListener('input', preview); f.addEventListener('change', preview);
  el.addEventListener('click', (e) => { if (e.target.closest('[data-act], .picker-list button')) setTimeout(preview, 50); });
  extra.onPreview(preview, pv);
  preview();
  f.querySelector('#saveCharacterization').addEventListener('click', () => f.requestSubmit());
  onSubmit(f, async (data) => {
    const template = kindNow();
    if (isGen()) {
      const emails = splitEmails(data.g_to_email), bad = emails.filter((e) => !EMAIL_RE.test(e));
      const form = extra.capture();
      const { matter, body_src: src, body } = extra.row(data, data.decree_no, data.decree_year, data.decree_date || today(), form);
      if (!matter) throw new Error('Συμπληρώστε το «Περί».');
      if (!src) throw new Error('Συμπληρώστε το κείμενο του Διατάγματος.');
      if (bad.length) throw new Error('Μη έγκυρο email: ' + bad.join(', '));
      const art = await artwork.prepare(body, data.action === 'characterize', data.hmeis_width, data.hmeis_offset);
      const upload = await extra.prepare(form);
      const proto = askFormProtocol(data, d);
      if (proto === null) return;
      const id = await db.save(d ? `Διάταγμα ${decreeNo(d)}: ενημέρωση` : `Νέο Γενικό Διάταγμα: ${matter}`, (tx) => {
        const date = formDecreeDate(data, d), { no, year } = formDecreeNo(tx, data, d);
        const row = extra.row(data, no, year, date, form);
        if (upload) tx.putFile(upload.path, upload.bytes);
        saveArtwork(tx, row, art);
        row.recipient_name = String(data.g_to_name || '').trim();
        row.recipient_email = emails.join(', ');
        const r = d ? tx.update('decree_documents', d.id, row) : tx.insert('decree_documents', { ...row, status: 'draft' });
        setProtocol(tx, 'decree_documents', r.id, proto);
        tx.remove('member_degrees_offices', (o) => o.decree_id === r.id);
        return r.id;
      });
      flash(d || data.action === 'characterize' ? 'Το Διάταγμα αποθηκεύτηκε.' : 'Το Γενικό Διάταγμα εκδόθηκε.'); go(`/decrees/${id}`); return;
    }
    const action = data.action, service = action === 'service_award';
    const matter = service ? SERVICE_MATTER : String(data.matter || '').trim();
    const office = service ? '' : data.office, period = String(data.period || '').trim();
    if (!service && !matter) throw new Error('Συμπληρώστε το «Περί».');
    if (action === 'award' && !AWARD_MAP[office]) throw new Error('Επιλέξτε Πρώην Αξίωμα.');
    if (action === 'appoint' && !DEC_MAP[office]) throw new Error('Επιλέξτε ενεργό Αξίωμα.');
    if (action === 'appoint' && withPeriod(office) && !period) throw new Error('Συμπληρώστε την Τεκτονική Περίοδο.');
    const people = [...el.querySelectorAll('.dec-person')].map((r) => {
      const q = (c) => String(r.querySelector(c).value || '').trim();
      const fn = proper(q('.fn')), ln = proper(q('.ln')), em = q('.em'), mo = q('.mob');
      let hon = q('.hon');
      if (!fn || !ln || !em || !mo) throw new Error('Ελέγξτε όνομα, επώνυμο, email και κινητό κάθε Αδελφού.');
      if (!service && !hon) throw new Error('Επιλέξτε τίτλο Αδελφού.');
      if (action === 'appoint' && DEC_MAP[office].hon_short) hon = DEC_MAP[office].hon_short;
      return { member_id: Number(q('.mid')) || null, registry_no: (db.get('member_registry', Number(q('.mid'))) || {}).registry_no ?? '', first_name: fn, last_name: ln, full_name: `${fn} ${ln}`, decree_first_name: proper(q('.dfn')), decree_last_name: proper(q('.dln')),
        honorific: service ? '' : hon, former_office: service ? '' : q('.former'), email: em, mobile: mo, office: action === 'appoint' ? office : '', rule: action === 'appoint' ? DEC_MAP[office].rule : '19' };
    });
    if (!people.length) throw new Error('Συμπληρώστε τουλάχιστον έναν Αδελφό.');
    const sample = decreeBody(matter, people, data.decree_date || today(), action, action === 'award' ? office : '', period, { id: d && d.id ? d.id : null, no: data.decree_no, year: data.decree_year });
    const art = await artwork.prepare(sample.body, false, data.hmeis_width, data.hmeis_offset);
    const proto = askFormProtocol(data, d);
    if (proto === null) return;
    // Διάταγμα → Επετηρίδα → Μητρώο: ερώτηση πριν από την αυτόματη ενημέρωση, με ό,τι θα αλλάξει
    const plan = planDecreeSync({ action, office, award_office: office, decree_no: Number(data.decree_no), decree_year: Number(data.decree_year) }, people, db, d ? d.id : null);
    const doSync = planChanges(plan).length ? confirmDo(`Με ${d ? 'την αποθήκευση' : 'την έκδοση'} του Διατάγματος θα ενημερωθούν αυτόματα η ΕΠΕΤΗΡΙΔΑ και ο Τίτλος στο ΜΗΤΡΩΟ:\n\n${planText(plan)}\n\nOK = ενημέρωση τώρα · Άκυρο = χωρίς ενημέρωση (γίνεται και αργότερα από τη σελίδα του Διατάγματος)`) : false;
    let synced = [];
    const id = await db.save(d ? `Διάταγμα ${decreeNo(d)}: ενημέρωση` : `Νέο Διάταγμα: ${matter}`, (tx) => {
      if (d && doSync) revertDecreeSync(tx, tx.get('decree_documents', d.id) || d); // οι προηγούμενες αλλαγές του ίδιου Διατάγματος, πριν από τις νέες
      const date = formDecreeDate(data, d), { no, year } = formDecreeNo(tx, data, d);
      const { body, rules } = decreeBody(matter, people, date, action, action === 'award' ? office : '', period, { id: d && d.id ? d.id : null, no: data.decree_no, year: data.decree_year });
      const row = { template_key: template, decree_no: no, decree_year: year, decree_date: date, subject: `ΔΙΑΤΑΓΜΑ υπ’ αριθμ. ${no}/${year} – ${matter}`, body, matter,
        rules: JSON.stringify({ rules, action, award_office: action === 'award' ? office : '', decree_office: action === 'appoint' ? office : '', period: action === 'appoint' ? period : '' }),
        appointments: JSON.stringify(people), recipient_name: people.map((a) => a.full_name).join(', '), recipient_email: [...new Set(people.map((a) => a.email.toLowerCase()))].join(', ') };
      saveArtwork(tx, row, art);
      let r;
      if (d) r = tx.update('decree_documents', d.id, row);
      else r = tx.insert('decree_documents', { ...row, status: 'draft' });
      setProtocol(tx, 'decree_documents', r.id, proto); // κάθε Διάταγμα παίρνει αριθμό πρωτοκόλλου (Βιβλίο Πρωτοκόλλου)
      if (service) tx.remove('member_degrees_offices', (o) => o.decree_id === r.id); else syncOffices(tx, r);
      if (doSync) synced = applyDecreeSync(tx, tx.get('decree_documents', r.id));
      return r.id;
    });
    if (synced.length) flash(`${d ? 'Το Διάταγμα αποθηκεύτηκε' : 'Το Διάταγμα εκδόθηκε'}. ✓ Ενημερώθηκαν Επετηρίδα και Μητρώο για: ${synced.map((c) => c.name).join(', ')} — δείτε «Επετηρίδα & Μητρώο» στη σελίδα του Διατάγματος.`);
    // Μετά την έκδοση ανοίγει αυτόματα η Πρόθεση Διορισμού – Απονομής (Ρυθμίσεις → «Μετά την έκδοση … Πρόθεση»: ναι / όχι)
    // Μετά την αποθήκευση: η σελίδα του Διατάγματος με τη «Λίστα ελέγχου» (επόμενα βήματα: Έτοιμο → Drive → Πρόθεση → …)
    flash(d ? 'Το Διάταγμα αποθηκεύτηκε — συνεχίστε με τη Λίστα ελέγχου.' : 'Το Διάταγμα εκδόθηκε — συνεχίστε με τη Λίστα ελέγχου (④ Έτοιμο → ⑤ Drive → ⑥ Πρόθεση).'); go(`/decrees/${id}`);
  });
}

// Ο αριθμός πρωτοκόλλου του πεδίου της φόρμας: null = ακύρωση, 0 = ο επόμενος ελεύθερος, αλλιώς ο αριθμός που γράφτηκε
const askFormProtocol = (data, d) => formProtocol(data.protocol_seq, { table: 'decree_documents', id: d && d.id }, (d && d.id && Number(d.protocol_seq)) || 0);
// Προσθήκη αριθμού πρωτοκόλλου σε Διάταγμα που δεν έχει (π.χ. παλαιά Διατάγματα) — η κατάσταση δεν αλλάζει
async function addDecreeProtocol(d) {
  const manual = askProtocol({ table: 'decree_documents', id: d.id }, 0, `Αριθμός πρωτοκόλλου για το Διάταγμα ${decreeNo(d)}.`);
  if (manual === null) return false;
  let n = 0;
  await db.save(`Διάταγμα ${decreeNo(d)}: αρ. πρωτοκόλλου`, (tx) => { n = setProtocol(tx, 'decree_documents', d.id, manual).protocol_seq; });
  flash(`Το Διάταγμα ${decreeNo(d)} πήρε αριθμό πρωτοκόλλου ${n}.`);
  return true;
}

// «Επί τιμή ΜΔ» (μηδενική χρέωση) για όλους τους Αδελφούς του Διατάγματος — ίδιο πεδίο με τη σελίδα «Πρόθεση» και την «Ενημέρωση Πρόθεσης»
function freeBox(d) {
  const n = apps(d).length, t = intentTrack(d), f = apps(d).filter((_, i) => (t[i] || {}).free).length;
  return `<label class="chk free-box" title="Επί τιμή από τον Μέγα Διδάσκαλο: μηδενική χρέωση (0€) στην Πρόθεση"><input type="checkbox" data-free="${d.id}"${f && f === n ? ' checked' : ''}> 0€ επί τιμή ΜΔ${f && f < n ? ` (${f}/${n})` : ''}</label>`;
}
// Αποστολή email του Διατάγματος: ημερομηνία στο πεδίο sent_at (από «📤 Αποστολή τώρα» ή «✓ Σημείωση ως σταλμένο»)
async function markDecreeSent(d) {
  if (decreeStage(db.get('decree_documents', d.id) || d) !== 'final') throw new Error('Το Διάταγμα δεν είναι ακόμη ΤΕΛΙΚΟ (εκκρεμεί αποδοχή ή εξόφληση) — δεν σημειώνεται ως σταλμένο.'); await db.save(`Διάταγμα ${decreeNo(d)}: στάλθηκε με email`, (tx) => { tx.update('decree_documents', d.id, { sent_at: today() }); }); }
// Κατάσταση email στο Αρχείο / στη σελίδα: πριν από το ΤΕΛΙΚΟ το Διάταγμα δεν στέλνεται — φαίνεται η πορεία της Πρόθεσης
export function sentBadge(d) {
  const stage = decreeStage(d);
  if (stage !== 'final') {
    const rows = intentRows(d), sent = rows.filter((r) => r.sent_at).length;
    return `<span class="vwarn">${STAGE_BAND[stage]}</span><br><small>${sent ? `📨 Πρόθεση στάλθηκε (${sent}/${rows.length}) ${esc(fmtDate(sortBy(rows.filter((r) => r.sent_at), 'sent_at').pop().sent_at))}` : '📨 Η Πρόθεση δεν έχει σταλεί'} · το Διάταγμα στέλνεται όταν γίνει ΤΕΛΙΚΟ</small>`;
  }
  return sentBadgeFinal(d);
}
const sentBadgeFinal = (d) => (d.sent_at ? `<span class="vok">✓ Στάλθηκε email ${esc(fmtDate(d.sent_at))}</span>` : '<span class="vwarn">✉ Δεν έχει σταλεί email</span>');
// 📨 Αποστολή του ειδικού email της Πρόθεσης (διορισμός / απονομή / ΤΜΔ) από τη σελίδα του Διατάγματος, με Κοιν. τις Ρυθμίσεις «intent_cc»
function intentPanel(d) {
  if (isGeneralDecree(d) || !apps(d).length) return '';
  const cc = [db.setting('intent_cc'), db.setting('gm_email')].filter(Boolean).join(', '), stage = decreeStage(d), rows = intentRows(d);
  const step = (n, label, done, cur) => `<li class="${done ? 'done' : cur ? 'cur' : ''}"><b>${done ? '✓' : n}</b> ${label}</li>`;
  const sent = rows.every((r, i) => (apps(d)[i] || {}).email ? !!r.sent_at : true) && rows.some((r) => r.sent_at);
  const who = rows.map((r, i) => {
    const a = apps(d)[i], x = intentLetter(d, a, i);
    const st = r.due > 0 ? (r.paid >= r.due ? `<span class="vok">✓ εξοφλήθηκε ${r.paid}€${r.paid_at ? ' · ' + esc(fmtDate(r.paid_at)) : ''}</span>` : `<span class="vwarn">οφείλει ${r.due - r.paid}€</span>`) : r.free ? '<span class="vok">επί τιμή ΜΔ (0€)</span>' : '';
    const ans = r.answer === 'yes' ? '<span class="vok">✓ αποδέχθηκε</span>' : r.answer === 'no' ? '<span class="vwarn">✗ αρνήθηκε</span>' : '<span class="muted">αναμένεται απάντηση</span>';
    return `<li><b>${esc(x.recipient)}</b> — ${ans} · ${st}${r.sent_at ? ` · <small class="muted">Πρόθεση στάλθηκε ${esc(fmtDate(r.sent_at))}</small>` : ''}<br>
${intentMail(d, a, i).to.length ? `<a class="btn small primary" href="#/decrees/${d.id}/intent?p=${i}">📤 Αποστολή Πρόθεσης με PDF</a>` : '<span class="vwarn">χωρίς email</span>'}
${r.answer !== 'yes' ? ` <button type="button" class="btn small" data-act="intentYes" data-i="${i}">✓ Αποδέχθηκε</button>` : ''}${r.due > 0 && r.paid < r.due ? ` <button type="button" class="btn small primary" data-act="intentPaid" data-i="${i}" data-due="${r.due}" title="Επιβεβαίωση από τον Μεγάλο Θησαυροφύλακα ότι κατατέθηκε το ποσό">💶 Εξοφλήθηκε ${r.due}€ (επιβεβαίωση Μ. Θησαυροφύλακα)</button>` : ''}</li>`;
  }).join('');
  return `<section class="card noprint intent-panel" id="dec-intent-panel"><h3>📨 Πορεία Διατάγματος — ${stage === 'final' ? '<span class="vok">✓ ΤΕΛΙΚΟ — έτοιμο για εκτύπωση και αποστολή</span>' : `<span class="vwarn">${STAGE_BAND[stage]}</span>`}</h3>
<ol class="dec-steps">${step(1, 'Έκδοση', true)}${step(2, 'Πρόθεση (email)', sent, !sent)}${step(3, 'Αποδοχή', stage !== 'accept', sent && stage === 'accept')}${step(4, 'Εξόφληση — επιβεβαίωση Μ. Θησαυροφύλακα', stage === 'final', stage === 'pay')}${step(5, 'Τελικό Διάταγμα: εκτύπωση / αποστολή', stage === 'final', stage === 'final')}</ol>
<ul class="intent-mails">${who}</ul><p class="muted">Κοιν. email Πρόθεσης: ${cc ? esc(cc) : '<span class="vwarn">δεν έχει οριστεί — Ρυθμίσεις → «📨 Πρόθεση Διορισμού – Απονομής» (π.χ. email Μεγάλου Θησαυροφύλακα)</span>'}. Η κόκκινη ταινία μένει μέχρι να επιβεβαιωθεί η εξόφληση για όλους· τότε το Διάταγμα γίνεται <b>τελικό</b>.</p>
<div class="toolbar"><a class="btn" href="#/decrees/${d.id}/intent">📨 Πρόθεση: PDF / είδος / καταγραφή</a><a class="btn" href="#/intents">📋 ΕΝΗΜΕΡΩΣΗ ΠΡΟΘΕΣΗΣ ΔΙΟΡΙΣΜΩΝ (όλα τα Διατάγματα)</a></div></section>`;
}
// ── Λίστα ελέγχου Διατάγματος: όλη η πορεία σε μία λογική σειρά, με το κουμπί κάθε βήματος ─────────────────────────
// 1 Σύνταξη → 2 Προεπισκόπηση → 3 Διορθώσεις → 4 Αποθήκευση (αρ. Διατάγματος + Πρωτοκόλλου) → 5 Drive (Εξερχόμενα) → 6 Πρόθεση →
// 7 Αποδοχή → 8 Μ. Θησαυροφύλαξ (έλεγχος πληρωμής) → 9 «OK» αποδοχής & εξόφλησης (φεύγει η κόκκινη ταινία) → 10 Τελική αποθήκευση στο Drive → 11 Αποστολή
export const treasurerEmail = () => splitEmails(db.setting('treasurer_email')).filter((e) => EMAIL_RE.test(e))[0] || splitEmails(db.setting('intent_cc')).filter((e) => EMAIL_RE.test(e))[0] || '';
export function treasurerMail(d) {
  const rows = intentRows(d), bank = [db.setting('intent_bank'), db.setting('intent_iban') ? 'IBAN ' + db.setting('intent_iban') : '', db.setting('intent_beneficiary')].filter(Boolean).join(' · ');
  const lines = rows.map((r, i) => `${i + 1}. ${[r.honorific, r.name].filter(Boolean).join(' ')} — ${r.office}: ${r.free ? 'επί τιμή ΜΔ (0€)' : `${r.due}€${r.paid ? ` · έχει καταγραφεί κατάθεση ${r.paid}€` : ''}`}${r.answer === 'yes' ? ' · αποδέχθηκε' : ''}`);
  return { to: treasurerEmail(), subject: `Έλεγχος κατάθεσης τελών — ΔΙΑΤΑΓΜΑ ${decreeNo(d)}${d.protocol_no ? ` (Αρ. Πρωτ. ${d.protocol_no})` : ''}`,
    body: [`Σεβαστέ Αδελφέ Μεγάλε Θησαυροφύλαξ,`, '', `Παρακαλούμε να ελέγξετε και να μας επιβεβαιώσετε την κατάθεση των τελών για το ΔΙΑΤΑΓΜΑ υπ’ αριθμ. ${decreeNo(d)} (${d.matter}):`, '',
      ...lines, '', bank ? `Λογαριασμός κατάθεσης: ${bank}` : '', '', 'Με την επιβεβαίωσή σας το Διάταγμα οριστικοποιείται.', '', 'Με αδελφικούς χαιρετισμούς,', 'Μεγάλη Γραμματεία ΕΜΣτΕ'].filter((x, i, a) => x !== '' || a[i - 1] !== '').join('\n') };
}
export function decreeSteps(d) {
  const gen = isGeneralDecree(d) || !apps(d).length, stage = decreeStage(d), rows = intentRows(d), fname = fileName(d);
  const ready = d.status === 'ready' && !!d.protocol_seq, inDrive = !!(d.drive_pdf && d.drive_title === fname);
  const withMail = rows.filter((r) => r.email), sent = withMail.length ? withMail.every((r) => r.sent_at) : rows.some((r) => r.sent_at);
  const accepted = rows.length > 0 && rows.every((r) => r.answer === 'yes' || (r.due > 0 && r.paid >= r.due));
  const steps = [
    { k: 'write', t: 'Σύνταξη Διατάγματος', done: true, help: 'Περί, Αδελφοί, αξίωμα / τίτλος, ημερομηνία.', act: `<a class="btn small" href="#/decrees/${d.id}/edit">✎ Άνοιγμα φόρμας</a>` },
    { k: 'preview', t: 'Προεπισκόπηση', done: ready, help: 'Το έντυπο όπως θα τυπωθεί — ελέγξτε ονόματα, αξιώματα, ημερομηνία.', act: '<button type="button" class="btn small" data-act="scrollTo" data-to="dec-preview">👁 Προβολή εντύπου</button>' },
    { k: 'fix', t: 'Διορθώσεις', done: ready, help: 'Αν κάτι χρειάζεται αλλαγή: Επεξεργασία → αποθήκευση (ο αριθμός μένει ίδιος).', act: `<a class="btn small" href="#/decrees/${d.id}/edit">✎ Επεξεργασία</a>` },
    { k: 'save', t: `Αποθήκευση — Αρ. Διατάγματος ${esc(decreeNo(d))} · Αρ. Πρωτ. ${esc(d.protocol_no || '—')}`, done: ready, help: '«Έτοιμο»: κλειδώνει τον αριθμό Διατάγματος και δίνει τον σωστό αριθμό πρωτοκόλλου.',
      act: ready ? '' : '<button type="button" class="btn small primary" data-act="ready">✅ Έτοιμο — αριθμός πρωτοκόλλου</button>' },
    { k: 'drive', t: 'Αποθήκευση στο Drive (Εξερχόμενα)', done: inDrive, help: `Όνομα αρχείου: «${esc(fname)}».`, act: !ready ? '' : driveReady() ? `<button type="button" class="btn small${inDrive ? '' : ' primary'}" data-act="driveStep">☁ ${inDrive ? 'Νέα αποθήκευση' : 'Αποθήκευση'} στο Drive</button>` : '<a class="btn small" href="#/settings">☁ Ρύθμιση Google Drive</a>' },
  ];
  if (!gen) steps.push(
    { k: 'intent', t: 'Αποστολή Πρόθεσης', done: sent, help: `${rows.filter((r) => r.sent_at).length}/${rows.length} Αδελφοί — email με PDF της Πρόθεσης.`, act: `<a class="btn small${sent ? '' : ' primary'}" href="#/decrees/${d.id}/intent${rows.length === 1 ? '?p=0' : ''}">📤 Πρόθεση</a>` },
    { k: 'accept', t: 'Αποδοχή', done: accepted, help: `${rows.filter((r) => r.answer === 'yes').length}/${rows.length} αποδέχθηκαν — καταγράφεται στην «📨 Πορεία» παρακάτω (✓ Αποδέχθηκε).`, act: '<button type="button" class="btn small" data-act="scrollTo" data-to="dec-intent-panel">✓ Καταγραφή αποδοχής</button>' },
    { k: 'treasurer', t: 'Προς Μέγα Θησαυροφύλακα — έλεγχος πληρωμής', done: !!d.treasurer_sent_at || stage === 'final', help: d.treasurer_sent_at ? `Στάλθηκε ${esc(fmtDate(d.treasurer_sent_at))} στο ${esc(treasurerEmail())}.` : treasurerEmail() ? `Email με τα ποσά κάθε Αδελφού στο ${esc(treasurerEmail())}.` : 'Ορίστε το email του Μεγάλου Θησαυροφύλακα στις Ρυθμίσεις.',
      act: treasurerEmail() ? `<button type="button" class="btn small${d.treasurer_sent_at ? '' : ' primary'}" data-act="treasurer">💶 Email στον Μ. Θησαυροφύλακα</button>` : '<a class="btn small" href="#/settings">⚙ Ρυθμίσεις</a>' },
    { k: 'ok', t: 'OK — Αποδοχή & Εξόφληση (φεύγει η κόκκινη ταινία)', done: stage === 'final', help: stage === 'final' ? 'Το Διάταγμα είναι ΤΕΛΙΚΟ.' : `Τώρα: ${STAGE_BAND[stage]}. Με το «OK» καταγράφονται αποδοχή και εξόφληση για όλους.`,
      act: stage === 'final' ? '' : '<button type="button" class="btn small primary" data-act="finalOk">✅ OK αποδοχή & εξόφληση</button>' },
    { k: 'final', t: 'Τελική αποθήκευση στο Drive (χωρίς ταινία)', done: stage === 'final' && inDrive && !!d.drive_final_at, help: 'Νέο PDF του τελικού Διατάγματος στα Εξερχόμενα, με το ίδιο όνομα αρχείου.',
      act: stage !== 'final' ? '' : driveReady() ? `<button type="button" class="btn small${d.drive_final_at ? '' : ' primary'}" data-act="driveStep">☁ Τελική αποθήκευση στο Drive</button>` : '<a class="btn small" href="#/settings">☁ Ρύθμιση Google Drive</a>' });
  steps.push({ k: 'send', t: 'Αποστολή του Διατάγματος (email)', done: !!d.sent_at, help: d.sent_at ? `Στάλθηκε ${esc(fmtDate(d.sent_at))}.` : stage === 'final' ? 'Email με το PDF στους Αδελφούς και στην Κοιν. Διαταγμάτων.' : 'Ενεργοποιείται όταν το Διάταγμα γίνει ΤΕΛΙΚΟ.',
    act: stage === 'final' && !d.sent_at ? '<button type="button" class="btn small primary" data-act="scrollTo" data-to="dec-send">✉ Αποστολή</button>' : '' });
  return steps;
}
function stepsCard(d) {
  const steps = decreeSteps(d), cur = steps.findIndex((x) => !x.done), done = steps.filter((x) => x.done).length;
  return `<section class="card noprint dec-check"><h3>✅ Λίστα ελέγχου Διατάγματος ${esc(decreeNo(d))} <small class="muted">— ${done}/${steps.length} βήματα${cur >= 0 ? ` · επόμενο: <b>${cur + 1}. ${steps[cur].t}</b>` : ' · ✓ ολοκληρώθηκε'}</small></h3>
<ol class="dec-check-list">${steps.map((x, i) => `<li class="${x.done ? 'done' : i === cur ? 'cur' : 'todo'}" data-step="${x.k}"><span class="n">${x.done ? '✓' : i + 1}</span><div class="b"><b>${x.t}</b><small>${x.help}</small></div><div class="a">${x.act}</div></li>`).join('')}</ol></section>`;
}
function viewDecree({ params }) {
  const d = db.get('decree_documents', params.id);
  if (!d) return '<h1>Δεν βρέθηκε το Διάταγμα</h1>';
  const to = isGeneralDecree(d) ? splitEmails(d.recipient_email) : apps(d).map((a) => a.email).filter(Boolean);
  const wa = 'https://wa.me/?text=' + encodeURIComponent(`Παρακαλώ να ελέγξετε το email σας και στα spam.\n\nΔΙΑΤΑΓΜΑ υπ’ αριθμ. ${decreeNo(d)}\n${d.matter}`);
  return {
    title: d.subject,
    html: `${stepsCard(d)}${intentPanel(d)}<section class="card send-panel noprint" id="dec-send"><h3>${esc(decreeTemplate(decreeKey(d)).name || d.template_key)} — Αποστολή & Αποθήκευση</h3>${senderBanner('official')}
${decreeStage(d) !== 'final' ? `<p class="noprint decree-sent">${sentBadge(d)}</p><div class="card warn">🔒 Η αποστολή του Διατάγματος με email ενεργοποιείται όταν γίνει <b>ΤΕΛΙΚΟ</b> (αποδοχή και εξόφληση — βλ. «📨 Πορεία Διατάγματος» παραπάνω). Τώρα στέλνεται μόνο η <a href="#/decrees/${d.id}/intent">Πρόθεση</a>.</div>` : `<p class="noprint decree-sent">${sentBadgeFinal(d)}${d.sent_at ? ' <button class="btn small" data-act="unsent">↺ Αναίρεση «Στάλθηκε»</button>' : ' <button class="btn small" data-act="markSent" title="Για email που στάλθηκε εκτός εφαρμογής (π.χ. «Άνοιγμα στο Gmail»)">✓ Σημείωση ως σταλμένο</button>'}</p><div class="mailsheet"></div>`}
<div class="toolbar"><button class="btn primary" data-act="pdf">⬇ PDF / Εκτύπωση</button>
<a class="btn" target="_blank" rel="noopener" href="${wa}">WhatsApp μήνυμα</a>${d.status === 'ready' ? '' : '<button class="btn primary" data-act="ready">✅ Έτοιμο: απόδοση αρ. πρωτοκόλλου</button>'}</div>
<p class="send-help">Αρ. Πρωτ.: <b>${esc(d.protocol_no || 'δεν έχει δοθεί')}</b>${d.protocol_seq ? ' <button class="btn small" data-act="protocol">✏ Αλλαγή αρ. πρωτοκόλλου</button>' : ' <button class="btn small" data-act="addproto">➕ Αρ. πρωτοκόλλου</button>'} · Κοινοποίηση: ${esc(db.setting('decree_cc'))} (αλλαγή στις Ρυθμίσεις).</p>${driveBox(d, fileName(d))}
<div class="toolbar"><button class="btn" data-act="word">⬇ Word</button></div></section>
<div class="toolbar noprint">${!isGeneralDecree(d) && apps(d).length ? `<a class="btn" href="#/decrees/${d.id}/intent">📨 Πρόθεση Διορισμού – Απονομής</a>` : ''}${!isGeneralDecree(d) && apps(d).length === 1 ? `<a class="btn" href="#/decrees/${d.id}/dress">👔 Ενδυμασία</a>` : ''}<a class="btn" href="#/decrees/${d.id}/edit">Επεξεργασία Διατάγματος</a><a class="btn" href="#/decrees/new?copy_from=${d.id}">Νέο πάνω σε αυτό</a><a class="btn" href="#/decrees">Αρχείο Διαταγμάτων</a>
<button class="btn danger" data-act="del">Διαγραφή</button></div>${syncCard(d)}<div class="print-area" id="dec-preview">${decreePaper(d)}</div>`,
    mount(el) {
      // Αποστολή email με το PDF του Διατάγματος: μετά την αποστολή σημειώνεται «✓ Στάλθηκε» (φαίνεται και στο Αρχείο Διαταγμάτων)
      if (el.querySelector('.send-panel .mailsheet')) mailSheet(el, { kind: 'official', pdfName: fileName(d), onSent: () => markDecreeSent(d),
        getMsg: () => ({ to: to.join(', '), cc: db.setting('decree_cc'), bcc: '', subject: d.subject, body: d.body }),
        getPdf: async () => ({ blob: await (await import('../core/pdf.js')).paperPdf(el.querySelector('.print-area .paper'), { title: fileName(d) }), name: fileName(d) + '.pdf' }) });
      bind(el, {
        async intentYes(_, b) { await db.save(`Διάταγμα ${decreeNo(d)}: αποδοχή`, (tx) => setTrack(tx, d, Number(b.dataset.i), { answer: 'yes' })); flash('Καταγράφηκε η αποδοχή.'); go(`/decrees/${d.id}`); },
        async intentPaid(_, b) {
          if (!confirm(`Επιβεβαιώνετε ότι ο Μέγας Θησαυροφύλαξ βεβαίωσε την κατάθεση ${b.dataset.due}€;`)) return;
          await db.save(`Διάταγμα ${decreeNo(d)}: εξόφληση`, (tx) => setTrack(tx, d, Number(b.dataset.i), { answer: 'yes', paid: Number(b.dataset.due), paid_at: today() }));
          flash(decreeStage(db.get('decree_documents', d.id)) === 'final' ? '✓ Εξοφλήθηκε — το Διάταγμα είναι πλέον ΤΕΛΙΚΟ.' : 'Καταγράφηκε η εξόφληση.'); go(`/decrees/${d.id}`);
        },
        async markSent() { await markDecreeSent(d); flash('Το Διάταγμα σημειώθηκε ως σταλμένο με email.'); go(`/decrees/${d.id}`); },
        async unsent() { await db.save(`Διάταγμα ${decreeNo(d)}: αναίρεση «στάλθηκε»`, (tx) => { tx.update('decree_documents', d.id, { sent_at: '' }); }); flash('Αναιρέθηκε η σημείωση «Στάλθηκε».'); go(`/decrees/${d.id}`); },
        pdf: () => printPaper(fileName(d)),
        async word() { download(fileName(d) + '.docx', await decreeDocxBlob(d)); },
        async drive() {
          const fin = decreeStage(db.get('decree_documents', d.id) || d) === 'final';
          const { pdf } = await saveDocToDrive('decree_documents', d.id, fileName(d), null, el.querySelector('.print-area .paper'));
          // το ίδιο PDF και στο Αρχείο Διαταγμάτων (σελίδα «Επετηρίδα και Διατάγματα», βιβλίο PDF) — δεν εμποδίζει την αποθήκευση στο Drive αν αποτύχει
          try { await archiveDecreePdf(db.get('decree_documents', d.id) || d, pdf, fileName(d)); } catch (e) { console.warn(e); toast('Το PDF αποθηκεύτηκε στο Drive αλλά όχι στο Αρχείο Διαταγμάτων: ' + (e.message || e), 'error'); }
          if (fin) await db.save(`Διάταγμα ${decreeNo(d)}: τελικό στο Drive`, (tx) => tx.update('decree_documents', d.id, { drive_final_at: new Date().toISOString() }));
          flash(fin ? 'Το τελικό Διάταγμα αποθηκεύτηκε στο Drive (Εξερχόμενα).' : 'Αποθηκεύτηκε στο Drive (Εξερχόμενα).'); go(`/decrees/${d.id}`);
        },
        driveStep() { return this.drive(); },
        scrollTo(ds) { const p = el.querySelector('#' + ds.to); if (p) p.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
        async treasurer() {
          const m = treasurerMail(d);
          window.open(gmailUrl({ to: m.to, subject: m.subject, body: m.body, kind: 'official' }), '_blank', 'noopener');
          await db.save(`Διάταγμα ${decreeNo(d)}: προς Μ. Θησαυροφύλακα`, (tx) => tx.update('decree_documents', d.id, { treasurer_sent_at: today() }));
          flash(`Άνοιξε το email προς τον Μέγα Θησαυροφύλακα (${m.to}) — πατήστε «Αποστολή» στο Gmail.`); go(`/decrees/${d.id}`);
        },
        async finalOk() {
          const rows = intentRows(d), open = rows.filter((r) => r.answer !== 'yes' || (r.due > 0 && r.paid < r.due));
          if (!confirmDo(`Διάταγμα ${decreeNo(d)} — OK αποδοχή & εξόφληση:\n\n${(open.length ? open : rows).map((r) => `• ${r.name}: αποδέχθηκε${r.due > 0 ? ` · εξόφλησε ${r.due}€` : r.free ? ' · επί τιμή ΜΔ' : ''}`).join('\n')}\n\nΜε το OK φεύγει η κόκκινη ταινία και το Διάταγμα γίνεται ΤΕΛΙΚΟ.`)) return;
          await db.save(`Διάταγμα ${decreeNo(d)}: OK αποδοχή & εξόφληση — ΤΕΛΙΚΟ`, (tx) => {
            rows.forEach((r) => setTrack(tx, d, r.i, { answer: 'yes', ...(r.due > 0 && r.paid < r.due ? { paid: r.due, paid_at: today() } : {}) }));
            tx.update('decree_documents', d.id, { final_at: today() });
          });
          flash('✓ Το Διάταγμα είναι ΤΕΛΙΚΟ — η κόκκινη ταινία έφυγε. Επόμενο βήμα: «☁ Τελική αποθήκευση στο Drive».'); go(`/decrees/${d.id}`);
        },
        async sync() {
          const plan = planDecreeSync(d, apps(d), db, d.id);
          if (!planChanges(plan).length) { toast('Η Επετηρίδα και το Μητρώο είναι ήδη ενημερωμένα για αυτό το Διάταγμα.'); return; }
          if (!confirmDo(`Ενημέρωση ΕΠΕΤΗΡΙΔΑΣ και ΜΗΤΡΩΟΥ από το Διάταγμα ${decreeNo(d)}:\n\n${planText(plan)}\n\nΣυνέχεια;`)) return;
          let done = [];
          await db.save(`Διάταγμα ${decreeNo(d)}: ενημέρωση Επετηρίδας`, (tx) => { revertDecreeSync(tx, tx.get('decree_documents', d.id) || d); done = applyDecreeSync(tx, tx.get('decree_documents', d.id)); });
          flash(done.length ? `✓ Ενημερώθηκαν Επετηρίδα και Μητρώο για: ${done.map((c) => c.name).join(', ')}.` : 'Δεν χρειάστηκε αλλαγή — η Επετηρίδα ήταν ήδη ενημερωμένη.'); go(`/decrees/${d.id}`);
        },
        async unsync() {
          if (!confirmDo(`Αναίρεση των αλλαγών που έκανε το Διάταγμα ${decreeNo(d)} στην Επετηρίδα (μόνο όσες δεν άλλαξαν στο μεταξύ);`)) return;
          let n = 0;
          await db.save(`Διάταγμα ${decreeNo(d)}: αναίρεση ενημέρωσης Επετηρίδας`, (tx) => { n = revertDecreeSync(tx, tx.get('decree_documents', d.id) || d); });
          flash(`Αναιρέθηκαν ${n} αλλαγές στην Επετηρίδα.`); go(`/decrees/${d.id}`);
        },
        async ready() {
          const manual = d.protocol_seq ? 0 : askProtocol({ table: 'decree_documents', id: d.id });
          if (manual === null) return;
          await db.save(`Διάταγμα ${decreeNo(d)}: έτοιμο`, (tx) => { const p = d.protocol_seq ? null : nextProtocol(tx, 'Διάταγμα', '', manual); tx.update('decree_documents', d.id, { status: 'ready', ...(p ? { protocol_seq: p.seq, protocol_year: p.year, protocol_no: p.no } : {}) }); });
          flash(d.protocol_seq ? 'Το Διάταγμα είναι έτοιμο.' : 'Το Διάταγμα είναι έτοιμο και πήρε αριθμό πρωτοκόλλου.'); go(`/decrees/${d.id}`);
        },
        async protocol() {
          const n = askProtocol({ table: 'decree_documents', id: d.id }, Number(d.protocol_seq));
          if (!n) return;
          await db.save(`Διάταγμα ${decreeNo(d)}: αρ. πρωτοκόλλου ${n}`, (tx) => { claimProtocol(tx, n); tx.update('decree_documents', d.id, { protocol_seq: n, protocol_no: String(n) }); });
          flash(`Ο αριθμός πρωτοκόλλου άλλαξε σε ${n}.`); go(`/decrees/${d.id}`);
        },
        async addproto() { if (await addDecreeProtocol(d)) go(`/decrees/${d.id}`); },
        async del() { if (await deleteDecree(d)) go('/decrees'); },
      });
    },
  };
}

// ---------------------------------------------------------------- Σχεδίαση σελίδας προτύπου Διατάγματος
// Εικόνα κεφαλίδας και εικόνα φόντου: ανέβασμα, θέση και διαστάσεις (mm) πάνω στο Α4 — με σύρσιμο ή με αριθμούς.
const A4 = { w: 210, h: 297 };
const LAYER_LABEL = { header: 'Κεφαλίδα (εικόνα στην κορυφή)', bg: 'Φόντο (εικόνα πίσω από το κείμενο)' };
export const APPOINT_MATTER = 'Διορισμού Μεγάλων Αξιωματικών'; // «Περί» όταν η πράξη είναι ΔΙΟΡΙΖΟΜΕΝ
export const AWARD_MATTER = 'Απονομής Αξιώματος Πρώην Μεγάλου Αξιωματικού'; // «Περί» όταν η πράξη είναι ΑΠΟΝΕΜΕΙ (Πρώην)
function sampleDecree(key) {
  const date = today(), year = new Date().getFullYear(), no = Math.max(db.all('decree_documents').reduce((x, y) => Math.max(x, Number(y.decree_no) || 0), 0) + 1, Number(db.setting('decree_first_no')) || 513);
  if (decreeProfile(decreeTemplate(key)) === 'decree-general') return { template_key: key, decree_no: no, decree_year: year, decree_date: date, rules: '{"action":"general"}', body: fillGeneral(decreeTemplate(key).body || GENERAL_BODY, { matter: 'ιδρύσεως της Στοάς «Δείγμα»', date, no: `${no}/${year}` }) };
  const office = key === 'decree-provincial' ? PROVINCIAL_OFFICES[0] : 'Μέγας Γραμματεύς', action = key === 'decree-service' ? 'service_award' : 'appoint';
  const { body } = decreeBody(action === 'appoint' ? APPOINT_MATTER : SERVICE_MATTER, [{ first_name: 'Ιωάννης', last_name: 'Παπαδόπουλος', office, honorific: (OFFICE_FORMS[office] || [])[2] || 'Πσεβ. Αδ.', rule: (DEC_MAP[office] || {}).rule || '' }], date, action, '', `${year} - ${year + 1}`);
  return { template_key: key, decree_no: no, decree_year: year, decree_date: date, rules: JSON.stringify({ action, decree_office: office }), body };
}
function designPage({ params }) {
  const t = db.get('letter_templates', params.id);
  if (!t || (t.kind !== 'decree' && !hasDecreeTitle(t))) return '<h1>Δεν βρέθηκε πρότυπο Διατάγματος</h1>';
  const num = (k, f, label, step = 0.5) => `<label>${label}<input type="number" step="${step}" data-k="${k}" data-f="${f}"></label>`;
  const card = (k) => `<div class="card dz-layer" data-layer="${k}"><h3 style="margin-top:0">${esc(LAYER_LABEL[k])}</h3>
<label class="dz-file">🖼 Ανέβασμα εικόνας (PNG, JPG, WEBP)<input type="file" accept="image/png,image/jpeg,image/webp" data-up="${k}"></label>
<div class="dz-has" data-has="${k}"><div class="dz-nums">${num(k, 'x', 'Θέση X (mm)')}${num(k, 'y', 'Θέση Y (mm)')}${num(k, 'w', 'Πλάτος (mm)')}${num(k, 'h', 'Ύψος (mm)')}</div>
<label class="chk"><input type="checkbox" data-lock="${k}" checked> Διατήρηση αναλογιών</label>
${k === 'bg' ? '<label>Διαφάνεια<input type="range" min="0.05" max="1" step="0.05" data-k="bg" data-f="opacity"></label>' : ''}
<div class="toolbar"><button type="button" class="btn small" data-preset="${k}:full">${k === 'bg' ? 'Όλη η σελίδα' : 'Όλο το πλάτος'}</button><button type="button" class="btn small" data-preset="${k}:center">Κέντρο οριζόντια</button>
<button type="button" class="btn small danger" data-preset="${k}:remove">Αφαίρεση εικόνας</button></div></div>
<small class="muted" data-none="${k}">${k === 'header' ? 'Χωρίς εικόνα: χρησιμοποιείται η κανονική κεφαλίδα (θυρεός και τίτλοι).' : 'Χωρίς φόντο.'}</small></div>`;
  const headCard = `<div class="card dz-layer" data-layer="head"><h3 style="margin-top:0">Κεφαλίδα κειμένων (builder)</h3>
<label class="chk"><input type="checkbox" id="hdOn"> Προσαρμοσμένη κεφαλίδα — έμβλημα και γραμμές κειμένου</label>
<div id="hdBox"><div class="dz-nums"><label class="chk"><input type="checkbox" id="hdEmb"> Έμβλημα</label><label>Πλάτος εμβλήματος (mm)<input type="number" step="1" id="hdEmbW"></label></div>
<div id="hdLines"></div><div class="toolbar"><button type="button" class="btn small" data-hd="add">+ Γραμμή</button><button type="button" class="btn small" data-hd="reset">↺ Επαναφορά από τις Ρυθμίσεις</button></div></div>
<small class="muted">Ισχύει όταν δεν υπάρχει εικόνα κεφαλίδας. Χωρίς προσαρμογή: η κανονική κεφαλίδα (Ρυθμίσεις).</small></div>`;
  const officeCard = `<div class="card dz-layer" data-layer="office"><h3 style="margin-top:0">Εικόνα αξιώματος (δίπλα στο αξίωμα του διορισμού)</h3>
<label class="dz-file">🖼 Ανέβασμα εικόνας (JPEG, PNG)<input type="file" accept="image/jpeg,image/png,image/webp" data-up="office"></label>
<div class="dz-has" data-has="office"><div class="dz-nums"><label>Μέγεθος (px, τετράγωνο)<input type="number" step="1" data-o="size"></label><label>Θέση X (mm από αριστερά)<input type="number" step="0.5" data-o="x"></label><label>Κάθετη μετατόπιση (mm, + κάτω)<input type="number" step="0.5" data-o="dy"></label></div>
<small class="muted">Στην προεπισκόπηση: σύρετε την εικόνα (πλαίσιο «Αξίωμα») για μετακίνηση και τη γωνία ◢ για μέγεθος.</small>
<div class="toolbar"><button type="button" class="btn small" data-opreset="default">90×90 · κέντρο-δεξιά</button><button type="button" class="btn small danger" data-preset="office:remove">Αφαίρεση εικόνας</button></div></div>
<small class="muted" data-none="office">Χωρίς εικόνα (στην Τάξη του Μεγάλου Διδασκάλου μπαίνει αυτόματα το κόσμημά της). Μπαίνει στο ύψος της γραμμής του αξιώματος, στο δεξί μισό της σελίδας, χωρίς να ακουμπά το κείμενο.</small></div>`;
  const diorCard = `<div class="card dz-layer" data-layer="dior"><h3 style="margin-top:0">ΔΙΟΡΙΖΟΜΕΝ (εικόνα της πράξης)</h3>
<label class="dz-file">🖼 Άλλη εικόνα για το ΔΙΟΡΙΖΟΜΕΝ (PNG, JPEG)<input type="file" accept="image/png,image/jpeg,image/webp" data-up="dior"></label>
<div class="dz-nums"><label>Πλάτος (mm)<input type="number" step="0.5" data-a="w"></label><label>Ύψος (mm)<input type="number" step="0.5" data-a="h"></label>
<label>Κάθετη μετατόπιση (mm, + κάτω)<input type="number" step="0.5" data-a="dy"></label></div>
<div><label class="chk"><input type="checkbox" id="dLock" checked> Διατήρηση αναλογιών</label></div>
<div class="toolbar"><button type="button" class="btn small" data-apreset="default">↺ Προεπιλεγμένο μέγεθος</button><button type="button" class="btn small" data-apreset="orig" id="dOrig">Αρχική εικόνα</button></div>
<small class="muted">Πάντα στο κέντρο της σελίδας. Στην προεπισκόπηση: σύρετε πάνω-κάτω (πλαίσιο «ΔΙΟΡΙΖΟΜΕΝ») και τη γωνία ◢ για μέγεθος.</small></div>`;
  return {
    title: 'Σχεδίαση σελίδας',
    html: `<p><a href="#/templates">← Πρότυπα</a></p><h1>🎨 Σχεδίαση σελίδας — ${esc(t.name)}</h1>
<p class="muted">Ανεβάστε εικόνα κεφαλίδας και φόντου και τοποθετήστε τες στη σελίδα Α4 (210 × 297 mm): σύρετε την εικόνα για να τη μετακινήσετε και τη γωνία ◢ για να αλλάξετε μέγεθος — ή γράψτε τις τιμές σε mm. Ισχύει για κάθε Διάταγμα αυτού του είδους (οθόνη, εκτύπωση, PDF).</p>
<div class="dz-split"><div class="dz-controls">${card('header')}${headCard}${diorCard}${officeCard}${card('bg')}
<div class="toolbar"><button class="btn primary" data-act="saveLayout">💾 Αποθήκευση σχεδίασης</button><a class="btn" href="#/templates">Ακύρωση</a></div></div>
<div class="dz-page"><div class="dz-wrap" id="dzp"></div></div></div>`,
    mount(el) {
      const L = JSON.parse(JSON.stringify(layoutOf(t))), urls = {}, pending = {}, ratio = {};
      const sample = sampleDecree(templateKey(t));
      const box = el.querySelector('#dzp');
      const r1 = (v) => Math.round(v * 10) / 10;
      const syncInputs = () => {
        for (const k of ['header', 'bg']) {
          const has = !!(L[k] && (L[k].file || urls[k]));
          el.querySelector(`[data-has=${k}]`).hidden = !has; el.querySelector(`[data-none=${k}]`).hidden = has;
          if (has) for (const i of el.querySelectorAll(`[data-k=${k}]`)) if (document.activeElement !== i) i.value = L[k][i.dataset.f] ?? (i.dataset.f === 'opacity' ? 1 : 0);
        }
        const ho = !!(L.office && (L.office.file || urls.office));
        el.querySelector('[data-has=office]').hidden = !ho; el.querySelector('[data-none=office]').hidden = ho;
        if (ho) for (const i of el.querySelectorAll('[data-o]')) if (document.activeElement !== i) i.value = L.office[i.dataset.o] ?? OFFICE_DEFAULT[i.dataset.o];
        const dv = diorOf(L);
        for (const i of el.querySelectorAll('[data-a]')) if (document.activeElement !== i) i.value = dv[i.dataset.a];
        el.querySelector('#dOrig').style.display = dv.file || urls.dior ? '' : 'none';
        const on = headOn(L.head);
        el.querySelector('#hdOn').checked = on; el.querySelector('#hdBox').hidden = !on;
        if (on) { el.querySelector('#hdEmb').checked = L.head.emblem !== false; if (document.activeElement !== el.querySelector('#hdEmbW')) el.querySelector('#hdEmbW').value = L.head.emblem_w ?? 34; }
      };
      // γραμμές της κεφαλίδας (ξαναχτίζονται μόνο σε προσθήκη/αφαίρεση/μετακίνηση, ώστε να μη χάνεται η εστίαση)
      const COLORS = { navy: 'Μπλε', gold: 'Χρυσό', black: 'Μαύρο' };
      const drawLines = () => {
        const box2 = el.querySelector('#hdLines');
        box2.innerHTML = headOn(L.head) ? L.head.lines.map((l, i) => `<div class="hd-line" data-i="${i}"><input data-f="text" value="${esc(l.text || '')}" placeholder="Κείμενο γραμμής ${i + 1}">
<div class="hd-opts"><label>pt<input type="number" step="0.5" data-f="size" value="${esc(l.size ?? 11)}"></label><label class="chk"><input type="checkbox" data-f="bold"${l.bold ? ' checked' : ''}><b>B</b></label>
<label class="chk"><input type="checkbox" data-f="italic"${l.italic ? ' checked' : ''}><i>I</i></label><select data-f="color">${Object.entries(COLORS).map(([v, n]) => `<option value="${v}"${(l.color || 'navy') === v ? ' selected' : ''}>${n}</option>`).join('')}</select>
<button type="button" class="btn small" data-hd="up" title="Πάνω">↑</button><button type="button" class="btn small" data-hd="down" title="Κάτω">↓</button><button type="button" class="btn small danger" data-hd="del" title="Αφαίρεση">✕</button></div></div>`).join('') : '';
      };
      const place = (k) => { // ενημέρωση εικόνας + πλαισίου χωρίς νέα απόδοση
        const p = box.querySelector('.paper'); if (!p) return;
        for (const n of p.querySelectorAll(`[data-layer=${k}]`)) Object.assign(n.style, { left: L[k].x + 'mm', top: L[k].y + 'mm', width: L[k].w + 'mm', height: L[k].h + 'mm' });
        if (k === 'header') { const top = layoutTop(L, urls); if (top != null) p.style.setProperty('--pt', top + 'mm'); }
      };
      // εικόνα αξιώματος: ενημέρωση εικόνων και πλαισίου χωρίς νέα απόδοση (το πλαίσιο πάνω στην 1η εικόνα)
      const placeOffice = () => {
        const p = box.querySelector('.paper'), o = L.office; if (!p || !o) return;
        const px = Math.min(300, Math.max(20, +o.size || OFFICE_DEFAULT.size));
        p.querySelectorAll('.dec-office-img').forEach((i) => { i.style.cssText = officeStyle(px, +o.x || OFFICE_DEFAULT.x, +o.dy || 0, +i.dataset.w || 1); });
        const i = p.querySelector('.dec-office-img'), h = p.querySelector('.dz-office'); if (!i || !h) return;
        const pr = p.getBoundingClientRect(), ir = i.getBoundingClientRect(), mm = A4.w / pr.width;
        Object.assign(h.style, { left: (ir.left - pr.left) * mm + 'mm', top: (ir.top - pr.top) * mm + 'mm', width: ir.width * mm + 'mm', height: ir.height * mm + 'mm' });
      };
      // ΔΙΟΡΙΖΟΜΕΝ: ενημέρωση εικόνας και πλαισίου χωρίς νέα απόδοση
      const placeDior = () => {
        const p = box.querySelector('.paper'); if (!p) return;
        const a = p.querySelector('.act-art.diorizomen'), h = p.querySelector('.dz-dior'); if (!a) return;
        a.style.cssText = diorStyle(diorOf(L));
        if (!h) return;
        const pr = p.getBoundingClientRect(), ar = a.getBoundingClientRect(), mm = A4.w / pr.width;
        Object.assign(h.style, { left: (ar.left - pr.left) * mm + 'mm', top: (ar.top - pr.top) * mm + 'mm', width: ar.width * mm + 'mm', height: ar.height * mm + 'mm' });
      };
      const render = () => {
        box.innerHTML = decreePaper(sample, { layout: L, urls });
        const p = box.querySelector('.paper');
        for (const k of ['bg', 'header']) {
          if (!(L[k] && (L[k].file || urls[k]))) continue;
          const h = document.createElement('div');
          h.className = `dz-box dz-${k}`; h.dataset.layer = k; h.title = 'Σύρετε για μετακίνηση · γωνία για μέγεθος';
          h.innerHTML = `<span class="dz-tag">${k === 'bg' ? 'Φόντο' : 'Κεφαλίδα'}</span><span class="dz-h" data-resize="${k}">◢</span>`;
          p.appendChild(h); place(k);
        }
        if (p.querySelector('.act-art.diorizomen')) {
          const h = document.createElement('div');
          h.className = 'dz-box dz-dior'; h.dataset.layer = 'dior'; h.title = 'Σύρετε πάνω-κάτω · γωνία για μέγεθος';
          h.innerHTML = '<span class="dz-tag">ΔΙΟΡΙΖΟΜΕΝ</span><span class="dz-h" data-resize="dior">◢</span>';
          p.appendChild(h); placeDior();
        }
        if (p.querySelector('.dec-office-img')) {
          const h = document.createElement('div');
          h.className = 'dz-box dz-office'; h.dataset.layer = 'office'; h.title = 'Σύρετε για μετακίνηση · γωνία για μέγεθος';
          h.innerHTML = '<span class="dz-tag">Αξίωμα</span><span class="dz-h" data-resize="office">◢</span>';
          p.appendChild(h); placeOffice();
        }
        // τα πλαίσια ακολουθούν τη διάταξη (γραμματοσειρές, εικόνες που φορτώνουν αργότερα)
        if (ro) ro.disconnect();
        ro = new ResizeObserver(() => { placeDior(); placeOffice(); });
        ro.observe(p.querySelector('.decbody'));
        syncInputs();
      };
      let ro = null;
      // σύρσιμο / αλλαγή μεγέθους (px → mm με βάση το πλάτος της σελίδας στην οθόνη)
      box.addEventListener('pointerdown', (e) => {
        const b = e.target.closest('.dz-box'); if (!b) return;
        e.preventDefault();
        const k = b.dataset.layer, resize = !!e.target.closest('[data-resize]'), p = box.querySelector('.paper');
        if (k === 'dior') L.dior = diorOf(L);
        if (k === 'office' && !L.office) L.office = { ...OFFICE_DEFAULT, size: (JEWELS.find((j) => p.querySelector(`img[src="${j.src}"]`)) || OFFICE_DEFAULT).size }; // κόσμημα της εφαρμογής: θέση/μέγεθος στο πρότυπο
        const mm = A4.w / p.getBoundingClientRect().width, start = { ...L[k] }, x0 = e.clientX, y0 = e.clientY;
        b.setPointerCapture(e.pointerId);
        const move = (ev) => {
          const dx = (ev.clientX - x0) * mm, dy = (ev.clientY - y0) * mm;
          if (k === 'dior') { // πάντα στο κέντρο: μόνο κάθετη μετατόπιση· η γωνία αλλάζει πλάτος (και ύψος)
            if (resize) {
              const w = Math.max(5, r1(start.w + 2 * dx)); // κεντραρισμένο: η γωνία απλώνει και προς τις δύο πλευρές
              L.dior.w = w; L.dior.h = el.querySelector('#dLock').checked ? r1(w * (ratio.dior || DIOR_RATIO)) : Math.max(3, r1(start.h + dy));
            } else L.dior.dy = r1((+start.dy || 0) + dy);
            placeDior(); syncInputs(); return;
          }
          if (k === 'office') { // μέγεθος σε px (1 mm = 96/25.4 px), θέση X και κάθετη μετατόπιση σε mm
            if (resize) L.office.size = Math.max(20, Math.min(300, Math.round((+start.size || OFFICE_DEFAULT.size) + dx * 96 / 25.4)));
            else { L.office.x = r1((+start.x || OFFICE_DEFAULT.x) + dx); L.office.dy = r1((+start.dy || 0) + dy); }
            placeOffice(); syncInputs(); return;
          }
          if (resize) {
            const w = Math.max(5, r1(start.w + dx));
            L[k].w = w; L[k].h = el.querySelector(`[data-lock=${k}]`).checked && ratio[k] ? r1(w * ratio[k]) : Math.max(5, r1(start.h + dy));
          } else { L[k].x = r1(start.x + dx); L[k].y = r1(start.y + dy); }
          place(k); syncInputs();
        };
        const up = () => { b.removeEventListener('pointermove', move); b.removeEventListener('pointerup', up); render(); };
        b.addEventListener('pointermove', move); b.addEventListener('pointerup', up);
      });
      const headInput = (e) => {
        const t = e.target;
        if (t.id === 'hdOn') { L.head = t.checked ? (L.head && L.head.lines ? { ...L.head, on: true } : defaultHead()) : { ...(L.head || {}), on: false }; drawLines(); render(); return true; }
        if (!headOn(L.head)) return false;
        if (t.id === 'hdEmb') { L.head.emblem = t.checked; render(); return true; }
        if (t.id === 'hdEmbW') { L.head.emblem_w = Number(t.value) || 34; render(); return true; }
        const row = t.closest('.hd-line'); if (!row || !t.dataset.f) return false;
        const l = L.head.lines[Number(row.dataset.i)], f = t.dataset.f;
        l[f] = t.type === 'checkbox' ? t.checked : f === 'size' ? Number(t.value) || 11 : t.value;
        render(); return true;
      };
      el.addEventListener('input', (e) => {
        if (headInput(e)) return;
        if (e.target.dataset.a) {
          const v = Number(e.target.value); if (!Number.isFinite(v)) return;
          const f = e.target.dataset.a, lock = el.querySelector('#dLock').checked, rt = ratio.dior || DIOR_RATIO;
          L.dior = diorOf(L); L.dior[f] = v;
          if (lock && f === 'w') L.dior.h = r1(v * rt); if (lock && f === 'h') L.dior.w = r1(v / rt);
          placeDior(); syncInputs(); return;
        }
        if (e.target.dataset.o && L.office) { const v = Number(e.target.value); if (Number.isFinite(v)) { L.office[e.target.dataset.o] = v; placeOffice(); } return; }
        const i = e.target; if (!i.dataset.k || !L[i.dataset.k]) return;
        const k = i.dataset.k, f = i.dataset.f, v = Number(i.value);
        if (!Number.isFinite(v)) return;
        L[k][f] = v;
        if (el.querySelector(`[data-lock=${k}]`).checked && ratio[k]) { if (f === 'w') L[k].h = r1(v * ratio[k]); if (f === 'h') L[k].w = r1(v / ratio[k]); }
        if (f === 'opacity') render(); else { place(k); syncInputs(); }
      });
      el.addEventListener('change', async (e) => {
        if (e.target.type === 'checkbox' || e.target.tagName === 'SELECT') { if (headInput(e)) return; }
        const k = e.target.dataset.up; if (!k || !e.target.files[0]) return;
        const file = e.target.files[0], ext = (file.name.split('.').pop() || 'png').toLowerCase().replace('jpeg', 'jpg');
        if (file.size > 6 * 1024 * 1024) { e.target.value = ''; toast('Η εικόνα είναι μεγαλύτερη από 6 MB.', 'error'); return; }
        const bytes = new Uint8Array(await file.arrayBuffer()), url = URL.createObjectURL(file);
        const img = new Image(); img.src = url; await img.decode().catch(() => {});
        ratio[k] = img.naturalWidth ? img.naturalHeight / img.naturalWidth : 0;
        pending[k] = { bytes, ext: ['png', 'jpg', 'webp'].includes(ext) ? ext : 'png' }; urls[k] = url;
        const old = L[k] || {};
        if (k === 'bg') L.bg = { file: old.file || '', x: 0, y: 0, w: A4.w, h: A4.h, opacity: old.opacity ?? 0.25 };
        else if (k === 'dior') { const o = diorOf(L); L.dior = { ...o, file: o.file || '', h: r1(o.w * (ratio.dior || DIOR_RATIO)) }; }
        else if (k === 'office') L.office = { file: old.file || '', size: old.size || OFFICE_DEFAULT.size, x: old.x || OFFICE_DEFAULT.x };
        else { const w = 180; L.header = { file: old.file || '', x: 15, y: 8, w, h: r1(ratio.header ? w * ratio.header : 40) }; }
        if (k === 'bg') el.querySelector('[data-lock=bg]').checked = false;
        e.target.value = '';
        render();
      });
      el.addEventListener('click', (e) => {
        const h = e.target.closest('[data-hd]');
        if (h) {
          const act = h.dataset.hd, row = h.closest('.hd-line'), i = row ? Number(row.dataset.i) : -1;
          if (act === 'reset') L.head = defaultHead();
          else if (headOn(L.head)) {
            const xs = L.head.lines;
            if (act === 'add') xs.push({ text: '', size: 11, color: 'navy' });
            if (act === 'del') xs.splice(i, 1);
            if (act === 'up' && i > 0) [xs[i - 1], xs[i]] = [xs[i], xs[i - 1]];
            if (act === 'down' && i < xs.length - 1) [xs[i + 1], xs[i]] = [xs[i], xs[i + 1]];
          }
          drawLines(); render(); return;
        }
        const ap = e.target.closest('[data-apreset]');
        if (ap) {
          const o = diorOf(L);
          if (ap.dataset.apreset === 'orig') { L.dior = { ...o, file: '' }; delete urls.dior; delete pending.dior; ratio.dior = DIOR_RATIO; o.file = ''; }
          L.dior = { ...diorOf(L), w: DIOR_DEFAULT.w, h: r1(DIOR_DEFAULT.w * (ratio.dior || DIOR_RATIO)), dy: 0 };
          render(); return;
        }
        if (e.target.closest('[data-opreset]') && L.office) { Object.assign(L.office, OFFICE_DEFAULT); render(); return; }
        const b = e.target.closest('[data-preset]'); if (!b) return;
        const [k, what] = b.dataset.preset.split(':');
        if (what === 'remove') { L[k] = null; delete urls[k]; delete pending[k]; }
        if (what === 'full') { if (k === 'bg') Object.assign(L.bg, { x: 0, y: 0, w: A4.w, h: A4.h }); else Object.assign(L.header, { x: 0, y: 0, w: A4.w, h: r1(ratio.header ? A4.w * ratio.header : L.header.h) }); }
        if (what === 'center') L[k].x = r1((A4.w - L[k].w) / 2);
        render();
      });
      // λόγος διαστάσεων για ήδη αποθηκευμένες εικόνες
      for (const k of ['header', 'bg']) if (L[k] && L[k].file && L[k].w) ratio[k] = L[k].h / L[k].w;
      ratio.dior = L.dior && L.dior.w && L.dior.h ? L.dior.h / L.dior.w : DIOR_RATIO;
      drawLines();
      bind(el, {
        async saveLayout() {
          await db.save(`Πρότυπο «${t.name}»: σχεδίαση σελίδας`, (tx) => {
            const out = JSON.parse(JSON.stringify(L));
            for (const [k, f] of Object.entries(pending)) {
              const path = `templates/${t.key || 'tpl' + t.id}-${k}-${Date.now()}.${f.ext}`;
              tx.putFile(path, f.bytes); out[k].file = path;
            }
            for (const k of ['header', 'bg', 'office']) if (out[k] && !out[k].file) out[k] = null;
            tx.update('letter_templates', t.id, { layout: out });
          });
          flash('Η σχεδίαση σελίδας αποθηκεύτηκε.'); go(`/templates/${t.id}/design`);
        },
      });
      render();
    },
  };
}

// Κάρτα «Επετηρίδα & Μητρώο» στη σελίδα του Διατάγματος: τι ενημερώθηκε (υπενθύμιση) ή τι εκκρεμεί, με ενέργεια
function syncCard(d) {
  if (isGeneralDecree(d)) return '';
  const s = syncInfo(d), pend = planChanges(planDecreeSync(d, apps(d), db, d.id));
  const list = (t) => `<pre class="sync-list">${esc(t)}</pre>`;
  if (s) return `<section class="card sync-card ok noprint"><h3>✓ Επετηρίδα & Μητρώο ενημερώθηκαν από αυτό το Διάταγμα</h3><p class="muted">${esc(fmtDate(String(s.at).slice(0, 10)))} · Ο Τίτλος των μελών στο Μητρώο ακολουθεί την Επετηρίδα.</p>${list(s.text || '')}
${pend.length ? `<p class="vwarn">⚠ Από τότε κάτι άλλαξε — χρειάζεται νέα ενημέρωση:</p>${list(planText(pend))}` : ''}
<div class="toolbar"><a class="btn" href="#/epeteirida/pinakas">📜 Άνοιγμα Επετηρίδας</a>${pend.length ? '<button class="btn primary" data-act="sync">🔄 Νέα ενημέρωση</button>' : ''}<button class="btn small" data-act="unsync">↶ Αναίρεση</button></div></section>`;
  return `<section class="card sync-card ${pend.length ? 'warn' : ''} noprint"><h3>${pend.length ? '⚠ Η Επετηρίδα και το Μητρώο ΔΕΝ έχουν ενημερωθεί από αυτό το Διάταγμα' : 'Επετηρίδα & Μητρώο'}</h3>
${pend.length ? `${list(planText(pend))}<div class="toolbar"><button class="btn primary" data-act="sync">🔄 Ενημέρωση Επετηρίδας & Μητρώου</button></div>` : '<p class="muted">Η Επετηρίδα είναι ήδη σύμφωνη με αυτό το Διάταγμα.</p>'}</section>`;
}
// Διατάγματα (διορισμού/απονομής/ΤΜΔ) που δεν έχουν περάσει ακόμη στην Επετηρίδα — για υπενθύμιση
export const pendingDecreeSync = (year = new Date().getFullYear()) => db.all('decree_documents')
  .filter((d) => !isGeneralDecree(d) && !syncInfo(d) && Number(d.decree_year) >= year - 1 && planChanges(planDecreeSync(d, apps(d), db, d.id)).length);

// Οριστική διαγραφή Διατάγματος, μετά από επαλήθευση· σβήνονται και οι εγγραφές του στην Επετηρίδα των Διαταγμάτων (αξιώματα μελών)
// Διαγραφή Διατάγματος: 1) επιβεβαίωση διαγραφής· 2) χωριστή ερώτηση αν θα αναιρεθούν οι αλλαγές του στην Επετηρίδα / Μητρώο
// (ένα Διάταγμα που εκδόθηκε και στάλθηκε μπορεί να διαγράφεται μόνο ως εγγραφή, ενώ τα αξιώματα που απένειμε ισχύουν)
export async function deleteDecree(d) {
  const offices = db.all('member_degrees_offices').filter((o) => o.decree_id === d.id).length, sync = syncInfo(d);
  const sent = d.status === 'ready' || d.protocol_seq;
  const msg = [`Οριστική διαγραφή του Διατάγματος ${decreeNo(d)}${d.matter ? ` «${d.matter}»` : ''};`, d.recipient_name ? `Αδελφοί: ${d.recipient_name}` : '',
    sent ? '⚠ Το Διάταγμα έχει εκδοθεί (Έτοιμο / πρωτοκολλημένο) και πιθανόν έχει σταλεί με email.' : '',
    d.protocol_seq ? `Αρ. Πρωτ.: ${d.protocol_seq} (μένει στο Βιβλίο Πρωτοκόλλου)` : '', '', 'Η διαγραφή δεν αναιρείται.'].filter((x, i, a) => x || i === a.length - 2).join('\n');
  if (!confirmDo(msg)) return false;
  let undo = false;
  if (sync || offices) {
    const ch = (sync && sync.changes) || [];
    const lines = ch.map((c) => `• ${c.name}: ${c.created ? 'αφαίρεση της γραμμής που δημιούργησε' : Object.keys(c.after).filter((k) => k !== 'member_id').map((k) => `${EP_LABEL[k] || k}: ${c.after[k] === '' || c.after[k] == null ? '—' : c.after[k]} → ${c.before[k] === '' || c.before[k] == null ? '—' : c.before[k]}`).join(' · ')}`);
    undo = confirmDo(['Να αλλάξουν και η ΕΠΕΤΗΡΙΔΑ και το ΜΗΤΡΩΟ ΜΕΛΟΥΣ;', '',
      ...(lines.length ? ['Αλλαγές που είχε κάνει το Διάταγμα και θα αναιρεθούν (ο Τίτλος στο Μητρώο ακολουθεί):', ...lines] : []),
      ...(offices ? [`Θα αφαιρεθούν ${offices} εγγραφές αξιωμάτων του Διατάγματος από τα μέλη.`] : []), '',
      'ΟΚ = αναίρεση (το Διάταγμα ακυρώνεται και ως πράξη).',
      'Άκυρο = Επετηρίδα και Μητρώο μένουν ως έχουν (διαγράφεται μόνο η εγγραφή του Διατάγματος).'].join('\n'));
  }
  let n = 0;
  await db.save(`Διαγραφή Διατάγματος ${decreeNo(d)}${undo ? ' (με αναίρεση στην Επετηρίδα / Μητρώο)' : ''}`, (tx) => {
    if (undo) { n = revertDecreeSync(tx, tx.get('decree_documents', d.id) || d); tx.remove('member_degrees_offices', (o) => o.decree_id === d.id); }
    else for (const o of tx.all('member_degrees_offices').filter((x) => x.decree_id === d.id)) tx.update('member_degrees_offices', o.id, { decree_id: null });
    tx.remove('decree_documents', d.id);
  });
  flash(`Το Διάταγμα ${decreeNo(d)} διαγράφηκε.${sync || offices ? (undo ? ` Αναιρέθηκαν οι αλλαγές του στην Επετηρίδα (${n}) και στο Μητρώο.` : ' Η Επετηρίδα και το Μητρώο ΔΕΝ άλλαξαν — ελέγξτε τα αν χρειάζεται.') : ''}`);
  return true;
}

function archive({ query }) {
  const pend = pendingDecreeSync(), pendIds = new Set(pend.map((d) => d.id));
  let xs = sortBy(db.all('decree_documents'), (d) => -(d.decree_year || 0), (d) => -(d.decree_no || 0));
  if (query.q) xs = xs.filter((d) => (/^\d+$/.test(query.q) && String(d.decree_no) === query.q) || matches(query.q, d.subject, d.matter, d.recipient_name, d.recipient_email));
  if (query.from) xs = xs.filter((d) => (d.decree_date || '') >= query.from);
  if (query.to) xs = xs.filter((d) => (d.decree_date || '') <= query.to);
  return {
    title: 'Αρχείο Διαταγμάτων',
    html: `<div class="hero"><div><h1>Αρχείο Διαταγμάτων</h1><p class="muted opt2">Ανεξάρτητο από το Αρχείο Επιστολών.</p></div><div class="toolbar"><a class="btn primary" href="#/decrees/new">+ Νέο Διάταγμα</a><span class="opt2">${protocolGreenBtn()}</span><button type="button" class="btn more-toggle">⚙ Περισσότερες επιλογές</button></div></div>${notice(query.msg)}
<form class="filters" id="flt"><input name="q" value="${esc(query.q || '')}" placeholder="Αριθμός, περί, όνομα" autofocus><input type="date" name="from" class="opt2" value="${esc(query.from || '')}"><input type="date" name="to" class="opt2" value="${esc(query.to || '')}"><button>Αναζήτηση</button></form>
${pend.length ? `<div class="card sync-card warn"><b>⚠ ${pend.length} Διατάγματα δεν έχουν περάσει στην Επετηρίδα και στο Μητρώο:</b> ${pend.map((d) => `<a href="#/decrees/${d.id}">${esc(decreeNo(d))}</a>`).join(', ')} — ανοίξτε το καθένα και πατήστε «🔄 Ενημέρωση Επετηρίδας & Μητρώου».</div>` : ''}
<div class="dec-dense dec-archive">${table(['Αρ. Διατάγματος', 'Αρ. Πρωτ.', 'Ημερομηνία', 'Περί', 'Αδελφοί', 'Αξίωμα / Τίτλος', 'Email', 'Ενέργειες'], xs.slice(0, 500).map((d) => [`<span class="official-number">${esc(decreeNo(d))}</span><br><small class="${d.status === 'ready' ? 'vok' : 'muted'}">${d.status === 'ready' ? '✓ Έτοιμο' : 'Πρόχειρο'}</small>${syncInfo(d) ? '<br><small class="vok" title="Η Επετηρίδα και το Μητρώο ενημερώθηκαν">✓ Επετηρίδα</small>' : pendIds.has(d.id) ? '<br><small class="vwarn">⚠ Επετηρίδα</small>' : ''}`, d.protocol_seq ? `<span class="official-number">${esc(String(d.protocol_seq))}</span>` : `<button type="button" class="btn small" data-act="addproto" data-id="${d.id}">➕ Αρ. πρωτοκόλλου</button>`, esc(fmtDate(d.decree_date)), esc(d.matter), esc(d.recipient_name), decreeOfficeCell(d), sentBadge(d) + (d.sent_at || decreeStage(d) !== 'final' ? '' : ` <button type="button" class="btn small" data-act="markSent" data-id="${d.id}" title="Για email που στάλθηκε εκτός εφαρμογής">✓ Στάλθηκε</button>`),
  `${d.status === 'ready' ? '' : `<button type="button" class="btn small primary" data-act="readyRow" data-id="${d.id}" title="Πρόχειρο → Έτοιμο (κρατά τον αριθμό πρωτοκόλλου που έχει, αλλιώς δίνει τον επόμενο)">✅ Έτοιμο</button> `}<a href="#/decrees/${d.id}">Άνοιγμα</a> · ${!isGeneralDecree(d) && apps(d).length ? `<a class="btn small primary" href="#/decrees/${d.id}/intent${apps(d).length === 1 ? '?p=0' : ''}" title="Η επιστολή Πρόθεσης με συνημμένο PDF — αποστολή από info@">📤 Email Πρόθεσης</a> <a class="btn small intent-link" href="#/decrees/${d.id}/intent" title="Πρόθεση Διορισμού – Απονομής: μία επιστολή για κάθε Αδελφό του Διατάγματος">📨 Πρόθεση${d.protocol_seq ? ` <span class="official-number">${esc(String(d.protocol_seq))}</span>` : ''}</a> ${freeBox(d)} · ` : ''}${apps(d).length === 1 && !isGeneralDecree(d) ? `<a class="btn small" href="#/decrees/${d.id}/dress" title="Η ενδυμασία του τίτλου / αξιώματος του Διατάγματος">👔 Ενδυμασία</a> · ` : ''}<a href="#/decrees/${d.id}/edit">Επεξεργασία</a> · <a href="#/decrees/new?copy_from=${d.id}">Νέο πάνω σε αυτό</a> <button type="button" class="btn small danger" data-act="del" data-id="${d.id}">🗑 Διαγραφή</button>`]), 'Δεν βρέθηκαν Διατάγματα.')}</div>`,
    mount(el) {
      onSubmit(el.querySelector('#flt'), (q) => go('/decrees', q));
      el.querySelectorAll('input[data-free]').forEach((c) => c.addEventListener('change', async () => {
        const d = db.get('decree_documents', Number(c.dataset.free)); if (!d) return;
        await db.save(`Διάταγμα ${decreeNo(d)}: ${c.checked ? 'επί τιμή ΜΔ (0€)' : 'κανονική χρέωση'}`, (tx) => { apps(d).forEach((_, i) => setTrack(tx, d, i, { free: c.checked })); });
        toast(c.checked ? `Διάταγμα ${decreeNo(d)}: επί τιμή από ΜΔ — μηδενική χρέωση.` : `Διάταγμα ${decreeNo(d)}: κανονική χρέωση.`); go('/decrees', query);
      }));
      bind(el, {
        async del(x) { const d = db.get('decree_documents', Number(x.id)); if (d && await deleteDecree(d)) go('/decrees', query); },
        async addproto(x) { const d = db.get('decree_documents', Number(x.id)); if (d && await addDecreeProtocol(d)) go('/decrees', query); },
        // ✅ Έτοιμο από τη λίστα: ίδιο με το κουμπί της σελίδας του Διατάγματος
        async readyRow(x) {
          const d = db.get('decree_documents', Number(x.id)); if (!d || d.status === 'ready') return;
          if (decreeStage(d) !== 'final' && !confirmDo(`Διάταγμα ${decreeNo(d)}: ${STAGE_BAND[decreeStage(d)] || 'εκκρεμεί η πορεία του'}. Να οριστεί «Έτοιμο» παρ’ όλα αυτά;`)) return;
          const manual = d.protocol_seq ? 0 : askProtocol({ table: 'decree_documents', id: d.id });
          if (manual === null) return;
          await db.save(`Διάταγμα ${decreeNo(d)}: έτοιμο`, (tx) => { const p = d.protocol_seq ? null : nextProtocol(tx, 'Διάταγμα', '', manual); tx.update('decree_documents', d.id, { status: 'ready', ...(p ? { protocol_seq: p.seq, protocol_year: p.year, protocol_no: p.no } : {}) }); });
          toast(`Το Διάταγμα ${decreeNo(d)} είναι Έτοιμο.`); go('/decrees', query);
        },
        async markSent(x) { const d = db.get('decree_documents', Number(x.id)); if (d) { await markDecreeSent(d); toast(`Το Διάταγμα ${decreeNo(d)} σημειώθηκε ως σταλμένο.`); go('/decrees', query); } },
      });
    },
  };
}

module({
  id: 'decrees',
  routes: {
    '/decrees': archive,
    '/decrees/new': ({ query }) => {
      let src = query.copy_from ? db.get('decree_documents', query.copy_from) : null;
      if (src) src = { ...src, id: undefined, protocol_seq: null, protocol_no: '', protocol_year: null, status: undefined };
      const { m, html } = decreeForm(src, query);
      const n = suggestDecreeNo();
      return { title: 'Νέο Διάταγμα', html: `<div class="hero"><h1>Νέο Διάταγμα</h1><div class="toolbar opt2">${protocolGreenBtn()}</div></div><div class="card decree-banner opt2"><b>Προτεινόμενος αριθμός Διατάγματος: <span class="official-number">${n}/${new Date().getFullYear()}</span></b> (αλλάζει στο πεδίο «Αρ. Διατάγματος») · Ξεχωριστό αρχείο — δεν δημιουργεί επιστολή.</div>${html}`,
        mount: (el) => mountDecreeForm(el, null, m) };
    },
    '/decrees/:id': viewDecree,
    '/templates/:id/design': designPage,
    '/decrees/:id/edit': ({ params }) => {
      const d = db.get('decree_documents', params.id);
      if (!d) return '<h1>Δεν βρέθηκε το Διάταγμα</h1>';
      const { m, html } = decreeForm(d);
      return { title: 'Επεξεργασία Διατάγματος', html: `<div class="hero"><h1>Επεξεργασία Διατάγματος <span class="official-number">${esc(decreeNo(d))}</span></h1><div class="toolbar">${protocolGreenBtn()}</div></div>${html}`, mount: (el) => mountDecreeForm(el, d, m) };
    },
  },
  tile: { order: 20, render: () => {
    const xs = db.all('decree_documents'), y = new Date().getFullYear();
    return `<div class="dtile gold"><h3><a href="#/decrees">Διατάγματα</a></h3><div class="big">${xs.filter((d) => Number(d.decree_year) === y).length} φέτος</div><div class="muted">${xs.length} συνολικά</div>
<div class="acts"><a class="btn primary" href="#/decrees/new">+ Νέο</a><a class="btn" href="#/decrees">Αρχείο</a></div></div>`;
  } },
});
