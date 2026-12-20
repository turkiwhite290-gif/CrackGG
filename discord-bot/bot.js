import 'dotenv/config';
import {
  Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder,
  PermissionFlagsBits, ChannelType
} from 'discord.js';

const required=['DISCORD_TOKEN','DISCORD_CLIENT_ID','DISCORD_GUILD_ID','API_BASE_URL','CRACKGG_BOT_TOKEN'];
for (const k of required) if (!process.env[k]) throw new Error(`Brak ${k} w .env`);
const api=async(path,body,method='POST')=>{
  const r=await fetch(process.env.API_BASE_URL.replace(/\/$/,'')+path,{
    method,headers:{'Content-Type':'application/json','X-CrackGG-Bot-Token':process.env.CRACKGG_BOT_TOKEN},
    body:body?JSON.stringify(body):undefined
  });
  const d=await r.json().catch(()=>({}));
  if(!r.ok) throw new Error(d.error||`API HTTP ${r.status}`);
  return d;
};
const commands=[
  new SlashCommandBuilder().setName('licencja').setDescription('Wygeneruj klucz CrackGG (administracja)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption(o=>o.setName('typ').setDescription('Czas licencji').setRequired(true)
      .addChoices({name:'7 dni',value:'7d'},{name:'30 dni',value:'30d'},{name:'90 dni',value:'90d'},{name:'180 dni',value:'180d'},{name:'Lifetime',value:'lifetime'}))
    .addIntegerOption(o=>o.setName('ilosc').setDescription('Liczba kluczy (1-10)').setMinValue(1).setMaxValue(10))
    .addStringOption(o=>o.setName('klient').setDescription('Nazwa klienta').setMaxLength(60)),
  new SlashCommandBuilder().setName('ticket').setDescription('Otwórz prywatny ticket do supportu')
    .addStringOption(o=>o.setName('temat').setDescription('Krótko opisz problem').setRequired(true).setMaxLength(100)),
  new SlashCommandBuilder().setName('ticket-zamknij').setDescription('Zamknij ticket na tym kanale')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
];
const rest=new REST({version:'10'}).setToken(process.env.DISCORD_TOKEN);
await rest.put(Routes.applicationGuildCommands(process.env.DISCORD_CLIENT_ID,process.env.DISCORD_GUILD_ID),{body:commands.map(c=>c.toJSON())});
const client=new Client({intents:[GatewayIntentBits.Guilds]});
client.once('ready',()=>console.log(`CrackGG bot online: ${client.user.tag}`));
client.on('interactionCreate',async i=>{
  if(!i.isChatInputCommand()) return;
  try {
    if(i.commandName==='licencja'){
      const d=await api('/api/bot/licenses/generate',{
        type:i.options.getString('typ'),count:i.options.getInteger('ilosc')||1,
        customer:i.options.getString('klient')||i.user.tag
      });
      return i.reply({content:`Wygenerowano ${d.keys.length} klucz(e):\n${d.keys.map(k=>`\`${k}\``).join('\n')}`,ephemeral:true});
    }
    if(i.commandName==='ticket'){
      await i.guild.channels.fetch();
      const existing=i.guild.channels.cache.find(c=>c.type===ChannelType.GuildText && c.topic?.includes(`discord-user:${i.user.id}`));
      if(existing) return i.reply({content:`Masz już otwarty ticket: ${existing}`,ephemeral:true});
      const overwrites=[
        {id:i.guild.roles.everyone.id,deny:[PermissionFlagsBits.ViewChannel]},
        {id:i.user.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory]}
      ];
      if(process.env.SUPPORT_ROLE_ID) overwrites.push({id:process.env.SUPPORT_ROLE_ID,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory]});
      overwrites.push({id:client.user.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ManageChannels]});
      const channel=await i.guild.channels.create({
        name:`ticket-${i.user.username.toLowerCase().replace(/[^a-z0-9-]/g,'').slice(0,18)||'user'}`,
        type:ChannelType.GuildText,parent:process.env.TICKET_CATEGORY_ID||undefined,
        permissionOverwrites:overwrites,topic:`discord-user:${i.user.id}`
      });
      const t=await api('/api/bot/tickets',{username:i.user.tag,discord_id:i.user.id,channel_id:channel.id,subject:i.options.getString('temat')});
      await channel.setTopic(`crackgg-ticket:${t.id};discord-user:${i.user.id}`);
      await channel.send({content:`Witaj ${i.user}! Support CrackGG przyjął zgłoszenie **#${t.id}**.\n**Temat:** ${i.options.getString('temat')}\nOpisz dokładnie problem. Moderator zamknie ticket komendą \`/ticket-zamknij\`.`});
      return i.reply({content:`Ticket utworzony: ${channel}`,ephemeral:true});
    }
    if(i.commandName==='ticket-zamknij'){
      const match=i.channel?.topic?.match(/crackgg-ticket:(\d+)/);
      if(!match) return i.reply({content:'Ta komenda działa tylko na kanale ticketa CrackGG.',ephemeral:true});
      const id=Number(match[1]);
      await api(`/api/bot/tickets/${id}/close`,{},'PATCH');
      await i.channel.setName(`closed-${i.channel.name}`.slice(0,90));
      await i.channel.permissionOverwrites.edit(i.guild.roles.everyone.id,{ViewChannel:false}).catch(()=>{});
      await i.channel.send('Ticket został zamknięty. Kanał zostanie zachowany do historii.');
      return i.reply({content:`Zamknięto ticket #${id}.`,ephemeral:true});
    }
  } catch(e) {
    const msg=`Błąd: ${e.message}`.slice(0,1800);
    if(i.replied||i.deferred) await i.followUp({content:msg,ephemeral:true}).catch(()=>{});
    else await i.reply({content:msg,ephemeral:true}).catch(()=>{});
  }
});
await client.login(process.env.DISCORD_TOKEN);
