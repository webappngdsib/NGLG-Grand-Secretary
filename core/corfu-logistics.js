const plain = value => String(value || '').normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('el-GR');
const nameKey = value => plain(value).replace(/\s+/g, ' ').trim();
const isDouble = row => /^δίκλινο/i.test(row.room || '');

export const isResident = row => /Κάτοικος/i.test(row.travel || '');
export const isUnknownTravel = row => !String(row.travel || '').trim() || /Δεν δηλώθηκε/i.test(row.travel);
export const isPrivate = row => !isResident(row) && /Ιδιωτικ/i.test(row.travel || '');
export const isBus = row => !isResident(row) && !isPrivate(row) && !isUnknownTravel(row);

export function roomCategory(row) {
  if (!isDouble(row)) return '';
  if (row.no_charge === true) return 'shared';
  if (row.shared_room_pending || row.price_label || /φιλοξενουμενος/.test(plain(row.room))) return 'special';
  return 'paid';
}

export function applyLogisticsOverrides(attendees, overrides) {
  const byName = new Map(overrides.map(row => [nameKey(row.name), row]));
  return attendees.filter(row => row && typeof row.name === 'string')
    .map(row => ({ ...row, ...byName.get(nameKey(row.name)), name: row.name }));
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
