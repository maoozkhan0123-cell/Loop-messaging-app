begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

alter table public.messages add column if not exists is_forwarded boolean not null default false;
create table if not exists public.message_forward_requests (
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  source_message_id uuid not null,
  target_channel_id uuid not null,
  message_id uuid not null references public.messages(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(user_id, request_id)
);
alter table public.message_forward_requests enable row level security;
create index if not exists message_forward_requests_message_idx on public.message_forward_requests(message_id);
revoke all on public.message_forward_requests from public, anon, authenticated;
grant all on public.message_forward_requests to service_role;

-- Only the authenticated server route may supply an actor and copied object keys.
-- Message + attachments + retry record commit together. Source text and file
-- metadata always come from the database, never from the forwarding client.
create or replace function public.forward_message(
  p_actor_id uuid, p_source_message_id uuid, p_target_channel_id uuid,
  p_request_id uuid, p_copies jsonb default '[]'::jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_source public.messages%rowtype;
  v_previous public.message_forward_requests%rowtype;
  v_message_id uuid;
  v_attachment public.attachments%rowtype;
  v_key text;
  v_count integer;
begin
  if p_actor_id is null or p_request_id is null then raise exception 'Authentication required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor_id::text || ':' || p_request_id::text,0));
  if not exists(select 1 from public.channel_members cm join public.channels c on c.id=cm.channel_id
    where cm.user_id=p_actor_id and cm.channel_id=p_target_channel_id and c.archived_at is null) then
    raise exception 'Destination is unavailable' using errcode='42501';
  end if;
  select * into v_previous from public.message_forward_requests where user_id=p_actor_id and request_id=p_request_id;
  if found then
    if v_previous.source_message_id<>p_source_message_id or v_previous.target_channel_id<>p_target_channel_id then
      raise exception 'Request already used for another message' using errcode='22023';
    end if;
    return v_previous.message_id;
  end if;
  select * into v_source from public.messages where id=p_source_message_id and deleted_at is null for share;
  if not found or not exists(select 1 from public.channel_members where user_id=p_actor_id and channel_id=v_source.channel_id) then
    raise exception 'Source message is unavailable' using errcode='42501';
  end if;
  if jsonb_typeof(p_copies) is distinct from 'array' or jsonb_array_length(p_copies)>20 then
    raise exception 'Invalid attachments' using errcode='22023';
  end if;
  select count(*) into v_count from public.attachments where message_id=p_source_message_id;
  if v_count<>jsonb_array_length(p_copies) then raise exception 'Attachments changed; please retry' using errcode='22023'; end if;
  if nullif(btrim(v_source.body),'') is null and v_count=0 then raise exception 'Message is empty' using errcode='22023'; end if;
  insert into public.messages(channel_id,user_id,parent_id,body,is_forwarded)
    values(p_target_channel_id,p_actor_id,null,v_source.body,true) returning id into v_message_id;
  for v_attachment in select * from public.attachments where message_id=p_source_message_id for share loop
    select count(*),min(item->>'object_key') into v_count,v_key from jsonb_array_elements(p_copies) item
      where item->>'attachment_id'=v_attachment.id::text;
    if v_count<>1 or v_key is null or v_key not like p_actor_id::text || '/forwards/' || p_request_id::text || '/%'
      or v_key like '%..%' then raise exception 'Invalid attachment copy' using errcode='22023'; end if;
    if not exists(select 1 from storage.objects where bucket_id='attachments' and name=v_key) then
      raise exception 'Attachment copy is missing' using errcode='22023';
    end if;
    insert into public.attachments(message_id,uploader_id,object_key,file_name,mime_type,size_bytes)
      values(v_message_id,p_actor_id,v_key,v_attachment.file_name,v_attachment.mime_type,v_attachment.size_bytes);
  end loop;
  insert into public.message_forward_requests(user_id,request_id,source_message_id,target_channel_id,message_id)
    values(p_actor_id,p_request_id,p_source_message_id,p_target_channel_id,v_message_id);
  update public.channel_members set last_read_at=now() where channel_id=p_target_channel_id and user_id=p_actor_id;
  return v_message_id;
end;
$$;
revoke all on function public.forward_message(uuid,uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.forward_message(uuid,uuid,uuid,uuid,jsonb) to service_role;
notify pgrst, 'reload schema';
commit;
