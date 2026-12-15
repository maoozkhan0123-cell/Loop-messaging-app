-- Keep the attachments bucket in sync with the message and Files upload limits.
update storage.buckets
set file_size_limit = 52428800
where id = 'attachments';
