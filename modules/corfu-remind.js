// Κέρκυρα 2026 — Ευγενική Υπενθύμιση σε όσους εν ενεργεία Μεγάλους Αξιωματικούς δεν έχουν δηλώσει μετακίνηση/διαμονή.
// Εν ενεργεία ΜΑΞ: corfu-2026/active-officers.json (επίσημος κατάλογος Μεγάλης Γραμματείας)· αλλιώς Επετηρίδα της εφαρμογής.
// Δηλώσεις: corfu-2026/attendees.json · Δικαιολογημένες απουσίες: corfu-2026/excused.json (εκτός υπενθύμισης, πορτοκαλί).
// Email: το ΚΥΡΙΟ email του Μητρώου (όχι τα «Άλλα email») + όποιο email έχει στείλει στις δηλώσεις.
// Επιλογή παραληπτών με κουτάκι ανά Μεγάλο Αξιωματικό· προσθήκη οποιουδήποτε μέλους από το Μητρώο· ένα email, όλοι σε Bcc,
// με προεπισκόπηση και επιβεβαίωση πριν φύγει.
import { module, bind, toast } from '../core/app.js';
import { db } from '../core/store.js';
import { esc, fmtDate } from '../core/util.js';
import { identify, person } from '../core/people.js';
import { senderFor } from '../core/mail.js';
import { publicOfficers } from './visits.js';
import { applyLogisticsOverrides, summarizeLogistics, roomCategory } from '../core/corfu-logistics.js';
import { galaCategoryHtml } from './home.js';
import { activeStewards } from './grand-stewards.js';

export const REMIND_SUBJECT = 'Ευγενική Υπενθύμιση — Δήλωση Συμμετοχής σε Μετακίνηση & Διαμονή Μεγάλων Αξιωματικών';
export const REMIND_BODY = `Αγαπητοί Σεβτ., Πσεβ., Λίαν Σεβ., Σεβ. Αδ.,

Δεν φαίνεται στο σύστημα συμμετοχής να έχει λάβει ενημέρωση η Μεγάλη Γραμματεία για τη μετακίνηση ή την επιθυμία φιλοξενίας σας, σύμφωνα με τις σχετικές επιστολές.

Η δήλωση δείπνου είναι ανεξάρτητη, μόνο για το δείπνο, και γίνεται στο www.nglgreece.org, στα ΝΕΑ, στη «Δήλωση Συμμετοχής».

Για τη διαμονή και τη μετακίνηση, παρακαλώ στείλτε email στο grand.secretary@nglgreece.gr με θέμα ακριβώς το εξής μοτίβο, ώστε να το αναγνωρίσει το σύστημα:
Διαμονή - Μετακίνηση Ονοματεπώνυμό σας (μόνον)

με κείμενο:
«Επιθυμώ να έρθω με το λεωφορείο της ΕΜΣτΕ» ή «Θα έρθω με ιδιωτικό μέσο»
και
«Θα διαμείνω φιλοξενούμενος της ΕΜΣτΕ σε δίκλινο με άλλον αδελφό» ή «Επιθυμώ να μείνω σε δίκλινο αποκλειστικά για εμένα, με κόστος 45€ ανά βραδιά».

Με Αφοσίωση και Αδελφική Αγάπη,

Πσεβ. Αδ. Δημήτριος Σκιαδόπουλος
Μέγας Γραμματέας
6951097562`;

// Αντιστοίχιση ονομάτων (ίδιος κανόνας με το Πινάκιο της σελίδας corfu-2026/: επώνυμο + όνομα, υποκοριστικά, aliases)
const NICK = { ΤΑΣΟΣ: 'ΑΝΑΣΤΑΣΙΟΣ', ΑΝΑΣΤΑΣΗΣ: 'ΑΝΑΣΤΑΣΙΟΣ', ΝΑΣΟΣ: 'ΑΘΑΝΑΣΙΟΣ', ΘΑΝΑΣΗΣ: 'ΑΘΑΝΑΣΙΟΣ', ΘΑΝΟΣ: 'ΑΘΑΝΑΣΙΟΣ', ΦΩΤΗΣ: 'ΦΩΤΙΟΣ', ΝΙΚΟΣ: 'ΝΙΚΟΛΑΟΣ',
  ΣΠΥΡΟΣ: 'ΣΠΥΡΙΔΩΝ', ΣΠΥΡΙΔΩΝΑΣ: 'ΣΠΥΡΙΔΩΝ', ΓΙΑΝΝΗΣ: 'ΙΩΑΝΝΗΣ', ΓΙΩΡΓΟΣ: 'ΓΕΩΡΓΙΟΣ', ΚΩΣΤΑΣ: 'ΚΩΝΣΤΑΝΤΙΝΟΣ', ΝΤΙΝΟΣ: 'ΚΩΝΣΤΑΝΤΙΝΟΣ', ΔΗΜΗΤΡΗΣ: 'ΔΗΜΗΤΡΙΟΣ',
  ΤΑΚΗΣ: 'ΔΗΜΗΤΡΙΟΣ', ΜΙΧΑΛΗΣ: 'ΜΙΧΑΗΛ', ΠΑΝΟΣ: 'ΠΑΝΑΓΙΩΤΗΣ', ΒΑΣΙΛΗΣ: 'ΒΑΣΙΛΕΙΟΣ', ΑΝΤΩΝΗΣ: 'ΑΝΤΩΝΙΟΣ', ΘΟΔΩΡΗΣ: 'ΘΕΟΔΩΡΟΣ', ΑΛΕΞΗΣ: 'ΑΛΕΞΑΝΔΡΟΣ',
  ΜΑΝΟΣ: 'ΕΜΜΑΝΟΥΗΛ', ΜΑΝΩΛΗΣ: 'ΕΜΜΑΝΟΥΗΛ', ΛΕΥΤΕΡΗΣ: 'ΕΛΕΥΘΕΡΙΟΣ', ΣΤΕΛΙΟΣ: 'ΣΤΥΛΙΑΝΟΣ', ΣΤΑΘΗΣ: 'ΕΥΣΤΑΘΙΟΣ', ΓΡΗΓΟΡΗΣ: 'ΓΡΗΓΟΡΙΟΣ', ΧΑΡΗΣ: 'ΧΑΡΑΛΑΜΠΟΣ',
  ΣΩΤΗΡΗΣ: 'ΣΩΤΗΡΙΟΣ', ΑΓΓΕΛΗΣ: 'ΑΓΓΕΛΟΣ' };
const toks = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleUpperCase('el-GR').replace(/\([^)]*\)/g, ' ').split(/[^A-ZΑ-Ω]+/u).filter((t) => t.length > 1);
const canon = (t) => NICK[t] || t;
function matchKind(att, offName) {
  const ot = toks(offName); if (ot.length < 2) return '';
  const sur = ot[0], first = ot.slice(1), at = toks(att.name);
  if (!at.includes(sur)) return '';
  const rest = at.filter((t) => t !== sur);
  return rest.some((a) => first.some((f) => canon(a) === canon(f) || (a.length > 3 && f.length > 3 && a.slice(0, 4) === f.slice(0, 4)))) ? 'full' : 'surname';
}
const offNames = (o) => [o.name, ...(o.aliases || [])];
const matchOff = (att, o) => { let best = ''; for (const n of offNames(o)) { const k = matchKind(att, n); if (k === 'full') return k; if (k) best = k; } return best; };
const uniq = (xs) => [...new Map(xs.filter(Boolean).map((e) => [String(e).toLowerCase(), String(e)])).values()];

// Μόνο το ΚΥΡΙΟ email του Μητρώου (πεδίο «Email» της εγγραφής του μέλους) — ΟΧΙ τα «Άλλα email»
// (π.χ. εταιρικά/γραφείου) — + το email από το οποίο έστειλε τη δήλωσή του.
export const primaryEmail = (p) => (p && p.member && String(p.member.email || '').split(/[;,\s]+/).find(Boolean)) || (p ? p.email : '') || '';
// hint: { member_id, email } — ρητή σύνδεση με το Μητρώο (overrides.json «member_id») όταν το όνομα της δήλωσης
// είναι υποκοριστικό/διαφορετικό (π.χ. ΤΑΣΟΣ → Αναστάσιος, ΦΩΤΗΣ → Φώτιος)· αλλιώς ταύτιση με όνομα + email
function emailsFor(name, extra = [], hint = {}) {
  const id = identify({ full_name: name, member_id: hint.member_id || null, email: hint.email || '' }), p = id ? person(id) : null;
  return { emails: uniq([primaryEmail(p), ...extra]), memberId: p ? p.id : null, inRegistry: !!p, mobile: p && !p.no_contact ? String(p.mobile || '').trim() : '' };
}
// → [{ name, title, status: ok|exc|pending, reason, emails, memberId }] σε τάξη προβαδίσματος
export function remindRows(attendees, officers, excused = []) {
  const act = officers.filter((o) => !/^Πρώην/.test(String(o.group || o.title || '').trim())).sort((a, b) => (a.rank || 0) - (b.rank || 0));
  const surCount = {}; for (const o of act) for (const n of offNames(o)) { const s = toks(n)[0]; surCount[s] = (surCount[s] || 0) + 1; }
  const used = new Set();
  return act.map((o) => {
    let hit = attendees.find((r) => !used.has(r) && matchOff(r, o) === 'full');
    if (!hit && offNames(o).some((n) => surCount[toks(n)[0]] === 1)) hit = attendees.find((r) => !used.has(r) && matchOff(r, o) === 'surname');
    if (hit) used.add(hit);
    const exc = hit ? null : excused.find((e) => matchOff(e, o) === 'full');
    const declaredMail = hit && hit.email && !/@nglgreece\.gr$/i.test(hit.email) ? [hit.email] : [];
    return { name: o.name, title: o.title, status: hit ? 'ok' : exc ? 'exc' : 'pending', reason: exc ? exc.reason || '' : '', ...emailsFor(o.name, declaredMail) };
  });
}

// Προσαρμογές Γραμματείας (corfu-2026/overrides.json): ορθά ονόματα (name_fix), συγκάτοικοι κ.λπ.
async function withOverrides(attendees) { try { return applyLogisticsOverrides(attendees, (await getJson('corfu-2026/overrides.json')).overrides || []); } catch { return attendees; } }
async function getJson(url) { const r = await fetch(url + '?fresh=' + Date.now(), { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }

async function page() {
  let attendees = [], officers = [], excused = [], src = '', err = '';
  try { attendees = await withOverrides((await getJson('corfu-2026/attendees.json')).attendees || []); } catch (e) { err = `Δεν φορτώθηκε η λίστα δηλώσεων (${e.message || e}). `; }
  try { const d = await getJson('corfu-2026/active-officers.json'); officers = d.officers || []; src = d.source || 'κατάλογος εν ενεργεία'; } catch { officers = publicOfficers(); src = 'Επετηρίδα της εφαρμογής'; }
  try { excused = (await getJson('corfu-2026/excused.json')).excused || []; } catch { excused = []; }
  const rows = remindRows(attendees, officers, excused);
  const extra = []; // πρόσθετοι παραλήπτες από το Μητρώο
  const n = (s) => rows.filter((x) => x.status === s).length, noMail = rows.filter((x) => x.status === 'pending' && !x.emails.length);
  const ST = { ok: ['✔ Δήλωσε', '#0d7a3e', '#e6f6ec'], exc: ['⚠ Δικαιολογημένη απουσία', '#b45309', '#fff1e0'], pending: ['✖ Δεν έχει δηλώσει', '#c01d1d', '#fdecec'] };
  const rowHtml = (x, i, kind = 'o') => {
    const [lab, col, bg] = ST[x.status] || ['➕ Πρόσθετος παραλήπτης', '#244d80', '#eef4fb'];
    return `<tr style="background:${bg}"><td><input type="checkbox" class="cf-pick" data-k="${kind}" data-i="${i}"${x.emails.length ? '' : ' disabled'}${(x.status === 'pending' || kind === 'x') && x.emails.length ? ' checked' : ''}></td>
<td><b>${esc(x.name)}</b>${x.title ? `<br><small class="muted">${esc(x.title)}</small>` : ''}</td><td style="color:${col};font-weight:700">${lab}${x.reason ? `<br><small style="font-weight:400">${esc(x.reason)}</small>` : ''}</td>
<td>${x.emails.length ? x.emails.map(esc).join('<br>') : `<span class="warn">— χωρίς email${x.inRegistry === false ? ' (δεν βρέθηκε στο Μητρώο)' : ' στο Μητρώο'}</span>`}</td></tr>`;
  };
  return {
    title: 'Κέρκυρα — Υπενθύμιση ΜΑΞ',
    html: `<h1>🚌 Κέρκυρα 2026 — Υπενθύμιση σε όσους δεν δήλωσαν</h1>
${err ? `<p class="warn">${esc(err)}</p>` : ''}
<p class="muted">Πηγή: ${esc(src)} · <b>${rows.length}</b> εν ενεργεία · <span style="color:#0d7a3e">δήλωσαν: <b>${n('ok')}</b></span> · <span style="color:#b45309">δικαιολογημένα απόντες: <b>${n('exc')}</b></span> ·
<b style="color:#c01d1d">δεν δήλωσαν: ${n('pending')}</b>${noMail.length ? ` · <span class="warn">χωρίς email: ${noMail.map((x) => esc(x.name)).join(', ')}</span>` : ''}.
<a href="corfu-2026/" target="_blank" rel="noopener">Λίστα δηλώσεων ↗</a> · <a href="corfu-2026/#max" target="_blank" rel="noopener">Πινάκιο ΜΑΞ ↗</a></p>
<p class="muted">Προεπιλογή: όσοι <b>δεν έχουν δηλώσει</b>. Με τα κουτάκια βάζετε ή βγάζετε όποιον θέλετε (και όσους δήλωσαν ή απουσιάζουν)· χρησιμοποιείται το <b>κύριο email</b> του Μητρώου (όχι τα «Άλλα email») και όποιο email έστειλε τη δήλωση.</p>
<div class="card tablecard"><table><thead><tr><th><input type="checkbox" id="cfAll" aria-label="Όλοι όσοι δεν δήλωσαν" checked></th><th>Μέγας Αξιωματικός</th><th>Κατάσταση</th><th>Email (Μητρώο / δήλωση)</th></tr></thead>
<tbody id="cfRows">${rows.map((x, i) => rowHtml(x, i)).join('') || '<tr><td colspan="4" class="warn">Δεν βρέθηκε κατάλογος εν ενεργεία Μεγάλων Αξιωματικών.</td></tr>'}</tbody>
<tbody id="cfExtra"></tbody></table>
<div style="padding:10px 12px"><label>➕ Προσθήκη παραλήπτη από το Μητρώο<input id="cfAdd" placeholder="🔎 Επώνυμο, όνομα ή email μέλους…" autocomplete="off"></label></div></div>
<div class="card"><label>Θέμα<input id="cfSubj" value="${esc(REMIND_SUBJECT)}"></label><label style="margin-top:8px">Κείμενο<textarea id="cfBody" rows="18">${esc(REMIND_BODY)}</textarea></label>
<div id="cfWho" class="card" style="margin:10px 0;background:#f8fafc"></div>
<p class="muted">Αποστολή από <b>${esc(senderFor('general'))}</b> · ένα email, <b>όλοι σε Bcc</b> (δεν βλέπει ο ένας τη διεύθυνση του άλλου) · πριν φύγει εμφανίζεται προεπισκόπηση για επιβεβαίωση.</p>
<div class="toolbar"><button class="btn primary big" data-act="send">📤 Αποστολή υπενθύμισης σε <span id="cfN">0</span></button>
<button class="btn big" data-act="draft">✉ Πρόχειρο στο Gmail (έλεγχος πριν την αποστολή)</button></div><div id="cfState" class="muted" style="margin-top:8px"></div></div>`,
    mount(el) {
      const pick = (k, i) => (k === 'x' ? extra : rows)[Number(i)];
      const picked = () => [...el.querySelectorAll('.cf-pick:checked')].map((c) => pick(c.dataset.k, c.dataset.i)).filter((x) => x && x.emails.length);
      const refresh = () => {
        const p = picked(), mails = uniq(p.flatMap((x) => x.emails));
        el.querySelector('#cfN').textContent = p.length;
        el.querySelector('#cfWho').innerHTML = p.length
          ? `<b>Θα σταλεί σε ${p.length} (${mails.length} email):</b><br>${p.map((x) => `${esc(x.name)} <small class="muted">${esc(x.emails.join(', '))}</small>`).join('<br>')}`
          : '<span class="warn">Δεν έχει επιλεγεί κανείς.</span>';
      };
      el.addEventListener('change', (e) => {
        if (e.target.id === 'cfAll') for (const c of el.querySelectorAll('.cf-pick[data-k="o"]:not(:disabled)')) { const x = rows[Number(c.dataset.i)]; if (x.status === 'pending') c.checked = e.target.checked; }
        refresh();
      });
      import('../core/pickers.js').then(({ attachPicker, memberItems }) => attachPicker(el.querySelector('#cfAdd'), memberItems, (it) => {
        const m = it.value, p = person(m.id), name = `${m.surname || ''} ${m.first_name || ''}`.trim();
        if (extra.some((x) => x.memberId === (p ? p.id : m.id)) || rows.some((x) => x.memberId && p && x.memberId === p.id)) { toast('Είναι ήδη στη λίστα — επιλέξτε το κουτάκι του.', 'error'); return; }
        extra.push({ name, title: '', status: 'extra', reason: '', emails: uniq([p ? primaryEmail(p) : String(m.email || '').split(/[;,\s]+/)[0]]), memberId: p ? p.id : m.id, inRegistry: true });
        el.querySelector('#cfExtra').innerHTML = extra.map((x, i) => rowHtml(x, i, 'x')).join('');
        el.querySelector('#cfAdd').value = ''; refresh();
      }));
      refresh();
      const msg = () => ({ to: senderFor('general'), bcc: uniq(picked().flatMap((x) => x.emails)).join(', '), subject: el.querySelector('#cfSubj').value.trim(), body: el.querySelector('#cfBody').value });
      const state = (h) => { el.querySelector('#cfState').innerHTML = h; };
      const ready = async () => {
        if (!picked().length) { toast('Δεν επιλέχθηκε κανείς με email.', 'error'); return null; }
        const { driveReady } = await import('../core/drive.js');
        if (!driveReady()) { state('<span class="warn">Για αποστολή από την εφαρμογή χρειάζεται το Google Client ID (Ρυθμίσεις → Google).</span>'); return null; }
        return import('../core/gmail.js');
      };
      bind(el, {
        async send() {
          const g = await ready(); if (!g) return;
          const names = picked().map((x) => x.name);
          // Προεπισκόπηση με δυνατότητα διόρθωσης: Προς / Κοιν. / Bcc (χειρόγραφα ή με όνομα από το Μητρώο), Θέμα, Κείμενο
          const m = await g.confirmSend({ from: senderFor('general'), msg: msg(), editable: true, note: `Επιλεγμένοι στη λίστα: ${names.length} (Bcc): ${names.join(', ')}. Μπορείτε να προσθέσετε ή να αφαιρέσετε διευθύνσεις παραπάνω.` });
          if (!m) return;
          const n = [m.to, m.cc, m.bcc].join(',').split(/[,;\s]+/).filter((x) => x.includes('@')).length;
          state('⏳ Αποστολή…');
          try { await g.sendNow(m, [], 'general'); state(`<span style="color:#0d7a3e"><b>✓ Στάλθηκε</b> (${n} διευθύνσεις)· από τη λίστα: ${esc(names.join(', '))}.</span>`); toast('✓ Η υπενθύμιση στάλθηκε.'); }
          catch (e) { state(`<span class="warn">${esc(e.message || e)}</span>`); }
        },
        async draft() {
          const g = await ready(); if (!g) return;
          try { const d = await g.createDraft(msg(), [], 'general'); state(`✓ Δημιουργήθηκε Πρόχειρο. <a href="${esc(g.draftWebUrl('general', d.messageId))}" target="_blank" rel="noopener">Άνοιγμα στο Gmail ↗</a>`); }
          catch (e) { state(`<span class="warn">${esc(e.message || e)}</span>`); }
        },
      });
    },
  };
}

// Πλακίδιο Αρχικής (17ο): Μεγάλη Συνέλευση 19 Δεκεμβρίου 2026 — δηλώσεις, Πινάκια, υπενθύμιση (οι αριθμοί φορτώνονται ζωντανά)
async function glRefresh() {
  const tile = document.querySelector('[data-tile="grand-lodge-2026"]');
  if (!tile) return;
  const quick = tile.querySelector('.gl-quick');
  quick.addEventListener('toggle', async () => {
    if (!quick.open) return;
    const output = quick.querySelector('[role="status"]');
    output.textContent = 'Φόρτωση δηλώσεων…';
    try {
      const [data, settings] = await Promise.all([
        getJson('corfu-2026/attendees.json'), getJson('corfu-2026/overrides.json')
      ]);
      const summary = summarizeLogistics(applyLogisticsOverrides(data.attendees, settings.overrides));
      output.innerHTML = `<dl class="gl-quick-totals">
<dt>Άτομα για το λεωφορείο της ΕΜΣΤΕ</dt><dd>${summary.bus}</dd>
<dt>Άτομα που ζήτησαν δικό τους δωμάτιο</dt><dd>${summary.privateRoom}</dd>
<dt>Δωρεάν δίκλινα ΕΜΣΤΕ</dt><dd>${summary.shared}</dd>
</dl><small>${summary.sharedBeds} αδελφοί · έως δύο ανά δωμάτιο${summary.sharedBeds % 2 ? ' · 1 κενή κλίνη' : ''}</small>`;
    } catch {
      output.textContent = 'Δεν φορτώθηκε η σύνοψη. Κλείστε τη και ανοίξτε τη ξανά.';
    }
  });
  refreshEmailCache();
  const box = tile.querySelector('.gl-live');
  try {
    const [a, o, x] = await Promise.all(['corfu-2026/attendees.json', 'corfu-2026/active-officers.json', 'corfu-2026/excused.json'].map((u) => getJson(u).catch(() => ({}))));
    const rows = remindRows(await withOverrides(a.attendees || []), o.officers || [], x.excused || []), c = (s) => rows.filter((r) => r.status === s).length;
    const sum = document.querySelector('[data-tile="grand-lodge-2026"] > summary');
    if (sum) { let b = sum.querySelector('.dnum'); if (!b) { b = document.createElement('span'); b.className = 'dnum'; sum.querySelector('.caret').before(b); } b.textContent = String((a.attendees || []).length); b.title = `${(a.attendees || []).length} δηλώσεις μετακίνησης · ${c('pending')} ΜΑΞ δεν δήλωσαν`; }
    box.innerHTML = `<div class="big">${(a.attendees || []).length} δηλώσεις μετακίνησης</div><small class="muted">ΜΑΞ: <b style="color:#0d7a3e">${c('ok')} δήλωσαν</b> · <b style="color:#b45309">${c('exc')} απόντες</b> · <b style="color:#c01d1d">${c('pending')} δεν δήλωσαν</b> (από ${rows.length})</small>`;
  } catch { box.innerHTML = '<small class="muted">Δεν φορτώθηκαν τα στοιχεία.</small>'; }
}
// Σχετικές επιστολές της Μεγάλης Γραμματείας (αρ. πρωτοκόλλου) — βοηθητικά αρχεία του πλακιδίου, άνοιγμα με κλικ
export const GL_LETTERS = ['20599', '20597'];
const letterByNo = (no) => db.all('letters').find((l) => String(l.protocol_no || l.protocol_seq || '').trim() === no);
function relatedLetters() {
  const items = GL_LETTERS.map((no) => {
    const l = letterByNo(no);
    if (!l) return `<li><a href="#/letters?q=${no}">📄 Επιστολή ${no}</a> <small class="muted">— δεν βρέθηκε στο Αρχείο (αναζήτηση)</small></li>`;
    const name = `Επιστολή ${no}${l.letter_date ? ' — ' + fmtDate(l.letter_date) : ''}${l.subject ? ' — ' + l.subject : ''}`;
    return `<li><a href="#/letters/${l.id}" title="Άνοιγμα επιστολής (προβολή · PDF · εκτύπωση)">📄 ${esc(name)}</a></li>`;
  });
  return `<section class="gl-section gl-letters" aria-label="Σχετικές επιστολές"><b>📎 Σχετικές επιστολές</b><ul>${items.join('')}</ul></section>`;
}
const glTile = () => { setTimeout(glRefresh, 0); return `<div class="dtile gold" data-tile="grand-lodge-2026"><h3><a href="corfu-2026/" target="_blank" rel="noopener">ΣΥΝΕΛΕΥΣΗ GALA- ΞΕΝ- ΜΕΤΑΚΙΝΗΣΗ</a></h3>
${relatedLetters()}
<section class="gl-section gl-travel" aria-label="Ξενοδοχείο και λεωφορείο">
<b>Ξενοδοχείο και λεωφορείο</b>
<div class="gl-live"><div class="big">…</div><small class="muted">Κέρκυρα · Μετακίνηση & Διαμονή ΜΑΞ</small></div>
<details class="gl-quick"><summary class="btn">Γρήγορη σύνοψη</summary><div role="status"></div></details>
<div class="acts"><a class="btn primary" href="corfu-2026/#synopsi" target="_blank" rel="noopener">Σύνοψη μετακίνησης και διαμονής</a><a class="btn" href="corfu-2026/" target="_blank" rel="noopener">📋 Πινάκιο δηλωσάντων</a><a class="btn" href="#/corfu-hosted">🏨 Φιλοξενία ΕΜΣτΕ — email</a><a class="btn" href="corfu-2026/#max" target="_blank" rel="noopener">🏛 Πινάκιο ΜΑΞ</a><a class="btn" href="#/corfu">📧 Υπενθύμιση σε όσους δεν δήλωσαν</a><a class="btn" href="#/claude-check">🤖 Έλεγχος email (Claude)</a></div></section>
${galaCategoryHtml()}</div>`; };

// ── Φιλοξενία ΕΜΣτΕ: email σε κάθε αδελφό με δωρεάν δίκλινο — Παρασκευή & Σάββατο, με τον συγκάτοικό του ──
// Email: όποιο email έστειλε τη δήλωση· αλλιώς το ΚΥΡΙΟ email του Μητρώου (μόνο μέσα στην εφαρμογή — ποτέ στη δημόσια σελίδα).
export const HOSTED_SUBJECT = 'Φιλοξενία ΕΜΣτΕ — Τακτική Μεγάλη Συνέλευση, Κέρκυρα 19 Δεκεμβρίου 2026';
export const hostedBody = (name, mate) => `Αγαπητέ Αδελφέ ${name},

Σας ενημερώνουμε ότι, σύμφωνα με τη δήλωσή σας για την Τακτική Μεγάλη Συνέλευση στην Κέρκυρα (Σάββατο 19 Δεκεμβρίου 2026), έχετε φιλοξενία από την Εθνική Μεγάλη Στοά της Ελλάδος σε δίκλινο δωμάτιο για τις βραδιές της Παρασκευής 18 και του Σαββάτου 19 Δεκεμβρίου 2026.

Συγκάτοικός σας θα είναι ο Αδελφός ${mate}.

Η ενημερωμένη λίστα μετακίνησης και διαμονής: https://webappngdsib.github.io/NGLG-Grand-Secretary/corfu-2026/

Με Αφοσίωση και Αδελφική Αγάπη,

Πσεβ. Αδ. Δημήτριος Σκιαδόπουλος
Μέγας Γραμματέας
6951097562`;
const okMail = (e) => e && !/@nglgreece\.gr$/i.test(e);
// → [{ name, roommate, hosted, emails, source }] για όλους τους δηλούντες
export function attendeeMails(records) {
  return records.map((r) => {
    const reg = emailsFor(r.name, [], { member_id: r.member_id, email: okMail(r.email) ? r.email : '' });
    const declared = okMail(r.email) ? [r.email] : [];
    const emails = declared.length ? declared : reg.emails;
    return { name: r.display_name || r.name, key: r.name, roommate: r.roommate || '', hosted: roomCategory(r) === 'shared' && !!r.roommate,
      emails, source: declared.length ? 'δήλωση' : emails.length ? 'Μητρώο' : '', inRegistry: reg.inRegistry, mobile: reg.mobile };
  });
}
const SENT_KEY = 'corfu_hosted_sent';
// Email του Μητρώου για τη δημόσια λίστα corfu-2026/: ΜΟΝΟ στον browser αυτής της συσκευής (ίδιο origin, localStorage) —
// δεν γράφεται ποτέ στο δημόσιο αποθετήριο. Ανανεώνεται σε κάθε άνοιγμα της Αρχικής ή του #/corfu-hosted.
export const EMAIL_CACHE_KEY = 'corfu2026-registry-emails';
export function cacheEmails(mails) {
  if (!db.all('member_registry').length) return 0;
  const map = {}, mobiles = {}; for (const x of mails) { if (x.emails.length) map[x.key] = x.emails[0]; if (x.mobile) mobiles[x.key] = x.mobile; }
  // κινητά (Πίνακας Λεωφορείου): επίσης μόνο σε αυτή τη συσκευή — ποτέ στο δημόσιο αποθετήριο
  try { localStorage.setItem(EMAIL_CACHE_KEY, JSON.stringify({ ts: new Date().toISOString(), map, mobiles })); } catch { return 0; }
  cacheStewards();
  return Object.keys(map).length;
}
// «ΕΝΗΜΕΡΩΣΗ ΜΕΓΑΛΟΥ ΤΕΛΕΤΑΡΧΗ» (corfu-2026/): ο κατάλογος των εν ενεργεία Μεγάλων Επιμελητών (Επετηρίδα) — ΜΟΝΟ σε αυτή
// τη συσκευή (localStorage, ίδιο origin), όπως τα email/κινητά· ποτέ στο δημόσιο αποθετήριο.
export const STEWARDS_CACHE_KEY = 'corfu2026-stewards';
export function cacheStewards() {
  let list = [];
  try { list = activeStewards().map((x) => ({ name: x.name, surname: x.surname, lodge: x.lodge, member_id: Number(x.member_id) || null })).filter((x) => x.name); } catch { return 0; }
  if (!list.length) return 0;
  try { localStorage.setItem(STEWARDS_CACHE_KEY, JSON.stringify({ ts: new Date().toISOString(), list })); } catch { return 0; }
  return list.length;
}
// Δείπνο 19/12: λίστα ονομάτων από τα ΑΠΕΣΤΑΛΜΕΝΑ «Επιβεβαίωση / Ενημέρωση Εγγραφής» (τρίωρος έλεγχος του Claude →
// ιδιωτικό files/corfu-2026/dinner-sent.json, χωρίς κινητά/email). Περνά στη σελίδα corfu-2026/ ΜΟΝΟ σε αυτή τη συσκευή
// (localStorage «corfu2026-gala»)· δεν αντικαθιστά πιο πρόσφατη λίστα από τη «🔑 Σύνδεση δείπνου» (ζωντανά από τον Worker).
export const GALA_CACHE_KEY = 'corfu2026-gala';
export function cacheDinner(data) {
  const rows = (data && Array.isArray(data.rows) ? data.rows : [])
    .map((x) => ({ name: String(x.name || ''), surname: String(x.surname || ''), office: String(x.office || ''), lodge: String(x.lodge || ''), partners: Number(x.partners) || 0 }))
    .filter((x) => x.name || x.surname);
  if (!rows.length) return 0;
  let cur = null; try { cur = JSON.parse(localStorage.getItem(GALA_CACHE_KEY) || 'null'); } catch { cur = null; }
  if (cur && cur.auto && cur.ts && Date.parse(cur.ts) > Date.parse(data.updated || 0)) return 0;
  try { localStorage.setItem(GALA_CACHE_KEY, JSON.stringify({ ts: data.updated || new Date().toISOString(), file: 'απεσταλμένα «Επιβεβαίωση Εγγραφής»', sheet: 'DEC 2026', sent: true, rows })); } catch { return 0; }
  return rows.length;
}
export async function refreshDinnerCache() {
  try {
    if (!db.hasFile('corfu-2026/dinner-sent.json')) return 0;
    const bytes = await db.file('corfu-2026/dinner-sent.json');
    return cacheDinner(JSON.parse(new TextDecoder().decode(bytes)));
  } catch { return 0; }
}
async function refreshEmailCache() {
  refreshDinnerCache();
  try {
    const [a, o] = await Promise.all([getJson('corfu-2026/attendees.json'), getJson('corfu-2026/overrides.json').catch(() => ({}))]);
    return cacheEmails(attendeeMails(applyLogisticsOverrides(a.attendees || [], o.overrides || [])));
  } catch { return 0; }
}
const sentLog = () => { try { return JSON.parse(db.setting(SENT_KEY) || '{}'); } catch { return {}; } };

async function hostedPage({ query = {} } = {}) {
  let rows = [], err = '';
  try {
    const [a, o] = await Promise.all([getJson('corfu-2026/attendees.json'), getJson('corfu-2026/overrides.json').catch(() => ({}))]);
    rows = attendeeMails(applyLogisticsOverrides(a.attendees || [], o.overrides || []).sort((x, y) => x.name.localeCompare(y.name, 'el')));
    cacheEmails(rows);
  } catch (e) { err = `Δεν φορτώθηκε η λίστα δηλώσεων (${e.message || e}).`; }
  const sent = sentLog(), hosted = rows.filter((x) => x.hosted), noMail = rows.filter((x) => !x.emails.length);
  const rowHtml = (x, i) => `<tr${x.hosted ? ' style="background:#eef8f2"' : ''}><td>${i + 1}</td><td><b>${esc(x.name)}</b></td>
<td>${x.roommate ? `👥 ${esc(x.roommate)}` : '<span class="muted">—</span>'}</td>
<td>${x.emails.length ? `${x.emails.map(esc).join('<br>')} <small class="muted">(${x.source})</small>` : `<span class="warn">— χωρίς email${x.inRegistry ? ' στο Μητρώο' : ' (δεν βρέθηκε στο Μητρώο)'}</span>`}</td>
<td>${x.hosted ? `<button class="btn ${sent[x.key] ? '' : 'primary'}" data-send="${i}"${x.emails.length ? '' : ' disabled'}>📤 Send</button>${sent[x.key] ? `<br><small style="color:#0d7a3e">✓ Στάλθηκε ${esc(fmtDate(sent[x.key]))}</small>` : ''}` : ''}</td></tr>`;
  return {
    title: 'Κέρκυρα — Φιλοξενία ΕΜΣτΕ',
    html: `<h1>🏨 Κέρκυρα 2026 — Ενημέρωση φιλοξενίας ΕΜΣτΕ</h1>
${err ? `<p class="warn">${esc(err)}</p>` : ''}
<p class="muted">Email όλων των δηλωσάντων: από τη δήλωσή τους ή το <b>κύριο email του Μητρώου</b> (μόνο εδώ, όχι στη δημόσια σελίδα).
Με <b>📤 Send</b> φεύγει στον αδελφό το επίσημο email της Μεγάλης Γραμματείας: φιλοξενία ΕΜΣτΕ Παρασκευή 18 & Σάββατο 19/12/2026 και ο συγκάτοικός του (πριν φύγει εμφανίζεται προεπισκόπηση).
Φιλοξενούμενοι με συγκάτοικο: <b>${hosted.length}</b>${noMail.length ? ` · <span class="warn">χωρίς email: ${noMail.map((x) => esc(x.name)).join(', ')}</span>` : ''}.
<a href="corfu-2026/" target="_blank" rel="noopener">Λίστα δηλώσεων ↗</a></p>
<p class="muted">Αποστολή από <b>${esc(senderFor('general'))}</b>.</p>
<div class="card tablecard"><table><thead><tr><th>Α/Α</th><th>Ονοματεπώνυμο</th><th>Συγκάτοικος</th><th>Email</th><th></th></tr></thead>
<tbody>${rows.map(rowHtml).join('')}</tbody></table></div><div id="chState" class="muted" style="margin-top:8px"></div>`,
    mount(el) {
      const state = (h) => { el.querySelector('#chState').innerHTML = h; };
      const send = async (x) => {
        const { driveReady } = await import('../core/drive.js');
        if (!driveReady()) { state('<span class="warn">Για αποστολή από την εφαρμογή χρειάζεται το Google Client ID (Ρυθμίσεις → Google).</span>'); return; }
        const g = await import('../core/gmail.js');
        const m = await g.confirmSend({ from: senderFor('general'), editable: true, note: `Φιλοξενία ΕΜΣτΕ · ${x.name} ↔ ${x.roommate}`,
          msg: { to: x.emails.join(', '), cc: '', bcc: '', subject: HOSTED_SUBJECT, body: hostedBody(x.name, x.roommate) } });
        if (!m) return;
        state('⏳ Αποστολή…');
        try {
          await g.sendNow(m, [], 'general');
          const log = { ...sentLog(), [x.key]: new Date().toISOString() };
          await db.save(`Κέρκυρα: email φιλοξενίας ${x.name}`, (tx) => tx.setting(SENT_KEY, JSON.stringify(log)));
          state(`<span style="color:#0d7a3e"><b>✓ Στάλθηκε</b> στον ${esc(x.name)} (${esc(m.to)}).</span>`); toast('✓ Το email φιλοξενίας στάλθηκε.');
          const b = el.querySelector(`[data-send="${rows.indexOf(x)}"]`); if (b) { b.classList.remove('primary'); b.insertAdjacentHTML('afterend', '<br><small style="color:#0d7a3e">✓ Στάλθηκε τώρα</small>'); }
        } catch (e) { state(`<span class="warn">${esc(e.message || e)}</span>`); }
      };
      el.addEventListener('click', (e) => { const b = e.target.closest('[data-send]'); if (b) send(rows[Number(b.dataset.send)]); });
      // Από τη δημόσια λίστα: #/corfu-hosted?send=ΟΝΟΜΑ → ανοίγει αμέσως η προεπισκόπηση
      const want = rows.find((x) => x.hosted && query.send && x.key === query.send);
      if (want && want.emails.length) setTimeout(() => send(want), 0);
      else if (query.send) state(`<span class="warn">Ο ${esc(query.send)} δεν έχει συγκάτοικο ή email — δείτε τη λίστα.</span>`);
    },
  };
}

module({ id: 'corfu-remind', routes: { '/corfu': page, '/corfu-hosted': hostedPage }, tile: { order: 96, render: glTile } });
