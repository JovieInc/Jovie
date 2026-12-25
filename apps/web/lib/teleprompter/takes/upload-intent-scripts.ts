/** Atomic Redis transitions for quota accounting and one-time upload intents. */
export const RESERVE_UPLOAD_INTENT_SCRIPT = `
local bytes = tonumber(redis.call('HGET', KEYS[2], 'bytes') or '0')
local objects = tonumber(redis.call('HGET', KEYS[2], 'objects') or '0')
local pending = tonumber(redis.call('HGET', KEYS[2], 'pending') or '0')
if pending >= tonumber(ARGV[5]) then return 4 end
if objects >= tonumber(ARGV[4]) then return 3 end
local requested = tonumber(ARGV[3])
if bytes + requested > tonumber(ARGV[2]) then return 2 end
if redis.call('EXISTS', KEYS[1]) == 1 then return 5 end
redis.call('SET', KEYS[1], ARGV[1])
redis.call('HINCRBY', KEYS[2], 'bytes', requested)
redis.call('HINCRBY', KEYS[2], 'objects', 1)
redis.call('HINCRBY', KEYS[2], 'pending', 1)
redis.call('ZADD', KEYS[3], ARGV[6], ARGV[7])
redis.call('ZADD', KEYS[4], ARGV[6], ARGV[7])
return 1
`;

export const ISSUE_UPLOAD_INTENT_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local intent = cjson.decode(raw)
if intent.ownerId ~= ARGV[1] or intent.pathname ~= ARGV[2] then return 0 end
if intent.status ~= 'pending' or tonumber(intent.expiresAt) <= tonumber(ARGV[3]) then return 0 end
intent.status = 'issued'
intent.issuedAt = tonumber(ARGV[3])
intent.updatedAt = tonumber(ARGV[3])
redis.call('SET', KEYS[1], cjson.encode(intent))
return 1
`;

export const BIND_UPLOAD_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local intent = cjson.decode(raw)
if intent.ownerId ~= ARGV[1] or intent.status ~= 'issued' then return 0 end
local expiresAt = math.max(tonumber(intent.expiresAt), tonumber(ARGV[2]))
intent.expiresAt = expiresAt
intent.uploadId = ARGV[4]
intent.updatedAt = tonumber(ARGV[3])
redis.call('SET', KEYS[1], cjson.encode(intent))
redis.call('ZADD', KEYS[2], expiresAt, intent.id)
redis.call('ZADD', KEYS[3], expiresAt, intent.id)
return 1
`;

export const MARK_UPLOAD_STORED_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local intent = cjson.decode(raw)
if intent.ownerId ~= ARGV[1] or intent.takeId ~= ARGV[2] then return 0 end
local size = tonumber(ARGV[3])
if intent.status == 'consumed' then
  if tonumber(intent.actualBytes) == size then return 1 else return 0 end
end
if tonumber(intent.expiresAt) <= tonumber(ARGV[4]) then return 0 end
if intent.status ~= 'issued' and intent.status ~= 'uploaded' then return 0 end
if intent.status == 'uploaded' and tonumber(intent.actualBytes) ~= size then return 0 end
redis.call('HINCRBY', KEYS[2], 'bytes', size - tonumber(intent.accountedBytes))
intent.status = 'uploaded'
intent.accountedBytes = size
intent.actualBytes = size
intent.updatedAt = tonumber(ARGV[4])
redis.call('SET', KEYS[1], cjson.encode(intent))
return 1
`;

export const FINALIZE_UPLOAD_INTENT_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local intent = cjson.decode(raw)
if intent.ownerId ~= ARGV[1] then return 0 end
if intent.status == 'consumed' then return 1 end
if intent.status ~= 'uploaded' then return 0 end
intent.status = 'consumed'
intent.updatedAt = tonumber(ARGV[2])
redis.call('SET', KEYS[1], cjson.encode(intent))
redis.call('HINCRBY', KEYS[2], 'pending', -1)
redis.call('ZREM', KEYS[3], intent.id)
redis.call('ZREM', KEYS[4], intent.id)
return 1
`;

export const RELEASE_UPLOAD_INTENT_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 1 end
local intent = cjson.decode(raw)
if intent.ownerId ~= ARGV[1] then return 0 end
if intent.status == 'deleted' then return 1 end
if intent.status ~= 'consumed' then return 0 end
intent.status = 'deleted'
intent.updatedAt = tonumber(ARGV[2])
redis.call('SET', KEYS[1], cjson.encode(intent))
redis.call('ZADD', KEYS[3], intent.expiresAt, intent.id)
redis.call('ZADD', KEYS[4], intent.expiresAt, intent.id)
return 1
`;

export const CLAIM_EXPIRED_UPLOAD_INTENTS_SCRIPT = `
local ids = redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', ARGV[1], 'LIMIT', 0, ARGV[3])
local claimed = {}
for _, id in ipairs(ids) do
  local key = ARGV[4] .. id
  local raw = redis.call('GET', key)
  if not raw then
    redis.call('ZREM', KEYS[1], id)
  else
    local intent = cjson.decode(raw)
    local stale = intent.status == 'cleaning' and tonumber(intent.updatedAt) <= tonumber(ARGV[2])
    local expirable = intent.status == 'pending' or intent.status == 'issued' or intent.status == 'uploaded' or intent.status == 'deleted'
    if stale or (expirable and tonumber(intent.expiresAt) <= tonumber(ARGV[1])) then
      if intent.status ~= 'cleaning' then intent.cleanupFromStatus = intent.status end
      intent.status = 'cleaning'
      intent.updatedAt = tonumber(ARGV[1])
      local encoded = cjson.encode(intent)
      redis.call('SET', key, encoded)
      table.insert(claimed, encoded)
    end
  end
end
return claimed
`;

export const FINALIZE_EXPIRED_UPLOAD_INTENT_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 1 end
local intent = cjson.decode(raw)
if intent.status ~= 'cleaning' then return 0 end
redis.call('HINCRBY', KEYS[2], 'bytes', -tonumber(intent.accountedBytes))
redis.call('HINCRBY', KEYS[2], 'objects', -1)
if intent.cleanupFromStatus ~= 'deleted' then
  redis.call('HINCRBY', KEYS[2], 'pending', -1)
end
redis.call('DEL', KEYS[1])
redis.call('ZREM', KEYS[3], intent.id)
redis.call('ZREM', KEYS[4], intent.id)
return 1
`;
