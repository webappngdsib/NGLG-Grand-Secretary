// ⚠ ΑΣΥΜΒΑΤΟΤΗΤΕΣ ΜΗΤΡΩΟΥ (Μητρώο → «⚠ Ασυμβατότητες»): συνεχής έλεγχος της λογικής του Μητρώου και εισήγηση διόρθωσης.
// Κανόνες (εντολή Μεγάλου Γραμματέως 7/12/2026):
//   • «Κατηγορία τελών & εισφορών» ανά Στοά: «1. ΤΑΚΤΙΚΟ» = Τακτικό μέλος — πλήρης συνδρομή (1η Στοά) ή συνδρομή 2ης, 3ης … Στοάς
//     (1/10 ή 1/20 ξενόγλωσση, Κ. 269) · «4. ΥΙΟΘΕΤΗΜΕΝΟ» (συνδρομή 2ης … Στοάς) · Μέτοικο (1/3) · Ομότιμο / Επίτιμο / Αριστίνδην / Ισόβιο: χωρίς συνδρομή
//   • Κατάσταση: Ενεργό · 8. Σε αργία · 7. Στρατευθέν · 5. Διαγραφέν (με ημερομηνία) · 9. Μετέστη εις Αι. Αν. (✝, με ημερομηνία εκδημίας)
//   • Κάθε ενεργό μέλος: ακριβώς μία Στοά πλήρους συνδρομής (η 1η Στοά όπου είναι Τακτικό μέλος) · σε Ειδική Στοά όλοι Υιοθετημένοι.
// Μόνο ανάγνωση· η μόνη μαζική διόρθωση («Πλήρης συνδρομή στην 1η Στοά Τακτικού μέλους») ζητά επιβεβαίωση.
import { db } from '../core/store.js';
import { bind, flash, go, confirmDo, toast } from '../core/app.js';
import { esc, fold, sortBy, exportXlsx, today } from '../core/util.js';
import { lodgeNoKey } from './lodges.js';
import { capacityOf } from './members.js';
import { regCode, isDeceased } from '../core/people.js';
import { noContact } from '../core/pickers.js';

const up = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
const gone = (l) => /ΔΙΑΓΡΑΦ|ΜΕΤΕΣΘ/.test(up(l.member_status));
const EXEMPT = ['Ομότιμο', 'Επίτιμο', 'Αριστίνδην', 'Ισόβιο'];
const lodgeTxt = (l) => `${l.lodge_name || ''} ${l.lodge_number || ''}`.trim();
const PAYING = ['Τακτικό', 'Υιοθετημένο', 'Επανελθόν', 'Θεράπων'];
// Οικονομική σχέση ενός μέλους (ls: οι Στοές του κατά σειρά): πλήρης συνδρομή (1) στην 1η Στοά όπου είναι «1. ΤΑΚΤΙΚΟ»,
// οι άλλες Στοές με εισφορά 2η, 3η …· Μέτοικο / τιμητικές / διαγραμμένες δεν αλλάζουν. Επιστρέφει [[id, fee_rank], …] μόνο για όσες αλλάζουν.
export function feePlan(ls) {
  const act = ls.filter((l) => !gone(l) && !/ΑΡΓΙΑ|ΣΤΡΑΤΕΥΘ/.test(up(l.member_status)));
  if (act.some((l) => Number(l.fee_rank) === 1)) return [];
  const first = act.find((l) => capacityOf(l) === 'Τακτικό');
  if (!first) return [];
  let n = 1;
  const out = [[first.id, 1]];
  for (const l of act) if (l !== first && PAYING.includes(capacityOf(l))) { n++; if (Number(l.fee_rank) !== n) out.push([l.id, n]); }
  return out.filter(([id, r]) => Number((act.find((l) => l.id === id) || {}).fee_rank) !== r);
}

export function registryIssues() {
  const lodges = new Map(db.all('lodges').map((l) => [lodgeNoKey(l.number), l]));
  const byM = new Map();
  for (const l of sortBy(db.all('member_lodges'), 'seq', 'id')) (byM.get(l.member_id) || byM.set(l.member_id, []).get(l.member_id)).push(l);
  const out = [], add = (key, m, detail, fix) => out.push({ key, m, detail, fix });
  for (const m of db.all('member_registry')) {
    const ls = byM.get(m.id) || [], act = ls.filter((l) => !gone(l)), dead = isDeceased(m);
    if (dead) {
      const wrong = ls.filter((l) => !/ΜΕΤΕΣΘ/.test(up(l.member_status)));
      if (wrong.length) add('dead', m, `✝ αλλά στις Στοές: ${wrong.map((l) => `${lodgeTxt(l)} (${l.member_status || '—'})`).join(', ')}`, 'Καταχώριση εκδημίας από την καρτέλα του μέλους (όλες οι Στοές «9. ΜΕΤΕΣΘΕΝ ΕΙΣ ΑΙ. ΑΝ.»).');
      continue;
    }
    for (const l of ls) if (gone(l) && !l.dereg_date) add('nodate', m, `${lodgeTxt(l)}: ${l.member_status} χωρίς ημερομηνία`, /ΜΕΤΕΣΘ/.test(up(l.member_status)) ? 'Συμπλήρωση της ημερομηνίας εκδημίας.' : 'Συμπλήρωση της ημερομηνίας διαγραφής.');
    const seen = new Set();
    for (const l of ls) { const k = lodgeNoKey(l.lodge_number); if (seen.has(k)) add('dup', m, `Δύο εγγραφές στη Στοά ${lodgeTxt(l)}`, 'Ενοποίηση σε μία εγγραφή Στοάς.'); seen.add(k); }
    for (const l of act) {
      const lg = lodges.get(lodgeNoKey(l.lodge_number));
      if (!lg) add('nolodge', m, `Η Στοά «${lodgeTxt(l)}» δεν υπάρχει στον κατάλογο Στοών`, 'Διόρθωση αριθμού/ονόματος Στοάς ή προσθήκη της Στοάς στον κατάλογο.');
      else if (['Ανενεργή', 'Κλειστή'].includes(lg.status)) add('closed', m, `Ενεργή συμμετοχή σε ${lg.status === 'Κλειστή' ? 'κλειστή' : 'ανενεργή'} Στοά ${lodgeTxt(l)}`, 'Ορισμός κατάστασης στη Στοά (π.χ. διαγραφή/μεταφορά) ή ενεργοποίηση της Στοάς.');
      else if (lg.kind === 'Ειδική' && capacityOf(l) !== 'Υιοθετημένο' && !EXEMPT.includes(capacityOf(l))) add('special', m, `Ειδική Στοά ${lodgeTxt(l)}: ${capacityOf(l) || l.member_status || '—'}`, 'Σε Ειδική Στοά όλοι είναι «4. ΥΙΟΘΕΤΗΜΕΝΟ».');
      if (EXEMPT.includes(capacityOf(l)) && Number(l.fee_rank) === 1) add('exemptfull', m, `${lodgeTxt(l)}: ${capacityOf(l)} αλλά ορισμένη ως Στοά πλήρους συνδρομής`, 'Η πλήρης συνδρομή μεταφέρεται στη Στοά όπου είναι Τακτικό μέλος.');
    }
    if (m.active === 0 || noContact(m)) continue; // ανενεργά / διαγραμμένα: μόνο οι έλεγχοι παραπάνω
    if (!act.length) { add('nolodges', m, ls.length ? 'Ενεργό μέλος, αλλά διαγραμμένο από όλες τις Στοές' : 'Ενεργό μέλος χωρίς καμία Στοά', 'Ορισμός «Ενεργός: ΟΧΙ» ή καταχώριση της Στοάς του.'); continue; }
    const tak = act.filter((l) => capacityOf(l) === 'Τακτικό');
    const paying = act.filter((l) => PAYING.includes(capacityOf(l)) || !capacityOf(l)), full = act.filter((l) => Number(l.fee_rank) === 1);
    if (paying.length && !full.length) add('nofull', m, `Καμία Στοά πλήρους συνδρομής · Στοές: ${act.map((l) => `${lodgeTxt(l)} (${l.member_status || capacityOf(l) || '—'})`).join(', ')}`,
      tak.length ? `Πλήρης συνδρομή (1η Στοά) = ${lodgeTxt(tak[0])}, όπου είναι Τακτικό μέλος.` : 'Δεν είναι «1. ΤΑΚΤΙΚΟ» σε καμία Στοά: ορισμός της Στοάς όπου καταβάλλει πλήρη συνδρομή (Τακτικό μέλος).');
    if (full.length > 1) add('twofull', m, `Πλήρης συνδρομή σε: ${full.map(lodgeTxt).join(', ')}`, 'Μία μόνο Στοά πλήρους συνδρομής· οι άλλες 2η, 3η … Στοά.');
    if (!String(m.degree || '').trim()) add('nodegree', m, 'Χωρίς τεκτονικό βαθμό', 'Συμπλήρωση βαθμού (Μαθητής / Εταίρος / Διδάσκαλος).');
  }
  return out;
}

export const ISSUE_TYPES = [
  ['nofull', 'Χωρίς Στοά πλήρους συνδρομής', 'Κάθε ενεργό μέλος με εισφορά είναι Τακτικό μέλος πλήρους συνδρομής σε μία Στοά («1η Στοά»).'],
  ['twofull', 'Πλήρης συνδρομή σε >1 Στοές', 'Η πλήρης συνδρομή καταβάλλεται σε μία μόνο Στοά.'],
  ['exemptfull', 'Τιμητική ιδιότητα με πλήρη συνδρομή', 'Ομότιμο/Επίτιμο/Αριστίνδην/Ισόβιο έχουν απαλλαγή.'],
  ['special', 'Ειδική Στοά χωρίς «Υιοθετημένο»', 'Σε Ειδική Στοά δεν γίνονται μυήσεις — όλοι Υιοθετημένοι.'],
  ['nolodges', 'Ενεργό μέλος χωρίς ενεργή Στοά', 'Το μέλος φαίνεται ενεργό, αλλά δεν ανήκει ενεργά σε καμία Στοά.'],
  ['dead', 'Εκδημία χωρίς «ΜΕΤΕΣΘΕΝ» στις Στοές', 'Μετέστη εις την Αιωνία Ανατολή — όλες οι Στοές πρέπει να το δείχνουν.'],
  ['nodate', 'Διαγραφή / εκδημία χωρίς ημερομηνία', 'Κάθε διαγραφή ή εκδημία καταχωρίζεται με την ημερομηνία της.'],
  ['closed', 'Ενεργή συμμετοχή σε κλειστή/ανενεργή Στοά', 'Η Στοά δεν λειτουργεί πλέον.'],
  ['nolodge', 'Στοά εκτός καταλόγου', 'Ο αριθμός/όνομα Στοάς δεν αντιστοιχεί σε Στοά του καταλόγου.'],
  ['dup', 'Διπλή εγγραφή στην ίδια Στοά', 'Το μέλος εμφανίζεται δύο φορές στην ίδια Στοά.'],
  ['nodegree', 'Χωρίς βαθμό', 'Λείπει ο τεκτονικός βαθμός.'],
];

export function issuesPage({ query }) {
  const all = registryIssues(), cnt = Object.fromEntries(ISSUE_TYPES.map(([k]) => [k, all.filter((x) => x.key === k).length]));
  const sel = ISSUE_TYPES.some(([k]) => k === query.t) ? query.t : (ISSUE_TYPES.find(([k]) => cnt[k]) || ISSUE_TYPES[0])[0], q = fold(query.q || '');
  const rows = sortBy(all.filter((x) => x.key === sel && (!q || fold(`${x.m.surname} ${x.m.first_name} ${x.detail}`).includes(q))), (x) => fold(x.m.surname), (x) => fold(x.m.first_name));
  const [, title, why] = ISSUE_TYPES.find(([k]) => k === sel);
  const canAuto = all.filter((x) => x.key === 'nofull' && /όπου είναι Τακτικό μέλος/.test(x.fix)).length;
  return {
    title: 'Ασυμβατότητες Μητρώου',
    html: `<p><a href="#/members">← Μητρώο Μελών</a></p><h1>⚠ Ασυμβατότητες Μητρώου</h1>
<p class="muted">Συνεχής έλεγχος της λογικής του Μητρώου, με <b>εισήγηση διόρθωσης</b> για κάθε μέλος. Κανόνες: <b>«1. ΤΑΚΤΙΚΟ» = Τακτικό μέλος</b> · <b>πλήρης συνδρομή</b> σε μία Στοά (1η Στοά), οι άλλες 2η, 3η … · Επίτιμο / Ομότιμο χωρίς συνδρομή · σε <b>Ειδική Στοά</b> όλοι «4. ΥΙΟΘΕΤΗΜΕΝΟ» · διαγραφή/εκδημία πάντα με ημερομηνία.</p>
<div class="toolbar iss-tabs">${ISSUE_TYPES.map(([k, l]) => `<a class="btn small${k === sel ? ' primary' : ''}" href="#/members/issues?t=${k}">${esc(l)} <b>${cnt[k]}</b></a>`).join('')}</div>
<div class="card"><h2 style="margin-top:0">${esc(title)} <small class="muted">${rows.length}</small></h2><p class="muted">${esc(why)}</p>
<form class="toolbar" id="iqf"><input name="q" value="${esc(query.q || '')}" placeholder="🔎 αναζήτηση μέλους / Στοάς" style="max-width:280px"><input type="hidden" name="t" value="${esc(sel)}"><button class="btn">Αναζήτηση</button>
<button type="button" class="btn" data-act="xlsx">⬇ Excel (όλες οι ασυμβατότητες)</button>${sel === 'nofull' && canAuto ? `<button type="button" class="btn primary" data-act="autofull">✓ Πλήρης συνδρομή στην 1η Στοά Τακτικού μέλους (${canAuto} μέλη)</button>` : ''}</form>
<table><thead><tr><th>Αρ. Μητρώου</th><th>Μέλος</th><th>Τι βρέθηκε</th><th>Εισήγηση διόρθωσης</th></tr></thead><tbody>${rows.slice(0, 500).map((x) => `<tr><td>${esc(regCode(x.m) || '')}</td><td><a href="#/members/${x.m.id}"><b>${esc(x.m.surname)}</b> ${esc(x.m.first_name)}</a></td><td>${esc(x.detail)}</td><td>${esc(x.fix)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">✓ Καμία ασυμβατότητα αυτού του είδους.</td></tr>'}</tbody></table>${rows.length > 500 ? `<p class="muted">Εμφανίζονται οι πρώτες 500 από ${rows.length} — όλες στο Excel.</p>` : ''}</div>`,
    mount(el) {
      el.querySelector('#iqf').addEventListener('submit', (e) => { e.preventDefault(); const f = new FormData(e.target); go('/members/issues', { t: f.get('t'), q: f.get('q') }); });
      bind(el, {
        xlsx() {
          exportXlsx(`Asymvatotites_Mitroou_${today()}.xlsx`, 'ΑΣΥΜΒΑΤΟΤΗΤΕΣ', ['Είδος', 'Αρ. Μητρώου', 'Επώνυμο', 'Όνομα', 'Τι βρέθηκε', 'Εισήγηση διόρθωσης'],
            sortBy(all, (x) => ISSUE_TYPES.findIndex(([k]) => k === x.key), (x) => fold(x.m.surname)).map((x) => [ISSUE_TYPES.find(([k]) => k === x.key)[1], regCode(x.m) || '', x.m.surname, x.m.first_name, x.detail, x.fix]), [30, 12, 22, 18, 60, 60]);
        },
        async autofull() {
          const ids = new Set(all.filter((x) => x.key === 'nofull' && /όπου είναι Τακτικό μέλος/.test(x.fix)).map((x) => x.m.id));
          if (!confirmDo(`Πλήρης συνδρομή (1η Στοά) στην πρώτη Στοά όπου είναι «1. ΤΑΚΤΙΚΟ» και 2η, 3η … στις άλλες Στοές με εισφορά, για ${ids.size} μέλη;`)) return;
          const n = await db.save(`Μητρώο: πλήρης συνδρομή στο Τακτικό μέλος (${ids.size})`, (tx) => {
            const byM = new Map();
            for (const l of sortBy(tx.all('member_lodges'), 'seq', 'id')) if (ids.has(l.member_id)) (byM.get(l.member_id) || byM.set(l.member_id, []).get(l.member_id)).push(l);
            let k = 0;
            for (const ls of byM.values()) { const p = feePlan(ls); for (const [id, r] of p) tx.update('member_lodges', id, { fee_rank: r }); if (p.length) k++; }
            return k;
          });
          flash(`✓ Ορίστηκε η Στοά πλήρους συνδρομής σε ${n ?? ids.size} μέλη.`); go('/members/issues', { t: 'nofull' });
        },
      });
      if (!all.length) toast('✓ Καμία ασυμβατότητα.');
    },
  };
}

