// Τελικό PDF του εγκεκριμένου Εσωτερικού Κανονισμού (γίνεται με την «Αποθήκευση» της επιστολής έγκρισης):
//   1. εξώφυλλο: η επιστολή έγκρισης προς τη Στοά (όλες οι σελίδες της, με τον αριθμό πρωτοκόλλου και το ειδικό σήμα)
//   2. ο Κανονισμός που ανέβηκε, με το ΕΙΔΙΚΟ ΣΗΜΑ ΕΓΚΡΙΣΗΣ στο κάτω μέρος ΚΑΘΕ σελίδας·
//      το περιεχόμενο της σελίδας σμικρύνεται λίγο (κεντραρισμένο) ώστε το σήμα να μην καλύπτει ποτέ κείμενο.
//   3. στο ΤΕΛΟΣ του Κανονισμού (νέα τελευταία σελίδα, επίσης με το ειδικό σήμα) η «Εικόνα έγκρισης ΜΔ»:
//      «ΕΘΝΙΚΗ ΜΕΓΑΛΗ ΣΤΟΑ … / Εν Αθήναις … / Ουδέν … / Ο παρών … ενεκρίθη …» με τις υπογραφές ΜΓ & ΜΔ και τη σφραγίδα.
// Βιβλιοθήκη τοπικά: vendor/pdf-lib.min.js (MIT) — καμία εξωτερική υπηρεσία.
import { loadScript } from '../core/pdf.js';

const MM = 72 / 25.4, STAMP_RATIO = 730 / 1400; // αναλογία της εικόνας του σήματος (drawApproval)
export const STAMP_W_MM = 62, STAMP_BOTTOM_MM = 6, STAMP_GAP_MM = 3;

export function dataUrlBytes(u) {
  const m = /^data:image\/(png|jpe?g);base64,(.*)$/i.exec(String(u || ''));
  if (!m) return null;
  const bin = atob(m[2]), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return { kind: m[1].toLowerCase() === 'png' ? 'png' : 'jpg', bytes: out };
}

// cover, regulation: bytes PDF (ArrayBuffer/Uint8Array) · stamp: data URL εικόνας (PNG/JPEG) → Uint8Array PDF
export async function stampedRegulation({ cover = null, regulation, stamp = '', endImage = '', title = '', author = '' }) {
  await loadScript('../vendor/pdf-lib.min.js');
  const { PDFDocument, PDFName, degrees } = window.PDFLib;
  const out = await PDFDocument.create();
  out.setTitle(title); out.setAuthor(author); out.setCreator('Μεγάλη Γραμματεία ΕΜΣτΕ'); out.setProducer('NGLG Grand Secretary');
  if (cover) { const c = await PDFDocument.load(cover, { ignoreEncryption: true }); for (const p of await out.copyPages(c, c.getPageIndices())) out.addPage(p); }
  const src = await PDFDocument.load(regulation, { ignoreEncryption: true });
  const st = dataUrlBytes(stamp), img = st ? await (st.kind === 'png' ? out.embedPng(st.bytes) : out.embedJpg(st.bytes)) : null;
  const srcPages = src.getPages();
  if (!srcPages.length) throw new Error('Το PDF του Κανονισμού δεν έχει σελίδες.');
  for (const p of srcPages) if (!p.node.Contents()) p.node.set(PDFName.of('Contents'), src.context.register(src.context.stream(''))); // κενή σελίδα
  const embedded = await out.embedPages(srcPages);
  embedded.forEach((ep, i) => {
    const rot = ((srcPages[i].getRotation().angle % 360) + 360) % 360, side = rot === 90 || rot === 270;
    const W = side ? ep.height : ep.width, H = side ? ep.width : ep.height; // όπως φαίνεται η σελίδα
    const page = out.addPage([W, H]);
    const sw = img ? Math.min(STAMP_W_MM * MM, W * 0.42) : 0, sh = sw * STAMP_RATIO;
    const reserve = img ? sh + (STAMP_BOTTOM_MM + STAMP_GAP_MM) * MM : 0, k = (H - reserve) / H;
    const w = W * k, h = H * k, x = (W - w) / 2, y = reserve;
    // η αρχική σελίδα (με την περιστροφή της) σμικρυμένη πάνω από το σήμα
    // (/Rotate 90 = δεξιόστροφα στην οθόνη → εδώ περιστροφή -90° γύρω από το σημείο τοποθέτησης)
    if (rot === 90) page.drawPage(ep, { x, y: y + h, xScale: k, yScale: k, rotate: degrees(-90) });
    else if (rot === 180) page.drawPage(ep, { x: x + w, y: y + h, xScale: k, yScale: k, rotate: degrees(180) });
    else if (rot === 270) page.drawPage(ep, { x: x + w, y, xScale: k, yScale: k, rotate: degrees(90) });
    else page.drawPage(ep, { x, y, xScale: k, yScale: k });
    if (img) page.drawImage(img, { x: (W - sw) / 2, y: STAMP_BOTTOM_MM * MM, width: sw, height: sh });
  });
  const end = dataUrlBytes(endImage);
  if (end) {
    const last = out.getPage(out.getPageCount() - 1), { width: W, height: H } = last.getSize(), page = out.addPage([W, H]);
    const ei = await (end.kind === 'png' ? out.embedPng(end.bytes) : out.embedJpg(end.bytes)), M = 20 * MM;
    const w = Math.min(W - 2 * M, 170 * MM), h = (w * ei.height) / ei.width;
    page.drawImage(ei, { x: (W - w) / 2, y: H - 25 * MM - h, width: w, height: h });
    if (img) { const sw = Math.min(STAMP_W_MM * MM, W * 0.42); page.drawImage(img, { x: (W - sw) / 2, y: STAMP_BOTTOM_MM * MM, width: sw, height: sw * STAMP_RATIO }); }
  }
  return out.save();
}
