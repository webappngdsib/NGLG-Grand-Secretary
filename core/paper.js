// Επίσημο έντυπο Α4 (θυρεός, τίτλοι, υπογραφή, σφραγίδα) για Επιστολές και Διατάγματα.
// Εκτύπωση ή αποθήκευση ως PDF γίνεται από τον browser (Εκτύπωση → «Αποθήκευση ως PDF»), με τέλεια ελληνικά.
import { db } from './store.js';
import { esc, fmtDate, linkify } from './util.js';
import { richHtml } from './rich.js';
import { approvalBlock, approvalImage } from './approval-mail.js';

// Ενιαία αποφώνηση και υπογραφή του Μεγάλου Γραμματέα (παντού)
export const GS_CLOSING = 'Με αφοσίωση και εκτίμηση,', GS_NAME = 'Πσεβ. Αδ. Δημήτριος Σκιαδόπουλος Πρ.Α΄ΜΕπ., ΤΜΔ', GS_TITLE = 'Μέγας Γραμματεύς';
export const gsSignatureText = () => `${GS_CLOSING}\n\n${db.setting('grand_secretary_name') || GS_NAME}\n${db.setting('grand_secretary_title') || GS_TITLE}`;

db.defaultSettings({
  organization_name: 'Εθνική Μεγάλη Στοά της Ελλάδος', founded_year: '1986', grand_master_title: 'Μέγας Διδάσκαλος',
  grand_master_name: 'Σεβτ. Αδ. Ιωάννης Μπενετάτος', grand_secretary_name: GS_NAME,
  grand_secretary_title: GS_TITLE, closing: GS_CLOSING,
});
// Ενιαίος χαιρετισμός και υπογραφή σε όλες τις Επιστολές, τα email και τις αναφορές της Μεγάλης Γραμματείας (όχι στα Διατάγματα)
db.migrate('unified-closing-signature-2026-10', (tx) => {
  tx.setting('closing', GS_CLOSING); tx.setting('grand_secretary_name', GS_NAME); tx.setting('grand_secretary_title', GS_TITLE);
  tx.setting('visits_signer_name', GS_NAME); tx.setting('visits_signer_title', GS_TITLE);
  for (const t of tx.all('letter_templates')) if (t.closing && t.closing !== GS_CLOSING) tx.update('letter_templates', t.id, { closing: GS_CLOSING });
});

// Ο Μέγας Γραμματεύς γράφεται με τους τίτλους του: Πρώην Α΄ Μέγας Επόπτης (Πρ.Α΄ΜΕπ.) και Τάξη του Μεγάλου Διδασκάλου (ΤΜΔ)
db.migrate('gs-name-honours-2026-10', (tx) => {
  for (const k of ['grand_secretary_name', 'visits_signer_name']) if (/^\s*Πσεβ\. Αδ\. Δημήτριος Σκιαδόπουλος\s*$/.test(String(tx.setting(k) || ''))) tx.setting(k, GS_NAME);
});

export const IMG = { emblem: 'img/emblem.png', seal: 'img/seal.png', signature: 'img/signature.png', nikolaos: 'img/signature_nikolaos.png', grandMaster: 'img/signature_grand_master.png', gsNatural: 'img/signature_gs_natural.png', gmNatural: 'img/signature_grand_master_natural.png', hmeis: 'img/hmeis.png', diorizomen: 'img/diorizomen.png', aponemei: 'img/aponemei.png', evarestoumetha: 'img/evarestoumetha.png' };

// Υπογράφοντες επιστολών: όσοι υπογράφουν από τη συσκευή (ACTORS) και ο Μέγας Διδάσκαλος (επιστολή «εκ μέρους του Μ. Διδασκάλου»)
export const GM_SIGNER = 'grandmaster';
export const isGmSigner = (key) => key === GM_SIGNER;
export const GM_CLOSING = 'Με αδελφική αγάπη και εκτίμηση,'; // αποφώνηση των επιστολών του Μεγάλου Διδασκάλου
// Αποφώνηση επιστολής: ό,τι γράφτηκε· με Υπογράφοντα τον ΜΔ η κοινή αποφώνηση της Γραμματείας γίνεται «Με αδελφική αγάπη και εκτίμηση,»
export function letterClosing(x) {
  const own = String((x && x.closing) || '').trim(), def = String(db.setting('closing') || '').trim();
  if (isGmSigner(x && x.signer) && (!own || own === def || /^Με αφοσίωση και εκτίμηση,?$/.test(own))) return GM_CLOSING;
  return own || def;
}
export const GM_BUREAU = 'ΓΡΑΦΕΙΟ ΜΕΓΑΛΟΥ ΔΙΔΑΣΚΑΛΟΥ';
// Κόσμημα του Μεγάλου Διδασκάλου: πάνω αριστερά και πάνω δεξιά σε κάθε σελίδα των επιστολών του ΜΔ (ίδιο ύψος με τον θυρεό)
export const GM_JEWEL = 'img/gm_jewel.png';
// Word: το κόσμημα στην κεφαλίδα σελίδας (σε κάθε σελίδα), πάνω αριστερά/δεξιά στο ύψος του θυρεού (περιθώρια 22 mm, πάνω 17,6 mm)
export async function gmJewelAnchors() {
  try {
    const r = await fetch(GM_JEWEL); if (!r.ok) return [];
    const bytes = new Uint8Array(await r.arrayBuffer()), h = 22, w = 21.7;
    return [{ bytes, x: 22, y: 17.6, w, h }, { bytes, x: 210 - 22 - w, y: 17.6, w, h }];
  } catch { return []; }
}
const gmJewels = () => `<img class="gm-jewel gm-jewel-l" src="${GM_JEWEL}" alt="" aria-hidden="true"><img class="gm-jewel gm-jewel-r" src="${GM_JEWEL}" alt="" aria-hidden="true">`;
// Αριθμός πρωτοκόλλου όπως εμφανίζεται: οι επιστολές του Μεγάλου Διδασκάλου με «GM» στο τέλος (π.χ. «20630 GM»)
export const protoLabel = (x) => { const n = x && (x.protocol_seq ? String(x.protocol_seq) : x.protocol_no || ''); return n && isGmSigner(x.signer) && !/\bGM$/.test(n) ? `${n} GM` : n || ''; }; // κάτω από το όνομα του ΜΔ, χρυσά έντονα, στο επιστολόχαρτο του ΜΔ
export function signerProfile(key) {
  if (key === GM_SIGNER) return { key, name: db.setting('grand_master_name') || 'Σεβτ. Αδ. Ιωάννης Μπενετάτος', title: db.setting('grand_master_title') || 'Μέγας Διδάσκαλος', img: IMG.grandMaster };
  if (key === 'nikolaos') return { key, name: 'Λίαν Σεβάσμιος Αδ. Νικόλαος Χατζηδημητρίου', title: 'Αν. Μέγας Γραμματεύς', img: IMG.nikolaos };
  return { key: 'dimitrios', name: db.setting('grand_secretary_name'), title: db.setting('grand_secretary_title'), img: IMG.signature };
}

// Επιστολόχαρτο· με υπογράφοντα τον Μέγα Διδάσκαλο η γραμμή του γραφείου γίνεται «Ο ΜΕΓΑΣ ΔΙΔΑΣΚΑΛΟΣ» (όχι Μεγάλη Γραμματεία)
export function letterhead(signer = '') {
  const s = (k) => esc(db.setting(k));
  const gm = isGmSigner(signer) ? `<div class="gm-office"><b>Ο ΜΕΓΑΣ ΔΙΔΑΣΚΑΛΟΣ</b></div>` : `<div>${s('grand_master_title')}</div>`;
  return `<div class="head${isGmSigner(signer) ? ' gm-head' : ''}">${isGmSigner(signer) ? gmJewels() : ''}<img class="head-emblem" src="${IMG.emblem}" alt=""><h1>${s('organization_name')}</h1><div class="gold">Έτος Ιδρύσεως ${s('founded_year')}</div>
${gm}<div>${s('grand_master_name')}</div>${isGmSigner(signer) ? `<div class="gm-bureau"><span>${GM_BUREAU}</span></div>` : '<div class="rule"></div>'}</div>`;
}

// Κεφαλίδα κειμένων που διαμορφώνεται στη «Σχεδίαση σελίδας» του προτύπου (builder):
// { on, emblem: true|false, emblem_w: mm, lines: [{ text, size (pt), bold, italic, color: 'navy'|'gold'|'black' }] }
export const HEAD_COLORS = { navy: '#1f355d', gold: '#b18a43', black: '#111111' };
export function defaultHead() {
  const s = (k) => String(db.setting(k) || '');
  return { on: true, emblem: true, emblem_w: 34, lines: [
    { text: s('organization_name'), size: 22, bold: true, color: 'navy' },
    { text: s('founded_year') ? `Έτος Ιδρύσεως ${s('founded_year')}` : '', size: 11, color: 'gold' },
    { text: s('grand_master_title'), size: 11, color: 'navy' },
    { text: s('grand_master_name'), size: 11, color: 'navy' },
  ].filter((l) => l.text) };
}
export const headOn = (h) => !!(h && h.on && Array.isArray(h.lines));
export function customHead(h) {
  const line = (l) => `<div class="hl" style="font-size:${Math.min(40, Math.max(6, +l.size || 11))}pt;font-weight:${l.bold ? 700 : 400};font-style:${l.italic ? 'italic' : 'normal'};color:${HEAD_COLORS[l.color] || HEAD_COLORS.navy}">${esc(l.text || '')}</div>`;
  return `<div class="head head-custom">${h.emblem !== false ? `<img src="${IMG.emblem}" alt="" style="height:${Math.round(Math.min(80, Math.max(8, +h.emblem_w || 34)) * 0.68 * 10) / 10}mm;width:auto">` : ''}${(h.lines || []).map(line).join('')}<div class="rule"></div></div>`;
}

export function signatureBlock(signer, protoImg = '') {
  const p = signerProfile(signer);
  return `<div class="sigrow${isGmSigner(signer) ? ' sigrow-gm' : ''}"><div class="sign"><img class="signature-img" src="${p.img}" alt=""><div class="signature-line"></div>
<b>${esc(p.name)}</b><div class="gs-title">${esc(p.title)}</div>${esc(db.setting('organization_name'))}</div>
<div class="seal"><img class="seal-img" src="${IMG.seal}" alt=""></div></div>${protoImg ? `<div class="proto-stamp"><img class="proto-img" src="${esc(protoImg)}" alt=""></div>` : ''}`;
}
// «ΕΙΚΟΝΑ ΠΡΩΤΟΚΟΛΛΟΥ» της επιστολής (π.χ. το εγκεκριμένο πρωτόκολλο-σφραγίδα): κάτω από τη σφραγίδα, στο κέντρο (~400×200)
export const protocolImage = (x) => (x && x.protocol_image) || '';

// Πεδία της ίδιας της επιστολής μέσα στο κείμενο: συμπληρώνονται στο έγγραφο (σελίδα, PDF, Word, email) μόλις η επιστολή
// πάρει αριθμό πρωτοκόλλου («Έτοιμη»)· μέχρι τότε μένουν ως {πεδίο}. Γράφονται π.χ. {Αρ. Πρωτ.} ή {Αρ. Πρωτ.: }.
export const LETTER_FIELDS = [['Αρ. Πρωτ.', 'ο αριθμός πρωτοκόλλου της επιστολής (μπαίνει όταν οριστεί «Έτοιμη»)'], ['Ημερομηνία επιστολής', 'η ημερομηνία της επιστολής (του πρωτοκόλλου), π.χ. 19/10/2026']];
const PROTO_RE = /\{\s*(?:αρ\.?\s*πρωτ(?:οκόλλου|\.)?|αριθμός\s+πρωτοκόλλου)\s*:?\s*\}/giu;
const LDATE_RE = /\{\s*ημερομηνία\s+(?:επιστολής|πρωτοκόλλου)\s*:?\s*\}/giu;
export const hasProtocolField = (text) => new RegExp(PROTO_RE.source, 'iu').test(String(text || ''));
export function letterFields(text, x) {
  const t = String(text || '');
  if (!x || !x.protocol_seq) return t;
  return t.replace(PROTO_RE, String(x.protocol_seq)).replace(LDATE_RE, fmtDate(x.letter_date) || '');
}

// Σελιδοποίηση εγγράφου (επιλογή ανά επιστολή, πεδίο page_mode):
//   'continuous' (προεπιλογή) → ένα φύλλο Α4, το μακρύ κείμενο σμικρύνεται ομοιόμορφα (όπως πάντα)
//   'a4'                      → κανονικές σελίδες Α4 με μικρά περιθώρια, αρίθμηση σελίδων· έτσι εκτυπώνεται, γίνεται PDF, αποθηκεύεται και στέλνεται
export const PAGE_MODES = { continuous: 'Συνεχόμενο (ένα φύλλο)', a4: 'Σελιδοποίηση Α4 (σελίδες)' };
export const pageMode = (x) => (x && x.page_mode === 'a4' ? 'a4' : 'continuous');

// Διπλή υπογραφή στο τέλος του κειμένου (π.χ. «Έγκριση Εσωτερικού Κανονισμού»): οι γραμμές
//   «Ο Μέγας Γραμματεύς      Ο Μέγας Διδάσκαλος» + «όνομα      όνομα»
// γίνονται δύο στήλες: οι ιδιόχειρες υπογραφές (διάφανο φόντο, μελάνι) πάνω σε χρυσή οριζόντια γραμμή, από κάτω τίτλος και όνομα.
const DUAL_SIG_RE = /\n*[ \t]*Ο Μέγας Γραμματεύς[ \t]{2,}Ο Μέγας Διδάσκαλος[ \t]*\n[ \t]*(\S[^\n]*?)[ \t]{2,}(\S[^\n]*?)[ \t]*(?=\n|$)/u;
export function dualSignatures(html) {
  // πάνω οι υπογραφές, πάνω σε μία χρυσή οριζόντια γραμμή· ακριβώς από κάτω τίτλος και όνομα
  const col = (img, cls, t, n) => `<div><img class="dualsig-img ${cls}" src="${img}" alt=""><div class="t">${t}</div><div class="n">${n}</div></div>`;
  return String(html).replace(DUAL_SIG_RE, (_, gs, gm) => `<div class="dualsig"><div class="dualsig-sigs">${col(IMG.gsNatural, 'gs', 'Ο Μέγας Γραμματεύς', gs)}${col(IMG.gmNatural, 'gm', 'Ο Μέγας Διδάσκαλος', gm)}</div></div>`);
}

// Σύντομο ιστορικό εγκρίσεων Εσωτερικού Κανονισμού (πεδίο reg_history της επιστολής): μετά το κείμενο, πριν από την αποφώνηση
export const REG_HISTORY_TITLE = 'Σύντομο ιστορικό εγκρίσεων Εσωτερικού Κανονισμού';
export const regHistoryText = (x) => (x && String(x.reg_history || '').trim() ? `[b]${REG_HISTORY_TITLE}:[/b]\n${String(x.reg_history).trim()}` : '');
const regHistoryHtml = (x) => (x && String(x.reg_history || '').trim() ? `<div class="reg-history"><div class="rh-t">${REG_HISTORY_TITLE}</div><div class="rh-b">${richHtml(String(x.reg_history).trim())}</div></div>` : '');

// Επιστολή Έγκρισης Εσωτ. Κανονισμού (το κείμενο έχει το κομμάτι «ΕΘΝΙΚΗ ΜΕΓΑΛΗ ΣΤΟΑ … / υπογραφές»), με νοηματική σειρά:
//   1. «Φίλτατε … ενεκρίθη …» και «Σας υπενθυμίζεται … το εγκεκριμένο αντίγραφο.»
//   2. το ΕΙΔΙΚΟ ΣΗΜΑ ΕΓΚΡΙΣΗΣ (η ΕΙΚΟΝΑ ΠΡΩΤΟΚΟΛΛΟΥ — «…όπως το ειδικό σήμα που αναγράφεται παρακάτω»)
//   3. Σύντομο ιστορικό εγκρίσεων Εσωτερικού Κανονισμού (αν υπάρχει)
//   4. «Στον εγκεκριμένο εσωτερικό κανονισμό δέον όπως … το κάτωθι κείμενο:» και από κάτω η μεγάλη «Εικόνα έγκρισης ΜΔ»
//   5. (μετά) «Με αφοσίωση και εκτίμηση,», υπογραφή, σφραγίδα
const KAN_TAIL_RE = /^[ \t]*Στον εγκεκριμ/mu;
function kanonismosBody(x, ab) {
  const before = ab.before.replace(/\s+$/, ''), m = KAN_TAIL_RE.exec(before);
  const head = m ? before.slice(0, m.index).replace(/\s+$/, '') : before, tail = m ? before.slice(m.index).trim() : '';
  const stamp = protocolImage(x) ? `<div class="proto-stamp kan-stamp"><img class="proto-img" src="${esc(protocolImage(x))}" alt="ΕΙΔΙΚΟ ΣΗΜΑ ΕΓΚΡΙΣΗΣ ΕΣΩΤ. ΚΑΝΟΝΙΣΜΟΥ"></div>` : '';
  const md = `<div class="md-approval"><img class="md-approval-img" data-mdapproval="${esc(ab.block)}" alt="Εικόνα έγκρισης ΜΔ"></div>`;
  const after = ab.after.trim();
  return `<div class="body">${richHtml(head)}</div>${stamp}${regHistoryHtml(x)}${tail ? `<div class="body kan-tail">${richHtml(tail)}</div>` : ''}${md}${after ? `<div class="body">${dualSignatures(richHtml(after))}</div>` : ''}`;
}

export function letterPaper(x) {
  const paged = pageMode(x) === 'a4';
  const full = letterFields(x.body, x), ab = approvalBlock(full);
  const inner = `${letterhead(x.signer)}
<div class="meta"><div>Αρ. Πρωτ.: <b class="official-number">${esc(protoLabel(x) || 'θα δοθεί όταν οριστεί «Έτοιμη»')}</b></div><div>Ημερομηνία: <b class="official-number">${esc(fmtDate(x.letter_date))}</b></div></div>
${x.recipient_name ? `<p><b>Προς:</b> ${esc(x.recipient_name)}</p>` : ''}${x.cc_name ? `<p class="cc-line"><b>Κοιν.:</b> <span>${esc(x.cc_name).replace(/\n/g, '<br>')}</span></p>` : ''}<p class="subject-line"><b>Θέμα:</b> ${esc(letterFields(x.subject, x))}</p>
${ab ? kanonismosBody(x, ab) : `<div class="body">${dualSignatures(richHtml(full))}</div>${regHistoryHtml(x)}`}`;
  // στην Έγκριση Εσωτ. Κανονισμού το ΕΙΔΙΚΟ ΣΗΜΑ έχει ήδη μπει μέσα στο κείμενο (μετά το «Σας υπενθυμίζεται…»)
  const close = `<p style="margin-top:10mm">${esc(letterClosing(x))}</p>${signatureBlock(x.signer, ab ? '' : protocolImage(x))}`;
  if (!paged) return `<article class="paper${isGmSigner(x.signer) ? ' gm-letter' : ''}">${inner}${close}${isGmSigner(x.signer) ? '<div class="gm-pagefoot">Σελίδα 1 από 1</div>' : ''}</article>`; // συνεχόμενο = ένα φύλλο
  // Σελιδοποιημένο: το περιεχόμενο φυλάσσεται σε <template> και μοιράζεται σε φύλλα Α4 (paginatePaper) μόλις μπει στη σελίδα.
  // Αποφώνηση + υπογραφή + σφραγίδα μένουν πάντα μαζί στην ίδια σελίδα.
  const proto = x.protocol_seq ? protoLabel(x) : '';
  return `<article class="paper paged${isGmSigner(x.signer) ? ' gm-letter" data-gm="1' : ''}" data-proto="${esc(proto)}"><template class="paged-src">${inner}<div class="keep">${close}</div></template></article>`;
}

// ── Σελιδοποίηση Α4 ─────────────────────────────────────────────────────────────────────────────────────
// Το περιεχόμενο ρέει σε φύλλα .sheet (210×297mm, μικρά περιθώρια). Μπλοκ που δεν χωρούν περνούν στην επόμενη σελίδα·
// παράγραφοι κόβονται ανάμεσα σε λέξεις. Ατόφια (δεν κόβονται): κεφαλίδα, στοιχεία πρωτοκόλλου, εικόνες, υπογραφή.
const ATOMIC = '.head,.meta,.keep,.sigrow,.dualsig,.md-approval,.proto-stamp,img,br,hr,table,tr,svg,canvas';
function flowSheets(p) {
  const src = p.querySelector(':scope > template.paged-src');
  if (!src) return 0;
  p.querySelectorAll(':scope > .sheet').forEach((s) => s.remove());
  let box, path = [];
  const shells = [];
  const content = src.content.cloneNode(true);
  const newSheet = () => {
    const sh = document.createElement('div'); sh.className = 'sheet';
    if (p.dataset.gm && p.querySelector(':scope > .sheet')) { sh.classList.add('gm-next'); sh.insertAdjacentHTML('beforeend', gmJewels()); } // επόμενες σελίδες επιστολής ΜΔ: το κόσμημα πάνω αριστερά/δεξιά
    box = document.createElement('div'); box.className = 'sheet-in';
    sh.appendChild(box); p.appendChild(sh);
  };
  const cur = () => (path.length ? path[path.length - 1] : box);
  const over = () => box.scrollHeight > box.clientHeight + 1;
  const hasContent = () => !!(box.textContent.trim() || box.querySelector('img,canvas,svg,table'));
  const breakPage = () => {
    const old = path; newSheet(); path = [];
    for (const s of old) { const c = s.cloneNode(false); c.classList.add('cont'); cur().appendChild(c); path.push(c); shells.push(c); }
  };
  const splitText = (t) => { // κείμενο που δεν χωρά: όσες λέξεις χωρούν εδώ, οι υπόλοιπες στην επόμενη σελίδα
    const words = t.data.split(/(?<=\s)/);
    const node = document.createTextNode(''); cur().appendChild(node);
    let lo = 0, hi = words.length;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; node.data = words.slice(0, mid).join(''); if (over()) hi = mid - 1; else lo = mid; }
    node.data = words.slice(0, lo).join('');
    if (!lo) node.remove();
    const rest = words.slice(lo).join('');
    if (!lo && !hasContent()) { cur().appendChild(document.createTextNode(rest)); return; } // ούτε μία λέξη σε άδεια σελίδα
    breakPage();
    if (rest) place(document.createTextNode(rest));
  };
  const place = (n) => {
    cur().appendChild(n);
    if (!over()) return;
    n.remove();
    if (n.nodeType === 3) { if (n.data.trim()) splitText(n); return; }
    if (n.nodeType !== 1) return;
    if (!n.matches(ATOMIC) && n.childNodes.length) { // κοντέινερ (σώμα, παράγραφος, έντονα…): συνεχίζει στην επόμενη σελίδα
      const sh = n.cloneNode(false); cur().appendChild(sh); path.push(sh); shells.push(sh);
      for (const c of [...n.childNodes]) place(c);
      path.pop();
      return;
    }
    if (hasContent()) breakPage();
    cur().appendChild(n); // ατόφιο μπλοκ στην αρχή σελίδας (αν είναι μεγαλύτερο από σελίδα, κόβεται στο κάτω άκρο)
  };
  newSheet();
  for (const n of [...content.childNodes]) place(n);
  for (const s of shells) if (s.isConnected && !s.textContent.trim() && !s.querySelector('img,br')) s.remove(); // άδεια υπολείμματα
  const sheets = [...p.querySelectorAll(':scope > .sheet')];
  const proto = p.dataset.proto;
  sheets.forEach((sh, i) => sh.insertAdjacentHTML('beforeend', `<div class="sheet-no">${proto ? `Αρ. Πρωτ. ${esc(proto)} · ` : ''}Σελίδα ${i + 1} από ${sheets.length}</div>`));
  p.dataset.pages = String(sheets.length);
  return sheets.length;
}
const imgsReady = (root) => Promise.all([...root.querySelectorAll('img')].map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; }))));
// Σελιδοποίηση ενός .paper.paged (επαναλαμβάνεται όταν φορτώσουν εικόνες/γραμματοσειρές ώστε τα ύψη να είναι τελικά)
export async function paginatePaper(p) {
  if (!p || !p.classList.contains('paged')) return 0;
  const z = p.style.zoom; p.style.zoom = '1';
  try {
    flowSheets(p);
    if (document.fonts) await document.fonts.ready.catch(() => {});
    await resolveFileImages(p); await imgsReady(p);
    return flowSheets(p);
  } finally { p.style.zoom = z; fitPaged(p); }
}
// Στην οθόνη του κινητού τα φύλλα Α4 σμικρύνονται για να χωρούν στο πλάτος
const SHEET_PX = (210 * 96) / 25.4;
function fitPaged(p) {
  const w = (p.parentElement && p.parentElement.clientWidth) || window.innerWidth;
  p.style.zoom = w && w < SHEET_PX + 8 ? String(+(Math.max(0.3, (w - 8) / SHEET_PX)).toFixed(4)) : '';
}

// Εικόνες αποθηκευμένες στα δεδομένα (π.χ. φόντο/κεφαλίδα προτύπου Διατάγματος): <img data-dfile="templates/…">
const dfileUrls = new Map();
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml' };
export async function dfileUrl(path) {
  if (dfileUrls.has(path)) return dfileUrls.get(path);
  const bytes = await db.file(path);
  if (!bytes) return '';
  const u = URL.createObjectURL(new Blob([bytes], { type: MIME[String(path).split('.').pop().toLowerCase()] || 'application/octet-stream' }));
  dfileUrls.set(path, u);
  return u;
}
export async function resolveFileImages(root = document) {
  await Promise.all([...root.querySelectorAll('img[data-dfile]:not([src])')].map(async (img) => {
    const u = await dfileUrl(img.dataset.dfile);
    if (u) { img.src = u; await img.decode().catch(() => {}); }
  }));
  // «Εικόνα έγκρισης ΜΔ» (σχεδιάζεται στον browser· ίδια με εκείνη του email) — και μέσα στα <template> της σελιδοποίησης
  const tpls = [...root.querySelectorAll('template.paged-src')].map((t) => t.content);
  await Promise.all([root, ...tpls].flatMap((r) => [...r.querySelectorAll('img[data-mdapproval]:not([src])')]).map(async (img) => {
    const a = await approvalImage(img.dataset.mdapproval).catch(() => null);
    if (a) { img.src = a.dataUrl; await img.decode().catch(() => {}); }
  }));
}
// Στρώσεις σελίδας από τη «Σχεδίαση σελίδας» ενός προτύπου: φόντο και κεφαλίδα σε θέση/διαστάσεις mm πάνω στο Α4.
// layout = { bg: { file, x, y, w, h, opacity }, header: { file, x, y, w, h } } · urls: προσωρινά src (πριν την αποθήκευση)
export function pageLayers(layout = {}, urls = {}) {
  const img = (k, cls, extra = '') => {
    const L = layout[k];
    if (!L || !(L.file || urls[k])) return '';
    const src = urls[k] ? ` src="${esc(urls[k])}"` : ` data-dfile="${esc(L.file)}"`;
    return `<img class="${cls}" data-layer="${k}" alt=""${src} style="left:${+L.x || 0}mm;top:${+L.y || 0}mm;width:${+L.w || 210}mm;height:${+L.h || 297}mm;${extra}">`;
  };
  return img('bg', 'layer layer-bg', `opacity:${layout.bg && layout.bg.opacity != null ? +layout.bg.opacity : 1}`) + img('header', 'layer layer-header');
}
// Περιθώριο κειμένου κάτω από την κεφαλίδα-εικόνα
export const layoutTop = (layout = {}, urls = {}) => { const h = layout.header; return h && (h.file || urls.header) ? +((+h.y || 0) + (+h.h || 0) + 4).toFixed(1) : null; };

// Μία σελίδα Α4: Επιστολή/Διάταγμα που ξεπερνά τη σελίδα σμικρύνεται ομοιόμορφα (ίδια διάταξη, ίδιες αλλαγές γραμμής)
// ώστε οθόνη, εκτύπωση και PDF να δείχνουν πάντα το ίδιο ένα φύλλο. Οι αναφορές (.report) μένουν πολυσέλιδες.
const A4_PX = (293 * 96) / 25.4; // ύψος Α4 με μικρό περιθώριο ασφαλείας
const DOC = '.paper:not(.report):not(.paged)', PAGED = '.paper.paged';
export function fitPaper(p, a4 = false) {
  if (!p || p.classList.contains('report') || p.classList.contains('paged')) return 1;
  p.style.zoom = '1'; p.classList.toggle('a4', a4);
  const mh = p.style.minHeight; p.style.minHeight = '0';
  const h = p.scrollHeight; p.style.minHeight = mh;
  const s = h ? Math.min(1, A4_PX / h) : 1;
  p.style.zoom = '';
  const base = parseFloat(getComputedStyle(p).zoom) || 1; // π.χ. ζωντανή προεπισκόπηση σε σμίκρυνση
  p.style.zoom = String(+(base * s).toFixed(4));
  p.dataset.fit = String(+s.toFixed(4));
  return s;
}
// Ξεπερνά το περιεχόμενο τη μία σελίδα Α4; (μέτρηση χωρίς να αλλάξει η εμφάνιση)
export function overflowsPage(p) {
  if (!p || p.classList.contains('paged')) return false;
  const keep = { zoom: p.style.zoom, a4: p.classList.contains('a4'), mh: p.style.minHeight };
  p.style.zoom = '1'; p.classList.add('a4'); p.style.minHeight = '0';
  const h = p.scrollHeight;
  p.style.zoom = keep.zoom; p.classList.toggle('a4', keep.a4); p.style.minHeight = keep.mh;
  return h > A4_PX + 1;
}
const A4_W = (210 * 96) / 25.4;
const screenA4 = (p) => window.innerWidth >= 800 || !!p.closest('.dec-live');
// Οθόνες 560–800px (π.χ. Samsung Fold ανοιχτό, tablet) και κάθε προεπισκόπηση Διατάγματος: πραγματικό Α4 (ίδια διάταξη με το PDF:
// στοίχιση, κοσμήματα, τρεις στήλες υπογραφών) σε σμίκρυνση ώστε να χωρά στο πλάτος — όχι «ρευστό» κείμενο σε όλο το πλάτος
const scaledA4 = (p) => !!p.closest('.dec-live') || (window.innerWidth >= 560 && window.innerWidth < 800);
export function fitScreenA4(p) {
  p.style.zoom = '1'; p.classList.add('a4');
  const mh = p.style.minHeight; p.style.minHeight = '0';
  const h = p.scrollHeight; p.style.minHeight = mh;
  const s = h ? Math.min(1, A4_PX / h) : 1;
  const box = p.parentElement, cs = box ? getComputedStyle(box) : null;
  const avail = box ? box.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0) - 2 : A4_W;
  const w = Math.max(0.2, Math.min(1, avail / A4_W));
  p.style.zoom = String(+(w * s).toFixed(4));
  p.dataset.fit = String(+s.toFixed(4));
  return s;
}
export function fitPapers(root = document, print = false) {
  for (const p of root.querySelectorAll(DOC)) {
    if (!print && scaledA4(p)) fitScreenA4(p);
    else if (print || screenA4(p)) fitPaper(p, print);
    else { p.classList.remove('a4'); p.style.zoom = ''; delete p.dataset.fit; }
  }
}
if (typeof document !== 'undefined') {
  let t = 0;
  const later = () => { cancelAnimationFrame(t); t = requestAnimationFrame(() => { fitPapers(); resolveFileImages().then(() => fitPapers()); }); };
  const fresh = (n) => n.nodeType === 1 && (n.matches(PAGED) || n.querySelector?.(PAGED));
  new MutationObserver((ms) => {
    const added = ms.flatMap((m) => [...m.addedNodes]);
    if (added.some((n) => n.nodeType === 1 && (n.matches(DOC) || n.querySelector?.(DOC)))) later();
    for (const n of added.filter(fresh)) for (const p of n.matches(PAGED) ? [n] : n.querySelectorAll(PAGED)) if (!p.dataset.pages) paginatePaper(p);
  }).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('load', (e) => { if (e.target.tagName === 'IMG' && e.target.closest(DOC)) later(); }, true);
  addEventListener('resize', () => { later(); document.querySelectorAll(PAGED).forEach(fitPaged); });
  addEventListener('beforeprint', () => { fitPapers(document, true); document.querySelectorAll(PAGED).forEach((p) => { p.dataset.z = p.style.zoom; p.style.zoom = ''; }); });
  addEventListener('afterprint', () => { fitPapers(); document.querySelectorAll(PAGED).forEach(fitPaged); });
}

// Εκτύπωση: ο τίτλος της σελίδας γίνεται το όνομα του αρχείου PDF.
export function printPaper(fileName) {
  const old = document.title;
  document.title = fileName;
  const restore = () => { document.title = old; window.removeEventListener('afterprint', restore); };
  window.addEventListener('afterprint', restore);
  setTimeout(() => window.print(), 50);
}

// Αναφορά/τεύχος πολλών σελίδων (π.χ. Επετηρίδα, αναφορές) με επίσημη κεφαλίδα.
// Η ίδια αναφορά στα Αγγλικά (κεφαλίδα στα Αγγλικά· τα ελληνικά ονόματα με λατινικούς χαρακτήρες από τον καλούντα)
export function reportPaperEn(title, subtitle, inner, { grandMaster = '' } = {}) {
  const head = `<div class="head"><img src="${IMG.emblem}" alt=""><h1>National Grand Lodge of Greece</h1><div class="gold">Founded ${esc(db.setting('founded_year'))}</div>
<div>Grand Master</div><div>${esc(grandMaster)}</div><div class="rule"></div></div>`;
  return `<article class="paper report" lang="en">${head}<div class="dec-title">${esc(title)}</div>${subtitle ? `<div class="dec-date">${esc(subtitle)}</div>` : ''}${inner}</article>`;
}

export function reportPaper(title, subtitle, inner, { signatures = false } = {}) {
  const sig = signatures ? `<div class="decsig"><div><div class="t">ΜΕΓΑΣ ΓΡΑΜΜΑΤΕΑΣ</div><img class="signature-img" src="${IMG.signature}" alt=""><div class="signature-line"></div><b>Δημήτριος Σκιαδόπουλος</b></div>
<div><img class="seal-img" src="${IMG.seal}" alt=""></div><div><div class="t">Ο ΜΕΓΑΣ ΔΙΔΑΣΚΑΛΟΣ</div><img class="signature-img" src="${IMG.grandMaster}" alt=""><div class="signature-line"></div><b>Ιωάννης Μπενετάτος</b></div></div>` : '';
  return `<article class="paper report">${letterhead()}<div class="dec-title">${esc(title)}</div>${subtitle ? `<div class="dec-date">${esc(subtitle)}</div>` : ''}${inner}${sig}</article>`;
}
