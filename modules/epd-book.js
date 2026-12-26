// 📕 Βιβλίο «ΕΠΕΤΗΡΙΔΑ ΚΑΙ ΔΙΑΤΑΓΜΑΤΑ» σε ένα PDF — για όλα τα έτη, για ένα έτος ή για επιλογή ετών.
// Σειρά: εξώφυλλο (τίτλος, τι περιέχει, «Επιμέλεια Εκδόσεως …») → περιεχόμενα και ευρετήριο Διαταγμάτων → Επετηρίδα
// (Μεγάλοι Αξιωματικοί κάθε έτους, Γενική Επετηρίδα, Τάξις Μεγάλου Διδασκάλου) → στο τέλος τα ίδια τα Διατάγματα (PDF).
// Οι σελίδες της Επετηρίδας στήνονται ως φύλλα Α4 και φωτογραφίζονται (html2canvas → jsPDF)· τα Διατάγματα προστίθενται
// αυτούσια με το pdf-lib. Όλα τοπικά (vendor/…)· καμία εξωτερική υπηρεσία.
import { db } from '../core/store.js';
import { esc, fmtDate } from '../core/util.js';
import { loadScript } from '../core/pdf.js';
import { IMG } from '../core/paper.js';

export const BOOK_EDITOR = 'Πσεβ. Αδ. Δημήτριος Σκιαδόπουλος';
export const BOOK_YEAR = 2026; // σταθερό έτος επιμέλειας (εντολή Μεγάλου Γραμματέως)· τα έτη του περιεχομένου γράφονται χωριστά
const A4 = { w: 794, h: 1123 }; // px στα 96 dpi

export const yearsLabel = (years, all) => {
  if (!years.length) return '';
  const ys = [...years].sort((a, b) => a - b);
  if (ys.length === 1) return `Έτος ${ys[0]}`;
  const run = ys.every((y, i) => !i || y === ys[i - 1] + 1);
  return run || all ? `Έτη ${ys[0]}–${ys[ys.length - 1]}` : `Έτη ${ys.join(', ')}`;
};

// parts: { years: [..], allYears: bool, officers: Map(έτος → [{office,name,no,date}]), roll: [...], tmd: [...], decrees: [...] }
// opt:   { general, tmd, officers, decrees } (ποιες ενότητες μπαίνουν)
export async function buildBook(parts, opt, onProgress = () => {}) {
  await Promise.all([loadScript('../vendor/html2canvas.min.js'), loadScript('../vendor/jspdf.umd.min.js'), loadScript('../vendor/pdf-lib.min.js')]);
  const year = BOOK_YEAR, label = yearsLabel(parts.years, parts.allYears);
  const stage = document.createElement('div');
  stage.className = 'epd-book-stage';
  document.body.appendChild(stage);
  const sheets = [];
  const sheet = (cls = '') => { const s = document.createElement('div'); s.className = 'epd-sheet ' + cls; stage.appendChild(s); sheets.push(s); return s; };
  const foot = `Επιμέλεια Εκδόσεως ${BOOK_EDITOR} ${year}`;
  try {
    // ── περιεχόμενα του βιβλίου
    const decs = opt.decrees ? parts.decrees : [];
    const secs = [];
    if (opt.officers) for (const y of [...parts.years].sort((a, b) => a - b)) if ((parts.officers.get(y) || []).length) secs.push({ title: `Μεγάλοι Αξιωματικοί έτους ${y}`, info: `${parts.officers.get(y).length} διορισμοί, κατά τάξη προβαδίσματος`,
      headers: ['Τάξις', 'Αξίωμα', 'Ονοματεπώνυμο', 'Διάταγμα', 'Ημερομηνία'], widths: [7, 36, 33, 11, 13], rows: parts.officers.get(y).map((x, i) => [i + 1, x.office, x.name, x.no ? `${x.no}/${y}` : '', fmtDate(x.date)]) });
    if (opt.general) secs.push({ title: 'Γενική Επετηρίδα Μεγάλων Αξιωματικών', info: `${parts.roll.length} Αδελφοί, από τον Νο 1 έως τον τελευταίο Πρώην Μεγάλο Αξιωματικό`,
      headers: ['Α/Α', 'Τίτλος αξιώματος', 'Ονοματεπώνυμο', 'Διάταγμα', 'Παλαιότερα αξιώματα και Διατάγματα'], widths: [6, 27, 22, 10, 35], rows: parts.roll.map((x) => [x.n, x.title, x.name, x.decree, x.history]) });
    if (opt.tmd) secs.push({ title: 'Τάξις Μεγάλου Διδασκάλου', info: `${parts.tmd.length} Αδελφοί, από τον νεώτερο έως τον αρχαιότερο`,
      headers: ['Α/Α', 'Ονοματεπώνυμο', 'Τίτλος', 'Διάταγμα', 'Ημερομηνία εκδόσεως'], widths: [6, 32, 34, 12, 16], rows: parts.tmd.map((x) => [x.n, x.name, x.title, x.decree, fmtDate(x.date)]) });
    if (decs.length) secs.push({ title: 'Ευρετήριο Διαταγμάτων', info: `${decs.length} Διατάγματα — το κείμενο καθενός ακολουθεί στο τέλος του βιβλίου, με την ίδια σειρά`,
      headers: ['Αριθμός', 'Ημερομηνία', 'Εκδότης', 'Θέμα και περίληψη'], widths: [10, 12, 16, 62], rows: decs.map((d) => [d.label, fmtDate(d.date), d.issuer, d.subject + (d.summary && d.summary !== d.subject ? ' — ' + d.summary : '') + (d.file ? '' : ' (χωρίς PDF στο αρχείο)')]) });

    // ── εξώφυλλο
    const cover = sheet('epd-cover');
    cover.innerHTML = `<div class="epd-cover-frame"><img src="${IMG.emblem}" alt=""><div class="epd-cover-org">ΕΘΝΙΚΗ ΜΕΓΑΛΗ ΣΤΟΑ ΤΗΣ ΕΛΛΑΔΟΣ</div><div class="epd-cover-sub">των Αρχαίων, Ελευθέρων και Αποδεκτών Τεκτόνων</div>
<div class="epd-cover-gs">ΜΕΓΑΛΗ ΓΡΑΜΜΑΤΕΙΑ</div><div class="epd-cover-rule"></div><h1>ΕΠΕΤΗΡΙΔΑ<br>ΚΑΙ ΔΙΑΤΑΓΜΑΤΑ</h1><div class="epd-cover-years">${esc(label)}</div>
<div class="epd-cover-toc"><b>ΠΕΡΙΕΧΟΜΕΝΑ</b>${secs.map((s) => `<div>${esc(s.title)} <span>${esc(s.info)}</span></div>`).join('')}${decs.length ? `<div>Διατάγματα <span>${decs.filter((d) => d.file).length} έγγραφα, αυτούσια, στο τέλος του βιβλίου</span></div>` : ''}</div>
<div class="epd-cover-foot">${esc(foot)}<small>Περιέχει: ${esc(label)}</small></div></div>`;
    await Promise.all([...cover.querySelectorAll('img')].map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; }))));

    // ── σελίδες πινάκων: γεμίζουμε γραμμή-γραμμή και αλλάζουμε φύλλο όταν ξεχειλίσει
    for (const s of secs) {
      let n = 0, body = null, sh = null;
      const open = () => {
        sh = sheet();
        sh.innerHTML = `<div class="epd-sheet-head"><span>ΕΠΕΤΗΡΙΔΑ ΚΑΙ ΔΙΑΤΑΓΜΑΤΑ · ${esc(label)}</span><span>ΕΜΣτΕ · Μεγάλη Γραμματεία</span></div><h2>${esc(s.title)}${n ? ' <small>(συνέχεια)</small>' : ''}</h2>${n ? '' : `<p class="epd-sheet-info">${esc(s.info)}</p>`}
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
    }
    sheets.forEach((s, i) => { const f = s.querySelector('.epd-sheet-foot'); if (f) f.textContent = `${foot}   ·   ${label}   ·   σελ. ${i + 1}`; });

    // ── φύλλα → PDF
    if (document.fonts) await document.fonts.ready.catch(() => {});
    const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', compress: true });
    pdf.setProperties({ title: `ΕΠΕΤΗΡΙΔΑ ΚΑΙ ΔΙΑΤΑΓΜΑΤΑ — ${label}`, author: `Μεγάλη Γραμματεία ΕΜΣτΕ — ${foot}` });
    for (const [i, s] of sheets.entries()) {
      onProgress(`Επετηρίδα: σελίδα ${i + 1} από ${sheets.length}…`);
      const c = await window.html2canvas(s, { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false, width: A4.w, height: A4.h, windowWidth: A4.w });
      if (i) pdf.addPage('a4');
      pdf.addImage(c.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, 210, 297);
    }
    // ── στο τέλος τα Διατάγματα, αυτούσια
    const { PDFDocument } = window.PDFLib;
    const out = await PDFDocument.load(pdf.output('arraybuffer'));
    const front = out.getPageCount(), skipped = [], withFile = decs.filter((d) => d.file);
    let added = 0;
    for (const [i, d] of withFile.entries()) {
      onProgress(`Διατάγματα: ${i + 1} από ${withFile.length} (${d.label})…`);
      try {
        const bytes = await db.file(d.file);
        if (!bytes) throw new Error('λείπει το αρχείο');
        const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
        for (const p of await out.copyPages(src, src.getPageIndices())) out.addPage(p);
        added++;
      } catch (e) { console.warn(d.label, e); skipped.push(d.label); }
    }
    onProgress('Ολοκλήρωση του βιβλίου…');
    const bytes = await out.save();
    return { blob: new Blob([bytes], { type: 'application/pdf' }), pages: out.getPageCount(), front, decrees: added, skipped, label };
  } finally { stage.remove(); }
}
