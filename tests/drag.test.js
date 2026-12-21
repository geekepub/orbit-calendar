const test = require('node:test')
const assert = require('node:assert/strict')
const { JSDOM } = require('jsdom')
const { blank, parse, update, shift } = require('../src/calendar')
const { rangeFor, connectDrag } = require('../src/drag')

const day = '2026-12-31'
const next = '2027-01-01'
const event = {...blank(day,540),title:'回顾',links:['资料/回顾'],type:'会议',notes:'原文'}
const times = e => [e.start,e.from,e.end,e.to]
test('select both ways, snap to 15 minutes and handle midnight', () => {
  for (const [a,b] of [[541,632],[632,541]]) {
    assert.deepEqual(times(rangeFor(day,event,'create',a,0,b)),[day,'09:00',day,'10:30'])
  }
  assert.deepEqual(times(rangeFor(day,event,'create',1438,0,1440)),[day,'23:45',next,'00:00'])
  assert.deepEqual(times(rangeFor(next,event,'create',30,-1,1380)),[day,'23:00',next,'00:30'])
})
test('move from inside a block keeps its length and metadata in Calendar.md', () => {
  const source = update('# Calendar\n',event)
  const old = parse(source).events[0]
  const moved = rangeFor(day,old,'move',561,1,651)
  const saved = parse(update(source,moved)).events[0]
  assert.deepEqual(times(saved),[next,'10:30',next,'11:30'])
  for (const key of ['title','type','links','notes','offset']) assert.deepEqual(saved[key],old[key])
  assert.deepEqual(times(rangeFor(day,old,'move',561,0,1439)),[day,'23:45',next,'00:45'])
})
test('drag an overnight continuation, arbitrary-minute event or all-day block', () => {
  const overnight = blank(day,1410)
  assert.deepEqual(times(rangeFor(next,overnight,'move',10,0,55)),[next,'00:15',next,'01:15'])
  const odd = {...event,from:'09:04',to:'09:47'}
  assert.deepEqual(times(rangeFor(day,odd,'move',550,-1,585)),['2026-12-30','09:34','2026-12-30','10:17'])
  assert.deepEqual(times(rangeFor(day,{...event,allDay:true,end:next},'move',0,1,0)),[next,'09:00','2027-01-02','10:00'])
})
test('resize only one end, with minimum duration and support for midnight', () => {
  assert.deepEqual(times(rangeFor(day,event,'start',540,0,660)),[day,'09:45',day,'10:00'])
  assert.deepEqual(times(rangeFor(day,event,'end',598,0,475)),[day,'09:00',day,'09:15'])
  assert.deepEqual(times(rangeFor(day,event,'end',600,1,30)),[day,'09:00',next,'00:30'])
})
test('mouse drag previews changes and commits only on release, cancel and click are distinct', t => {
  const dom = new JSDOM('<main><div id="holder"><div class="oc-time-head"></div><div class="oc-track"><div class="oc-col"><button class="oc-event"><span data-edge="end"></span></button></div><div class="oc-col"></div></div></div></main>',{pretendToBeVisual:true})
  t.after(()=>dom.window.close())
  const doc = dom.window.document
  const q = s => doc.querySelector(s)
  const holder = q('#holder'), b = q('button'), col = q('.oc-col')
  for (const node of doc.querySelectorAll('*')) node.getBoundingClientRect = () => ({top:0,bottom:1440,left:0,right:200,width:100,height:1440})
  let created, saved, clicked = 0
  b.onclick = () => clicked++
  const view = {plugin:{typeColor:()=> '#f34c91'},root:q('main'),edit:e=>created=e}
  connectDrag(view,holder,[day,shift(day,1)],new WeakMap([[b,event]]),e=>saved=e)
  const send = (node,type,x,y) => node.dispatchEvent(new dom.window.PointerEvent(type,{bubbles:true,pointerId:1,pointerType:'mouse',clientX:x,clientY:y,detail:1}))
  send(col,'pointerdown',50,630)
  send(col,'pointermove',50,540)
  assert.equal(q('.oc-drag-time').textContent,'09:00 – 10:30')
  assert.ok(q('.oc-ghost'))
  assert.equal(created,undefined)
  send(col,'pointerup',50,540)
  assert.deepEqual(times(created),[day,'09:00',day,'10:30'])
  assert.equal(q('.oc-ghost'),null)
  send(b,'pointerdown',50,560)
  send(b,'pointermove',150,620)
  dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape'}))
  send(b,'pointerup',150,620)
  assert.equal(saved,undefined)
  assert.equal(q('.oc-drag-time'),null)
  send(b,'pointerdown',50,560)
  send(b,'pointermove',150,620)
  send(b,'pointerup',150,620)
  assert.deepEqual(times(saved),[next,'10:00',next,'11:00'])
  send(b,'click',150,620)
  assert.equal(clicked,0)
  send(q('span'),'pointerdown',50,598)
  send(b,'pointermove',50,628)
  send(b,'pointerup',50,628)
  assert.equal(saved.to,'10:30')
  send(b,'pointerdown',50,560)
  send(b,'pointerup',50,560)
  send(b,'click',50,560)
  assert.equal(clicked,1)
})
