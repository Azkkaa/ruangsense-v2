import { pool } from '../config/db.js';
import { updateDeviceThresholdCache } from './deviceCacheService.js';

export const setThresholdDevice = async (deviceId, choice, valueInput, mqttClient) => {
  if (!choice || !valueInput) {
    return {
      success: false,
      message:
        '❌ *Format Salah!*\n\n' +
        'Gunakan format berikut:\n' +
        '• `!set-warning temp [angka]` (Contoh: `!set-warning temp 35`)\n' +
        '• `!set-warning gas [angka]` (Contoh: `!set-warning gas 15`)\n' +
        '• `!set-warning buzzer [on/off]` (Contoh: `!set-warning buzzer off`)'
    };
  }

  try {
    const { rows } = await pool.query(
      'SELECT status FROM devices WHERE device_id = $1 LIMIT 1',
      [deviceId]
    );
    const checkDevice = rows[0];

    if (!checkDevice) {
      return { success: false, message: `❌ Device dengan ID *${deviceId}* tidak ditemukan di database!` };
    }

    if (checkDevice.status === false || String(checkDevice.status).toLowerCase() === 'offline') {
      return {
        success: false,
        message: `⚠️ *Device Offline!*\nMohon nyalakan dulu perangkat *${deviceId}* sebelum mengubah konfigurasi.`
      };
    }
  } catch (err) {
    console.error('[setThresholdDevice Status Check Error]:', err.message);
  }

  const payload = { deviceId };
  const mqttPayload = {};
  let column;
  let dbValue;
  let cachePatch = null;

  if (choice === 'temp' || choice === 'suhu') {
    const tempValue = Number(valueInput);
    if (!Number.isFinite(tempValue) || tempValue < -20 || tempValue > 100) {
      return { success: false, message: '❌ Nilai suhu harus berupa angka antara -20 sampai 100!' };
    }
    column = 'threshold_temp';
    dbValue = tempValue;
    payload.THRESHOLD_TEMP = tempValue;
    mqttPayload.THRESHOLD_TEMP = tempValue;
    cachePatch = { threshold_temp: tempValue };
  } else if (choice === 'gas') {
    const gasValue = Number(valueInput);
    if (!Number.isFinite(gasValue) || gasValue < 0) {
      return { success: false, message: '❌ Nilai gas harus berupa angka >= 0!' };
    }
    column = 'threshold_gas';
    dbValue = gasValue;
    payload.THRESHOLD_GAS = gasValue;
    mqttPayload.THRESHOLD_GAS = gasValue;
    cachePatch = { threshold_gas: gasValue };
  } else if (choice === 'buzzer') {
    const state = valueInput.toLowerCase();
    if (state !== 'on' && state !== 'off' && state !== 'true' && state !== 'false') {
      return { success: false, message: '❌ Nilai status buzzer hanya menerima pilihan: `on` atau `off`!' };
    }
    const isBuzzerOn = state === 'on' || state === 'true';
    column = 'buzzer_alarm_on';
    dbValue = isBuzzerOn;
    payload.BUZZER_ALARM_ON = isBuzzerOn;
    mqttPayload.BUZZER_ALARM_ON = isBuzzerOn;
  } else {
    return { success: false, message: '❌ Pilihan tidak valid! Gunakan opsi `temp`, `gas`, atau `buzzer`.' };
  }

  try {
    await pool.query(
      `UPDATE devices SET ${column} = $1, updated_at = NOW() WHERE device_id = $2`,
      [dbValue, deviceId]
    );

    if (cachePatch) {
      updateDeviceThresholdCache(deviceId, cachePatch);
    }

    if (mqttClient && typeof mqttClient.publish === 'function') {
      const topic = `ruangsense-v2/device/${deviceId}/command`;
      mqttClient.publish(topic, JSON.stringify(mqttPayload), { qos: 1 });
    }

    const targetConfigName = choice === 'gas' ? 'THRESHOLD_GAS' : (choice === 'buzzer' ? 'BUZZER_ALARM_ON' : 'THRESHOLD_TEMP');
    const targetDisplayValue = choice === 'gas'
      ? `${payload.THRESHOLD_GAS} ppm`
      : (choice === 'buzzer' ? (payload.BUZZER_ALARM_ON ? 'TRUE' : 'FALSE') : `${payload.THRESHOLD_TEMP}°C`);

    return {
      success: true,
      message: `✅ Berhasil memperbarui konfigurasi! Perintah mengubah *${targetConfigName}* menjadi *${targetDisplayValue}* telah dikirim ke perangkat.`,
      payload
    };
  } catch (err) {
    console.error('[setThresholdDevice Error]:', err.message);
    return { success: false, message: '❌ Terjadi kegagalan server internal saat memperbarui konfigurasi.' };
  }
};
