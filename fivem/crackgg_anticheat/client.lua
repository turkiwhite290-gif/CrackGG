local lastReport = {}
local function signal(code, details, cooldown)
    local now = GetGameTimer()
    if lastReport[code] and now - lastReport[code] < (cooldown or 15000) then return end
    lastReport[code] = now
    TriggerServerEvent('crackgg:clientSignal', code, details)
end

CreateThread(function()
    while true do
        Wait((Config.ClientSampleSeconds or 5) * 1000)
        local ped = PlayerPedId()
        if ped and ped ~= 0 and DoesEntityExist(ped) then
            local hp = GetEntityHealth(ped)
            local armour = GetPedArmour(ped)
            if hp > (Config.MaxHealth or 200) then signal('client_health_anomaly', 'health=' .. hp) end
            if armour > (Config.MaxArmour or 100) then signal('client_armour_anomaly', 'armour=' .. armour) end
            if IsPlayerInvincible(PlayerId()) then signal('client_invincibility_flag', 'IsPlayerInvincible=true', 30000) end
            if IsPedInAnyVehicle(ped, false) then
                local speed = GetEntitySpeed(GetVehiclePedIsIn(ped, false))
                if speed > (Config.MaxVehicleSpeed or 105.0) then
                    signal('client_speed_anomaly', ('speed=%.1f m/s'):format(speed), 10000)
                end
            end
        end
    end
end)
