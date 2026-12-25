const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { blank, HEADER, update, parse } = require('../src/calendar')
const { toIcs, exportCalendar, carryUids, exportPresets, eventsInRange } = require('../src/ical')

const meeting = {...blank('2026-12-31',1410),title:'跨年,会议;测试\\🍎'.repeat(8),
  type:'会议',notes:'议题,一;二\\三\nEND:VEVENT\n## 笔记',links:['项目/纪要|纪要']}
const all = {...blank('2028-02-28'),title:'休息日',end:'2028-02-29',allDay:true}
const source = update(update(HEADER,meeting),all)

test('export presets use local Monday to Sunday and complete calendar months',()=>{
  assert.deepEqual(exportPresets('2027-01-03'),{
    week:{start:'2026-12-28',end:'2027-01-03'},
    month:{start:'2027-01-01',end:'2027-01-31'},all:null
  })
  assert.deepEqual(exportPresets('2028-02-29').month,{start:'2028-02-01',end:'2028-02-29'})
  assert.deepEqual(exportPresets('2026-12-21').week,{start:'2026-12-21',end:'2026-12-27'})
})

test('date export includes intersecting events once, retaining times, notes and UIDs',()=>{
  const first = '2027-01-01', last = '2027-01-02'
  const entries = [
    {...meeting,title:'Ends at midnight',to:'00:00'},
    {...meeting,title:'Overnight'},
    {...meeting,title:'Spans range',end:'2027-01-03'},
    {...all,end:first,start:'2026-12-31',title:'Holiday'},
    {...blank(last,1439),title:'Last minute'},
    {...blank('2027-01-03',0),title:'Outside'}
  ]
  const data = entries.reduce((body,e)=>update(body,e),HEADER)
  const now = new Date()
  const full = toIcs(data,'工作',now)
  const part = toIcs(data,'工作',now,{}, {start:first,end:last})
  assert.equal(part.count,4)
  assert.doesNotMatch(part.text,/Ends at midnight|Outside/)
  assert.match(part.text,/DTSTART:20261231T233000\r\nDTEND:20270101T003000/)
  assert.match(part.text,/DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270102/)
  for (const [block] of part.text.matchAll(/BEGIN:VEVENT[\s\S]*?END:VEVENT\r\n/g)) {
    assert.ok(full.text.includes(block))
  }
  assert.deepEqual(toIcs(data,'工作',now,{},null),full)
})

test('single-day export includes leap day and rejects invalid, reversed and empty intervals',()=>{
  const day = '2028-02-29'
  assert.equal(toIcs(source,'工作',new Date(),{},{start:day,end:day}).count,1)
  for (const start of ['','2028-02-30','2027-02-29']) {
    assert.throws(()=>eventsInRange([],{start,end:day}),/有效/)
  }
  assert.throws(()=>eventsInRange([],{start:day,end:'2028-02-28'}),/早于/)
  assert.throws(()=>toIcs(source,'',new Date(),{},{start:'2028-03-01',end:'2028-03-02'}),/没有日程/)
})

test('iCalendar preserves floating times, leap-day ranges, IDs, escaping and UTF-8 boundaries',()=>{
  const {text,count} = toIcs(source,'工作',new Date('2026-12-18T12:34:56.000Z'))
  assert.equal(count,2)
  assert.ok(text.endsWith('END:VCALENDAR\r\n'))
  for (const line of text.split('\r\n')) {
    assert.ok(Buffer.byteLength(line,'utf8')<=75)
    assert.ok(!/[\r\n\ufffd]/.test(line))
  }
  const unfolded = text.replaceAll('\r\n ','')
  assert.match(unfolded,/UID:event-[a-f0-9]+-1@orbit-calendar.local\r\nDTSTAMP:20261218T123456Z/)
  assert.match(unfolded,/DTSTART:20261231T233000\r\nDTEND:20270101T003000/)
  assert.match(unfolded,/DTSTART;VALUE=DATE:20280228\r\nDTEND;VALUE=DATE:20280301/)
  assert.ok(unfolded.includes('SUMMARY:'+'跨年\\,会议\\;测试\\\\🍎'.repeat(8)))
  assert.ok(unfolded.includes('DESCRIPTION:议题\\,一\\;二\\\\三\\nEND:VEVENT\\n## 笔记\\n\\n关联笔记：[[项目/纪要|纪要]]'))
  assert.equal(unfolded.split('\r\nEND:VEVENT\r\n').length,3)
  assert.ok(unfolded.includes('CATEGORIES:工作'))
  assert.ok(unfolded.includes('CATEGORIES:会议'))
  const revised = update(source,{...parse(source).events[0],title:'改期'})
  const revisedIcs = toIcs(revised,'工作',new Date(),carryUids(source,revised))
  assert.equal(revisedIcs.text.match(/^UID:.+$/m)[0],text.match(/^UID:.+$/m)[0])
})
test('single all-day event spans exactly one calendar day, invalid or empty files do not export',()=>{
  const {text} = toIcs(update(HEADER,{...all,end:all.start}))
  assert.match(text,/DTSTART;VALUE=DATE:20280228\r\nDTEND;VALUE=DATE:20280229/)
  assert.throws(()=>toIcs(HEADER),/未找到/)
  assert.throws(()=>toIcs(source+source),/修复/)
})
test('export reads the entire current file and never replaces existing exports',async()=>{
  const files = new Map([['项目/计划.md',source],['项目/计划.ics','existing']])
  const vault = {
    adapter:{exists:async path=>files.has(path)},
    async read(file) {return files.get(file.path)},
    async create(path,text) {assert.ok(!files.has(path));files.set(path,text)}
  }
  const plugin = {app:{vault},config:{defaultType:'工作'},file:async()=>({path:'项目/计划.md'})}
  const result = await exportCalendar(plugin)
  assert.deepEqual(result,{count:2,path:'项目/计划 (2).ics'})
  assert.equal(files.get('项目/计划.ics'),'existing')
  assert.equal(files.get('项目/计划.md'),source)
  assert.ok(files.get(result.path).includes('BEGIN:VCALENDAR'))
  const range = {start:'2026-12-31',end:'2027-01-01'}
  const first = await exportCalendar(plugin,range)
  assert.deepEqual(first,{count:1,path:'项目/计划 2026-12-31 至 2027-01-01.ics'})
  assert.equal((await exportCalendar(plugin,range)).path,'项目/计划 2026-12-31 至 2027-01-01 (2).ics')
  const size = files.size
  await assert.rejects(exportCalendar(plugin,{start:'2029-01-01',end:'2029-01-01'}),/没有日程/)
  assert.equal(files.size,size)
})

test('local exports stay in the chosen folder and simultaneous saves never overwrite a file',async t=>{
  const folder = await fs.mkdtemp(path.join(os.tmpdir(),'Orbit 导出 '))
  t.after(()=>fs.rm(folder,{recursive:true,force:true}))
  const plugin = {
    app:{vault:{read:async()=>source}},config:{defaultType:'工作'},
    file:async()=>({path:'笔记/项目/计划.md'})
  }
  const existing = path.join(folder,'计划.ics')
  await fs.writeFile(existing,'existing')
  const results = await Promise.all([exportCalendar(plugin,null,folder),exportCalendar(plugin,null,folder)])
  assert.deepEqual(results.map(r=>path.basename(r.path)).sort(),['计划 (2).ics','计划 (3).ics'])
  assert.equal(await fs.readFile(existing,'utf8'),'existing')
  for (const result of results) {
    assert.equal(result.count,2)
    assert.equal(path.dirname(result.path),folder)
    assert.match(await fs.readFile(result.path,'utf8'),/SUMMARY:休息日/)
  }
  const day = '2028-02-29'
  const one = await exportCalendar(plugin,{start:day,end:day},folder)
  assert.deepEqual(one,{count:1,path:path.join(folder,'计划 2028-02-29.ics')})
  await assert.rejects(exportCalendar(plugin,null,''),/请选择/)
  await assert.rejects(exportCalendar(plugin,null,path.join(folder,'missing')),/找不到保存位置/)
})

test('UIDs survive migration, editing and deleting the first of two identical records',()=>{
  const raw = '## 例会\n- 开始：2026-01-01 10:00\n- 结束：2026-01-01 11:00\n- 编号：'
  const original = HEADER+'\n'+raw+'one\n\n'+raw+'two\n'
  const plain = original.replaceAll(/^## /gm,'').replaceAll(/^- 编号：.*\n/gm,'')
  const uids = (source,map)=>toIcs(source,'工作',new Date(),map).text.match(/^UID:.+$/gm)
  const cache = carryUids(original,plain)
  assert.equal(new Set(uids(plain)).size,2)
  assert.deepEqual(uids(plain,cache),uids(original))
  const first = parse(plain).events[0]
  const after = update(plain,first,true)
  const saved = carryUids(plain,after,cache,first.offset)
  assert.deepEqual(uids(after,saved),['UID:two@orbit-calendar.local'])
  const changed = update(after,{...parse(after).events[0],title:'改名',from:'10:30'})
  assert.deepEqual(uids(changed,carryUids(after,changed,saved)),uids(after,saved))
})
