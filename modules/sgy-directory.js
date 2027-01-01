// Κατάλογος ανά συνεδρίαση. Μόνο ανάγνωση από την ιδιωτική βάση.
// Οι παλιότερες λίστες επικοινωνίας δεν προσθέτουν μέλη στο παρουσιολόγιο.
import { db } from '../core/store.js';
import { esc, foldName, longDate } from '../core/util.js';

export function latestDirectory(src = db) {
  return src.all('sgy_directory').filter(x => Array.isArray(x.members) && x.meeting)
    .reduce((latest, x) => !latest || latest.meeting < x.meeting ? x : latest, null);
}

const greek = new Intl.Collator('el', { sensitivity: 'base', numeric: true });
const compareName = (a, b) => greek.compare(a.surname, b.surname) || greek.compare(a.first_name, b.first_name);
const normal = x => foldName(x).replace(/[^\p{L}\d]+/gu, ' ').trim();
const unique = items => [...new Set(items.filter(Boolean))].sort(greek.compare);
const term = m => m.start && m.end ? `${m.start}–${m.end}` : '';
const duration = m => term(m) ? m.end - m.start : 0;
const years = n => n === 1 ? '1 έτος' : `${n} έτη`;
const fullname = m => `${m.surname} ${m.first_name}`;
const count = n => n === 1 ? '1 μέλος' : `${n} μέλη`;
const subject = 'Κατάλογος μελών ΣΓΥ';
const option = (v, label = v) => `<option value="${esc(v)}">${esc(label)}</option>`;
const alphabet = [...'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ'];
const byCommittee = (a, b) => greek.compare(a.name, b.name);
const styles = new URL('../css/sgy-directory.css', import.meta.url);
styles.search = new URL(import.meta.url).search;

const paths = {
  search: '<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>',
  print: '<path d="M6 9V3h12v6M6 17H3v-7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7h-3M6 14h12v7H6zM17 11h1"/>',
  pdf: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-6-6zM14 3v6h6M12 10v7m-3-3 3 3 3-3"/>',
  share: '<path d="M12 15V3m-5 5 5-5 5 5M5 12H3v9h18v-9h-2"/>',
  pen: '<path d="m14 6 4 4M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15l-1 5z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.4"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  tune: '<path d="M3 7h3m4 0h11m-18 10h11m4 0h3"/><circle cx="8" cy="7" r="2"/><circle cx="16" cy="17" r="2"/>',
  reset: '<path d="M3 4v6h6M3 10a9 9 0 1 1 2 8"/>',
  next: '<path d="m9 6 6 6-6 6"/>',
  back: '<path d="m10 5-7 7 7 7M3 12h18"/>',
  vacancy: '<circle cx="10" cy="7" r="4"/><path d="M3 21v-2a7 6 0 0 1 11-5M16 17h6"/>',
  sort: '<path d="M7 20V4m-4 4 4-4 4 4M17 4v16m-4-4 4 4 4-4"/>',
};
const icon = name => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`;
const select = (name, label, all, options) => `<label class="sd-${name}"><span class="sd-caption">${label}</span><select name="${name}">${option('', all)}${options}</select></label>`;
const roleOf = m => [...(m.roles || []), m.council_office].filter(Boolean).join(' · ');
const back = `<a class="sd-back" href="#/sgy">${icon('back')} Ενότητα ΣΓΥ</a>`;

function prepare(m, index) {
  const match = m.member_id && db.get('member_registry', m.member_id);
  const committees = [...(m.committees || [])].sort(byCommittee);
  const fields = [fullname(m), m.category, roleOf(m), m.province, term(m),
    ...committees.map(c => `Επιτροπή ${c.name} ${c.role}`)];
  if (match) fields.push(match.first_name, match.surname, match.first_name_variants, match.surname_variants);
  return { ...m, index, committees, linked: !!match, initial: normal(m.surname).charAt(0).toUpperCase(),
    text: normal(fields.join(' ')), span: term(m), length: duration(m) };
}

// Οι δύο συνθήκες πρέπει να αφορούν την ίδια συμμετοχή.
function matches(m, f) {
  if (f.category && m.category !== f.category) return false;
  if (f.initial && m.initial !== f.initial) return false;
  if (f.province && m.province !== f.province) return false;
  if (f.term && (m.span || '-') !== f.term) return false;
  if (f.end && String(m.end || '-') !== f.end) return false;
  if (f.duration && String(m.length) !== f.duration) return false;
  if (f.year && !(m.start <= +f.year && +f.year <= m.end)) return false;
  if (f.committee === '-') {
    if (m.committees.length || f.position) return false;
  } else if ((f.committee || f.position) && !m.committees.some(c =>
    (!f.committee || c.name === f.committee) && (!f.position || c.role === f.position))) return false;
  return f.words.every(w => m.text.includes(w));
}

function sorted(rows, order) {
  return rows.sort((a, b) => {
    if (order === 'desc') return compareName(b, a);
    if (order === 'early' || order === 'late') {
      if (Boolean(a.end) !== Boolean(b.end)) return a.end ? -1 : 1;
      if (a.end && a.end !== b.end) return (a.end - b.end) * (order === 'late' ? -1 : 1);
    }
    return compareName(a, b);
  });
}

// Στη στενή οθόνη η δεύτερη γραμμή χρησιμοποιεί σύντομους τίτλους.
// Το πλήρες κείμενο μένει στην αναζήτηση και στην καρτέλα του μέλους.
const shortCommittees = new Map([
  ['Διαδικασίας και Ειδικών Θεμάτων', 'Διαδικασίας'],
  ['Εξωτερικών Σχέσεων', 'Εξωτερικών'],
  ['Βιβλιοθήκης, Τέχνης και Δημοσιευμάτων', 'Βιβλιοθήκης'],
  ['Πληροφορήσεως και Επικοινωνίας', 'Επικοινωνίας'],
]);
const shortOffice = s => s.replace('Πρώην Μέγας Διδάσκαλος · Αντιπρόεδρος ΣΓΥ', 'Πρ. ΜΔ · Αντιπρ. ΣΓΥ').replace('Αναπληρωτής', 'Αναπλ.').replace('Επαρχιακός', 'Επαρχ.')
  .replace('Περιφερειακός', 'Περιφ.').replace('Μέγας Διδάσκαλος', 'ΜΔ').replace('Μέγας ', 'Μ. ')
  .replace('Δυτικής Ελλάδος & Πελοποννήσου', 'Δυτ. Ελλάδος & Πελ.');
const responsive = (full, short) => full === short ? esc(full)
  : `<span class="sd-full">${esc(full)}</span><span class="sd-short" title="${esc(full)}">${esc(short)}</span>`;

function memberRow(m, i, f) {
  const prioritized = c => c.name === f.committee ? 0 : c.role === 'Πρόεδρος' ? 1 : c.role === 'Μέλος' ? 2 : 3;
  const seats = [...m.committees].sort((a, b) => prioritized(a) - prioritized(b));
  const office = roleOf(m) || m.province || '';
  const category = m.category === 'Αιρετά' ? 'Αιρετό' : m.category === 'Διορισμένα' ? 'Διορισμένο' : m.category;
  const committees = seats.map((c, j) => {
    const title = c.role === 'Μέλος' ? '' : c.role;
    const label = responsive(c.name, shortCommittees.get(c.name) || c.name);
    const role = title ? ` <small>· ${responsive(title, title === 'Πρόεδρος' ? 'Πρ.' : title === 'Εξ αξιώματος' ? 'Εξ αξ.' : title)}</small>` : '';
    return `<span class="sd-seat${j >= 2 ? ' sd-rest' : ''}${c.name === f.committee ? ' sd-match' : ''}">${label}${role}</span>`;
  }).join('');
  return `<tr data-person="${m.index}" data-category="${esc(m.category)}">
    <td class="sd-who"><span class="sd-no">${String(i + 1).padStart(2, '0')}</span><button type="button" data-open="${m.index}" aria-haspopup="dialog"><strong>${esc(m.surname)}</strong> ${esc(m.first_name)}</button>
      ${office ? `<small class="sd-job">${responsive(office, shortOffice(office))}</small>` : ''}</td>
    <td class="sd-term"><span class="sd-kind">${esc(category)}${m.category !== category ? '<span class="sd-full"> μέλος</span>' : ''}</span>
      ${m.span ? `<small class="sd-span">${esc(m.span)}<span> · ${years(m.length)}</span></small>` : ''}</td>
    <td class="sd-until">${m.end ? `<span>${esc(m.end)}</span>` : '<span class="sd-dash" aria-label="Δεν αναφέρεται">—</span>'}</td>
    <td class="sd-groups${seats.length > 2 ? ' sd-many' : ''}">${committees ? `<span class="sd-seats">${committees}</span>` : '<span class="sd-dash" aria-label="Χωρίς καταχωρισμένη επιτροπή">—</span>'}
      ${seats.length > 1 ? `<small class="sd-compact-more noprint">+${seats.length - 1}</small>` : ''}
      ${seats.length > 2 ? `<small class="sd-more-seats noprint">+${seats.length - 2}</small>` : ''}</td>
    <td class="sd-arrow" aria-hidden="true">${icon('next')}</td>
  </tr>`;
}

function memberDetails(m) {
  const office = [roleOf(m), m.province].filter(Boolean).map(esc).join(' · ');
  return `<p class="sd-kicker">Μέλος ΣΓΥ</p><div data-category="${esc(m.category)}"><h2 id="sd-title">${esc(fullname(m))}</h2>
    <p><span class="sd-kind">${esc(m.category)}</span>${office ? `<br>${office}` : ''}</p></div>
    <p>${m.span ? `Θητεία <strong>${esc(m.span)}</strong> · ${years(m.length)}<br>Έτος λήξης <strong>${esc(m.end)}</strong>` : 'Στο παρουσιολόγιο δεν αναγράφεται έτος λήξης.'}</p>
    <h3>Επιτροπές</h3>
    ${m.committees.length ? m.committees.map(c => `<button type="button" class="sd-filter-by" data-committee="${esc(c.name)}"><span>${esc(c.name)}<small>${esc(c.role)}</small></span>${icon('next')}</button>`).join('') : '<p>Δεν αναφέρεται συμμετοχή στο πρακτικό.</p>'}
    ${m.linked ? `<a class="sd-record" href="#/members/${Number(m.member_id)}">Καρτέλα στο Μητρώο ${icon('next')}</a>` : '<p>Χωρίς επιβεβαιωμένη σύνδεση με το Μητρώο.</p>'}`;
}

function info(d) {
  return `<p class="sd-kicker">ΣΓΥ · ${esc(d.period)}</p><h2 id="sd-title">Πηγές του καταλόγου</h2>
    <h3>Παρουσιολόγιο · ${esc(longDate(d.meeting))}</h3>
    <p>Κάθε μέλος εμφανίζεται μία φορά με όλες τις ιδιότητές του. Οι θέσεις χωρίς όνομα καταγράφονται χωριστά. Τα έτη έναρξης και λήξης προέρχονται από το παρουσιολόγιο.</p>
    <h3>Πρακτικό · ${esc(longDate(d.minutes))}</h3>
    <p>Τα θέματα 6 και 9 αφορούν την εκλογή Αντιπροέδρου και τη σύνθεση των επιτροπών. Το ΣΓΥ ενέκρινε το πρακτικό στις ${esc(longDate(d.approved))}.</p>
    <p>Ο Πρόεδρος και ο Αντιπρόεδρος του ΣΓΥ μετέχουν εξ αξιώματος στις επιτροπές, σύμφωνα με τον Κανόνα 231.</p>
    ${(d.notes || []).map(x => `<p>${esc(x)}</p>`).join('')}`;
}

function vacancies(d) {
  return `<p class="sd-kicker">Παρουσιολόγιο · ${esc(longDate(d.meeting))}</p><h2 id="sd-title">Θέσεις χωρίς όνομα</h2>
    <ul>${d.vacancies.map(v => `<li><strong>${esc(v.role || v.province)}</strong><small data-category="${esc(v.category)}"><span class="sd-kind">${esc(v.category)}</span>${term(v) ? ` · ${esc(term(v))}` : ''}</small></li>`).join('')}</ul>
    <p>Οι θέσεις αυτές δεν προσμετρώνται στα μέλη του καταλόγου.</p>`;
}

// Οι λεζάντες προέρχονται από τις ίδιες επιλογές με τα φίλτρα της οθόνης.
function letterFilters(active) {
  return active.map(([key, value]) => {
    if (key === 'q') return `Αναζήτηση «${value}»`;
    if (key === 'category') return value === 'Εξ αξιώματος' ? 'Εξ αξιώματος μέλη' : `${value} μέλη`;
    const label = value.replace(' · ', ' ');
    if (key !== 'committee') return label;
    return label.replace(/ \(\d+\)$/, '').replace('Επιτροπή Χωρίς', 'Χωρίς');
  });
}

const manualSave = () => navigator.maxTouchPoints > 0 || matchMedia('(any-pointer: coarse)').matches ||
  /Android|Mobile|iPhone|iPad|iPod/i.test(navigator.userAgent) || window.self !== window.top;

// Ακόμη και αν ο περιηγητής αγνοήσει το download, δεν αντικαθιστά τον κατάλογο
// με διεύθυνση blob. Η λήψη περιορίζεται σε ξεχωριστό, μη ορατό πλαίσιο.
function saveLetter(result, file) {
  if (!('download' in HTMLAnchorElement.prototype)) throw new Error('Λήψη μη διαθέσιμη');
  const url = URL.createObjectURL(file.blob);
  const frame = document.createElement('iframe');
  frame.hidden = true;
  frame.title = 'Λήψη αρχείου';
  frame.setAttribute('sandbox', 'allow-same-origin allow-downloads');
  result.append(frame);
  setTimeout(() => { URL.revokeObjectURL(url); frame.remove(); }, 60000);
  const doc = frame.contentDocument;
  if (!doc?.body) throw new Error('Λήψη μη διαθέσιμη');
  const a = doc.createElement('a');
  a.download = file.name;
  a.href = url;
  doc.body.append(a);
  a.click();
}

function readyLetter(root, result, file, n) {
  const manual = manualSave();
  const pages = file.sheets.length === 1 ? '1 σελίδα' : `${file.sheets.length} σελίδες`;
  result.innerHTML = `<div class="sd-file-bar">
      <div class="sd-file-caption" role="status"><strong>Η επιστολή είναι έτοιμη</strong>
        <span>${count(n)} · ${pages}</span></div>
      <button type="button" data-dismiss-file aria-label="Κλείσιμο επιστολής">${icon('close')}</button>
      <div class="sd-file-options">
        <button type="button" data-save-file>${icon('pdf')} Λήψη PDF</button>
        <button type="button" data-share-file hidden>${icon('share')} Κοινοποίηση</button>
        <button type="button" data-print-file>${icon('print')} Εκτύπωση</button>
      </div>
      <p class="sd-file-message" role="status"></p>
      <button type="button" data-preview-file aria-controls="sd-preview" aria-expanded="${manual}">Προεπισκόπηση ${icon('next')}</button>
      <span class="sd-file-name">${esc(file.name)}</span>
    </div>
    <div class="sd-file-pages" id="sd-preview"></div>
    ${file.notice ? `<p class="sd-file-note">${esc(file.notice)}</p>` : ''}`;
  const $ = s => result.querySelector(s);
  const preview = $('#sd-preview'), toggle = $('[data-preview-file]'), message = $('.sd-file-message');
  preview.append(...file.sheets);
  preview.hidden = !manual;
  toggle.onclick = () => {
    preview.hidden = !preview.hidden;
    toggle.setAttribute('aria-expanded', String(!preview.hidden));
  };
  $('[data-dismiss-file]').onclick = () => {
    root.classList.remove('sd-print-letter');
    result.replaceChildren();
    root.querySelector('[data-pdf]').focus({ preventScroll: true });
  };
  const shareButton = $('[data-share-file]');
  try {
    const data = { files: [new File([file.blob], file.name, { type: 'application/pdf' })] };
    if (navigator.share && navigator.canShare?.(data)) {
      shareButton.hidden = false;
      shareButton.onclick = async () => {
        message.textContent = '';
        try { await navigator.share(data); }
        catch (err) {
          if (err.name !== 'AbortError') message.textContent = 'Η κοινοποίηση δεν είναι διαθέσιμη. Επιλέξτε «Λήψη PDF» ή «Εκτύπωση».';
        }
      };
    }
  } catch { /* Χωρίς υποστήριξη αρχείων στην κοινοποίηση. */ }
  $('[data-print-file]').onclick = () => {
    root.classList.add('sd-print-letter');
    const done = () => root.classList.remove('sd-print-letter');
    window.addEventListener('afterprint', done, { once: true });
    try { window.print(); }
    catch { done(); message.textContent = 'Η εκτύπωση δεν είναι διαθέσιμη. Δοκιμάστε τη λήψη του αρχείου.'; }
  };
  const save = () => {
    try {
      saveLetter(result, file);
      message.textContent = 'Αν δεν βρείτε το αρχείο στις λήψεις, επιλέξτε «Εκτύπωση» και «Αποθήκευση ως PDF».';
    } catch {
      message.textContent = 'Η λήψη δεν είναι διαθέσιμη εδώ. Επιλέξτε «Εκτύπωση» και «Αποθήκευση ως PDF».';
    }
  };
  $('[data-save-file]').onclick = save;
  if (manual) $('.sd-file-bar').scrollIntoView({ block: 'center' });
  else save();
}

function editSubject(view) {
  return `<p class="sd-kicker">Μεγάλη Γραμματεία</p><h2 id="sd-title">Επιστολή PDF</h2>
    <form id="sd-letter">
      <label>Θέμα επιστολής<textarea name="subject" rows="3" maxlength="160" required>${esc(subject)}</textarea></label>
      <p><b>${count(view.rows.length)}</b> · ${esc(view.order)}</p>
      <p>${esc(view.filters.join(' · ') || 'Όλα τα μέλη')}</p>
      <small>Η επιστολή περιέχει τίτλους, κατηγορίες και στοιχεία επικοινωνίας. Το αρχείο δημιουργείται στη συσκευή σας.</small>
      <button type="submit">${icon('pdf')} Δημιουργία PDF</button>
    </form>`;
}

export function directoryPage() {
  const d = latestDirectory();
  const css = `<link rel="stylesheet" href="${esc(styles.href)}">`;
  const title = 'Κατάλογος μελών ΣΓΥ';
  if (!d) return { title, html: `${css}<section class="sgyd">${back}<h1>${title}</h1><p>Δεν υπάρχει καταχωρισμένο παρουσιολόγιο σε αυτή τη βάση. Ελέγξτε τη σύνδεσή σας με τη βάση της Γραμματείας.</p></section>` };
  const members = d.members.map(prepare);
  const groups = unique(members.flatMap(m => m.committees.map(c => c.name)));
  const categories = ['', ...new Set(members.map(m => m.category))];
  const ranges = unique(members.map(m => m.span));
  const ends = unique(members.map(m => m.end));
  const coverage = unique(members.flatMap(m => m.span && m.length <= 100
    ? Array.from({ length: m.length + 1 }, (_, i) => Number(m.start) + i) : []));
  const heading = `<div class="sd-head">
    <img src="img/emblem.png" width="72" height="75" alt="">
    <div class="sd-title"><div class="sd-kicker">Συμβούλιο Γενικών Υποθέσεων</div><h1>${title}</h1>
    <div class="sd-meta"><span>${esc(d.period)} · </span>Παρουσιολόγιο ${esc(longDate(d.meeting))}</div></div>
    <div class="sd-head-actions noprint"><button type="button" data-popup="info">${icon('info')} Πηγές</button><button type="button" data-print>${icon('print')} Εκτύπωση</button></div>
  </div>`;
  const controls = `<form id="sd-form" class="noprint" autocomplete="off">
    <div class="sd-cats" role="group" aria-label="Κατηγορία μέλους">${categories.map(c =>
      `<button type="button" data-cat="${esc(c)}" aria-pressed="${!c}">${esc(c || 'Όλα τα μέλη')} <b>${c ? members.filter(m => m.category === c).length : members.length}</b></button>`).join('')}
      ${d.vacancies?.length ? `<button type="button" class="sd-vacant" data-popup="vacancies">${icon('vacancy')} ${d.vacancies.length} ${d.vacancies.length === 1 ? 'θέση' : 'θέσεις'} χωρίς όνομα</button>` : ''}
    </div>
    <div class="sd-fields">
      <label class="sd-search"><span class="sd-caption">Αναζήτηση</span><span>${icon('search')}<input type="search" name="q" placeholder="Όνομα, επώνυμο ή ιδιότητα" enterkeyhint="search" spellcheck="false"></span></label>
      ${select('committee', 'Επιτροπή', 'Όλες οι επιτροπές', groups.map(c => option(c, `${c} (${members.filter(m => m.committees.some(item => item.name === c)).length})`)).join('') + option('-', 'Χωρίς καταχωρισμένη επιτροπή'))}
      ${select('term', 'Θητεία', 'Όλες', ranges.map(x => option(x)).join('') + option('-', 'Εξ αξιώματος'))}
      ${select('end', 'Έτος λήξης', 'Όλα', ends.map(x => option(x)).join('') + option('-', 'Δεν αναφέρεται'))}
    </div>
    <div class="sd-fields sd-extra" id="sd-extra" hidden>
      ${select('province', 'Επαρχία ή περιφέρεια', 'Όλες', unique(members.map(m => m.province)).map(x => option(x)).join(''))}
      ${select('position', 'Ιδιότητα στην επιτροπή', 'Όλες', unique(members.flatMap(m => m.committees.map(c => c.role))).map(x => option(x)).join(''))}
      ${select('duration', 'Διάρκεια θητείας', 'Όλες', unique(members.map(m => m.length)).map(n => option(n, years(n))).join(''))}
      ${select('year', 'Έτος θητείας', 'Όλα', coverage.map(y => option(y)).join(''))}
    </div>
    <div class="sd-tools"><button type="button" data-extra aria-expanded="false" aria-controls="sd-extra">${icon('tune')} <span>Περισσότερα φίλτρα</span></button><button type="button" data-index aria-controls="sd-index" aria-expanded="false" aria-label="Αρχικό επωνύμου">Α–Ω</button><button type="button" data-reset>${icon('reset')} Καθαρισμός</button></div>
    <div class="sd-abc" id="sd-index" role="group" aria-label="Αρχικό επωνύμου">${['', ...alphabet].map(x =>
      `<button type="button" data-letter="${x}" aria-pressed="${!x}" ${x && !members.some(m => m.initial === x) ? 'disabled' : ''}>${x || 'Όλα'}</button>`).join('')}</div>
  </form>`;

  return {
    title,
    html: `${css}<section class="sgyd print-area" lang="el">
      <div class="sd-outer">
      <div class="sd-nav noprint">${back}<a href="#/">Αρχική</a></div>
      ${heading}${controls}
      <div class="sd-results"><h2 aria-live="polite" aria-atomic="true" id="sd-count"></h2>
        <label class="sd-order noprint">${icon('sort')}<select name="order" aria-label="Ταξινόμηση">
          ${option('asc','Επώνυμο Α–Ω')}${option('desc','Επώνυμο Ω–Α')}${option('early','Πρώτα οι κοντινότερες λήξεις')}${option('late','Πρώτα οι πιο μακρινές λήξεις')}
        </select></label>
        <div class="sd-pdf-actions noprint" role="group" aria-label="Επιστολή Μεγάλης Γραμματείας">
          <button type="button" data-pdf disabled title="Λήψη καταλόγου με τίτλους, τηλέφωνα και ηλεκτρονικές διευθύνσεις">${icon('pdf')} <span>Επιστολή PDF</span></button>
          <button type="button" data-subject disabled aria-label="Αλλαγή θέματος επιστολής" title="Αλλαγή θέματος επιστολής" aria-haspopup="dialog">${icon('pen')}<span>Θέμα</span></button>
        </div>
      </div>
      <div id="sd-pdf-result" class="noprint"></div>
      <div id="sd-active"></div>
      <div class="sd-table"><table aria-label="Μέλη του Συμβουλίου Γενικών Υποθέσεων"><thead><tr>
        <th scope="col">Ονοματεπώνυμο · Ιδιότητα / Επαρχία</th><th scope="col">Κατηγορία · Θητεία</th><th scope="col">Λήξη</th><th scope="col">Επιτροπές</th><th aria-label="Προβολή"></th>
      </tr></thead><tbody></tbody></table>
      <div class="sd-empty" hidden><h3>Δεν βρέθηκαν μέλη</h3><p>Δοκιμάστε άλλη λέξη ή αφαιρέστε ένα φίλτρο.</p><button type="button" data-reset>Καθαρισμός φίλτρων</button></div></div>
      <div class="sd-foot noprint"><button type="button" data-popup="info">${icon('info')} Πηγές και παρατηρήσεις</button><button type="button" data-top>Επιστροφή στην αρχή ↑</button></div>
      <dialog class="sd-dialog" aria-labelledby="sd-title"><button type="button" data-close aria-label="Κλείσιμο">${icon('close')}</button><div></div></dialog>
      </div></section>`,
    mount(root) { wire(root.querySelector('.sgyd'), d, members); },
  };
}

function wire(root, d, members) {
  const $ = sel => root.querySelector(sel);
  const form = $('#sd-form'), order = $('[name=order]'), extra = $('#sd-extra'), more = $('[data-extra]');
  const dialog = $('.sd-dialog'), body = $('tbody');
  const pdfButton = $('[data-pdf]'), changeSubject = $('[data-subject]'), result = $('#sd-pdf-result');
  let category = '', initial = '', view, busy = false;
  const pdfState = () => {
    pdfButton.disabled = changeSubject.disabled = busy || !view.rows.length;
    pdfButton.setAttribute('aria-busy', String(busy));
    pdfButton.querySelector('span').textContent = busy ? 'Ετοιμασία…' : 'Επιστολή PDF';
  };
  const exportPdf = async (title = subject) => {
    if (busy || !view.rows.length) return;
    const selected = view;
    busy = true;
    pdfState();
    root.classList.remove('sd-print-letter');
    result.classList.remove('sd-error');
    result.innerHTML = '<span role="status">Ετοιμάζεται η επιστολή…</span>';
    let timer;
    try {
      const prepare = import('./sgy-directory-pdf.js').then(({ directoryLetter }) =>
        directoryLetter({ ...selected, subject: title, meeting: d.meeting, period: d.period }));
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Έληξε ο χρόνος αναμονής')), 25000);
      });
      const file = await Promise.race([prepare, timeout]);
      if (root.isConnected && view === selected) readyLetter(root, result, file, selected.rows.length);
    } catch (err) {
      if (view !== selected || !root.isConnected) return;
      result.classList.add('sd-error');
      result.innerHTML = '<span role="alert">Δεν ολοκληρώθηκε η προετοιμασία. Ελέγξτε τη σύνδεσή σας.</span> <button type="button" data-retry-file>Νέα προσπάθεια</button>';
      result.querySelector('[data-retry-file]').onclick = () => exportPdf(title);
      console.warn('ΣΓΥ · Επιστολή PDF', err.message);
    } finally {
      clearTimeout(timer);
      busy = false;
      pdfState();
    }
  };
  const draw = () => {
    const read = Object.fromEntries(new FormData(form));
    const f = { ...read, category, initial, words: normal(read.q).split(' ').filter(Boolean) };
    const rows = sorted(members.filter(m => matches(m, f)), order.value);
    $('#sd-count').textContent = rows.length === members.length ? count(rows.length) : `${rows.length} από ${count(members.length)}`;
    $('table').hidden = !rows.length;
    $('.sd-empty').hidden = !!rows.length;
    $('[data-print]').disabled = !rows.length;
    root.querySelectorAll('[data-cat]').forEach(b => b.setAttribute('aria-pressed', b.dataset.cat === category));
    root.querySelectorAll('[data-letter]').forEach(b => b.setAttribute('aria-pressed', b.dataset.letter === initial));
    const tags = { category, initial: initial && `Αρχικό ${initial}`, q: read.q.trim() };
    for (const select of form.querySelectorAll('select')) {
      if (select.value) tags[select.name] = select.parentNode.firstChild.textContent + ' · ' + select.selectedOptions[0].textContent;
    }
    const active = Object.entries(tags).filter(([, value]) => value);
    view = { rows, filters: letterFilters(active), order: order.selectedOptions[0].textContent,
      category, committee: f.committee === '-' ? '' : f.committee };
    root.classList.remove('sd-print-letter');
    result.textContent = '';
    pdfState();
    $('#sd-active').innerHTML = active.map(([key, text]) => `<button type="button" data-remove="${key}"${key === 'category' ? ` data-category="${esc(text)}"` : ''} aria-label="Αφαίρεση φίλτρου ${esc(text)}">${esc(text)} ${icon('close')}</button>`).join('');
    $('[data-reset]').disabled = !active.length && order.value === 'asc';
    body.innerHTML = rows.map((m, i) => memberRow(m, i, f)).join('');
  };
  const reset = () => {
    form.reset(); initial = category = ''; order.value = 'asc';
    if (!extra.hidden) more.click();
    if ($('#sd-index').classList.contains('sd-expanded')) $('[data-index]').click();
  };
  const show = html => {
    dialog.querySelector('div').innerHTML = html;
    dialog.showModal();
    dialog.scrollTop = 0;
  };
  const top = () => window.scrollTo(0, 0);
  form.addEventListener('submit', e => { e.preventDefault(); form.elements.q.blur(); });
  form.addEventListener('input', e => { if (e.target.name === 'q') draw(); });
  form.addEventListener('change', e => { if (e.target.matches('select')) draw(); });
  order.addEventListener('change', draw);
  dialog.addEventListener('submit', e => {
    if (e.target.id !== 'sd-letter') return;
    e.preventDefault();
    const title = e.target.elements.subject.value.trim();
    dialog.close();
    exportPdf(title || subject);
  });
  dialog.addEventListener('click', e => { if (e.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) dialog.close(); });
  root.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) {
      const row = e.target.closest('[data-person]');
      if (row && !window.getSelection()?.toString()) show(memberDetails(members[+row.dataset.person]));
      return;
    }
    const a = b.dataset;
    if ('close' in a) return dialog.close();
    if ('top' in a) return top();
    if ('print' in a) { root.classList.remove('sd-print-letter'); return window.print(); }
    if ('pdf' in a) return exportPdf();
    if ('subject' in a) {
      show(editSubject(view));
      $('#sd-letter textarea').select();
      return;
    }
    if ('open' in a) return show(memberDetails(members[+a.open]));
    if ('popup' in a) return show(a.popup === 'info' ? info(d) : vacancies(d));
    if ('index' in a) {
      const shown = $('#sd-index').classList.toggle('sd-expanded');
      b.setAttribute('aria-expanded', shown);
      return;
    }
    if ('extra' in a) {
      extra.hidden = !extra.hidden;
      more.setAttribute('aria-expanded', !extra.hidden);
      more.querySelector('span').textContent = extra.hidden ? 'Περισσότερα φίλτρα' : 'Λιγότερα φίλτρα';
      return;
    }
    if ('cat' in a) category = category === a.cat ? '' : a.cat;
    else if ('letter' in a) {
      initial = initial === a.letter ? '' : a.letter;
      if (matchMedia('(max-width:960px)').matches) {
        $('#sd-index').classList.remove('sd-expanded');
        $('[data-index]').setAttribute('aria-expanded', false);
        $('[data-index]').focus({ preventScroll: true });
      }
    }
    else if ('committee' in a) { dialog.close(); reset(); form.elements.committee.value = a.committee; top(); }
    else if ('reset' in a) { reset(); top(); }
    else if ('remove' in a) {
      if (a.remove === 'category') category = '';
      else if (a.remove === 'initial') initial = '';
      else form.elements[a.remove].value = '';
    } else return;
    draw();
  });
  draw();
}
