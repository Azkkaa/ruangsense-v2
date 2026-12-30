import { pool } from '../config/db.js';
import { extractPhoneNumber } from '../utils/helper.js';

export const deviceCache = {};

export const setUserDeviceId = async (client, whatsappChatId, deviceId) => {
  try {
    let finalChatId = whatsappChatId;

    if (whatsappChatId.includes('@lid')) {
      try {
        const contact = await client.getContactById(whatsappChatId);
        if (contact && contact.id._serialized) {
          finalChatId = contact.id._serialized;
        }
      } catch (err) {
        console.warn('[SetUserDeviceId] Gagal mengonversi @lid ke @c.us, menggunakan ID asli.');
      }
    }

    const whatsappNumber = extractPhoneNumber(finalChatId);
    const targetChatId = String(whatsappChatId || '').trim();
    const targetNumber = String(whatsappNumber || '').trim();
    const targetDeviceId = String(deviceId || '').trim();

    const invalidValues = ['[object Object]', 'undefined', 'null', ''];
    if (
      invalidValues.includes(targetChatId) ||
      invalidValues.includes(targetNumber) ||
      invalidValues.includes(targetDeviceId)
    ) {
      return {
        success: false,
        message: '❌ Format input tidak valid!'
      };
    }

    const dbClient = await pool.connect();
    try {
      await dbClient.query('BEGIN');
      await dbClient.query(
        'DELETE FROM user_devices WHERE whatsapp_chat_id = $1 AND device_id <> $2',
        [targetChatId, targetDeviceId]
      );
      await dbClient.query(
        `INSERT INTO user_devices (device_id, whatsapp_chat_id, whatsapp_number)
         VALUES ($1, $2, $3)
         ON CONFLICT (device_id) DO UPDATE SET
           whatsapp_chat_id = EXCLUDED.whatsapp_chat_id,
           whatsapp_number = EXCLUDED.whatsapp_number,
           updated_at = NOW()`,
        [targetDeviceId, targetChatId, targetNumber]
      );
      await dbClient.query('COMMIT');
    } catch (dbErr) {
      await dbClient.query('ROLLBACK');
      throw dbErr;
    } finally {
      dbClient.release();
    }

    for (const [chatId, devId] of Object.entries(deviceCache)) {
      if (devId === targetDeviceId) {
        delete deviceCache[chatId];
      }
    }
    deviceCache[targetChatId] = targetDeviceId;

    return {
      success: true,
      message: `✅ Berhasil menautkan device *${targetDeviceId}* ke nomor WhatsApp kamu!`
    };
  } catch (err) {
    console.error('[SetUserDeviceId Error]:', err.message);

    if (err.code === '23503') {
      return {
        success: false,
        message: `❌ Device dengan ID *${String(deviceId || '').trim()}* tidak ditemukan!`
      };
    }

    return {
      success: false,
      message: '❌ Gagal menyimpan konfigurasi pairing ke database.'
    };
  }
};

const loadDeviceCache = async () => {
  try {
    const { rows: pairings } = await pool.query(
      'SELECT whatsapp_chat_id, device_id FROM user_devices'
    );

    pairings.forEach((item) => {
      deviceCache[item.whatsapp_chat_id] = item.device_id;
    });
    console.log(`✅ Cache berhasil dimuat: ${pairings.length} device terdaftar.`);
  } catch (err) {
    console.error('[LoadDeviceCache Error]:', err.message);
  }
};

export default loadDeviceCache;
