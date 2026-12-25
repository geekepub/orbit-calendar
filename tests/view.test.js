const test = require('node:test')
const assert = require('node:assert/strict')
const { JSDOM } = require('jsdom')
const { readFileSync } = require('node:fs')
const { blank, today, HEADER, update, shift } = require('../src/calendar')
const flush = () => new Promise(resolve => setImmediate(resolve))

test('bundled plugin creates, links, edits, refreshes and deletes through the UI', async t => {
  const dom = new JSDOM('<body><main></main></body>',{pretendToBeVisual:true})
  const doc = dom.window.document
  let text, leaf, picker, stored
  const notes = new Map([['资料/欢迎.md',{path:'资料/欢迎.md',extension:'md'}]])
  let scans = 0
  const commands = {}, listeners = {}
  const notices = []
  let scope
  const api = {
    Platform:{isDesktopApp:false},
    Scope: class { register(mods,key,cb) { this[key] = cb } },
    Notice:class { constructor(message) { notices.push(message) } },
    PluginSettingTab: class {},
    Plugin: class {
      addSettingTab() {}
      async loadData() { return stored }
      async saveData(data) { stored = structuredClone(data) }
      registerView(type, create) { leaf = create({}) }
      addRibbonIcon() {}
      addCommand(c) { commands[c.id] = c.callback }
      addStatusBarItem(){ return {createEl:()=>({})} }
      registerEvent() {}
    },
    ItemView:class { async setState() {} contentEl = doc.querySelector('main'); app = app },
    FuzzySuggestModal: class {
      constructor(app){ this.app = app }
      setPlaceholder() {}
      open() { picker = this }
    },
    Modal:class {
      constructor(app) {
        this.app = app
        this.modalEl = doc.createElement('div')
        this.titleEl = doc.createElement('h2')
        this.contentEl = doc.createElement('div')
        this.modalEl.append(this.titleEl,this.contentEl)
      }
      open() {
        this.containerEl = doc.createElement('div')
        const backdrop = doc.createElement('div')
        backdrop.className = 'modal-bg'
        backdrop.onclick = () => this.close()
        this.containerEl.append(backdrop,this.modalEl)
        doc.body.append(this.containerEl)
        this.onOpen()
      }
      close() { this.containerEl.remove(); this.onClose() }
    },
    setIcon() {}
  }
  const app = {
    keymap:{
      pushScope(s) { assert.equal(scope,undefined); scope = s },
      popScope(s) { assert.equal(scope,s); scope = undefined }
    },
    vault:{
      getAbstractFileByPath(path) {
        if (path !== 'Calendar.md') return notes.get(path)
        return text === undefined ? null : {path,extension:'md'}
      },
      async create(path,body) { assert.equal(path,'Calendar.md'); text = body;return this.getAbstractFileByPath(path) },
      getMarkdownFiles() { scans++; return [{path:'Calendar.md'},...notes.values()] },
      async read() { return text },
      async process(file,fn) { text = fn(text); listeners.modify(file) },
      on(type,cb) { listeners[type] = cb }
    },
    workspace:{onLayoutReady:cb=>cb(),requestSaveLayout(){},getActiveViewOfType:()=>leaf}
  }
  const mod = {}
  const modules = {obsidian:api}
  new Function('module','require', readFileSync(require.resolve('../main.js'),'utf8'))(mod,name=>modules[name])
  const plugin = new mod.exports()
  plugin.app = app
  await plugin.onload()
  await leaf.onOpen()
  t.after(async () => { await leaf.onClose();dom.window.close() })
  const q = sel => doc.querySelector(sel)
  const press = sel => { assert.ok(q(sel),sel); q(sel).click() }
  const doubleClick = sel => {
    press(sel)
    assert.equal(q('.oc-form'),null)
    q(sel).dispatchEvent(new dom.window.MouseEvent('dblclick',{bubbles:true,detail:2}))
    assert.equal(doc.querySelectorAll('.oc-form').length,1)
  }
  const key = (key,mods={})=>doc.activeElement.dispatchEvent(new dom.window.KeyboardEvent('keydown',{
    bubbles:true,cancelable:true,key,...mods
  }))
  const dismiss = () => {
    assert.ok(q('.oc-form'))
    assert.equal(q('.oc-form .oc-actions, .oc-form button[type=submit], .oc-form .oc-delete'),null)
    press('.modal-bg')
  }
  const save = async () => { dismiss(); await flush(); assert.equal(q('.oc-form'),null) }
  assert.deepEqual([...doc.querySelectorAll('.oc-filter-check')].map(b=>b.value),['工作','会议','专注','沟通','出差'])
  assert.ok(q('.oc-mini + .oc-filters + .oc-agenda-top'))
  assert.ok(q('.oc-agenda-top'))
  await t.test('weekend backgrounds follow dates and empty cells still create events',async () => {
    const original = leaf.getState()
    await leaf.setState({day:'2026-12-25',mode:'月'})
    assert.equal(doc.querySelectorAll('.oc-weekdays .oc-weekend').length,2)
    assert.ok(q('.oc-mini-day.oc-weekend[aria-label="2026-12-26"]'))
    assert.equal(q('.oc-cell[data-date="2026-12-25"].oc-weekend'),null)
    doubleClick('.oc-cell[data-date="2026-12-26"].oc-weekend')
    assert.equal(q('[aria-label=开始日期]').value,'2026-12-26')
    dismiss()
    press('[aria-label=周视图]')
    assert.deepEqual([...doc.querySelectorAll('.oc-col-head.oc-weekend .oc-date-btn')].map(b=>b.textContent),
      ['周六 12月26日','周日 12月27日'])
    assert.equal(doc.querySelectorAll('.oc-col.oc-weekend').length,2)
    press('.oc-col-head.oc-weekend .oc-date-btn')
    assert.ok(q('.oc-col.oc-weekend'))
    await leaf.setState(original)
  })
  await t.test('quarter-hour events meet at the hour without sharing a row',async () => {
    const original = leaf.getState(), events = plugin.events
    const day = '2026-12-25'
    plugin.events = [
      {...blank(day,645),title:'短会',to:'11:00',offset:0},
      {...blank(day,660),title:'测试',to:'11:45',offset:1}
    ]
    try {
      for (const mode of ['日','周']) {
        await leaf.setState({day,mode})
        const [before,after] = doc.querySelectorAll('.oc-block')
        const hour = parseFloat(q('.oc-timeline').style.getPropertyValue('--oc-hour'))
        const tick = parseFloat(q('.oc-scale div:nth-child(11)').style.top)
        assert.equal(parseFloat(before.style.height),hour/4)
        assert.equal(parseFloat(before.style.top)+parseFloat(before.style.height),tick)
        assert.equal(parseFloat(after.style.top),tick)
        for (const block of [before,after]) {
          assert.equal(block.style.left,'0%')
          assert.match(block.style.width,/100%/)
        }
      }
    } finally {
      plugin.events = events
      await leaf.setState(original)
    }
  })
  press('.oc-add')
  assert.equal(q('.oc-type-choice[aria-pressed=true]').textContent,'工作')
  press('.oc-type-choice:nth-child(2)')
  assert.equal(q('.oc-type-choice[aria-pressed=true]').textContent,'会议')
  assert.ok(q('.oc-note-row textarea[aria-label=备注]'))
  q('.oc-notes').value = '第一行\n第二行'
  dismiss()
  assert.match(q('.oc-error').textContent,/标题/)
  q('.oc-title').value = '测试日程'
  await t.test('note suggestions reuse paths, refresh on structural changes and reject stale choices',()=>{
    assert.equal(scans,0)
    press('.oc-pick')
    const first = picker.getItems()
    assert.deepEqual(first.map(item=>picker.getItemText(item)),['资料/欢迎'])
    listeners.modify(notes.get('资料/欢迎.md'))
    assert.equal(picker.getItems(),first)
    press('.oc-pick')
    assert.equal(picker.getItems(),first)
    assert.equal(scans,1)
    const extra = {path:'项目/欢迎.md',extension:'md'}
    notes.set(extra.path,extra)
    listeners.create(extra)
    const second = picker.getItems()
    assert.deepEqual(second.map(item=>picker.getItemText(item)),['资料/欢迎','项目/欢迎'])
    notes.delete(extra.path)
    extra.path = '归档/欢迎.md'
    notes.set(extra.path,extra)
    listeners.rename({path:'归档'},'项目')
    assert.equal(picker.getItemText(picker.getItems()[1]),'归档/欢迎')
    picker.onChooseItem(second[1])
    assert.match(notices.pop(),/重新选择/)
    assert.equal(q('.oc-link'),null)
    notes.delete(extra.path)
    listeners.delete(extra)
    assert.deepEqual(picker.getItems(),first)
    assert.equal(scans,4)
    picker.onChooseItem(picker.getItems()[0])
    assert.ok(q('.oc-has-links .oc-link'))
  })
  await save()
  assert.match(text,/^- 类型：会议$/m)
  assert.equal(q('.oc-pill').style.getPropertyValue('--oc-type'),'#f34c91')
  assert.match(text,/\[\[资料\/欢迎\]\]/)
  assert.equal(q('.oc-pill .oc-event-name').textContent,'测试日程')
  text = text.replace('测试日程','从文件修改')
  listeners.modify({path:'Calendar.md'})
  await flush()
  assert.equal(q('.oc-pill .oc-event-name').textContent,'从文件修改')
  await t.test('leaving an unchanged event skips writes and a failed autosave can be retried',async () => {
    const before = text
    const process = app.vault.process
    let writes = 0
    app.vault.process = async (...args) => {
      writes++
      if (writes === 1) throw Error('文件暂时不可写')
      return process(...args)
    }
    try {
      doubleClick('.oc-pill')
      await save()
      assert.equal(writes,0)
      doubleClick('.oc-pill')
      q('.oc-title').value = '自动保存'
      q('.oc-notes').focus()
      assert.equal(writes,0)
      dismiss()
      await flush()
      assert.match(q('.oc-error').textContent,/文件暂时不可写/)
      assert.equal(q('.oc-title').value,'自动保存')
      assert.equal(text,before)
      dismiss()
      dismiss()
      await flush()
      assert.equal(writes,2)
      assert.equal(q('.oc-form'),null)
      assert.equal(plugin.events[0].title,'自动保存')
    } finally { app.vault.process = process }
    key('z',{metaKey:true})
    await flush()
    assert.equal(text,before)
  })
  await t.test('new event ignores IME confirmation and saves once on title Enter',async () => {
    const before = text
    press('.oc-add')
    q('.oc-title').value = '中文输入'
    key('Enter',{isComposing:true})
    assert.ok(q('.oc-title'))
    assert.equal(text,before)
    key('Enter')
    await flush()
    assert.equal(q('.oc-form'),null)
    assert.equal(plugin.events.length,2)
    key('z',{metaKey:true})
    await flush()
    assert.equal(text,before)
  })
  await t.test('opening a linked note saves edits before switching tabs',async () => {
    const before = text
    const opened = []
    app.metadataCache = {getFirstLinkpathDest:()=>notes.get('资料/欢迎.md')}
    app.workspace.openLinkText = (path,source,mode)=>opened.push([path,source,mode,plugin.events[0].title])
    doubleClick('.oc-pill')
    q('.oc-title').value = '跳转前修改'
    press('.oc-link-text')
    await flush()
    assert.equal(q('.oc-form'),null)
    assert.deepEqual(opened,[['资料/欢迎','Calendar.md','tab','跳转前修改']])
    key('z',{metaKey:true})
    await flush()
    assert.equal(text,before)
  })
  await t.test('Mod+D duplicates exactly once, selects the copy, and leaves the clipboard alone',async () => {
    const before = text
    const duplicate = ()=>key('d',{metaKey:true})
    assert.equal(duplicate(),true)
    press('.oc-pill')
    assert.equal(duplicate(),false)
    await flush()
    assert.equal(plugin.events.length,2)
    assert.equal(plugin.events[0].raw,plugin.events[1].raw)
    assert.equal(q('.oc-pill[aria-pressed=true]'),q('.oc-pill:last-child'))
    assert.equal(doc.activeElement,q('.oc-pill:last-child'))
    assert.equal(key('v',{metaKey:true}),true)
    assert.equal(key('z',{metaKey:true}),false)
    await flush()
    assert.equal(text,before)
    press('.oc-agenda')
    const ev = new dom.window.KeyboardEvent('keydown',{key:'d',metaKey:true,bubbles:true,cancelable:true})
    assert.equal(leaf.scope.d(ev),false)
    doc.activeElement.dispatchEvent(ev)
    await flush()
    assert.equal(plugin.events.length,2)
    assert.equal(doc.activeElement,q('.oc-agenda:last-child'))
    key('z',{ctrlKey:true})
    await flush()
    assert.equal(text,before)
    press('[aria-label=周视图]')
    press('.oc-block')
    assert.equal(key('d',{ctrlKey:true}),false)
    await flush()
    assert.equal(doc.querySelectorAll('.oc-block').length,2)
    assert.equal(q('.oc-block[aria-pressed=true]').style.left,'50%')
    key('z',{metaKey:true})
    await flush()
    assert.equal(text,before)
    press('[aria-label=月视图]')
    doubleClick('.oc-pill')
    assert.equal(duplicate(),true)
    dismiss()
  })
  await t.test('select, copy and paste a timed event independently in the original time slot',async () => {
    const before = text
    press('.oc-pill')
    assert.equal(q('.oc-form'),null)
    assert.equal(doc.activeElement,q('.oc-pill'))
    assert.ok(q('.oc-agenda[aria-pressed=true]'))
    assert.equal(key('v',{metaKey:true}),true)
    key('Escape')
    assert.equal(q('.oc-event[aria-pressed=true]'),null)
    press('.oc-agenda')
    const copy = new dom.window.Event('copy',{cancelable:true,bubbles:true})
    assert.equal(doc.activeElement.dispatchEvent(copy),false)
    const failed = app.vault.process
    app.vault.process = async () => { throw Error('模拟写入失败') }
    try {
      doc.activeElement.dispatchEvent(new dom.window.Event('paste',{cancelable:true,bubbles:true}))
      await flush()
      assert.match(notices.pop(),/粘贴日程失败/)
      assert.equal(text,before)
    } finally { app.vault.process = failed }
    key('Enter')
    assert.equal(q('.oc-title').value,'从文件修改')
    assert.equal(key('v',{ctrlKey:true}),true)
    assert.equal(key('z',{metaKey:true}),true)
    assert.equal(key('y',{ctrlKey:true}),true)
    dismiss()
    press('[aria-label=周视图]')
    press('.oc-block .oc-event-name')
    assert.equal(key('c',{metaKey:true}),false)
    assert.equal(key('v',{metaKey:true}),false)
    await flush()
    assert.equal(plugin.events.length,2)
    const [first,second] = plugin.events
    assert.equal(first.raw,second.raw)
    assert.notEqual(first.offset,second.offset)
    const blocks = doc.querySelectorAll('.oc-block')
    assert.equal(blocks.length,2)
    assert.equal(blocks[0].style.left,'0%')
    assert.equal(blocks[1].style.left,'50%')
    assert.equal(blocks[0].style.top,blocks[1].style.top)
    assert.equal(doc.activeElement,blocks[1])
    assert.equal(q('.oc-block[aria-pressed=true]'),blocks[1])
    const pasted = text
    assert.equal(key('z',{metaKey:true}),false)
    await flush()
    assert.equal(text,before)
    assert.equal(doc.querySelectorAll('.oc-block').length,1)
    assert.equal(key('Z',{metaKey:true,shiftKey:true}),false)
    await flush()
    assert.equal(text,pasted)
    assert.equal(doc.querySelectorAll('.oc-block').length,2)
    press('[aria-label=月视图]')
    assert.equal(doc.querySelectorAll('.oc-items .oc-copies .oc-pill').length,2)
    doubleClick('.oc-copies .oc-pill:last-child')
    q('.oc-title').value = '只修改副本'
    await save()
    assert.equal(plugin.events[0].raw,first.raw)
    assert.equal(plugin.events[1].title,'只修改副本')
    press('.oc-pill:last-child')
    key('Delete')
    await flush()
    assert.equal(text,before)
  })
  await t.test('dragging types syncs both pickers and preserves visibility, default and Markdown',async () => {
    const before = text
    const beforeSettings = stored
    const order = () => [...doc.querySelectorAll('.oc-filter-check')].map(box=>box.value)
    const initial = order()
    const pickerOrder = () => [...doc.querySelectorAll('.oc-type-choice')].map(btn=>btn.textContent)
    const drag = async (from,to,escape=false) => {
      const section = q('.oc-filters')
      const rows = [...section.querySelectorAll('.oc-filter-row')]
      const row = rows[from]
      const name = row.querySelector('.oc-filter-name')
      section.getBoundingClientRect = () => ({left:0,right:200,top:0,bottom:150})
      row.getBoundingClientRect = () => ({height:30})
      const send = (kind,index) => name.dispatchEvent(new dom.window.PointerEvent(kind,{
        bubbles:true,cancelable:true,pointerId:1,pointerType:'mouse',clientX:50,clientY:index*30+15,detail:1
      }))
      const saved = stored
      send('pointerdown',from)
      send('pointermove',to)
      assert.ok(row.classList.contains('oc-lifted'))
      assert.equal(stored,saved)
      if (escape) dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape'}))
      send('pointerup',to)
      assert.equal(send('click',to),false)
      await flush()
      assert.equal(q('.oc-lifted'),null)
      assert.equal(leaf.cancelDrag,null)
    }
    press('.oc-filter-check[value=出差]')
    await drag(4,0,true)
    await drag(3,6)
    assert.deepEqual(order(),initial)
    assert.equal(stored,beforeSettings)
    await drag(4,0)
    const expected = ['出差','工作','会议','专注','沟通']
    assert.deepEqual(order(),expected)
    assert.deepEqual(stored.types.map(t=>t.name),expected)
    assert.equal(stored.defaultType,'工作')
    assert.equal(q('.oc-filter-check[value=出差]').checked,false)
    press('.oc-add')
    assert.deepEqual(pickerOrder(),expected)
    assert.equal(q('.oc-type-choice[aria-pressed=true]').textContent,'工作')
    dismiss()
    doubleClick('.oc-pill')
    assert.deepEqual(pickerOrder(),expected)
    assert.equal(q('.oc-type-choice[aria-pressed=true]').textContent,'会议')
    dismiss()
    await drag(0,4)
    assert.deepEqual(order(),initial)
    assert.equal(q('.oc-filter-check[value=出差]').checked,false)
    press('.oc-filter-check[value=出差]')
    assert.equal(text,before)
  })
  doubleClick('.oc-pill')
  assert.equal(q('.oc-type-choice[aria-pressed=true]').textContent,'会议')
  assert.equal(q('.oc-notes').value,'第一行\n第二行')
  q('.oc-notes').value += '\n第三行'
  press('.oc-unlink')
  assert.equal(q('.oc-has-links'),null)
  q('.oc-title').value = '另一个标题'
  await save()
  assert.ok(!text.includes('欢迎'))
  assert.match(text,/另一个标题/)
  assert.match(text,/- 类型：会议/)
  assert.match(text,/第一行\n  第二行\n  第三行/)
  const savedText = text
  press('[aria-label=只看工作]')
  assert.equal(q('.oc-agenda'),null)
  assert.equal(q('.oc-pill'),null)
  assert.equal(q('.oc-mini .oc-has'),null)
  assert.match(q('.oc-empty').textContent,/筛选/)
  assert.ok(q('.oc-filter-active'))
  const filtered = leaf.getState()
  assert.equal(filtered.hiddenTypes.length,4)
  press('[aria-label=周视图]')
  assert.ok(q('.oc-time-head.oc-week-head'))
  assert.equal(q('.oc-block'),null)
  press('.oc-filter-check[value=会议]')
  assert.ok(q('.oc-block'))
  assert.ok(q('.oc-agenda'))
  assert.ok(q('.oc-mini .oc-has'))
  assert.equal(doc.querySelectorAll('.oc-filter-check:checked').length,2)
  press('[aria-label=日视图]')
  assert.ok(q('.oc-time-head:not(.oc-week-head)'))
  assert.ok(q('.oc-block'))
  press('.oc-filter-check[value=会议]')
  assert.equal(q('.oc-block'),null)
  press('.oc-filter-all')
  assert.ok(q('.oc-block'))
  assert.equal(q('.oc-filter-active'),null)
  await leaf.setState(filtered)
  assert.equal(q('.oc-pill'),null)
  press('.oc-filter-all')
  assert.equal(doc.querySelectorAll('.oc-filter-check:checked').length,5)
  assert.ok(q('.oc-pill'))
  assert.equal(text,savedText)
  assert.equal(commands.types,undefined)
  assert.equal(q('.oc-palette'),null)
  const openMenu = name => {
    const row = q('.oc-filter-check[value="'+name+'"]').closest('.oc-filter-row')
    row.dispatchEvent(new dom.window.MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:180,clientY:200}))
    assert.ok(q('.oc-type-menu'))
  }
  const action = label => {
    const item = [...doc.querySelectorAll('.oc-type-action')].find(btn=>btn.textContent === label)
    assert.ok(item,label)
    item.click()
  }
  const enter = async (value,key='Enter') => {
    const field = q('.oc-type-input')
    if (value) field.value = value
    field.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key}))
    await flush()
  }
  const meeting = q('.oc-filter-check[value=会议]')
  for (const kind of ['pointerdown','contextmenu','pointerup']) {
    meeting.dispatchEvent(new dom.window.MouseEvent(kind,{bubbles:true,cancelable:true,button:2}))
  }
  assert.equal(doc.querySelectorAll('.oc-type-menu').length,1)
  doc.body.dispatchEvent(new dom.window.MouseEvent('pointerdown',{bubbles:true}))
  assert.equal(q('.oc-type-menu'),null)
  openMenu('会议')
  doc.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape'}))
  assert.equal(q('.oc-type-menu'),null)
  openMenu('会议')
  const lightColor = q('[aria-label="会议 · 自定义颜色"]')
  lightColor.value = '#ffefab'
  lightColor.dispatchEvent(new dom.window.Event('change'))
  await flush()
  assert.equal(q('.oc-pill').style.getPropertyValue('--oc-type'),'#ffefab')
  assert.equal(q('.oc-pill').style.getPropertyValue('--oc-ink'),'#263145')
  openMenu('会议')
  press('[aria-label="会议 · 紫色"]')
  await flush()
  assert.equal(stored.types[1].color,'#9464ed')
  assert.equal(q('.oc-pill').style.getPropertyValue('--oc-ink'),'')
  assert.equal(q('.oc-pill').style.getPropertyValue('--oc-type'),'#9464ed')
  assert.equal(text,savedText)
  press('[aria-label="管理类型 专注"]')
  action('设为默认')
  await flush()
  assert.equal(stored.defaultType,'专注')
  press('.oc-type-add')
  await enter(null,'Escape')
  assert.equal(q('.oc-type-input'),null)
  press('.oc-type-add')
  await enter('会议')
  assert.match(notices.pop(),/已存在/)
  await enter('设计')
  assert.equal(stored.types.at(-1).name,'设计')
  assert.ok(q('.oc-filter-check[value=设计]').checked)
  openMenu('设计')
  const custom = q('[aria-label="设计 · 自定义颜色"]')
  custom.value = '#cc5500'
  custom.dispatchEvent(new dom.window.Event('change'))
  await flush()
  assert.equal(plugin.typeColor('设计'),'#cc5500')
  openMenu('设计')
  action('删除类型…')
  press('.oc-confirm-remove')
  await flush()
  assert.equal(stored.types.length,5)
  assert.equal(q('.oc-filter-check[value=设计]'),null)
  assert.equal(text,savedText)
  press('.oc-filter-check[value=会议]')
  openMenu('会议')
  action('重命名')
  await enter('周会')
  assert.equal(q('.oc-filter-check[value=周会]').checked,false)
  assert.equal(text,savedText.replace('- 类型：会议','- 类型：周会'))
  assert.equal(plugin.typeColor('周会'),'#9464ed')
  press('.oc-filter-all')
  openMenu('周会')
  action('删除类型…')
  assert.equal(q('.oc-transfer').value,'专注')
  press('.oc-remove-actions button')
  assert.equal(q('.oc-type-menu'),null)
  assert.ok(q('.oc-filter-check[value=周会]'))
  openMenu('周会')
  action('删除类型…')
  q('.oc-transfer').value = '工作'
  press('.oc-confirm-remove')
  await flush()
  assert.equal(q('.oc-filter-check[value=周会]'),null)
  assert.equal(text,savedText.replace('- 类型：会议','- 类型：工作'))
  assert.equal(stored.defaultType,'专注')
  openMenu('工作')
  press('[aria-label="工作 · 紫色"]')
  await flush()
  press('[aria-label=周视图]')
  assert.equal(q('.oc-block').style.getPropertyValue('--oc-type'),'#9464ed')
  assert.equal(doc.querySelectorAll('.oc-col').length,7)
  press('[aria-label=日视图]')
  assert.equal(doc.querySelectorAll('.oc-col').length,1)
  press('.oc-block')
  key('Backspace')
  await flush()
  assert.equal(text,'# Calendar\n')
  await t.test('custom types stay local until the event is saved',async () => {
    const before = structuredClone(stored)
    commands.new()
    q('.oc-title').value = '练琴'
    press('.oc-type-custom')
    const input = q('.oc-types .oc-type-input')
    assert.equal(doc.activeElement,input)
    assert.equal(q('.oc-type-choice[aria-pressed=true]'),null)
    assert.equal(q('.oc-type-entry input[type=color]'),null)
    assert.equal(doc.querySelectorAll('.oc-color-grid input[type=radio]').length,18)
    assert.ok(q('.oc-color-grid input:checked'))
    assert.equal(q('.oc-color-modal'),null)
    assert.equal(q('.oc-color-grid + button').textContent,'自定义颜色')
    assert.equal(q('.oc-type-header button'),null)
    press('.oc-color-grid [aria-label=湖蓝]')
    assert.equal(q('.oc-type-entry').style.getPropertyValue('--oc-preview'),'#137d99')
    for (const name of ['   ','[练习]','字'.repeat(33)]) {
      input.value = name
      dismiss()
      await flush()
      assert.match(q('.oc-error').textContent,/类型名称/)
    }
    input.value = '练习'
    press('.oc-type-choice')
    assert.ok(q('.oc-type-entry').hidden)
    press('.oc-type-custom')
    assert.equal(input.value,'练习')
    assert.equal(q('.oc-color-grid input:checked').value,'#137d99')
    const process = app.vault.process
    app.vault.process = async () => { throw Error('写入失败') }
    try {
      dismiss()
      await flush()
      assert.match(q('.oc-error').textContent,/写入失败/)
    } finally { app.vault.process = process }
    assert.equal(q('.oc-title').value,'练琴')
    press('.oc-discard')
    assert.deepEqual(stored,before)
    assert.equal(text,'# Calendar\n')
    assert.equal(q('.oc-filter-check[value=练习]'),null)
  })
  await t.test('more colors supports grid, spectrum, sliders, reset and cancel before applying',async () => {
    commands.new()
    q('.oc-title').value = '慢跑'
    press('.oc-type-custom')
    q('.oc-type-input').value = '运动'
    press('.oc-color-grid [aria-label=松绿]')
    const preview = ()=>q('.oc-type-entry').style.getPropertyValue('--oc-preview')
    const draft = ()=>q('.oc-color-modal .oc-actions').parentElement.style.getPropertyValue('--oc-preview')
    press('.oc-more-colors')
    assert.equal(draft(),'#17815f')
    press('.oc-color-cell')
    assert.equal(draft(),'#ffffff')
    assert.equal(preview(),'#17815f')
    press('.oc-color-reset')
    assert.equal(draft(),'#17815f')
    press('.oc-color-cell:nth-child(2)')
    press('.oc-color-modal .oc-spacer + button')
    assert.equal(q('.oc-color-modal'),null)
    assert.equal(preview(),'#17815f')
    press('.oc-more-colors')
    press('.oc-color-modes button:nth-child(2)')
    const spectrum = q('.oc-spectrum')
    assert.equal(spectrum.parentElement.hidden,false)
    spectrum.getBoundingClientRect = ()=>({left:10,bottom:210,width:300,height:200})
    spectrum.setPointerCapture = ()=>{}
    spectrum.hasPointerCapture = ()=>true
    spectrum.dispatchEvent(new dom.window.PointerEvent('pointerdown',{isPrimary:true,clientX:110,clientY:110}))
    assert.equal(q('.oc-hue input').value,'120')
    assert.equal(q('.oc-lightness input').value,'50')
    spectrum.dispatchEvent(new dom.window.PointerEvent('pointermove',{clientX:210,clientY:0}))
    assert.equal(draft(),'#ffffff')
    press('.oc-color-modes button:nth-child(3)')
    assert.equal(q('.oc-hue input').value,'240')
    const tune = (label,value)=>{
      const slider = q('.oc-color-panel:not([hidden]) [aria-label='+label+']')
      slider.value = value
      slider.dispatchEvent(new dom.window.Event('input'))
    }
    tune('色相',120)
    tune('饱和度',100)
    tune('明度',50)
    assert.equal(draft(),'#00ff00')
    assert.equal(preview(),'#17815f')
    tune('色相',240)
    tune('饱和度',100)
    tune('明度',40)
    press('.oc-color-modal .mod-cta')
    assert.equal(q('.oc-color-modal'),null)
    assert.equal(q('.oc-color-grid input:checked'),null)
    assert.equal(preview(),'#0000cc')
    assert.equal(q('.oc-type-input').value,'运动')
    await save()
    assert.deepEqual(stored.types.at(-1),{name:'运动',color:'#0000cc'})
    press('.oc-block')
    key('Delete')
    await flush()
    openMenu('运动')
    action('删除类型…')
    press('.oc-confirm-remove')
    await flush()
  })
  await t.test('custom types persist with color, can be reused and never replace a matching type',async () => {
    press('.oc-add')
    q('.oc-title').value = '练琴'
    press('.oc-type-custom')
    q('.oc-type-input').value = '  练习  '
    press('.oc-color-grid [aria-label=松绿]')
    await save()
    assert.match(text,/^- 类型：练习$/m)
    assert.deepEqual(stored.types.at(-1),{name:'练习',color:'#17815f'})
    assert.equal(stored.defaultType,'专注')
    assert.ok(q('.oc-filter-check[value=练习]').checked)
    assert.equal(q('.oc-block').style.getPropertyValue('--oc-type'),'#17815f')
    commands.new()
    press('.oc-type-choice[value=练习]')
    assert.equal(q('.oc-type-choice[aria-pressed=true]').textContent,'练习')
    dismiss()
    doubleClick('.oc-block')
    assert.equal(q('.oc-type-choice[aria-pressed=true]').textContent,'练习')
    press('.oc-type-custom')
    q('.oc-type-input').value = ' 工作 '
    press('.oc-color-grid [aria-label=石墨灰]')
    const before = structuredClone(stored.types)
    await save()
    assert.match(text,/^- 类型：工作$/m)
    assert.deepEqual(stored.types,before)
    press('.oc-block')
    key('Delete')
    await flush()
    assert.ok(q('.oc-filter-check[value=练习]'))
    openMenu('练习')
    action('删除类型…')
    press('.oc-confirm-remove')
    await flush()
    assert.equal(text,'# Calendar\n')
  })
  commands.new()
  assert.equal(q('.oc-type-choice[aria-pressed=true]').textContent,'专注')
  q('.oc-title').value = '不关联笔记'
  press('.oc-date-field')
  assert.ok(q('.oc-picker-grid'))
  scope.Escape()
  assert.equal(q('.oc-day-pop'),null)
  assert.equal(q('.oc-title').value,'不关联笔记')
  press('.oc-date-field')
  press('.oc-picker-month')
  const entry = q('.oc-date-entry')
  entry.value = '2028-02-29'
  entry.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Enter'}))
  assert.equal(q('[aria-label=开始日期]').value,'2028-02-29')
  press('.oc-date-field')
  press('.oc-pick-today')
  press('[aria-label=选择开始时间]')
  assert.ok(q('.oc-clock-field.oc-expanded [aria-expanded=true]'))
  scope.Escape()
  assert.equal(q('.oc-clock-field.oc-expanded'),null)
  press('[aria-label=选择开始时间]')
  press('.oc-option')
  assert.equal(q('.oc-clock-field.oc-expanded'),null)
  assert.equal(q('[aria-label=开始时间]').value,'00:00')
  assert.equal(q('[aria-label=结束时间]').value,'01:00')
  assert.equal(q('.oc-date-row:last-of-type .oc-duration').textContent,'1 小时')
  press('[aria-label=选择结束时间]')
  doc.querySelectorAll('.oc-option')[3].click()
  assert.equal(q('[aria-label=结束时间]').value,'00:45')
  assert.equal(q('.oc-date-row:last-of-type .oc-duration').textContent,'45 分钟')
  assert.equal(scope,undefined)
  const changeTime = value => {
    const box = q('[aria-label=开始时间]')
    box.value = value
    box.dispatchEvent(new dom.window.Event('change'))
  }
  changeTime('937')
  assert.equal(q('[aria-label=开始时间]').value,'09:37')
  assert.equal(q('[aria-label=结束时间]').value,'10:22')
  const finish = q('[aria-label=结束时间]')
  finish.value = '10:37'
  finish.dispatchEvent(new dom.window.Event('change'))
  changeTime('23:30')
  assert.equal(q('[aria-label=结束时间]').value,'00:30')
  changeTime('23:00')
  assert.equal(q('[aria-label=结束时间]').value,'00:00')
  changeTime('24:60')
  dismiss()
  assert.match(q('.oc-error').textContent,/时间/)
  assert.equal(q('[aria-label=开始时间]').getAttribute('aria-invalid'),'true')
  changeTime('23:00')
  press('[aria-label=全天]')
  assert.ok(q('.oc-switch:checked + .oc-switch-thumb'))
  assert.equal(q('.oc-clock-field').hidden,true)
  assert.equal(q('[aria-label=结束日期]').value,today())
  await save()
  assert.ok(q('.oc-full .oc-allday'))
  assert.ok(text.includes(today()))
  await t.test('Ctrl copy and paste keeps all-day events in one row and supports repeat paste',async () => {
    const before = text
    press('.oc-full .oc-allday')
    key('c',{ctrlKey:true})
    for (const count of [2,3]) {
      key('v',{ctrlKey:true})
      await flush()
      assert.equal(doc.querySelectorAll('.oc-full .oc-copies .oc-allday').length,count)
      assert.equal(doc.activeElement,q('.oc-full .oc-allday:last-child'))
    }
    for (const [letter,count] of [['z',2],['z',1],['y',2],['y',3],['z',2],['z',1]]) {
      assert.equal(key(letter,{ctrlKey:true}),false)
      await flush()
      assert.equal(doc.querySelectorAll('.oc-full .oc-allday').length,count)
    }
    assert.equal(text,before)
  })
  assert.match(text,/- 类型：专注/)
  const beforeFilter = text
  press('[aria-label=隐藏全部类型]')
  assert.equal(q('.oc-full .oc-allday'),null)
  assert.equal(q('.oc-agenda'),null)
  press('[aria-label=只看专注]')
  assert.ok(q('.oc-full .oc-allday'))
  assert.equal(text,beforeFilter)
  press('[aria-label=显示全部类型]')
  doubleClick('.oc-full .oc-allday')
  assert.equal(q('.oc-clock-field').hidden,true)
  press('[aria-label=全天]')
  assert.equal(q('.oc-clock-field').hidden,false)
  press('[aria-label=结束日期]')
  const month = q('.oc-picker-month').textContent
  press('.oc-day-pop [aria-label=下个月]')
  assert.notEqual(q('.oc-picker-month').textContent,month)
  press('.oc-day-pop [aria-label=上个月]')
  assert.ok(q('.oc-picker-grid button[aria-pressed=true]'))
  dismiss()
  await flush()
  assert.equal(scope,undefined)
  assert.equal(q('.oc-modal'),null)
  const beforeRename = text
  openMenu('专注')
  action('重命名')
  await enter('深度工作')
  assert.equal(stored.defaultType,'深度工作')
  openMenu('深度工作')
  action('删除类型…')
  q('.oc-transfer').value = '沟通'
  press('.oc-confirm-remove')
  await flush()
  assert.equal(stored.defaultType,'沟通')
  assert.equal(text,beforeRename.replace('- 类型：专注','- 类型：沟通'))
  await t.test('export dialog previews each range and exports all dates even when types are hidden',async ()=>{
    const previous = text, original = leaf.getState()
    const exports = new Map(), create = app.vault.create
    app.vault.adapter = {exists:async path=>exports.has(path)}
    app.vault.create = async (path,data)=>exports.set(path,data)
    const day = today(), later = shift(day,45)
    text = update(update(HEADER,{...blank(day),title:'今天的安排'}),{...blank(later),title:'之后的安排'})
    await plugin.refresh()
    try {
      press('[aria-label=隐藏全部类型]')
      press('.oc-export')
      const submit = '.oc-export-panel .mod-cta'
      const count = () => q('.oc-export-summary strong')?.textContent
      assert.equal(q('[data-range=week]').getAttribute('aria-pressed'),'true')
      assert.equal(count(),'1 条日程')
      press('[data-range=month]')
      assert.equal(count(),'1 条日程')
      press('[data-range=custom]')
      const [start,end] = doc.querySelectorAll('.oc-export-dates input')
      const enter = (input,value)=>{
        input.value = value
        input.dispatchEvent(new dom.window.Event('input',{bubbles:true}))
      }
      enter(start,later)
      assert.ok(q(submit).disabled)
      assert.match(q('.oc-export-panel .oc-error').textContent,/早于/)
      enter(end,later)
      assert.equal(count(),'1 条日程')
      press(submit)
      await flush()
      assert.equal(q('.oc-export-panel'),null)
      const one = exports.get('Calendar '+later+'.ics')
      assert.match(one,/SUMMARY:之后的安排/)
      assert.doesNotMatch(one,/SUMMARY:今天的安排/)
      commands['export-ics-range']()
      press('[data-range=custom]')
      enter(q('.oc-export-dates input'),'')
      assert.ok(q(submit).disabled)
      press('[data-range=all]')
      assert.equal(q('[data-range=all]').textContent,'所有日程')
      assert.ok(q('.oc-export-dates').hidden)
      assert.equal(count(),'2 条日程')
      press(submit)
      await flush()
      assert.equal(exports.get('Calendar.ics').match(/BEGIN:VEVENT/g).length,2)
      await commands['export-ics']()
      assert.equal(exports.get('Calendar (2).ics').match(/BEGIN:VEVENT/g).length,2)
      assert.equal(exports.size,3)
    } finally {
      app.vault.create = create
      delete app.vault.adapter
      text = previous
      await plugin.refresh()
      await leaf.setState(original)
    }
  })
  await t.test('desktop folder selection supports redirected Windows Downloads, cancel, retry and all dates',async ()=>{
    const downloads = 'D:\\用户\\下载目录', other = 'E:\\旅行 计划'
    const files = new Map(), calls = []
    let selection, denied = false
    api.Platform.isDesktopApp = true
    modules.path = require('node:path').win32
    modules.fs = {promises:{async writeFile(path,data,options) {
      assert.equal(options.flag,'wx')
      if (denied) throw Object.assign(Error(),{code:'EACCES'})
      files.set(path,data)
    }}}
    dom.window.electron = {remote:{
      app:{getPath:name=>name === 'downloads' ? downloads : ''},
      getCurrentWindow:()=>dom.window,
      dialog:{async showOpenDialog(parent,options) {
        assert.equal(parent,dom.window)
        calls.push(options)
        return {canceled:!selection,filePaths:selection ? [selection] : []}
      }}
    }}
    try {
      const submit = '.oc-export-panel .mod-cta'
      const folder = () => q('.oc-export-path').textContent
      await commands['export-ics']()
      assert.equal(q('[data-range=all]').getAttribute('aria-pressed'),'true')
      assert.equal(folder(),downloads)
      assert.equal(files.size,0)
      press('.oc-export-choose')
      await flush()
      assert.equal(calls[0].defaultPath,downloads)
      assert.ok(calls[0].properties.includes('openDirectory'))
      assert.equal(folder(),downloads)
      assert.equal(files.size,0)
      selection = other
      press('.oc-export-choose')
      await flush()
      assert.equal(folder(),other)
      press('[data-range=month]')
      press('[data-range=all]')
      denied = true
      press(submit)
      await flush()
      assert.match(q('.oc-export-panel .oc-error').textContent,/权限/)
      assert.equal(files.size,0)
      assert.equal(q('.oc-export-choose').disabled,false)
      denied = false
      press(submit)
      await flush()
      assert.match(files.get(other+'\\Calendar.ics'),/BEGIN:VCALENDAR/)
      press('.oc-export')
      assert.equal(folder(),downloads)
      press('[data-range=all]')
      press(submit)
      await flush()
      assert.equal(files.size,2)
      assert.match(files.get(downloads+'\\Calendar.ics'),/BEGIN:VEVENT/)
    } finally {
      api.Platform.isDesktopApp = false
      delete dom.window.electron
      delete modules.fs
      delete modules.path
    }
  })
  const backup = structuredClone(stored)
  text += '<!-- orbit-calendar:broken -->'
  openMenu('沟通')
  action('重命名')
  await enter('新名称')
  assert.deepEqual(stored,backup)
  assert.match(notices.pop(),/格式问题/)
  assert.equal(plugin.config.defaultType,'沟通')
  assert.equal(text,beforeRename.replace('- 类型：专注','- 类型：沟通')+'<!-- orbit-calendar:broken -->')
})
