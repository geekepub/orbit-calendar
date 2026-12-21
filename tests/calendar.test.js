const test = require('node:test')
const assert = require('node:assert/strict')
const { HEADER, blank, validate, parse, update, reassignType, weekStart, shift, grid, onDay, layout } = require('../src/calendar')
const day = '2028-02-29'
const event = attrs => ({...blank(day,540),title:'阅读 & 复盘',...attrs})

test('month navigation clamps days and fills whole Monday-first weeks', () => {
  assert.equal(shift('2028-01-31',0,1),day)
  assert.equal(weekStart('2027-01-03'),'2026-12-28')
  assert.equal(shift(day,1),'2028-03-01')
  assert.equal(grid('2021-02-15').length,28)
  assert.equal(grid('2026-03-01').length,42)
  assert.equal(grid('2026-12-01').at(-1),'2027-01-03')
})
test('validates times, titles and reserved delimiters', () => {
  for (const attrs of [{title:' '},{start:'2026-02-29'},{from:'24:00'},{to:'08:00'},{to:'09:00'},
    {links:['a]]']},{notes:'<!-- /orbit-calendar -->'}]) {
    assert.throws(() => validate(event(attrs)))
  }
})
test('optional links and multi-line Markdown roundtrip in one file', () => {
  const a = event({notes:'## 记录\n\n- [ ] 计划\n',links:['资料/笔记 A','资料/笔记 B|链接']})
  const b = event({allDay:true})
  const source = update(update(HEADER,a),b)
  assert.match(source,/\[\[资料\/笔记 A\]\] \[\[资料\/笔记 B\|链接\]\]/)
  const {events,issues} = parse(source)
  assert.deepEqual(issues,[])
  assert.equal(events.length,2)
  assert.equal(events[0].allDay,true)
  assert.deepEqual(events[0].links,[])
  assert.equal(events[1].notes,a.notes)
  assert.deepEqual(events[1].links,a.links)
  assert.equal(parse(source.replace('阅读 & 复盘','新标题')).events[1].title,'新标题')
})
test('edits and deletes preserve other events, notes and CRLF', () => {
  const file = update(HEADER+'\n自定义段落\n',event()).replaceAll('\n','\r\n')
  const old = parse(file).events[0]
  const latest = update(file,event({title:'晚饭'}))+'\r\n尾注'
  const edited = update(latest,{...old,title:'已修改'})
  assert.equal(edited,latest.replace('阅读 & 复盘','已修改'))
  assert.throws(()=>update(edited,old,true),/已被修改/)
  const after = update(edited,parse(edited).events[0],true)
  assert.match(after,/自定义段落/)
  assert.match(after,/尾注$/)
  assert.deepEqual(parse(after).events.map(e=>e.title),['晚饭'])
})
test('missing dates, missing separators and invalid fields fail safely', () => {
  const file = update(HEADER,event())
  for (const bad of [file+file,file.replace('开始','xx'),file.split('- 结束：')[0],file.replace('09:00','26:00')]) {
    assert.ok(parse(bad).issues.length)
    assert.throws(()=>update(bad,event()))
  }
})
test('overnight events, all-day ranges and exact midnight', () => {
  const midnight = blank(day,1380)
  const next = '2028-03-01'
  assert.equal(midnight.end,next)
  assert.ok(!onDay(midnight,next))
  assert.ok(onDay({...midnight,allDay:true},next))
  const late = blank(day,1410)
  assert.ok(onDay(late,next))
  assert.equal(layout([late],next)[0].end,30)
  assert.equal(layout([late],day)[0].end,1440)
})
test('overlapping intervals reuse free lanes and reset for the next cluster', () => {
  const slots = layout([event({to:'11:00'}),event(),event({from:'10:00',to:'10:40'}),event({from:'11:00',to:'12:00'})],day)
  assert.deepEqual(slots.map(x=>[x.lane,x.count]),[[0,2],[1,2],[1,2],[0,1]])
})

test('optional event types preserve untyped records, links and multiline notes', () => {
  const item = event({links:['项目/笔记'],notes:'第一行\n- 类型：保留这条备注'})
  const untyped = update(HEADER,item)
  const before = parse(untyped).events[0]
  assert.equal(before.type,'')
  const typed = update(untyped,{...before,type:'会议'})
  assert.match(typed,/^- 类型：会议$/m)
  const {events,issues} = parse(typed)
  assert.deepEqual(issues,[])
  assert.equal(events[0].type,'会议')
  assert.equal(events[0].notes,item.notes)
  assert.deepEqual(events[0].links,item.links)
  assert.equal(update(typed,{...events[0],type:''}),untyped)
  assert.throws(()=>update(typed,{...events[0],type:'会议\n## 插入'}))
})
test('unknown Markdown types survive edits and unexpected rows fail safely', () => {
  const src = update(HEADER,event({type:'Coffee & Design'}))
  const item = parse(src).events[0]
  assert.equal(item.type,'Coffee & Design')
  assert.equal(update(src,item),src)
  assert.ok(parse(src.replace('- 类型：','- 未知字段：')).issues.length)
})

test('type changes touch only exact metadata rows, preserving CRLF, notes, links and untyped events', () => {
  const intro = HEADER+'- 类型：会议\n'
  const a = event({from:'10:00',to:'11:00',type:'会议',notes:'- 类型：会议',links:['会议']})
  const b = event({type:'会议',title:'会议'})
  const src = update(update(update(update(intro,a),b),event({type:'会议室'})),event({notes:'- 类型：会议'}))
    .replaceAll('\n','\r\n').replaceAll('- 类型：','- 类型:  ')
  const changed = reassignType(src,'会议','$& 设计')
  assert.equal(changed,src.replaceAll(/(- 结束：[^\r\n]+\r\n)- 类型:  会议(?=\r\n)/g,(_,prefix)=>prefix+'- 类型:  $& 设计'))
  assert.equal(parse(changed).events.filter(e=>e.type === '$& 设计').length,2)
  assert.equal(reassignType(changed,'$& 设计','会议'),src)
  assert.throws(()=>reassignType(src,'会议','bad\nname'))
  assert.throws(()=>reassignType(src+src,'会议','其他'))
})

test('older records convert to plain text without damaging lookalike note fields',()=>{
  const original = HEADER+'\n<!-- orbit-calendar:orbit-demo-050 -->\n## 访谈\n- 开始：2026-12-18 13:25\n- 结束：2026-12-18 14:00\n- 类型：专注\n- 关联笔记：[[提纲]]\n\n## 议程\n- 编号：abc\n- [ ] 确认\n<!-- /orbit-calendar -->\n'
  const legacy = parse(original)
  assert.deepEqual(legacy.issues,[])
  const mixed = update(original,event({title:'访谈'}))
  const {events,issues} = parse(mixed)
  assert.deepEqual(issues,[])
  assert.equal(events.length,2)
  const plain = update(mixed,events[0])
  assert.doesNotMatch(plain,/<!--|-->/)
  assert.doesNotMatch(plain,/^(?:- 编号：|## )/m)
  const fields = ({raw,offset,id,...rest})=>rest
  assert.deepEqual(parse(plain).events.map(fields),events.map(fields))
  assert.match(plain,/- 备注：## 议程\n  - 编号：abc\n  - \[ \] 确认/)
  assert.ok(parse(original+original).issues.length)
  assert.ok(parse(original.replace('<!-- /orbit-calendar -->','')).issues.length)
})
test('plain records omit empty fields and protect malformed notes and dates',()=>{
  const file = update(HEADER,event())
  assert.doesNotMatch(file,/<!--|关联笔记|类型|备注/)
  const raw = parse(file).events[0]
  const withNotes = update(file,{...raw,notes:'  第一行\n\n## 标题\n- 开始：明天\n- 编号：extra\n'})
  assert.equal(parse(withNotes).events[0].notes,'  第一行\n\n## 标题\n- 开始：明天\n- 编号：extra\n')
  for (const malformed of [file.replace('- 结束：','- 结束：???'),file.replace('阅读 & 复盘',''),file+'- 备注：A\nB\n']) {
    assert.ok(parse(malformed).issues.length)
    assert.throws(()=>update(malformed,event()))
  }
})

test('plain title and blank separators work with whitespace, CRLF and no final newline',()=>{
  const a='月末归档与校验\n- 开始：2026-11-30 23:15\n- 结束：2026-12-01 00:45\n- 类型：工作'
  const b='发布日\n- 开始：2026-12-01\n- 结束：2026-12-01'
  for (const sep of ['\n\n','\n   \n','\n\n\n']) {
    const source=(a+sep+b).replaceAll('\n','\r\n')
    const {events,issues}=parse(source)
    assert.deepEqual(issues,[])
    assert.deepEqual(events.map(x=>x.title),['月末归档与校验','发布日'])
    assert.equal(update(source,{...events[1],title:'上线'}),source.replace('发布日','上线'))
  }
  const single = parse(a).events[0]
  const plain = update(HEADER,{...single,raw:undefined})
  assert.equal(plain,HEADER+'\n'+a+'\n')
  assert.equal(parse(a+'\n- 备注：首段\n\n  第二段\n\n'+b).events[0].notes,'首段\n\n第二段')
})
test('identical records remain independent and stale edits cannot overwrite a surviving duplicate',()=>{
  const item=event()
  const source=update(update(HEADER,item),item)
  const {events,issues}=parse(source)
  assert.deepEqual(issues,[])
  assert.equal(events.length,2)
  const edited=update(source,{...events[1],title:'仅改第二条'})
  assert.deepEqual(parse(edited).events.map(e=>e.title),[item.title,'仅改第二条'])
  const remaining=update(source,events[0],true)
  assert.equal(remaining,update(HEADER,item))
  assert.throws(()=>update(remaining,events[0],true),/已被修改/)
})
