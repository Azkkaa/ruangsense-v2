import { pool } from '../config/db.js';
import { formatAndMaskResponse } from '../utils/helper.js';
import { updateDeviceThresholdCache } from '../services/deviceCacheService.js';

const DEVICE_COLUMNS = `
  id, name, device_id, status, threshold_gas, threshold_temp,
  buzzer_alarm_on, last_seen, created_at AS "createdAt", updated_at AS "updatedAt"
`;

export const createDevice = async (req, res) => {
  try {
    const { name, device_id } = req.body;

    const { rows } = await pool.query(
      `INSERT INTO devices (name, device_id)
       VALUES (COALESCE($1, 'device-name'), $2)
       RETURNING ${DEVICE_COLUMNS}`,
      [name ?? null, device_id]
    );
    const newData = rows[0];

    updateDeviceThresholdCache(device_id, {
      threshold_temp: newData.threshold_temp,
      threshold_gas: newData.threshold_gas
    });

    res.status(201).json({
      success: true,
      data: newData
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Internal Server Error!!',
      error: err.message
    });
  }
};

export const getDeviceStatus = async (req, res) => {
  try {
    const { deviceId } = req.params;

    const { rows: deviceRows } = await pool.query(
      `SELECT ${DEVICE_COLUMNS} FROM devices WHERE device_id = $1 LIMIT 1`,
      [deviceId]
    );
    const device = deviceRows[0];

    if (!device) {
      return res.status(404).json({
        success: false,
        message: 'Device tidak ditemukan!'
      });
    }

    const [logsResult, userDeviceResult] = await Promise.all([
      pool.query(
        `SELECT id, device_id, temp, humid, gas, temp_status, humid_status, gas_status, created_at AS "createdAt"
         FROM sensor_logs
         WHERE device_id = $1
         ORDER BY created_at DESC
         LIMIT 10`,
        [deviceId]
      ),
      pool.query(
        'SELECT whatsapp_number FROM user_devices WHERE device_id = $1 LIMIT 1',
        [deviceId]
      )
    ]);

    const userDevice = userDeviceResult.rows[0];

    return res.status(200).json({
      success: true,
      device,
      logs: logsResult.rows,
      devicePhone: formatAndMaskResponse(userDevice?.whatsapp_number) || null,
      isOnline: device.status,
      last_seen: device.status ? null : device.last_seen
    });
  } catch (err) {
    console.error('[getDeviceStatus]', err);
    return res.status(500).json({
      success: false,
      message: 'Internal Server Error!!'
    });
  }
};

export const getDeviceId = async (req, res) => {
  try {
    const { deviceId } = req.params;

    const { rows } = await pool.query(
      `SELECT ${DEVICE_COLUMNS} FROM devices WHERE device_id = $1 LIMIT 1`,
      [deviceId]
    );
    const device = rows[0];

    if (!device) {
      return res.status(404).json({
        success: false,
        message: `Device with id ${deviceId} was not found!!`
      });
    }

    res.status(200).json({
      success: true,
      message: 'Getting device data',
      device
    });
  } catch (err) {
    console.error('[getDeviceId]', err);
    res.status(500).json({
      success: false,
      message: 'Internal Server Error!!'
    });
  }
};

export const updateDeviceConfigHTTP = async (req, res, mqttClient) => {
  try {
    const { deviceId, THRESHOLD_TEMP, THRESHOLD_GAS, BUZZER_ALARM_ON } = req.body;

    if (!deviceId) {
      return res.status(400).json({ success: false, message: 'Device ID must be field!!' });
    }

    const fields = [];
    const values = [];
    const mqttPayload = {};

    if (THRESHOLD_TEMP !== undefined) {
      values.push(THRESHOLD_TEMP);
      fields.push(`threshold_temp = $${values.length}`);
      mqttPayload.THRESHOLD_TEMP = THRESHOLD_TEMP;
    }
    if (THRESHOLD_GAS !== undefined) {
      values.push(THRESHOLD_GAS);
      fields.push(`threshold_gas = $${values.length}`);
      mqttPayload.THRESHOLD_GAS = THRESHOLD_GAS;
    }
    if (BUZZER_ALARM_ON !== undefined) {
      values.push(BUZZER_ALARM_ON);
      fields.push(`buzzer_alarm_on = $${values.length}`);
      mqttPayload.BUZZER_ALARM_ON = BUZZER_ALARM_ON;
    }

    if (fields.length === 0) {
      return res.status(400).json({ success: false, message: 'No configuration fields provided!' });
    }

    values.push(deviceId);
    const { rows } = await pool.query(
      `UPDATE devices
       SET ${fields.join(', ')}, updated_at = NOW()
       WHERE device_id = $${values.length}
       RETURNING ${DEVICE_COLUMNS}`,
      values
    );
    const updatedDevice = rows[0];

    if (!updatedDevice) {
      return res.status(404).json({ success: false, message: 'Device not found!!' });
    }

    if (THRESHOLD_TEMP !== undefined || THRESHOLD_GAS !== undefined) {
      updateDeviceThresholdCache(deviceId, {
        ...(THRESHOLD_TEMP !== undefined && { threshold_temp: THRESHOLD_TEMP }),
        ...(THRESHOLD_GAS !== undefined && { threshold_gas: THRESHOLD_GAS })
      });
    }

    const topic = `ruangsense-v2/device/${deviceId}/command`;
    mqttClient.publish(topic, JSON.stringify(mqttPayload), { qos: 1 });

    return res.status(200).json({
      success: true,
      message: 'Successfully saving configure to database and device!',
      data: updatedDevice
    });
  } catch (error) {
    console.error('[updateDeviceConfigHTTP]', error);
    return res.status(500).json({
      success: false,
      message: 'Internal Server Error!!'
    });
  }
};

export const updateDeviceStatus = async (statusPayload, io) => {
  try {
    const isOnline = statusPayload.status === 'online';
    const query = isOnline
      ? 'UPDATE devices SET status = $1, updated_at = NOW() WHERE device_id = $2'
      : 'UPDATE devices SET status = $1, last_seen = NOW(), updated_at = NOW() WHERE device_id = $2';

    await pool.query(query, [isOnline, statusPayload.deviceId]);

    io.to(statusPayload.deviceId).emit('device-status', statusPayload);
    console.log(`[DeviceController] Broadcasted status to room ${statusPayload.deviceId}:`, statusPayload);
  } catch (err) {
    console.error('[DeviceController] Failed to broadcast status:', err);
  }
};

export const updateDeviceConfigSocket = async (data, mqttClient) => {
  try {
    const { deviceId, THRESHOLD_TEMP, THRESHOLD_GAS, BUZZER_ALARM_ON } = data;

    const fields = [];
    const values = [];
    const mqttPayload = {};

    if (THRESHOLD_TEMP !== undefined) {
      values.push(THRESHOLD_TEMP);
      fields.push(`threshold_temp = $${values.length}`);
      mqttPayload.THRESHOLD_TEMP = THRESHOLD_TEMP;
    }
    if (THRESHOLD_GAS !== undefined) {
      values.push(THRESHOLD_GAS);
      fields.push(`threshold_gas = $${values.length}`);
      mqttPayload.THRESHOLD_GAS = THRESHOLD_GAS;
    }
    if (BUZZER_ALARM_ON !== undefined) {
      values.push(BUZZER_ALARM_ON);
      fields.push(`buzzer_alarm_on = $${values.length}`);
      mqttPayload.BUZZER_ALARM_ON = BUZZER_ALARM_ON;
    }

    if (fields.length === 0) return;

    values.push(deviceId);
    await pool.query(
      `UPDATE devices
       SET ${fields.join(', ')}, updated_at = NOW()
       WHERE device_id = $${values.length}`,
      values
    );

    if (THRESHOLD_TEMP !== undefined || THRESHOLD_GAS !== undefined) {
      updateDeviceThresholdCache(deviceId, {
        ...(THRESHOLD_TEMP !== undefined && { threshold_temp: THRESHOLD_TEMP }),
        ...(THRESHOLD_GAS !== undefined && { threshold_gas: THRESHOLD_GAS })
      });
    }

    const topic = `ruangsense-v2/device/${deviceId}/command`;
    mqttClient.publish(topic, JSON.stringify(mqttPayload), { qos: 1 });
    console.log(`[Socket->Database->MQTT] Sukses sinkronisasi untuk device: ${deviceId}`);
  } catch (error) {
    console.error('Gagal memproses update config via Socket:', error);
  }
};
