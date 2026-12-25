const { Modal, FuzzySuggestModal, Notice } = require('obsidian')
const { validate } = require('./calendar')

const { el, button } = require('./dom')
const { typePicker } = require('./types')
const { dateTimeFields } = require('./date-time')

class Picker extends FuzzySuggestModal {
  constructor(plugin, choose) {
    super(plugin.app)
    this.plugin = plugin
    this.choose = choose
    this.setPlaceholder('搜索笔记名称或路径…')
  }
  getItems() { return this.plugin.noteSuggestions() }
  getItemText(item) { return item.link }
  onChooseItem({path,link}) {
    // A visible suggestion may have changed since the previous keystroke.
    const file = this.app.vault.getAbstractFileByPath(path)
    if (path === this.plugin.filePath || file?.extension?.toLowerCase() !== 'md') {
      new Notice('笔记已移动或删除，请重新选择。')
      return
    }
    this.choose(link)
  }
}

class Editor extends Modal {
  constructor(plugin, event, done) {
    super(plugin.app)
    this.plugin = plugin
    this.filePath = plugin.filePath
    this.event = { ...event, links: [...event.links] }
    this.done = done
  }
  onOpen() {
    const e = this.event
    const editing = !!e.raw
    if (!e.type) e.type = this.plugin.config.defaultType
    const original = { ...e, links: [...e.links] }
    this.modalEl.classList.add('oc-modal')
    this.titleEl.textContent = editing ? '编辑日程' : '新建日程'
    const form = el(this.contentEl,'form','oc-form')
    const title = el(form,'input','oc-title')
    title.type = 'text'
    title.placeholder = '添加标题'
    title.setAttribute('aria-label',title.placeholder)
    title.value = e.title
    const fields = dateTimeFields(form,e,this)
    const { allDay, start, end, from, to } = fields
    this.fields = fields
    const details = el(form,'div','oc-details')
    const types = typePicker(details,this.plugin,e.type)
    const linked = el(details,'div','oc-row')
    el(linked,'span','oc-label','关联笔记')
    const list = el(linked,'div','oc-links')
    const renderLinks = () => {
      linked.classList.toggle('oc-has-links', e.links.length > 0)
      list.replaceChildren()
      for (const link of e.links) {
        const chip = el(list,'div','oc-link')
        const [target,alias] = link.split('|')
        button(chip,'oc-link-text',alias || target.split('/').pop(),async () => {
          if (!this.app.metadataCache.getFirstLinkpathDest(target.split('#')[0],this.plugin.filePath)) {
            new Notice('未找到笔记：'+target)
            return
          }
          if (await this.close()) await this.app.workspace.openLinkText(target,this.filePath,'tab')
        },'打开 '+link)
        button(chip,'oc-unlink','',() => { e.links = e.links.filter(x => x !== link); renderLinks() },'取消关联 '+link,'x')
      }
      button(list,'oc-pick',e.links.length ? '＋ 继续添加' : '选择笔记（可选）',() => {
        new Picker(this.plugin, path => {
          if (!e.links.includes(path)) e.links.push(path)
          renderLinks()
        }).open()
      })
    }
    renderLinks()
    const noteRow = el(details,'label','oc-row oc-note-row')
    el(noteRow,'span','oc-label','备注')
    const notes = el(noteRow,'textarea','oc-notes')
    notes.setAttribute('aria-label','备注')
    notes.placeholder = '添加备注（可选）'
    notes.rows = 3
    notes.value = e.notes
    const msg = el(form,'div','oc-error')
    msg.setAttribute('role','alert')
    this.saveAndClose = async () => {
      if (this.saving) return false
      if (!editing && !title.value.trim() && !notes.value.trim() && !e.links.length && !types.draftName) {
        super.close()
        return true
      }
      msg.replaceChildren()
      try {
        fields.finish()
        const newType = types.finish()
        Object.assign(e,{title:title.value.trim(), type:types.value, start:start.value,
          end:end.value, from:from.value, to:to.value, allDay:allDay.checked, notes:notes.value})
        validate(e)
        const unchanged = editing && ['title','type','start','end','allDay','notes'].every(k=>e[k] === original[k]) &&
          (e.allDay || (e.from === original.from && e.to === original.to)) &&
          JSON.stringify(e.links) === JSON.stringify(original.links)
        if (unchanged) {
          super.close()
          return true
        }
        if (this.plugin.filePath !== this.filePath) throw Error('日程文件路径已更改，请重新打开日程后再试。')
        this.saving = true
        form.inert = true
        await this.plugin.commit(e,false,newType)
      } catch (err) {
        form.inert = false
        this.saving = false
        msg.textContent = err.message+' '
        button(msg,'oc-discard','放弃更改',()=>super.close())
        if (!title.value.trim()) title.focus()
        return false
      }
      super.close()
      this.done?.(e)
      return true
    }
    form.onsubmit = ev => { ev.preventDefault(); this.close() }
    title.onkeydown = ev => {
      if (ev.key === 'Enter' && !ev.isComposing) {
        ev.preventDefault()
        this.close()
      }
    }
    title.focus()
  }
  // Obsidian routes backdrop clicks, the close icon and Escape through close().
  // Wait for the write before letting Modal tear down the user's draft.
  close() { return this.saveAndClose?.() }
  onClose() {
    this.saveAndClose = null
    this.fields?.dispose()
    this.contentEl.replaceChildren()
  }
}
module.exports = { Editor }
