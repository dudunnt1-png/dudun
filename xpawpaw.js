const { Telegraf, Markup, session } = require("telegraf");
const axios = require('axios');
const path = require("path");
const fs = require('fs');
const moment = require('moment-timezone');
const {
    makeWASocket,
    makeInMemoryStore,
    fetchLatestBaileysVersion,
    useMultiFileAuthState,
    DisconnectReason,
    generateMessageID,
    proto,
    prepareWAMessageMedia,
    generateWAMessageFromContent
} = require("@whiskeysockets/baileys");
const P = require("pino");
const chalk = require('chalk');
const { BOT_TOKEN } = require("./config");
const crypto = require('crypto');
const premiumFile = './premiumuser.json';
const ownerFile = './owneruser.json';
let bots = [];

const bot = new Telegraf(BOT_TOKEN);

bot.use(session());

const sessions = new Map();
const SESSIONS_DIR = "./sessions";
const SESSIONS_FILE = "./sessions/active_sessions.json";

let paw = null;
let linkedWhatsAppNumber = '';
const usePairingCode = true;

const imageUrl = "https://files.catbox.moe/ktuerk.jpg";

//~ Date Now
function getCurrentDate() {
  const now = new Date();
  const options = { weekday: "long", year: "numeric", month: "long", day: "numeric" };
  return now.toLocaleDateString("id-ID", options); // Format: Senin, 6 Maret 2025
}
// Fungsi untuk mendapatkan waktu uptime
const getUptime = () => {
    const uptimeSeconds = process.uptime();
    const hours = Math.floor(uptimeSeconds / 3600);
    const minutes = Math.floor((uptimeSeconds % 3600) / 60);
    const seconds = Math.floor(uptimeSeconds % 60);

    return `${hours}h ${minutes}m ${seconds}s`;
};

const question = (query) => new Promise((resolve) => {
    const rl = require('readline').createInterface({
        input: process.stdin,
        output: process.stdout
    });
    rl.question(query, (answer) => {
        rl.close();
        resolve(answer);
    });
});

function saveActiveSessions(botNumber) {
  try {
    const sessions = [];
    if (fs.existsSync(SESSIONS_FILE)) {
      const existing = JSON.parse(fs.readFileSync(SESSIONS_FILE));
      if (!existing.includes(botNumber)) {
        sessions.push(...existing, botNumber);
      }
    } else {
      sessions.push(botNumber);
    }
    fs.writeFileSync(SESSIONS_FILE, JSON.stringify(sessions));
  } catch (error) {
    console.error("Error saving session:", error);
  }
}

async function initializeWhatsAppConnections() {
  try {
    if (fs.existsSync(SESSIONS_FILE)) {
      const activeNumbers = JSON.parse(fs.readFileSync(SESSIONS_FILE));
      console.log(`
┏━━━━━━━━━━━━━━━━━━━━━━━━━━━
┃ FOUND ACTIVE WHATSAPP SESSION
┣━━━━━━━━━━━━━━━━━━━━━━━━━━━
┃⌬ TOTAL : ${activeNumbers.length} 
┗━━━━━━━━━━━━━━━━━━━━━━━━━━━`);

      for (const botNumber of activeNumbers) {
        console.log(`
┏━━━━━━━━━━━━━━━━━━━━━━━━━━━
┃ CURRENTLY CONNECTING WHATSAPP
┣━━━━━━━━━━━━━━━━━━━━━━━━━━━
┃⌬ NUMBER : ${botNumber}
┗━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
        const sessionDir = createSessionDir(botNumber);
        const { state, saveCreds } = await useMultiFileAuthState(sessionDir);

        const paw = makeWASocket({
          auth: state,
          printQRInTerminal: true,
          logger: P({ level: "silent" }),
          defaultQueryTimeoutMs: undefined,
        });

        // Tunggu hingga koneksi terbentuk
        await new Promise((resolve, reject) => {
          paw.ev.on("connection.update", async (update) => {
            const { connection, lastDisconnect } = update;
            if (connection === "open") {
              console.log(`
┏━━━━━━━━━━━━━━━━━━━━━━━━━━━
┃ SUCCESSFUL NUMBER CONNECTION
┣━━━━━━━━━━━━━━━━━━━━━━━━━━━
┃⌬ NUMBER : ${botNumber}
┗━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
              sessions.set(botNumber, paw);
              resolve();
            } else if (connection === "close") {
              const shouldReconnect =
                lastDisconnect?.error?.output?.statusCode !==
                DisconnectReason.loggedOut;
              if (shouldReconnect) {
                console.log(`
┏━━━━━━━━━━━━━━━━━━━━━━━━━━━
┃ TRY RECONNECTING THE NUMBER
┣━━━━━━━━━━━━━━━━━━━━━━━━━━━
┃⌬ NUMBER : ${botNumber}
┗━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
                await initializeWhatsAppConnections();
              } else {
                reject(new Error("CONNECTION CLOSED"));
              }
            }
          });

          paw.ev.on("creds.update", saveCreds);
        });
      }
    }
  } catch (error) {
    console.error("Error initializing WhatsApp connections:", error);
  }
}

function createSessionDir(botNumber) {
  const deviceDir = path.join(SESSIONS_DIR, `device${botNumber}`);
  if (!fs.existsSync(deviceDir)) {
    fs.mkdirSync(deviceDir, { recursive: true });
  }
  return deviceDir;
}
// --- Koneksi WhatsApp ---
async function connectToWhatsApp(botNumber, ctx) {
  const chatId = ctx.chat.id;

  const sentMsg = await ctx.telegram.sendMessage(
    chatId,
    `┏━━━━━━━━━━━━━━━━━━━━━━
┃      INFORMATION
┣━━━━━━━━━━━━━━━━━━━━━━
┃⌬ NUMBER : ${botNumber}
┃⌬ STATUS : INITIALIZATIONℹ️
┗━━━━━━━━━━━━━━━━━━━━━━`,
    { parse_mode: "Markdown" }
  );

  const statusMessage = sentMsg.message_id;

  const sessionDir = createSessionDir(botNumber);
  const { state, saveCreds } = await useMultiFileAuthState(sessionDir);

  const paw = makeWASocket({
    auth: state,
    printQRInTerminal: false,
    logger: P({ level: "silent" }),
    defaultQueryTimeoutMs: undefined,
  });

  paw.ev.on("connection.update", async (update) => {
    const { connection, lastDisconnect } = update;

    if (connection === "close") {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      if (statusCode && statusCode >= 500 && statusCode < 600) {
        await ctx.telegram.editMessageText(
          chatId,
          statusMessage,
          null,
          `┏━━━━━━━━━━━━━━━━━━━━
┃       INFORMATION 
┣━━━━━━━━━━━━━━━━━━━━
┃⌬ NUMBER : ${botNumber}
┃⌬ STATUS : RECONNECTING🔄
┗━━━━━━━━━━━━━━━━━━━━`,
          { parse_mode: "Markdown" }
        );
        await connectToWhatsApp(botNumber, ctx);
      } else {
        await ctx.telegram.editMessageText(
          chatId,
          statusMessage,
          null,
          `┏━━━━━━━━━━━━━━━━━━━━
┃       INFORMATION
┣━━━━━━━━━━━━━━━━━━━━
┃ ⌬ NUMBER : ${botNumber}
┃ ⌬ STATUS : FAILED 🔴
┗━━━━━━━━━━━━━━━━━━━━`,
          { parse_mode: "Markdown" }
        );
        try {
          fs.rmSync(sessionDir, { recursive: true, force: true });
        } catch (error) {
          console.error("Error deleting session:", error);
        }
      }
    } else if (connection === "open") {
      sessions.set(botNumber, paw);
      saveActiveSessions(botNumber);
      await ctx.telegram.editMessageText(
        chatId,
        statusMessage,
        null,
        `┏━━━━━━━━━━━━━━━━━━━━
┃       INFORMATION
┣━━━━━━━━━━━━━━━━━━━━
┃ ⌬ NUMBER : ${botNumber}
┃ ⌬ STATUS : CONNECTED 🟢
┗━━━━━━━━━━━━━━━━━━━━`,
        { parse_mode: "Markdown" }
      );
    } else if (connection === "connecting") {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      try {
        if (!fs.existsSync(`${sessionDir}/creds.json`)) {
          const code = await paw.requestPairingCode(botNumber, "XPAWXXX1");
          const formattedCode = code.match(/.{1,4}/g)?.join("-") || code;

          await ctx.telegram.editMessageText(
            chatId,
            statusMessage,
            null,
            `┏━━━━━━━━━━━━━━━━━━━━━
┃      PAIRING SESSION
┣━━━━━━━━━━━━━━━━━━━━━
┃ ⌬ NUMBER : ${botNumber}
┃ ⌬ CODE : ${formattedCode}
┗━━━━━━━━━━━━━━━━━━━━━`,
            { parse_mode: "Markdown" }
          );
        }
      } catch (error) {
        console.error("Error requesting pairing code:", error);
        await ctx.telegram.editMessageText(
          chatId,
          statusMessage,
          null,
          `┏━━━━━━━━━━━━━━━━━━━━━
┃      PAIRING SESSION
┣━━━━━━━━━━━━━━━━━━━━━
┃ ⌬ NUMBER : ${botNumber}
┃ ⌬ STATUS : ${error.message}
┗━━━━━━━━━━━━━━━━━━━━━`,
          { parse_mode: "Markdown" }
        );
      }
    }
  });

  paw.ev.on("creds.update", saveCreds);

  return paw;
}

const loadJSON = (file) => {
    if (!fs.existsSync(file)) return [];
    return JSON.parse(fs.readFileSync(file, 'utf8'));
};

const saveJSON = (file, data) => {
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
};

// Muat ID owner dan pengguna premium
let ownerUsers = loadJSON(ownerFile);
let premiumUsers = loadJSON(premiumFile);

// Middleware untuk memeriksa apakah pengguna adalah owner
const checkOwner = (ctx, next) => {
    if (!ownerUsers.includes(ctx.from.id.toString())) {
        return ctx.reply("⛔ Anda bukan owner.");
    }
    next();
};

// Middleware untuk memeriksa apakah pengguna adalah premium
const checkPremium = (ctx, next) => {
    if (!premiumUsers.includes(ctx.from.id.toString())) {
        return ctx.replyWithPhoto(imageUrl, {
      caption: "```\nБлядь, ты не премиум...\n```",
      parse_mode: "MarkdownV2",
      reply_markup: {
        inline_keyboard: [
          [{ text: "📞 𝘉𝘶𝘺 𝘈𝘤𝘤𝘦𝘴", url: "https://t.me/xnxxsigma" }],
          [{ text: "𝘖𝘸𝘯𝘦𝘳", url: "https://t.me/xnxxsigma" }, { text: "𝘐𝘯𝘧𝘰", url: "https://t.me/fckbitchbruh" }]
        ]
      }
    });
    }
    next();
};

const checkWhatsAppConnection = (ctx, next) => {
  if (!isWhatsAppConnected) {
    ctx.reply("❌ WhatsApp belum terhubung. Silakan hubungkan dengan Pairing Code terlebih dahulu.");
    return;
  }
  next();
};

//++++++++++++++++++++++++++++++++++++++++++//
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
//++++++++++++++++++++++++++++++++++++++++++//

bot.command('start', async (ctx) => {
  const userId = ctx.from?.id?.toString() || '';
  const isPremium = premiumUsers.includes(userId);
  const premiumStatus = isPremium ? '✅' : '❌';
  const username = ctx.from.first_name || ctx.from.username || "User";

  await ctx.replyWithPhoto(imageUrl, {
  caption: `\`\`\`
🍂𝐒𝐢𝐱𝐱𝐱 ☇ 𝐂𝐨𝐫𝐞˚𝐒𝐲𝐬𝐭𝐞𝐦 𖣂
\`\`\`( 👀 ) 𝗛𝗼𝗹𝗮𝗮 ☇ ${username} 𝘂𝘀𝗲 𝘁𝗵𝗲 𝗯𝗼𝘁 𝗳𝗲𝗮𝘁𝘂𝗿𝗲 𝘄𝗶𝘀𝗲𝗹𝘆, 𝘁𝗵𝗲 𝗰𝗿𝗲𝗮𝘁𝗼𝗿 𝗶𝘀 𝗻𝗼𝘁 𝗿𝗲𝘀𝗽𝗼𝗻𝘀𝗶𝗯𝗹𝗲 𝗳𝗼𝗿 𝘄𝗵𝗮𝘁 𝘆𝗼𝘂 𝗱𝗼 𝘄𝗶𝘁𝗵 𝘁𝗵𝗶𝘀 𝗯𝗼𝘁, 𝗲𝗻𝗷𝗼𝘆.

⬡ Author : LФurenço.
⬡ Version : 1.0
⬡ Framework : Telegraf
⬡ Prefix : /
⬡ Premium : ${premiumStatus}

# /cekbio - reply file .txt
# /cekbiov1 - number
# /cekbiov2 - many number

# /fixmerah - number`,
  parse_mode: 'Markdown',
  reply_markup: {
    inline_keyboard: [
      [{ text: "𝗮𝗰𝗰𝗲𝘀𝘀!", url: "https://t.me/kontolodawg" }]
    ]
  }
});
});

// Perintah untuk menambahkan pengguna premium (hanya owner)
bot.command('addprem', checkOwner, (ctx) => {
    const args = ctx.message.text.split(' ');

    if (args.length < 2) {
        return ctx.reply("❌ Masukkan ID pengguna yang ingin dijadikan premium.\nContoh: /addprem 123456789");
    }

    const userId = args[1];

    if (premiumUsers.includes(userId)) {
        return ctx.reply(`✅ Pengguna ${userId} sudah memiliki status premium.`);
    }

    premiumUsers.push(userId);
    saveJSON(premiumFile, premiumUsers);

    return ctx.reply(`🎉 Pengguna ${userId} sekarang memiliki akses premium!`);
});

// Perintah untuk menghapus pengguna premium (hanya owner)
bot.command('delprem', checkOwner, (ctx) => {
    const args = ctx.message.text.split(' ');

    if (args.length < 2) {
        return ctx.reply("❌ Masukkan ID pengguna yang ingin dihapus dari premium.\nContoh: /delprem 123456789");
    }

    const userId = args[1];

    if (!premiumUsers.includes(userId)) {
        return ctx.reply(`❌ Pengguna ${userId} tidak ada dalam daftar premium.`);
    }

    premiumUsers = premiumUsers.filter(id => id !== userId);
    saveJSON(premiumFile, premiumUsers);

    return ctx.reply(`🚫 Pengguna ${userId} telah dihapus dari daftar premium.`);
});

// Perintah untuk mengecek status premium
bot.command('cekprem', (ctx) => {
    const userId = ctx.from.id.toString();

    if (premiumUsers.includes(userId)) {
        return ctx.reply(`✅ Anda adalah pengguna premium.`);
    } else {
        return ctx.reply(`❌ Anda bukan pengguna premium.`);
    }
});

// Command untuk addsender WhatsApp
bot.command("addsender", checkOwner, async (ctx) => {
    const args = ctx.message.text.split(" ");
    
    if (args.length < 2) {
        return await ctx.reply("❌ Format perintah salah. Gunakan: /addsender <nomor_wa>");
    }

    const inputNumber = args[1];
    const botNumber = inputNumber.replace(/[^0-9]/g, "");
    const chatId = ctx.chat.id;

    try {
        await connectToWhatsApp(botNumber, ctx);
    } catch (error) {
        console.error("Error in addsender:", error);
        await ctx.reply("❌ Terjadi kesalahan saat menghubungkan ke WhatsApp. Silakan coba lagi.");
    }
});

// fix
const nodemailer = require("nodemailer");

// Ganti dengan email & app password Gmail kamu
const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: "dudunnt03@gmail.com",          // ganti>
    pass: "rfdv agqz pwlk szvu"           // ganti>
  }
});

// Command untuk kirim email ke WhatsApp Support
bot.command("fixmerah", checkPremium, async (ctx) => {
  const text = ctx.message.text.replace("/fixmerah", "").trim();
  if (!text) {
    return ctx.reply(
      "⚠️ Format salah.\n\nContoh:\n" +
      "/fixmerah | +628xxx"
    );
  }

  let subject = "";
  let body = "";

  if (text.includes("|")) {
    const parts = text.split("|");
    subject = parts[0].trim();
    body = parts.slice(1).join("|").trim();
  } else {
    body = text;
  }

  try {
    await transporter.sendMail({
      from: "dudunnt03@gmail.com",
      to: "support@support.whatsapp.com",
      subject: subject || "",
      text: body
    });

    ctx.reply(`✅ Email sent successfully.\n Wait 1 minute to try verif again`);
  } catch (err) {
    console.error(err);
    ctx.reply("❌ Gagal kirim email.");
  }
});

//fungsi cb
bot.command("cekbiov1", checkPremium, async (ctx) => {
  const args = ctx.message.text.split(" ");
  if (args.length < 2) {
    return ctx.reply("⚠️ Format salah.\nContoh: `/cekbiov1 628123456789`", { parse_mode: "Markdown" });
  }

  const nomor = args[1];
  const paw = sessions.values().next().value;

  try {
    const jid = nomor.replace(/[^0-9]/g, "") + "@s.whatsapp.net";
    const status = await paw.fetchStatus(jid);

    if (!status) {
      return ctx.reply(`❌ ${nomor} → Nomor tidak ditemukan`);
    }

    const bio = status.status && status.status.trim() !== "" ? status.status : "No bio";
    const setAt = status.setAt
      ? moment(status.setAt).tz("Asia/Jakarta").format("DD/MM/YYYY, HH:mm:ss")
      : "Tidak diketahui";
    const bisnis = status.businessName ? `\n🏢 Business: ${status.businessName}` : "";

    const detail = `https://wa.me/${nomor}\n📝 Bio: ${bio}\n⏰ Update: ${setAt}${bisnis}`;

    await ctx.reply(detail, { disable_web_page_preview: false });

  } catch (err) {
    console.error(err);
    await ctx.reply(`⚠️ ${nomor} → Error ambil bio`);
  }
});

// cbv2
bot.command("cekbiov2", checkPremium, async (ctx) => {
  let input = ctx.message.text.replace("/cekbiov2", "").trim();

  if (!input) {
    return ctx.reply(
      "⚠️ Format salah.\n\nContoh:\n" +
      "/cekbiov2 628111 628222 628333\n" +
      "/cekbiov2 628111,628222,628333\n" +
      "/cekbiov2 628111\n628222\n628333",
      { parse_mode: "Markdown" }
    );
  }

  // Bisa dipisah dengan spasi, koma, atau newline
  const args = input.split(/[\s,]+/).map(n => n.trim()).filter(Boolean);

  const paw = sessions.values().next().value;
  let results = [];

  await ctx.reply(`📂 Mengecek bio untuk *${args.length} nomor*...`, { parse_mode: "Markdown" });

  let index = 0;
  for (let nomor of args) {
    index++;
    try {
      const jid = nomor.replace(/[^0-9]/g, "") + "@s.whatsapp.net";
      const status = await paw.fetchStatus(jid);

      if (!status) {
        const warn = `❌ ${nomor} → Nomor tidak ditemukan`;
        await ctx.reply(warn);
        results.push(warn);
        continue;
      }

      const bio = status.status && status.status.trim() !== "" ? status.status : "No bio";
      const setAt = status.setAt
        ? moment(status.setAt).tz("Asia/Jakarta").format("DD/MM/YYYY, HH:mm:ss")
        : "Tidak diketahui";
      const bisnis = status.businessName ? `\n🏢 Business: ${status.businessName}` : "";

      const detail = `${index}. https://wa.me/${nomor}\n📝 Bio: ${bio}\n⏰ Update: ${setAt}${bisnis}`;

      await ctx.reply(detail, { disable_web_page_preview: false });
      results.push(detail);

    } catch (err) {
      console.error(err);
      const errorMsg = `⚠️ ${nomor} → Error ambil bio`;
      await ctx.reply(errorMsg);
      results.push(errorMsg);
    }

    await new Promise(r => setTimeout(r, 1200)); // kasih delay biar aman
  }

  // Simpan juga ke file txt
  const fileName = `hasil_bio_${Date.now()}.txt`;
  fs.writeFileSync(fileName, results.join("\n\n"));

  await ctx.replyWithDocument({ source: fileName, filename: fileName });
  fs.unlinkSync(fileName);
});

// Command cekbio (hybrid: chat + file hasil)
bot.command("cekbio", checkPremium, async (ctx) => {
  if (!ctx.message.reply_to_message || !ctx.message.reply_to_message.document) {
    return ctx.reply("⚠️ Balas ke file .txt yang berisi daftar nomor WhatsApp.\nFormat: /cekbio (balas file)");
  }

  // Download file txt dari Telegram
  const file = await ctx.telegram.getFileLink(ctx.message.reply_to_message.document.file_id);
  const response = await axios.get(file.href);
  const numbers = response.data.split(/\r?\n/).map(n => n.trim()).filter(Boolean);

  if (!numbers.length) {
    return ctx.reply("❌ File kosong atau format salah.");
  }

  await ctx.reply(`📂 Mengecek bio untuk *${numbers.length} nomor*...\n🔍 Progress akan ditampilkan.`, { parse_mode: "Markdown" });

  let results = [];
  let index = 0;

  // Ambil koneksi WA aktif (dari Map sessions)
  const paw = sessions.values().next().value;

  for (let nomor of numbers) {
  index++;
  try {
    const jid = nomor.replace(/[^0-9]/g, "") + "@s.whatsapp.net";
    const status = await paw.fetchStatus(jid);

    if (!status) {
      const warn = `❌ ${nomor} → Nomor tidak ditemukan`;
      await ctx.reply(warn);
      results.push(warn);
      continue;
    }

    const bio = status.status && status.status.trim() !== "" ? status.status : "No bio";

    const setAt = status.setAt
      ? moment(status.setAt).tz("Asia/Jakarta").format("DD/MM/YYYY, HH:mm:ss")
      : "Tidak diketahui";
    const bisnis = status.businessName ? `\n🏢 Business: ${status.businessName}` : "";

    const detail = `${index}. https://wa.me/${nomor}\n📝 Bio: ${bio}\n⏰ Update: ${setAt}${bisnis}`;

    // langsung tampilkan hasil di chat
    await ctx.reply(detail, { disable_web_page_preview: false });
    results.push(detail);

  } catch (err) {
    console.error(err);
    const errorMsg = `⚠️ ${nomor} → Error ambil bio`;
    await ctx.reply(errorMsg);
    results.push(errorMsg);
  }

  await new Promise(r => setTimeout(r, 1200)); // delay biar aman
}

  // Kirim hasil lengkap ke chat
  await ctx.reply(results.join("\n\n"), { disable_web_page_preview: false });

  // Simpan hasil ke file
  const fileName = `hasil_bio_${Date.now()}.txt`;
  fs.writeFileSync(fileName, results.join("\n\n"));

  // Kirim file ke Telegram
  await ctx.replyWithDocument({ source: fileName, filename: fileName });

  // Hapus file sementara
  fs.unlinkSync(fileName);
});

// Fungsi untuk merestart bot menggunakan PM2
const restartBot = () => {
  pm2.connect((err) => {
    if (err) {
      console.error('Gagal terhubung ke PM2:', err);
      return;
    }

    pm2.restart('xpawpaw', (err) => { // 'xpawpaw' adalah nama proses PM2 Anda
      pm2.disconnect(); // Putuskan koneksi setelah restart
      if (err) {
        console.error('Gagal merestart bot:', err);
      } else {
        console.log('Bot berhasil direstart.');
      }
    });
  });
};



// Command untuk restart
bot.command('restart', (ctx) => {
  const userId = ctx.from.id.toString();
  ctx.reply('Merestart bot...');
  restartBot();
});
  

// --- Jalankan Bot ---
async function initializeBot() {

  console.log(chalk.bold.white(`\n
⣿⣿⣷⡁⢆⠈⠕⢕⢂⢕⢂⢕⢂⢔⢂⢕⢄⠂⣂⠂⠆⢂⢕⢂⢕⢂⢕⢂⢕⢂
⣿⣿⣿⡷⠊⡢⡹⣦⡑⢂⢕⢂⢕⢂⢕⢂⠕⠔⠌⠝⠛⠛⠛⠛⠛⠡⢷⡈⢂⢕⢂
⣿⣿⠏⣠⣾⣦⡐⢌⢿⣷⣦⣅⡑⠕⠡⠐⢿⠿⣛⠟⠛⠛⠛⠛⠡⢷⡈⢂⢕⢂⢕
⠟⣡⣾⣿⣿⣿⣿⣦⣑⠝⢿⣿⣿⣿⣿⣿⡵⢁⣤⣶⣶⣿⢿⢿⢿⡟⢻⣤⢑⢂
⣾⣿⣿⡿⢟⣛⣻⣿⣿⣿⣦⣬⣙⣻⣿⣿⣷⣿⣿⢟⢝⢕⢕⢕⢕⢽⣿⣿⣷⣔
⣿⣿⠵⠚⠉⢀⣀⣀⣈⣿⣿⣿⣿⣿⣿⣿⣿⣿⣗⢕⢕⢕⢕⢕⢕⣽⣿⣿⣿⣿
⢷⣂⣠⣴⣾⡿⡿⡻⡻⣿⣿⣴⣿⣿⣿⣿⣿⣿⣷⣵⣵⣵⣷⣿⣿⣿⣿⣿⣿⡿
⢌⠻⣿⡿⡫⡪⡪⡪⡪⣺⣿⣿⣿⣿⣿⠿⠿⢿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⠃
⠣⡁⠹⡪⡪⡪⡪⣪⣾⣿⣿⣿⣿⠋⠐⢉⢍⢄⢌⠻⣿⣿⣿⣿⣿⣿⣿⣿⠏⠈
⡣⡘⢄⠙⣾⣾⣾⣿⣿⣿⣿⣿⣿⡀⢐⢕⢕⢕⢕⢕⡘⣿⣿⣿⣿⣿⣿⠏⠠⠈
⠌⢊⢂⢣⠹⣿⣿⣿⣿⣿⣿⣿⣿⣧⢐⢕⢕⢕⢕⢕⢅⣿⣿⣿⣿⡿⢋⢜⠠⠈
⠄⠁⠕⢝⡢⠈⠻⣿⣿⣿⣿⣿⣿⣿⣷⣕⣑⣑⣑⣵⣿⣿⣿⡿⢋⢔⢕⣿⠠⠈
⠨⡂⡀⢑⢕⡅⠂⠄⠉⠛⠻⠿⢿⣿⣿⣿⣿⣿⣿⣿⣿⡿⢋⢔⢕⢕⣿⣿⠠⠈
⠄⠪⣂⠁⢕⠆⠄⠂⠄⠁⡀⠂⡀⠄⢈⠉⢍⢛⢛⢛⢋⢔⢕⢕⢕⣽⣿⣿⠠⠈
┏━━━━━━━━━━━━━━━━━━━━━━━━━━
┃ ApocalypseVThree
┣━━━━━━━━━━━━━━━━━━━━━━━━━━
┃ Created By LФurenço.
┃ THANKS FOR BUYYING MY SCRIPT
┗━━━━━━━━━━━━━━━━━━━━━━━━━━`));

  console.log(chalk.yellow("Connecting to WhatsApp..."));
  await initializeWhatsAppConnections();

  console.log(chalk.green("WhatsApp connected successfully!"));

  await bot.launch();
  console.log(chalk.green("Telegram bot is running..."));
}

initializeBot().catch(err => {
  console.error("Error during bot initialization:", err);
});

// Handle shutdown
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));