const test = require('node:test')
const assert = require('node:assert/strict')
const { JSDOM } = require('jsdom')
const { readFileSync } = require('node:fs')
const { today } = require('../src/calendar')
const flush = () => new Promise(resolve => setImmediate(resolve))

test('bundled plugin creates, links, edits, refreshes and deletes through the UI', async t => {
  const dom = new JSDOM('<body><main></main></body>',{pretendToBeVisual:true})
  const doc = dom.window.document
  let text, leaf, picker, stored
  const commands = {}, listeners = {}
  const notices = []
  let scope
  const api = {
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
      open() { doc.body.append(this.modalEl); this.onOpen() }
      close() { this.modalEl.remove(); this.onClose() }
    },
    setIcon() {}
  }
  const app = {
    keymap:{
      pushScope(s) { assert.equal(scope,undefined); scope = s },
      popScope(s) { assert.equal(scope,s); scope = undefined }
    },
    vault:{
      getAbstractFileByPath(path) { return text === undefined ? null : {path,extension:'md'} },
      async create(path,body) { assert.equal(path,'Calendar.md'); text = body;return this.getAbstractFileByPath(path) },
      getMarkdownFiles:()=>[{path:'Calendar.md'},{path:'资料/欢迎.md'}],
      async read() { return text },
      async process(file,fn) { text = fn(text); listeners.modify(file) },
      on(type,cb) { listeners[type] = cb }
    },
    workspace:{onLayoutReady:cb=>cb(),requestSaveLayout(){},getActiveViewOfType:()=>leaf}
  }
  const mod = {}
  new Function('module','require', readFileSync(require.resolve('../main.js'),'utf8'))(mod,()=>api)
  const plugin = new mod.exports()
  plugin.app = app
  await plugin.onload()
  await leaf.onOpen()
  t.after(async () => { await leaf.onClose();dom.window.close() })
  const q = sel => doc.querySelector(sel)
  const press = sel => { assert.ok(q(sel),sel); q(sel).click() }
  const save = async () => {press('button[type=submit]');await flush();assert.equal(q('.oc-form'),null) }
  assert.deepEqual([...doc.querySelectorAll('.oc-filter-check')].map(b=>b.value),['工作','会议','专注','沟通','出差'])
  assert.ok(q('.oc-mini + .oc-filters + .oc-agenda-top'))
  assert.ok(q('.oc-agenda-top'))
  press('.oc-add')
  assert.equal(q('.oc-type-choice[aria-pressed=true]').textContent,'工作')
  press('.oc-type-choice:nth-child(2)')
  assert.equal(q('.oc-type-choice[aria-pressed=true]').textContent,'会议')
  assert.ok(q('.oc-note-row textarea[aria-label=备注]'))
  q('.oc-notes').value = '第一行\n第二行'
  press('button[type=submit]')
  assert.match(q('.oc-error').textContent,/标题/)
  q('.oc-title').value = '测试日程'
  press('.oc-pick')
  assert.equal(picker.getItems().length,1)
  picker.onChooseItem(picker.getItems()[0])
  await save()
  assert.match(text,/^- 类型：会议$/m)
  assert.equal(q('.oc-pill').style.getPropertyValue('--oc-type'),'#f34c91')
  assert.match(text,/\[\[资料\/欢迎\]\]/)
  assert.equal(q('.oc-pill .oc-event-name').textContent,'测试日程')
  text = text.replace('测试日程','从文件修改')
  listeners.modify({path:'Calendar.md'})
  await flush()
  assert.equal(q('.oc-pill .oc-event-name').textContent,'从文件修改')
  await t.test('dragging types syncs both pickers and preserves visibility, default and Markdown',async () => {
    const before = text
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
    assert.equal(stored,undefined)
    await drag(4,0)
    const expected = ['出差','工作','会议','专注','沟通']
    assert.deepEqual(order(),expected)
    assert.deepEqual(stored.types.map(t=>t.name),expected)
    assert.equal(stored.defaultType,'工作')
    assert.equal(q('.oc-filter-check[value=出差]').checked,false)
    press('.oc-add')
    assert.deepEqual(pickerOrder(),expected)
    assert.equal(q('.oc-type-choice[aria-pressed=true]').textContent,'工作')
    press('.oc-actions button[type=button]')
    press('.oc-pill')
    assert.deepEqual(pickerOrder(),expected)
    assert.equal(q('.oc-type-choice[aria-pressed=true]').textContent,'会议')
    press('.oc-actions .oc-spacer + button')
    await drag(0,4)
    assert.deepEqual(order(),initial)
    assert.equal(q('.oc-filter-check[value=出差]').checked,false)
    press('.oc-filter-check[value=出差]')
    assert.equal(text,before)
  })
  press('.oc-pill')
  assert.equal(q('.oc-type-choice[aria-pressed=true]').textContent,'会议')
  assert.equal(q('.oc-notes').value,'第一行\n第二行')
  q('.oc-notes').value += '\n第三行'
  press('.oc-unlink')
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
  assert.equal(q('.oc-block'),null)
  press('.oc-filter-check[value=会议]')
  assert.ok(q('.oc-block'))
  assert.ok(q('.oc-agenda'))
  assert.ok(q('.oc-mini .oc-has'))
  assert.equal(doc.querySelectorAll('.oc-filter-check:checked').length,2)
  press('[aria-label=日视图]')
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
  press('[aria-label="会议 · 紫色"]')
  await flush()
  assert.equal(stored.types[1].color,'#9464ed')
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
  press('.oc-delete')
  press('.mod-warning')
  await flush()
  assert.equal(text,'# Calendar\n')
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
  press('.oc-option')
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
  press('button[type=submit]')
  assert.match(q('.oc-error').textContent,/时间/)
  assert.equal(q('[aria-label=开始时间]').getAttribute('aria-invalid'),'true')
  changeTime('23:00')
  press('[aria-label=全天]')
  assert.equal(q('.oc-clock-field').hidden,true)
  assert.equal(q('[aria-label=结束日期]').value,today())
  await save()
  assert.ok(q('.oc-full .oc-allday'))
  assert.ok(text.includes(today()))
  assert.match(text,/- 类型：专注/)
  const beforeFilter = text
  press('[aria-label=隐藏全部类型]')
  assert.equal(q('.oc-full .oc-allday'),null)
  assert.equal(q('.oc-agenda'),null)
  press('[aria-label=只看专注]')
  assert.ok(q('.oc-full .oc-allday'))
  assert.equal(text,beforeFilter)
  press('[aria-label=显示全部类型]')
  press('.oc-full .oc-allday')
  assert.equal(q('.oc-clock-field').hidden,true)
  press('[aria-label=全天]')
  assert.equal(q('.oc-clock-field').hidden,false)
  press('[aria-label=结束日期]')
  const month = q('.oc-picker-month').textContent
  press('.oc-day-pop [aria-label=下个月]')
  assert.notEqual(q('.oc-picker-month').textContent,month)
  press('.oc-day-pop [aria-label=上个月]')
  assert.ok(q('.oc-picker-grid button[aria-pressed=true]'))
  press('.oc-actions button:not([hidden]):last-child')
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
