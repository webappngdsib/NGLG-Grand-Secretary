// Ανάγνωση μόνο. Το PDF δημιουργείται στη συσκευή από το συγκεκριμένο αποτέλεσμα
// αναζήτησης. Δεν καλούμε τη λίστα παραληπτών του ΣΓΥ ούτε το πρωτόκολλο.
import { db } from '../core/store.js';
import { fmtDate, longDate, safeFileName, today } from '../core/util.js';
import { memberTitle, noContact } from '../core/pickers.js';
import { letterClosing, signerProfile } from '../core/paper.js';
import { loadScript } from '../core/pdf.js';

const clean = s => String(s ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
const categories = {
  'Εξ αξιώματος': { label: 'Εξ αξιώματος', color: '#b51624' },
  'Αιρετά': { label: 'Αιρετός', color: '#104bb0' },
  'Διορισμένα': { label: 'Διορισμένος', color: '#07582e' },
};

// Μόνο επιβεβαιωμένη σύνδεση με το Μητρώο. Διατηρούμε την αρχική γραφή ακόμη
// και σε μη τυπικές διευθύνσεις, χωρίς να τις μετατρέπουμε σε παραπλανητικά mailto.
function contact(m) {
  const record = m.member_id ? db.get('member_registry', m.member_id) : null;
  const available = record && !noContact(record);
  const title = memberTitle(record);
  const mobile = available ? clean(record.mobile) : '';
  const email = available ? clean(record.email) : '';
  const digits = mobile.replace(/[\s().-]/g, '');
  const tel = /^\+?\d{6,15}$/.test(digits) ? 'tel:' + digits : '';
  const mail = /^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email) ? 'mailto:' + email : '';
  return {
    title: title && title !== 'Αδ.' ? title : clean(record?.title) || title,
    name: clean([m.surname, m.first_name].join(' ')), mobile, email, tel, mail,
    category: categories[m.category]?.label || m.category, color: categories[m.category]?.color || ink,
    elected: m.category === 'Αιρετά', exOfficio: m.category === 'Εξ αξιώματος',
  };
}

const fonts = [
  ['NotoSans-Regular-el.ttf', 'Sans', 'normal'],
  ['NotoSans-Bold-el.ttf', 'Sans', 'bold'],
  ['NotoSerif-Bold-el.ttf', 'Serif', 'bold'],
];
// Ο ίδιος θυρεός σε JPEG, για να τον ενσωματώνουμε χωρίς αποκωδικοποίηση PNG στο κινητό.
const crestPath = 'img/greet_emblem.jpg';
async function bytes(path, signal) {
  const response = await fetch(new URL('../' + path, import.meta.url), { signal });
  if (!response.ok) throw new Error('Δεν φορτώθηκε το αρχείο ' + path);
  return new Uint8Array(await response.arrayBuffer());
}
async function fontData([file], signal) {
  const data = await bytes('fonts/' + file, signal);
  let raw = '';
  for (let i = 0; i < data.length; i += 0x4000) raw += String.fromCharCode(...data.subarray(i, i + 0x4000));
  return btoa(raw);
}

// Μόνο σταθεροί πόροι. Το έγγραφο και τα στοιχεία κάθε αναζήτησης μένουν τοπικά στη συνάρτηση.
let assets;
async function resources() {
  if (assets) return assets;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    assets = Promise.all([bytes(crestPath, controller.signal), Promise.all(fonts.map(f => fontData(f, controller.signal))),
      loadScript('../vendor/jspdf.umd.min.js', 20000)]);
    return await assets;
  } catch (err) {
    controller.abort();
    assets = null;
    throw err;
  } finally { clearTimeout(timer); }
}

const ink = '#142f51', muted = '#465c71', gold = '#906523', rule = '#bd9759';
const margin = 31, bottom = 795, closingHeight = 82, nextTop = 111;
const column = [6, 29, 94, 233, 308, 374];
const headings = ['Α/Α', 'Τίτλος', 'Ονοματεπώνυμο', 'Κατηγορία', 'Τηλέφωνο', 'Ηλεκτρονική διεύθυνση'];

// Ισορροπημένες σελίδες. Αφαιρούμε από το διαθέσιμο ύψος της τελευταίας
// την αποφώνηση, ώστε να συνυπάρχει πάντα με τουλάχιστον μία εγγραφή.
function pagesFor(n, firstTop) {
  const first = bottom - firstTop, next = bottom - nextTop;
  let pages = 1;
  while (n > Math.floor((first - (pages === 1 ? closingHeight : 0)) / 17.5) +
    Math.max(0, pages - 2) * Math.floor(next / 17.5) +
    (pages > 1 ? Math.floor((next - closingHeight) / 17.5) : 0)) pages++;
  const space = Array.from({ length: pages }, (_, i) => (i ? next : first) - (i === pages - 1 ? closingHeight : 0));
  const counts = space.map(() => 0);
  for (let j = 0; j < n; j++) {
    const i = space.reduce((best, h, k) => h / (counts[k] + 1) > space[best] / (counts[best] + 1) ? k : best, 0);
    counts[i]++;
  }
  return { counts, step: Math.min(22, ...space.map((h, i) => h / counts[i])) };
}

export async function directoryLetter({ rows, subject, filters, order, meeting, period, category, committee }) {
  if (!rows.length) throw new Error('Δεν υπάρχουν μέλη για εξαγωγή.');
  const entries = rows.map(contact), date = today();
  const org = clean(db.setting('organization_name')), founded = clean(db.setting('founded_year'));
  const master = [db.setting('grand_master_title'), db.setting('grand_master_name')].filter(Boolean).join(' · ');
  const signer = signerProfile(), closing = letterClosing({});
  const missing = entries.some(r => !r.title || !r.email || !r.mobile);
  const check = entries.filter(r => r.email && !r.mail).length;
  const [emblem, files] = await resources();
  const doc = new window.jspdf.jsPDF({ unit: 'pt', format: 'a4', compress: true, putOnlyUsedFonts: true });
  fonts.forEach(([file, family, style], i) => {
    doc.addFileToVFS(file, files[i]);
    doc.addFont(file, family, style);
  });
  doc.setLanguage('el-GR');
  doc.setProperties({ title: clean(subject), author: org, subject: ['Μεγάλη Γραμματεία', 'ΣΓΥ', ...filters].join(' · ') });
  const right = doc.internal.pageSize.getWidth() - margin, width = right - margin;
  const font = (size, face) => doc.setFont(face === 'serif' ? 'Serif' : 'Sans', face ? 'bold' : 'normal').setFontSize(size);
  // Ίδιες συντεταγμένες για το PDF και την προεπισκόπηση στην εφαρμογή.
  // Δεν απαιτείται ενσωματωμένος αναγνώστης PDF στο κινητό.
  const sheets = [];
  function svg(tag, attrs, content) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, v] of Object.entries(attrs)) node.setAttribute(key, v);
    if (content) node.textContent = content;
    if (tag === 'svg') sheets.push(node);
    else sheets[sheets.length - 1].append(node);
  }
  function sheet() {
    const page = doc.internal.pageSize;
    svg('svg', { viewBox: `0 0 ${page.getWidth()} ${page.getHeight()}`, role: 'img',
      'aria-label': `Επιστολή ΣΓΥ, σελίδα ${sheets.length + 1}` });
  }
  // Ένα κελί, μία γραμμή. Οι μεγάλες διευθύνσεις χωρούν χωρίς αποκοπή.
  function text(value, x, y, size, face = '', color = ink, max = width, align = 'left', href = '') {
    const s = clean(value) || '—';
    font(size, face);
    const original = doc.getTextWidth(s) || 1;
    const fitted = Math.min(size, Math.max(7.5, size * max / original));
    const w = original * fitted / size, scale = Math.min(1, max / w);
    const left = x - Math.min(w, max) * (align === 'center' ? 0.5 : align === 'right' ? 1 : 0);
    doc.setFontSize(fitted).setTextColor(color).text(s, left, y, { horizontalScale: scale });
    svg('text', { x: left, y, fill: color, 'font-family': face === 'serif' ? 'SgySerif' : 'SgySans',
      'font-weight': face ? 700 : 400, 'font-size': fitted, textLength: w * scale, lengthAdjust: 'spacingAndGlyphs' }, s);
    if (href) doc.link(left, y - fitted, w * scale, fitted + 3, { url: href });
  }
  function ruleAt(y, color = rule, weight = 0.8, x1 = margin, x2 = right) {
    doc.setDrawColor(color).setLineWidth(weight).line(x1, y, x2, y);
    svg('line', { x1, x2, y1: y, y2: y, stroke: color, 'stroke-width': weight });
  }
  function band(y, height, fill) {
    doc.setFillColor(fill).rect(margin, y, width, height, 'F');
    svg('rect', { x: margin, y, width, height, fill });
  }
  function crest(x, y, h) {
    doc.addImage(emblem, 'JPEG', x, y, h * 400 / 415, h, 'emblem');
    svg('image', { x, y, width: h * 400 / 415, height: h, href: crestPath });
  }
  function field(label, content, y, size, face, color) {
    text(label, margin, y, 9.4, 'bold', gold, 46);
    font(size, face);
    const lines = doc.splitTextToSize(clean(content), width - 55);
    for (const line of lines) {
      text(line, margin + 52, y, size, face, color, width - 52);
      y += size * 1.4;
    }
    return y;
  }
  function firstPage() {
    crest(margin + 2, 25, 74);
    const center = margin + width / 2 + 39;
    text(org, center, 48, 17.5, 'serif', ink, width - 90, 'center');
    if (founded) text('Έτος Ιδρύσεως ' + founded, center, 67, 10, 'bold', gold, width - 90, 'center');
    if (master) text(master, center, 85, 10.2, '', ink, width - 90, 'center');
    ruleAt(107, ink, 1.4);
    ruleAt(110);
    text('ΜΕΓΑΛΗ ΓΡΑΜΜΑΤΕΙΑ', margin, 127, 10, 'bold');
    text('Αθήνα, ' + longDate(date), right, 127, 9.6, '', muted, 210, 'right');
    let y = field('Θέμα', subject, 155, 14, 'serif', ink);
    y = field('Φίλτρα', filters.join('  ·  ') || 'Όλα τα μέλη', y, 9.8, '', muted);
    text('Αγαπητοί Αδελφοί,', margin, y + 9, 10.5);
    text('Σας διαβιβάζουμε τον κατάλογο επικοινωνίας του Συμβουλίου Γενικών Υποθέσεων' +
      (period ? ' για την περίοδο ' + period : '') + '.', margin, y + 24, 10.3);
    return y + 74;
  }
  function continuation() {
    crest(margin, 22, 39);
    text('ΜΕΓΑΛΗ ΓΡΑΜΜΑΤΕΙΑ  ·  ΣΓΥ', margin + 49, 34, 9, 'bold', gold);
    text(subject, margin + 49, 53, 12.5, 'serif', ink, width - 50);
    text(fmtDate(date), right, 34, 9, '', muted, 110, 'right');
    ruleAt(65);
  }
  function tableHeader(top) {
    const total = entries.length === 1 ? '1 μέλος' : entries.length + ' μέλη';
    text(total + '   ·   Παρουσιολόγιο ' + fmtDate(meeting), margin, top - 29, 9, 'bold', ink, 259);
    text('Ταξινόμηση · ' + order, right, top - 29, 8.4, '', muted, width - 264, 'right');
    band(top - 21, 21, ink);
    headings.forEach((label, i) => text(label, margin + column[i], top - 7, 8.2, 'bold', '#ffffff', (column[i + 1] || width) - column[i] - 4));
  }
  function row(r, index, top, step) {
    if (index % 2) band(top, step, '#f1f5f9');
    ruleAt(top + step, '#d6e0ea', 0.4);
    const x = i => margin + column[i], y = top + step / 2 + 3;
    if (r.exOfficio) {
      doc.setDrawColor(r.color).setLineWidth(0.6).rect(margin + 0.3, top + 0.4, width - 0.6, step - 0.8);
      svg('rect', { x: margin + 0.3, y: top + 0.4, width: width - 0.6, height: step - 0.8, fill: 'none', stroke: r.color, 'stroke-width': 0.6 });
    }
    text(index + 1, x(0), y, 8.1, '', muted, 19);
    text(r.title, x(1), y, 8.4, '', ink, 61);
    text(r.name, x(2), y, r.elected ? 9.7 : 9, 'bold', r.color, 134);
    text(r.category, x(3), y, r.elected ? 9.2 : 8.5, 'bold', r.color, 71);
    text(r.mobile, x(4), y, 9, '', ink, 61, 'left', r.tel);
    text(r.email, x(5), y, 8.6, '', ink, width - column[5] - 10, 'left', r.mail);
    if (r.email && !r.mail) text('*', right - 9, y, 9, 'bold', gold);
  }
  function endOfLetter(top) {
    if (missing) text('Η παύλα δηλώνει μη διαθέσιμο στοιχείο.', margin, top + 15, 8.4, '', muted);
    if (check) text('* Η διεύθυνση χρειάζεται επιβεβαίωση.', margin, top + (missing ? 28 : 15), 8.4, '', muted);
    const x = right - 140;
    text(closing, x, top + 24, 9.8, '', ink, 278, 'center');
    ruleAt(top + 38, rule, 0.7, x - 72, x + 72);
    text(signer.name, x, top + 54, 9.6, 'bold', ink, 278, 'center');
    text(signer.title, x, top + 70, 10.4, 'serif', ink, 278, 'center');
  }
  sheet();
  const first = firstPage();
  if (first > bottom - closingHeight - 22) throw new Error('Πολύ μεγάλο κείμενο φίλτρων.');
  const { counts, step } = pagesFor(entries.length, first);
  let index = 0;
  counts.forEach((length, i) => {
    if (i) { doc.addPage(); sheet(); continuation(); }
    const top = i ? nextTop : first;
    tableHeader(top);
    for (let k = 0; k < length; k++, index++) row(entries[index], index, top + k * step, step);
    if (i === counts.length - 1) endOfLetter(top + length * step);
    ruleAt(804);
    text('Μεγάλη Γραμματεία  ·  Για εσωτερική χρήση', margin, 820, 8.4, '', muted);
    text(`Σελίδα ${i + 1} από ${counts.length}`, right, 820, 8.4, 'bold', ink, 110, 'right');
  });
  const notice = [missing ? 'Η παύλα δηλώνει μη διαθέσιμο στοιχείο.' : '',
    check === 1 ? 'Μία διεύθυνση με αστερίσκο χρειάζεται έλεγχο.' :
      check ? `${check} διευθύνσεις με αστερίσκο χρειάζονται έλεγχο.` : ''].filter(Boolean).join(' ');
  const name = safeFileName(['ΣΓΥ', 'Επιστολή', committee, category, date, entries.length].filter(Boolean).join('_')) + '.pdf';
  return { blob: doc.output('blob'), name, notice, sheets };
}
