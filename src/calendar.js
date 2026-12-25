const FILE = 'Calendar.md'
const HEADER = '# Calendar\n'
const pad = n => String(n).padStart(2, '0')
const key = d => [d.getFullYear(), pad(d.getMonth()+1), pad(d.getDate())].join('-')
const date = day => new Date(day + 'T12:00:00')
const today = () => key(new Date())
function shift(day, delta, months = 0) {
  const d = date(day)
  if (months) {
    const n = d.getDate()
    d.setMonth(d.getMonth() + months, 1)
    const last = new Date(d.getFullYear(), d.getMonth()+1, 0).getDate()
    d.setDate(Math.min(n, last))
  }
  d.setDate(d.getDate()+delta)
  return key(d)
}
const weekStart = day => shift(day, -(date(day).getDay()+6)%7)
function grid(day) {
  const first = day.slice(0,8)+'01'
  const start = weekStart(first)
  const last = shift(first,-1,1)
  const end = shift(weekStart(last),6)
  const days = []
  for (let d = start; d <= end && days.length < 42; d = shift(d,1)) days.push(d)
  return days
}
// Compare calendar days without letting DST change the number of dates spanned.
const distance = (a,b) => (Date.parse(b)-Date.parse(a))/86400000
const minutes = time => Number(time.slice(0,2))*60 + Number(time.slice(3))
const clock = m => pad(Math.floor(m/60))+':'+pad(m%60)
function blank(day, minute) {
  if (minute == null) {
    const now = new Date()
    minute = day === today() ? Math.min(1380, Math.ceil((now.getHours()*60+now.getMinutes())/30)*30) : 540
  }
  return {
    title: '', start: day, end: shift(day, Math.floor((minute+60)/1440)),
    from: clock(minute), to: clock((minute+60)%1440), allDay: false, type: '', links: [], notes: ''
  }
}
function overlapsDates(e, start, end) {
  return e.start <= end && (start < e.end || (start === e.end && (e.allDay || e.to !== '00:00')))
}
const onDay = (e,d) => overlapsDates(e,d,d)
const validDay = d => typeof d === 'string' && /^[1-9]\d{3}-\d\d-\d\d$/.test(d) && key(date(d)) === d
function validType(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= 32 &&
    name === name.trim() && !/[\r\n\[\]<>]/.test(name)
}
function validate(e) {
  if (e.type && !validType(e.type)) throw Error('请检查日程类型名称')
  if (!e.title.trim()) throw Error('请输入日程标题')
  for (const d of [e.start,e.end]) {
    if (!validDay(d)) throw Error('请检查日期')
  }
  if (!e.allDay && ![e.from,e.to].every(t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t))) throw Error('请检查时间')
  if (e.end < e.start || (!e.allDay && e.end === e.start && e.to <= e.from)) throw Error('结束时间需要晚于开始时间')
  if (/\r|\n/.test(e.title) || /<!--\s*\/?orbit-calendar/.test(e.title + e.notes)) throw Error('请移除日程区块标记')
  if (e.links.some(s => !s.trim() || /[\r\n\[\]]/.test(s))) throw Error('关联笔记的文件名无法生成双链')
}
function serialize(e) {
  validate(e)
  return [
    e.title.trim(),
    '- 开始：'+e.start+(e.allDay ? '' : ' '+e.from),
    '- 结束：'+e.end+(e.allDay ? '' : ' '+e.to),
    ...(e.type ? ['- 类型：'+e.type] : []),
    ...(e.links.length ? ['- 关联笔记：'+e.links.map(s=>'[['+s+']]').join(' ')] : []),
    ...(e.notes ? ['- 备注：'+e.notes.replace(/\r?\n/g,'\n  ')] : [])
  ].join('\n')
}

function parseBlock(id,raw,legacy) {
  const lines = raw.replace(/\r\n/g,'\n').split('\n')
  if (id) lines.pop()
  if (legacy) lines.shift()
  const title = (id ? lines[0]?.replace(/^##[ \t]+/,'') : lines[0])?.trim() || ''
  let i = 1
  function field(name,optional=false) {
    const match = lines[i]?.match(new RegExp('^- '+name+'[：:](.*)$'))
    if (!match) {
      if (optional) return ''
      throw Error('缺少「'+name+'」字段')
    }
    i++
    return match[1].trim()
  }
  const [start,from,...rest] = field('开始').split(/\s+/)
  const [end,to,...more] = field('结束').split(/\s+/)
  if (rest.length || more.length || !!from !== !!to) throw Error('请检查起止时间')
  if (legacy) field('日历',true)
  const type = field('类型',true)
  const text = field('关联笔记',!legacy)
  const wiki = /\[\[([^\[\]]+)\]\]/g
  if (text.replace(wiki,'').replace(/[\s,，、]/g,'')) throw Error('请使用 [[笔记名]] 格式')
  let notes = ''
  if (legacy) {
    notes = lines.slice(lines[i] === '' ? i+1 : i).join('\n')
  } else if (i < lines.length) {
    const first = lines[i].match(/^- 备注[：:](.*)$/)
    if (!first) throw Error('请检查日程字段和顺序')
    const continuation = lines.slice(i+1).map(line=>{
      if (!line.trim() && line.length < 2) return ''
      if (!line.startsWith('  ')) throw Error('备注续行请缩进两个空格')
      return line.slice(2)
    })
    notes = [first[1],...continuation].join('\n')
  }
  const e = {id,raw,title,start,end,from:from || '09:00',to:to || '10:00',allDay:!from,
    type,links:Array.from(text.matchAll(wiki),m=>m[1]),notes}
  validate(e)
  return e
}

// Plain records are blank-line separated. Retain source spans (including
// the original CRLF bytes) so two equal titles can be edited independently.
function parse(source) {
  const rows = source.split('\n')
  const offsets = []
  let pos = 0
  for (let i=0; i<rows.length; i++) {
    offsets.push(pos)
    pos += rows[i].length+1
    rows[i] = rows[i].replace(/\r$/,'')
  }
  const events = [], issues = [], ids = new Set()
  const blankLine = row => !row.trim()
  const continuation = row => row.startsWith('  ')
  const start = /^- 开始[：:]/
  const legacyStart = /^<!-- orbit-calendar:([\w-]+) -->[ \t]*$/
  const legacyEnd = /^<!-- \/orbit-calendar -->[ \t]*$/
  const number = /^- 编号[：:][ \t]*([\w-]+)[ \t]*$/
  for (let i=0; i<rows.length;) {
    const first = i
    const legacy = rows[i].match(legacyStart)
    let id = legacy?.[1]
    if (legacy) {
      i++
      while (i<rows.length && !legacyEnd.test(rows[i]) && !legacyStart.test(rows[i])) i++
      if (!legacyEnd.test(rows[i])) {
        issues.push('第 '+(first+1)+' 行起，旧日程缺少结束标记')
        continue
      }
      i++
    } else if (!blankLine(rows[i]) && !continuation(rows[i]) && start.test(rows[i+1])) {
      // Consume the title and metadata. Indented note lines can include
      // headings, tasks, and empty paragraphs, never a new top-level event.
      i += 2
      let inNotes = false
      while (i<rows.length) {
        if (blankLine(rows[i])) {
          if (!inNotes) break
          let next = i+1
          while (next<rows.length && blankLine(rows[next])) next++
          if (next === rows.length || !continuation(rows[next])) {
            // An indented empty line is a trailing newline in a note.
            // A single whitespace-only separator also counts as a blank line.
            if (next-i > 1) while (i<next-1 && rows[i] === '  ') i++
            break
          }
          i = next
        }
        if (/^- 备注[：:]/.test(rows[i])) inNotes = true
        if (number.test(rows[i])) {
          id = rows[i].match(number)[1]
          i++
          break
        }
        i++
      }
    } else {
      if (/^- (开始|结束|编号)[：:]/.test(rows[i]) || legacyEnd.test(rows[i])) {
        issues.push('第 '+(i+1)+' 行，请检查标题和起止时间，日程之间请留空行')
      }
      i++
      continue
    }
    const offset = offsets[first]
    const raw = source.slice(offset,offsets[i-1]+rows[i-1].length)
    try {
      if (id && ids.has(id)) throw Error('旧日程编号重复')
      if (id) ids.add(id)
      events.push({...parseBlock(id,raw,!!legacy),offset})
    } catch (error) { issues.push('第 '+(first+1)+' 行起，'+error.message) }
  }
  const copies = new Map()
  for (const e of events) copies.set(e.raw,(copies.get(e.raw)||0)+1)
  for (const e of events) e.copies = copies.get(e.raw)
  events.sort((a,b) => a.start.localeCompare(b.start) || Number(b.allDay)-Number(a.allDay) || a.from.localeCompare(b.from))
  return {events,issues}
}
function update(source, event, remove = false) {
  const {events,issues} = parse(source)
  if (issues.length) throw Error('请先修复日程文件中的格式问题。'+issues[0])
  const nl = source.includes('\r\n') ? '\r\n' : '\n'
  const block = remove ? '' : serialize(event).replace(/\n/g,nl)
  if (event.raw === undefined && !remove) {
    const gap = !source || source.endsWith(nl+nl) ? '' : source.endsWith(nl) ? nl : nl+nl
    return source+gap+block+nl
  }
  const old = events.find(x=>x.offset === event.offset && x.raw === event.raw && x.copies === event.copies)
  if (!old) throw Error('这条日程已被修改或删除，请重新打开后再试')
  let after = source.slice(old.offset+old.raw.length)
  if (remove) {
    const before = source.slice(0,old.offset)
    // Reclaim only the separator inserted when appending this event.
    if (before.endsWith(nl+nl)) return before.slice(0,-nl.length)+after.replace(/^\r?\n/,'')
    after = after.replace(/^\r?\n/,'')
  }
  return source.slice(0,old.offset)+block+after
}
// Change only the metadata row of matching blocks, never similarly named notes.
function reassignType(source, from, to) {
  const {events,issues} = parse(source)
  if (issues.length) throw Error('请先修复日程文件中的格式问题。'+issues[0])
  if (!validType(from) || !validType(to)) throw Error('请检查日程类型名称')
  const matches = events.filter(e=>e.type === from).sort((a,b)=>a.offset-b.offset)
  let cursor = 0, result = ''
  for (const {raw,offset} of matches) {
    result += source.slice(cursor,offset) + raw.replace(/(\n- 类型[：:][ \t]*).*$/m, (_,prefix)=>prefix+to)
    cursor = offset + raw.length
  }
  return result + source.slice(cursor)
}
// Split events at local midnight and give overlapping events separate columns.
function layout(events, day) {
  const slots = events.map(e => {
    const start = day === e.start ? minutes(e.from) : 0
    const end = day === e.end ? minutes(e.to) : 1440
    // Reserve one drag step for very short events so they remain clickable.
    return { e, start, end, bottom: Math.min(1440, Math.max(end, start+15)) }
  }).sort((a,b) => a.start-b.start || b.end-a.end)
  let lanes = [], cluster = []
  const finish = () => cluster.forEach(s => s.count = lanes.length)
  for (const s of slots) {
    if (lanes.every(end => end <= s.start)) { finish(); lanes = []; cluster = [] }
    const free = lanes.findIndex(end => end <= s.start)
    s.lane = free < 0 ? lanes.length : free
    lanes[s.lane] = s.bottom
    cluster.push(s)
  }
  finish()
  return slots
}
module.exports = { FILE, HEADER, pad, date, today, shift, weekStart, grid, distance, blank, clock, minutes, onDay, overlapsDates, validDay, validType, validate, serialize, parse, update, reassignType, layout }
