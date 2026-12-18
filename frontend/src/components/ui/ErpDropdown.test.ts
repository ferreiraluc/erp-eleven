import { afterEach, expect, it, vi } from 'vitest'
import { createApp, h, ref, nextTick, type App } from 'vue'
import ErpDropdown from './ErpDropdown.vue'
let app: App, root: HTMLDivElement
const flush = async () => {
  await nextTick()
  await nextTick()
}
async function mount(editable = true, preserveTypedOnEnter = false) {
  root = document.createElement('div')
  document.body.append(root)
  app = createApp({
    setup() {
      const value = ref('')
      return () =>
        h('div', [
          h(ErpDropdown, {
            modelValue: value.value,
            'onUpdate:modelValue': v => (value.value = String(v ?? '')),
            options: [
              { value: 'Boss', label: 'Boss' },
              { value: 'Prada', label: 'Prada' },
            ],
            label: 'Marca',
            editable,
            preserveTypedOnEnter,
          }),
          h('output', value.value),
          h('button', { id: 'outside' }, 'Fora'),
        ])
    },
  })
  app.mount(root)
  await flush()
}
afterEach(() => {
  app?.unmount()
  root?.remove()
  vi.restoreAllMocks()
})
it('reveals the current option without stealing focus when reopened by pointer', async () => {
  await mount(false)
  const trigger = root.querySelector<HTMLButtonElement>('.erp-dropdown__value')!
  trigger.click()
  await flush()
  document.querySelector<HTMLButtonElement>('[role=option][value="Prada"]')!.click()
  await flush()
  trigger.focus()
  trigger.click()
  await nextTick()
  const option = document.querySelector<HTMLButtonElement>('[role=option][value="Prada"]')!
  option.scrollIntoView = vi.fn()
  await flush()
  expect(option.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
  expect(document.activeElement).toBe(trigger)
})
it('coalesces external scrolling and resizing, skips menu scroll and cancels pending frames on close', async () => {
  await mount(false)
  const trigger = root.querySelector<HTMLButtonElement>('.erp-dropdown__value')!
  trigger.click()
  await flush()
  const frame = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(42)
  const cancel = vi.spyOn(window, 'cancelAnimationFrame')
  const measure = vi.spyOn(root.querySelector('.erp-dropdown')!, 'getBoundingClientRect')
  document.querySelector('[role=listbox]')!.dispatchEvent(new Event('scroll'))
  expect(frame).not.toHaveBeenCalled()
  window.dispatchEvent(new Event('resize'))
  window.dispatchEvent(new Event('scroll'))
  expect(frame).toHaveBeenCalledTimes(1)
  expect(measure).not.toHaveBeenCalled()
  frame.mock.calls[0]![0](0)
  expect(measure).toHaveBeenCalledTimes(1)
  window.dispatchEvent(new Event('resize'))
  trigger.click()
  await flush()
  expect(cancel).toHaveBeenCalledWith(42)
})
it('commits a tapped option after a mobile blur with no related target', async () => {
  await mount()
  root.querySelector<HTMLButtonElement>('.erp-dropdown__arrow')!.click()
  await flush()
  root
    .querySelector('input')!
    .dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }))
  await flush()
  const option = document.querySelector<HTMLButtonElement>('[role=option]')!
  option.click()
  await flush()
  expect(root.querySelector('output')?.textContent).toBe('Boss')
  expect(document.querySelector('[role=listbox]')).toBeNull()
  expect(root.querySelector<HTMLInputElement>('input')!.value).toBe('Boss')
})
it('allows free text, filters suggestions and isolates keyboard Enter from the parent form', async () => {
  await mount()
  const input = root.querySelector('input')!
  input.value = 'pra'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await flush()
  expect(document.querySelector('[role=option]')?.textContent).toContain('Prada')
  const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
  input.dispatchEvent(event)
  await flush()
  expect(event.defaultPrevented).toBe(true)
  expect(root.querySelector('output')?.textContent).toBe('Prada')
})
it('supports keyboard selection and Escape without closing its parent dialog', async () => {
  await mount(false)
  const trigger = root.querySelector('.erp-dropdown__value')!
  trigger.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
  )
  await nextTick()
  expect(document.activeElement?.getAttribute('role')).toBe('option')
  expect(document.activeElement?.textContent).toContain('Boss')
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
  )
  expect(document.activeElement?.textContent).toContain('Prada')
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  )
  await flush()
  expect(document.querySelector('[role=listbox]')).toBeNull()
  expect(document.activeElement).toBe(trigger)
})
it('keeps the field name and announces the selected value after a choice', async () => {
  await mount(false)
  const trigger = root.querySelector<HTMLButtonElement>('.erp-dropdown__value')!
  const selectedText = () => document.getElementById(trigger.getAttribute('aria-describedby')!)?.textContent
  expect(trigger.getAttribute('aria-label')).toBe('Marca')
  expect(selectedText()).toContain('Marca')
  trigger.click()
  await flush()
  document.querySelector<HTMLButtonElement>('[role=option][value="Prada"]')!.click()
  await flush()
  expect(trigger.getAttribute('aria-label')).toBe('Marca')
  expect(selectedText()).toContain('Prada')
})
it('can preserve a typed substring on Enter while keeping explicit keyboard option selection', async () => {
  await mount(true, true)
  const input = root.querySelector('input')!
  input.value = 'pra'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await flush()
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  await flush()
  expect(root.querySelector('output')?.textContent).toBe('pra')
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
  await flush()
  const focused = document.activeElement as HTMLButtonElement
  expect(focused.getAttribute('role')).toBe('option')
  expect(focused.value).toBe('Boss')
  focused.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
  const selected = document.activeElement as HTMLButtonElement
  expect(selected.value).toBe('Prada')
  selected.click() // Native keyboard activation on the focused option uses the same click handler.
  await flush()
  expect(root.querySelector('output')?.textContent).toBe('Prada')
})
