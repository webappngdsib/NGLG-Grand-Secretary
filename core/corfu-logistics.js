const plain = value => String(value || '').normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('el-GR');
const nameKey = value => plain(value).replace(/\s+/g, ' ').trim();
const isDouble = row => /^δικλινο/.test(plain(row.room)); // και «ΔΙΚΛΙΝΟ» χωρίς τόνο

export const isResident = row => /Κάτοικος/i.test(row.travel || '');
export const isUnknownTravel = row => !String(row.travel || '').trim() || /Δεν δηλώθηκε/i.test(row.travel);
export const isPrivate = row => !isResident(row) && /Ιδιωτικ/i.test(row.travel || '');
export const isBus = row => !isResident(row) && !isPrivate(row) && !isUnknownTravel(row);

// «Δίκλινο — φιλοξενούμενος ΕΜΣτΕ, με άλλον αδελφό»: δωρεάν δίκλινο της ΕΜΣτΕ με συγκάτοικο που ορίζει η Γραμματεία
export const wantsHostedShare = row => isDouble(row) && /φιλοξενουμενος/.test(plain(row.room));
// Υποψήφιοι συγκάτοικοι: όσοι δήλωσαν φιλοξενία ΕΜΣτΕ με άλλον αδελφό ή έχουν ήδη δωρεάν δίκλινο
export const roommateCandidate = row => wantsHostedShare(row) || (isDouble(row) && row.no_charge === true);

export function roomCategory(row) {
  if (!isDouble(row)) return '';
  if (row.no_charge === true || row.roommate) return 'shared';
  if (row.shared_room_pending || row.price_label || /φιλοξενουμενος/.test(plain(row.room))) return 'special';
  return 'paid';
}

export function applyLogisticsOverrides(attendees, overrides) {
  const byName = new Map(overrides.map(row => [nameKey(row.name), row]));
  // name_fix: ορθό ονοματεπώνυμο όταν η δήλωση (Gmail) το γράφει λάθος — ο συγχρονισμός δεν το αναιρεί
  const rows = attendees.filter(row => row && typeof row.name === 'string')
    .map(row => {
      const first = byName.get(nameKey(row.name)) || {}, name = first.name_fix || row.name;
      return { ...row, ...first, ...(name !== row.name ? byName.get(nameKey(name)) : {}), name };
    });
  return linkRoommates(rows);
}

// Αμοιβαίος συγκάτοικος: αν ο Α έχει συγκάτοικο τον Β, ο Β δείχνει αυτόματα τον Α (ο τελευταίος ορισμός υπερισχύει).
export function linkRoommates(rows) {
  const byKey = new Map(rows.map(row => [nameKey(row.name), row]));
  for (const row of rows) {
    const mate = row.roommate && byKey.get(nameKey(row.roommate));
    if (!row.roommate) continue;
    if (!mate || mate === row) { delete row.roommate; continue; }
    row.roommate = mate.name;
    if (!mate.roommate || !byKey.get(nameKey(mate.roommate))) mate.roommate = row.name;
  }
  for (const row of rows) {
    const mate = row.roommate && byKey.get(nameKey(row.roommate));
    if (mate && nameKey(mate.roommate) !== nameKey(row.name)) delete row.roommate;
  }
  return rows;
}

export function summarizeLogistics(records) {
  const summary = { bus: 0, privateRoom: 0, sharedBeds: 0, shared: 0, paid: 0, special: 0 };
  for (const row of records) {
    if (isBus(row)) summary.bus++;
    const category = roomCategory(row);
    if (category === 'shared') summary.sharedBeds++;
    if (category === 'paid') summary.paid++;
    if (category === 'special') summary.special++;
    if (category !== 'shared' &&
        (category === 'paid' || row.private_room === true || /^μονοκλινο/.test(plain(row.room)))) {
      summary.privateRoom++;
    }
  }
  summary.shared = Math.ceil(summary.sharedBeds / 2);
  return summary;
}
