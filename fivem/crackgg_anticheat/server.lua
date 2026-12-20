local function logDebug(msg)
    if Config.Debug then print('^5[CrackGG]^7 ' .. tostring(msg)) end
end

local function report(data)
    data.license_key = Config.LicenseKey
    data.server_name = Config.ServerName
    PerformHttpRequest(Config.ApiBase .. '/api/fivem/detection', function(code, body)
        if code ~= 201 then logDebug('Detection API HTTP ' .. tostring(code) .. ': ' .. tostring(body)) end
    end, 'POST', json.encode(data), {
        ['Content-Type'] = 'application/json',
        ['X-FiveM-Token'] = Config.IngestToken
    })
end

local function heartbeat()
    local players = #GetPlayers()
    PerformHttpRequest(Config.ApiBase .. '/api/fivem/heartbeat', function(code, body)
        if code == 200 then logDebug('Heartbeat OK')
        else print('^1[CrackGG]^7 Heartbeat/licencja API error HTTP ' .. tostring(code) .. ': ' .. tostring(body)) end
    end, 'POST', json.encode({
        license_key = Config.LicenseKey,
        server_name = Config.ServerName,
        hostname = GetConvar('sv_hostname', Config.ServerName),
        players = players,
        version = '1.1.0'
    }), {
        ['Content-Type'] = 'application/json',
        ['X-FiveM-Token'] = Config.IngestToken
    })
end

CreateThread(function()
    Wait(5000)
    heartbeat()
    while true do Wait((Config.HeartbeatSeconds or 60) * 1000); heartbeat() end
end)

-- Client-side telemetry is untrusted. It is logged for moderator review only.
RegisterNetEvent('crackgg:clientSignal', function(code, details)
    local src = source
    if type(code) ~= 'string' or #code > 64 or type(details) ~= 'string' or #details > 180 then return end
    local count = CrackGG.Count(CrackGG.Windows.client, src, 60)
    if count > 12 then return end
    report({
        player_id = src,
        player_name = GetPlayerName(src) or ('ID ' .. src),
        identifier = GetPlayerIdentifier(src, 0) or '',
        detector = code,
        severity = 'low',
        details = '[telemetria klienta – wymaga weryfikacji] ' .. details
    })
end)

-- Server-side explosion burst heuristic. It is not a blanket explosion ban.
AddEventHandler('explosionEvent', function(sender, ev)
    if not sender or sender <= 0 then return end
    local n = CrackGG.Count(CrackGG.Windows.explosions, sender, Config.ExplosionBurstWindow or 10)
    if n > (Config.ExplosionBurstLimit or 8) then
        report({player_id=sender, player_name=GetPlayerName(sender) or ('ID '..sender),
            identifier=GetPlayerIdentifier(sender,0) or '', detector='explosion_burst',
            severity='high', details='Explosion events in window: '..n})
        if Config.BlockExplosionSpam then CancelEvent() end
    end
end)

-- Entity burst heuristic. A high count may be legitimate on busy servers; tune threshold.
AddEventHandler('entityCreating', function(entity)
    local owner = NetworkGetEntityOwner(entity)
    if not owner or owner <= 0 then return end
    local n = CrackGG.Count(CrackGG.Windows.entities, owner, Config.EntityBurstWindow or 10)
    if n > (Config.EntityBurstLimit or 35) then
        report({player_id=owner, player_name=GetPlayerName(owner) or ('ID '..owner),
            identifier=GetPlayerIdentifier(owner,0) or '', detector='entity_spawn_burst',
            severity='medium', details='Entity creates in window: '..n})
        if Config.BlockEntityBurst then CancelEvent() end
    end
end)

-- Optional server-enforced weapon deny-list; empty by default.
AddEventHandler('weaponDamageEvent', function(sender, data)
    if not sender or sender <= 0 or type(data) ~= 'table' then return end
    if CrackGG.IsBlacklistedWeapon(data.weaponType) then
        report({player_id=sender, player_name=GetPlayerName(sender) or ('ID '..sender),
            identifier=GetPlayerIdentifier(sender,0) or '', detector='blacklisted_weapon',
            severity='critical', details='Blocked weapon hash: '..tostring(data.weaponType)})
        CancelEvent()
    end
end)

AddEventHandler('playerDropped', function()
    local src = source
    CrackGG.Windows.entities[src] = nil
    CrackGG.Windows.explosions[src] = nil
    CrackGG.Windows.client[src] = nil
end)

print('^5[CrackGG]^7 Anticheat telemetry started. Tune thresholds for your server.')
