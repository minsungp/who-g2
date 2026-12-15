// One reviewed promise becomes one local, all-day VEVENT. No network or invitation.
const encoder = new TextEncoder()
function text(value) {
  const plain = String(value ?? '').normalize('NFC').replace(/\s+/gu, ' ').replace(/\p{C}/gu, '').trim()
  if (!plain) throw Error('A person and a promise are required')
  return plain.replace(/[\\,;]/g, c => '\\' + c)
}
function fold(line) {
  const result = []
  let part = '', size = 0
  for (const c of line) {
    const bytes = encoder.encode(c).length
    if (size + bytes > 75) { result.push(part); part = ' '; size = 1 }
    part += c
    size += bytes
  }
  return [...result, part].join('\r\n')
}
function dateString(date) { return date.toISOString().slice(0, 10).replaceAll('-', '') }

export function calendar({person, promise, day}, now = new Date()) {
  if (typeof day !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(day) || day > '9999-12-30')
    throw Error('Choose a date')
  const end = new Date(day + 'T00:00:00Z')
  if (!Number.isFinite(end.valueOf()) || end.toISOString().slice(0, 10) !== day) throw Error('Invalid date')
  end.setUTCDate(end.getUTCDate() + 1)
  const title = text(person) + ' · ' + text(promise)
  const stamp = now.toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/, 'Z')
  // A stable, opaque identifier so retrying an export produces the same event.
  let hash = 14695981039346656037n
  for (const b of encoder.encode(day + '\n' + title)) hash = BigInt.asUintN(64, (hash ^ BigInt(b)) * 1099511628211n)
  return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Intelligence//Who//EN',
    'BEGIN:VEVENT','UID:' + hash.toString(16) + '@who.local', 'DTSTAMP:' + stamp,
    'DTSTART;VALUE=DATE:' + day.replaceAll('-',''), 'DTEND;VALUE=DATE:' + dateString(end),
    'CLASS:PRIVATE','TRANSP:TRANSPARENT','SUMMARY:' + title, 'END:VEVENT','END:VCALENDAR',''
  ].map(fold).join('\r\n')
}

export function downloadEvent(item) {
  const file = new Blob([calendar(item)], {type:'text/calendar;charset=utf-8'})
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = 'who-' + item.day + '.ics'
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
