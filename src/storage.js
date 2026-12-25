const { TFolder } = require('obsidian')
const { FILE, HEADER, parse } = require('./calendar')

const calendarPath = (folder,name=FILE) => folder ? folder+'/'+name : name
const displayPath = path => path.includes('/') ? path : '/'+path
function splitPath(path) {
  const i = path.lastIndexOf('/')
  return {folder:i < 0 ? '' : path.slice(0,i),fileName:path.slice(i+1)}
}
function fileNameFor(input) {
  const stem = input.trim().replace(/\.md$/i,'').trim()
  if (!stem || stem.startsWith('.') || stem.endsWith('.') || /\.md$/i.test(stem) ||
      /[\\/:*?"<>|#^\[\]\x00-\x1f]/.test(stem)) {
    throw Error('请输入有效的文件名，不要包含路径、特殊符号或重复的 .md 后缀。')
  }
  return stem+'.md'
}

function checkFolder(vault,folder) {
  if (folder === '') return
  if (typeof folder !== 'string' || folder.split('/').some(s=>!s || s === '.' || s === '..') ||
      folder.includes('\\') || !(vault.getAbstractFileByPath(folder) instanceof TFolder)) {
    throw Error('找不到日程文件夹，请在 Orbit Calendar 设置中重新选择。')
  }
}

function inspectCalendar(source) {
  const {events,issues} = parse(source)
  const empty = !source.trim() || source.trim() === HEADER.trim()
  const problem = issues.length ? '有 '+issues.length+' 处格式问题。'+issues[0]
    : !events.length && !empty ? '含有笔记内容，但未识别到 Orbit 日程。' : ''
  return {events,problem}
}

function locationPlan(plugin,path) {
  const {vault} = plugin.app
  const {folder,fileName} = splitPath(path)
  checkFolder(vault,folder)
  if (!fileName.endsWith('.md') || fileName.includes('\\') || fileName.startsWith('.')) throw Error('请选择 Markdown 文件。')
  if (path === plugin.filePath) throw Error('已在使用此文件。')
  const source = vault.getAbstractFileByPath(plugin.filePath)
  if (vault.getAbstractFileByPath(path)) throw Error('目标位置已有同名文件或文件夹，请选择其他名称或目录。')
  const action = source?.extension === 'md' ? 'move' : 'new'
  return {source,path,folder,fileName,action,previous:plugin.filePath}
}

async function applyLocation(plugin,plan) {
  if (plugin.savingSettings || plugin.activeWrites) throw Error('正在保存，请稍后再试。')
  const {vault,fileManager} = plugin.app
  const {folder,fileName,source,path,action,previous} = locationPlan(plugin,plan.path)
  if (previous !== plan.previous || source !== plan.source || action !== plan.action) {
    throw Error('文件位置已变化，请重新选择。')
  }
  const next = {...plugin.config,folder,fileName}
  plugin.savingSettings = plugin.moving = true
  plugin.generation++
  try {
    if (await vault.adapter.exists(path)) throw Error('目标路径已被占用，请选择其他名称或目录。')
    if (action === 'move') await fileManager.renameFile(source,path)
    try {
      await plugin.saveData(next)
    } catch (error) {
      if (action === 'move') {
        try {
          if (await vault.adapter.exists(previous)) throw Error('原路径已被占用')
          await fileManager.renameFile(source,previous)
        } catch {
          plugin.config = next
          throw Error('设置未能保存，文件仍在 '+path+'。请检查库的写入权限。')
        }
      }
      throw error
    }
    plugin.config = next
    plugin.history.clear()
  } finally {
    plugin.savingSettings = plugin.moving = false
    await plugin.refresh()
  }
}

module.exports = {calendarPath, displayPath, fileNameFor, checkFolder, inspectCalendar, locationPlan, applyLocation}
