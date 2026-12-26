// 📜 Ενιαίο ιστορικό αξιωμάτων κάθε Αδελφού — ΜΙΑ συνάρτηση για όλη την εφαρμογή (καρτέλα μέλους, Κάρτα Μέλους, Επετηρίδα,
// «Επετηρίδα και Διατάγματα», σύνταξη Διατάγματος). Δεν υπάρχει δεύτερος πίνακας: συνδυάζονται επί τόπου
//   • το ιστορικό των Διαταγμάτων («member_degrees_offices»: κάθε διορισμός ή απονομή, με αριθμό / έτος / ημερομηνία),
//   • η Επετηρίδα («epeteirida»: ανώτατο αξίωμα και το Διάταγμά του, Τάξις Μεγάλου Διδασκάλου),
//   • το αρχείο PDF («decree_archive») και τα Διατάγματα της εφαρμογής («decree_documents») για ημερομηνία και έγγραφο.
// Το ίδιο αξίωμα με το ίδιο Διάταγμα εμφανίζεται μία φορά, όσες φορές κι αν υπάρχει στους πίνακες.
import { db } from '../core/store.js';
import { esc, fold, sortBy, fmtDate } from '../core/util.js';
import { canonicalId } from '../core/people.js';

const T = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const num = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
const bare = (office) => fold(T(office).replace(/^Πρώην\s+/, ''));
export const TMD_TITLE = 'Τάξις Μεγάλου Διδασκάλου';

let memo = { head: undefined, byPerson: null, dates: null };
function build() {
  if (memo.byPerson && memo.head === db.head) return memo;
  // ημερομηνία και έγγραφο κάθε Διατάγματος της Μεγάλης Στοάς, ανά «αριθμός/έτος»
  const dates = new Map();
  for (const a of db.all('decree_archive')) if (num(a.decree_no) && (!a.issuer || a.issuer === 'ΕΜΣτΕ')) dates.set(`${num(a.decree_no)}/${num(a.decree_year)}`, { date: a.decree_date || '', file: a.file || '', decree_id: null });
  for (const d of db.all('decree_documents')) if (num(d.decree_no)) { const k = `${num(d.decree_no)}/${num(d.decree_year)}`, x = dates.get(k) || dates.set(k, { date: '', file: '' }).get(k); x.decree_id = d.id; if (!x.date) x.date = d.decree_date || ''; }
  const byPerson = new Map();
  const push = (memberId, e) => { const id = canonicalId(memberId); if (!id || !e.office) return; (byPerson.get(id) || byPerson.set(id, []).get(id)).push(e); };
  for (const o of db.all('member_degrees_offices')) {
    if (!o.member_id) continue;
    const prov = /^Επαρχιακό/.test(T(o.notes)), no = num(o.decree_no), year = num(o.decree_year), ref = !prov && no ? dates.get(`${no}/${year}`) : null;
    push(o.member_id, { office: T(o.office || o.degree), no, year, date: o.valid_from || (ref ? ref.date : ''), provincial: prov, note: T(o.notes), file: ref ? ref.file : '', decree_id: o.decree_id || (ref ? ref.decree_id : null) || null, src: 'history' });
  }
  for (const r of db.all('epeteirida')) {
    if (!r.member_id) continue;
    const no = num(r.decree_no), year = num(r.decree_year), ref = no ? dates.get(`${no}/${year}`) : null, office = T(r.rank || r.title);
    if (office && (no || year)) push(r.member_id, { office, no, year, date: ref ? ref.date : '', provincial: false, note: '', file: ref ? ref.file : '', decree_id: ref ? ref.decree_id : null, src: 'epeteirida' });
    const t = /(\d+)\s*\/\s*(\d{4})/.exec(T(r.tmd_decree));
    if (Number(r.tmd)) { const tr = t ? dates.get(`${Number(t[1])}/${t[2]}`) : null; push(r.member_id, { office: TMD_TITLE, no: t ? Number(t[1]) : 0, year: t ? Number(t[2]) : 0, date: tr ? tr.date : '', provincial: false, note: '', file: tr ? tr.file : '', decree_id: tr ? tr.decree_id : null, src: 'epeteirida' }); }
  }
  for (const [id, xs] of byPerson) {
    const out = [];
    // πρώτα οι γραμμές του ιστορικού (έχουν ημερομηνία)· μετά της Επετηρίδας, μόνο όσες δεν υπάρχουν ήδη
    for (const e of sortBy(xs, (x) => (x.src === 'history' ? 0 : 1), (x) => (/^Πρώην/.test(x.office) ? 1 : 0))) {
      const dup = out.find((y) => y.provincial === e.provincial && y.no === e.no && y.year === e.year && (bare(y.office) === bare(e.office) || (!e.no && fold(y.office) === fold(e.office))));
      if (dup) { if (!dup.date && e.date) dup.date = e.date; if (!dup.file && e.file) dup.file = e.file; continue; }
      // η Επετηρίδα χωρίς αριθμό Διατάγματος δεν προσθέτει γραμμή όταν το ίδιο αξίωμα υπάρχει ήδη στο ιστορικό
      if (e.src === 'epeteirida' && !e.no && out.some((y) => fold(y.office) === fold(e.office))) continue;
      out.push({ ...e });
    }
    byPerson.set(id, sortBy(out, (x) => (x.date ? -Number(x.date.replace(/-/g, '')) : -(x.year * 10000)), (x) => -(x.no || 0)));
  }
  memo = { head: db.head, byPerson, dates };
  return memo;
}
// Όλα τα αξιώματα και οι τίτλοι που έλαβε ποτέ ο Αδελφός, από το νεώτερο στο παλαιότερο
export const officeHistory = (memberId) => (memberId ? build().byPerson.get(canonicalId(memberId)) || [] : []);
export const decreeRef = (e) => (e.no ? `${e.provincial ? 'Επαρχ. ' : ''}${e.no}/${e.year || '—'}` : e.year ? String(e.year) : '');
// «Μέγας Γραμματεύς (305/2018) · Πρώην Μέγας Ξιφοφόρος (290/2016)» — προαιρετικά χωρίς το ανώτατο (που φαίνεται ήδη δίπλα)
export function historyItems(memberId, { skip = null } = {}) {
  const xs = officeHistory(memberId);
  if (!skip) return xs;
  const no = num(skip.decree_no), year = num(skip.decree_year), o = bare(skip.rank || skip.title);
  return xs.filter((e) => !(bare(e.office) === o && (!no || (e.no === no && e.year === year))));
}
export const historyText = (memberId, opts) => historyItems(memberId, opts).map((e) => `${e.office}${decreeRef(e) ? ` (${decreeRef(e)})` : ''}`).join(' · ');
// Συμπτυγμένη προβολή για πίνακες: «📜 5» που ανοίγει τη λίστα (με σύνδεσμο στο PDF κάθε Διατάγματος)
export function historyDetails(memberId, opts) {
  const xs = historyItems(memberId, opts);
  if (!xs.length) return '';
  return `<details class="off-hist"><summary>📜 ${xs.length}</summary><ul>${xs.map((e) => `<li><b>${esc(e.office)}</b>${decreeRef(e) ? ` — ${e.no && !e.provincial ? `<a href="#/epeteirida-diatagmata?q=${e.no}/${e.year}">${esc(decreeRef(e))}</a>` : esc(decreeRef(e))}` : ''}${e.date ? ` <small class="muted">${esc(fmtDate(e.date))}</small>` : ''}</li>`).join('')}</ul></details>`;
}
// Πλήρης πίνακας (καρτέλα μέλους, σύνταξη Διατάγματος)
export function historyRows(memberId) {
  return officeHistory(memberId).map((e) => [esc(fmtDate(e.date) || e.year || ''), `<b>${esc(e.office)}</b>`,
    `${e.decree_id ? `<a href="#/decrees/${e.decree_id}">${esc(decreeRef(e))}</a>` : esc(decreeRef(e))}${e.no && !e.provincial ? ` <a class="btn small" href="#/epeteirida-diatagmata?q=${e.no}/${e.year}" title="Το Διάταγμα σε PDF">📄</a>` : ''}`]);
}
