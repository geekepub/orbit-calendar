const { PluginSettingTab, FuzzySuggestModal, TFolder, Notice, setIcon } = require('obsidian')
const { calendarPath, displayPath, fileNameFor, locationPlan, applyLocation } = require('./storage')
const { el, button } = require('./dom')

const modes = ['日','周','月']
const rootLabel = '/'

class FolderPicker extends FuzzySuggestModal {
  constructor(app,choose) {
    super(app)
    this.choose = choose
    this.setPlaceholder('搜索库内文件夹…')
  }
  getItems() {
    // Each open gets a new picker. Filter and sort only once per search.
    if (!this.folderPaths) {
      const {vault} = this.app
      // getAllFolders was introduced in Obsidian 1.6.6.
      const folders = vault.getAllFolders?.(false) ??
        vault.getAllLoadedFiles().filter(f=>f instanceof TFolder)
      const paths = folders.map(f=>f.path).filter(path=>path && path !== '/')
      const collator = new Intl.Collator('zh-CN')
      this.folderPaths = ['',...paths.sort(collator.compare)]
    }
    return this.folderPaths
  }
  getItemText(path) { return path || rootLabel }
  onChooseItem(path) { this.choose(path) }
}

class CalendarSettings extends PluginSettingTab {
  constructor(plugin) {
    super(plugin.app,plugin)
    this.plugin = plugin
  }
  display() {
    const {plugin,containerEl} = this
    containerEl.replaceChildren()
    const panel = el(containerEl,'div','oc-settings')
    el(panel,'h3','','日程文件')
    const file = el(panel,'div','oc-storage')
    const top = el(file,'div','oc-storage-top')
    setIcon(el(top,'span','oc-storage-icon'),'file-text')
    const info = el(top,'div','oc-storage-info')
    const {folder,fileName} = plugin.config
    el(info,'strong','',fileName)
    el(info,'div','oc-storage-path',folder || rootLabel).title = displayPath(plugin.filePath)
    if (!plugin.warning) el(top,'span','oc-event-count',plugin.events.length+' 条日程')
    const actions = el(file,'div','oc-storage-actions oc-file-options')
    const preview = el(file,'div','oc-storage-preview')
    const clear = () => preview.replaceChildren()
    const showPlan = path => {
      clear()
      if (path === plugin.filePath) return
      const dest = el(preview,'div','oc-storage-dest')
      setIcon(el(dest,'span'),'corner-down-right')
      el(dest,'span','',displayPath(path))
      const status = el(preview,'div','oc-storage-status')
      status.setAttribute('role','status')
      const controls = el(preview,'div','oc-storage-actions')
      button(controls,'','取消',clear)
      const error = e => { status.textContent = e.message; status.classList.add('oc-storage-error') }
      let plan,label
      try {
        plan = locationPlan(plugin,path)
        if (plan.action === 'move') {
          status.textContent = '现有日程将随文件一起移动。'
          label = '移动文件'
        } else {
          status.textContent = '首次保存日程或打开文件时，将在此位置创建 '+plan.fileName+'。'
          label = '保存位置'
        }
      } catch (e) { error(e); return }
      button(controls,'mod-cta oc-storage-apply',label,()=>apply(plan,error))
    }
    const apply = async (plan,error) => {
      panel.inert = true
      try {
        await applyLocation(plugin,plan)
        this.display()
        new Notice('日程文件已更新为 '+displayPath(plugin.filePath))
      } catch (e) { error(e) }
      finally { panel.inert = false }
    }
    const rename = () => {
      clear()
      const form = el(preview,'form','oc-rename-file')
      const field = el(form,'input')
      field.type = 'text'
      field.value = fileName.slice(0,-3)
      field.setAttribute('aria-label','日程文件名')
      el(form,'span','oc-extension','.md')
      button(form,'','取消',clear)
      el(form,'button','mod-cta','保存').type = 'submit'
      const msg = el(preview,'div','oc-storage-status')
      msg.setAttribute('role','status')
      msg.textContent = '仅修改文件名，保留原有日程。'
      const error = e => { msg.textContent = e.message; msg.classList.add('oc-storage-error') }
      form.onsubmit = ev => {
        ev.preventDefault()
        try {
          const path = calendarPath(folder,fileNameFor(field.value))
          if (path === plugin.filePath) return clear()
          apply(locationPlan(plugin,path),error)
        } catch (e) { error(e) }
      }
      field.onkeydown = ev => {
        if (ev.key === 'Escape' && !ev.isComposing) { ev.stopPropagation(); clear() }
      }
      field.focus()
      field.select()
    }
    button(actions,'oc-file-rename','重命名',rename)
    if (folder) button(actions,'oc-storage-root','移回 '+rootLabel,()=>showPlan(calendarPath('',fileName)))
    button(actions,'oc-storage-choose','选择文件夹…',()=>new FolderPicker(plugin.app,dir=>showPlan(calendarPath(dir,fileName))).open())
    const hint = el(panel,'div','oc-settings-hint','所有日程保存在同一个 Markdown 文件中。')
    if (plugin.warning) {
      hint.textContent = plugin.warning
      hint.classList.add('oc-storage-error')
    }
    el(panel,'h3','','日历视图')
    const row = el(panel,'div','oc-storage oc-view-setting')
    const text = el(row,'div','oc-storage-info')
    el(text,'strong','','默认视图')
    el(text,'div','oc-storage-path','新打开的日历标签页使用此视图。')
    const select = el(row,'select','dropdown oc-initial-view')
    select.setAttribute('aria-label','默认视图')
    for (const mode of modes) el(select,'option','',mode+'视图').value = mode
    select.value = plugin.config.initialView
    select.onchange = async () => {
      panel.inert = true
      try { await plugin.setPreferences({initialView:select.value}) }
      catch (e) { select.value = plugin.config.initialView; new Notice('保存默认视图失败。'+e.message) }
      finally { panel.inert = false }
    }
  }
}

module.exports = { CalendarSettings, modes }
