const { ItemView, Scope, setIcon, Notice } = require('obsidian')
const { editTypeName, typeMenu } = require('./types')
const { displayPath } = require('./storage')
const { Editor } = require('./editor')
const { el, button } = require('./dom')
const { date, today, shift, weekStart, grid, blank, onDay, clock, layout } = require('./calendar')

const { connectDrag, connectTypeDrag } = require('./drag')

const TYPE = 'orbit-calendar'
const weekdays = [...'一二三四五六日']
const short = d => (date(d).getMonth()+1)+'月'+date(d).getDate()+'日'
const weekday = d => '周'+weekdays[(date(d).getDay()+6)%7]
const weekendClass = day => [0,6].includes(date(day).getDay()) ? ' oc-weekend' : ''
const dayClass = (day,active,now) => weekendClass(day)+(day === active ? ' oc-selected' : '')+(day === now ? ' oc-today' : '')
const timeText = e => e.allDay ? '全天' : e.from+' – '+e.to
const HOUR = 64
const shortcutEvents = ['keydown','beforeinput','copy','paste']
const shortcuts = [
  [['Mod'],'d','duplicate'], [['Mod'],'c','copy'], [['Mod'],'v','paste'],
  [['Mod'],'z','undo'], [['Mod','Shift'],'z','redo'], [['Ctrl'],'y','redo'],
  [['Ctrl'],'Insert','copy'], [['Shift'],'Insert','paste']
]

function applyTypeColor(element,color) {
  element.style.setProperty('--oc-type',color)
  const [r,g,b] = color.slice(1).match(/../g).map(v=>parseInt(v,16))
  if (0.299*r + 0.587*g + 0.114*b > 185) element.style.setProperty('--oc-ink','#263145')
}

// Keep copies beside one another without grouping unrelated events at the same time.
function eventGroups(events) {
  const groups = new Map()
  for (const e of events) {
    const key = JSON.stringify([e.title,e.start,e.end,e.allDay,e.from,e.to,e.type,e.links,e.notes])
    if (!groups.has(key)) groups.set(key,[])
    groups.get(key).push(e)
  }
  return [...groups.values()]
}

class CalendarView extends ItemView {
  constructor(leaf,plugin) {
    super(leaf)
    this.plugin = plugin
    this.day = today()
    this.mode = plugin.config.initialView
    this.hiddenTypes = new Set()
    // Obsidian can resolve a shortcut before a document keydown handler runs.
    if (Scope) {
      this.scope = new Scope(this.app.scope)
      for (const [mods,key,action] of shortcuts) {
        this.scope.register(mods,key,ev=>this.handleShortcut(ev,action))
      }
    }
  }
  getViewType() { return TYPE }
  getDisplayText() { return 'Orbit Calendar' }
  getIcon() { return 'calendar-days' }
  async onOpen() {
    this.root = this.contentEl
    this.root.classList.add('oc-root')
    const doc = this.root.ownerDocument
    this.onShortcut = ev => this.handleShortcut(ev)
    for (const name of shortcutEvents) doc.addEventListener(name,this.onShortcut,true)
    this.plugin.views.add(this)
    this.render()
    this.timer = setInterval(() => {
      if (today() !== this.now) this.render()
      else this.moveClock()
    },30000)
  }
  async onClose() {
    this.closeTypeMenu?.()
    this.cancelDrag?.()
    this.copiedEvent = null
    for (const name of shortcutEvents) this.root.ownerDocument.removeEventListener(name,this.onShortcut,true)
    this.plugin.views.delete(this)
    clearInterval(this.timer)
    this.root.replaceChildren()
  }
  getState() { return { mode:this.mode, day:this.day, hiddenTypes:[...this.hiddenTypes] } }
  async setState(state,result) {
    this.hiddenTypes = new Set(Array.isArray(state.hiddenTypes) ? state.hiddenTypes : [])
    if (['日','周','月'].includes(state.mode)) this.mode = state.mode
    if (/^\d{4}-\d\d-\d\d$/.test(state.day)) this.day = state.day
    await super.setState(state,result)
    if (this.root) this.render()
  }
  change(d, mode=this.mode) {
    this.day = d
    this.mode = mode
    if (this.root.clientWidth < 860 && this.sidebar) this.sidebar = undefined
    this.render()
    this.app.workspace.requestSaveLayout()
  }
  step(n) {
    this.change(this.mode === '月' ? shift(this.day,0,n) : shift(this.day,this.mode === '周' ? 7*n : n))
  }
  edit(e) {
    new Editor(this.plugin,e,saved => {
      this.change(saved.start)
      if (this.hiddenTypes.has(saved.type)) new Notice('已保存。「'+saved.type+'」已被当前视图隐藏，可在侧栏勾选显示。')
      if (this.scroll && !saved.allDay) this.scroll.scrollTop = Math.max(0,(Number(saved.from.slice(0,2))-1)*HOUR)
    }).open()
  }
  events(d) { return this.visibleEvents.filter(e => onDay(e,d)) }
  applyFilter(hidden,focusName) {
    this.hiddenTypes = hidden
    this.render()
    const side = this.root.querySelector('.oc-side')
    const target = focusName ? [...side.querySelectorAll('.oc-filter-check')].find(box=>box.value === focusName)
      : side.querySelector('.oc-filter-all')
    target?.focus({preventScroll:true})
    this.app.workspace.requestSaveLayout()
  }
  renderFilters(side) {
    const section = el(side,'div','oc-filters')
    section.setAttribute('role','group')
    section.setAttribute('aria-label','日程类型筛选')
    const head = el(section,'div','oc-filter-head')
    el(head,'strong','','日程类型')
    el(head,'div','oc-spacer')
    const names = this.types.map(t=>t.name)
    const filtered = names.some(name=>this.hiddenTypes.has(name))
    button(head,'oc-filter-all',filtered ? '全选' : '全不选',() => {
      this.applyFilter(new Set(filtered ? [] : names))
    },filtered ? '显示全部类型' : '隐藏全部类型')
    button(head,'oc-icon oc-type-add','',()=>editTypeName(this,section),'新建日程类型','plus')
    for (const type of this.types) {
      const {name,color} = type
      const row = el(section,'div','oc-filter-row')
      const label = el(row,'label','oc-filter-label')
      const box = el(label,'input','oc-filter-check')
      box.type = 'checkbox'
      box.value = name
      box.checked = !this.hiddenTypes.has(name)
      applyTypeColor(row,color)
      const mark = el(label,'span','oc-filter-mark')
      mark.setAttribute('aria-hidden','true')
      setIcon(mark,'check')
      box.setAttribute('aria-label',name)
      box.onchange = () => {
        const hidden = new Set(this.hiddenTypes)
        if (box.checked) hidden.delete(name)
        else hidden.add(name)
        this.applyFilter(hidden,name)
      }
      el(label,'span','oc-filter-name',name).title = name+' · 拖动排序'
      if (name === this.plugin.config.defaultType) el(label,'span','oc-type-default','默认')
      button(row,'oc-filter-only','只看',() => {
        this.applyFilter(new Set(names.filter(n=>n !== name)),name)
      },'只看'+name)
      const more = button(row,'oc-type-more','',()=>typeMenu(this,row,type),'管理类型 '+name,'ellipsis')
      more.setAttribute('aria-haspopup','dialog')
      row.onpointerdown = ev => {
        if (ev.button !== 2) return
        ev.preventDefault()
        typeMenu(this,row,type,ev)
      }
      row.oncontextmenu = ev => {
        ev.preventDefault()
        ev.stopPropagation()
        if (!this.closeTypeMenu) typeMenu(this,row,type,ev)
      }
    }
    connectTypeDrag(this,section,async (from,to) => {
      const types = [...this.types]
      const [moved] = types.splice(from,1)
      types.splice(to,0,moved)
      try {
        await this.plugin.setPreferences({types,defaultType:this.plugin.config.defaultType})
      } catch (e) { new Notice('保存类型顺序失败。'+e.message) }
    })
  }
  render() {
    this.closeTypeMenu?.()
    this.cancelDrag?.()
    const sideTop = this.root.querySelector('.oc-side')?.scrollTop
    const oldTop = this.scroll?.scrollTop
    const oldLeft = this.scroll?.scrollLeft
    this.scroll = null
    this.line = null
    this.now = today()
    this.types = this.plugin.typeList()
    this.visibleEvents = this.plugin.events.filter(e=>!this.hiddenTypes.has(e.type || this.plugin.config.defaultType))
    this.root.replaceChildren()
    const app = el(this.root,'div','oc-app')
    const bar = el(app,'div','oc-bar')
    const toggle = button(bar,'oc-icon','',() => {
      this.sidebar = !side.getClientRects().length
      body.dataset.side = this.sidebar ? 'open' : 'closed'
      toggle.setAttribute('aria-expanded',String(this.sidebar))
    },'显示或隐藏侧栏','panel-left')
    if (this.types.some(t=>this.hiddenTypes.has(t.name))) {
      toggle.classList.add('oc-filter-active')
      toggle.title = '正在按类型筛选，打开侧栏可调整'
    }
    const heading = el(bar,'div','oc-heading')
    el(heading,'strong','',this.day.slice(0,4)+'年')
    el(heading,'span','',(date(this.day).getMonth()+1)+'月')
    const modes = el(bar,'div','oc-modes')
    for (const m of ['日','周','月']) {
      const b = button(modes,'',m,() => this.change(this.day,m),m+'视图')
      b.setAttribute('aria-pressed',String(this.mode === m))
    }
    const nav = el(bar,'div','oc-nav')
    button(nav,'oc-icon','',() => this.step(-1),'上一'+this.mode,'chevron-left')
    button(nav,'oc-now','今天',() => this.change(today()))
    button(nav,'oc-icon','',() => this.step(1),'下一'+this.mode,'chevron-right')
    button(bar,'oc-icon oc-file','',() => this.plugin.openFile(),'打开 '+this.plugin.filePath,'file-text')
    button(bar,'oc-icon oc-export','',() => this.plugin.openExport(),'导出日程','download')
    button(bar,'oc-icon oc-add','',() => this.edit(blank(this.day)),'新建日程','plus')
    if (this.plugin.warning || !this.plugin.events.length) {
      const status = el(app,'div','oc-file-status')
      status.setAttribute('role','status')
      const {warning,filePath} = this.plugin
      if (warning) {
        el(status,'span','oc-file-problem',warning)
        if (this.app.vault.getAbstractFileByPath(filePath)?.extension === 'md') {
          button(status,'','打开文件',()=>this.plugin.openFile())
        }
      } else {
        el(status,'span','',displayPath(filePath)+' 暂无日程')
        button(status,'oc-first-event','新建日程',()=>this.edit(blank(this.day)))
      }
    }
    const body = el(app,'div','oc-body')
    if (this.sidebar !== undefined) body.dataset.side = this.sidebar ? 'open':'closed'
    const side = el(body,'aside','oc-side')
    this.renderSide(side)
    side.scrollTop = sideTop || 0
    const main = el(body,'div','oc-main')
    main.onclick = () => {
      if (this.sidebar && body.clientWidth < 860) {
        this.sidebar = false
        body.dataset.side = 'closed'
        toggle.setAttribute('aria-expanded','false')
      }
    }
    if (this.mode === '月') this.renderMonth(main)
    else {
      this.renderTime(main)
      this.scroll.scrollTop = oldTop ?? 7*HOUR
      this.scroll.scrollLeft = oldLeft ?? 0
    }
    toggle.setAttribute('aria-expanded',String(!!side.getClientRects().length))
  }
  renderSide(side) {
    const top = el(side,'div','oc-mini-top')
    el(top,'strong','',(date(this.day).getMonth()+1)+'月')
    el(top,'div','oc-spacer')
    for (const n of [-1,1]) {
      button(top,'oc-icon','',() => this.change(shift(this.day,0,n)),n<0?'上个月':'下个月',n<0?'chevron-left':'chevron-right')
    }
    const mini = el(side,'div','oc-mini')
    weekdays.forEach((w,i)=>el(mini,'span',i >= 5 ? 'oc-weekend' : '',w))
    for (const d of grid(this.day)) {
      const cls = 'oc-mini-day'+dayClass(d,this.day,this.now)+(d.slice(0,7)!==this.day.slice(0,7)?' oc-muted':'')
      const b = button(mini,cls,date(d).getDate(),() => this.change(d),d)
      if (this.events(d).length) b.classList.add('oc-has')
    }
    this.renderFilters(side)
    const head = el(side,'div','oc-agenda-top')
    el(head,'strong','',short(this.day)+' '+weekday(this.day))
    el(head,'div','oc-spacer')
    button(head,'oc-icon','',() => this.edit(blank(this.day)),'当天新建日程','plus')
    const list = this.events(this.day)
    if (!list.length) {
      const hidden = this.plugin.events.some(e=>onDay(e,this.day))
      el(side,'div','oc-empty',hidden ? '当天没有符合筛选的日程' : '当天暂无日程')
    }
    this.eventRows(side,list,this.day,'agenda')
  }
  eventRows(parent,events,d,kind,blocks) {
    for (const group of eventGroups(events)) {
      const row = group.length > 1 ? el(parent,'div','oc-copies') : parent
      for (const e of group) {
        const b = this.eventButton(row,e,d,kind)
        blocks?.set(b,e)
      }
    }
  }
  selectEvent(b) {
    b.focus({preventScroll:true})
    for (const item of this.root.querySelectorAll('.oc-event[data-offset="'+b.dataset.offset+'"]')) {
      item.setAttribute('aria-pressed','true')
    }
  }
  handleShortcut(ev,action) {
    if (!this.root || ev.defaultPrevented || ev.isComposing || ev.altKey || this.cancelDrag || this.closeTypeMenu) return
    if (ev.type === 'keydown' && !ev.ctrlKey && !ev.metaKey && !(ev.shiftKey && ev.key === 'Insert')) return
    const doc = this.root.ownerDocument
    const target = ev.target || doc.activeElement
    // Saving and undoing replace the buttons, temporarily moving focus to the body.
    if (target === doc.body || target === doc) {
      if (this.app.workspace.getActiveViewOfType(CalendarView) !== this || doc.querySelector('.modal-container,.oc-modal')) return
    } else if (!this.root.contains(target) || target.isContentEditable || target.closest('input,textarea,select,[role=textbox]')) return
    if (!action && ev.type === 'keydown') {
      const key = ev.key === 'Insert' ? ev.key : ev.key.toLowerCase()
      const binding = shortcuts.find(([mods,k])=>k === key &&
        mods.includes('Shift') === ev.shiftKey &&
        (mods.includes('Mod') ? ev.metaKey || ev.ctrlKey : !ev.metaKey && mods.includes('Ctrl') === ev.ctrlKey))
      if (!binding) return
      action = binding[2]
    } else if (ev.type === 'beforeinput') {
      if (ev.inputType === 'historyUndo') action = 'undo'
      else if (ev.inputType === 'historyRedo') action = 'redo'
      else return
    } else if (!action) action = ev.type
    const selected = this.root.querySelector('.oc-event[aria-pressed=true]:focus') ||
      this.root.querySelector('.oc-event[aria-pressed=true]')
    if ((action === 'copy' || action === 'duplicate') && !selected) return
    if (action === 'paste' && !this.copiedEvent) return
    ev.preventDefault()
    ev.stopPropagation()
    if (ev.repeat) return false
    if (action === 'copy' || action === 'duplicate') {
      const e = this.visibleEvents.find(item=>item.offset === Number(selected.dataset.offset))
      if (!e) return
      // Never copy the source offset, duplicate count or export identity.
      const {title,start,end,from,to,allDay,type,links,notes} = e
      const copy = {title,start,end,from,to,allDay,type,links:[...links],notes}
      if (action === 'duplicate') this.pasteEvent(copy,selected.dataset.date,selected)
      else {
        this.copiedEvent = copy
        this.copyDay = selected.dataset.date
      }
    } else if (action === 'paste') {
      this.pasteEvent(this.copiedEvent,this.copyDay,selected)
    } else this.restoreEvent(action === 'redo')
    return false
  }
  async restoreEvent(redo) {
    const label = redo ? '重做' : '撤销'
    try {
      const restored = await this.plugin.history.restore(this.plugin,redo)
      if (!restored) new Notice('没有可'+label+'的日程操作')
    } catch (err) { new Notice(label+'失败。'+err.message) }
  }
  async pasteEvent(event,day,selected) {
    if (this.pasting) return
    this.pasting = true
    try {
      const kind = selected?.classList.contains('oc-agenda') ? 'agenda' :
        this.mode === '月' || event.allDay ? 'pill' : 'block'
      const copy = await this.plugin.commit(event,false)
      if (!copy || !this.plugin.views.has(this)) return
      const target = this.root.querySelector('.oc-'+kind+'[data-offset="'+copy.offset+'"][data-date="'+day+'"]')
      if (target) {
        this.selectEvent(target)
        target.scrollIntoView?.({block:'nearest',inline:'nearest'})
      } else new Notice('日程已粘贴到 '+copy.start)
    } catch (err) { new Notice('粘贴日程失败。'+err.message) }
    finally { this.pasting = false }
  }
  eventButton(parent,e,d,kind) {
    const tip = [e.title, e.start+(e.start !== e.end ? ' 至 '+e.end : ''),timeText(e),e.type || this.plugin.config.defaultType,...e.links].filter(Boolean).join('\n')
    const b = button(parent,'oc-event oc-'+kind+(e.allDay?' oc-allday':''),'',ev => {
      ev.stopPropagation()
      this.selectEvent(b)
    },tip)
    b.dataset.offset = e.offset
    b.dataset.date = d
    b.setAttribute('aria-pressed','false')
    applyTypeColor(b,this.plugin.typeColor(e.type))
    b.onblur = () => {
      for (const item of this.root.querySelectorAll('.oc-event[aria-pressed=true]')) item.setAttribute('aria-pressed','false')
    }
    b.ondblclick = ev => { ev.stopPropagation(); this.edit(e) }
    b.onkeydown = ev => {
      if (ev.isComposing || ev.metaKey || ev.ctrlKey || ev.altKey || ev.shiftKey || this.cancelDrag) return
      const remove = ev.key === 'Delete' || ev.key === 'Backspace'
      if (remove && b.getAttribute('aria-pressed') !== 'true') return
      if (!remove && ev.key !== 'Enter' && ev.key !== 'Escape') return
      ev.preventDefault()
      ev.stopPropagation()
      if (ev.repeat) return
      if (ev.key === 'Escape') b.blur()
      else if (remove) {
        this.plugin.commit(e,true).catch(err=>new Notice('删除日程失败。'+err.message))
      } else this.edit(e)
    }
    el(b,'span','oc-event-name',e.title)
    if (e.links.length) setIcon(el(b,'span','oc-linked'),'link-2')
    if (kind === 'agenda' || kind === 'block' || (kind === 'pill' && !e.allDay)) {
      el(b,'span','oc-time',kind === 'pill' ? (e.start===d ? e.from : '续') : timeText(e))
    }
    return b
  }
  renderMonth(main) {
    const labels = el(main,'div','oc-weekdays')
    weekdays.forEach((w,i)=>el(labels,'div',i >= 5 ? 'oc-weekend' : '','周'+w))
    const days = grid(this.day)
    const month = el(main,'div','oc-month')
    month.style.gridTemplateRows = 'repeat('+days.length/7+',minmax(84px,1fr))'
    for (const d of days) {
      const muted = d.slice(0,7) !== this.day.slice(0,7)
      const cell = el(month,'div','oc-cell'+dayClass(d,this.day,this.now)+(muted?' oc-muted':''))
      cell.dataset.date = d
      cell.onclick = () => {
        if (this.day === d) return
        // Keep cells in place so a second click can create an event.
        this.day = d
        month.querySelector('.oc-selected')?.classList.remove('oc-selected')
        cell.classList.add('oc-selected')
        const side = this.root.querySelector('.oc-side')
        const sideTop = side.scrollTop
        side.replaceChildren()
        this.renderSide(side)
        side.scrollTop = sideTop
        if (muted) this.change(d)
        else this.app.workspace.requestSaveLayout()
      }
      cell.ondblclick = () => this.edit(blank(d))
      const row = el(cell,'div','oc-day-top')
      button(row,'oc-icon oc-quick','',ev => { ev.stopPropagation(); this.edit(blank(d)) },d+' 新建日程','plus')
      button(row,'oc-num',date(d).getDate(),ev => { ev.stopPropagation(); this.change(d,'日') },'查看 '+d)
      const events = el(cell,'div','oc-items')
      this.eventRows(events,this.events(d),d,'pill')
    }
  }
  renderTime(main) {
    const first = this.mode === '日' ? this.day : weekStart(this.day)
    const days = Array.from({length:this.mode === '日'?1:7},(_,i) => shift(first,i))
    const blocks = new WeakMap()
    const holder = el(main,'div','oc-timeline')
    holder.style.setProperty('--oc-days',days.length)
    holder.style.setProperty('--oc-hour',HOUR+'px')
    const header = el(holder,'div','oc-time-row oc-time-head')
    header.classList.toggle('oc-week-head',days.length > 1)
    el(header,'div','oc-gutter','全天')
    this.scroll = holder
    const track = el(holder,'div','oc-time-row oc-track')
    const scale = el(track,'div','oc-scale')
    for (let i=1;i<24;i++) {
      const tick = el(scale,'div','',clock(i*60))
      tick.style.top = i*HOUR+'px'
    }
    for (const d of days) {
      const events = this.events(d)
      const head = el(header,'div','oc-col-head'+dayClass(d,this.day,this.now))
      button(head,'oc-date-btn',weekday(d)+' '+short(d),() => this.change(d,'日'))
      const full = el(head,'div','oc-full')
      this.eventRows(full,events.filter(x => x.allDay),d,'pill',blocks)
      full.ondblclick = () => this.edit({...blank(d),allDay:true,end:d})
      const col = el(track,'div','oc-col'+weekendClass(d))
      col.ondblclick = ev => {
        const minute = Math.max(0,Math.min(1410,Math.floor((ev.clientY-col.getBoundingClientRect().top)*2/HOUR)*30))
        this.edit(blank(d,minute))
      }
      const timed = eventGroups(events.filter(x => !x.allDay)).flat()
      for (const s of layout(timed,d)) {
        const b = this.eventButton(col,s.e,d,'block')
        blocks.set(b,s.e)
        if (s.e.start === d) el(b,'span','oc-edge oc-start').dataset.edge = 'start'
        if (s.e.end === d || (s.e.to === '00:00' && shift(d,1) === s.e.end)) {
          el(b,'span','oc-edge oc-end').dataset.edge = 'end'
        }
        const height = (s.bottom-s.start)*HOUR/60
        if (height < 26) b.classList.add('oc-compact')
        Object.assign(b.style,{
          top:s.start*HOUR/60+'px',height:height+'px',
          left:(s.lane*100/s.count)+'%',width:'calc('+100/s.count+'% - 2px)'
        })
      }
      if (d === this.now) this.line = el(col,'div','oc-line')
    }
    connectDrag(this,holder,days,blocks,async event => {
      try {
        await this.plugin.commit(event,false)
        if (this.plugin.views.has(this) && this.mode === '周' && days.includes(event.start) && weekStart(this.day) === first) this.change(event.start)
      } catch (err) { new Notice('调整日程失败。'+err.message) }
    })
    this.moveClock()
  }
  moveClock() {
    const now = new Date()
    if (this.line) this.line.style.top = (now.getHours()+now.getMinutes()/60)*HOUR+'px'
  }
}
module.exports = { CalendarView, TYPE }
