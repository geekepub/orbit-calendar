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
  getItems() { return this.app.vault.getMarkdownFiles().filter(f => f.path !== this.plugin.filePath) }
  getItemText(f) { return f.path.slice(0,-3) }
  onChooseItem(f) { this.choose(this.getItemText(f)) }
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
    typePicker(details,this.plugin,e)
    const linked = el(details,'div','oc-row')
    el(linked,'span','oc-label','关联笔记')
    const list = el(linked,'div','oc-links')
    const renderLinks = () => {
      list.replaceChildren()
      for (const link of e.links) {
        const chip = el(list,'div','oc-link')
        const [target,alias] = link.split('|')
        button(chip,'oc-link-text',alias || target.split('/').pop(),async () => {
          if (!this.app.metadataCache.getFirstLinkpathDest(target.split('#')[0],this.plugin.filePath)) {
            new Notice('未找到笔记：'+target)
            return
          }
          await this.app.workspace.openLinkText(target,this.plugin.filePath,'tab')
          const unchanged = editing && e.type === original.type && title.value === original.title &&
            notes.value === original.notes && start.value === original.start && end.value === original.end &&
            from.value === original.from && to.value === original.to && allDay.checked === original.allDay &&
            JSON.stringify(e.links) === JSON.stringify(original.links)
          if (unchanged) this.close()
          else new Notice('笔记已在新标签页打开，请先保存或取消当前编辑')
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
    const actions = el(form,'div','oc-actions')
    let pending = false
    const save = async remove => {
      if (pending) return
      pending = true
      try {
        if (!remove) {
          fields.finish()
          Object.assign(e,{title:title.value.trim(), start:start.value,
            end:end.value, from:from.value, to:to.value, allDay:allDay.checked, notes:notes.value})
          validate(e)
        }
        if (this.plugin.filePath !== this.filePath) throw Error('日程文件路径已更改，请重新打开日程后再试。')
        await this.plugin.commit(e,remove)
        this.close()
        if (!remove) this.done?.(e)
      } catch (err) { msg.textContent = err.message }
      finally { pending = false }
    }
    if (editing) {
      const del = button(actions,'oc-delete','删除',() => {
        del.hidden = true
        confirm.hidden = false
        msg.textContent = '确定删除这条日程？关联的笔记会保留。'
      })
      const confirm = button(actions,'mod-warning','确认删除',() => save(true))
      confirm.hidden = true
    }
    el(actions,'div','oc-spacer')
    button(actions,'','取消',() => this.close())
    const submit = el(actions,'button','mod-cta','保存')
    submit.type = 'submit'
    form.onsubmit = ev => { ev.preventDefault(); save(false) }
    title.focus()
  }
  onClose() { this.fields?.dispose(); this.contentEl.replaceChildren() }
}
module.exports = { Editor }
