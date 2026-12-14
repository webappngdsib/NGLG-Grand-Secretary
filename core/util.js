// Μικρά κοινά εργαλεία: διαφυγή HTML, αναζήτηση χωρίς τόνους, ημερομηνίες, email, Excel.

export const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]);

// Αναζήτηση: χωρίς τόνους, ς=σ, και τα ελληνικά γράμματα που μοιάζουν με λατινικά ταυτίζονται (π.χ. «ΡAIX» = «PAIX»).
const ACC_FROM = 'άέήίόύώϊϋΐΰςαβεζηικμνορτυχ', ACC_TO = 'aehioyωiyiyσabezhikmnoptyx';
const ACC = Object.fromEntries([...ACC_FROM].map((c, i) => [c, ACC_TO[i]]));
export const fold = (v) => String(v ?? '').toLowerCase().replace(/./gu, (c) => ACC[c] || c);
export const foldName = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/ς/g, 'σ').trim();
export function matches(q, ...fields) {
  const hay = fold(fields.join(' ')), digits = fields.join(' ').replace(/\D/g, '');
  return fold(q).split(/\s+/).filter(Boolean).every((w) => hay.includes(w) || (/^\+?[\d\s-]{3,}$/.test(w) && digits.includes(w.replace(/\D/g, ''))));
}

export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const isoDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const parseIso = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
export const fmtDate = (s) => { const d = parseIso(s); return d ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` : (s || ''); };
export const addDays = (s, n) => { const d = parseIso(s); d.setDate(d.getDate() + n); return isoDate(d); };
export const DAYS = ['Κυριακή', 'Δευτέρα', 'Τρίτη', 'Τετάρτη', 'Πέμπτη', 'Παρασκευή', 'Σάββατο'];
export const MONTHS_GEN = ['Ιανουαρίου', 'Φεβρουαρίου', 'Μαρτίου', 'Απριλίου', 'Μαΐου', 'Ιουνίου', 'Ιουλίου', 'Αυγούστου', 'Σεπτεμβρίου', 'Οκτωβρίου', 'Νοεμβρίου', 'Δεκεμβρίου'];
export const dayStr = (s) => { const d = parseIso(s); return d ? `${DAYS[d.getDay()]} ${fmtDate(s)}` : (s || ''); };
export const longDate = (s) => { const d = parseIso(s); return d ? `${d.getDate()} ${MONTHS_GEN[d.getMonth()]} ${d.getFullYear()}` : (s || ''); };

export const OUTGOING_PROTOCOL_URL = 'https://drive.google.com/drive/folders/1kKR7v86jjs5QJE9-K5uUebvS6nZd9J03?usp=sharing';
export const outgoingProtocolBtn = (label = 'ΠΡΩΤΟΚΟΛΛΟ ΕΞΕΡΧΟΜΕΝΩΝ', cls = '') => `<a class="btn noprint${cls ? ' ' + cls : ''}" target="_blank" rel="noopener" href="${OUTGOING_PROTOCOL_URL}">${label}</a>`;
// Πράσινο κουμπί «Πρωτ ΜΓραμμ Εξερχόμενα» (φάκελος Drive του Πρωτοκόλλου Εξερχομένων της Μεγάλης Γραμματείας)
export const protocolGreenBtn = () => outgoingProtocolBtn('📂 Πρωτ ΜΓραμμ Εξερχόμενα', 'protogreen');
// Μεγάλη κάρτα-κουμπί με τη Γραμματέα (Νέο / Επεξεργασία Διατάγματος): να μη χάνεται το Πρωτόκολλο Εξερχομένων σε κανένα μέγεθος οθόνης
const SECRETARY_SVG = `<svg class="proto-secretary" viewBox="0 0 96 96" width="96" height="96" aria-hidden="true" focusable="false">
<defs><clipPath id="psClip"><circle cx="48" cy="48" r="46"/></clipPath></defs>
<circle cx="48" cy="48" r="46" fill="#dcfce7" stroke="#15803d" stroke-width="2"/>
<g clip-path="url(#psClip)">
<path d="M29 46c0-17 8-27 19-27s19 10 19 27v20c-5 3-10 4-15 4h-8c-5 0-10-1-15-4z" fill="#5b3a26"/>
<rect x="43" y="53" width="10" height="11" rx="3" fill="#efc3a0"/>
<path d="M20 98c0-20 12-33 28-33s28 13 28 33z" fill="#166534"/>
<path d="M41 65l7 11 7-11z" fill="#fff"/>
<ellipse cx="48" cy="42" rx="12" ry="14" fill="#f6d2b5"/>
<path d="M35 40c1-11 7-16 14-16 7 0 12 6 13 13-7-1-12-4-15-9-2 6-6 10-12 12z" fill="#5b3a26"/>
<circle cx="43.5" cy="43" r="1.7" fill="#1f2937"/><circle cx="52.5" cy="43" r="1.7" fill="#1f2937"/>
<path d="M44 49.5q4 3 8 0" stroke="#b45309" stroke-width="1.6" fill="none" stroke-linecap="round"/>
<g transform="rotate(-12 66 78)"><rect x="54" y="68" width="28" height="21" rx="2" fill="#f59e0b"/><path d="M54 70h10l3-4h-11a2 2 0 0 0-2 2z" fill="#d97706"/><rect x="58" y="75" width="18" height="2.4" rx="1" fill="#fff7ed"/><rect x="58" y="80" width="13" height="2.4" rx="1" fill="#fff7ed"/></g>
<circle cx="57" cy="84" r="4" fill="#f6d2b5"/>
</g></svg>`;
export const protocolSecretaryBtn = () => `<a class="btn noprint protogreen proto-hero" target="_blank" rel="noopener" href="${OUTGOING_PROTOCOL_URL}">${SECRETARY_SVG}<span class="proto-hero-text"><span class="proto-hero-bubble">Εδώ είναι τα πρωτόκολλα! 👋</span><b class="proto-hero-title">📂 Πρωτ ΜΓραμμ Εξερχόμενα</b><span class="proto-hero-sub">Πρωτόκολλο Εξερχομένων της Μεγάλης Γραμματείας — πατήστε για να ανοίξει ο φάκελος</span></span><span class="proto-hero-arrow" aria-hidden="true">➜</span></a>`;

export const EMAIL_RE = /^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/;
export const splitEmails = (s) => String(s || '').split(/[\s,;]+/).filter(Boolean);
export const validEmails = (s) => splitEmails(s).filter((e) => EMAIL_RE.test(e));

export const grUpper = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().normalize('NFC');

// Σύνδεσμοι στο κείμενο: [λέξη](https://…) (και www.… / mailto:…) → η λέξη γίνεται σύνδεσμος· γυμνά https://… / www.… → σύνδεσμοι.
// Κοινός tokenizer για έντυπο/PDF (linkify), απλό κείμενο (linkPlain) και Word.
export const LINK_RE = /\[([^\]\n]+)\]\(\s*((?:https?:\/\/|www\.|mailto:)[^\s()<>"]+)\s*\)|(https?:\/\/[^\s<>"]+|www\.[^\s<>"]+)/gi;
export const linkHref = (u) => (/^(https?:|mailto:)/i.test(u) ? u : 'https://' + u);
// → [{ text }] ή [{ text, href, raw }] (raw: ο γυμνός σύνδεσμος· trail: σημεία στίξης μετά από γυμνό σύνδεσμο)
export function linkTokens(text) {
  const s = String(text ?? ''), out = [];
  let last = 0, m;
  LINK_RE.lastIndex = 0;
  while ((m = LINK_RE.exec(s))) {
    if (m.index > last) out.push({ text: s.slice(last, m.index) });
    last = LINK_RE.lastIndex;
    if (m[1]) { out.push({ text: m[1], href: linkHref(m[2]) }); continue; }
    let raw = m[3], trail = '';
    while (raw && '.,;:!?)]}'.includes(raw.slice(-1))) { trail = raw.slice(-1) + trail; raw = raw.slice(0, -1); }
    out.push({ text: raw, href: linkHref(raw), raw: true });
    if (trail) out.push({ text: trail });
  }
  if (last < s.length) out.push({ text: s.slice(last) });
  return out;
}
// HTML (όλα τα υπόλοιπα escaped)· links=false → μόνο η λέξη/ο σύνδεσμος ως κείμενο
export function linkify(text, { links = true } = {}) {
  return linkTokens(text).map((t) => (t.href && links ? `<a href="${esc(t.href)}" target="_blank" rel="noopener noreferrer">${esc(t.text)}</a>` : esc(t.text))).join('');
}
// Απλό κείμενο (email χωρίς HTML, WhatsApp): [ΔΗΛΩΣΗ](https://…) → «ΔΗΛΩΣΗ (https://…)»
export const linkPlain = (text) => linkTokens(text).map((t) => (t.href && !t.raw ? `${t.text} (${t.href})` : t.text)).join('');

export function download(name, data, type = 'application/octet-stream') {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export const safeFileName = (s) => String(s || '').replace(/[\\/:*?"<>|\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();

// Λατινικό όνομα αρχείου (ELOT 743 απλοποιημένο) — για WhatsApp/κοινοποίηση, όπου τα ελληνικά ονόματα αρχείων αλλοιώνονται
const GR1 = { α: 'a', β: 'v', γ: 'g', δ: 'd', ε: 'e', ζ: 'z', η: 'i', θ: 'th', ι: 'i', κ: 'k', λ: 'l', μ: 'm', ν: 'n', ξ: 'x', ο: 'o', π: 'p', ρ: 'r', σ: 's', ς: 's', τ: 't', υ: 'y', φ: 'f', χ: 'ch', ψ: 'ps', ω: 'o' };
const GR2 = { αι: 'ai', ει: 'ei', οι: 'oi', υι: 'yi', ου: 'ou', μπ: 'b', ντ: 'nt', γκ: 'g', γγ: 'ng', γχ: 'nch', ευ: 'ef', αυ: 'af' };
function latinWord(w) {
  const lower = w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  let out = '';
  for (let i = 0; i < lower.length;) {
    const two = lower.slice(i, i + 2);
    if (GR2[two]) { out += GR2[two]; i += 2; } else { out += GR1[lower[i]] ?? lower[i]; i += 1; }
  }
  const upper = w === w.toUpperCase() && w.toLowerCase() !== w.toUpperCase();
  return upper ? out.toUpperCase() : (w[0] !== w[0].toLowerCase() ? out.charAt(0).toUpperCase() + out.slice(1) : out);
}
export const latinFileName = (s) => safeFileName(String(s || '').replace(/[\u0370-\u03ff\u1f00-\u1fff]+/g, latinWord)).replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim();

// Excel (SheetJS, μέσα στην εφαρμογή: vendor/xlsx.full.min.js · φορτώνεται μόνο όταν χρειαστεί)
let xlsxLib;
export async function XLSX() {
  if (xlsxLib) return xlsxLib;
  await new Promise((ok, bad) => {
    const s = Object.assign(document.createElement('script'), { src: new URL('../vendor/xlsx.full.min.js', import.meta.url).href, onload: ok, onerror: () => bad(new Error('Δεν φορτώθηκε η βιβλιοθήκη Excel.')) });
    document.head.appendChild(s);
  });
  return (xlsxLib = window.XLSX);
}
export async function exportXlsx(fileName, sheetName, headers, rows, widths) {
  const X = await XLSX();
  const ws = X.utils.aoa_to_sheet([headers, ...rows.map((r) => r.map((v) => v ?? ''))]);
  if (widths) ws['!cols'] = widths.map((w) => ({ wch: w }));
  ws['!freeze'] = { xSplit: 0, ySplit: 1 };
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  X.writeFile(wb, fileName);
}
export async function readXlsx(file) {
  const X = await XLSX();
  const wb = X.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  return wb.SheetNames.map((n) => ({ name: n, rows: X.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '', raw: false, dateNF: 'yyyy-mm-dd' }) }));
}

export const sortBy = (arr, ...keys) => [...arr].sort((a, b) => {
  for (const k of keys) {
    const f = typeof k === 'function' ? k : (x) => x[k];
    const x = f(a), y = f(b);
    if (x === y) continue;
    if (typeof x === 'number' && typeof y === 'number') return x - y;
    return String(x ?? '').localeCompare(String(y ?? ''), 'el', { numeric: true });
  }
  return 0;
});

// Επικόλληση από Excel: γραμμές με στηλοθέτες (Tab) — τα κελιά με εισαγωγικά μπορεί να έχουν αλλαγές γραμμής
export function parsePasted(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  const t = String(text || '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"' && cell === '') q = true;
    else if (c === '\t') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => String(x).trim()));
}
