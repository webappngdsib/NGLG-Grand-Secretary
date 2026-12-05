// «Εικόνα έγκρισης ΜΔ» (Έγκριση Εσωτερικού Κανονισμού): το κείμενο που μπαίνει στο τέλος του Κανονισμού
//   ΕΘΝΙΚΗ ΜΕΓΑΛΗ ΣΤΟΑ ΤΗΣ ΕΛΛΑΔΟΣ / Εν Αθήναις την … / «Ουδέν εκ των οριζομένων …» / «Ο παρών … ενεκρίθη …»
//   Ο Μέγας Γραμματεύς      Ο Μέγας Διδάσκαλος / ονόματα
// γίνεται ΕΙΚΟΝΑ: στο κείμενο του email (ενσωματωμένη, cid: — φαίνεται στο Gmail χωρίς «Εμφάνιση εικόνων») και στην τελευταία
// σελίδα της επιστολής (έντυπο/PDF). Σκούρα μπλε γράμματα σε πλαίσιο· οι δύο ιδιόχειρες υπογραφές πάνω σε χρυσή οριζόντια γραμμή,
// στη μέση η σφραγίδα της ΕΜΣτΕ, από κάτω τίτλος και όνομα σε δύο ξεχωριστές στήλες.
import { richRuns, richPlain } from './rich.js';

export const APPROVAL_CID = 'nglg-approval-text';
const HEAD = 'ΕΘΝΙΚΗ ΜΕΓΑΛΗ ΣΤΟΑ ΤΗΣ ΕΛΛΑΔΟΣ';
const SIG_LINE = /^[ \t]*Ο Μέγας Γραμματεύς[ \t]{2,}Ο Μέγας Διδάσκαλος[ \t]*$/mu;
const BLUE = '#10295e', GOLD = '#b18a43', FONT = "'Noto Serif', Georgia, 'Times New Roman', serif";

// Το κομμάτι μέσα στο κείμενο → { before, block, after, gs, gm } ή null
// (από την ΤΕΛΕΥΤΑΙΑ γραμμή «ΕΘΝΙΚΗ ΜΕΓΑΛΗ ΣΤΟΑ ΤΗΣ ΕΛΛΑΔΟΣ» πριν από τη γραμμή των τίτλων, ώς τη γραμμή των ονομάτων)
export function approvalBlock(text) {
  const t = String(text || ''), m = SIG_LINE.exec(t);
  if (!m) return null;
  const nl = t.indexOf('\n', m.index + m[0].length);
  if (nl < 0) return null;
  const nEnd = t.indexOf('\n', nl + 1), names = t.slice(nl + 1, nEnd < 0 ? t.length : nEnd);
  const nm = /^[ \t]*(\S.*?)[ \t]{2,}(\S.*?)[ \t]*$/u.exec(names);
  if (!nm) return null;
  let start = -1;
  for (let i = t.lastIndexOf(HEAD, m.index); i >= 0; i = t.lastIndexOf(HEAD, i - 1)) { if (i === 0 || t[i - 1] === '\n') { start = i; break; } if (!i) break; }
  if (start < 0) return null;
  const end = nEnd < 0 ? t.length : nEnd;
  return { before: t.slice(0, start), block: t.slice(start, end), after: t.slice(end), text: t.slice(start, m.index), gs: richPlain(nm[1]), gm: richPlain(nm[2]) };
}
export const hasApprovalBlock = (text) => !!approvalBlock(text);

const loadImg = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
const IMGS = { gs: new URL('../img/signature_gs_natural.png', import.meta.url).href, gm: new URL('../img/signature_grand_master_natural.png', import.meta.url).href, seal: new URL('../img/seal.png', import.meta.url).href };

// Σχεδίαση (πλάτος 1200px = 600px στο email, διπλή ανάλυση) → canvas
export async function drawApprovalText(b) {
  if (document.fonts) await Promise.all([document.fonts.load(`28px ${FONT}`), document.fonts.load(`bold 28px ${FONT}`)]).catch(() => {});
  const [gsImg, gmImg, sealImg] = await Promise.all([loadImg(IMGS.gs), loadImg(IMGS.gm), loadImg(IMGS.seal)]);
  const W = 1200, PAD = 100, inner = W - 2 * PAD, BASE = 27, LH = 1.5;
  const font = (bold, size = BASE) => `${bold ? 'bold ' : ''}${size}px ${FONT}`;
  const meas = document.createElement('canvas').getContext('2d');
  // παράγραφοι → γραμμές (λέξεις με το δικό τους στυλ: έντονα/μέγεθος από [b]/[size])
  const paras = b.text.replace(/\s+$/, '').split('\n');
  const layout = [];
  for (const p of paras) {
    if (!p.trim()) { layout.push({ gap: true }); continue; }
    const center = p.trim() === HEAD || /^Εν Αθήναις/.test(p.trim());
    const words = [];
    for (const r of richRuns(p)) for (const w of r.text.split(/(\s+)/)) if (w) words.push({ t: w, bold: r.bold || p.trim() === HEAD, size: r.size ? Math.round(r.size * BASE / 11.5) : BASE });
    const lines = []; let line = [], lw = 0;
    const width = (w) => { meas.font = font(w.bold, w.size); return meas.measureText(w.t).width; };
    for (const w of words) {
      const ww = width(w);
      if (/^\s+$/.test(w.t)) { if (line.length) { line.push({ ...w, w: ww }); lw += ww; } continue; }
      if (line.length && lw + ww > inner) { while (line.length && /^\s+$/.test(line[line.length - 1].t)) lw -= line.pop().w; lines.push({ words: line, w: lw }); line = []; lw = 0; }
      line.push({ ...w, w: ww }); lw += ww;
    }
    if (line.length) lines.push({ words: line, w: lw, last: true });
    lines.forEach((l, i) => layout.push({ ...l, center, last: l.last || i === lines.length - 1, h: Math.max(...l.words.map((w) => w.size)) * LH }));
  }
  const textH = layout.reduce((s, l) => s + (l.gap ? BASE * 0.6 : l.h), 0);
  const SIG_H = 150, LINE_GAP = 26, TITLE = 30, NAME = 27, SEAL = 220, sigBlock = 40 + SIG_H + Math.max(LINE_GAP + TITLE * 1.5 + NAME * 1.5, SEAL / 2 + 10);
  const FRAME_H = Math.ceil(PAD + textH + sigBlock + PAD * 0.7), H = FRAME_H + TASSEL_SPACE;
  const c = Object.assign(document.createElement('canvas'), { width: W, height: H }), ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
  drawCordFrame(ctx, CORD_INSET, CORD_INSET, W - CORD_INSET, FRAME_H - CORD_INSET);
  ctx.fillStyle = BLUE; ctx.textBaseline = 'alphabetic';
  let y = PAD;
  for (const l of layout) {
    if (l.gap) { y += BASE * 0.6; continue; }
    const base = y + l.h * 0.78, spaces = l.words.filter((w) => /^\s+$/.test(w.t)), justify = !l.center && !l.last && spaces.length;
    const extra = justify ? (inner - l.w) / spaces.length : 0;
    let x = l.center ? (W - l.w) / 2 : PAD;
    for (const w of l.words) { if (/^\s+$/.test(w.t)) { x += w.w + extra; continue; } ctx.font = font(w.bold, w.size); ctx.fillText(w.t, x, base); x += w.w; }
    y += l.h;
  }
  // υπογραφές πάνω σε χρυσή οριζόντια γραμμή, στη μέση η σφραγίδα της ΕΜΣτΕ· από κάτω τίτλος (έντονα) και όνομα, σε δύο στήλες
  y += 40;
  const lineY = y + SIG_H, colW = (inner - SEAL - 20) / 2, cx = [PAD + colW / 2, W - PAD - colW / 2];
  ctx.strokeStyle = GOLD; ctx.lineWidth = 3; ctx.beginPath();
  ctx.moveTo(PAD, lineY); ctx.lineTo(W / 2 - SEAL / 2 - 8, lineY); ctx.moveTo(W / 2 + SEAL / 2 + 8, lineY); ctx.lineTo(W - PAD, lineY); ctx.stroke();
  if (sealImg) ctx.drawImage(sealImg, W / 2 - SEAL / 2, lineY - SEAL / 2 - 14, SEAL, SEAL);
  [[gsImg, -2.5], [gmImg, -1.5]].forEach(([im, deg], i) => {
    if (!im) return;
    const maxW = colW * 0.85, maxH = i ? SIG_H * 0.8 : SIG_H, k = Math.min(maxW / im.naturalWidth, maxH / im.naturalHeight), w = im.naturalWidth * k, h = im.naturalHeight * k;
    ctx.save(); ctx.translate(cx[i], lineY + 10); ctx.rotate((deg * Math.PI) / 180); ctx.globalAlpha = 0.95; ctx.drawImage(im, -w / 2, -h, w, h); ctx.restore();
  });
  ctx.fillStyle = BLUE; ctx.textAlign = 'center';
  const titles = ['Ο Μέγας Γραμματεύς', 'Ο Μέγας Διδάσκαλος'], names = [b.gs, b.gm];
  for (const i of [0, 1]) {
    ctx.font = font(true, TITLE); ctx.fillText(titles[i], cx[i], lineY + LINE_GAP + TITLE, colW - 10);
    ctx.font = font(false, NAME); ctx.fillText(names[i], cx[i], lineY + LINE_GAP + TITLE + NAME * 1.55, colW - 10);
  }
  return c;
}
// ── Κορυμβός: πλεγμένο σχοινί (λευκό & μπλε) γύρω από την εικόνα, με κόμβους «οκτώ / απείρου» κάθε τόσο
//    (όπως το σχοινί στην οροφή της Στοάς) και δύο φούντες που κρέμονται από τις κάτω γωνίες.
const CORD_INSET = 44, CORD_W = 15, TASSEL_SPACE = 150, IVORY = '#fbf8ef', NAVY = '#10295e', NAVY2 = '#2a4a8c';
// σημεία ανά ~1px πάνω σε ορθογώνιο με στρογγυλεμένες γωνίες (δεξιόστροφα από πάνω αριστερά)
function framePath(x0, y0, x1, y1, r) {
  const pts = [], line = (ax, ay, bx, by) => { const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay))); for (let i = 0; i < n; i++) pts.push([ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n]); };
  const arc = (cx, cy, a0) => { const n = Math.round((Math.PI / 2) * r); for (let i = 0; i < n; i++) { const a = a0 + (Math.PI / 2) * (i / n); pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } };
  line(x0 + r, y0, x1 - r, y0); arc(x1 - r, y0 + r, -Math.PI / 2);
  line(x1, y0 + r, x1, y1 - r); arc(x1 - r, y1 - r, 0);
  line(x1 - r, y1, x0 + r, y1); arc(x0 + r, y1 - r, Math.PI / 2);
  line(x0, y1 - r, x0, y0 + r); arc(x0 + r, y0 + r, Math.PI);
  return pts;
}
// το σχοινί: επικαλυπτόμενοι λοξοί κλώνοι εναλλάξ λευκοί/μπλε → στριφτό κορδόνι
function strands(ctx, pts, { step = 7, w = CORD_W, phase = 0 } = {}) {
  ctx.save(); ctx.lineCap = 'round';
  ctx.strokeStyle = NAVY; ctx.lineWidth = w + 3; ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); // περίγραμμα
  for (let i = 0, k = phase; i < pts.length; i += step, k++) {
    const a = pts[Math.max(0, i - 2)], b = pts[Math.min(pts.length - 1, i + 2)], ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    ctx.save(); ctx.translate(pts[i][0], pts[i][1]); ctx.rotate(ang + 0.95);
    ctx.beginPath(); ctx.ellipse(0, 0, w * 0.66, w * 0.3, 0, 0, Math.PI * 2);
    const white = k % 2 === 0, g = ctx.createLinearGradient(0, -w * 0.3, 0, w * 0.3);
    g.addColorStop(0, white ? '#ffffff' : NAVY2); g.addColorStop(1, white ? '#e7e2d3' : NAVY);
    ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = 'rgba(16,41,94,.85)'; ctx.lineWidth = 1.1; ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}
// κόμβος «οκτώ / απείρου» (λημνίσκος) πάνω στο σχοινί, προσανατολισμένος κατά μήκος του
function infinityKnot(ctx, cx, cy, ang, a = 36) {
  const pts = [];
  for (let i = 0; i <= 720; i++) { const t = (i / 720) * Math.PI * 2, d = 1 + Math.sin(t) ** 2, x = (a * Math.cos(t)) / d, y = (a * Math.sin(t) * Math.cos(t)) / d * 1.35;
    pts.push([cx + x * Math.cos(ang) - y * Math.sin(ang), cy + x * Math.sin(ang) + y * Math.cos(ang)]); }
  ctx.save(); ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(cx, cy, a * 0.18, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  strands(ctx, pts, { step: 7, w: CORD_W * 0.68, phase: 1 });
  ctx.save(); ctx.fillStyle = GOLD; ctx.beginPath(); ctx.arc(cx, cy, 3.2, 0, Math.PI * 2); ctx.fill(); ctx.restore(); // χρυσό κέντρο
}
// φούντα: κρεμαστό κορδόνι, «καμπανωτή» κεφαλή με λευκή πλέξη και χρυσά δαχτυλίδια, πλούσια κρόσσια λευκά/μπλε
function tassel(ctx, x, yTop, len) {
  const cord = []; for (let y = yTop; y <= yTop + len; y++) cord.push([x, y]);
  strands(ctx, cord, { step: 6, w: CORD_W * 0.72 });
  const hy = yTop + len;
  ctx.save();
  // λαιμός (χρυσό δαχτυλίδι) και κεφαλή σε σχήμα αχλαδιού
  ctx.fillStyle = GOLD; ctx.beginPath(); ctx.ellipse(x, hy, 9, 4, 0, 0, Math.PI * 2); ctx.fill();
  const head = new Path2D(); head.moveTo(x - 8, hy + 2); head.bezierCurveTo(x - 30, hy + 14, x - 28, hy + 40, x - 22, hy + 44); head.lineTo(x + 22, hy + 44); head.bezierCurveTo(x + 28, hy + 40, x + 30, hy + 14, x + 8, hy + 2); head.closePath();
  const g = ctx.createLinearGradient(x - 26, 0, x + 26, 0); g.addColorStop(0, NAVY); g.addColorStop(0.45, NAVY2); g.addColorStop(1, NAVY);
  ctx.fillStyle = g; ctx.fill(head);
  ctx.save(); ctx.clip(head); ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 2.2; // λευκή πλέξη στην κεφαλή
  for (let i = -6; i <= 6; i++) { ctx.beginPath(); ctx.moveTo(x + i * 5 - 8, hy); ctx.lineTo(x + i * 5 + 8, hy + 46); ctx.stroke(); }
  ctx.restore();
  ctx.strokeStyle = NAVY; ctx.lineWidth = 1.2; ctx.stroke(head);
  ctx.fillStyle = GOLD; ctx.fillRect(x - 24, hy + 43, 48, 5);
  // κρόσσια: ανοίγουν ελαφρά προς τα κάτω
  const fy = hy + 48, fl = 70, n = 30;
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1) - 0.5, x0 = x + u * 44, x1 = x + u * 62, white = i % 3 === 1;
    const path = () => { ctx.beginPath(); ctx.moveTo(x0, fy); ctx.bezierCurveTo(x0, fy + fl * 0.4, x1, fy + fl * 0.6, x1, fy + fl - Math.abs(u) * 8); };
    path(); ctx.strokeStyle = NAVY; ctx.lineWidth = 3.4; ctx.stroke();
    if (white) { path(); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.8; ctx.stroke(); }
  }
  ctx.fillStyle = GOLD; ctx.fillRect(x - 23, fy + 14, 46, 3);
  ctx.restore();
}
function drawCordFrame(ctx, x0, y0, x1, y1) {
  // λεπτή χρυσή γραμμή μέσα από το σχοινί (αριστοκρατική λεπτομέρεια)
  ctx.save(); ctx.strokeStyle = GOLD; ctx.lineWidth = 1.4; ctx.strokeRect(x0 + 22, y0 + 22, x1 - x0 - 44, y1 - y0 - 44); ctx.restore();
  // φούντες από τις κάτω γωνίες (πίσω από το σχοινί)
  tassel(ctx, x0 + 30, y1 - 4, 34); tassel(ctx, x1 - 30, y1 - 4, 34);
  const pts = framePath(x0, y0, x1, y1, 26);
  strands(ctx, pts);
  // κόμβοι «απείρου»: 3 πάνω, 1 σε κάθε πλευρά, 2 κάτω
  const w = x1 - x0, h = y1 - y0;
  for (const f of [0.25, 0.5, 0.75]) infinityKnot(ctx, x0 + w * f, y0, 0);
  for (const f of [1 / 3, 2 / 3]) infinityKnot(ctx, x0 + w * f, y1, 0);
  infinityKnot(ctx, x0, y0 + h / 2, Math.PI / 2); infinityKnot(ctx, x1, y0 + h / 2, Math.PI / 2);
}
const b64Of = (dataUrl) => dataUrl.slice(dataUrl.indexOf(',') + 1);
const cache = new Map();
// → { cid, b64, dataUrl, width, height } (για το email) ή null όταν το κείμενο δεν έχει το κομμάτι
export async function approvalImage(text) {
  const b = approvalBlock(text);
  if (!b) return null;
  const key = b.block;
  if (!cache.has(key)) cache.set(key, drawApprovalText(b).then((c) => { const dataUrl = c.toDataURL('image/png'); return { cid: APPROVAL_CID, b64: b64Of(dataUrl), dataUrl, width: c.width / 2, height: c.height / 2 }; }));
  return cache.get(key);
}
