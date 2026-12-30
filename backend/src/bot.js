import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState
} from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import qrcode from 'qrcode-terminal';
import { startKeyword, helpKeyword } from './services/startService.js';
import { getDeviceStatus, handleMonitoring } from './services/getDataDevice.js';
import { handleCombineChart } from './services/createImageChart.js';
import loadDeviceCache, { deviceCache, setUserDeviceId } from './services/setDeviceId.js';
import { emojiStatusCondition, parsePeriod } from './utils/helper.js';
import { setThresholdDevice } from './services/setWarning.js';
import { logTraffic } from './utils/logger.js';
import mqttClient from './config/mqtt.js';

const AUTH_DIR = './baileys_auth';
const ALERT_COOLDOWN_MS = 5 * 60 * 1000;

const noop = () => {};
const silentLogger = {
  level: 'silent',
  child: () => silentLogger,
  trace: noop,
  debug: noop,
  info: noop,
  warn: noop,
  error: noop,
  fatal: noop
};

export const lastDeviceAlerts = new Map();

let sock = null;
let reconnectTimer = null;

const extractMessageText = (msg) => {
  const m = msg?.message?.ephemeralMessage?.message || msg?.message;
  if (!m) return '';
  return (m.conversation || m.extendedTextMessage?.text || '').trim();
};

export const sendSensorAlertWhatsApp = async (alertData) => {
  if (!sock) return;

  const {
    device_id,
    isTempDanger,
    isGasDanger,
    temp_value,
    gas_value,
    temp_status,
    gas_status,
    time
  } = alertData;

  const matchingChatIds = Object.keys(deviceCache).filter(
    (chatId) => deviceCache[chatId] === device_id
  );
  if (matchingChatIds.length === 0) return;

  const now = Date.now();
  const lastAlert = lastDeviceAlerts.get(device_id) || { tempTimestamp: 0, gasTimestamp: 0 };

  const canAlertTemp = isTempDanger && now - lastAlert.tempTimestamp >= ALERT_COOLDOWN_MS;
  const canAlertGas = isGasDanger && now - lastAlert.gasTimestamp >= ALERT_COOLDOWN_MS;

  if (!canAlertTemp && !canAlertGas) return;

  let alertMessage = `🚨 *NOTIFIKASI PERINGATAN*\n\nWaktu Kejadian: *${time}*\nID Perangkat: *${device_id}*\n\n`;
  if (canAlertTemp) {
    alertMessage += `🌡️ Suhu Mencapai Threshold: *${temp_value}°C* ${emojiStatusCondition('temp', temp_status)}\n`;
    lastAlert.tempTimestamp = now;
  }
  if (canAlertGas) {
    alertMessage += `💨 Sensor Gas Mencapai Threshold: *${gas_value} ppm* ${emojiStatusCondition('gas', gas_status)}\n`;
    lastAlert.gasTimestamp = now;
  }
  alertMessage += `\n_Mohon segera lakukan pengecekan fisik pada ruangan terkait!_`;

  for (const whatsappChatId of matchingChatIds) {
    try {
      await sock.sendMessage(whatsappChatId, { text: alertMessage });
      logTraffic('OUT', 'WA', 'alert', {
        to: whatsappChatId,
        deviceId: device_id,
        temp: canAlertTemp ? temp_value : undefined,
        gas: canAlertGas ? gas_value : undefined
      });
    } catch (err) {
      console.error(`[WA Alert Error] ${whatsappChatId}:`, err.message);
    }
  }

  lastDeviceAlerts.set(device_id, {
    tempTimestamp: lastAlert.tempTimestamp,
    gasTimestamp: lastAlert.gasTimestamp
  });
};

export const initWhatsappBot = async (io) => {
  try {
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);

    let version;
    try {
      ({ version } = await fetchLatestBaileysVersion());
    } catch {
      version = undefined;
    }

    sock = makeWASocket({
      ...(version && { version }),
      auth: state,
      logger: silentLogger
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
      if (qr) {
        logTraffic('IN', 'WA', 'qr_received');
        qrcode.generate(qr, { small: true });
      }

      if (connection === 'open') {
        logTraffic('IN', 'WA', 'connected');
        await loadDeviceCache();
      }

      if (connection === 'close') {
        const err = lastDisconnect?.error;
        const statusCode = err instanceof Boom ? err.output?.statusCode : err?.output?.statusCode;
        const shouldReconnect = statusCode !== DisconnectReason.loggedOut;

        logTraffic('IN', 'WA', 'disconnected', { statusCode, shouldReconnect });

        if (shouldReconnect && !reconnectTimer) {
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            initWhatsappBot(io);
          }, 3000);
        }
      }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;

      for (const msg of messages) {
        try {
          if (!msg.message || msg.key.fromMe) continue;

          const jid = msg.key.remoteJid;
          if (!jid || jid === 'status@broadcast') continue;

          const text = extractMessageText(msg);
          if (!text.startsWith('!')) continue;

          const args = text.slice(1).split(/ +/);
          const command = args.shift().toLowerCase();
          const deviceId = deviceCache[jid];

          logTraffic('IN', 'WA', `!${command}`, { from: jid, args });

          const reply = async (content) => {
            if (!sock) return;
            const payload = typeof content === 'string' ? { text: content } : content;
            logTraffic('OUT', 'WA', `!${command}:reply`, {
              to: jid,
              type: payload.image ? 'image' : 'text'
            });
            return sock.sendMessage(jid, payload, { quoted: msg });
          };

          switch (command) {
            case 'set': {
              const inputDeviceId = args[0];
              if (!inputDeviceId) {
                await reply('❌ Format salah! Gunakan: `!set [id_device]`');
                break;
              }
              const result = await setUserDeviceId(jid, inputDeviceId, msg.key.remoteJidAlt || jid);
              await reply(result.message);
              break;
            }
            case 'start':
              await reply(startKeyword());
              break;
            case 'help':
              await reply(helpKeyword());
              break;
            case 'suhu':
            case 'kelembapan':
            case 'gas':
              if (!deviceId) {
                await reply('⚠️ Perangkat belum ditautkan. Ketik `!set [id_device]`');
                break;
              }
              await reply(await handleMonitoring(command, deviceId));
              break;
            case 'status':
              if (!deviceId) {
                await reply('⚠️ Perangkat belum ditautkan. Ketik `!set [id_device]`');
                break;
              }
              await reply(await getDeviceStatus(deviceId));
              break;
            case 'grafik': {
              if (!deviceId) {
                await reply('⚠️ Perangkat belum ditautkan. Ketik `!set [id_device]` terlebih dahulu.');
                break;
              }

              const period = parsePeriod(args[0]);
              if (!period.isValid) {
                await reply(period.message);
                break;
              }

              const loadingMsg = await reply('⏳ Sedang merender grafik, mohon tunggu...');
              try {
                const result = await handleCombineChart(deviceId, period.totalDays, period.interval);
                if (typeof result === 'string') {
                  await reply(result);
                } else {
                  await reply({ image: result.imageBuffer, caption: result.caption });
                }
              } catch (err) {
                console.error('[Grafik Error]:', err.message);
                await reply('❌ Gagal mengirim gambar grafik. Terjadi kendala saat mengirim media ke WhatsApp.');
              } finally {
                if (loadingMsg?.key && sock) {
                  try {
                    await sock.sendMessage(jid, { delete: loadingMsg.key });
                  } catch {}
                }
              }
              break;
            }
            case 'set-warning': {
              if (!deviceId) {
                await reply('⚠️ Perangkat belum ditautkan...');
                break;
              }
              const choice = args[0] ? args[0].toLowerCase() : null;
              const valueInput = args[1];
              const result = await setThresholdDevice(deviceId, choice, valueInput, mqttClient);

              if (result.success) {
                io.to(deviceId).emit('update-device-config', result.payload);
                await reply(`${result.message} pada device *${deviceId}* via Server.`);
              } else {
                await reply(result.message);
              }
              break;
            }
            default:
              await reply('⚠️ Perintah tidak dikenali. Ketik !help untuk bantuan.');
              break;
          }
        } catch (err) {
          console.error('[Bot Command Exception]:', err.message);
        }
      }
    });
  } catch (err) {
    console.error('[WA Bot Init Error]:', err.message);
  }
};
