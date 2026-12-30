import { pool } from '../config/db.js';
import { emojiStatusCondition, formatDateTime } from '../utils/helper.js';

export const getDeviceStatus = async (deviceId) => {
  try {
    console.log('Fetching status from DB for device:', deviceId);

    const { rows: deviceRows } = await pool.query(
      'SELECT status, last_seen FROM devices WHERE device_id = $1 LIMIT 1',
      [deviceId]
    );
    const device = deviceRows[0];

    if (!device) {
      return `❌ Device dengan ID *${deviceId}* tidak ditemukan!`;
    }

    const { rows: logs } = await pool.query(
      `SELECT temp, humid, gas
       FROM sensor_logs
       WHERE device_id = $1
       ORDER BY created_at DESC
       LIMIT 10`,
      [deviceId]
    );

    const isOnline = device.status;
    const lastSeenData = isOnline ? null : device.last_seen;

    if (logs.length === 0) {
      return `🔌 *Status Device:* ${isOnline ? '🟢 Online' : '🔴 Offline'}\n\n📊 *Data Sensor:* Data log masih kosong. Tunggu beberapa saat atau periksakan device anda.`;
    }

    let tempValue = 0;
    let humidValue = 0;
    let gasValue = 0;

    logs.forEach((log) => {
      tempValue += Number(log.temp) || 0;
      humidValue += Number(log.humid) || 0;
      gasValue += Number(log.gas) || 0;
    });

    const dataAmount = logs.length;
    const tempAverage = (tempValue / dataAmount).toFixed(1);
    const humidAverage = (humidValue / dataAmount).toFixed(1);
    const gasAverage = (gasValue / dataAmount).toFixed(1);
    const status = isOnline ? '🟢 Online' : '🔴 Offline';

    return `
*📱 STATUS DEVICE*
━━━━━━━━━━━━━━━━━━

🔌 *Status:* ${status}${!isOnline && lastSeenData ? `\n🕧 *Aktivitas Terakhir:* ${formatDateTime(lastSeenData)}` : ''}
🧾 Diambil dari *${dataAmount}* log data terakhir

*Rata-rata Kondisi Ruangan:*
🌡️ Suhu: ${tempAverage} °C
💧 Kelembapan: ${humidAverage} %
💨 Indeks Asap/Gas: ${gasAverage} PPM

_(Data ini dihitung berdasarkan rata-rata 10 riwayat sensor terbaru)_
    `.trim();
  } catch (err) {
    console.error('[getDeviceStatus Error]:', err.message);
    return '❌ Gagal memuat status device dari database. Silakan coba beberapa saat lagi.';
  }
};

export const handleMonitoring = async (command, deviceId) => {
  try {
    const typeMeaning = {
      suhu: 'temp',
      kelembapan: 'humid',
      gas: 'gas'
    };

    const col = typeMeaning[command];
    if (!col) {
      return '❌ Perintah tidak valid!';
    }

    const { rows: logs } = await pool.query(
      `SELECT ${col}, ${col}_status, created_at AS "createdAt"
       FROM sensor_logs
       WHERE device_id = $1
       ORDER BY created_at DESC
       LIMIT 20`,
      [deviceId]
    );

    if (logs.length === 0) {
      return '📊 *Data Sensor:* Data log masih kosong. Tunggu beberapa saat atau periksakan device anda.';
    }

    const dataAmount = logs.length;
    const total = logs.reduce((sum, log) => sum + (Number(log[col]) || 0), 0);
    const average = (total / dataAmount).toFixed(2);

    let emoji = '';
    let unit = '';
    if (command === 'suhu') { emoji = '🌡️'; unit = '°C'; }
    if (command === 'kelembapan') { emoji = '💧'; unit = '%'; }
    if (command === 'gas') { emoji = '💨'; unit = ' PPM'; }

    const status = logs[0][`${col}_status`] || 'undefined';
    const emojiStatus = emojiStatusCondition(col, status);
    const formattedTime = formatDateTime(logs[0].createdAt);

    return `
${emoji} *Monitoring ${command.toUpperCase()}* ${emoji}
━━━━━━━━━━━━━━━━━━
🧾 Diambil dari *${dataAmount}* log data ${command} terakhir

*📌 Kondisi Terakhir (Terbaru):*
📅 Waktu         : ${formattedTime}
✅ Nilai Terakhir: ${logs[0][col]} ${unit}
${emojiStatus} Status        : *${status.toUpperCase()}*

📈 *Analisis Rata-Rata:* *${average}${unit}*
    `.trim();
  } catch (err) {
    console.error('[handleMonitoring Error]:', err.message);
    return '❌ Gagal mengambil data sensor dari database. Silakan coba beberapa saat lagi.';
  }
};
