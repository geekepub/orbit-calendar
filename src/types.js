const { Notice, setIcon } = require('obsidian')
const { el, button } = require('./dom')
const { validType } = require('./calendar')

const palette = [
  ['蓝色','#2684f5'], ['粉红色','#f34c91'], ['紫色','#9464ed'], ['橙色','#f28b25'],
  ['绿色','#22b574'], ['青色','#00a6b5'], ['红色','#ed5252'], ['灰色','#8491a6']
]
const presets = ['工作','会议','专注','沟通','出差'].map((name,i) => ({name,color:palette[i][1]}))

function readTypes(data) {
  const list = []
  if (Array.isArray(data?.types)) {
    for (const t of data.types) {
      if (t && validType(t.name) && /^#[\da-f]{6}$/i.test(t.color) && !list.some(x=>x.name === t.name)) {
        list.push({name:t.name,color:t.color})
      }
    }
  }
  if (!list.length) list.push(...presets.map(t=>({...t})))
  return {types:list,defaultType:list.find(t => t.name === data?.defaultType)?.name || list[0].name}
}

function typePicker(details,plugin,event) {
  const row = el(details,'div','oc-row oc-type-row')
  el(row,'span','oc-label','类型')
  const choices = el(row,'div','oc-types')
  choices.setAttribute('role','group')
  choices.setAttribute('aria-label','日程类型')
  for (const {name,color} of plugin.typeList()) {
    const option = button(choices,'oc-type-choice',name,() => {
      event.type = name
      for (const b of choices.children) b.setAttribute('aria-pressed',String(b === option))
    })
    option.style.setProperty('--oc-type',color)
    option.setAttribute('aria-pressed',String(name === event.type))
    if (name === plugin.config.defaultType) option.title = name+'（默认）'
  }
}

function editTypeName(view,section,type,row) {
  const {plugin,types} = view
  if (section.querySelector('.oc-type-input')) return
  const color = type?.color || palette.find(([,c])=>!types.some(x=>x.color === c))?.[1] || palette[types.length % palette.length][1]
  const line = el(section,'div','oc-type-edit')
  if (row) {
    row.hidden = true
    row.after(line)
  }
  line.style.setProperty('--oc-type',color)
  const mark = el(line,'span','oc-filter-mark')
  setIcon(mark,'check')
  const field = el(line,'input','oc-type-input')
  field.type = 'text'
  field.maxLength = 32
  field.setAttribute('aria-label',type ? '重命名类型' : '新类型名称')
  let name = '未命名'
  for (let i = 2; types.some(t=>t.name === name); i++) name = '未命名 '+i
  field.value = type?.name || name
  field.focus()
  field.select()
  const cancel = () => {
    field.onblur = null
    line.remove()
    if (row) row.hidden = false
  }
  const finish = async blur => {
    if (!line.isConnected || field.readOnly) return
    const value = field.value.trim()
    if (value === type?.name || (blur && !value)) return cancel()
    const error = !validType(value) ? '请输入有效的类型名称' :
      types.some(t=>t.name === value) ? '类型名称已存在' : ''
    if (error) {
      new Notice(error)
      if (blur) cancel()
      else field.select()
      return
    }
    field.readOnly = true
    const item = {name:value,color}
    const next = type ? types.map(t=>t === type ? item : t) : [...types,item]
    const current = plugin.config.defaultType
    try {
      await plugin.setPreferences({types:next,defaultType:current === type?.name ? value : current},
        type && {from:type.name,to:value,rename:true})
    } catch (e) { cancel(); new Notice('保存类型失败。'+e.message) }
  }
  field.onkeydown = ev => {
    if (ev.isComposing || ev.keyCode === 229) return
    if (ev.key !== 'Enter' && ev.key !== 'Escape') return
    ev.preventDefault()
    ev.stopPropagation()
    if (ev.key === 'Escape') cancel()
    else finish(false)
  }
  field.onblur = () => finish(true)
}

function typeMenu(view,row,type,ev) {
  const {plugin,types,root} = view
  const {name,color} = type
  const current = plugin.config.defaultType
  const doc = row.ownerDocument
  view.closeTypeMenu?.()
  const menu = el(root.querySelector('.oc-app'),'div','oc-type-menu')
  menu.setAttribute('role','dialog')
  menu.setAttribute('aria-label','管理类型 '+name)
  menu.setAttribute('popover','manual')
  const rect = row.getBoundingClientRect()
  const x = ev?.clientX || rect.right - 10, y = ev?.clientY || rect.bottom
  const position = () => {
    const {innerWidth,innerHeight} = doc.defaultView
    menu.style.left = Math.max(6,Math.min(x,innerWidth-menu.offsetWidth-6))+'px'
    menu.style.top = Math.max(6,y+menu.offsetHeight+6 > innerHeight ? y-menu.offsetHeight : y)+'px'
  }
  // On macOS contextmenu fires before pointerup. Dismiss on a new press,
  // not on the release that finishes opening the menu.
  const outside = e => { if (!menu.contains(e.target)) close() }
  const close = () => {
    doc.removeEventListener('pointerdown',outside,true)
    doc.removeEventListener('keydown',escape,true)
    doc.removeEventListener('focusin',outside,true)
    menu.remove()
    view.closeTypeMenu = null
  }
  const escape = e => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
      row.querySelector('.oc-type-more').focus()
    }
  }
  const apply = async (next,defaultType = current,change) => {
    close()
    try { await plugin.setPreferences({types:next,defaultType},change) }
    catch (err) { new Notice('保存类型失败。'+err.message) }
  }
  const swatches = el(menu,'div','oc-swatches')
  const recolor = value => apply(types.map(t=>t === type ? {...t,color:value} : t))
  for (const [label,hex] of palette) {
    const swatch = button(swatches,'oc-swatch','',()=>recolor(hex),name+' · '+label)
    swatch.style.setProperty('--oc-type',hex)
    swatch.setAttribute('aria-pressed',String(color.toLowerCase() === hex))
    if (color.toLowerCase() === hex) setIcon(swatch,'check')
  }
  const custom = el(swatches,'input','oc-custom-color')
  custom.type = 'color'
  custom.value = color
  custom.title = name+' · 自定义颜色'
  custom.setAttribute('aria-label',custom.title)
  custom.onchange = () => recolor(custom.value)
  const action = (label,icon,fn) => {
    const item = button(menu,'oc-type-action','',fn)
    setIcon(el(item,'span'),icon)
    el(item,'span','',label)
    return item
  }
  action('重命名','pencil',()=>{
    close()
    editTypeName(view,row.parentElement,type,row)
  })
  action(current === name ? '已设为默认' : '设为默认','star',()=>apply(types,name)).disabled = current === name
  const remove = action('删除类型…','trash-2',()=>{
    menu.replaceChildren()
    const others = types.filter(t=>t !== type)
    const count = plugin.events.filter(e=>(e.type || current) === name).length
    el(menu,'strong','oc-remove-title','删除「'+name+'」？')
    if (count || current === name) {
      const label = count ? count+' 条日程将移至' : '新的默认类型'
      el(menu,'div','oc-remove-info',label)
      const select = el(menu,'select','dropdown oc-transfer')
      select.setAttribute('aria-label',label)
      for (const t of others) el(select,'option','',t.name).value = t.name
      select.value = current === name ? others[0].name : current
      if (current === name && count) el(menu,'div','oc-remove-info','所选类型也将成为默认类型。')
    }
    const actions = el(menu,'div','oc-remove-actions')
    const cancel = button(actions,'','取消',close)
    button(actions,'oc-confirm-remove','删除类型',()=>{
      const to = menu.querySelector('select')?.value || current
      apply(others,current === name ? to : current,{from:name,to})
    })
    position()
    cancel.focus()
  })
  remove.classList.add('oc-danger')
  remove.disabled = types.length === 1
  if (remove.disabled) remove.title = '至少保留一个类型'
  menu.showPopover?.()
  position()
  view.closeTypeMenu = close
  doc.addEventListener('pointerdown',outside,true)
  doc.addEventListener('keydown',escape,true)
  doc.addEventListener('focusin',outside,true)
  swatches.querySelector('button[aria-pressed=true],input')?.focus({preventScroll:true})
}

module.exports = { readTypes, typePicker, editTypeName, typeMenu }
