// Έγγραφο Word (.docx) για επεξεργασία: επιστολόχαρτο με θυρεό, κείμενο, υπογραφή.
// Χωρίς εξωτερική υπηρεσία· το .docx (zip) γράφεται με το CFB του SheetJS (vendor/xlsx.full.min.js).
// blocks: [{ text, align: 'left'|'center'|'right'|'both', bold, italic, size (pt), color, before, after (pt), rule }
//          | { img: url, width (cm), align }]
import { XLSX } from './util.js';
import { alignSegments, richRuns } from './rich.js';

const xe = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
  + 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
  + 'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';

function pngSize(u8) { // IHDR: πλάτος/ύψος
  const v = new DataView(u8.buffer, u8.byteOffset);
  return [v.getUint32(16), v.getUint32(20)];
}

function para(b) { // σειρά στοιχείων κατά το σχήμα OOXML: pBdr → spacing → jc, b → i → color → sz
  const left = b.indentLeft ?? b.indent ?? 0, right = b.indentRight ?? b.indent ?? 0;
  const ppr = (b.rule ? '<w:pBdr><w:bottom w:val="single" w:sz="8" w:space="4" w:color="B18A43"/></w:pBdr>' : '')
    + `<w:spacing w:before="${Math.round((b.before || 0) * 20)}" w:after="${Math.round((b.after ?? 6) * 20)}"/>${left || right ? `<w:ind w:left="${Math.round(left * 1440 / 25.4)}" w:right="${Math.round(right * 1440 / 25.4)}"/>` : ''}<w:jc w:val="${b.align || 'left'}"/>`;
  const rpr = (b.bold ? '<w:b/>' : '') + (b.italic ? '<w:i/>' : '') + (b.color ? `<w:color w:val="${b.color}"/>` : '') + (b.size ? `<w:sz w:val="${b.size * 2}"/><w:szCs w:val="${b.size * 2}"/>` : '');
  // Μορφοποίηση [b] [i] [size=N] του κειμένου → ξεχωριστά runs
  const rp = (r) => ((b.bold || r.bold) ? '<w:b/>' : '') + ((b.italic || r.italic) ? '<w:i/>' : '') + (b.color ? `<w:color w:val="${b.color}"/>` : '')
    + ((r.size || b.size) ? `<w:sz w:val="${Math.round((r.size || b.size) * 2)}"/><w:szCs w:val="${Math.round((r.size || b.size) * 2)}"/>` : '');
  const runs = richRuns(b.text).map((r) => r.text.split('\n').map((line, i) => `<w:r><w:rPr>${rp(r)}</w:rPr>${i ? '<w:br/>' : ''}<w:t xml:space="preserve">${xe(line)}</w:t></w:r>`).join('')).join('') || `<w:r><w:rPr>${rpr}</w:rPr><w:t xml:space="preserve"></w:t></w:r>`;
  return `<w:p><w:pPr>${ppr}</w:pPr>${runs}</w:p>`;
}

function image(b, rid, n, w, h) {
  const cx = Math.round((b.width || 4) * 360000), cy = Math.round(cx * h / w);
  if (b.offset) {
    const drawing = anchored({ w: cx / MM, h: cy / MM, y: b.offset, paragraph: true }, rid, n);
    return `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="${Math.max(1, Math.round(cy / 635))}" w:lineRule="exact"/></w:pPr>${drawing}</w:p>`;
  }
  return `<w:p><w:pPr><w:spacing w:before="${Math.round((b.before || 0) * 20)}" w:after="${Math.round((b.after ?? 4) * 20)}"/><w:jc w:val="${b.align || 'center'}"/></w:pPr><w:r><w:drawing>`
    + `<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Εικόνα ${n}"/>`
    + `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="image${n}.png"/><pic:cNvPicPr/></pic:nvPicPr>`
    + `<pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`
    + '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
}

// Εικόνα σε σταθερή θέση της σελίδας (mm από την πάνω-αριστερή γωνία)· behind = πίσω από το κείμενο (φόντο)
const MM = 36000; // EMU ανά mm
function anchored(a, rid, n) {
  const e = (v) => Math.round((Number(v) || 0) * MM), cx = e(a.w), cy = e(a.h);
  const alpha = a.opacity != null && a.opacity < 1 ? `<a:alphaModFix amt="${Math.round(Math.max(0, a.opacity) * 100000)}"/>` : '';
  const positionH = a.paragraph ? '<wp:positionH relativeFrom="margin"><wp:align>center</wp:align></wp:positionH>'
    : `<wp:positionH relativeFrom="page"><wp:posOffset>${e(a.x)}</wp:posOffset></wp:positionH>`;
  return `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${a.behind ? n : 251658240 + n}" behindDoc="${a.behind ? 1 : 0}" locked="1" layoutInCell="1" allowOverlap="1">`
    + `<wp:simplePos x="0" y="0"/>${positionH}<wp:positionV relativeFrom="${a.paragraph ? 'paragraph' : 'page'}"><wp:posOffset>${e(a.y)}</wp:posOffset></wp:positionV>`
    + `<wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${n}" name="Εικόνα ${n}"/><wp:cNvGraphicFramePr/>`
    + `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="image${n}.png"/><pic:cNvPicPr/></pic:nvPicPr>`
    + `<pic:blipFill><a:blip r:embed="${rid}">${alpha}</a:blip><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`
    + '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>';
}

// anchors: [{ bytes (PNG), x, y, w, h (mm), behind, opacity }] — εικόνες της «Σχεδίασης σελίδας»
// headerAnchors: εικόνες στην κεφαλίδα σελίδας (επαναλαμβάνονται σε κάθε σελίδα), π.χ. το κόσμημα του ΜΔ πάνω αριστερά/δεξιά
export async function makeDocx(blocks, { title = '', author = '', anchors = [], headerAnchors = [], pageFooter = '' } = {}) {
  const X = await XLSX(), C = X.CFB, z = C.utils.cfb_new(), enc = new TextEncoder();
  const add = (p, s) => C.utils.cfb_add(z, p, typeof s === 'string' ? enc.encode(s) : s);
  const rels = [['rIdStyles', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles', 'styles.xml']];
  let body = '', n = 0;
  for (const b of blocks) {
    if (b.img) {
      let u8;
      try { const r = await fetch(b.img); if (!r.ok) continue; u8 = new Uint8Array(await r.arrayBuffer()); } catch { continue; }
      if (u8[1] !== 0x50) continue; // μόνο PNG
      n++;
      const rid = `rIdImg${n}`, [w, h] = pngSize(u8);
      add(`/word/media/image${n}.png`, u8);
      rels.push([rid, 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image', `media/image${n}.png`]);
      body += image(b, rid, n, w, h);
    } else body += para(b);
  }
  let runs = '';
  for (const a of anchors) {
    if (!a || !a.bytes || a.bytes[1] !== 0x50) continue;
    n++;
    const rid = `rIdImg${n}`;
    add(`/word/media/image${n}.png`, a.bytes);
    rels.push([rid, 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image', `media/image${n}.png`]);
    runs += anchored(a, rid, n);
  }
  if (runs) { const i = body.indexOf('</w:pPr>'); body = i >= 0 ? body.slice(0, i + 8) + runs + body.slice(i + 8) : `<w:p>${runs}</w:p>` + body; }
  let hdrRuns = '';
  const hdrRels = [];
  for (const a of headerAnchors) {
    if (!a || !a.bytes || a.bytes[1] !== 0x50) continue;
    n++;
    const rid = `rIdHImg${n}`;
    add(`/word/media/image${n}.png`, a.bytes);
    hdrRels.push([rid, 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image', `media/image${n}.png`]);
    hdrRuns += anchored(a, rid, n);
  }
  if (hdrRuns) {
    add('/word/header1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${NS}><w:p>${hdrRuns}</w:p></w:hdr>`);
    add('/word/_rels/header1.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + hdrRels.map(([id, t, tg]) => `<Relationship Id="${id}" Type="${t}" Target="${tg}"/>`).join('') + '</Relationships>');
    rels.push(['rIdHdr1', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/header', 'header1.xml']);
  }
  // pageFooter: χρώμα (hex) → υποσέλιδο «Σελίδα N από M» στο κέντρο, μικρά γράμματα (πεδία PAGE / NUMPAGES)
  if (pageFooter) {
    const rp = `<w:rPr><w:b/><w:color w:val="${pageFooter}"/><w:sz w:val="16"/></w:rPr>`, t = (x) => `<w:r>${rp}<w:t xml:space="preserve">${x}</w:t></w:r>`;
    const fld = (c) => `<w:r>${rp}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${rp}<w:instrText xml:space="preserve"> ${c} </w:instrText></w:r><w:r>${rp}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${rp}<w:t>1</w:t></w:r><w:r>${rp}<w:fldChar w:fldCharType="end"/></w:r>`;
    add('/word/footer1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${NS}><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${t('Σελίδα ')}${fld('PAGE')}${t(' από ')}${fld('NUMPAGES')}</w:p></w:ftr>`);
    rels.push(['rIdFtr1', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer', 'footer1.xml']);
  }
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${body}`
    + `<w:sectPr>${hdrRuns ? '<w:headerReference w:type="default" r:id="rIdHdr1"/>' : ''}${pageFooter ? '<w:footerReference w:type="default" r:id="rIdFtr1"/>' : ''}<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1000" w:right="1250" w:bottom="1000" w:left="1250" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  add('/word/document.xml', doc);
  add('/[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>'
    + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
    + '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
    + (hdrRuns ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : '')
    + (pageFooter ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : '')
    + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>');
  add('/_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
    + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>');
  add('/docProps/core.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" '
    + `xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xe(title)}</dc:title><dc:creator>${xe(author)}</dc:creator></cp:coreProperties>`);
  add('/word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + rels.map(([id, t, tg]) => `<Relationship Id="${id}" Type="${t}" Target="${tg}"/>`).join('') + '</Relationships>');
  add('/word/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
    + '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman" w:eastAsia="Times New Roman"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="el-GR"/></w:rPr></w:rPrDefault>'
    + '<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
    + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>');
  const out = C.write(z, { fileType: 'zip', type: 'array', compression: true });
  return new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

// Επιστολόχαρτο ΕΜΣτΕ: κεφαλίδα + στοιχεία + κείμενο + κλείσιμο/υπογραφή
// noHead: χωρίς την κανονική κεφαλίδα (τη θέση της παίρνει εικόνα της Σχεδίασης σελίδας)· topSpace: κενό (pt) πάνω από το κείμενο
export function letterBlocks({ base = '', org, founded, gmTitle, gmName, number, date, place, title, to, cc, subject, paragraphs = [], closing, signature, signer, signerTitle, noHead = false, topSpace = 0, artwork = {}, protoImg = '', head = null, office = '' }) {
  const B = [];
  if (!noHead && head) { // κεφαλίδα από τον builder της Σχεδίασης σελίδας: { emblem, emblem_w (mm), lines: [{ text, size, bold, italic, hex }] }
    if (head.emblem !== false) B.push({ img: base + 'img/emblem.png', width: Math.max(0.6, (+head.emblem_w || 34) / 10 * 0.94 * 0.68 * 0.96) }); // θυρεός «ΕΓΩ ΕΙΜΙ Ο ΩΝ»: ίδιο ύψος με τον παλαιό
    for (const l of head.lines || []) if (String(l.text || '').trim()) B.push({ text: l.text, align: 'center', bold: !!l.bold, italic: !!l.italic, size: Math.max(6, Math.round((+l.size || 11) * 0.68 * 2) / 2), color: l.hex || '1D2F5E', after: 0 });
    B.push({ text: '', rule: true, after: 12 });
  } else if (!noHead) {
    B.push({ img: base + 'img/emblem.png', width: 2.1 }, { text: org, align: 'center', bold: true, size: 15, color: '1D2F5E', after: 0 });
    if (founded) B.push({ text: `Έτος Ιδρύσεως ${founded}`, align: 'center', size: 10, color: 'B18A43', after: 0 });
    if (gmTitle || gmName) B.push({ text: [gmTitle, gmName].filter(Boolean).join('\n'), align: 'center', size: 10, after: 0 });
    if (office) B.push({ text: office, align: 'center', bold: true, size: 12, color: 'B18A43', before: 4, after: 12 }); // «ΓΡΑΦΕΙΟ ΜΕΓΑΛΟΥ ΔΙΔΑΣΚΑΛΟΥ» (χρυσά, έντονα) — χωρίς τη χρυσή γραμμή από κάτω
    else B.push({ text: '', rule: true, after: 12 });
  } else B.push({ text: '', before: Math.max(0, topSpace), after: 0, size: 2 });
  B.push({ text: [number && `Αρ. Πρωτ.: ${number}`, [place, date].filter(Boolean).join(', ')].filter(Boolean).join('\n'), align: 'right', size: 11, after: 12 });
  if (title) B.push({ text: title, align: 'center', bold: true, size: 14, after: 10 });
  if (to) B.push({ text: `Προς: ${to}`, bold: true, after: cc ? 2 : 6 });
  if (cc) B.push({ text: `Κοιν.: ${cc}`, bold: true, after: 6 });
  if (subject) B.push({ text: `Θέμα: ${subject}`, bold: true, after: 12 });
  const JC = { left: 'left', center: 'center', right: 'right', justify: 'both' };
  for (const p0 of paragraphs) if (String(p0.text || '').trim()) for (const seg of alignSegments(p0.text)) for (const t of String(seg.text).split(/\n\s*\n/)) {
    if (!t.trim()) continue;
    const p = seg.align ? { ...p0, align: JC[seg.align] } : p0; // [align=…] του κειμένου → στοίχιση της παραγράφου στο Word
    // λέξη στην αρχή της παραγράφου που γράφεται ως καλλιγραφική εικόνα (π.χ. «ΗΜΕΙΣ», «ΔΙΟΡΙΖΟΜΕΝ» στα Διατάγματα)
    const [first, ...more] = t.trim().split('\n'), w = Object.keys(artwork).find((k) => first.replace(/\[\/?[a-z]+(=\d+)?\]/g, '').trim() === k);
    if (w) { B.push({ img: artwork[w].img, width: artwork[w].width, offset: artwork[w].offset, align: 'center', after: 0 }); const rest = more.join('\n').trim(); if (rest) B.push({ align: 'both', after: 8, ...p, bold: false, text: rest }); continue; }
    B.push({ align: 'both', after: 8, ...p, text: t.trim() });
  }
  if (closing) B.push({ text: closing, before: 14, after: 6 });
  if (signature) B.push({ img: signature, width: 4.5, align: 'center', before: 6, after: 0 });
  B.push({ text: [signer, signerTitle, org].filter(Boolean).join('\n'), align: 'center', bold: false, after: 0 });
  if (protoImg) B.push({ img: protoImg, width: 10.6, align: 'center', before: 6, after: 0 }); // «ΕΙΚΟΝΑ ΠΡΩΤΟΚΟΛΛΟΥ», ~400×200, στο κέντρο
  return B;
}
