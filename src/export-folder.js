// Load desktop modules only during desktop exports. Mobile uses the vault adapter.
function desktopRemote(win) {
  return win.electron?.remote || require('electron').remote || require('@electron/remote')
}

function downloadsFolder(win) {
  try { return desktopRemote(win).app.getPath('downloads') }
  catch { return '' }
}

async function chooseFolder(win,current) {
  const remote = desktopRemote(win)
  const {canceled,filePaths} = await remote.dialog.showOpenDialog(remote.getCurrentWindow(),{
    title:'选择日程导出文件夹',buttonLabel:'选择文件夹',
    defaultPath:current || undefined,properties:['openDirectory','createDirectory']
  })
  return canceled ? current : filePaths[0] || current
}

async function saveLocal(folder,base,text) {
  const path = require('path')
  const fs = require('fs').promises
  if (!folder || !path.isAbsolute(folder)) throw Error('请选择本地文件夹。')
  // Obsidian paths use forward slashes on every platform. Discard vault directories.
  const name = path.basename(base)
  for (let n=1; ; n++) {
    const target = path.join(folder,name+(n === 1 ? '' : ' ('+n+')')+'.ics')
    try {
      await fs.writeFile(target,text,{encoding:'utf8',flag:'wx'})
      return target
    } catch (e) {
      if (e.code === 'EEXIST') continue
      if (['EACCES','EPERM','EROFS'].includes(e.code)) throw Error('无法写入此文件夹，请检查权限或选择其他位置。')
      if (['ENOENT','ENOTDIR'].includes(e.code)) throw Error('找不到保存位置，请重新选择文件夹。')
      if (e.code === 'ENOSPC') throw Error('磁盘空间不足，请选择其他保存位置。')
      throw e
    }
  }
}

module.exports = { downloadsFolder, chooseFolder, saveLocal }
