import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
const {PGlite}=await import(process.env.PGLITE_MODULE?pathToFileURL(process.env.PGLITE_MODULE).href:'@electric-sql/pglite')
const db=new PGlite()
const id=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`
let checks=0
const equal=(a,b)=>{assert.deepEqual(a,b);checks++}
const rejects=async(promise,pattern)=>{await assert.rejects(promise,pattern);checks++}
const forward=(actor=1,source=20,target=11,request=30,copies=[])=>db.query('select forward_message($1,$2,$3,$4,$5::jsonb) as id',[id(actor),id(source),id(target),id(request),JSON.stringify(copies)])
try{
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    create schema storage; create table storage.objects(bucket_id text,name text);
    create table public.channels(id uuid primary key,archived_at timestamptz);
    create table public.channel_members(channel_id uuid,user_id uuid,last_read_at timestamptz,primary key(channel_id,user_id));
    create table public.messages(id uuid primary key default gen_random_uuid(),channel_id uuid,user_id uuid,parent_id uuid,body text,deleted_at timestamptz);
    create table public.attachments(id uuid primary key default gen_random_uuid(),message_id uuid references public.messages(id),uploader_id uuid,object_key text,file_name text,mime_type text,size_bytes bigint);`)
  await db.exec(await readFile(new URL('../migrations/023_forward_messages.sql',import.meta.url),'utf8'))
  await db.query('insert into auth.users values($1),($2),($3)',[id(1),id(2),id(3)])
  await db.query('insert into channels values($1,null),($2,null),($3,now())',[id(10),id(11),id(12)])
  await db.query('insert into channel_members(channel_id,user_id) values($1,$3),($2,$3),($1,$4),($2,$5),($6,$3)',[id(10),id(11),id(1),id(2),id(3),id(12)])
  await db.query('insert into messages(id,channel_id,user_id,body) values($1,$2,$3,$4)',[id(20),id(10),id(2),'Original message'])
  const result=(await forward()).rows[0].id
  const message=(await db.query('select channel_id,user_id,parent_id,body,is_forwarded from messages where id=$1',[result])).rows[0]
  equal(message,{channel_id:id(11),user_id:id(1),parent_id:null,body:'Original message',is_forwarded:true})
  equal((await forward()).rows[0].id,result)
  equal((await db.query('select count(*)::int as n from message_forward_requests')).rows[0].n,1)
  await rejects(forward(1,20,10,30),/already used/)
  await rejects(forward(2,20,11,31),/Destination/)
  await rejects(forward(3,20,11,31),/Source/)
  await rejects(forward(1,20,12,31),/Destination/)
  await db.query('update messages set deleted_at=now() where id=$1',[id(20)])
  await rejects(forward(1,20,11,31),/Source/)
  equal((await forward()).rows[0].id,result) // Retry still recovers an earlier successful forward.
  await db.query('update messages set deleted_at=null,body=null,parent_id=$2 where id=$1',[id(20),id(99)])
  await rejects(forward(1,20,11,31),/empty/)
  await db.query('insert into attachments(id,message_id,uploader_id,object_key,file_name,mime_type,size_bytes) values($1,$2,$3,$4,$5,$6,$7)',[id(40),id(20),id(2),'original/key','photo.png','image/png',100])
  const key=`${id(1)}/forwards/${id(31)}/attempt/${id(40)}`
  const copies=[{attachment_id:id(40),object_key:key}]
  await rejects(forward(1,20,11,31,[]),/Attachments changed/)
  await rejects(forward(1,20,11,31,copies),/copy is missing/)
  equal((await db.query('select count(*)::int as n from messages')).rows[0].n,2) // Failed attachment checks rolled back the message insert.
  await db.query('insert into storage.objects values($1,$2)',['attachments',key])
  const withFile=(await forward(1,20,11,31,copies)).rows[0].id
  const file=(await db.query('select uploader_id,object_key,file_name,mime_type,size_bytes::int from attachments where message_id=$1',[withFile])).rows[0]
  equal(file,{uploader_id:id(1),object_key:key,file_name:'photo.png',mime_type:'image/png',size_bytes:100})
  equal((await db.query('select parent_id from messages where id=$1',[withFile])).rows[0].parent_id,null)
  await db.query('delete from attachments where message_id=$1',[id(20)])
  equal((await db.query('select count(*)::int as n from attachments where message_id=$1',[withFile])).rows[0].n,1)
  await db.exec('set role authenticated')
  await rejects(forward(),/permission denied/)
  await rejects(db.query('select * from message_forward_requests'),/permission denied/)
  console.log(`${checks} forwarding database assertions passed`)
}finally{await db.close()}
