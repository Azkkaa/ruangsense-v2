import { sendSensorAlertWhatsApp } from '../bot.js';
import mqtt from '../config/mqtt.js';
import { updateDeviceStatus } from '../controllers/deviceController.js';
import { createSensorLogData } from '../controllers/sensorLogController.js';
import { validateSensorPayload } from '../utils/helper.js';
import { logTraffic } from '../utils/logger.js';
import { getDeviceThresholdCached } from './deviceCacheService.js';

export const startListening = (io) => {
  mqtt.on('message', async (topic, message) => {
    const msgStr = message.toString();
    const deviceId = topic.split('/')[2];
    if (!deviceId) return;

    if (topic.endsWith('/sensor_data')) {
      let parsedData;
      try {
        parsedData = JSON.parse(msgStr);
      } catch {
        logTraffic('IN', 'MQTT', `${topic}:invalid`, { reason: 'Malformed JSON', raw: msgStr });
        return;
      }

      const validation = validateSensorPayload(parsedData);
      if (!validation.valid) {
        logTraffic('IN', 'MQTT', `${topic}:invalid`, { reason: validation.reason, payload: parsedData });
        return;
      }

      logTraffic('IN', 'MQTT', topic, parsedData);

      try {
        const resultData = await createSensorLogData(deviceId, parsedData, io);
        if (!resultData?.success) return;

        const { temp, gas } = parsedData;
        const { threshold_temp: thresholdTemp = 34, threshold_gas: thresholdGas = 10 } =
          (await getDeviceThresholdCached(deviceId)) || {};

        const isTempDanger = temp >= thresholdTemp;
        const isGasDanger = gas >= thresholdGas;

        if (isTempDanger || isGasDanger) {
          const timeString = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });
          await sendSensorAlertWhatsApp({
            device_id: deviceId,
            time: timeString,
            isTempDanger,
            isGasDanger,
            temp_value: temp,
            temp_status: resultData.status?.temp_status || 'normal',
            gas_value: gas,
            gas_status: resultData.status?.gas_status || 'normal'
          });
        }
      } catch (err) {
        console.error('[MQTT] Error processing sensor_data:', err);
      }
    } else if (topic.endsWith('/status')) {
      const normalizedStatus = msgStr.trim().toLowerCase();
      if (normalizedStatus !== 'online' && normalizedStatus !== 'offline') {
        logTraffic('IN', 'MQTT', `${topic}:invalid`, { reason: 'Expected online/offline', raw: msgStr });
        return;
      }

      logTraffic('IN', 'MQTT', topic, { deviceId, status: normalizedStatus });

      try {
        await updateDeviceStatus({ deviceId, status: normalizedStatus }, io);
      } catch (err) {
        console.error('[MQTT] Error processing status:', err);
      }
    }
  });
};
