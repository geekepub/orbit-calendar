const { Modal } = require('obsidian')
const { el, button } = require('./dom')

// Keep the original preset order for defaults and the sidebar menu.
const palette = [
  ['蓝色','#2684f5'], ['粉红色','#f34c91'], ['紫色','#9464ed'], ['橙色','#f28b25'],
  ['绿色','#22b574'], ['青色','#00a6b5'], ['红色','#ed5252'], ['灰色','#8491a6']
]
const [blue,pink,purple,orange,green,cyan,red,gray] = palette
const swatches = [
  red, orange, ['金黄','#e8b11b'], green, cyan, blue, purple, pink, gray,
  ['酒红','#b93454'], ['棕色','#ac6640'], ['橄榄绿','#849730'], ['松绿','#17815f'],
  ['湖蓝','#137d99'], ['靛蓝','#4458c5'], ['深紫','#7637b4'], ['莓果色','#b32f87'], ['石墨灰','#505c71']
]

function nextColor(types) {
  const used = new Set(types.map(t=>t.color.toLowerCase()))
  const unused = ([,hex])=>!used.has(hex)
  return (palette.find(unused) || swatches.find(unused) || swatches[types.length % swatches.length])[1]
}

// Store the original hex until a slider moves, so opening the controls is lossless.
function toHsl(hex) {
  const [r,g,b] = hex.slice(1).match(/../g).map(v=>parseInt(v,16)/255)
  const max = Math.max(r,g,b), min = Math.min(r,g,b), delta = max-min
  const l = (max+min)/2
  if (!delta) return [0,0,l*100]
  const sector = max === r ? (g-b)/delta : max === g ? (b-r)/delta+2 : (r-g)/delta+4
  return [(sector+6)%6*60,delta/(1-Math.abs(2*l-1))*100,l*100]
}

function toHex(h,s,l) {
  const lightness = l/100
  const amplitude = s/100*Math.min(lightness,1-lightness)
  return '#'+[0,8,4].map(offset=>{
    const k = (offset+h/30)%12
    const value = lightness-amplitude*Math.max(-1,Math.min(k-3,9-k,1))
    return Math.round(value*255).toString(16).padStart(2,'0')
  }).join('')
}

function colorPicker(entry,app,initial) {
  const grid = el(entry,'div','oc-color-grid')
  grid.setAttribute('role','radiogroup')
  grid.setAttribute('aria-label','新类型颜色')
  const radios = swatches.map(([name,hex])=>{
    const label = el(grid,'label','oc-color-option')
    label.title = name
    label.style.setProperty('--oc-swatch',hex)
    const radio = el(label,'input')
    radio.type = 'radio'
    radio.name = 'oc-type-color'
    radio.value = hex
    radio.setAttribute('aria-label',name)
    radio.onchange = () => choose(hex)
    el(label,'span','oc-color-dot')
    return radio
  })
  const more = button(entry,'oc-more-colors','自定义颜色',()=>{
    new ColorModal(app,value,choose).open()
  })
  more.setAttribute('aria-haspopup','dialog')
  let value
  function choose(hex) {
    value = hex
    entry.style.setProperty('--oc-preview',hex)
    for (const radio of radios) radio.checked = radio.value === hex
    more.classList.toggle('oc-has-custom',!radios.some(r=>r.checked))
  }
  choose(initial)
  return {get value() { return value }}
}

function colorMatrix(parent,onPick) {
  const grid = el(parent,'div','oc-color-matrix')
  grid.setAttribute('role','group')
  grid.setAttribute('aria-label','颜色网格')
  const cells = []
  function add(hex,name) {
    const cell = button(grid,'oc-color-cell','',()=>onPick(hex),name)
    cell.style.setProperty('--oc-cell',hex)
    cell.value = hex
    cell.tabIndex = -1
    cells.push(cell)
  }
  for (let i=0;i<12;i++) add(toHex(0,0,100-i*100/11),'灰阶 '+(i+1))
  const names = ['红','橙','黄','黄绿','绿','翠绿','青','蓝','靛','紫','品红','玫红']
  for (const light of [90,80,70,60,50,40,30,20]) {
    names.forEach((name,i)=>add(toHex(i*30,80,light),name+'色 · 明度 '+light+'%'))
  }
  grid.onkeydown = ev => {
    const step = {ArrowLeft:-1,ArrowRight:1,ArrowUp:-12,ArrowDown:12}[ev.key]
    if (!step) return
    ev.preventDefault()
    const next = cells[cells.indexOf(ev.target)+step]
    if (next) { next.click(); next.focus() }
  }
  return hex=>{
    const current = cells.find(cell=>cell.value === hex)
    for (const cell of cells) {
      cell.tabIndex = cell === (current || cells[0]) ? 0 : -1
      cell.setAttribute('aria-pressed',String(cell === current))
    }
  }
}

function colorSpectrum(parent,onPick) {
  const spectrum = el(parent,'div','oc-spectrum')
  spectrum.tabIndex = 0
  spectrum.setAttribute('role','group')
  spectrum.setAttribute('aria-label','色谱，左右调整色相，上下调整明度')
  let hue,light
  function pick(ev) {
    const rect = spectrum.getBoundingClientRect()
    const unit = n=>Math.max(0,Math.min(1,n))
    onPick(Math.round(unit((ev.clientX-rect.left)/rect.width)*360),
      Math.round(unit((rect.bottom-ev.clientY)/rect.height)*100))
  }
  spectrum.onpointerdown = ev=>{
    if (ev.button !== 0 || !ev.isPrimary) return
    spectrum.setPointerCapture(ev.pointerId)
    pick(ev)
  }
  spectrum.onpointermove = ev=>{
    if (spectrum.hasPointerCapture(ev.pointerId)) pick(ev)
  }
  spectrum.onkeydown = ev=>{
    const delta = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1]}[ev.key]
    if (!delta) return
    ev.preventDefault()
    onPick(hue+delta[0],light+delta[1])
  }
  return (h,l)=>{
    hue = h
    light = l
    spectrum.style.setProperty('--oc-x',h/360*100+'%')
    spectrum.style.setProperty('--oc-y',100-l+'%')
  }
}

class ColorModal extends Modal {
  constructor(app,initial,apply) {
    super(app)
    this.initial = initial
    this.apply = apply
  }
  onOpen() {
    this.modalEl.classList.add('oc-modal','oc-color-modal')
    this.titleEl.textContent = '自定义颜色'
    const root = this.contentEl
    const modes = el(root,'div','oc-color-modes')
    const panels = ['网格','色谱','滑块'].map(name=>{
      const panel = el(root,'div','oc-color-panel')
      const tab = button(modes,'',name,()=>show(panel))
      return {tab,panel}
    })
    function show(active) {
      for (const {panel,tab} of panels) {
        panel.hidden = panel !== active
        tab.setAttribute('aria-pressed',String(panel === active))
      }
    }
    let value
    const mark = colorMatrix(panels[0].panel,choose)
    const move = colorSpectrum(panels[1].panel,(h,l)=>{
      hue.value = h
      light.value = l
      update()
    })
    function slider(parent,name,cls,max=100) {
      const label = el(parent,'label','oc-color-range '+cls,name)
      const range = el(label,'input')
      range.type = 'range'
      range.max = max
      range.setAttribute('aria-label',name)
      range.oninput = () => update()
      return range
    }
    const spectrumSat = slider(panels[1].panel,'饱和度','oc-saturation')
    spectrumSat.oninput = ()=>{ sat.value = spectrumSat.value; update() }
    const sliders = panels[2].panel
    const hue = slider(sliders,'色相','oc-hue',360)
    const sat = slider(sliders,'饱和度','oc-saturation')
    const light = slider(sliders,'明度','oc-lightness')
    const actions = el(root,'div','oc-actions')
    const reset = button(actions,'oc-color-reset','原色',()=>choose(this.initial),'还原初始颜色')
    reset.style.setProperty('--oc-original',this.initial)
    el(actions,'div','oc-spacer')
    button(actions,'','取消',()=>this.close())
    button(actions,'mod-cta','完成',()=>{ this.apply(value); this.close() })
    function update(exact) {
      const [h,s,l] = [hue,sat,light].map(input=>input.valueAsNumber)
      value = exact || toHex(h,s,l)
      root.style.setProperty('--oc-preview',value)
      root.style.setProperty('--oc-hue',h)
      root.style.setProperty('--oc-sat',s+'%')
      root.style.setProperty('--oc-light',l+'%')
      spectrumSat.value = s
      move(h,l)
      mark(value)
    }
    function choose(hex) {
      const [h,s,l] = toHsl(hex)
      hue.value = Math.round(h)
      sat.value = Math.round(s)
      light.value = Math.round(l)
      update(hex)
    }
    choose(this.initial)
    show(panels[0].panel)
  }
  onClose() { this.contentEl.replaceChildren() }
}

module.exports = { palette, nextColor, colorPicker }
