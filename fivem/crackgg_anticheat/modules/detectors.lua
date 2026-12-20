CrackGG = CrackGG or {}
CrackGG.Windows = { entities = {}, explosions = {}, client = {} }

local function now() return os.time() end
local function bump(bucket, key, window)
    local t = now()
    local item = bucket[key]
    if not item or (t - item.started) > window then
        item = { started = t, count = 0 }
        bucket[key] = item
    end
    item.count = item.count + 1
    return item.count
end

function CrackGG.Count(bucket, key, window)
    return bump(bucket, tostring(key), window)
end

function CrackGG.IsBlacklistedWeapon(hash)
    for _, v in ipairs(Config.BlacklistedWeapons or {}) do
        if tonumber(v) == tonumber(hash) then return true end
    end
    return false
end
