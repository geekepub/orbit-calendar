// Shared by the vault's calendar views. Keep exact Markdown (including CRLF,
// duplicate events and legacy records) and the matching iCalendar identities.
class EventHistory {
  constructor() { this.clear() }
  clear() {
    this.path = null
    this.states = []
    this.index = -1
  }
  record(path,before,after,oldIds,newIds) {
    if (before === after) return
    const current = this.states[this.index]
    if (!current || this.path !== path || current.source !== before || current.ids !== oldIds) {
      this.path = path
      this.states = [{source:before,ids:oldIds}]
      this.index = 0
    }
    this.states.length = this.index+1
    this.states.push({source:after,ids:newIds})
    if (this.states.length > 31) this.states.shift()
    this.index = this.states.length-1
  }
  async restore(plugin,redo) {
    if (plugin.activeWrites || plugin.savingSettings || plugin.moving) throw Error('正在保存，请稍后再试。')
    const index = this.index+(redo ? 1 : -1)
    const target = this.states[index]
    if (!target) return false
    const current = this.states[this.index]
    const changed = () => {
      this.clear()
      throw Error('日程文件已在其他位置修改，已停止恢复。')
    }
    if (plugin.filePath !== this.path || plugin.config.icalIds !== current.ids) changed()
    this.restoring = true
    plugin.activeWrites++
    try {
      const file = await plugin.file(false)
      if (!file) changed()
      const replace = (from,to) => plugin.app.vault.process(file,source=>{
        if (source !== from.source) changed()
        return to.source
      })
      await replace(current,target)
      if (target.ids !== current.ids) {
        try { await plugin.setPreferences({icalIds:target.ids}) }
        catch (err) {
          await replace(target,current)
          throw err
        }
      }
      this.index = index
      return true
    } finally {
      this.restoring = false
      plugin.activeWrites--
      await plugin.refresh()
    }
  }
}

module.exports = { EventHistory }
