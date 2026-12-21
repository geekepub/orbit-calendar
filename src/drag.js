const { blank, shift, distance, minutes, clock, onDay } = require('./calendar')

const DAY = 1440
const STEP = 15
const snap = m => Math.round(m/STEP)*STEP
const clamp = (m,min,max) => Math.max(min,Math.min(max,m))

// Use wall-clock minutes relative to the day where the gesture began.
// The anchor can be anywhere inside a block, including an overnight continuation.
function rangeFor(day, item, action, anchor, offset, minute) {
  const delta = offset*DAY + snap(minute-anchor)
  if (item?.allDay) return {...item,start:shift(item.start,offset),end:shift(item.end,offset)}
  let a, b
  if (action === 'create') {
    const origin = snap(anchor)
    const target = offset*DAY + snap(minute)
    a = Math.min(origin,target)
    b = Math.max(origin,target)
    if (a === b) {
      if (a === DAY || minute < anchor && a > 0) a -= STEP
      else b += STEP
    }
  } else {
    a = distance(day,item.start)*DAY + minutes(item.from)
    b = distance(day,item.end)*DAY + minutes(item.to)
    const minLength = Math.min(STEP,b-a)
    if (action === 'start') a = Math.min(a+delta,b-minLength)
    if (action === 'end') b = Math.max(b+delta,a+minLength)
    if (action === 'move') {
      // Clamp same-segment starts, allowing overnight continuations to move freely.
      const first = offset*DAY - Math.floor(a/STEP)*STEP
      const move = a < 0 ? delta : clamp(delta,first,first+DAY-STEP)
      a += move
      b += move
    }
  }
  const dayOf = m => shift(day,Math.floor(m/DAY))
  const timeOf = m => clock((m%DAY+DAY)%DAY)
  return {...item,start:dayOf(a),from:timeOf(a),end:dayOf(b),to:timeOf(b)}
}

function label(e) {
  const stamp = d => d.slice(5).replace('-','/')
  if (e.allDay) return stamp(e.start)+(e.start === e.end ? '' : ' – '+stamp(e.end))+' 全天'
  return e.start === e.end ? e.from+' – '+e.to :
    stamp(e.start)+' '+e.from+' – '+stamp(e.end)+' '+e.to
}

// Attach listeners only while the mouse is down. A click still opens the editor.
function connectDrag(view, holder, days, blocks, onDrop) {
  const doc = holder.ownerDocument
  const win = doc.defaultView
  const track = holder.querySelector('.oc-track')
  const header = holder.querySelector('.oc-time-head')
  const cols = [...track.querySelectorAll('.oc-col')]
  const heads = [...header.querySelectorAll('.oc-col-head')]
  let dragged = false
  const suppressClick = ev => {
    if (dragged && ev.detail > 0) { ev.preventDefault(); ev.stopPropagation() }
  }
  holder.addEventListener('click',suppressClick,true)
  holder.addEventListener('dblclick',suppressClick,true)
  holder.addEventListener('pointerdown', down => {
    dragged = false
    if (down.button !== 0 || down.pointerType === 'touch' || down.ctrlKey || view.cancelDrag) return
    const block = down.target.closest('.oc-event')
    const item = blocks.get(block)
    const all = !!item?.allDay
    const source = all ? heads.indexOf(down.target.closest('.oc-col-head')) : cols.indexOf(down.target.closest('.oc-col'))
    if (source < 0 || (all && days.length === 1)) return
    const action = item ? down.target.dataset.edge || 'move' : 'create'
    const base = days[source]
    const bounds = () => track.getBoundingClientRect()
    const minuteAt = y => clamp((y-bounds().top)*DAY/bounds().height,0,DAY)
    const anchor = minuteAt(down.clientY)
    const draft = item || blank(base,0)
    const controller = new win.AbortController()
    const opts = {capture:true,signal:controller.signal}
    let active = false, point = down, frame, preview, badge
    const ghosts = []
    const cancel = () => {
      controller.abort()
      if (frame != null) win.cancelAnimationFrame(frame)
      view.cancelDrag = null
      if (holder.hasPointerCapture?.(down.pointerId)) holder.releasePointerCapture(down.pointerId)
      holder.removeAttribute('data-drag')
      ghosts.forEach(ghost => ghost.remove())
      badge?.remove()
      block?.classList.remove('oc-source')
    }
    view.cancelDrag = cancel
    const paint = () => {
      const start = cols[0].getBoundingClientRect()
      const index = clamp(Math.floor((point.clientX-start.left)/start.width),0,days.length-1)
      preview = rangeFor(base,draft,action,anchor,index-source,minuteAt(point.clientY))
      for (let i=0; i<days.length; i++) {
        const d = days[i]
        const visible = onDay(preview,d)
        if (!visible && !ghosts[i]) continue
        if (!ghosts[i]) {
          const ghost = doc.createElement('div')
          ghost.className = 'oc-ghost'
          ghost.style.setProperty('--oc-type',view.plugin.typeColor(draft.type))
          ghost.textContent = item?.title || '新建日程'
          const column = all ? heads[i] : cols[i]
          column.appendChild(ghost)
          ghosts[i] = ghost
        }
        const ghost = ghosts[i]
        ghost.hidden = !visible
        if (visible && !all) {
          const top = d === preview.start ? minutes(preview.from) : 0
          const end = d === preview.end ? minutes(preview.to) : DAY
          ghost.style.top = top/DAY*100+'%'
          ghost.style.height = (end-top)/DAY*100+'%'
        }
      }
      badge.textContent = label(preview)
      const rect = holder.getBoundingClientRect()
      const parent = view.root.getBoundingClientRect()
      const x = clamp(point.clientX+12,rect.left+4,rect.right-badge.offsetWidth-6)
      const y = point.clientY-36 < rect.top ? point.clientY+16 : point.clientY-36
      badge.style.left = x-parent.left+'px'
      badge.style.top = clamp(y,rect.top+4,rect.bottom-badge.offsetHeight-4)-parent.top+'px'
    }
    const edgeSpeed = (x,min,max) => x < min+26 ? -Math.min(12,Math.ceil((min+26-x)/3)) :
      x > max-26 ? Math.min(12,Math.ceil((x-max+26)/3)) : 0
    const scroll = () => {
      frame = null
      const rect = holder.getBoundingClientRect()
      const top = holder.scrollTop, left = holder.scrollLeft
      if (!all) holder.scrollTop += edgeSpeed(point.clientY,header.getBoundingClientRect().bottom,rect.bottom)
      holder.scrollLeft += edgeSpeed(point.clientX,rect.left,rect.right)
      if (top !== holder.scrollTop || left !== holder.scrollLeft) {
        paint()
        frame = win.requestAnimationFrame(scroll)
      }
    }
    const move = ev => {
      if (ev.pointerId !== down.pointerId) return
      point = ev
      if (!active) {
        if (Math.hypot(ev.clientX-down.clientX,ev.clientY-down.clientY) < 5) return
        active = dragged = true
        holder.setPointerCapture?.(down.pointerId)
        holder.dataset.drag = action
        block?.classList.add('oc-source')
        badge = doc.createElement('div')
        badge.className = 'oc-drag-time'
        view.root.appendChild(badge)
      }
      ev.preventDefault()
      paint()
      if (frame == null) frame = win.requestAnimationFrame(scroll)
    }
    const finish = ev => {
      if (ev.pointerId !== down.pointerId) return
      if (!active) { cancel(); return }
      point = ev
      paint()
      const rect = holder.getBoundingClientRect()
      const inside = ev.clientX >= rect.left && ev.clientX <= rect.right && ev.clientY >= rect.top && ev.clientY <= rect.bottom
      cancel()
      if (!inside) return
      if (!item) { view.edit(preview); return }
      if (['start','from','end','to'].some(k => preview[k] !== item[k])) onDrop(preview)
    }
    win.addEventListener('pointermove',move,opts)
    win.addEventListener('pointerup',finish,opts)
    win.addEventListener('pointercancel',cancel,opts)
    win.addEventListener('blur',cancel,{signal:controller.signal})
    win.addEventListener('keydown',ev => {
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); cancel() }
    },opts)
  })
}

// Preview the reorder with transforms so the checkbox under the pointer
// stays mounted until the gesture finishes. Only a completed drop is saved.
function connectTypeDrag(view,section,onDrop) {
  const win = section.ownerDocument.defaultView
  const side = section.parentElement
  const rows = [...section.querySelectorAll('.oc-filter-row')]
  if (rows.length < 2) return
  let dragged = false
  section.addEventListener('click',ev => {
    if (dragged && ev.detail > 0) { ev.preventDefault(); ev.stopPropagation() }
  },true)
  section.addEventListener('pointerdown',down => {
    dragged = false
    const row = down.target.closest('.oc-filter-row')
    if (!row || down.button !== 0 || down.ctrlKey || down.target.closest('button') ||
      view.cancelDrag || section.querySelector('.oc-type-input')) return
    const from = rows.indexOf(row)
    const start = row.getBoundingClientRect()
    const height = start.height
    if (!height) return
    const scrollTop = side.scrollTop
    const controller = new win.AbortController()
    const opts = {capture:true,signal:controller.signal}
    let target = from, point = down, frame
    const cancel = () => {
      controller.abort()
      if (frame != null) win.cancelAnimationFrame(frame)
      if (section.hasPointerCapture?.(down.pointerId)) section.releasePointerCapture(down.pointerId)
      view.cancelDrag = null
      section.classList.remove('oc-sorting')
      row.classList.remove('oc-lifted')
      for (const item of rows) item.style.removeProperty('transform')
    }
    view.cancelDrag = cancel
    const paint = () => {
      const delta = point.clientY - down.clientY + side.scrollTop - scrollTop
      const last = rows.length-1
      target = clamp(from + Math.round(delta/height),0,last)
      row.style.transform = 'translateY('+clamp(delta,-from*height,(last-from)*height)+'px)'
      rows.forEach((item,i) => {
        if (i === from) return
        const offset = i > from && i <= target ? -height : i < from && i >= target ? height : 0
        item.style.transform = 'translateY('+offset+'px)'
      })
    }
    const scroll = () => {
      frame = null
      const rect = side.getBoundingClientRect()
      const before = side.scrollTop
      if (point.clientY < rect.top+24 && target > 0) side.scrollTop -= 7
      else if (point.clientY > rect.bottom-24 && target < rows.length-1) side.scrollTop += 7
      if (before !== side.scrollTop) {
        paint()
        frame = win.requestAnimationFrame(scroll)
      }
    }
    win.addEventListener('pointermove',ev => {
      if (ev.pointerId !== down.pointerId) return
      if (!dragged) {
        if (Math.abs(ev.clientY-down.clientY) < 5) return
        dragged = true
        section.setPointerCapture?.(down.pointerId)
        section.classList.add('oc-sorting')
        row.classList.add('oc-lifted')
      }
      ev.preventDefault()
      point = ev
      paint()
      if (frame == null) frame = win.requestAnimationFrame(scroll)
    },opts)
    win.addEventListener('pointerup',ev => {
      if (ev.pointerId !== down.pointerId) return
      if (!dragged) return cancel()
      point = ev
      paint()
      const rect = section.getBoundingClientRect()
      cancel()
      if (target !== from && ev.clientX >= rect.left && ev.clientX <= rect.right &&
        ev.clientY >= rect.top && ev.clientY <= rect.bottom) onDrop(from,target)
    },opts)
    win.addEventListener('pointercancel',cancel,opts)
    win.addEventListener('blur',cancel,{signal:controller.signal})
    win.addEventListener('keydown',ev => {
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); cancel() }
    },opts)
  })
}

module.exports = { connectDrag, connectTypeDrag, rangeFor }
