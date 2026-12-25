const { parse, shift, weekStart, validDay, overlapsDates } = require('./calendar')
const { saveLocal } = require('./export-folder')

// RFC 5545 TEXT values and UTF-8 content-line folding (including the continuation space).
const escapeText = value => value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,'')
  .replace(/[\\;,]/g,'\\$&').replace(/\r\n?|\n/g,'\\n')
function fold(line) {
  let result = '', size = 0
  for (const ch of line) {
    const cp = ch.codePointAt(0)
    const bytes = cp < 128 ? 1 : cp < 2048 ? 2 : cp < 65536 ? 3 : 4
    if (size + bytes > 75) { result += '\r\n '; size = 1 }
    result += ch
    size += bytes
  }
  return result
}
const day = date => date.replace(/-/g,'')
const localTime = (date,time) => day(date)+'T'+time.replace(':','')+'00'

// IDs belong to the export, not to the Markdown. Key the lookup by a compact
// fingerprint of the appointment, with separate slots for identical entries.
function exportKeys(events) {
  const counts = new Map()
  return [...events].sort((a,b)=>a.offset-b.offset).map(e=>{
    const key = JSON.stringify([e.title,e.start,e.end,e.allDay,e.from,e.to])
    let hash = 0xcbf29ce484222325n
    for (const ch of key) hash = BigInt.asUintN(64,(hash ^ BigInt(ch.codePointAt(0))) * 0x100000001b3n)
    const n = (counts.get(hash)||0)+1
    counts.set(hash,n)
    return {event:e,key:'event-'+hash.toString(16)+'-'+n}
  })
}

function exportUids(records,overrides={}) {
  const used = new Set(), result = new Map()
  // Reserve migrated UIDs first so a newly created event cannot reuse one.
  for (const {event,key} of records) {
    const uid = event.id || overrides[key]
    if (typeof uid === 'string' && /^[\w-]+$/.test(uid) && !used.has(uid)) {
      result.set(event,uid)
      used.add(uid)
    }
  }
  for (const {event,key} of records) {
    if (result.has(event)) continue
    let uid = key
    while (used.has(uid)) uid += '-new'
    used.add(uid)
    result.set(event,uid)
  }
  return result
}

// An in-app edit or conversion preserves file order. Carry export identities
// by position across that exact edit, never by just a title or start time.
function carryUids(before,after,overrides={},removedOffset) {
  const old = exportKeys(parse(before).events)
  const next = exportKeys(parse(after).events)
  const uids = exportUids(old,overrides)
  const kept = old.filter(r=>r.event.offset !== removedOffset)
  if (kept.length !== next.length) throw Error('日程数量发生意外变化，请检查日程之间的空行。')
  const result = {}
  next.forEach(({event,key},i)=>{
    const uid = uids.get(kept[i].event)
    if (!event.id && key !== uid) result[key] = uid
  })
  return result
}

function exportPresets(day) {
  const monday = weekStart(day), first = day.slice(0,7)+'-01'
  return {
    week:{start:monday,end:shift(monday,6)},
    month:{start:first,end:shift(shift(first,0,1),-1)},
    all:null
  }
}

function eventsInRange(events,range) {
  if (range == null) return events
  const {start,end} = range
  if (!validDay(start) || !validDay(end)) throw Error('请选择有效的开始日期和结束日期。')
  if (start > end) throw Error('结束日期不能早于开始日期。')
  return events.filter(e=>overlapsDates(e,start,end))
}

function toIcs(source,defaultType,now=new Date(),overrides={},range) {
  const {events,issues} = parse(source)
  if (issues.length) throw Error('请先修复日程文件。'+issues[0])
  const selected = eventsInRange(events,range)
  if (!selected.length) throw Error(range ? '所选日期内没有日程。' : '未找到可导出的日程。')
  // Resolve identities against the whole file, even when exporting a subset.
  const uids = exportUids(exportKeys(events),overrides)
  const stamp = now.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z')
  const lines = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Orbit Calendar//Obsidian//ZH','CALSCALE:GREGORIAN']
  for (const e of selected) {
    lines.push('BEGIN:VEVENT','UID:'+uids.get(e)+'@orbit-calendar.local','DTSTAMP:'+stamp)
    if (e.allDay) {
      // Orbit stores an inclusive end date. iCalendar uses the first excluded day.
      lines.push('DTSTART;VALUE=DATE:'+day(e.start),'DTEND;VALUE=DATE:'+day(shift(e.end,1)))
    } else {
      // Orbit stores wall time without a time zone, so export a floating DATE-TIME.
      lines.push('DTSTART:'+localTime(e.start,e.from),'DTEND:'+localTime(e.end,e.to))
    }
    lines.push('SUMMARY:'+escapeText(e.title))
    if (e.type || defaultType) lines.push('CATEGORIES:'+escapeText(e.type || defaultType))
    const links = e.links.length ? '关联笔记：'+e.links.map(x=>'[['+x+']]').join(' ') : ''
    const description = [e.notes,links].filter(Boolean).join('\n\n')
    if (description) lines.push('DESCRIPTION:'+escapeText(description))
    lines.push('END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return {text:lines.map(fold).join('\r\n')+'\r\n',count:selected.length}
}

async function exportCalendar(plugin,range,folder) {
  const file = await plugin.file(false)
  if (!file) throw Error('未找到 '+plugin.filePath)
  const {vault} = plugin.app
  const {text,count} = toIcs(await vault.read(file),plugin.config.defaultType,new Date(),plugin.config.icalIds,range)
  const base = file.path.slice(0,-3)+(range ? ' '+range.start+(range.start === range.end ? '' : ' 至 '+range.end) : '')
  if (folder !== undefined) return {path:await saveLocal(folder,base,text),count}
  let path = base+'.ics'
  for (let n=2; await vault.adapter.exists(path); n++) path = base+' ('+n+').ics'
  await vault.create(path,text)
  return {path,count}
}

module.exports = { toIcs, exportCalendar, carryUids, exportPresets, eventsInRange }
