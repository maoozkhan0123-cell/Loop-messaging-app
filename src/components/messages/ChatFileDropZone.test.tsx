import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChatFileDropZone, useChatFileDropTarget } from './ChatFileDropZone'

function Target({ receive }: { receive: (files: File[]) => void }) {
  useChatFileDropTarget(receive)
  return <input aria-label="Draft" />
}
const file = new File(['report'], 'report.pdf', { type: 'application/pdf' })
const transfer = { types: ['Files'], files: [file], items: [] }
afterEach(cleanup)

describe('chat window file drops', () => {
  it('attaches multiple files dropped on conversation history exactly once', () => {
    const receive = vi.fn()
    render(<ChatFileDropZone><div>History</div><Target receive={receive} /></ChatFileDropZone>)
    fireEvent.dragEnter(screen.getByText('History'), { dataTransfer: { types: ['Files'], files: [] } })
    expect(screen.getByRole('status')).toHaveTextContent('Drop files to attach to this chat')
    const second = new File(['picture'], 'picture.png', { type: 'image/png' })
    expect(fireEvent.drop(screen.getByText('History'), { dataTransfer: { ...transfer, files: [file, second] } })).toBe(false)
    expect(receive).toHaveBeenCalledExactlyOnceWith([file, second])
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('routes a thread drop to the thread instead of the main conversation', () => {
    const main = vi.fn(), thread = vi.fn()
    render(<ChatFileDropZone><div>Main</div><Target receive={main} /><ChatFileDropZone><div>Thread</div><Target receive={thread} /></ChatFileDropZone></ChatFileDropZone>)
    fireEvent.dragEnter(screen.getByText('Main'), { dataTransfer: transfer })
    fireEvent.dragEnter(screen.getByText('Thread'), { dataTransfer: transfer })
    expect(screen.getAllByRole('status')).toHaveLength(1)
    fireEvent.drop(screen.getByText('Thread'), { dataTransfer: transfer })
    expect(thread).toHaveBeenCalledExactlyOnceWith([file])
    expect(main).not.toHaveBeenCalled()
    fireEvent.drop(screen.getByText('Main'), { dataTransfer: transfer })
    expect(main).toHaveBeenCalledExactlyOnceWith([file])
  })

  it('keeps the overlay visible while moving between child elements', () => {
    render(<ChatFileDropZone data-testid="zone"><div>History</div><Target receive={vi.fn()} /></ChatFileDropZone>)
    const zone = screen.getByTestId('zone')
    fireEvent.dragEnter(zone, { dataTransfer: transfer })
    fireEvent.dragEnter(screen.getByText('History'), { dataTransfer: transfer })
    fireEvent.dragLeave(screen.getByText('History'), { dataTransfer: transfer })
    expect(screen.getByRole('status')).toBeInTheDocument()
    fireEvent.dragLeave(zone, { dataTransfer: transfer })
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('clears hover after a drag-over-only sequence or window blur', () => {
    render(<ChatFileDropZone><div>History</div><Target receive={vi.fn()} /></ChatFileDropZone>)
    fireEvent.dragOver(screen.getByText('History'), { dataTransfer: transfer })
    fireEvent.dragLeave(screen.getByText('History'), { dataTransfer: transfer })
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    fireEvent.dragEnter(screen.getByText('History'), { dataTransfer: transfer })
    fireEvent.blur(window)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('preserves normal text dragging and never treats links as files', () => {
    const receive = vi.fn()
    render(<ChatFileDropZone><div>History</div><Target receive={receive} /></ChatFileDropZone>)
    const dataTransfer = { types: ['text/plain', 'text/uri-list'], files: [], items: [{ kind: 'string' }] }
    expect(fireEvent.dragOver(screen.getByText('History'), { dataTransfer })).toBe(true)
    expect(fireEvent.drop(screen.getByText('History'), { dataTransfer })).toBe(true)
    expect(receive).not.toHaveBeenCalled()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('prevents file navigation outside the drop zone and unregisters closed composers', () => {
    const receive = vi.fn()
    const view = render(<ChatFileDropZone><div>History</div><Target receive={receive} /></ChatFileDropZone>)
    expect(fireEvent.drop(document.body, { dataTransfer: transfer })).toBe(false)
    view.rerender(<ChatFileDropZone><div>History</div></ChatFileDropZone>)
    fireEvent.drop(screen.getByText('History'), { dataTransfer: transfer })
    expect(receive).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Open a chat')
    view.rerender(<ChatFileDropZone><div>History</div><Target receive={receive} /></ChatFileDropZone>)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('handles file items when the source does not expose a FileList', () => {
    const receive = vi.fn()
    render(<ChatFileDropZone><div>History</div><Target receive={receive} /></ChatFileDropZone>)
    fireEvent.drop(screen.getByText('History'), { dataTransfer: { types: ['Files'], files: [], items: [{ kind: 'file', getAsFile: () => file }] } })
    expect(receive).toHaveBeenCalledExactlyOnceWith([file])
  })

  it('does not attach files dropped on a different dialog to the background chat', () => {
    const receive = vi.fn()
    render(<ChatFileDropZone><Target receive={receive} /><div role="dialog"><p>Another panel</p></div></ChatFileDropZone>)
    fireEvent.drop(screen.getByText('Another panel'), { dataTransfer: transfer })
    expect(receive).not.toHaveBeenCalled()
  })

  it('rejects folder placeholders while attaching individual files from a mixed drop', () => {
    const receive = vi.fn()
    render(<ChatFileDropZone><div>History</div><Target receive={receive} /></ChatFileDropZone>)
    fireEvent.drop(screen.getByText('History'), { dataTransfer: { types: ['Files'], files: [], items: [
      { kind: 'file', webkitGetAsEntry: () => ({ isDirectory: true }) },
      { kind: 'file', getAsFile: () => file },
    ] } })
    expect(receive).toHaveBeenCalledExactlyOnceWith([file])
    expect(screen.getByRole('alert')).toHaveTextContent('individual files instead of folders')
  })
})
