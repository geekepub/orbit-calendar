const { setIcon, Scope } = require('obsidian')
const { el, button } = require('./dom')
const { date, today, shift, distance, grid, minutes, clock } = require('./calendar')

function parseTime(value) {
  const match = value.trim().replace('：',':').match(/^(\d{1,2})(?::?(\d{2}))?$/)
  if (!match || +match[1] > 23 || +match[2] > 59) return ''
  return clock(+match[1]*60 + Number(match[2] || 0))
}

function duration(total) {
  if (total <= 0) return ''
  const parts = [Math.floor(total/1440), Math.floor(total%1440/60), total%60]
  return parts.map((n,i) => n ? n+' '+['天','小时','分钟'][i] : '').filter(Boolean).join(' ')
}

function dateTimeFields(form,event,modal) {
  const doc = form.ownerDocument
  const panel = el(form,'div','oc-dates')
  const toggle = el(panel,'label','oc-date-row oc-all')
  el(toggle,'span','','全天')
  const track = el(toggle,'span','oc-switch-track')
  const allDay = el(track,'input','oc-switch')
  el(track,'span','oc-switch-thumb').setAttribute('aria-hidden','true')
  allDay.type = 'checkbox'
  allDay.setAttribute('aria-label','全天')
  allDay.checked = event.allDay
  const makeRow = (name,day,time) => {
    const row = el(panel,'div','oc-date-row')
    const nameEl = el(row,'span','oc-date-label',name)
    const info = el(nameEl,'span','oc-duration')
    const dayBtn = button(row,'oc-date-field','',() => showDays(dayBtn),name+'日期')
    dayBtn.value = day
    dayBtn.setAttribute('aria-haspopup','dialog')
    const wrap = el(row,'div','oc-clock-field')
    const box = el(wrap,'input','oc-clock-input')
    box.type = 'text'
    box.value = time
    box.maxLength = 5
    box.autocomplete = 'off'
    box.setAttribute('aria-label',name+'时间')
    box.setAttribute('aria-haspopup','listbox')
    const arrow = button(wrap,'oc-time-arrow','',() => showTimes(box),'选择'+name+'时间','chevron-down')
    arrow.tabIndex = -1
    box.onclick = () => { box.select(); if (active !== box) showTimes(box) }
    box.oninput = () => { close(); box.removeAttribute('aria-invalid') }
    box.onchange = () => commitTime(box)
    box.onkeydown = ev => {
      if (ev.key === 'Enter') {
        ev.preventDefault()
        commitTime(box)
        close()
        box.select()
      } else if (['ArrowDown','ArrowUp'].includes(ev.key)) {
        ev.preventDefault()
        const value = parseTime(box.value)
        if (!value) return
        box.value = clock((minutes(value)+(ev.key === 'ArrowUp' ? 15 : -15)+1440)%1440)
        commitTime(box)
        box.select()
        close()
      }
    }
    return {dayBtn,box,info}
  }
  const {dayBtn:start,box:from} = makeRow('开始',event.start,event.from)
  const {dayBtn:end,box:to,info} = makeRow('结束',event.end,event.to)
  let previousTime = from.value
  let active, menu, pickerScope
  function close() {
    if (pickerScope) modal.app.keymap.popScope(pickerScope)
    pickerScope = null
    active?.setAttribute('aria-expanded','false')
    active?.closest('.oc-clock-field')?.classList.remove('oc-expanded')
    menu?.remove()
    active = menu = null
  }
  function open(control,cls,role) {
    const same = active === control
    close()
    if (same) return false
    active = control
    active.setAttribute('aria-expanded','true')
    active.closest('.oc-clock-field')?.classList.add('oc-expanded')
    menu = el(panel,'div','oc-pop '+cls)
    menu.setAttribute('role',role)
    menu.setAttribute('aria-label',control.getAttribute('aria-label'))
    pickerScope = new Scope(modal.scope)
    pickerScope.register([], 'Escape', () => {
      close()
      control.focus()
      return false
    })
    modal.app.keymap.pushScope(pickerScope)
    return true
  }
  function position() {
    const row = active.closest('.oc-date-row')
    const below = row.offsetTop + row.offsetHeight - 1
    const limit = form.getBoundingClientRect().bottom - panel.getBoundingClientRect().top - menu.offsetHeight
    menu.style.top = Math.max(0,Math.min(below,limit))+'px'
  }
  function dismiss(ev) {
    if (!menu || menu.contains(ev.target) || active === ev.target ||
      ev.target.closest?.('.oc-date-field,.oc-clock-field')?.contains(active)) return
    close()
  }
  doc.addEventListener('pointerdown',dismiss,true)
  doc.addEventListener('focusin',dismiss,true)
  function refresh() {
    for (const field of [start,end]) {
      const d = date(field.value)
      const year = field.value.slice(0,4) === today().slice(0,4) ? '' : d.getFullYear()+'年'
      field.textContent = year+(d.getMonth()+1)+'月'+d.getDate()+'日'
      el(field,'span','oc-week-name','周'+'日一二三四五六'[d.getDay()])
      field.title = field.value
    }
    from.parentElement.hidden = to.parentElement.hidden = allDay.checked
    const days = distance(start.value,end.value)
    const valid = parseTime(from.value) && parseTime(to.value)
    info.textContent = allDay.checked ? (days > 0 ? (days+1)+' 天' : '') :
      valid ? duration(days*1440+minutes(to.value)-minutes(from.value)) : ''
    panel.classList.toggle('oc-invalid-range',days < 0 || (!allDay.checked && valid && !info.textContent))
  }
  function commitTime(box) {
    const value = parseTime(box.value)
    box.setAttribute('aria-invalid',String(!value))
    if (!value) { refresh(); return }
    box.value = value
    if (box === from && value !== previousTime) {
      const span = parseTime(to.value)
        ? distance(start.value,end.value)*1440 + minutes(to.value) - minutes(previousTime) : 0
      const m = minutes(value)+(span > 0 ? span : 60)
      end.value = shift(start.value,Math.floor(m/1440))
      to.value = clock(m%1440)
      to.removeAttribute('aria-invalid')
      previousTime = value
    }
    refresh()
  }
  function chooseDay(field,d) {
    if (field === start) end.value = shift(d,Math.max(0,distance(start.value,end.value)))
    field.value = d
    close()
    refresh()
    field.focus()
  }
  function showDays(field) {
    if (!open(field,'oc-day-pop','dialog')) return
    const draw = month => {
      menu.replaceChildren()
      const bar = el(menu,'div','oc-picker-bar')
      const title = button(bar,'oc-picker-month',month.slice(0,4)+'年'+Number(month.slice(5,7))+'月',() => {
        const entry = el(bar,'input','oc-date-entry')
        entry.value = field.value
        entry.setAttribute('aria-label','输入日期 YYYY-MM-DD')
        title.replaceWith(entry)
        entry.focus()
        entry.select()
        entry.onkeydown = ev => {
          if (ev.key !== 'Enter') return
          ev.preventDefault()
          const s = entry.value.trim().replaceAll('/','-')
          if (/^[1-9]\d{3}-\d\d-\d\d$/.test(s) && shift(s,0) === s) chooseDay(field,s)
          else entry.setAttribute('aria-invalid','true')
        }
      },'输入日期')
      button(bar,'oc-pick-today','今天',() => chooseDay(field,today()))
      for (const n of [-1,1]) button(bar,'oc-turn','',() => draw(shift(month,0,n)),n<0?'上个月':'下个月',n<0?'chevron-left':'chevron-right')
      const cells = el(menu,'div','oc-picker-grid')
      for (const w of '一二三四五六日') el(cells,'span','',w)
      for (const d of grid(month)) {
        const cls = d === today() ? 'oc-is-today' : d.slice(0,7) !== month.slice(0,7) ? 'oc-other' : ''
        const b = button(cells,cls,date(d).getDate(),() => chooseDay(field,d),d)
        b.setAttribute('aria-pressed',String(d === field.value))
        b.tabIndex = d === month ? 0 : -1
        b.onkeydown = ev => {
          const step = {ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[ev.key]
          if (!step) return
          ev.preventDefault()
          const dest = shift(d,step)
          draw(dest)
          menu.querySelector('[aria-label="'+dest+'"]').focus()
        }
      }
      position()
    }
    draw(field.value)
    menu.querySelector('[aria-pressed=true]').focus({preventScroll:true})
  }
  function showTimes(box) {
    if (!open(box,'oc-time-pop','listbox')) return
    const current = parseTime(box.value)
    const values = Array.from({length:96},(_,i)=>clock(i*15))
    if (current && !values.includes(current)) values.push(current)
    let selected
    for (const t of values.sort()) {
      const b = button(menu,'oc-option',t,() => {
        box.value = t
        commitTime(box)
        close()
        box.focus()
        box.select()
      })
      b.setAttribute('role','option')
      b.setAttribute('aria-selected',String(t === current))
      b.tabIndex = t === current ? 0 : -1
      if (current === t) selected = b
      if (box === to && parseTime(from.value)) {
        const span = distance(start.value,end.value)*1440 + minutes(t)-minutes(from.value)
        if (span > 0 && span <= 1440) el(b,'span','',duration(span))
      }
      if (t === current) setIcon(el(b,'span','oc-option-check'),'check')
      b.onkeydown = ev => {
        if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
          ev.preventDefault()
          const next = ev.key === 'ArrowUp' ? b.previousElementSibling : b.nextElementSibling
          next?.focus()
        }
      }
    }
    position()
    if (selected) menu.scrollTop = selected.offsetTop - menu.clientHeight/2 + selected.offsetHeight/2
  }
  allDay.onchange = () => {
    if (allDay.checked && end.value > start.value && to.value === '00:00') end.value = shift(end.value,-1)
    else if (!allDay.checked && end.value === start.value && from.value >= to.value) end.value = shift(start.value,1)
    refresh()
  }
  refresh()
  return {
    allDay,start,end,from,to,
    finish() { close(); if (!allDay.checked) { commitTime(from); commitTime(to) } },
    dispose() {
      close()
      doc.removeEventListener('pointerdown',dismiss,true)
      doc.removeEventListener('focusin',dismiss,true)
    }
  }
}
module.exports = { dateTimeFields, parseTime, duration }
