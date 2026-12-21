const { setIcon } = require('obsidian')

function el(parent, tag, cls, text) {
  const child = parent.ownerDocument.createElement(tag)
  if (cls) child.className = cls
  if (text != null) child.textContent = text
  parent.appendChild(child)
  return child
}
function button(parent, cls, text, fn, label, icon) {
  const b = el(parent, 'button', cls, text)
  b.type = 'button'
  if (label) { b.title = label; b.setAttribute('aria-label', label) }
  if (icon) setIcon(b,icon)
  b.onclick = fn
  return b
}
module.exports = { el, button }
