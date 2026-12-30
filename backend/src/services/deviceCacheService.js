import { pool } from '../config/db.js';

const thresholdCache = new Map();
const TTL_MS = 10 * 60 * 1000;

export const getDeviceThresholdCached = async (deviceId) => {
  const cached = thresholdCache.get(deviceId);
  const now = Date.now();

  if (cached && now - cached.cachedAt < TTL_MS) {
    return cached.data;
  }

  try {
    const { rows } = await pool.query(
      'SELECT threshold_gas, threshold_temp FROM devices WHERE device_id = $1 LIMIT 1',
      [deviceId]
    );
    const device = rows[0];

    const data = {
      threshold_temp: device?.threshold_temp ?? 34,
      threshold_gas: device?.threshold_gas ?? 10
    };

    thresholdCache.set(deviceId, { data, cachedAt: now });
    return data;
  } catch (err) {
    console.error(`[ThresholdCache] Error fetching threshold for device ${deviceId}:`, err.message);
    if (cached) return cached.data;
    return { threshold_temp: 34, threshold_gas: 10 };
  }
};

export const updateDeviceThresholdCache = (deviceId, newThresholds = {}) => {
  if (!deviceId || !newThresholds) return;
  const existing = thresholdCache.get(deviceId)?.data || { threshold_temp: 34, threshold_gas: 10 };

  const updatedData = {
    threshold_temp: newThresholds.threshold_temp !== undefined ? newThresholds.threshold_temp : existing.threshold_temp,
    threshold_gas: newThresholds.threshold_gas !== undefined ? newThresholds.threshold_gas : existing.threshold_gas
  };

  thresholdCache.set(deviceId, {
    data: updatedData,
    cachedAt: Date.now()
  });

  console.log(`[ThresholdCache] Cache updated for device ${deviceId}:`, updatedData);
};

export const invalidateDeviceThresholdCache = (deviceId) => {
  thresholdCache.delete(deviceId);
};

export const warmUpThresholdCache = async () => {
  try {
    const { rows: devices } = await pool.query(
      'SELECT device_id, threshold_gas, threshold_temp FROM devices'
    );
    const now = Date.now();

    for (const dev of devices) {
      if (dev.device_id) {
        thresholdCache.set(dev.device_id, {
          data: {
            threshold_temp: dev.threshold_temp ?? 34,
            threshold_gas: dev.threshold_gas ?? 10
          },
          cachedAt: now
        });
      }
    }
    console.log(`[ThresholdCache] Cache warmed up: ${devices.length} devices preloaded.`);
  } catch (err) {
    console.error('[ThresholdCache] Failed to warm up threshold cache:', err.message);
  }
};
