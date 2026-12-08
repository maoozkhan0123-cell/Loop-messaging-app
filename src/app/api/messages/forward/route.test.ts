import {beforeEach,describe,expect,it,vi} from 'vitest'
const mocks=vi.hoisted(()=>{
  type Result={data:unknown;error:unknown}
  const state={getUser:vi.fn(),rpc:vi.fn(),copy:vi.fn(),remove:vi.fn(),clientReads:[] as Result[],adminReads:[] as Result[]}
  function query(queue:Result[],table:string){
    let ambiguous=false
    const chain={select:(selection:string)=>{ambiguous=table==='messages'&&selection.includes('profiles(');return chain},eq:()=>chain,is:()=>chain,maybeSingle:()=>Promise.resolve(ambiguous?{data:null,error:{code:'PGRST201'}}:queue.shift()??{data:null,error:null}),then:(resolve:(value:Result)=>unknown)=>Promise.resolve(queue.shift()??{data:null,error:null}).then(resolve)}
    return chain
  }
  return {...state,clientFrom:vi.fn((table:string)=>query(state.clientReads,table)),adminFrom:vi.fn((table:string)=>query(state.adminReads,table))}
})
vi.mock('@/lib/supabase/server',()=>({createClient:async()=>({auth:{getUser:mocks.getUser},from:mocks.clientFrom})}))
vi.mock('@/lib/supabase/admin',()=>({createAdminClient:()=>({from:mocks.adminFrom,rpc:mocks.rpc,storage:{from:()=>({copy:mocks.copy,remove:mocks.remove})}})}))
import {POST} from './route'
const id=(n:number)=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const input={messageId:id(20),channelId:id(11),requestId:id(30)}
const ok=(data:unknown)=>({data,error:null})
const attachment={id:id(40),object_key:'source/private-file',file_name:'file.pdf',mime_type:'application/pdf',size_bytes:10}
const source={id:id(20),channel_id:id(10),body:'Server text',attachments:[attachment]}
const forwarded={id:id(21),channel_id:id(11),body:'Server text',is_forwarded:true,attachments:[attachment]}
const request=(body:unknown=input,origin='https://loop.test')=>new Request('https://loop.test/api/messages/forward',{method:'POST',headers:{'Content-Type':'application/json',origin},body:JSON.stringify(body)})
beforeEach(()=>{
  vi.clearAllMocks();mocks.clientReads.length=0;mocks.adminReads.length=0
  mocks.getUser.mockResolvedValue({data:{user:{id:id(1)}},error:null})
  mocks.clientReads.push(ok({channel_id:id(11),channels:{archived_at:null}}),ok(source),ok({channel_id:id(10)}),ok(forwarded),ok({id:id(1),display_name:'Sender'}))
  mocks.adminReads.push(ok(null),ok([{object_key:`${id(1)}/forwards/${id(30)}/another-attempt/${id(40)}`}]))
  mocks.copy.mockResolvedValue({error:null});mocks.remove.mockResolvedValue({error:null});mocks.rpc.mockResolvedValue({data:id(21),error:null})
})
describe('forwarding API authorization and delivery',()=>{
  it('requires authentication before reading messages',async()=>{
    mocks.getUser.mockResolvedValue({data:{user:null},error:null})
    expect((await POST(request())).status).toBe(401)
    expect(mocks.clientFrom).not.toHaveBeenCalled()
  })
  it('rejects cross-origin requests',async()=>{
    expect((await POST(request(input,'https://evil.test'))).status).toBe(403)
    expect(mocks.getUser).not.toHaveBeenCalled()
  })
  it.each([null,{...input,messageId:'invalid'}, {...input,requestId:42}])('rejects malformed identifiers %j',async(body)=>{
    expect((await POST(request(body))).status).toBe(400)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it('does not copy files for an inaccessible destination',async()=>{
    mocks.clientReads[0]=ok(null)
    expect((await POST(request())).status).toBe(403)
    expect(mocks.copy).not.toHaveBeenCalled()
  })
  it('requires source membership, even if RLS exposes a public message',async()=>{
    mocks.clientReads[2]=ok(null)
    expect((await POST(request())).status).toBe(403)
    expect(mocks.copy).not.toHaveBeenCalled()
  })
  it('rejects deleted or missing source messages',async()=>{
    mocks.clientReads[1]=ok(null)
    expect((await POST(request())).status).toBe(404)
  })
  it('uses verified identity and copies server-selected files before the atomic RPC',async()=>{
    mocks.clientReads[0]=ok({channel_id:id(11),channels:[{archived_at:null}]})
    const response=await POST(request({...input,actorId:id(2),body:'Forged',attachments:[{object_key:'forged'}]}))
    expect(response.status).toBe(200)
    expect(mocks.copy).toHaveBeenCalledWith('source/private-file',expect.stringContaining(`${id(1)}/forwards/${id(30)}/`))
    expect(mocks.rpc).toHaveBeenCalledWith('forward_message',expect.objectContaining({p_actor_id:id(1),p_source_message_id:id(20),p_target_channel_id:id(11),p_request_id:id(30)}))
    expect(mocks.rpc.mock.calls[0][1]).not.toHaveProperty('body')
    expect((await response.json()).message.id).toBe(id(21))
  })
  it('does not create a message if any file copy fails',async()=>{
    mocks.copy.mockResolvedValue({error:{message:'copy failed'}})
    expect((await POST(request())).status).toBe(502)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it('cleans its own copies when PostgreSQL confirms rollback',async()=>{
    mocks.rpc.mockResolvedValue({data:null,error:{code:'42501'}})
    expect((await POST(request())).status).toBe(403)
    expect(mocks.remove).toHaveBeenCalledWith([mocks.copy.mock.calls[0][1]])
  })
  it('preserves copies when the RPC result is uncertain',async()=>{
    mocks.rpc.mockResolvedValue({data:null,error:{message:'network error'}})
    expect((await POST(request())).status).toBe(503)
    expect(mocks.remove).not.toHaveBeenCalled()
  })
  it('recovers a committed request without copying or sending again',async()=>{
    mocks.adminReads[0]=ok({message_id:id(21),source_message_id:id(20),target_channel_id:id(11)})
    mocks.clientReads.splice(1,3,ok(forwarded))
    expect((await POST(request())).status).toBe(200)
    expect(mocks.copy).not.toHaveBeenCalled();expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it('refuses a request id reused for another destination or source',async()=>{
    mocks.adminReads[0]=ok({message_id:id(21),source_message_id:id(99),target_channel_id:id(11)})
    expect((await POST(request())).status).toBe(409)
    expect(mocks.copy).not.toHaveBeenCalled()
  })
  it('loads the sender independently when the schema has ambiguous profile relationships',async()=>{
    const response=await POST(request())
    expect(response.status).toBe(200)
    expect((await response.json()).message.profiles.display_name).toBe('Sender')
    expect(mocks.clientFrom).toHaveBeenCalledWith('profiles')
  })
  it('acknowledges a committed forward even if the message read fails',async()=>{
    mocks.clientReads[3]={data:null,error:{code:'PGRST000'}}
    const response=await POST(request())
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({success:true,messageId:id(21),channelId:id(11),message:null})
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
  })
  it('does not turn an optional profile failure into a forwarding failure',async()=>{
    mocks.clientReads[4]={data:null,error:{code:'42501'}}
    const response=await POST(request())
    expect(response.status).toBe(200)
    expect((await response.json()).message.id).toBe(id(21))
  })
  it('recovers a saved request during a read outage without sending again',async()=>{
    mocks.adminReads[0]=ok({message_id:id(21),source_message_id:id(20),target_channel_id:id(11)})
    mocks.clientReads.splice(1,4,{data:null,error:{code:'PGRST000'}},ok(null))
    const response=await POST(request())
    expect(response.status).toBe(200)
    expect((await response.json()).messageId).toBe(id(21))
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})
