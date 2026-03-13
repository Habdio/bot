require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const { exec } = require('child_process');
const { Client, GatewayIntentBits, SlashCommandBuilder, REST, Routes } = require('discord.js');
const axios = require('axios');
const fs = require('fs');

const app = express();
const port = process.env.PORT || 3000;

// Middleware
app.use(cors({
    origin: process.env.FRONTEND_URL || '*',
    credentials: true
}));
app.use(express.json());


// ==========================================
// Serve all frontend files
// ==========================================
const WEBSITE_ROOT = path.join(__dirname, '..');

app.use('/main', express.static(path.join(WEBSITE_ROOT, 'MAIN PAGE')));
app.use('/MAIN%20PAGE', express.static(path.join(WEBSITE_ROOT, 'MAIN PAGE')));
app.use('/quiz', express.static(path.join(WEBSITE_ROOT, 'BOT')));
app.use('/BOT', express.static(path.join(WEBSITE_ROOT, 'BOT')));
app.use('/rules', express.static(path.join(WEBSITE_ROOT, 'RULES')));
app.use('/RULES', express.static(path.join(WEBSITE_ROOT, 'RULES')));
app.use('/tutorials', express.static(path.join(WEBSITE_ROOT, 'TUTORIALS')));
app.use('/TUTORIALS', express.static(path.join(WEBSITE_ROOT, 'TUTORIALS')));
app.use('/logo', express.static(path.join(WEBSITE_ROOT, 'logo')));

app.get(['/', '/index.html'], (req, res) => {
    res.redirect('/main/index.html');
});

// ==========================================
// Discord OAuth2 Routes
// ==========================================
const CLIENT_ID = process.env.DISCORD_CLIENT_ID;
const CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET;
const REDIRECT_URI = process.env.DISCORD_REDIRECT_URI;

app.get('/api/auth/discord/login', (req, res) => {
    const url = `https://discord.com/api/oauth2/authorize?client_id=${CLIENT_ID}&redirect_uri=${encodeURIComponent(REDIRECT_URI)}&response_type=code&scope=identify%20guilds.join`;
    res.redirect(url);
});

app.get('/api/auth/discord/callback', async (req, res) => {
    const { code } = req.query;
    if (!code) return res.send('No code provided.');

    try {
        // Exchange Code for Access Token
        const tokenResponse = await axios.post('https://discord.com/api/oauth2/token', new URLSearchParams({
            client_id: CLIENT_ID,
            client_secret: CLIENT_SECRET,
            grant_type: 'authorization_code',
            code: code,
            redirect_uri: REDIRECT_URI,
        }), {
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
        });

        const accessToken = tokenResponse.data.access_token;

        // Fetch User Info
        const userResponse = await axios.get('https://discord.com/api/users/@me', {
            headers: { Authorization: `Bearer ${accessToken}` }
        });

        const userData = userResponse.data;

        // Redirect to quiz with user data
        const FRONTEND_URL = process.env.FRONTEND_URL || '';
        res.redirect(`${FRONTEND_URL}/BOT/index.html?id=${userData.id}&username=${userData.username}&avatar=${userData.avatar}`);


    } catch (error) {
        console.error('OAuth Callback Error:', error.response?.data || error.message);
        res.status(500).send('Authentication failed.');
    }
});

// ==========================================
// Load Environment Variables
// ==========================================
const BOT_TOKEN = process.env.DISCORD_BOT_TOKEN;
const GUILD_ID = process.env.DISCORD_GUILD_ID;
const ROLE_ID = process.env.DISCORD_VISA_ROLE_ID;

// ==========================================
// Initialize Discord Bot
// ==========================================
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent
    ]
});

client.once('ready', async (c) => {
    console.log(`  ✅ Discord Bot logged in as ${c.user.tag}`);

    // Register Slash Commands
    const commands = [
        new SlashCommandBuilder()
            .setName('upload')
            .setDescription('Upload a tutorial link via special code')
            .addStringOption(option =>
                option.setName('code')
                    .setDescription('The special guide code (e.g., heal_guide)')
                    .setRequired(true))
            .addStringOption(option =>
                option.setName('link')
                    .setDescription('The video link or YouTube ID')
                    .setRequired(true))
            .toJSON(),
        new SlashCommandBuilder()
            .setName('website')
            .setDescription('Get the website link')
            .toJSON()
    ];

    const rest = new REST({ version: '10' }).setToken(BOT_TOKEN);
    try {
        console.log(`  🔄 Registering commands for Guild: ${GUILD_ID}`);
        await rest.put(Routes.applicationGuildCommands(c.user.id, GUILD_ID), { body: commands });
        console.log('  ✅ Slash Commands Registered (Guild Specific)');
    } catch (err) {
        console.error('  ❌ Slash Command Error:', err);
    }
});

// Slash Command Interaction Handler
client.on('interactionCreate', async interaction => {
    if (!interaction.isChatInputCommand()) return;

    if (interaction.commandName === 'upload') {
        const code = interaction.options.getString('code');
        const link = interaction.options.getString('link');

        const tutorialPath = path.join(__dirname, 'tutorials.json');
        let tutorials = [];
        if (fs.existsSync(tutorialPath)) {
            try {
                tutorials = JSON.parse(fs.readFileSync(tutorialPath, 'utf8'));
            } catch (e) { tutorials = []; }
        }

        const index = tutorials.findIndex(t => t.id === code);

        // Smarter URL parsing for YouTube and direct links
        let videoEmbed = link;
        if (link.includes('youtube.com/watch?v=')) {
            const videoId = link.split('v=')[1].split('&')[0];
            videoEmbed = `https://www.youtube.com/embed/${videoId}`;
        } else if (link.includes('youtu.be/')) {
            const videoId = link.split('youtu.be/')[1].split('?')[0];
            videoEmbed = `https://www.youtube.com/embed/${videoId}`;
        }

        if (index !== -1) {
            tutorials[index].videoUrl = videoEmbed;
            fs.writeFileSync(tutorialPath, JSON.stringify(tutorials, null, 4));
            await interaction.reply({ content: `✅ Tutorial **${code}** updated successfully!`, ephemeral: true });
        } else {
            // New Tutorial
            tutorials.push({
                id: code,
                title: code.replace(/_/g, ' ').toUpperCase(),
                category: code.startsWith('bm_') ? "Crime" : "General",
                description: `Official orientation guide for the ${code.replace(/_/g, ' ')} department. Follow these steps carefully to ensure success in VELLITHIRA ROLEPLAY.`,
                videoUrl: videoEmbed,
                isBlackMarket: code.startsWith('bm_'),
                uploadedAt: new Date().toISOString()
            });
            fs.writeFileSync(tutorialPath, JSON.stringify(tutorials, null, 4));
            await interaction.reply({ content: `✅ New tutorial **${code}** registered and uploaded!`, ephemeral: true });
        }
    }

    if (interaction.commandName === 'website') {
        const siteUrl = `http://localhost:${port}`;
        await interaction.reply(`🌐 **VELLITHIRA ROLEPLAY:** ${siteUrl}`);
    }
});

// API to serve tutorials to the frontend
app.get('/api/tutorials', (req, res) => {
    const tutorialPath = path.join(__dirname, 'tutorials.json');
    if (fs.existsSync(tutorialPath)) {
        res.json(JSON.parse(fs.readFileSync(tutorialPath, 'utf8')));
    } else {
        res.json([]);
    }
});

// Listener for website link requests and Name Changes
client.on('messageCreate', async (message) => {
    if (message.author.bot) return;

    const content = message.content.toLowerCase();

    // Website Link Command
    if (content === '!website' || content === '!site' || content === '!link' || content === '!visa') {
        const siteUrl = process.env.FRONTEND_URL || `http://localhost:${port}`;
        return message.reply(`🌐 **Welcome to VELLITHIRA ROLEPLAY!**\n\nVisit our official website to learn the rules, watch tutorials, and apply for your Visa:\n${siteUrl}\n\n*See you in the city!*`);
    }


    // Name Change logic for specific channel
    if (message.channel.name === '🔹ᴅɪꜱᴄᴏʀᴅ-ɴᴀᴍᴇ-ᴄʜᴀɴɢᴇ') {
        const newName = message.content.trim();

        // Validation criteria
        const isUpperCase = newName === newName.toUpperCase();
        // Regex: Allows multiple spaces, CAPITAL LETTERS, and flexible spacing around the " | " separator
        const isValidFormat = /^[A-Z0-9\s]+(\s*\|\s*[A-Z0-9\s]+)?$/.test(newName);

        if (!isUpperCase || !isValidFormat) {
            try { await message.delete(); } catch (e) { }

            const rejectionMsg = await message.channel.send({
                content: `<@${message.author.id}>`,
                embeds: [{
                    color: 0xff4757,
                    title: 'Nickname Request Rejected',
                    description: `Your request for **${newName || 'Empty Name'}** was rejected. Please follow the rules below.`,
                    fields: [
                        {
                            name: '📌 Naming Rules',
                            value: '• Name must be in **CAPITAL LETTERS**\n• Must match your in-game name exactly\n• Only " **|** " separator allowed — no other special characters\n• Gang members must include **Gang Tag | Character Name**'
                        },
                        {
                            name: '✅ Examples',
                            value: '`JOHN DOE`\n`BLOODS | JOHN DOE`'
                        },
                        {
                            name: '❌ Examples',
                            value: '`john doe` (No lowercase)\n`JOHN_DOE` (No underscores)\n`[GANG] JOHN DOE` (No brackets)'
                        }
                    ],
                    footer: { text: 'This message will self-destruct in 15 seconds.' }
                }]
            });

            setTimeout(() => rejectionMsg.delete().catch(() => { }), 15000);
            return;
        }

        // Apply Nickname
        try {
            await message.member.setNickname(newName);
            await message.react('✅');
        } catch (err) {
            console.error('Nickname change failed:', err.message);
            const errorMsg = await message.reply('❌ **Error:** I cannot change your nickname. I either lack permissions or you carry a role higher than mine.');
            setTimeout(() => errorMsg.delete().catch(() => { }), 5000);
        }
    }
});

// ==========================================
// API: Verify User is in Server and eligible
// ==========================================
app.post('/api/verify', async (req, res) => {
    const { discordUsername } = req.body;
    if (!discordUsername) return res.status(400).json({ success: false, message: 'Username required.' });

    try {
        const guild = await client.guilds.fetch(GUILD_ID);
        await guild.members.fetch();
        const member = guild.members.cache.find(m =>
            m.user.username.toLowerCase() === discordUsername.toLowerCase() ||
            m.user.tag.toLowerCase() === discordUsername.toLowerCase()
        );

        if (!member) {
            return res.json({ success: false, message: 'You are not a member of the VELLITHIRA ROLEPLAY server. Please join first!' });
        }

        // Check if they ALREADY have the Visa role
        if (member.roles.cache.has(ROLE_ID)) {
            return res.json({ success: false, message: 'You already have the Visa role!' });
        }

        return res.json({ success: true });
    } catch (error) {
        console.error('Verify error:', error.message);
        return res.status(500).json({ success: false, message: 'Error verifying member.' });
    }
});

// ==========================================
// API: Assign Visa Role by Discord Username
// ==========================================
app.post('/api/pass', async (req, res) => {
    const { discordUsername } = req.body;

    if (!discordUsername) {
        return res.status(400).json({ success: false, message: 'Discord username is required.' });
    }

    try {
        const guild = await client.guilds.fetch(GUILD_ID);
        await guild.members.fetch();
        const member = guild.members.cache.find(m =>
            m.user.username.toLowerCase() === discordUsername.toLowerCase() ||
            m.user.tag.toLowerCase() === discordUsername.toLowerCase()
        );

        if (!member) {
            return res.status(404).json({ success: false, message: 'Member not found in server.' });
        }

        const role = await guild.roles.fetch(ROLE_ID);
        if (!role) {
            return res.status(500).json({ success: false, message: 'Visa role not found.' });
        }

        await member.roles.add(role);
        console.log(`  [Pass] ✅ Visa role assigned to ${member.user.tag}`);
        return res.json({ success: true, message: `Congratulations ${member.user.username}! Your Visa role has been assigned.` });

    } catch (error) {
        console.error('  [Pass] Error:', error.message);
        return res.status(500).json({ success: false, message: 'Failed to assign role.' });
    }
});

// ==========================================
// Start Server
// ==========================================
app.listen(port, () => {
    const url = `http://localhost:${port}`;

    console.log('\x1b[33m');
    console.log('  ██╗   ██╗███████╗██╗     ██╗     ██╗████████╗██╗  ██╗██╗██████╗  █████╗     ██████╗ ██████╗ ');
    console.log('  ██║   ██║██╔════╝██║     ██║     ██║╚══██╔══╝██║  ██║██║██╔══██╗██╔══██╗    ██╔══██╗██╔══██╗');
    console.log('  ██║   ██║█████╗  ██║     ██║     ██║   ██║   ███████║██║██████╔╝███████║    ██████╔╝██████╔╝');
    console.log('  ╚██╗ ██╔╝██╔══╝  ██║     ██║     ██║   ██║   ██╔══██║██║██╔══██╗██╔══██║    ██╔══██╗██╔═══╝ ');
    console.log('   ╚████╔╝ ███████╗███████╗███████╗██║   ██║   ██║  ██║██║██║  ██║██║  ██║    ██║  ██║██║     ');
    console.log('    ╚═══╝  ╚══════╝╚══════╝╚══════╝╚═╝   ╚═╝   ╚═╝  ╚═╝╚═╝╚═╝  ╚═╝╚═╝  ╚═╝    ╚═╝  ╚═╝╚═╝     ');
    console.log('\x1b[0m');
    console.log('\x1b[33m  VELLITHIRA ROLEPLAY - Visa Application System\x1b[0m');
    console.log('\x1b[33m  ================================================\x1b[0m\n');
    console.log(`\x1b[32m  ✅ Website Online:   \x1b[4m${url}\x1b[0m`);
    console.log(`\x1b[32m  📄 Main Page:        ${url}/main/index.html\x1b[0m`);
    console.log(`\x1b[32m  📝 Quiz Page:        ${url}/quiz/index.html\x1b[0m`);
    console.log(`\x1b[32m  📚 Tutorials:        ${url}/tutorials/index.html\x1b[0m`);
    console.log('\x1b[35m  ================================================\x1b[0m\n');
    console.log('\x1b[33m  🌐 Opening browser automatically...\x1b[0m\n');

    // Only open browser on locally on Windows
    if (process.platform === 'win32') {
        exec(`start ${url}`);
    }

    if (BOT_TOKEN) {
        client.login(BOT_TOKEN).catch(err => {
            console.error('\x1b[31m  ❌ Bot login failed:', err.message, '\x1b[0m');
        });
    } else {
        console.error('\x1b[31m  ❌ No DISCORD_BOT_TOKEN found in .env\x1b[0m');
    }
});
