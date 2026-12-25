const test = require('node:test')
const assert = require('node:assert/strict')
const { JSDOM } = require('jsdom')
const { readFileSync } = require('node:fs')
const { blank, update, HEADER } = require('../src/calendar')
const flush = () => new Promise(done=>setImmediate(done))
const folder = '笔记/工作 项目'
const source = 'Calendar.md', destination = folder+'/'+source
const sample = {...blank('2026-12-18',540),title:'周会',type:'会议',links:['笔记/纪要'],notes:'原文'}
const body = update(HEADER,sample)
const bundle = new Function('module','require',readFileSync(require.resolve('../main.js'),'utf8'))

async function setup(t,initial) {
  const dom = new JSDOM('<body><section></section></body>')
  t.after(()=>dom.window.close())
  const doc = dom.window.document
  const q = sel=>doc.querySelector(sel)
  const listeners = {}
  const files = new Map()
  class TFolder { constructor(path){ this.path = path } }
  for (const path of ['/','笔记',folder]) files.set(path,new TFolder(path))
  const add = (path,data)=>files.set(path,{path,data,extension:'md'})
  const ctx = {stored:initial,files,add,q,doc,TFolder}
  const vault = {
    getAbstractFileByPath:path=>files.get(path),
    getAllLoadedFiles:()=>[...files.values()],
    getMarkdownFiles:()=>[...files.values()].filter(f=>f.extension === 'md'),
    adapter:{exists:async path=>files.has(path)},
    async create(path,data) { assert.ok(!files.has(path)); add(path,data); return files.get(path) },
    async read(file) { return file.data },
    async process(file,fn) { file.data = fn(file.data); listeners.modify(file) },
    on(event,handler) { listeners[event] = handler }
  }
  const app = {
    vault, fileManager:{
      async renameFile(file,path) {
        assert.ok(!files.has(path))
        const old = file.path
        files.delete(old)
        file.path = path
        files.set(path,file)
        listeners.rename(file,old)
      }
    },
    workspace:{
      onLayoutReady(cb) { cb() },
      getLeaf:()=>({openFile:file=>{ctx.opened = file.path}}),
      requestSaveLayout(){}
    }
  }
  const api = {
    TFolder, setIcon(){}, Notice:class {}, Modal:class {}, ItemView:class { app = app },
    PluginSettingTab:class { containerEl = q('section') },
    FuzzySuggestModal:class {
      constructor(app) { this.app = app }
      setPlaceholder(){}
      open() { ctx.picker = this }
    },
    Plugin:class {
      app = app
      async loadData(){ return ctx.stored }
      async saveData(data) { ctx.stored = structuredClone(data) }
      addSettingTab(tab){ ctx.settings = tab }
      registerView(type,create){ ctx.newView = create }
      addRibbonIcon(){}
      addCommand(){}
      addStatusBarItem(){ return {createEl:()=>({})} }
      registerEvent(){}
    }
  }
  const mod = {}
  bundle(mod,()=>api)
  const plugin = ctx.plugin = new mod.exports()
  await plugin.onload()
  await flush()
  ctx.settings.display()
  ctx.choose = path => {
    q('.oc-storage-choose').click()
    assert.ok(ctx.picker.getItems().includes(path))
    ctx.picker.onChooseItem(path)
  }
  ctx.rename = async name => {
    q('.oc-file-rename').click()
    q('.oc-rename-file input').value = name
    q('.oc-rename-file [type=submit]').click()
    await flush()
  }
  ctx.apply = async () => { q('.oc-storage-apply').click(); await flush() }
  ctx.modify = async path => { listeners.modify(files.get(path)); await flush() }
  return ctx
}

test('preview, move, read/write, type changes, default view, and return to root',async t=>{
  const s = await setup(t)
  const {plugin,q,files} = s
  s.add(source,body)
  await plugin.refresh()
  assert.equal(plugin.filePath,source)
  assert.equal(s.newView({}).mode,'月')
  assert.equal(q('.oc-storage-path').textContent,'/')
  assert.equal(q('.oc-storage-path').title,'/Calendar.md')
  assert.equal(q('.oc-storage-root'),null)
  s.choose(folder)
  assert.deepEqual(s.picker.getItems(),['','笔记',folder])
  assert.equal(s.picker.getItemText(s.picker.getItems()[0]),'/')
  assert.equal(q('.oc-storage-dest').textContent,destination)
  assert.equal(files.get(source).data,body)
  q('.oc-storage-preview button').click()
  assert.equal(q('.oc-storage-apply'),null)
  s.choose(folder)
  await s.apply()
  assert.equal(plugin.filePath,destination)
  assert.equal(s.stored.folder,folder)
  assert.equal(files.has(source),false)
  assert.equal(files.get(destination).data,body)
  assert.equal(plugin.events[0].title,'周会')
  await plugin.openFile()
  assert.equal(s.opened,destination)
  files.get(destination).data = body.replace('周会','评审')
  await s.modify(destination)
  assert.equal(plugin.events[0].title,'评审')
  await plugin.commit({...plugin.events[0],title:'总结'})
  assert.equal(files.get(destination).data,body.replace('周会','总结'))
  const select = q('.oc-initial-view')
  select.value = '周'
  select.dispatchEvent(new s.doc.defaultView.Event('change'))
  await flush()
  assert.equal(s.newView({}).mode,'周')
  const types = plugin.typeList().reverse()
  await plugin.setPreferences({types})
  assert.equal(s.stored.folder,folder)
  assert.equal(s.stored.initialView,'周')
  const again = await setup(t,s.stored)
  assert.equal(again.plugin.filePath,destination)
  assert.equal(again.newView({}).mode,'周')
  assert.equal(q('.oc-storage-root').textContent,'移回 /')
  q('.oc-storage-root').click()
  assert.equal(q('.oc-storage-dest').textContent,'/Calendar.md')
  await s.apply()
  assert.equal(q('.oc-storage-path').textContent,'/')
  assert.equal(plugin.filePath,source)
  assert.equal(files.has(destination),false)
  assert.equal(files.get(source).data,body.replace('周会','总结'))
  assert.deepEqual(s.stored.types,types)
  assert.equal(s.stored.initialView,'周')
})

test('conflicts at preview and confirmation never overwrite a file',async t=>{
  const s = await setup(t)
  s.add(source,body)
  s.choose(folder)
  s.add(destination,'已有笔记')
  await s.apply()
  assert.match(s.q('.oc-storage-error').textContent,/同名/)
  s.choose(folder)
  assert.equal(s.q('.oc-storage-apply'),null)
  assert.equal(s.files.get(source).data,body)
  assert.equal(s.files.get(destination).data,'已有笔记')
  assert.equal(s.stored,undefined)
})
test('failed preferences write moves the file back and restores calendar state',async t=>{
  const s = await setup(t)
  s.add(source,body)
  s.plugin.saveData = async()=>{ throw Error('空间不足') }
  s.choose(folder)
  await s.apply()
  assert.match(s.q('.oc-storage-error').textContent,/空间不足/)
  assert.equal(s.files.has(destination),false)
  assert.equal(s.files.get(source).data,body)
  assert.equal(s.plugin.filePath,source)
  assert.equal(s.plugin.events[0].title,'周会')
})
test('choose an unused location before first save',async t=>{
  const s = await setup(t)
  s.choose(folder)
  assert.equal(s.q('.oc-storage-apply').textContent,'保存位置')
  await s.apply()
  assert.equal(s.files.has(destination),false)
  await s.plugin.commit(sample)
  assert.equal(s.files.get(destination).data,body)
  assert.equal(s.files.has(source),false)
})
test('missing folder blocks writes until the location is corrected',async t=>{
  const s = await setup(t,{folder:'不存在'})
  assert.match(s.plugin.warning,/找不到日程文件夹/)
  await assert.rejects(s.plugin.commit(sample),/找不到日程文件夹/)
  assert.equal(s.files.has(source),false)
  s.q('.oc-storage-root').click()
  await s.apply()
  assert.equal(s.plugin.filePath,source)
  assert.equal(s.plugin.warning,'')
})

test('undo and redo restore event text and export identities across edits, moves and deletion',async t=>{
  const {plugin,files} = await setup(t)
  const restore = redo=>plugin.history.restore(plugin,redo)
  const read = ()=>files.get(source).data
  await plugin.commit(sample)
  await plugin.commit({...plugin.events[0],title:'项目周会',from:'08:30'})
  const edited = read(), ids = plugin.config.icalIds
  assert.ok(Object.keys(ids).length)
  await plugin.commit(plugin.events[0],true)
  assert.equal(read(),HEADER)
  await restore(false)
  assert.equal(read(),edited)
  assert.deepEqual(plugin.config.icalIds,ids)
  await restore(false)
  assert.equal(read(),body)
  assert.deepEqual(plugin.config.icalIds,{})
  await restore(false)
  assert.equal(read(),HEADER)
  assert.equal(await restore(false),false)
  await restore(true)
  await restore(true)
  assert.equal(read(),edited)
  assert.deepEqual(plugin.config.icalIds,ids)
  await plugin.commit({...sample,title:'另一条日程'})
  assert.equal(await restore(true),false)
  assert.equal(plugin.events.length,2)
})

test('undo guards against changes in the file and rolls back failed identity writes',async t=>{
  const {plugin,files,add} = await setup(t)
  const undo = ()=>plugin.history.restore(plugin,false)
  const crlf = body.replace(/\n/g,'\r\n')
  add(source,crlf)
  await plugin.refresh()
  await plugin.commit({...plugin.events[0],title:'改名'})
  const file = files.get(source)
  const after = file.data, save = plugin.saveData
  plugin.saveData = async()=>{ throw Error('设置写入失败') }
  await assert.rejects(undo(),/设置写入失败/)
  assert.equal(file.data,after)
  plugin.saveData = save
  await undo()
  assert.equal(file.data,crlf)
  await plugin.commit(sample)
  const external = file.data+'\r\n外部更新'
  file.data = external
  await assert.rejects(undo(),/其他位置修改/)
  assert.equal(file.data,external)
  assert.equal(await undo(),false)
})

test('a slash folder preference resolves to the same vault-relative file',async t=>{
  const s = await setup(t,{folder:'/'})
  assert.equal(s.q('.oc-storage-path').textContent,'/')
  await s.plugin.commit(sample)
  assert.equal(s.files.get(source).data,body)
  assert.equal(s.files.has('/Calendar.md'),false)
})

test('rename preserves file contents and follows later moves, edits, opens and reloads',async t=>{
  const s = await setup(t)
  s.add(source,body)
  await s.rename('团队计划.md')
  assert.equal(s.plugin.filePath,'团队计划.md')
  assert.equal(s.files.has(source),false)
  assert.equal(s.files.get('团队计划.md').data,body)
  assert.equal(s.stored.fileName,'团队计划.md')
  assert.equal(s.plugin.events.length,1)
  s.choose(folder)
  await s.apply()
  assert.equal(s.plugin.filePath,folder+'/团队计划.md')
  await s.rename('研发日程')
  const path = folder+'/研发日程.md'
  assert.equal(s.plugin.filePath,path)
  await s.plugin.openFile()
  assert.equal(s.opened,path)
  await s.plugin.commit({...s.plugin.events[0],title:'改名后'})
  assert.equal(s.files.get(path).data,body.replace('周会','改名后'))
  const again = await setup(t,s.stored)
  assert.equal(again.plugin.filePath,path)
})
test('invalid names and collisions never change the active calendar',async t=>{
  const s = await setup(t)
  s.add(source,body)
  s.add('周报.md','普通内容')
  s.files.set('笔记.md',{path:'笔记.md',children:[]})
  for (const name of ['','.md','..','..\\其他','项目/排期','A:B','排期.md.md','周报','笔记']) {
    await s.rename(name)
    assert.ok(s.q('.oc-storage-error'),name)
    assert.equal(s.plugin.filePath,source)
    assert.equal(s.files.get(source).data,body)
  }
  assert.equal(s.files.get('周报.md').data,'普通内容')
  assert.equal(s.stored,undefined)
})
test('folder changes never adopt an existing file, even before first save',async t=>{
  const s = await setup(t)
  for (const contents of ['',body,'普通笔记']) {
    s.add(destination,contents)
    s.choose(folder)
    assert.match(s.q('.oc-storage-error').textContent,/同名/)
    assert.equal(s.q('.oc-storage-apply'),null)
    assert.equal(s.plugin.filePath,source)
    assert.equal(s.files.get(destination).data,contents)
    assert.equal(s.stored,undefined)
  }
})
test('legacy preferences retain only the current path, with no switch or return actions',async t=>{
  const s = await setup(t,{folder,fileName:'工作.md',previousPath:source,existingFile:true})
  const path = folder+'/工作.md'
  assert.equal(s.plugin.filePath,path)
  assert.equal(s.q('.oc-file-switch, .oc-file-back'),null)
  const view = s.newView({})
  view.root = s.doc.createElement('main')
  s.doc.body.appendChild(view.root)
  s.plugin.views.add(view)
  view.render()
  assert.ok(s.q('.oc-first-event'))
  assert.equal(s.q('.oc-restore-calendar'),null)
  s.add(path,'普通笔记')
  await s.plugin.refresh()
  assert.match(s.plugin.warning,/未识别/)
  await assert.rejects(s.plugin.commit(sample),/未识别/)
  assert.equal(s.files.get(path).data,'普通笔记')
})

test('folder picker uses the folder-only API once per open when available',async t=>{
  const s = await setup(t)
  const {vault} = s.plugin.app
  let calls = 0
  vault.getAllLoadedFiles = () => assert.fail('unnecessary full vault scan')
  vault.getAllFolders = includeRoot => {
    assert.equal(includeRoot,false)
    calls++
    return [...s.files.values()].filter(f=>f instanceof s.TFolder && f.path !== '/')
  }
  s.q('.oc-storage-choose').click()
  assert.deepEqual(s.picker.getItems(),['','笔记',folder])
  assert.equal(s.picker.getItems(),s.picker.getItems())
  assert.equal(calls,1)
  s.files.set('项目',new s.TFolder('项目'))
  s.q('.oc-storage-choose').click()
  assert.ok(s.picker.getItems().includes('项目'))
  assert.equal(calls,2)
})

test('note cache excludes the currently configured schedule after a path change',async t=>{
  const s = await setup(t)
  s.add(source,body)
  s.add(destination,body)
  assert.deepEqual(s.plugin.noteSuggestions(),[{path:destination,link:folder+'/Calendar'}])
  s.plugin.config.folder = folder
  assert.deepEqual(s.plugin.noteSuggestions(),[{path:source,link:'Calendar'}])
})
