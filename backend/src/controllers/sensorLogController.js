import { pool } from '../config/db.js';
import { formatDateTime } from '../utils/helper.js';

const classifySensorData = ({ temp, humid, gas }) => {
  let temp_status;
  if (temp <= 22) temp_status = 'cold';
  else if (temp < 33) temp_status = 'normal';
  else if (temp < 40) temp_status = 'hot';
  else temp_status = 'very hot';

  let humid_status;
  if (humid <= 40) humid_status = 'very dry';
  else if (humid < 65) humid_status = 'dry';
  else if (humid < 85) humid_status = 'normal';
  else humid_status = 'humid';

  let gas_status;
  if (gas <= 10) gas_status = 'normal';
  else if (gas < 25) gas_status = 'warning';
  else if (gas < 40) gas_status = 'danger';
  else gas_status = 'critical';

  return { temp_status, humid_status, gas_status };
};

const getBucketExpr = (interval) => {
  if (interval === '6h') {
    return "date_trunc('hour', created_at) - ((EXTRACT(HOUR FROM created_at)::int % 6) * INTERVAL '1 hour')";
  }
  if (interval === '1d') {
    return "date_trunc('day', created_at)";
  }
  return "date_trunc('hour', created_at)";
};

export const createSensorLogData = async (deviceId, data, io) => {
  try {
    const { temp, humid, gas } = data;
    const status = classifySensorData({ temp, humid, gas });

    const { rows } = await pool.query(
      `INSERT INTO sensor_logs (device_id, temp, temp_status, humid, humid_status, gas, gas_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, device_id, temp, humid, gas, temp_status, humid_status, gas_status, created_at AS "createdAt"`,
      [deviceId, temp, status.temp_status, humid, status.humid_status, gas, status.gas_status]
    );
    const newData = rows[0];

    const payload = {
      temp,
      temp_status: status.temp_status,
      humid,
      humid_status: status.humid_status,
      gas,
      gas_status: status.gas_status,
      time: formatDateTime(newData.createdAt)
    };

    io.to(deviceId).emit('device-data', payload);
    console.log(`[IoT Data] Broadcasted data to room ${deviceId}:`, payload);
    return { success: true, status, data: newData };
  } catch (err) {
    console.error('[SensorLogController] Error failed to process data:', err);
  }
};

export const createSensorLogDataHttp = async (req, res) => {
  try {
    const { deviceId, temp, humid, gas } = req.body;
    const status = classifySensorData({ temp, humid, gas });

    const { rows } = await pool.query(
      `INSERT INTO sensor_logs (device_id, temp, temp_status, humid, humid_status, gas, gas_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, device_id, temp, humid, gas, temp_status, humid_status, gas_status, created_at AS "createdAt"`,
      [deviceId, temp, status.temp_status, humid, status.humid_status, gas, status.gas_status]
    );

    return res.status(201).json({
      success: true,
      data: rows[0]
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: 'Internal Server Error!!',
      error: err.message
    });
  }
};

export const getTypeMonitoring = async (req, res) => {
  try {
    const { deviceId, command } = req.params;
    const typeMeaning = {
      suhu: 'temp',
      kelembapan: 'humid',
      gas: 'gas'
    };

    const col = typeMeaning[command];
    if (!col) {
      return res.status(422).json({
        success: false,
        message: 'Command must be field!',
        command
      });
    }

    const { rows } = await pool.query(
      `SELECT id, ${col}, ${col}_status, created_at AS "createdAt"
       FROM sensor_logs
       WHERE device_id = $1
       ORDER BY created_at DESC
       LIMIT 10`,
      [deviceId]
    );

    return res.status(200).json({
      success: true,
      logs: rows
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Internal Server Error!!',
      error: err.message
    });
  }
};

export const getSensorLogData = async (req, res) => {
  try {
    const { deviceId } = req.params;
    const totalDays = parseInt(req.query.days, 10) || 1;
    const interval = req.query.interval || '1h';

    const startDate = new Date();
    startDate.setDate(startDate.getDate() - totalDays);

    const bucketExpr = getBucketExpr(interval);
    const { rows: aggregatedLogs } = await pool.query(
      `SELECT
         ${bucketExpr} AS "sampleDate",
         AVG(temp)::float AS "avgTemp",
         AVG(humid)::float AS "avgHumid",
         AVG(gas)::float AS "avgGas"
       FROM sensor_logs
       WHERE device_id = $1 AND created_at >= $2
       GROUP BY 1
       ORDER BY "sampleDate" ASC
       LIMIT 100`,
      [deviceId, startDate]
    );

    res.status(200).json({
      success: true,
      message: `Berhasil mengagregasi data ${totalDays} hari terakhir dengan interval ${interval}`,
      totalData: aggregatedLogs.length,
      logs: aggregatedLogs
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Internal Server Error!!',
      error: err.message
    });
  }
};
