const { Plugin, Notice, Platform } = require('obsidian')
const { FILE, HEADER, update, reassignType, blank, today } = require('./calendar')
const { readTypes } = require('./types')
const { CalendarSettings, modes } = require('./settings')
const { calendarPath, checkFolder, inspectCalendar } = require('./storage')
const { exportCalendar, carryUids } = require('./ical')
const { ExportDialog } = require('./export-dialog')
const { EventHistory } = require('./history')
const { Editor } = require('./editor')
const { CalendarView, TYPE } = require('./view')

module.exports = class OrbitCalendar extends Plugin {
  async onload() {
    this.views = new Set()
    this.noteIndex = null
    this.events = []
    this.generation = 0
    this.activeWrites = 0
    this.history = new EventHistory()
    const data = await this.loadData()
    this.config = {
      ...readTypes(data),
      icalIds:data?.icalIds || {},
      folder:typeof data?.folder === 'string' && data.folder !== '/' ? data.folder : '',
      fileName:typeof data?.fileName === 'string' && /^[^./\\][^/\\]*\.md$/.test(data.fileName) ? data.fileName : FILE,
      initialView:modes.includes(data?.initialView) ? data.initialView : '月'
    }
    this.addSettingTab(new CalendarSettings(this))
    this.registerView(TYPE,leaf => new CalendarView(leaf,this))
    this.addRibbonIcon('calendar-days','打开 Orbit Calendar',() => this.show())
    this.addCommand({id:'open', name:'打开日历',callback:() => this.show()})
    this.addCommand({id:'new', name:'新建日程',callback:() => {
      const view = this.app.workspace.getActiveViewOfType(CalendarView)
      if (view) view.edit(blank(view.day))
      else new Editor(this,blank(today())).open()
    }})
    this.addCommand({id:'file', name:'打开日程文件',callback:() => this.openFile()})
    this.addCommand({id:'export-ics-range',name:'按日期导出日程为 iCalendar (.ics)',callback:()=>this.openExport()})
    this.addCommand({id:'export-ics',name:'导出全部日程为 iCalendar (.ics)',callback:async () => {
      if (Platform?.isDesktopApp) return this.openExport('all')
      try {
        const {path,count} = await exportCalendar(this)
        new Notice('已导出 '+count+' 条日程到 '+path)
      } catch (e) { new Notice('导出失败。'+e.message) }
    }})
    // Also provide a way in when the vault hides the ribbon.
    this.addStatusBarItem().createEl('a',{text:'日历',cls:'oc-status'}).onclick = () => this.show()
    this.app.workspace.onLayoutReady(() => {
      for (const type of ['create','modify','rename','delete']) {
        this.registerEvent(this.app.vault.on(type,(file,oldPath) => {
          // A folder rename also changes all the note paths below it.
          if (type !== 'modify') this.noteIndex = null
          if (this.moving) return
          const path = this.filePath
          if (file.path === path || oldPath === path || path.startsWith(file.path+'/') ||
              (oldPath && path.startsWith(oldPath+'/'))) this.refresh()
        }))
      }
      this.refresh()
    })
  }
  noteSuggestions() {
    const calendar = this.filePath
    if (this.noteIndex?.calendar !== calendar) {
      const items = []
      for (const file of this.app.vault.getMarkdownFiles()) {
        if (file.path !== calendar) items.push({path:file.path,link:file.path.slice(0,-3)})
      }
      this.noteIndex = {calendar,items}
    }
    return this.noteIndex.items
  }
  typeList() {
    // Names entered directly in Markdown remain selectable and can be recolored.
    const list = [...this.config.types]
    const names = new Set(list.map(t=>t.name))
    for (const {type} of this.events) {
      if (!type || names.has(type)) continue
      names.add(type)
      list.push({name:type,color:this.typeColor(type)})
    }
    return list
  }
  typeColor(type) {
    const {types,defaultType} = this.config
    return types.find(t=>t.name === (type || defaultType))?.color || '#8491a6'
  }
  async setPreferences(patch,change) {
    if (change && this.history.restoring) throw Error('正在恢复日程，请稍后再试。')
    const next = {...this.config,...patch}
    if (this.savingSettings) throw Error('正在保存设置，请稍后再试')
    this.savingSettings = true
    try {
      const file = change && this.events.some(e=>e.type === change.from) && await this.file(false)
      await this.saveData(next)
      try {
        if (file) await this.app.vault.process(file,source=>reassignType(source,change.from,change.to))
      } catch (error) {
        await this.saveData(this.config)
        throw error
      }
      this.config = next
      if (!patch.types) return
      for (const view of this.views) {
        if (change && view.hiddenTypes.delete(change.from) && change.rename) view.hiddenTypes.add(change.to)
        for (const name of view.hiddenTypes) {
          if (!next.types.some(t=>t.name === name)) view.hiddenTypes.delete(name)
        }
      }
      if (change) {
        this.history.clear()
        this.app.workspace.requestSaveLayout()
        await this.refresh()
      } else {
        for (const view of this.views) view.render()
      }
    } finally { this.savingSettings = false }
  }
  async show() {
    const ws = this.app.workspace
    let leaf = ws.getLeavesOfType(TYPE)[0]
    if (!leaf) {
      leaf = ws.getLeaf('tab')
      await leaf.setViewState({type:TYPE,active:true})
    }
    await ws.revealLeaf(leaf)
  }
  get filePath() { return calendarPath(this.config.folder,this.config.fileName) }
  async file(create) {
    const vault = this.app.vault
    if (this.moving) throw Error('正在移动日程文件，请稍后再试。')
    checkFolder(vault,this.config.folder)
    const file = vault.getAbstractFileByPath(this.filePath)
    if (file && file.extension !== 'md') throw Error(this.filePath+' 路径被文件夹占用')
    if (!file && create) return vault.create(this.filePath,HEADER)
    return file
  }
  openExport(mode) { new ExportDialog(this,mode).open() }
  async openFile() {
    this.activeWrites++
    try {
      const file = await this.file(true)
      await this.app.workspace.getLeaf('tab').openFile(file)
    }
    catch (e) { new Notice(e.message) }
    finally { this.activeWrites-- }
  }
  async refresh() {
    const revision = ++this.generation
    try {
      const file = await this.file(false)
      const source = file ? await this.app.vault.read(file) : ''
      if (revision !== this.generation) return
      const {events,problem} = inspectCalendar(source)
      this.events = events
      this.warning = problem ? this.filePath+' '+problem : ''
    } catch (e) {
      if (revision !== this.generation) return
      this.events = []
      this.warning = '读取日程失败。'+e.message
    }
    for (const view of this.views) view.render()
  }
  async commit(event,remove,newType) {
    if (this.history.restoring) throw Error('正在恢复日程，请稍后再试。')
    this.activeWrites++
    try {
      const file = await this.file(!event.raw && !remove)
      if (!file) throw Error('未找到 '+this.filePath+'，请检查文件是否被移动或删除')
      const preferences = {}
      if (newType) preferences.types = [...this.typeList(),newType]
      const oldIds = this.config.icalIds
      let icalIds, before, after
      await this.app.vault.process(file,source => {
        if (!event.raw) {
          const {problem} = inspectCalendar(source)
          if (problem) throw Error(this.filePath+' '+problem+'请先检查日程文件。')
        }
        before = source
        after = update(source,event,remove)
        if (event.raw) icalIds = carryUids(before,after,oldIds,remove ? event.offset : undefined)
        return after
      })
      if (icalIds && JSON.stringify(icalIds) !== JSON.stringify(this.config.icalIds)) preferences.icalIds = icalIds
      if (Object.keys(preferences).length) {
        try { await this.setPreferences(preferences) }
        catch (e) { new Notice('日程已保存，但未能保存'+(newType ? '类型设置' : '导出标识')+'。'+e.message) }
      }
      this.history.record(this.filePath,before,after,oldIds,this.config.icalIds)
      await this.refresh()
      // A pasted event can be identical to the original. Only the appended
      // record starts beyond the previous contents, even with CRLF separators.
      if (!event.raw) return this.events.find(e=>e.offset >= before.length)
    } finally { this.activeWrites-- }
  }
}
