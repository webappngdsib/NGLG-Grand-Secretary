// Ο σκελετός της εφαρμογής: ενότητες (modules), διαδρομές (#/…), μενού, πλακίδια Αρχικής, μηνύματα, φόρμες.
// Κάθε ενότητα δηλώνεται με app.module({...}) στο δικό της αρχείο· το μενού και η Αρχική χτίζονται αυτόματα,
// οπότε για μια αλλαγή αρκεί να ανοίξει κανείς μόνο το αρχείο της ενότητας.
import { topics, topicsHtml } from './topics.js';
import { db } from './store.js';
import { attachFormatBars } from './rich.js';
import { esc } from './util.js';

const routes = [], menus = [], tiles = [], banners = [];
export const modules = [];

export function module(def) {
  modules.push(def);
  for (const [pattern, handler] of Object.entries(def.routes || {})) {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$');
    routes.push({ pattern, re, keys, handler, module: def.id });
  }
  for (const m of [].concat(def.menu || [])) menus.push({ order: 50, ...m, module: def.id });
  if (def.tile) tiles.push({ id: def.id, order: 50, ...(typeof def.tile === 'function' ? { render: def.tile } : def.tile) });
  if (def.banner) banners.push(def.banner);
}
export const allRoutes = () => routes.map((r) => r.pattern);
// Αρχική: κάθε πλακίδιο γίνεται συμπαγές «κουμπί-κατηγορία» (τίτλος + κύριος αριθμός) που ανοίγει από κάτω τις λεπτομέρειες
// και τις ενέργειές του (droplist). Οι ενότητες γράφουν τα πλακίδιά τους όπως πριν· η μετατροπή γίνεται μόνο εδώ.
export function chipTile(html) {
  if (typeof document === 'undefined') return html;
  const t = document.createElement('template'); t.innerHTML = html.trim();
  const tile = t.content.firstElementChild;
  if (!tile || !tile.classList.contains('dtile')) return html;
  const h3 = tile.querySelector(':scope > h3'), big = tile.querySelector(':scope > .big');
  const d = document.createElement('details'); d.className = tile.className + ' dchip';
  for (const a of tile.attributes) if (a.name !== 'class') d.setAttribute(a.name, a.value);
  const sum = document.createElement('summary'), body = document.createElement('div'); body.className = 'dchip-body';
  // ο τίτλος ανοίγει το αναδυόμενο (όχι τη σελίδα)· η σελίδα της ενότητας ως πρώτος σύνδεσμος μέσα σε αυτό
  const ta = h3 && h3.querySelector('a[href]');
  if (ta) { const open = document.createElement('a'); open.className = 'dchip-open'; open.href = ta.getAttribute('href'); if (ta.target) { open.target = ta.target; open.rel = 'noopener'; } open.textContent = 'Άνοιγμα →';
    tile.prepend(open); ta.replaceWith(...ta.childNodes); }
  if (h3) sum.append(h3);
  // στο κουμπί μόνο ο αριθμός (σήμα)· η πλήρης φράση (π.χ. «44 προσεχείς») στην αρχή του αναδυόμενου
  const num = big ? (/^\s*([\d.,]+\s*€?)/.exec(big.textContent) || [])[1] : '';
  if (num) { const b = document.createElement('span'); b.className = 'dnum'; b.textContent = num.trim(); b.title = big.textContent.trim(); sum.append(b); }
  sum.insertAdjacentHTML('beforeend', '<span class="caret">▾</span>');
  while (tile.firstChild) body.append(tile.firstChild);
  d.append(sum, body);
  return d.outerHTML;
}
export function tilesHtml() {
  const remaining = new Map([...tiles].sort((a, b) => a.order - b.order).map(t => [t.id, t]));
  function take(id) {
    const tile = remaining.get(id);
    if (!tile) return '';
    remaining.delete(id);
    try { return chipTile(tile.render() || ''); } catch (e) { console.error(e); return ''; }
  }
  const lead = `<div class="dash">${take('top-secret-tile')}</div>`;
  const sections = topicsHtml(lead, t => t.tiles.map(take).join(''));
  // Μια νέα ενότητα παραμένει διαθέσιμη ακόμη και πριν ενταχθεί σε ομάδα.
  return sections + (remaining.size ? `<div class="dash">${[...remaining.keys()].map(take).join('')}</div>` : '');
}
export const bannersHtml = () => banners.map((b) => { try { return b() || ''; } catch (e) { console.error(e); return ''; } }).join('');

// ---- Υπογράφων (Δημήτρης / Νικόλαος), αποθηκεύεται σε αυτή τη συσκευή ----
export const ACTORS = { dimitrios: 'Δημήτρης Σκιαδόπουλος', nikolaos: 'Νικόλαος Χατζηδημητρίου' };
export const actor = () => { try { return localStorage.getItem('nglg-actor') || 'dimitrios'; } catch { return 'dimitrios'; } };
export const setActor = (a) => { try { localStorage.setItem('nglg-actor', a); } catch { /* */ } };

// ---- Πλοήγηση ----
export const href = (path, query) => '#' + path + (query ? '?' + new URLSearchParams(Object.entries(query).filter(([, v]) => v !== '' && v != null)).toString() : '');
export function go(path, query) { const h = href(path, query); if (location.hash === h) render(); else location.hash = h; }
function parseHash() {
  const raw = location.hash.replace(/^#/, '');
  let h; try { h = decodeURI(raw) || '/'; } catch { h = raw || '/'; } // χαλασμένο «%» στη διεύθυνση: όχι λευκή σελίδα
  const [path, qs] = h.split('?');
  return { path: path || '/', query: Object.fromEntries(new URLSearchParams(qs || '')) };
}

// ---- Μηνύματα ----
export function toast(msg, kind = 'ok') {
  const box = document.getElementById('toasts');
  const t = document.createElement('div');
  t.className = 'toast ' + kind; t.textContent = msg; t.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  box.appendChild(t);
  setTimeout(() => t.remove(), kind === 'error' ? 9000 : 3500);
}
export function flash(msg) { sessionStorage.setItem('nglg-flash', msg); }

// Φόρμες: συλλογή τιμών, κλείδωμα κουμπιού κατά την αποθήκευση, εμφάνιση σφαλμάτων.
export function formData(form) {
  const o = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'checkbox') o[el.name] = el.checked;
    else if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; }
    else if (el.type === 'file') o[el.name] = el.multiple ? [...el.files] : el.files[0] || null;
    else if (el.multiple && el.tagName === 'SELECT') o[el.name] = [...el.selectedOptions].map((x) => x.value);
    else o[el.name] = el.value;
  }
  return o;
}
export function onSubmit(form, fn) {
  if (typeof form === 'string') form = document.querySelector(form);
  if (!form) return;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btns = form.querySelectorAll('button');
    btns.forEach((b) => (b.disabled = true));
    try { await fn(formData(form), e.submitter, form); }
    catch (err) { console.warn(err); toast(err.message || String(err), 'error'); }
    finally { btns.forEach((b) => (b.disabled = false)); }
  });
}
export class UserError extends Error {}
export const fail = (msg) => { throw new UserError(msg); };
export function confirmDo(msg) { return window.confirm(msg); }

// Ενέργειες σε κουμπιά: <button data-act="όνομα" data-id="5">, χειρίζονται από mount() → bind(el, {όνομα: fn})
export function bind(el, actions) {
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || !el.contains(b) || !actions[b.dataset.act]) return;
    e.preventDefault();
    b.disabled = true;
    try { await actions[b.dataset.act](b.dataset, b); }
    catch (err) { console.warn(err); toast(err.message || String(err), 'error'); }
    finally { b.disabled = false; }
  });
}

// ---- Σελίδα ----
function navHtml() {
  const groups = [...menus].sort((a, b) => a.order - b.order);
  const link = (i) => `<a href="${i.href}"${i.external ? ' target="_blank" rel="noopener"' : ''}>${esc(i.label)}</a>`;
  const items = groups.map((m) => {
    if (m.href) return `<a href="${m.href}" class="${m.cls || ''}">${esc(m.title)}</a>`;
    // ενότητες (στήλες): κάθε «head» ξεκινά νέα στήλη· χωρίς επικεφαλίδες = μία στήλη
    const secs = [];
    for (const i of m.items) { if (i.head || !secs.length) secs.push({ head: i.head || '', items: [] }); if (!i.head) secs.at(-1).items.push(i); }
    const body = secs.map((x) => `<div class="navsec">${x.head ? `<div class="navdrop-head">${esc(x.head)}</div>` : ''}${x.items.map((i) => (i.sep ? '<div class="navdrop-sep"></div>' : link(i))).join('')}</div>`).join('');
    return `<details class="navdrop ${m.cls || ''}"><summary>${esc(m.title)} <span class="caret">▾</span></summary><div class="navdrop-menu" style="--cols:${secs.length}">${body}</div></details>`;
  }).join('');
  const who = actor();
  return `<header class="top has-nav"><div class="brand"><a href="#/" class="brandname" title="Αρχική σελίδα"><b class="brand-title">⌂ Μεγάλη Γραμματεία · ΕΜΣΤΕ</b><span class="brand-home">ΑΡΧΙΚΟ</span></a>
<a class="actor-pill" href="#/identity" title="Υπογράφων — πατήστε για αλλαγή">✍ ${esc(ACTORS[who])}</a><span id="syncPill" class="sync-pill" hidden>Αποθήκευση…</span>${APP_VERSION ? `<small class="appver" title="Έκδοση της εφαρμογής που τρέχει (αλλάζει με κάθε δημοσίευση)">έκδ. ${esc(APP_VERSION.slice(0, 7))}</small>` : ''}</div>
<button type="button" class="navtoggle" aria-expanded="false" aria-controls="mainnav">☰ Μενού</button>
<nav id="mainnav" aria-label="Κύριο μενού">${items}</nav></header>`;
}

function wireNav(root) {
  const top = root.querySelector('.top'), nav = top.querySelector('nav'), btn = top.querySelector('.navtoggle');
  const drops = nav.querySelectorAll('details.navdrop'), mobile = matchMedia('(max-width:1180px)');
  const closeDrops = (except) => drops.forEach((d) => { if (d !== except) d.open = false; });
  const setNav = (open) => { top.classList.toggle('nav-open', open); btn.setAttribute('aria-expanded', open); btn.textContent = open ? '✕ Κλείσιμο' : '☰ Μενού'; if (!open) closeDrops(); };
  btn.addEventListener('click', () => setNav(!top.classList.contains('nav-open')));
  drops.forEach((d) => d.addEventListener('toggle', () => {
    if (!d.open) return;
    closeDrops(d);
    const m = d.querySelector('.navdrop-menu');
    m.classList.remove('align-right');
    if (!mobile.matches && m.getBoundingClientRect().right > document.documentElement.clientWidth - 8) m.classList.add('align-right');
  }));
  nav.addEventListener('click', (e) => { if (e.target.closest('a')) setNav(false); });
  // τρέχουσα σελίδα: σημείωση στο μενού και στην κατηγορία της
  const here = location.hash || '#/', path = here.split('?')[0];
  const links = [...nav.querySelectorAll('.navdrop-menu a[href^="#/"]')];
  const hit = links.find((a) => a.getAttribute('href') === here) || links.find((a) => a.getAttribute('href') === path);
  if (hit) { hit.setAttribute('aria-current', 'page'); hit.closest('.navdrop').classList.add('cur'); }
  document.addEventListener('pointerdown', (e) => { if (!top.contains(e.target)) { closeDrops(); if (mobile.matches) setNav(false); } });
}

let renderSeq = 0;
// Η επιστροφή μετά την είσοδο επιτρέπεται μόνο σε γνωστή εσωτερική σελίδα.
const topicDestinations = new Set(topics.flatMap(t => t.links.map(([, href]) => href)));
function topicDestination() {
  let hash;
  try { hash = decodeURI(location.hash); } catch { return ''; }
  return topicDestinations.has(hash) ? hash : '';
}
let pendingTopic = topicDestination();
export function afterLogin() {
  const target = pendingTopic || '#/';
  pendingTopic = '';
  return target;
}
// Συνδεδεμένη συσκευή με email + κωδικό, αλλά χωρίς ενεργή συνεδρία → σελίδα εισόδου
const sealedPending = () => { try { return JSON.parse(localStorage.getItem('nglg-connection') || 'null')?.kind === 'sealed'; } catch { return false; } };
export async function render() {
  const seq = ++renderSeq;
  const { path, query } = parseHash();
  const root = document.getElementById('app');
  if (!db.backend && path !== '/connect' && path !== '/portal' && path !== '/login') {
    pendingTopic = topicDestination();
    location.hash = sealedPending() ? '#/login' : '#/connect';
    return;
  }
  if (db.backend || path === '/portal') pendingTopic = '';
  let r = null, params = {};
  for (const x of routes) { const m = x.re.exec(path); if (m) { r = x; x.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1]))); break; } }
  let out;
  try {
    out = r ? await r.handler({ params, query, path }) : { title: 'Δεν βρέθηκε', html: '<h1>Η σελίδα δεν βρέθηκε</h1><p><a href="#/">← Αρχική</a></p>' };
  } catch (e) {
    console.error(e);
    out = { title: 'Σφάλμα', html: `<h1>Σφάλμα</h1><div class="card">${esc(e.message || e)}</div><p><a href="#/">← Αρχική</a></p>` };
  }
  if (seq !== renderSeq) return;
  if (typeof out === 'string') out = { html: out };
  const bare = out.bare || !db.backend;
  root.innerHTML = (bare ? '' : navHtml()) + `<main class="wrap">${out.html}</main>`;
  document.title = (out.title ? out.title + ' · ' : '') + 'Μεγάλη Γραμματεία';
  if (!bare) wireNav(root);
  const msg = sessionStorage.getItem('nglg-flash');
  if (msg) { sessionStorage.removeItem('nglg-flash'); toast(msg); }
  if (!out.keepScroll) window.scrollTo(0, 0);
  const main = root.querySelector('main');
  if (out.mount) try { await out.mount(main); } catch (e) { console.error(e); toast(e.message, 'error'); }
  attachFormatBars(main);
  const f = main.querySelector('[autofocus]');
  if (f && matchMedia('(min-width:800px)').matches) f.focus();
}

// Γκρι πρόταση μέσα σε κενό πεδίο → πραγματικό κείμενο με Tab (ή διπλό πάτημα στο κινητό).
// Ισχύει για data-suggest και για υποδείξεις-τιμές (π.χ. «2026 - 2027»)· όχι για παραδείγματα «π.χ. …» ή οδηγίες αναζήτησης.
const NOT_VALUE = /^(π\.χ\.|🔎|—)|από το Μητρώο|αναζήτηση|προαιρετικ|πολλά με|γράψτε|επιλέξτε|πληκτρολογ|(…|\.\.\.)\s*$|^https?:|ghp_/i;
export function suggestion(el) {
  if (!el || !el.matches || !el.matches('input, textarea') || el.value || el.readOnly || el.disabled) return '';
  if (/^(checkbox|radio|file|date|search|password|hidden|number)$/.test(el.type) || el.closest('.filters, .msearch, .picker') || el.name === 'q') return '';
  const ph = el.dataset.suggest || el.getAttribute('placeholder') || '';
  return el.dataset.suggest ? ph : NOT_VALUE.test(ph.trim()) || /[,;]/.test(ph) ? '' : ph.trim();
}
function acceptSuggestion(el) {
  const v = suggestion(el);
  if (!v) return false;
  el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

// Νέα έκδοση της εφαρμογής (δημοσίευση στο GitHub Pages): καρτέλες ανοιχτές από πριν φορτώνουν τη νέα στην επόμενη μετάβαση,
// ώστε κανείς να μη δουλεύει με παλιό κώδικα (π.χ. παλιά κείμενα επιστολών).
const APP_VERSION = document.querySelector('meta[name="app-version"]')?.content || '';
let verChecked = 0, newer = false;
async function checkVersion() {
  if (!APP_VERSION || newer || Date.now() - verChecked < 60000) return;
  verChecked = Date.now();
  try {
    const html = await (await fetch('index.html', { cache: 'no-store' })).text();
    const v = (/name="app-version" content="([^"]+)"/.exec(html) || [])[1];
    if (v && v !== APP_VERSION) newer = true;
  } catch { /* εκτός σύνδεσης */ }
}
function onHash() {
  if (newer) { location.reload(); return; }
  render(); checkVersion();
}

export function start() {
  document.addEventListener('keydown', (e) => { if (e.key === 'Tab' && !e.shiftKey && !e.altKey && !e.ctrlKey) acceptSuggestion(e.target); });
  document.addEventListener('dblclick', (e) => acceptSuggestion(e.target));
  window.addEventListener('hashchange', onHash);
  // Αρχική: ένα ανοιχτό πλακίδιο-κουμπί κάθε φορά· κλείνει με κλικ έξω
  document.addEventListener('toggle', (e) => { const d = e.target; if (d.matches && d.matches('details.dchip') && d.open) document.querySelectorAll('details.dchip[open]').forEach((x) => { if (x !== d) x.open = false; }); }, true);
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('details.dchip')) document.querySelectorAll('details.dchip[open]').forEach((x) => { x.open = false; }); });
  checkVersion(); addEventListener('focus', checkVersion);
  db.on((ev) => {
    const p = document.getElementById('syncPill');
    if (ev.type === 'busy' && p) { p.hidden = !ev.busy; }
  });
  // Όταν επιστρέφετε στην καρτέλα, φέρνει τις αλλαγές που έκανε κάποιος άλλος στο μεταξύ.
  let last = Date.now();
  const sync = async () => {
    if (!db.backend || db.busy || Date.now() - last < 15000) return;
    last = Date.now();
    try { if (await db.refresh() && !document.querySelector('main form :focus')) render(); } catch (e) { console.warn(e); }
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  window.addEventListener('focus', sync);
  render();
}

// Κοινά κομμάτια HTML
export const card = (inner, cls = '') => `<div class="card ${cls}">${inner}</div>`;
export const notice = (msg) => (msg ? `<div class="card notice"><b>${esc(msg)}</b></div>` : '');
export function table(headers, rows, empty = 'Δεν υπάρχουν εγγραφές.') {
  const head = '<tr class="stack-head">' + headers.map((h) => `<th>${esc(h)}</th>`).join('') + '</tr>';
  const body = rows.length ? rows.map((r) => '<tr>' + r.map((c, i) => `<td data-label="${esc(headers[i])}"${/Ενέργειες/.test(headers[i]) ? ' class="actions-cell"' : ''}>${c ?? ''}</td>`).join('') + '</tr>').join('')
    : `<tr><td colspan="${headers.length}" class="muted nolabel">${esc(empty)}</td></tr>`;
  return `<div class="card tablecard"><table class="stack">${head}${body}</table></div>`;
}
export const opt = (value, label, sel) => `<option value="${esc(value)}"${String(sel ?? '') === String(value) ? ' selected' : ''}>${esc(label ?? value)}</option>`;
export const field = (label, inner, cls = '') => `<div class="${cls}"><label>${esc(label)}</label>${inner}</div>`;
export const input = (name, value = '', attrs = '') => `<input name="${name}" value="${esc(value)}" ${attrs}>`;
export function pager(total, page, size, mk) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages < 2) return '';
  return `<div class="toolbar">${page > 1 ? `<a class="btn" href="${mk(page - 1)}">← Προηγούμενη</a>` : ''}<span class="muted" style="align-self:center">Σελίδα ${page} από ${pages}</span>${page < pages ? `<a class="btn" href="${mk(page + 1)}">Επόμενη →</a>` : ''}</div>`;
}
