import 'dotenv/config';
import { REST, Routes, SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';
const commands=[
 new SlashCommandBuilder().setName('licencja').setDescription('Wygeneruj klucz CrackGG (administracja)')
 .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
 .addStringOption(o=>o.setName('typ').setDescription('Czas licencji').setRequired(true).addChoices(
 {name:'7 dni',value:'7d'},{name:'30 dni',value:'30d'},{name:'90 dni',value:'90d'},{name:'180 dni',value:'180d'},{name:'Lifetime',value:'lifetime'}))
 .addIntegerOption(o=>o.setName('ilosc').setDescription('Liczba kluczy').setMinValue(1).setMaxValue(10))
 .addStringOption(o=>o.setName('klient').setDescription('Nazwa klienta').setMaxLength(60)),
 new SlashCommandBuilder().setName('ticket').setDescription('Otwórz prywatny ticket do supportu')
 .addStringOption(o=>o.setName('temat').setDescription('Krótko opisz problem').setRequired(true).setMaxLength(100)),
 new SlashCommandBuilder().setName('ticket-zamknij').setDescription('Zamknij ticket na tym kanale')
 .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
];
if(!process.env.DISCORD_TOKEN||!process.env.DISCORD_CLIENT_ID||!process.env.DISCORD_GUILD_ID) throw new Error('Uzupełnij DISCORD_TOKEN, DISCORD_CLIENT_ID i DISCORD_GUILD_ID.');
const rest=new REST({version:'10'}).setToken(process.env.DISCORD_TOKEN);
await rest.put(Routes.applicationGuildCommands(process.env.DISCORD_CLIENT_ID,process.env.DISCORD_GUILD_ID),{body:commands.map(x=>x.toJSON())});
console.log('Zarejestrowano komendy CrackGG.');
