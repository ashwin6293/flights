// Reads the IATA "Bar Coded Boarding Pass" (BCBP) text found in the barcode
// of almost every airline boarding pass (paper or mobile).
//
// Example: M1SHARMA/PRIYA        EABC123 DELBOM6E 2134 329Y012A0045 100
//          |  name (20 chars)      PNR    from to airline flight day-of-year seat ...

function julianToDate(dayOfYear, today = new Date()) {
  // The barcode has no year. Pick the year that puts the date closest to today.
  const candidates = [-1, 0, 1].map((dy) => {
    const y = today.getFullYear() + dy;
    const d = new Date(Date.UTC(y, 0, 1));
    d.setUTCDate(dayOfYear);
    return d;
  });
  candidates.sort((a, b) => Math.abs(a - today) - Math.abs(b - today));
  return candidates[0].toISOString().slice(0, 10);
}

function cleanFlightNumber(s) {
  const m = String(s).trim().match(/^0*(\d{1,4})([A-Z]?)$/);
  return m ? (m[1] || '0') + m[2] : String(s).trim();
}

function cleanSeat(s) {
  const m = String(s).trim().match(/^0*(\d{1,3})([A-Z])$/);
  return m ? m[1] + m[2] : null; // "INF", "GATE" etc. -> no seat yet
}

export function parseBCBP(raw, today = new Date()) {
  const text = String(raw || '').replace(/\r?\n/g, '');
  if (!/^M[1-4]/.test(text) || text.length < 58) return null;
  const legsCount = Number(text[1]);
  const rawName = text.slice(2, 22).trim();
  const [last = '', first = ''] = rawName.split('/');
  const firstName = first.replace(/\s+(MR|MRS|MS|MSTR|MISS|DR|CHD|INF)$/i, '').trim();
  const legs = [];
  let pos = 23;
  for (let i = 0; i < legsCount; i++) {
    const seg = text.slice(pos, pos + 37);
    if (seg.length < 37) break;
    const leg = {
      pnr: seg.slice(0, 7).trim(),
      from: seg.slice(7, 10).trim(),
      to: seg.slice(10, 13).trim(),
      airline: seg.slice(13, 16).trim(),
      flightNumber: cleanFlightNumber(seg.slice(16, 21)),
      dayOfYear: Number(seg.slice(21, 24)),
      cabin: seg.slice(24, 25),
      seat: cleanSeat(seg.slice(25, 29)),
    };
    const varSize = parseInt(seg.slice(35, 37), 16) || 0;
    if (!/^[A-Z]{3}$/.test(leg.from) || !/^[A-Z]{3}$/.test(leg.to) || !leg.dayOfYear) break;
    leg.date = julianToDate(leg.dayOfYear, today);
    leg.ident = leg.airline + leg.flightNumber;
    legs.push(leg);
    pos += 37 + varSize;
  }
  if (!legs.length) return null;
  const titleCase = (s) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  return {
    rawName,
    firstName: titleCase(firstName),
    lastName: titleCase(last.trim()),
    fullName: titleCase((firstName + ' ' + last).trim()),
    legs,
  };
}

// Find which saved person a boarding-pass name belongs to.
export function matchPerson(pass, people) {
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '');
  const first = norm(pass.firstName), full = norm(pass.firstName + pass.lastName), last = norm(pass.lastName);
  return (
    people.find((p) => norm(p.name) === full) ||
    people.find((p) => norm(p.name) === first) ||
    people.find((p) => norm(p.name.split(' ')[0]) === first) ||
    (first.length > 2 && people.find((p) => norm(p.name).startsWith(first))) ||
    (last.length > 2 && people.find((p) => norm(p.name).includes(first) && norm(p.name).includes(last))) ||
    null
  );
}
