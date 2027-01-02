import { TaskItem as BaseTaskItem } from '@tiptap/extension-list'
import type { Node as PmNode } from '@tiptap/pm/model'

/**
 * An item of a checklist. Unlike Tiptap's own, its checkbox also works while the text is read-only,
 * as on a page being viewed, unless `tickable` says no.
 */
export const TaskItem = BaseTaskItem.extend<{ tickable: () => boolean; label: string }>({
  content: 'paragraph (bulletList | orderedList | taskList)?',
  addOptions() {
    return { ...this.parent?.(), nested: true, tickable: () => true, label: '' }
  },
  addNodeView() {
    return ({ node, getPos, editor }) => {
      const dom = document.createElement('li')
      const label = document.createElement('label')
      const checkbox = document.createElement('input')
      const contentDOM = document.createElement('div')
      label.contentEditable = 'false'
      checkbox.type = 'checkbox'
      checkbox.className = 'task-checkbox'
      const show = (current: PmNode) => {
        checkbox.checked = !!current.attrs.checked
        checkbox.setAttribute(
          'aria-label',
          current.firstChild?.textContent.trim() || this.options.label,
        )
        dom.dataset.checked = String(!!current.attrs.checked)
      }
      show(node)
      // The caret, and the keyboard of a phone, stay as they are.
      checkbox.addEventListener('mousedown', (event) => event.preventDefault())
      checkbox.addEventListener('change', () => {
        const pos = getPos()
        if (pos === undefined || !(editor.isEditable || this.options.tickable())) {
          checkbox.checked = !checkbox.checked
          return
        }
        editor.view.dispatch(
          editor.state.tr.setNodeMarkup(pos, undefined, { checked: checkbox.checked }),
        )
      })
      label.append(checkbox)
      dom.append(label, contentDOM)
      return {
        dom,
        contentDOM,
        update: (updated) => {
          if (updated.type !== this.type) return false
          show(updated)
          return true
        },
      }
    }
  },
})
