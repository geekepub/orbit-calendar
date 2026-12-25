const { Modal, Notice, Platform } = require('obsidian')
const { el, button } = require('./dom')
const { today } = require('./calendar')
const { exportPresets, eventsInRange, exportCalendar } = require('./ical')
const { downloadsFolder, chooseFolder } = require('./export-folder')

class ExportDialog extends Modal {
  constructor(plugin,mode='week') {
    super(plugin.app)
    this.plugin = plugin
    this.initialMode = mode
  }
  onOpen() {
    const plugin = this.plugin, presets = exportPresets(today())
    this.modalEl.classList.add('oc-modal')
    this.titleEl.textContent = '导出日程'
    const panel = el(this.contentEl,'div','oc-export-panel')
    const choices = el(panel,'div','oc-export-choices')
    choices.setAttribute('role','group')
    choices.setAttribute('aria-label','导出范围')
    let mode = this.initialMode
    for (const [key,label] of [['week','本周'],['month','本月'],['custom','自定义'],['all','所有日程']]) {
      const b = button(choices,'',label,()=>{ mode = key; refresh() })
      b.dataset.range = key
    }
    const dates = el(panel,'div','oc-export-dates')
    const field = (label,value) => {
      const wrap = el(dates,'label','',label)
      const input = el(wrap,'input')
      input.type = 'date'
      input.value = value
      input.oninput = refresh
      return input
    }
    const start = field('开始日期',presets.week.start)
    const end = field('结束日期',presets.week.end)
    const summary = el(panel,'div','oc-export-summary')
    summary.setAttribute('role','status')
    const desktop = Platform?.isDesktopApp
    el(panel,'div','oc-export-note','包含筛选隐藏的日程，跨天日程保留完整起止时间。'+
      (desktop ? '' : '文件保存到日程文件所在的文件夹。'))
    let folder
    if (desktop) {
      const win = panel.ownerDocument.defaultView
      folder = downloadsFolder(win) || ''
      const location = el(panel,'div','oc-export-location')
      const details = el(location,'div','oc-export-details')
      el(details,'strong','','保存位置')
      const path = el(details,'div','oc-export-path',folder || '未选择文件夹')
      path.setAttribute('role','status')
      const choose = button(location,'oc-export-choose','选择文件夹…',async ()=>{
        choose.disabled = save.disabled = true
        try {
          folder = await chooseFolder(win,folder)
          path.textContent = folder || '未选择文件夹'
          refresh()
        } catch (e) {
          refresh()
          error.textContent = '无法打开系统文件夹选择窗口。'+e.message
        } finally { choose.disabled = false }
      })
    }
    const error = el(panel,'div','oc-error')
    error.setAttribute('role','alert')
    const actions = el(panel,'div','oc-actions')
    const cancel = button(actions,'','取消',()=>this.close())
    const range = () => mode === 'custom' ? {start:start.value,end:end.value} : presets[mode]
    const save = button(actions,'mod-cta','导出 .ics',async ()=>{
      const selected = range()
      const controls = panel.querySelectorAll('button,input')
      controls.forEach(control=>control.disabled = true)
      try {
        const {path,count} = await exportCalendar(plugin,selected,folder)
        new Notice('已导出 '+count+' 条日程到 '+path)
        this.close()
      } catch (e) {
        controls.forEach(control=>control.disabled = false)
        error.textContent = e.message
        cancel.focus()
      }
    })
    function refresh() {
      for (const b of choices.children) b.setAttribute('aria-pressed',String(mode === b.dataset.range))
      dates.hidden = mode !== 'custom'
      error.textContent = ''
      summary.textContent = ''
      save.disabled = true
      try {
        const selected = range()
        const count = eventsInRange(plugin.events,selected).length
        const period = !selected ? '全部日期' : mode === 'custom' ? '含首尾两天' : selected.start+' 至 '+selected.end
        el(summary,'span','',period)
        el(summary,'strong','',count+' 条日程')
        if (plugin.warning) error.textContent = plugin.warning
        else if (!count) error.textContent = '所选范围内没有日程。'
        else if (desktop && !folder) error.textContent = '未找到系统下载目录，请选择保存位置。'
        else save.disabled = false
      } catch (e) { error.textContent = e.message }
    }
    refresh()
  }
  onClose() { this.contentEl.replaceChildren() }
}

module.exports = { ExportDialog }
