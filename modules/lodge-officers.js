// Σεβάσμιοι & Γραμματείς Στοών — μία σελίδα για όλες τις Στοές:
//   • γρήγορη εισαγωγή ανά Στοά (επιλογή από το Μητρώο Μελών → ονοματεπώνυμο, κινητό, email· «Αποθήκευση & επόμενη Στοά»),
//   • θητεία (πρώτη φορά από · τρέχουσα από · λήγει), πότε γίνεται η Εγκατάσταση κατά τον Εσωτερικό Κανονισμό,
//     ερώτημα «ελέγχθηκε ότι ο Εσωτερικός Κανονισμός είναι εγκεκριμένος από τη Μεγάλη Γραμματεία;»,
//   • δηλώσεις των Γραμματέων από την Πύλη Γραμματέων (Code.gs έκδοση 10) — ελέγχονται και εγκρίνονται εδώ,
//   • προεπισκόπηση / έλεγχος όλων με σημάδια ελλείψεων, φίλτρα, εκτύπωση και Excel.
// Σωστή γραφή ονομάτων (core/names.js): «Δημήτριος», όχι «ΔΗΜΗΤΡΙΟΣ» ή «Δημητριος»· ξένα ονόματα «John Smith».
// Τα στοιχεία επικοινωνίας είναι του μέλους (Μητρώο Μελών): με την αποθήκευση το κινητό / email περνούν και στο Μητρώο.
import { db } from '../core/store.js';
import { module, bind, toast, go, flash, table } from '../core/app.js';
import { esc, fmtDate, today, addDays, EMAIL_RE, matches, exportXlsx } from '../core/util.js';
import { attachPicker, memberItems } from '../core/pickers.js';
import { lodgeOfficer, fullName, matchMember } from '../core/officers.js';
import { properName, nameIssue } from '../core/names.js';
import { lodgesAll, lodgeNoKey } from './lodges.js';
import { portalReady, syncLodgeInfo } from './lodge-portal.js';

const T = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
export const ROLES = { master: 'Σεβάσμιος', secretary: 'Γραμματέας' };
export const KAN = { yes: '✓ Ναι, εγκεκριμένος', no: '✗ Όχι', unknown: 'Δεν το γνωρίζουν' };
const SOON_DAYS = 60;
const digits = (v) => String(v || '').replace(/\D/g, '');
const tel = (v) => (T(v) ? `<a href="tel:${esc(String(v).replace(/[^\d+]/g, ''))}">${esc(v)}</a>` : '');

// Επιστολή «Έγκριση Εσωτερικού Κανονισμού» της εφαρμογής για τη Στοά (τεκμήριο για το ερώτημα Κανονισμού)
export function kanonismosLetters(l) {
  const no = lodgeNoKey(l.number);
  return db.all('letters').filter((x) => lodgeNoKey(x.approval_lodge) === no && x.approval_lodge && x.status !== 'draft');
}

// Στοιχεία θέσης: όνομα / κινητό / email (από το Μητρώο όταν υπάρχει σύνδεση) + θητεία
export function officerInfo(l, role) {
  const o = lodgeOfficer(l, role) || {};
  // email: το προσωπικό του μέλους (Μητρώο)· το email «θέσης» του Γραμματέα (για την Πύλη) μένει στην καρτέλα της Στοάς
  return { ...o, email: T(o.personal_email) || T(l[role + '_email']) || T(o.email), since: T(l[role + '_since']), from: T(l[role + '_term_from']), to: T(l[role + '_term_to']) };
}

// Ελλείψεις / προειδοποιήσεις ανά Στοά
export function lodgeIssues(l, now = today()) {
  const out = [];
  for (const role of Object.keys(ROLES)) {
    const o = officerInfo(l, role), R = ROLES[role];
    if (!T(o.name)) { out.push(`${R}: δεν έχει δηλωθεί`); continue; }
    if (!o.id) out.push(`${R}: δεν βρέθηκε στο Μητρώο`);
    const ni = nameIssue(o.name); if (ni) out.push(`${R}: όνομα ${ni}`);
    if (!T(o.mobile)) out.push(`${R}: χωρίς κινητό`); else if (digits(o.mobile).length < 10) out.push(`${R}: κινητό με λιγότερα από 10 ψηφία`);
    if (!T(o.email)) out.push(`${R}: χωρίς email`); else if (!EMAIL_RE.test(T(o.email).split(/[;,\s]+/)[0])) out.push(`${R}: μη έγκυρο email`);
    if (!o.to) out.push(`${R}: χωρίς λήξη θητείας`);
    else if (o.to < now) out.push(`${R}: η θητεία έληξε ${fmtDate(o.to)}`);
    else if (o.to <= addDays(now, SOON_DAYS)) out.push(`${R}: η θητεία λήγει ${fmtDate(o.to)}`);
  }
  if (!T(l.installation_rule)) out.push('Εγκατάσταση κατά τον Κανονισμό: δεν έχει δηλωθεί');
  if (l.kanonismos_checked !== 'yes' && !kanonismosLetters(l).length) out.push('Εσωτερικός Κανονισμός: δεν έχει ελεγχθεί ως εγκεκριμένος');
  if (l.portal_officers_status === 'pending') out.push('Δήλωση από την Πύλη: περιμένει έγκριση');
  return out;
}

const statusPill = (l, iss) => (l.portal_officers_status === 'pending' ? '<span class="pill warn">⏳ Δήλωση Πύλης προς έγκριση</span>'
  : !iss.length ? `<span class="pill ok">✓ Πλήρη${l.officers_checked_at ? ' · ελέγχθηκαν' : ''}</span>` : `<span class="pill warn">⚠ ${iss.length}</span>`);
const termText = (o) => [o.since ? `1η φορά: ${fmtDate(o.since)}` : '', o.from || o.to ? `Θητεία: ${o.from ? fmtDate(o.from) : '…'} – ${o.to ? fmtDate(o.to) : '…'}` : ''].filter(Boolean).join('<br>');
function officerHtml(o) {
  if (!T(o.name)) return '<span class="vwarn">— δεν έχει δηλωθεί</span>';
  return `${o.id ? `<a href="#/members/${o.id}"><b>${esc(o.name)}</b></a>` : `<b>${esc(o.name)}</b> <span class="pill warn" title="Δεν βρέθηκε μοναδικό μέλος στο Μητρώο">⚠ χωρίς σύνδεση</span>`}`
    + `<br><small>${tel(o.mobile) || '<span class="vwarn">χωρίς κινητό</span>'} · ${T(o.email) ? `<a href="mailto:${esc(o.email)}">${esc(o.email)}</a>` : '<span class="vwarn">χωρίς email</span>'}</small>`
    + (termText(o) ? `<br><small class="muted">${termText(o)}</small>` : '');
}
const kanHtml = (l) => { const ls = kanonismosLetters(l);
  return `${l.kanonismos_checked ? esc(KAN[l.kanonismos_checked] || '') : '<span class="muted">— δεν απαντήθηκε</span>'}${ls.length ? `<br><small>📜 Έγκριση: ${ls.map((x) => `<a href="#/letters/${x.id}">${esc(x.protocol_no || 'επιστολή')}</a>`).join(', ')}</small>` : ''}${l.doc_kanonismos ? `<br><small><a href="${esc(l.doc_kanonismos)}" target="_blank" rel="noopener">PDF Στοάς ↗</a></small>` : ''}`; };

const FILTERS = { all: 'Όλες', issues: 'Με ελλείψεις', pending: 'Δηλώσεις Πύλης προς έγκριση', expiring: `Θητεία λήγει / έληξε (${SOON_DAYS} ημέρες)`, ok: 'Πλήρεις' };
function listRows(query) {
  const f = FILTERS[query.f] ? query.f : 'all', q = T(query.q);
  return lodgesAll(true).map((l) => ({ l, iss: lodgeIssues(l) })).filter(({ l, iss }) => {
    if (q && !matches(q, l.number, l.name, l.provincial, officerInfo(l, 'master').name, officerInfo(l, 'secretary').name)) return false;
    if (f === 'issues') return iss.length > 0;
    if (f === 'pending') return l.portal_officers_status === 'pending';
    if (f === 'expiring') return iss.some((x) => /θητεία (λήγει|έληξε)/.test(x));
    if (f === 'ok') return !iss.length;
    return true;
  });
}

function listPage({ query = {} }) {
  const rows = listRows(query), all = lodgesAll(true), f = FILTERS[query.f] ? query.f : 'all';
  const pending = all.filter((l) => l.portal_officers_status === 'pending').length, full = all.filter((l) => !lodgeIssues(l).length).length;
  return {
    title: 'Σεβάσμιοι & Γραμματείς Στοών',
    html: `<div class="hero"><h1>👑 Σεβάσμιοι & Γραμματείς Στοών</h1></div>
<p class="muted">Για κάθε Στοά: Σεβάσμιος και Γραμματέας (ονοματεπώνυμο, κινητό, email από το Μητρώο Μελών), θητεία, Εγκατάσταση κατά τον Εσωτερικό Κανονισμό
και αν ελέγχθηκε ότι ο Κανονισμός είναι εγκεκριμένος. Οι Γραμματείς τα δηλώνουν και στην <a href="#/lodge-portal">Πύλη Γραμματέων</a> (📋 Στοιχεία Στοάς)·
οι δηλώσεις τους εμφανίζονται εδώ ως «⏳ προς έγκριση» και περνούν μόνο όταν τις εγκρίνετε.
<small>Για τα νέα πεδία της Πύλης χρειάζεται ο <a href="https://webappngdsib.github.io/NGLG-Grand-Secretary/lodge/apps-script/Code.gs" target="_blank" rel="noopener">Code.gs έκδοση 10</a> (νέα ανάπτυξη από τον info@ — «ℹ Πληροφορίες» στην <a href="#/lodge-portal">Πύλη</a>).</small></p>
<div class="toolbar noprint">
  <a class="btn primary" href="#/lodge-officers/${all[0] ? all[0].id : ''}" data-help="Γρήγορη εισαγωγή: η φόρμα της πρώτης Στοάς — με «Αποθήκευση & επόμενη» περνάτε όλες τις Στοές τη μία μετά την άλλη.">✎ Γρήγορη εισαγωγή (Στοά προς Στοά)</a>
  <button type="button" class="btn" data-act="sync" data-help="Φέρνει από την Πύλη Γραμματέων τις νέες δηλώσεις των Στοών (για έλεγχο και έγκριση).">⬇ Λήψη δηλώσεων από την Πύλη</button>
  <button type="button" class="btn" data-act="xlsx" data-help="Όλα τα στοιχεία του πίνακα σε Excel, για έλεγχο ή αρχείο.">⬇ Excel</button>
  <button type="button" class="btn" data-act="print" data-help="Εκτύπωση / PDF του πίνακα όπως φαίνεται (με τα φίλτρα).">🖨 Εκτύπωση</button>
  <span class="muted" id="lost"></span></div>
<p><b>${full}</b> από ${all.length} Στοές πλήρεις · ${pending ? `<a href="#/lodge-officers?f=pending"><b>${pending}</b> δηλώσεις Πύλης προς έγκριση</a>` : 'καμία δήλωση Πύλης σε εκκρεμότητα'}</p>
<form class="toolbar noprint" id="lofil"><input name="q" type="search" value="${esc(query.q || '')}" placeholder="🔎 Στοά, αριθμός, όνομα…">
<select name="f">${Object.entries(FILTERS).map(([k, v]) => `<option value="${k}"${k === f ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select><button class="btn">Φίλτρο</button>
<span class="muted">${rows.length} Στοές</span></form>
<div class="print-area">${table(['Στοά', 'Σεβάσμιος', 'Γραμματέας', 'Εγκατάσταση', 'Εσωτ. Κανονισμός', 'Κατάσταση', 'Ενέργειες'], rows.map(({ l, iss }) => [
      `<b>${esc(l.number)}</b> ${esc(l.name)}<br><small class="muted">${esc(l.provincial || '')}</small>`,
      officerHtml(officerInfo(l, 'master')), officerHtml(officerInfo(l, 'secretary')),
      `${T(l.installation_rule) ? esc(l.installation_rule) : '<span class="vwarn">— δεν δηλώθηκε</span>'}${l.next_installation ? `<br><small>Επόμενη: <b>${esc(fmtDate(l.next_installation))}</b></small>` : ''}`,
      kanHtml(l),
      `${statusPill(l, iss)}${iss.length ? `<details class="iss"><summary><small>ελλείψεις</small></summary><small>${iss.map(esc).join('<br>')}</small></details>` : ''}`,
      `<a class="btn small" href="#/lodge-officers/${l.id}">${l.portal_officers_status === 'pending' ? '✓ Έλεγχος & έγκριση' : '✎ Αλλαγή'}</a>`]))}</div>`,
    mount(el) {
      el.querySelector('#lofil').addEventListener('submit', (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); go('/lodge-officers', Object.fromEntries(Object.entries(d).filter(([, v]) => v && v !== 'all'))); });
      bind(el, {
        async sync() {
          if (!portalReady()) { toast('Χρειάζεται πρώτα σύνδεση με την Πύλη Γραμματέων (#/lodge-portal).', 'error'); return; }
          const st = el.querySelector('#lost'); st.textContent = '⏳ Λήψη…';
          try { const n = await syncLodgeInfo(); flash(n ? `Ενημερώθηκαν ${n} Στοές από την Πύλη.` : 'Δεν υπάρχουν νέες δηλώσεις.'); go('/lodge-officers', query); }
          catch (e) { toast(e.message || String(e), 'error'); } finally { st.textContent = ''; }
        },
        xlsx: () => exportXlsx('EMSTE_SEVASMIOI_GRAMMATEIS.xlsx', 'ΣΕΒΑΣΜΙΟΙ - ΓΡΑΜΜΑΤΕΙΣ', XLS_HEAD, rows.map(({ l, iss }) => xlsRow(l, iss)), XLS_HEAD.map((h) => Math.max(12, Math.min(40, h.length + 4)))),
        print: () => window.print(),
      });
    },
  };
}
const XLS_HEAD = ['Αρ. Στοάς', 'Στοά', 'Επαρχία', 'Σεβάσμιος', 'Κινητό Σεβ.', 'Email Σεβ.', 'Σεβ. 1η φορά', 'Θητεία Σεβ. από', 'Θητεία Σεβ. λήγει',
  'Γραμματέας', 'Κινητό Γρ.', 'Email Γρ.', 'Γρ. 1η φορά', 'Θητεία Γρ. από', 'Θητεία Γρ. λήγει', 'Εγκατάσταση κατά τον Κανονισμό', 'Επόμενη Εγκατάσταση',
  'Κανονισμός εγκεκριμένος', 'Κατάσταση', 'Ελλείψεις'];
function xlsRow(l, iss) {
  const m = officerInfo(l, 'master'), s = officerInfo(l, 'secretary');
  return [l.number, l.name, l.provincial || '', m.name || '', m.mobile || '', m.email || '', fmtDate(m.since), fmtDate(m.from), fmtDate(m.to),
    s.name || '', s.mobile || '', s.email || '', fmtDate(s.since), fmtDate(s.from), fmtDate(s.to), l.installation_rule || '', fmtDate(l.next_installation),
    (KAN[l.kanonismos_checked] || '').replace(/^[✓✗] /, '') || (kanonismosLetters(l).length ? 'Ναι (επιστολή έγκρισης)' : ''),
    l.portal_officers_status === 'pending' ? 'Δήλωση Πύλης προς έγκριση' : iss.length ? 'Με ελλείψεις' : 'Πλήρη', iss.join(' · ')];
}

// ── Φόρμα ανά Στοά (γρήγορη εισαγωγή + έλεγχος / έγκριση δήλωσης Πύλης) ─────────────────────────────────────────────
const FIELD = (role, k) => `${role}_${k}`;
function roleFields(l, role) {
  const o = officerInfo(l, role), R = ROLES[role];
  return `<fieldset class="card lo-role" data-role="${role}"><legend><b>${role === 'master' ? '👑' : '✒'} ${R}</b></legend>
<div class="grid">
<div class="full"><label>🔎 ${R} από το Μητρώο Μελών</label><input data-pick="${role}" placeholder="επώνυμο, όνομα, αρ. μητρώου…" autocomplete="off"></div>
<div><label>Ονοματεπώνυμο</label><input name="${FIELD(role, 'name')}" value="${esc(o.name || '')}" data-proper="1" placeholder="π.χ. Δημήτριος Παπαδόπουλος"><input type="hidden" name="${FIELD(role, 'id')}" value="${esc(o.id || '')}">
<small class="muted lo-link">${o.id ? '✓ συνδεδεμένος με το Μητρώο' : T(o.name) ? '⚠ δεν βρέθηκε στο Μητρώο' : ''}</small></div>
<div><label>Κινητό</label><input name="${FIELD(role, 'mobile')}" value="${esc(o.mobile || '')}" inputmode="tel" placeholder="69…"></div>
<div><label>Email</label><input name="${FIELD(role, 'email')}" value="${esc(T(o.email).split(/[;,\s]+/)[0] || '')}" inputmode="email" placeholder="όνομα@…"></div>
<div><label>${R} για πρώτη φορά από</label><input type="date" name="${FIELD(role, 'since')}" value="${esc(o.since)}"></div>
<div><label>Τρέχουσα θητεία από</label><input type="date" name="${FIELD(role, 'term_from')}" value="${esc(o.from)}"></div>
<div><label>Θητεία λήγει</label><input type="date" name="${FIELD(role, 'term_to')}" value="${esc(o.to)}"></div>
</div></fieldset>`;
}
function declHtml(l) {
  const d = l.portal_officers; if (!d) return '';
  const pend = l.portal_officers_status === 'pending', row = (lab, a, b) => { const same = T(a) === T(b); return `<tr${same ? '' : ' class="diff"'}><th>${esc(lab)}</th><td>${esc(a) || '—'}</td><td>${esc(b) || '—'}${same ? '' : ' <span class="pill warn">νέο</span>'}</td></tr>`; };
  const rows = [];
  for (const role of Object.keys(ROLES)) {
    const cur = officerInfo(l, role), x = (d.officers || {})[role] || {}, R = ROLES[role];
    rows.push(row(`${R}`, cur.name, x.name), row(`${R} · κινητό`, cur.mobile, x.mobile), row(`${R} · email`, T(cur.email).split(/[;,\s]+/)[0], x.email),
      row(`${R} · 1η φορά`, fmtDate(cur.since), fmtDate(x.since)), row(`${R} · θητεία από`, fmtDate(cur.from), fmtDate(x.from)), row(`${R} · λήγει`, fmtDate(cur.to), fmtDate(x.to)));
  }
  rows.push(row('Εγκατάσταση κατά τον Κανονισμό', l.installation_rule, d.installation_rule), row('Επόμενη Εγκατάσταση', fmtDate(l.next_installation), fmtDate(d.next_installation)),
    row('Κανονισμός εγκεκριμένος', KAN[l.kanonismos_checked] || '', KAN[d.kanonismos_checked] || ''));
  return `<div class="card lo-decl${pend ? ' pending' : ''}"><h2>${pend ? '⏳ Δήλωση από την Πύλη Γραμματέων — προς έλεγχο και έγκριση' : '✓ Τελευταία δήλωση από την Πύλη (εγκρίθηκε)'}</h2>
<p class="muted">Από: ${esc(d.by || '—')} · ${esc(fmtDate(String(d.at || '').slice(0, 10)))}${l.portal_officers_reviewed_at ? ` · έλεγχος: ${esc(fmtDate(String(l.portal_officers_reviewed_at).slice(0, 10)))}` : ''}</p>
<table class="lo-cmp"><tr><th></th><th>Τώρα</th><th>Δήλωση Στοάς</th></tr>${rows.join('')}</table>
${pend ? `<div class="toolbar"><button type="button" class="btn primary" data-act="useDecl" data-help="Μεταφέρει τα δηλωμένα στοιχεία στη φόρμα (σωστή γραφή ονομάτων, σύνδεση με το Μητρώο) — ελέγξτε τα και πατήστε «Έγκριση & αποθήκευση».">⬇ Μεταφορά της δήλωσης στη φόρμα</button>
<button type="button" class="btn" data-act="rejectDecl" data-help="Η δήλωση δεν εγκρίνεται· τα στοιχεία μένουν όπως είναι.">✗ Απόρριψη δήλωσης</button></div>` : ''}</div>`;
}

function formPage({ params }) {
  const l = db.get('lodges', Number(params.id));
  if (!l) return { title: 'Στοά', html: '<p>Δεν βρέθηκε η Στοά. <a href="#/lodge-officers">← Σεβάσμιοι & Γραμματείς</a></p>' };
  const all = lodgesAll(true), i = all.findIndex((x) => x.id === l.id), prev = all[i - 1], next = all[i + 1], letters = kanonismosLetters(l), pend = l.portal_officers_status === 'pending';
  return {
    title: `Σεβάσμιος & Γραμματέας · ${l.number} ${l.name}`,
    html: `<p class="noprint"><a href="#/lodge-officers">← Όλες οι Στοές</a>${prev ? ` · <a href="#/lodge-officers/${prev.id}">‹ ${esc(prev.number)} ${esc(prev.name)}</a>` : ''}${next ? ` · <a href="#/lodge-officers/${next.id}">${esc(next.number)} ${esc(next.name)} ›</a>` : ''}
 · <a href="#/lodges/edit/${l.id}">Καρτέλα Στοάς</a></p>
<h1>👑 Στοά ${esc(l.name)} Αρ. ${esc(l.number)}</h1><p class="muted">${esc(l.provincial || '')}${i >= 0 ? ` · Στοά ${i + 1} από ${all.length}` : ''}</p>
${declHtml(l)}
<form id="loform">
${roleFields(l, 'master')}${roleFields(l, 'secretary')}
<fieldset class="card"><legend><b>🗓 Εγκατάσταση & Εσωτερικός Κανονισμός</b></legend><div class="grid">
<div><label>Πότε γίνεται η Εγκατάσταση σύμφωνα με τον Εσωτερικό Κανονισμό</label><input name="installation_rule" value="${esc(l.installation_rule || '')}" maxlength="200" placeholder="π.χ. το β΄ Σάββατο του Ιουνίου κάθε έτους"></div>
<div><label>Επόμενη Εγκατάσταση Σεβασμίου</label><input type="date" name="next_installation" value="${esc(l.next_installation || '')}"></div>
<div class="full"><label>Έχει ελεγχθεί ότι ο Εσωτερικός Κανονισμός της Στοάς είναι εγκεκριμένος από τη Μεγάλη Γραμματεία;</label>
<select name="kanonismos_checked"><option value="">— δεν απαντήθηκε —</option>${Object.entries(KAN).map(([k, v]) => `<option value="${k}"${l.kanonismos_checked === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>
<small class="muted">${letters.length ? `📜 Στην εφαρμογή υπάρχει επιστολή έγκρισης: ${letters.map((x) => `<a href="#/letters/${x.id}">${esc(x.protocol_no || 'επιστολή')}${x.letter_date ? ' · ' + esc(fmtDate(x.letter_date)) : ''}</a>`).join(', ')}` : 'Στην εφαρμογή δεν υπάρχει επιστολή «Έγκριση Εσωτερικού Κανονισμού» για τη Στοά.'}${l.doc_kanonismos ? ` · <a href="${esc(l.doc_kanonismos)}" target="_blank" rel="noopener">📜 Κανονισμός της Στοάς ↗</a>` : ''}</small></div>
</div></fieldset>
<div class="card"><label class="chk"><input type="checkbox" name="to_registry" checked> Το κινητό και το email περνούν και στην καρτέλα του μέλους στο Μητρώο Μελών</label>
<label class="chk"><input type="checkbox" name="checked"${l.officers_checked_at ? ' checked' : ''}> ✓ Τα στοιχεία ελέγχθηκαν από τη Μεγάλη Γραμματεία</label></div>
<div class="toolbar"><button class="btn primary" data-go="next">${pend ? '✓ Έγκριση & αποθήκευση' : '💾 Αποθήκευση'}${next ? ' & επόμενη Στοά ›' : ''}</button>
<button type="button" class="btn" data-act="saveStay">💾 Αποθήκευση</button><span id="loissues"></span></div>
</form>`,
    mount(el) {
      const f = el.querySelector('#loform');
      const issues = () => { const box = el.querySelector('#loissues'); const iss = lodgeIssues({ ...l, ...draft(f, l) }).filter((x) => !/Δήλωση από την Πύλη/.test(x)); box.innerHTML = iss.length ? `<span class="pill warn" title="${esc(iss.join('\n'))}">⚠ ${iss.length} ελλείψεις</span>` : '<span class="pill ok">✓ Πλήρη</span>'; };
      for (const role of Object.keys(ROLES)) {
        const nameEl = f.querySelector(`[name=${FIELD(role, 'name')}]`), idEl = f.querySelector(`[name=${FIELD(role, 'id')}]`), link = f.querySelector(`[data-role=${role}] .lo-link`);
        const setMember = (m) => { nameEl.value = fullName(m); idEl.value = m.id; link.textContent = '✓ συνδεδεμένος με το Μητρώο';
          const mob = f.querySelector(`[name=${FIELD(role, 'mobile')}]`), em = f.querySelector(`[name=${FIELD(role, 'email')}]`);
          if (m.mobile) mob.value = m.mobile; if (m.email) em.value = String(m.email).split(/[;,\s]+/)[0]; issues(); };
        attachPicker(f.querySelector(`[data-pick=${role}]`), memberItems, setMember);
        nameEl.addEventListener('change', () => {
          nameEl.value = properName(nameEl.value);
          const mid = nameEl.value ? matchMember(nameEl.value, l.number) : null, m = mid ? db.get('member_registry', mid) : null;
          if (m) setMember(m); else { idEl.value = ''; link.textContent = nameEl.value ? '⚠ δεν βρέθηκε στο Μητρώο — επιλέξτε από την αναζήτηση ή ελέγξτε τη γραφή' : ''; }
        });
      }
      f.addEventListener('input', issues); issues();
      const save = async (goNext) => {
        const d = Object.fromEntries(new FormData(f));
        try { await saveOfficers(l, d, { toRegistry: !!d.to_registry, checked: !!d.checked }); }
        catch (e) { toast(e.message || String(e), 'error'); return; }
        flash(`Στοά ${l.number}: τα στοιχεία αποθηκεύτηκαν${pend ? ' — η δήλωση της Πύλης εγκρίθηκε' : ''}.`);
        go(goNext && next ? `/lodge-officers/${next.id}` : `/lodge-officers/${l.id}`);
      };
      f.addEventListener('submit', (e) => { e.preventDefault(); save(true); });
      bind(el, {
        saveStay: () => save(false),
        useDecl() {
          const d = l.portal_officers || {};
          for (const role of Object.keys(ROLES)) {
            const x = (d.officers || {})[role] || {}, set = (k, v) => { if (T(v)) f.querySelector(`[name=${FIELD(role, k)}]`).value = v; };
            if (T(x.name)) { const n = f.querySelector(`[name=${FIELD(role, 'name')}]`); n.value = x.name; n.dispatchEvent(new Event('change')); }
            set('mobile', x.mobile); set('email', x.email); set('since', x.since); set('term_from', x.from); set('term_to', x.to);
          }
          if (T(d.installation_rule)) f.installation_rule.value = d.installation_rule;
          if (T(d.next_installation)) f.next_installation.value = d.next_installation;
          if (d.kanonismos_checked) f.kanonismos_checked.value = d.kanonismos_checked;
          f.checked.checked = true; issues(); toast('Η δήλωση μεταφέρθηκε στη φόρμα — ελέγξτε τα στοιχεία και πατήστε «Έγκριση & αποθήκευση».');
        },
        async rejectDecl() {
          await db.save(`Στοά ${l.number}: απόρριψη δήλωσης Πύλης (Σεβάσμιος/Γραμματέας)`, (tx) => tx.update('lodges', l.id, { portal_officers_status: 'rejected', portal_officers_reviewed_at: new Date().toISOString() }));
          flash('Η δήλωση απορρίφθηκε· τα στοιχεία έμειναν όπως ήταν.'); go(`/lodge-officers/${l.id}`);
        },
      });
    },
  };
}
// Τιμές της φόρμας ως πεδία Στοάς (για τον έλεγχο ελλείψεων πριν την αποθήκευση)
function draft(f, l) {
  const d = Object.fromEntries(new FormData(f)), out = { installation_rule: T(d.installation_rule), next_installation: d.next_installation || '', kanonismos_checked: d.kanonismos_checked || '', portal_officers_status: '' };
  for (const role of Object.keys(ROLES)) {
    out[role === 'master' ? 'master' : 'secretary'] = T(d[FIELD(role, 'name')]); out[role + '_id'] = Number(d[FIELD(role, 'id')]) || null;
    out[role + '_mobile'] = T(d[FIELD(role, 'mobile')]); out[role + '_email'] = T(d[FIELD(role, 'email')]);
    out[role + '_since'] = d[FIELD(role, 'since')] || ''; out[role + '_term_from'] = d[FIELD(role, 'term_from')] || ''; out[role + '_term_to'] = d[FIELD(role, 'term_to')] || '';
    if (role === 'secretary') { out.secretary_last = ''; out.secretary_first = ''; out.secretary_email = T(d[FIELD(role, 'email')]) || T(l.secretary_email); }
  }
  return out;
}

// Αποθήκευση: Στοά (θέσεις, θητεία, Εγκατάσταση, Κανονισμός) + Μητρώο Μελών (κινητό / email του μέλους)
export async function saveOfficers(l, d, { toRegistry = true, checked = false } = {}) {
  const patch = {}, reg = [];
  for (const role of Object.keys(ROLES)) {
    const R = ROLES[role], name = properName(T(d[FIELD(role, 'name')])), mob = T(d[FIELD(role, 'mobile')]).replace(/[^\d+ ]/g, ''), email = T(d[FIELD(role, 'email')]).toLowerCase();
    const from = d[FIELD(role, 'term_from')] || '', to = d[FIELD(role, 'term_to')] || '';
    if (mob && digits(mob).length < 10) throw new Error(`${R}: το κινητό πρέπει να έχει τουλάχιστον 10 ψηφία.`);
    if (email && !EMAIL_RE.test(email)) throw new Error(`${R}: μη έγκυρο email.`);
    if (from && to && to < from) throw new Error(`${R}: η λήξη της θητείας είναι πριν από την αρχή της.`);
    let id = Number(d[FIELD(role, 'id')]) || null;
    if (id && !db.get('member_registry', id)) id = null;
    if (!id && name) id = matchMember(name, l.number);
    const m = id ? db.get('member_registry', id) : null;
    Object.assign(patch, { [role]: m ? fullName(m) : name, [role + '_id']: m ? m.id : null, [role + '_since']: d[FIELD(role, 'since')] || '', [role + '_term_from']: from, [role + '_term_to']: to });
    if (role === 'secretary') Object.assign(patch, { secretary_last: '', secretary_first: '' });
    // κινητό / email: στο μέλος (Μητρώο)· χωρίς σύνδεση με μέλος → στη Στοά (εφεδρεία)
    if (m && toRegistry) {
      const up = {};
      if (mob && digits(mob).slice(-10) !== digits(m.mobile).slice(-10)) { up.mobile = mob; if (T(m.mobile)) up.other_mobiles = [T(m.mobile), T(m.other_mobiles)].filter(Boolean).join('; '); }
      const cur = T(m.email).split(/[;,\s]+/)[0] || '';
      if (email && email !== cur.toLowerCase()) { up.email = email; if (cur) up.other_emails = [cur, T(m.other_emails)].filter(Boolean).join('; '); }
      if (Object.keys(up).length) reg.push([m.id, up]);
      patch[role + '_mobile'] = ''; patch[role + '_email'] = '';
    } else { patch[role + '_mobile'] = mob; patch[role + '_email'] = email; }
    if (role === 'secretary' && email && !T(l.secretary_email)) patch.secretary_email = email; // email θέσης για την Πύλη, αν δεν υπάρχει
  }
  Object.assign(patch, { installation_rule: T(d.installation_rule).slice(0, 200), next_installation: d.next_installation || '', kanonismos_checked: KAN[d.kanonismos_checked] ? d.kanonismos_checked : '' });
  if (checked) Object.assign(patch, { officers_checked_at: new Date().toISOString() });
  if (l.portal_officers_status === 'pending') Object.assign(patch, { portal_officers_status: 'approved', portal_officers_reviewed_at: new Date().toISOString() });
  await db.save(`Στοά ${l.number} · ${l.name}: Σεβάσμιος & Γραμματέας${reg.length ? ` (+ Μητρώο: ${reg.length})` : ''}`, (tx) => {
    tx.update('lodges', l.id, patch);
    for (const [id, up] of reg) tx.update('member_registry', id, up);
  });
  return { patch, registry: reg.length };
}

module({ id: 'lodge-officers', routes: { '/lodge-officers': listPage, '/lodge-officers/:id': formPage } });
