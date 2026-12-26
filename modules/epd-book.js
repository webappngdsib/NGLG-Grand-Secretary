// 📕 Βιβλίο Διαταγμάτων σε ένα PDF — για τα έτη που επιλέγονται (ένα, πολλά ή όλα).
// Τα Διατάγματα μπαίνουν πρώτα της Μεγάλης Γραμματείας (ΕΜΣτΕ) και πίσω τους τα Επαρχιακά (η σειρά δίνεται από τον καλούντα).
// Σειρά: εξώφυλλο (τίτλος ανάλογα με το περιεχόμενο, έτη, τι περιέχει, «Επιμέλεια Εκδόσεως …») → ευρετήριο Διαταγμάτων →
// τα ίδια τα Διατάγματα των ετών (PDF, αυτούσια) → προαιρετικά παραρτήματα στο τέλος: Επετηρίδα (αλφαβητικά ή κατά τάξη
// τίτλων, με όλα τα στοιχεία), Τάξις Μεγάλου Διδασκάλου, Μεγάλοι Αξιωματικοί των ετών.
// Οι σελίδες που συντάσσει η εφαρμογή στήνονται ως φύλλα Α4 και φωτογραφίζονται (html2canvas → jsPDF)· τα Διατάγματα
// προστίθενται αυτούσια με το pdf-lib. Όλα τοπικά (vendor/…)· καμία εξωτερική υπηρεσία.
import { db } from '../core/store.js';
import { esc, fmtDate } from '../core/util.js';
import { loadScript } from '../core/pdf.js';
import { IMG } from '../core/paper.js';

export const BOOK_EDITOR = 'Πσεβ. Αδ. Δημήτριος Σκιαδόπουλος';
export const BOOK_GM = 'Σεβτ. Αδ. Ιωάννης Μπενετάτος'; // ο Μέγας Διδάσκαλος, στο εξώφυλλο
export const BOOK_YEAR = 2026; // σταθερό έτος επιμέλειας (εντολή Μεγάλου Γραμματέως)· τα έτη του περιεχομένου γράφονται χωριστά
const A4 = { w: 794, h: 1123 }; // px στα 96 dpi
const LETTERS = ['Α΄', 'Β΄', 'Γ΄', 'Δ΄'];

export const yearsLabel = (years, all) => {
  if (!years.length) return '';
  const ys = [...years].sort((a, b) => a - b);
  if (ys.length === 1) return `Έτος ${ys[0]}`;
  const run = ys.every((y, i) => !i || y === ys[i - 1] + 1);
  return run || all ? `Έτη ${ys[0]}–${ys[ys.length - 1]}` : `Έτη ${ys.join(', ')}`;
};
// Ο τίτλος του εξωφύλλου ακολουθεί το περιεχόμενο: μόνο Διατάγματα, ή Διατάγματα με παράρτημα Επετηρίδας
export const bookTitle = (opt) => (opt.epeteirida ? ['ΔΙΑΤΑΓΜΑΤΑ', 'ΚΑΙ ΕΠΕΤΗΡΙΔΑ'] : ['ΔΙΑΤΑΓΜΑΤΑ']);

// parts: { years, allYears, decrees: [...], roll: [...], tmd: [...], officers: Map(έτος → [...]) }
// opt:   { epeteirida: '' | 'alpha' | 'rank', tmd: bool, officers: bool }   (τα παραρτήματα)
export async function buildBook(parts, opt, onProgress = () => {}) {
  await Promise.all([loadScript('../vendor/html2canvas.min.js'), loadScript('../vendor/jspdf.umd.min.js'), loadScript('../vendor/pdf-lib.min.js')]);
  const ys = [...parts.years].sort((a, b) => a - b), label = yearsLabel(ys, parts.allYears), title = bookTitle(opt), plain = title.join(' ');
  const foot = `Επιμέλεια Εκδόσεως ${BOOK_EDITOR} ${BOOK_YEAR}`;
  const stage = document.createElement('div');
  stage.className = 'epd-book-stage';
  document.body.appendChild(stage);
  const newSheet = (list, cls = '') => { const s = document.createElement('div'); s.className = 'epd-sheet ' + cls; stage.appendChild(s); list.push(s); return s; };
  // πίνακας σε φύλλα Α4: γεμίζουμε γραμμή-γραμμή και αλλάζουμε φύλλο όταν ξεχειλίσει
  const flow = (list, s) => {
    let n = 0, body = null, sh = null;
    const open = () => {
      sh = newSheet(list);
      sh.innerHTML = `<div class="epd-sheet-head"><span>${esc(plain)} · ${esc(label)}</span><span>ΕΜΣτΕ · Μεγάλη Γραμματεία</span></div>${s.over && !n ? `<div class="epd-sheet-over">${esc(s.over)}</div>` : ''}<h2>${esc(s.title)}${n ? ' <small>(συνέχεια)</small>' : ''}</h2>${n ? '' : `<p class="epd-sheet-info">${esc(s.info)}</p>`}
<table><colgroup>${s.widths.map((w) => `<col style="width:${w}%">`).join('')}</colgroup><thead><tr>${s.headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody></tbody></table><div class="epd-sheet-foot"></div>`;
      body = sh.querySelector('tbody'); n++;
    };
    open();
    for (const r of s.rows) {
      const tr = document.createElement('tr');
      tr.innerHTML = r.map((c) => `<td>${esc(c ?? '')}</td>`).join('');
      body.appendChild(tr);
      if (sh.scrollHeight > A4.h && body.children.length > 1) { tr.remove(); open(); body.appendChild(tr); }
    }
  };
  const toPdf = async (list, first, what) => {
    list.forEach((s, i) => { const f = s.querySelector('.epd-sheet-foot'); if (f) f.textContent = `${foot}   ·   ${label}   ·   σελ. ${first + i}`; });
    const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', compress: true });
    pdf.setProperties({ title: `${plain} — ${label}`, author: `Μεγάλη Γραμματεία ΕΜΣτΕ — ${foot}` });
    for (const [i, s] of list.entries()) {
      onProgress(`${what}: σελίδα ${i + 1} από ${list.length}…`);
      const c = await window.html2canvas(s, { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false, width: A4.w, height: A4.h, windowWidth: A4.w });
      if (i) pdf.addPage('a4');
      pdf.addImage(c.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, 210, 297);
    }
    return pdf.output('arraybuffer');
  };
  try {
    const decs = parts.decrees, withFile = decs.filter((d) => d.file);
    // ── παραρτήματα (στο τέλος του βιβλίου)
    const apx = [];
    if (opt.epeteirida) {
      const alpha = opt.epeteirida === 'alpha';
      const rows = [...parts.roll].sort((a, b) => (alpha ? a.sortName.localeCompare(b.sortName, 'el') || a.n - b.n : a.n - b.n));
      apx.push({ title: `Επετηρίδα Μεγάλων Αξιωματικών — ${alpha ? 'αλφαβητικά' : 'κατά τάξη τίτλων'}`,
        info: `${rows.length} Αδελφοί${alpha ? ', κατά αλφαβητική σειρά επωνύμου· η στήλη «Τάξις» δείχνει τη θέση καθενός στην Επετηρίδα' : ', από τον Νο 1 έως τον τελευταίο Πρώην Μεγάλο Αξιωματικό'}`,
        headers: alpha ? ['Ονοματεπώνυμο', 'Τάξις', 'Τίτλος αξιώματος · Προσφώνηση', 'Διάταγμα', 'Εν ενεργεία · ΤΜΔ', 'Παλαιότερα αξιώματα και Διατάγματα'] : ['Τάξις', 'Ονοματεπώνυμο', 'Τίτλος αξιώματος · Προσφώνηση', 'Διάταγμα', 'Εν ενεργεία · ΤΜΔ', 'Παλαιότερα αξιώματα και Διατάγματα'],
        widths: alpha ? [19, 6, 23, 9, 15, 28] : [6, 19, 23, 9, 15, 28],
        rows: rows.map((x) => { const t = [x.title, x.honorific].filter(Boolean).join(' · '), cur = [x.current, x.tmd ? `ΤΜΔ ${x.tmd}` : ''].filter(Boolean).join(' · ');
          return alpha ? [x.name, x.n, t, x.decree, cur, x.history] : [x.n, x.name, t, x.decree, cur, x.history]; }) });
    }
    if (opt.tmd) apx.push({ title: 'Τάξις Μεγάλου Διδασκάλου', info: `${parts.tmd.length} Αδελφοί, από τον νεώτερο έως τον αρχαιότερο`,
      headers: ['Α/Α', 'Ονοματεπώνυμο', 'Τίτλος', 'Διάταγμα', 'Ημερομηνία εκδόσεως'], widths: [6, 32, 34, 12, 16], rows: parts.tmd.map((x) => [x.n, x.name, x.title, x.decree, fmtDate(x.date)]) });
    if (opt.officers) { const yy = ys.filter((y) => (parts.officers.get(y) || []).length);
      if (yy.length) apx.push({ title: `Μεγάλοι Αξιωματικοί — ${yearsLabel(yy, false)}`, info: 'Οι διορισμοί κάθε έτους, κατά τάξη προβαδίσματος',
        headers: ['Έτος', 'Τάξις', 'Αξίωμα', 'Ονοματεπώνυμο', 'Διάταγμα', 'Ημερομηνία'], widths: [7, 7, 33, 30, 10, 13], rows: yy.flatMap((y) => parts.officers.get(y).map((x, i) => [y, i + 1, x.office, x.name, x.no ? `${x.no}/${y}` : '', fmtDate(x.date)])) }); }
    apx.forEach((a, i) => { a.over = `ΠΑΡΑΡΤΗΜΑ ${LETTERS[i]}`; });

    // ── εξώφυλλο
    const front = [], cover = newSheet(front, 'epd-cover');
    const prov = decs.filter((d) => d.issuer !== 'ΕΜΣτΕ');
    const perYear = ys.map((y) => { const xs = decs.filter((d) => d.year === y && d.issuer === 'ΕΜΣτΕ'), nos = xs.filter((d) => d.no).map((d) => d.no);
      return [y, xs.length, nos.length ? `αρ. ${Math.min(...nos)}–${Math.max(...nos)}` : '']; }).filter((r) => r[1]);
    cover.innerHTML = `<div class="epd-cover-frame"><img src="${IMG.emblem}" alt=""><div class="epd-cover-org">ΕΘΝΙΚΗ ΜΕΓΑΛΗ ΣΤΟΑ ΤΗΣ ΕΛΛΑΔΟΣ</div><div class="epd-cover-sub">των Αρχαίων, Ελευθέρων και Αποδεκτών Τεκτόνων</div>
<div class="epd-cover-gm"><small>ΜΕΓΑΣ ΔΙΔΑΣΚΑΛΟΣ</small>${esc(BOOK_GM)}</div><div class="epd-cover-gs">ΜΕΓΑΛΗ ΓΡΑΜΜΑΤΕΙΑ</div><div class="epd-cover-rule"></div><h1${title.length > 1 ? '' : ' class="one"'}>${title.map(esc).join('<br>')}</h1><div class="epd-cover-years">${esc(label)}</div>
<div class="epd-cover-count">${decs.length} Διατάγματα${withFile.length !== decs.length ? ` · ${withFile.length} έγγραφα` : ''}</div>
<div class="epd-cover-toc"><b>ΠΕΡΙΕΧΟΜΕΝΑ</b><div>Ευρετήριο Διαταγμάτων <span>αριθμός, ημερομηνία, εκδότης, θέμα και περίληψη</span></div>
<div class="${perYear.length > 6 ? 'epd-cover-years2' : ''}">Διατάγματα της Μεγάλης Γραμματείας <span>${perYear.map(([y, n, r]) => `${y}: ${n}${r ? ` (${r})` : ''}`).join(' · ') || '—'}</span></div>
${prov.length ? `<div>Επαρχιακά Διατάγματα <span>${prov.length}, μετά τα Διατάγματα της Μεγάλης Γραμματείας</span></div>` : ''}
${apx.map((a) => `<div>${esc(a.over)} <span>${esc(a.title)}</span></div>`).join('')}</div>
<div class="epd-cover-foot">${esc(foot)}<small>Περιέχει: ${esc(label)}</small></div></div>`;
    await Promise.all([...cover.querySelectorAll('img')].map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; }))));
    // ── ευρετήριο Διαταγμάτων
    flow(front, { title: 'Ευρετήριο Διαταγμάτων', info: `${decs.length} Διατάγματα — πρώτα της Μεγάλης Γραμματείας${prov.length ? ` (${decs.length - prov.length}) και μετά τα Επαρχιακά (${prov.length})` : ''}· το κείμενο καθενός ακολουθεί, με την ίδια σειρά`,
      headers: ['Αριθμός', 'Ημερομηνία', 'Εκδότης', 'Θέμα και περίληψη'], widths: [10, 12, 16, 62],
      rows: decs.map((d) => [d.label, fmtDate(d.date), d.issuer, d.subject + (d.summary && d.summary !== d.subject ? ' — ' + d.summary : '') + (d.file ? '' : ' (χωρίς PDF στο αρχείο)')]) });
    if (document.fonts) await document.fonts.ready.catch(() => {});

    const { PDFDocument } = window.PDFLib;
    const out = await PDFDocument.load(await toPdf(front, 1, 'Εξώφυλλο και ευρετήριο'));
    const frontPages = out.getPageCount(), skipped = [];
    // ── τα Διατάγματα, αυτούσια
    let added = 0;
    for (const [i, d] of withFile.entries()) {
      onProgress(`Διατάγματα: ${i + 1} από ${withFile.length} (${d.label})…`);
      try {
        const bytes = await db.file(d.file);
        if (!bytes) throw new Error('λείπει το αρχείο');
        const src = await PDFDocument.load(bytes);
        for (const p of await out.copyPages(src, src.getPageIndices())) out.addPage(p);
        added++;
      } catch (e) { console.warn(d.label, e); skipped.push(d.label); }
    }
    // ── τα παραρτήματα, στο τέλος
    let apxPages = 0;
    if (apx.length) {
      const back = [];
      for (const a of apx) flow(back, a);
      const src = await PDFDocument.load(await toPdf(back, out.getPageCount() + 1, 'Παραρτήματα'));
      for (const p of await out.copyPages(src, src.getPageIndices())) out.addPage(p);
      apxPages = back.length;
    }
    onProgress('Ολοκλήρωση του βιβλίου…');
    const bytes = await out.save();
    return { blob: new Blob([bytes], { type: 'application/pdf' }), pages: out.getPageCount(), front: frontPages, decrees: added, appendix: apxPages, appendices: apx.map((a) => `${a.over}: ${a.title}`), skipped, label, title: plain };
  } finally { stage.remove(); }
}
