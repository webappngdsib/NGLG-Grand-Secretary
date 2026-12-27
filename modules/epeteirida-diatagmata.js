// 📚 ΕΠΕΤΗΡΙΔΑ ΚΑΙ ΔΙΑΤΑΓΜΑΤΑ — αφιερωμένη σελίδα της Μεγάλης Γραμματείας (πλακίδιο 28· δουλεύει και αυτόνομα με ?solo=1).
// Τέσσερις ενότητες, όλες από τους ίδιους πίνακες της βάσης (τίποτε δεν αντιγράφεται):
//   1. Διατάγματα      — το αρχείο PDF (πίνακας «decree_archive», αρχεία files/decrees/archive/…) μαζί με όσα εκδόθηκαν από την εφαρμογή
//                        («decree_documents»)· δυναμικά φίλτρα ανά έτος / εκδότη, αριθμός, περίληψη, και οι Αδελφοί του Μητρώου που αφορά.
//   2. ΜΑΞ ανά έτος    — οι διορισμοί Μεγάλων Αξιωματικών κάθε έτους, κατά τάξη προβαδίσματος («member_degrees_offices»).
//   3. Γενική Επετηρίδα — μία γραμμή ανά Αδελφό, από τον Νο 1 έως τον τελευταίο Πρώην Μεγάλο Αξιωματικό («epeteirida», κατά Α/Α).
//   4. Τάξις Μεγάλου Διδασκάλου — από τον νεώτερο έως τον αρχαιότερο, με κινητό, email και το Διάταγμά του (αριθμός, ημερομηνία).
import { db } from '../core/store.js';
import { module, bind, toast, href } from '../core/app.js';
import { esc, fold, sortBy, exportXlsx, today, fmtDate, download } from '../core/util.js';
import { canonicalId, person, deceasedMark } from '../core/people.js';
import { reportPaper, printPaper } from '../core/paper.js';
import { precedenceOf } from './decree-catalog.js';
import { historyDetails, historyText } from './office-history.js';
import { buildBook, yearsLabel, bookTitle, BOOK_EDITOR, BOOK_YEAR, BOOK_GM } from './epd-book.js';

export const EPD_PATH = '/epeteirida-diatagmata';
const TABS = [['dec', '📄 Διατάγματα'], ['max', '🏛 ΜΑΞ ανά έτος'], ['gen', '📜 Γενική Επετηρίδα'], ['tmd', '⭐ Τάξις Μεγάλου Διδασκάλου'], ['book', '📕 Βιβλίο PDF']];
const T = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const num = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
const GL = 'ΕΜΣτΕ';
const isProvRow = (o) => /^Επαρχιακό/.test(T(o.notes));
const nameOf = (r) => { const p = r.member_id ? person(r.member_id) : null; return p ? `${T(p.member.surname)} ${T(p.member.first_name)}` : T(r.full_name); };

// ---------------------------------------------------------------- δεδομένα
// Όλα τα Διατάγματα: το αρχείο PDF + όσα εκδόθηκαν από την εφαρμογή (ένα ανά αριθμό / έτος / εκδότη)
export function allDecrees() {
  const out = db.all('decree_archive').map((a) => ({ key: 'a' + a.id, no: num(a.decree_no), year: num(a.decree_year), date: a.decree_date || '', issuer: a.issuer || GL,
    subject: T(a.subject), summary: T(a.summary), file: a.file || '', note: T(a.note), app_id: null, drive: '' }));
  const byKey = new Map(out.filter((d) => d.issuer === GL && d.no).map((d) => [`${d.no}/${d.year}`, d]));
  for (const d of db.all('decree_documents')) {
    const no = num(d.decree_no), year = num(d.decree_year);
    if (!no) continue;
    const hit = byKey.get(`${no}/${year}`);
    if (hit) { hit.app_id = d.id; hit.drive = d.drive_pdf || ''; if (!hit.date) hit.date = d.decree_date || ''; continue; }
    // ίδια μορφή με το αρχείο: θέμα «ΟΝΟΜΑΤΕΠΩΝΥΜΟ ΑΞΙΩΜΑ» (ο τίτλος του εγγράφου χωρίς πρωτόκολλο και αριθμό)· αλλιώς το «Περί»
    const fromTitle = T(String(d.drive_title || '').replace(/^\s*\d+\s*-\s*ΔΙΑΤΑΓΜΑ\s+\d+\s+\d{4}\s*/i, '')), subject = /[Α-ΩA-Z]{3}/.test(fromTitle) ? fromTitle : T(d.recipient_name ? `${d.matter || ''} — ${d.recipient_name}` : d.matter || d.subject);
    out.push({ key: 'd' + d.id, no, year, date: d.decree_date || '', issuer: GL, subject, summary: subject, file: '', note: '', app_id: d.id, drive: d.drive_pdf || '' });
  }
  return sortBy(out, (d) => -(d.year || 0), (d) => (d.date ? -Number(d.date.replace(/-/g, '')) : 0), (d) => -(d.no || 0));
}
// Οι Αδελφοί που αφορά ένα Διάταγμα: ιστορικό αξιωμάτων + Επετηρίδα (ανώτατο αξίωμα ή Τάξις ΜΔ) με τον ίδιο αριθμό / έτος
let relMemo = { head: undefined, map: null };
function relIndex() {
  if (relMemo.map && relMemo.head === db.head) return relMemo.map;
  const m = new Map(), add = (k, r, what) => {
    const id = r.member_id ? canonicalId(r.member_id) : null, name = nameOf(r), uk = id ? 'm' + id : 'n' + fold(name);
    if (!name) return;
    const xs = m.get(k) || m.set(k, new Map()).get(k);
    if (!xs.has(uk)) xs.set(uk, { id, name, what: T(what) });
  };
  for (const o of db.all('member_degrees_offices')) if (num(o.decree_no)) add(`${isProvRow(o) ? 'P' : 'G'}${num(o.decree_no)}/${num(o.decree_year)}`, o, o.office || o.degree);
  for (const e of db.all('epeteirida')) {
    if (num(e.decree_no)) add(`G${num(e.decree_no)}/${num(e.decree_year)}`, e, e.rank || e.title);
    const t = /(\d+)\s*\/\s*(\d{4})/.exec(T(e.tmd_decree));
    if (Number(e.tmd) && t) add(`G${Number(t[1])}/${t[2]}`, e, 'Τάξις Μεγάλου Διδασκάλου');
  }
  relMemo = { head: db.head, map: m };
  return m;
}
export const decreeMembers = (d) => (d.no ? [...(relIndex().get(`${d.issuer === GL ? 'G' : 'P'}${d.no}/${d.year}`) || new Map()).values()] : []);
const decreeLabel = (d) => (d.no ? `${d.no}/${d.year || '—'}` : `χ.α./${d.year || '—'}`);
const dateOfDecree = (no, year) => { const d = allDecrees().find((x) => x.issuer === GL && x.no === no && x.year === year); return d ? d.date : ''; };

// ΜΑΞ ανά έτος: οι διορισμοί (όχι «Πρώην», όχι Επαρχιακά) του έτους, κατά τάξη προβαδίσματος
export function officersByYear() {
  const m = new Map();
  for (const o of db.all('member_degrees_offices')) {
    const y = num(o.decree_year), office = T(o.office);
    if (!y || !office || /^Πρώην/.test(office) || isProvRow(o) || o.record_type === 'historical') continue;
    (m.get(y) || m.set(y, []).get(y)).push({ o, office, name: nameOf(o), id: o.member_id ? canonicalId(o.member_id) : null, prec: precedenceOf(office) ?? 9999, no: num(o.decree_no), date: o.valid_from || '' });
  }
  for (const [y, xs] of m) m.set(y, sortBy(xs, 'prec', (x) => x.no || 9e9, (x) => x.o.id));
  return m;
}
// Γενική Επετηρίδα: μία γραμμή ανά Αδελφό (η ανώτερη)
export function generalRoll() {
  const seen = new Set(), out = [];
  for (const e of sortBy(db.all('epeteirida').filter((r) => T(r.full_name)), (r) => num(r.aa) || 9e9, 'id')) {
    const id = e.member_id ? canonicalId(e.member_id) : null, k = id ? 'm' + id : 'n' + fold(T(e.full_name));
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ e, id, name: nameOf(e), former: /^Πρώην/.test(T(e.title)), decree: num(e.decree_no) ? `${num(e.decree_no)}/${num(e.decree_year) || '—'}` : num(e.decree_year) ? String(num(e.decree_year)) : '' });
  }
  // διάταξη: αύξουσα ιεραρχία αξιώματος (τάξη προβαδίσματος του τίτλου) και, μέσα στο ίδιο αξίωμα, από τον νεώτερο προς τον αρχαιότερο
  // (κατά έτος και αριθμό Διατάγματος)· τίτλοι εκτός καταλόγου μένουν στο τέλος, με τη σειρά του πίνακα
  const prec = (x) => precedenceOf(T(x.e.title)) ?? precedenceOf(T(x.e.rank)) ?? 9999;
  return sortBy(out, prec, (x) => -(num(x.e.decree_year) * 1000 + num(x.e.decree_no)), (x) => num(x.e.aa) || 9e9).map((x, i) => ({ ...x, n: i + 1 }));
}
// Τάξις Μεγάλου Διδασκάλου: από τον νεώτερο έως τον αρχαιότερο (κατά ημερομηνία του Διατάγματος)
export function tmdRoll() {
  const seen = new Set(), out = [];
  for (const e of db.all('epeteirida').filter((r) => Number(r.tmd) && T(r.full_name))) {
    const id = e.member_id ? canonicalId(e.member_id) : null, k = id ? 'm' + id : 'n' + fold(T(e.full_name));
    if (seen.has(k)) continue;
    seen.add(k);
    const t = /(\d+)\s*\/\s*(\d{4})/.exec(T(e.tmd_decree)), no = t ? Number(t[1]) : 0, year = t ? Number(t[2]) : 0, p = id ? person(id) : null;
    out.push({ e, id, p, name: nameOf(e), no, year, decree: t ? `${no}/${year}` : T(e.tmd_decree), date: t ? dateOfDecree(no, year) : '', mobile: p ? p.mobile || '' : '', email: p ? p.email || '' : '' });
  }
  return sortBy(out, (x) => (x.date ? -Number(x.date.replace(/-/g, '')) : x.year ? -(x.year * 10000) : 1), (x) => -(x.no || 0), (x) => num(x.e.aa) || 9e9).map((x, i) => ({ ...x, n: i + 1 }));
}

// ---------------------------------------------------------------- σελίδα
const link = (x, print) => (x.id && !print ? `<a href="#/members/${x.id}">${esc(x.name)}</a>${deceasedMark(person(x.id)?.member)}` : esc(x.name));
const chips = (name, items, cur) => `<div class="epd-chips" role="group">${items.map(([v, l, n]) => `<button type="button" class="chipbtn${String(v) === String(cur) ? ' on' : ''}" data-${name}="${esc(v)}">${esc(l)}${n != null ? ` <small>(${n})</small>` : ''}</button>`).join('')}</div>`;
const tbl = (cls, headers, rows, empty) => `<table class="epd-table ${cls}"><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map((r) => `<tr${r.cls ? ` class="${r.cls}"` : ''}>${r.map((c, i) => `<td data-label="${esc(headers[i])}">${c ?? ''}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${headers.length}" class="muted">${esc(empty)}</td></tr>`}</tbody></table>`;

function page({ query }) {
  const solo = query.solo === '1', tab = TABS.some(([k]) => k === query.tab) ? query.tab : 'dec';
  const q = (extra) => href(EPD_PATH, { ...(solo ? { solo: 1 } : {}), ...extra });
  const decs = allDecrees(), roll = generalRoll(), tmd = tmdRoll(), byYear = officersByYear();
  const years = [...byYear.keys()].sort((a, b) => b - a);
  return {
    title: 'Επετηρίδα και Διατάγματα', bare: solo,
    html: `<div class="epd${solo ? ' epd-solo' : ''}"><header class="epd-head noprint"><div class="epd-over">ΕΘΝΙΚΗ ΜΕΓΑΛΗ ΣΤΟΑ ΤΗΣ ΕΛΛΑΔΟΣ · ΜΕΓΑΛΗ ΓΡΑΜΜΑΤΕΙΑ</div><h1>ΕΠΕΤΗΡΙΔΑ ΚΑΙ ΔΙΑΤΑΓΜΑΤΑ</h1>
<p class="epd-sub">${decs.length} Διατάγματα · ${roll.length} Αδελφοί στην Επετηρίδα · ${tmd.length} στην Τάξη Μεγάλου Διδασκάλου</p>
<nav class="epd-tabs">${TABS.map(([k, l]) => `<a class="epd-tab${k === tab ? ' on' : ''}" href="${q({ tab: k })}">${l}</a>`).join('')}${solo ? '<a class="epd-tab epd-back" href="#/">⌂ Εφαρμογή</a>' : `<a class="epd-tab epd-back" href="${href(EPD_PATH, { solo: 1, tab })}" target="_blank" rel="noopener" title="Άνοιγμα ως αυτόνομη σελίδα">↗ Αυτόνομη σελίδα</a>`}</nav></header>
<div class="noprint" id="epdBody"></div><section id="epdPrint" class="print-area" hidden></section></div>`,
    mount(el) {
      const body = el.querySelector('#epdBody');
      const st = { bookYears: new Set(), bopt: { epeteirida: false, order: 'alpha', tmd: false, officers: false }, year: query.year || '', issuer: '', q: query.q || '', only: 'all', maxYear: query.year && byYear.has(Number(query.year)) ? Number(query.year) : years[0] || 0 };
      const tools = (count) => `<div class="toolbar epd-tools"><button type="button" class="btn primary" data-act="print">🖨 Εκτύπωση / PDF</button><button type="button" class="btn" data-act="xlsx">⬇ Excel</button><span class="muted epd-count">${esc(count)}</span></div>`;
      const search = (ph) => `<label class="epd-q">🔎 Αναζήτηση<input data-f="q" value="${esc(st.q)}" placeholder="${esc(ph)}" autocomplete="off"></label>`;
      const hit = (...fs) => !st.q || fold(fs.join(' ')).includes(fold(st.q));
      // κάθε ενότητα: { html, headers, rows (για Excel / εκτύπωση), title }
      const views = {
        dec() {
          const base = (skip) => decs.filter((d) => (skip === 'year' || !st.year || String(d.year) === st.year) && (skip === 'issuer' || !st.issuer || d.issuer === st.issuer)
            && hit(decreeLabel(d), d.subject, d.summary, d.issuer, fmtDate(d.date), decreeMembers(d).map((m) => m.name).join(' ')));
          const cnt = (xs, f) => { const c = new Map(); for (const x of xs) c.set(f(x), (c.get(f(x)) || 0) + 1); return c; };
          const yc = cnt(base('year'), (d) => d.year), ic = cnt(base('issuer'), (d) => d.issuer), xs = base();
          const yChips = [['', 'Όλα τα έτη', base('year').length], ...[...yc.keys()].sort((a, b) => b - a).map((y) => [y, y || 'χωρίς έτος', yc.get(y)])];
          const rows = xs.map((d) => {
            const ms = decreeMembers(d);
            return [`<b class="epd-no">${esc(decreeLabel(d))}</b>`, esc(fmtDate(d.date)), esc(d.issuer),
              `<b>${esc(d.subject)}</b>${d.summary && d.summary !== d.subject ? `<div class="epd-sum">${esc(d.summary)}</div>` : ''}${d.note ? `<div class="epd-note">⚠ ${esc(d.note)}</div>` : ''}`,
              ms.length ? `<div class="epd-ms">${ms.slice(0, 8).map((m) => `<span title="${esc(m.what)}">${link(m)}</span>`).join(' · ')}${ms.length > 8 ? ` <span class="muted">+${ms.length - 8} ακόμη</span>` : ''}</div>` : '<span class="muted">—</span>',
              `${d.file ? `<button type="button" class="btn small primary" data-act="pdf" data-file="${esc(d.file)}" data-name="${esc('ΔΙΑΤΑΓΜΑ ' + decreeLabel(d).replace('/', '-'))}">📄 PDF</button>` : ''}${d.drive ? ` <a class="btn small" href="${esc(d.drive)}" target="_blank" rel="noopener">Drive ↗</a>` : ''}${d.app_id ? ` <a class="btn small" href="#/decrees/${d.app_id}">Άνοιγμα</a>` : ''}`];
          });
          return { title: 'ΔΙΑΤΑΓΜΑΤΑ' + (st.year ? ' ' + st.year : ''), headers: ['Αριθμός', 'Ημερομηνία', 'Εκδότης', 'Θέμα', 'Περίληψη', 'Αδελφοί'],
            data: xs.map((d) => [decreeLabel(d), fmtDate(d.date), d.issuer, d.subject, d.summary, decreeMembers(d).map((m) => m.name).join(', ')]),
            html: `<div class="card epd-filters">${chips('year', yChips, st.year)}<div class="epd-frow">${search('Αριθμός, θέμα, όνομα Αδελφού…')}
<label>Εκδότης<select data-f="issuer"><option value="">Όλοι (${base('issuer').length})</option>${[...ic.keys()].sort((a, b) => (a === GL ? -1 : b === GL ? 1 : a.localeCompare(b, 'el'))).map((i) => `<option value="${esc(i)}"${i === st.issuer ? ' selected' : ''}>${esc(i)} (${ic.get(i)})</option>`).join('')}</select></label></div></div>
${tools(`Εμφανίζονται ${xs.length} από ${decs.length} Διατάγματα · ${xs.filter((d) => d.file).length} με PDF`)}
<div class="card tablecard">${tbl('epd-dec', ['Αριθμός', 'Ημερομηνία', 'Εκδότης', 'Θέμα και περίληψη', 'Αδελφοί που αφορά', 'Έγγραφο'], rows, 'Δεν βρέθηκαν Διατάγματα με αυτά τα φίλτρα.')}</div>` };
        },
        max() {
          const y = st.maxYear, xs = (byYear.get(y) || []).filter((x) => hit(x.office, x.name, x.no));
          const rows = (print) => xs.map((x, i) => [i + 1, `<b>${esc(x.office)}</b>`, link(x, print), x.no ? esc(`${x.no}/${y}`) : '', esc(fmtDate(x.date))]);
          return { title: `ΜΕΓΑΛΟΙ ΑΞΙΩΜΑΤΙΚΟΙ ${y}`, headers: ['Τάξις', 'Αξίωμα', 'Ονοματεπώνυμο', 'Διάταγμα', 'Ημερομηνία'], rows,
            data: xs.map((x, i) => [i + 1, x.office, x.name, x.no ? `${x.no}/${y}` : '', fmtDate(x.date)]),
            html: `<div class="card epd-filters"><b>Έτος διορισμού</b>${chips('maxyear', years.map((v) => [v, v, byYear.get(v).length]), y)}<div class="epd-frow">${search('Αξίωμα ή όνομα…')}</div></div>
${tools(`${xs.length} διορισμοί Μεγάλων Αξιωματικών το ${y} (κατά τα Διατάγματα του έτους, σε τάξη προβαδίσματος)`)}
<div class="card tablecard">${tbl('epd-max', ['Τάξις', 'Αξίωμα', 'Ονοματεπώνυμο', 'Διάταγμα', 'Ημερομηνία'], rows(false), 'Δεν υπάρχουν διορισμοί για αυτό το έτος.')}</div>` };
        },
        gen() {
          const xs = roll.filter((x) => (st.only === 'all' || (st.only === 'now') === !x.former) && hit(x.name, x.e.title, x.e.rank, x.decree, x.e.province, x.e.current));
          const cols = (x) => [x.n, T(x.e.title), T(x.e.honorific), x.name, T(x.e.rank), x.decree, T(x.e.current), Number(x.e.tmd) ? 'ΤΜΔ' : '', x.id ? historyText(x.id, { skip: x.e }) : ''];
          const rows = (print) => xs.map((x) => { const c = cols(x); return Object.assign([c[0], `<b>${esc(c[1])}</b>`, esc(c[2]), link(x, print), esc(c[4]), esc(c[5]), esc(c[6]), c[7] ? '<span class="pill ok">ΤΜΔ</span>' : '', print ? esc(c[8]) : x.id ? historyDetails(x.id, { skip: x.e }) : ''], { cls: x.former && !print ? 'epd-former' : '' }); });
          const H = ['Α/Α', 'Τίτλος αξιώματος', 'Προσφώνηση', 'Ονοματεπώνυμο', 'Ανώτατο αξίωμα / βαθμός', 'Διάταγμα', 'Εν ενεργεία αξίωμα', 'ΤΜΔ', 'Παλαιότερα αξιώματα / Διατάγματα'];
          return { title: 'ΓΕΝΙΚΗ ΕΠΕΤΗΡΙΔΑ ΜΕΓΑΛΩΝ ΑΞΙΩΜΑΤΙΚΩΝ', headers: H, rows, data: xs.map(cols),
            html: `<div class="card epd-filters">${chips('only', [['all', 'Όλοι', roll.length], ['now', '✓ Εν ενεργεία', roll.filter((x) => !x.former).length], ['former', 'Πρώην', roll.filter((x) => x.former).length]], st.only)}<div class="epd-frow">${search('Όνομα, αξίωμα, διάταγμα…')}</div></div>
${tools(`Εμφανίζονται ${xs.length} από ${roll.length} Αδελφούς — κατά αύξουσα ιεραρχία αξιώματος και, στο ίδιο αξίωμα, από τον νεώτερο προς τον αρχαιότερο`)}
<div class="card tablecard">${tbl('epd-gen', H, rows(false), 'Η Επετηρίδα είναι κενή.')}</div>` };
        },
        tmd() {
          const xs = tmd.filter((x) => hit(x.name, x.decree, x.email, x.mobile, T(x.e.title)));
          const H = ['Α/Α', 'Ονοματεπώνυμο', 'Κινητό', 'Email', 'Διάταγμα ΤΜΔ', 'Ημερομηνία εκδόσεως'];
          const rows = (print) => xs.map((x) => [x.n, `<b>${link(x, print)}</b>${print ? '' : `<div class="epd-sum">${esc(T(x.e.title))}</div>`}`,
            x.mobile && !print ? `<a href="tel:${esc(x.mobile)}">${esc(x.mobile)}</a>` : esc(x.mobile), x.email && !print ? `<a href="mailto:${esc(x.email)}">${esc(x.email)}</a>` : esc(x.email), `<b>${esc(x.decree)}</b>`, esc(fmtDate(x.date))]);
          return { title: 'ΤΑΞΙΣ ΜΕΓΑΛΟΥ ΔΙΔΑΣΚΑΛΟΥ', headers: H, rows, data: xs.map((x) => [x.n, x.name, x.mobile, x.email, x.decree, fmtDate(x.date)]),
            html: `<div class="card epd-filters"><div class="epd-frow">${search('Όνομα, διάταγμα, email…')}</div></div>
${tools(`${xs.length} Αδελφοί με την Τάξη Μεγάλου Διδασκάλου — από τον νεώτερο έως τον αρχαιότερο`)}
<div class="card tablecard">${tbl('epd-tmd', H, rows(false), 'Δεν υπάρχουν Αδελφοί με ΤΜΔ στην Επετηρίδα.')}</div>` };
        },
        book() {
          const allYears = [...new Set(decs.map((d) => d.year).filter(Boolean))].sort((a, b) => b - a);
          const ys = allYears.filter((y) => st.bookYears.has(y)), nd = decs.filter((d) => st.bookYears.has(d.year)), o = st.bopt;
          const title = bookTitle({ epeteirida: o.epeteirida ? o.order : '' }).join(' ');
          const apx = [o.epeteirida ? `Επετηρίδα (${o.order === 'alpha' ? 'αλφαβητικά' : 'κατά τάξη τίτλων'})` : '', o.tmd ? 'Τάξις Μεγάλου Διδασκάλου' : '', o.officers ? 'Μεγάλοι Αξιωματικοί των ετών' : ''].filter(Boolean);
          return { title: 'ΒΙΒΛΙΟ', headers: [], data: [],
            html: `<div class="card epd-book"><h2>① Ποια έτη θέλετε;</h2><p class="muted">Σημειώστε ένα ή περισσότερα έτη. Τα Διατάγματα των ετών αυτών γίνονται ένα βιβλίο PDF.</p>
<div class="epd-years">${allYears.map((y) => { const n = decs.filter((d) => d.year === y), f = n.filter((d) => d.file).length; return `<label class="epd-year${st.bookYears.has(y) ? ' on' : ''}"><input type="checkbox" data-booky="${y}"${st.bookYears.has(y) ? ' checked' : ''}><b>${y}</b><small>${n.length} Διατάγματα${f !== n.length ? ` · ${f} PDF` : ''}</small></label>`; }).join('')}</div>
<div class="toolbar"><button type="button" class="btn small" data-bookall="1">✓ Όλα τα έτη</button><button type="button" class="btn small" data-bookall="0">✕ Καθαρισμός</button></div></div>
<div class="card epd-book"><h2>② Παραρτήματα στο τέλος του βιβλίου <small class="muted">(προαιρετικά)</small></h2>
<label class="epd-opt"><input type="checkbox" data-bopt="epeteirida"${o.epeteirida ? ' checked' : ''}><span><b>Παράρτημα: Επετηρίδα</b> — ${roll.length} Αδελφοί με όλα τα στοιχεία τους (τίτλος, προσφώνηση, Διάταγμα, εν ενεργεία αξίωμα, ΤΜΔ, παλαιότερα αξιώματα και Διατάγματα)</span></label>
<div class="epd-order"${o.epeteirida ? '' : ' hidden'}><label><input type="radio" name="bord" data-border="alpha"${o.order === 'alpha' ? ' checked' : ''}> Αλφαβητικά (κατά επώνυμο)</label><label><input type="radio" name="bord" data-border="rank"${o.order === 'rank' ? ' checked' : ''}> Κατά αύξουσα τάξη τίτλων (από τον Νο 1)</label></div>
<label class="epd-opt"><input type="checkbox" data-bopt="tmd"${o.tmd ? ' checked' : ''}><span><b>Παράρτημα: Τάξις Μεγάλου Διδασκάλου</b> — ${tmd.length} Αδελφοί, από τον νεώτερο έως τον αρχαιότερο, με το Διάταγμα και την ημερομηνία του</span></label>
<label class="epd-opt"><input type="checkbox" data-bopt="officers"${o.officers ? ' checked' : ''}><span><b>Παράρτημα: Μεγάλοι Αξιωματικοί των ετών</b> — οι διορισμοί κάθε επιλεγμένου έτους, κατά τάξη προβαδίσματος</span></label></div>
<div class="card epd-book epd-book-sum"><h2>③ Το βιβλίο σας</h2>${ys.length ? `<div class="epd-book-prev"><div class="epd-book-mini"><small>ΜΕΓΑΣ ΔΙΔΑΣΚΑΛΟΣ<br>${esc(BOOK_GM)}</small><small>ΜΕΓΑΛΗ ΓΡΑΜΜΑΤΕΙΑ</small><b>${esc(title)}</b><i>${esc(yearsLabel(ys, ys.length === allYears.length))}</i><em>Επιμέλεια Εκδόσεως ${esc(BOOK_EDITOR)} ${BOOK_YEAR}</em></div>
<ul><li><b>Εξώφυλλο</b> με τίτλο «${esc(title)}», τα έτη και τα περιεχόμενα</li><li><b>Ευρετήριο</b> ${nd.length} Διαταγμάτων</li><li><b>${nd.filter((d) => d.file).length} Διατάγματα</b> αυτούσια (PDF) — πρώτα της Μεγάλης Γραμματείας${nd.some((d) => d.issuer !== GL) ? ` και πίσω τα ${nd.filter((d) => d.issuer !== GL).length} Επαρχιακά` : ''}</li>${apx.map((a, i) => `<li><b>Παράρτημα ${'ΑΒΓ'[i]}΄:</b> ${esc(a)}</li>`).join('')}</ul></div>` : '<p class="muted">Σημειώστε τουλάχιστον ένα έτος στο βήμα ①.</p>'}
<div class="toolbar"><button type="button" class="btn primary epd-book-go" data-act="book"${ys.length ? '' : ' disabled'}>📕 Δημιουργία βιβλίου PDF</button><span class="muted epd-count" id="epdBookMsg">${ys.length ? esc(`${yearsLabel(ys, ys.length === allYears.length)} · ${nd.length} Διατάγματα${ys.length > 4 ? ' · για πολλά έτη χρειάζεται λίγα λεπτά' : ''}`) : ''}</span></div></div>` };
        },
      };
      let cur = null;
      const draw = () => {
        const a = document.activeElement, keep = a && body.contains(a) && a.dataset.f === 'q' ? a.selectionStart : null;
        cur = views[tab](); body.innerHTML = cur.html;
        if (keep != null) { const i = body.querySelector('[data-f=q]'); i.focus(); i.setSelectionRange(keep, keep); }
      };
      body.addEventListener('input', (e) => { const k = e.target.dataset.f; if (k === 'q') { st.q = e.target.value; draw(); } });
      body.addEventListener('change', (e) => { const k = e.target.dataset.f; if (k && k !== 'q') { st[k] = e.target.value; draw(); } });
      body.addEventListener('change', (e) => {
        const d = e.target.dataset;
        if (d.booky) { const y = Number(d.booky); if (e.target.checked) st.bookYears.add(y); else st.bookYears.delete(y); draw(); }
        else if (d.bopt) { st.bopt[d.bopt] = e.target.checked; draw(); }
        else if (d.border) { st.bopt.order = d.border; draw(); }
      });
      body.addEventListener('click', (e) => {
        const all = e.target.closest('[data-bookall]');
        if (all) { st.bookYears = new Set(all.dataset.bookall === '1' ? decs.map((d) => d.year).filter(Boolean) : []); draw(); return; }
        const b = e.target.closest('button.chipbtn'); if (!b) return;
        if ('year' in b.dataset) st.year = b.dataset.year;
        if ('maxyear' in b.dataset) st.maxYear = Number(b.dataset.maxyear);
        if ('only' in b.dataset) st.only = b.dataset.only;
        draw();
      });
      bind(el, {
        async pdf(ds) {
          const bytes = await db.file(ds.file);
          if (!bytes) { toast('Το αρχείο PDF δεν βρέθηκε στο αποθετήριο δεδομένων.', 'error'); return; }
          const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
          const w = window.open(url, '_blank');
          if (!w) { const a = document.createElement('a'); a.href = url; a.download = ds.name + '.pdf'; a.click(); }
          setTimeout(() => URL.revokeObjectURL(url), 120000);
        },
        async book() {
          const o = st.bopt, msg = el.querySelector('#epdBookMsg');
          const res = await makeBook([...st.bookYears], { epeteirida: o.epeteirida ? o.order : '', tmd: o.tmd, officers: o.officers }, (t) => { msg.textContent = t; });
          download(`${res.title.replace(/ /g, '_')}_${res.label.replace(/[^0-9–,]+/g, '').replace(/[–,]/g, '-')}.pdf`, res.blob, 'application/pdf');
          msg.textContent = `Έτοιμο: ${res.pages} σελίδες — ${res.decrees} Διατάγματα${res.appendix ? ` και ${res.appendix} σελίδες παραρτημάτων` : ''}${res.skipped.length ? ` · δεν μπήκαν: ${res.skipped.join(', ')}` : ''}`;
          toast(`Το βιβλίο δημιουργήθηκε: ${res.pages} σελίδες.`);
        },
        async xlsx() {
          await exportXlsx(`EPETIRIDA_DIATAGMATA_${tab.toUpperCase()}_${today()}.xlsx`, cur.title.slice(0, 30), cur.headers, cur.data);
          toast(`Excel: ${cur.data.length} γραμμές.`);
        },
        print() {
          const pa = el.querySelector('#epdPrint');
          const inner = cur.rows ? tbl('', cur.headers, cur.rows(true), '') : tbl('', cur.headers, cur.data.map((r) => r.map((c) => esc(c))), '');
          pa.innerHTML = reportPaper(cur.title, fmtDate(today()), inner);
          pa.hidden = false; printPaper('EPETIRIDA_DIATAGMATA_' + today());
          window.addEventListener('afterprint', () => (pa.hidden = true), { once: true });
        },
      });
      draw();
    },
  };
}

// 📕 Το βιβλίο σε PDF για τα έτη που δίνονται (ένα, πολλά ή όλα) — τα δεδομένα από τις ίδιες συναρτήσεις της σελίδας.
// opt: { epeteirida: '' | 'alpha' | 'rank', tmd, officers } — τα παραρτήματα στο τέλος
export async function makeBook(yearList, opt = {}, onProgress) {
  const ys = new Set(yearList.map(Number)), decs = allDecrees(), every = new Set(decs.map((d) => d.year).filter(Boolean));
  const officers = new Map([...officersByYear()].filter(([y]) => ys.has(y)).map(([y, xs]) => [y, xs.map((x) => ({ office: x.office, name: x.name, no: x.no, date: x.date }))]));
  return buildBook({ years: [...ys], allYears: [...every].every((y) => ys.has(y)), officers,
    roll: opt.epeteirida ? generalRoll().map((x) => ({ n: x.n, name: x.name, sortName: fold(x.name), title: T(x.e.title), honorific: T(x.e.honorific), decree: x.decree, current: T(x.e.current), tmd: Number(x.e.tmd) ? T(x.e.tmd_decree) || 'ΝΑΙ' : '', history: x.id ? historyText(x.id, { skip: x.e }) : '' })) : [],
    tmd: opt.tmd ? tmdRoll().map((x) => ({ n: x.n, name: x.name, title: T(x.e.title), decree: x.decree, date: x.date })) : [],
    decrees: sortBy(decs.filter((d) => ys.has(d.year)), (d) => (d.issuer === GL ? 0 : 1), 'year', (d) => d.date || '9999', (d) => d.no || 9e9).map((d) => ({ label: decreeLabel(d), year: d.year, no: d.no, date: d.date, issuer: d.issuer, subject: d.subject, summary: d.summary, file: d.file })) },
  { epeteirida: opt.epeteirida || '', tmd: !!opt.tmd, officers: !!opt.officers }, onProgress);
}

// Πλακίδιο 28 της Αρχικής
function tile() {
  const decs = allDecrees(), yrs = decs.map((d) => d.year).filter(Boolean);
  return `<div class="dtile gold" data-tile="epd"><h3><a href="#${EPD_PATH}">📚 ΕΠΕΤΗΡΙΔΑ ΚΑΙ ΔΙΑΤΑΓΜΑΤΑ</a></h3><div class="big">${decs.length} Διατάγματα</div>
<div class="muted">${yrs.length ? `${Math.min(...yrs)}–${Math.max(...yrs)} · ` : ''}${generalRoll().length} Αδελφοί στην Επετηρίδα · ${tmdRoll().length} ΤΜΔ</div>
<div class="acts">${TABS.map(([k, l], i) => `<a class="btn${i ? '' : ' primary'}" href="${href(EPD_PATH, { tab: k })}">${l}</a>`).join('')}<a class="btn" href="${href(EPD_PATH, { solo: 1 })}" target="_blank" rel="noopener">↗ Αυτόνομη σελίδα</a></div></div>`;
}

module({ id: 'epeteirida-diatagmata', routes: { [EPD_PATH]: page }, tile: { order: 200, render: tile } });
