const test = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {JSDOM} = require('jsdom')
const css = readFileSync(require.resolve('../styles.css'),'utf8')

function fixture(t,body) {
  const {window} = new JSDOM('<style>'+css+'</style><body>'+body+'</body>')
  t.after(()=>window.close())
  const q = selector => window.document.querySelector(selector)
  const style = selector => window.getComputedStyle(q(selector))
  return {q,style}
}

test('preset dots are 15px across while the full label remains clickable',t=>{
  const {style} = fixture(t,`
    <div class="oc-modal"><div class="oc-types">
      <label class="oc-color-option"><input type="radio" checked><span class="oc-color-dot"></span></label>
    </div></div>`)
  const dot = style('.oc-color-dot')
  assert.equal(dot.width,'15px')
  assert.equal(dot.height,'15px')
  assert.ok(parseFloat(style('.oc-color-option').height) >= 32)
})

test('selection uses the exact type color without resizing',t=>{
  const {q,style} = fixture(t,`
    <div class="oc-root"><div class="oc-app">
      <button class="oc-event oc-block"><span class="oc-time"></span></button>
      <button class="oc-event oc-pill"><span class="oc-time"></span></button>
      <button class="oc-event oc-agenda"><span class="oc-time"></span></button>
      <button class="oc-event oc-allday"><span class="oc-time"></span></button>
    </div></div>`)
  for (const selector of ['.oc-block','.oc-pill','.oc-agenda','.oc-allday']) {
    const b = q(selector)
    b.style.setProperty('--oc-type','#2684f5')
    const {backgroundColor,padding} = style(selector)
    b.setAttribute('aria-pressed','true')
    const active = style(selector)
    assert.equal(active.backgroundColor,'rgb(38, 132, 245)')
    assert.equal(active.color,'rgb(255, 255, 255)')
    assert.equal(style(selector+' .oc-time').color,active.color)
    assert.equal(active.padding,padding)
    b.style.setProperty('--oc-type','#ffefab')
    b.style.setProperty('--oc-ink','#263145')
    assert.equal(style(selector).backgroundColor,'rgb(255, 239, 171)')
    assert.equal(style(selector+' .oc-time').color,'rgb(38, 49, 69)')
    b.style.setProperty('--oc-type','#2684f5')
    b.setAttribute('aria-pressed','false')
    assert.equal(style(selector).backgroundColor,backgroundColor)
  }
})

test('timeline cursors follow drag mode and restore after release',t=>{
  const {q,style} = fixture(t,`
    <div class="oc-root"><div class="oc-app"><div class="oc-timeline">
      <div class="oc-time-head oc-week-head"><div class="oc-full"><button class="oc-event"></button></div></div>
      <div class="oc-col"><button class="oc-block"><span class="oc-edge"></span></button></div>
    </div></div></div>`)
  const cursors = () => ['.oc-event','.oc-block','.oc-edge'].map(sel=>style(sel).cursor)
  assert.deepEqual(cursors(),['grab','grab','ns-resize'])
  const timeline = q('.oc-timeline')
  for (const [mode,cursor] of Object.entries({create:'crosshair',move:'grabbing',start:'ns-resize',end:'ns-resize'})) {
    timeline.dataset.drag = mode
    assert.deepEqual(cursors(),[cursor,cursor,cursor])
  }
  delete timeline.dataset.drag
  q('.oc-time-head').classList.remove('oc-week-head')
  assert.deepEqual(cursors(),['pointer','grab','ns-resize'])
})

test('sorting overrides checkbox and name cursors only during a drag',t=>{
  const {q,style} = fixture(t,`
    <div class="oc-root"><div class="oc-app"><div class="oc-filters">
      <label class="oc-filter-label"><input type="checkbox" class="oc-filter-check"><span class="oc-filter-name"></span></label>
    </div></div></div>`)
  q('.oc-filters').classList.add('oc-sorting')
  assert.equal(style('input').cursor,'grabbing')
  assert.equal(style('span').cursor,'grabbing')
  q('.oc-filters').classList.remove('oc-sorting')
  assert.equal(style('input').cursor,'pointer')
  assert.equal(style('span').cursor,'grab')
})

test('all-day thumb moves with the native checkbox without intercepting clicks',t=>{
  const {q,style} = fixture(t,`
    <div class="oc-dates"><label class="oc-all"><span class="oc-switch-track">
      <input class="oc-switch" type="checkbox"><span class="oc-switch-thumb"></span>
    </span></label></div>`)
  const thumb = () => style('.oc-switch-thumb')
  assert.equal(thumb().pointerEvents,'none')
  const off = thumb().transform
  q('label').click()
  assert.equal(thumb().transform,'translateX(14px)')
  q('input').click()
  assert.equal(thumb().transform,off)
})
