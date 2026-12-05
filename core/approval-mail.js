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
  const W = 1200, PAD = 64, inner = W - 2 * PAD, BASE = 27, LH = 1.5;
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
  const H = Math.ceil(PAD + textH + sigBlock + PAD * 0.8);
  const c = Object.assign(document.createElement('canvas'), { width: W, height: H }), ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = BLUE; ctx.lineWidth = 3; ctx.strokeRect(14, 14, W - 28, H - 28);
  ctx.strokeStyle = GOLD; ctx.lineWidth = 1.5; ctx.strokeRect(24, 24, W - 48, H - 48);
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
