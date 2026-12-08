import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react'
import {QueryClient,QueryClientProvider} from '@tanstack/react-query'
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest'
import type {Message} from '@/types/database'
const mocks=vi.hoisted(()=>({toast:vi.fn()}))
vi.mock('@/hooks/useChannels',()=>({useChannels:()=>({data:[{id:'target',name:'Design',type:'public',archived_at:null},{id:'dm',type:'dm',archived_at:null,other_member:{display_name:'Hammad'}},{id:'old',name:'Archived',type:'public',archived_at:'2026-01-01'}],isLoading:false,isError:false})}))
vi.mock('@/components/ui/Toaster',()=>({useToast:()=>({toast:mocks.toast})}))
import {ForwardMessageDialog} from './ForwardMessageDialog'
const message={id:'source',body:'Important update',attachments:[]} as unknown as Message
const setup=()=>{
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}})
  const close=vi.fn()
  client.setQueryData(['messages','target',null],{pages:[[]],pageParams:[null]})
  render(<QueryClientProvider client={client}><ForwardMessageDialog message={message} onClose={close}/></QueryClientProvider>)
  return {client,close}
}
beforeEach(()=>vi.clearAllMocks())
afterEach(()=>{cleanup();vi.unstubAllGlobals()})
describe('message forwarding dialog',()=>{
  it('searches destinations and excludes archived conversations',()=>{
    setup()
    expect(screen.getByRole('button',{name:'Forward'})).toBeDisabled()
    expect(screen.queryByText('# Archived')).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Search conversations'),{target:{value:'hammad'}})
    expect(screen.getByRole('button',{name:'Hammad'})).toBeInTheDocument()
    expect(screen.queryByRole('button',{name:'# Design'})).not.toBeInTheDocument()
  })
  it('keeps the same request id after a failed response to prevent duplicate forwards',async()=>{
    const fetcher=vi.fn().mockResolvedValueOnce({ok:false,json:async()=>({error:'Please retry'})}).mockResolvedValueOnce({ok:true,json:async()=>({message:{...message,id:'forwarded',channel_id:'target',is_forwarded:true}})})
    vi.stubGlobal('fetch',fetcher)
    const {client,close}=setup()
    fireEvent.click(screen.getByRole('button',{name:'# Design'}));fireEvent.click(screen.getByRole('button',{name:'Forward'}))
    await screen.findByRole('alert')
    expect(close).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button',{name:'Forward'}))
    await waitFor(()=>expect(close).toHaveBeenCalledTimes(1))
    expect(JSON.parse(fetcher.mock.calls[0][1].body).requestId).toBe(JSON.parse(fetcher.mock.calls[1][1].body).requestId)
    expect(client.getQueryData<{pages:Message[][]}>(['messages','target',null])?.pages[0][0].id).toBe('forwarded')
  })
  it('prevents double clicks and closing while the forward is pending',async()=>{
    let resolve!: (response:unknown)=>void
    const fetcher=vi.fn(()=>new Promise(done=>{resolve=done}))
    vi.stubGlobal('fetch',fetcher)
    const {close}=setup()
    fireEvent.click(screen.getByRole('button',{name:'# Design'}))
    const button=screen.getByRole('button',{name:'Forward'})
    fireEvent.click(button);fireEvent.click(button)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(screen.getByLabelText('Close forwarding')).toBeDisabled()
    expect(close).not.toHaveBeenCalled()
    await act(async()=>resolve({ok:false,json:async()=>({error:'Offline'})}))
  })
  it('closes successfully and refreshes the chat when a saved forward has no enrichment',async()=>{
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,json:async()=>({success:true,messageId:'saved-message',channelId:'target',message:null})}))
    const {client,close}=setup()
    const invalidate=vi.spyOn(client,'invalidateQueries')
    fireEvent.click(screen.getByRole('button',{name:'# Design'}))
    fireEvent.click(screen.getByRole('button',{name:'Forward'}))
    await waitFor(()=>expect(close).toHaveBeenCalledTimes(1))
    expect(invalidate).toHaveBeenCalledWith({queryKey:['messages','target']})
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
