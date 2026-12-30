export const formatAndMaskResponse = (rawNumber) => {
  if (!rawNumber) return null;

  const cleanNum = String(rawNumber).replace(/\D/g, '');

  if (cleanNum.startsWith('62')) {
    const localPart = '0' + cleanNum.slice(2);
    const prefix = localPart.slice(0, 3);
    const suffix = localPart.slice(-3);
    const maskedLength = Math.max(0, localPart.length - 6);
    return `+62 ${prefix}${'*'.repeat(maskedLength)}${suffix}`;
  }

  if (cleanNum.length > 6) {
    return `${cleanNum.slice(0, 3)}****${cleanNum.slice(-3)}`;
  }

  return cleanNum;
};

export const formatDateTime = (isoString) => {
  const date = new Date(isoString);
  const yy = String(date.getFullYear());
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');

  return `${dd}/${mm}/${yy} ${hh}:${min}:${ss}`;
};

export const formatTime = (isoString) => {
  const date = new Date(isoString);
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');

  return `${hh}:${min}:${ss}`;
};

export const emojiStatusCondition = (typeStatus, status) => {
  switch (typeStatus) {
    case 'temp':
      if (status === 'cold') return '🔵';
      if (status === 'normal') return '🟢';
      if (status === 'hot') return '🟡';
      if (status === 'very hot') return '🔴';
      break;
    case 'humid':
      if (status === 'very dry') return '🟤';
      if (status === 'dry') return '🟡';
      if (status === 'normal') return '🟢';
      if (status === 'humid') return '🔴';
      break;
    case 'gas':
      if (status === 'normal') return '🟢';
      if (status === 'warning') return '🟡';
      if (status === 'danger') return '🟠';
      if (status === 'critical') return '🔴';
      break;
  }
};

export const parsePeriod = (periodInput) => {
  if (!periodInput) {
    return { isValid: true, totalDays: 1, interval: '1h', message: 'Default 1 day' };
  }

  const match = periodInput.toLowerCase().trim().match(/^(\d+)([dwm])$/);
  if (!match) {
    return {
      isValid: false,
      message: '❌ Format periode salah! Gunakan angka diikuti d/w/m.\nContoh: `!grafik 3d`, `!grafik 2w`, `!grafik 1m`'
    };
  }

  const value = parseInt(match[1], 10);
  const unit = match[2];

  let totalDays = 0;
  let interval = '1d';

  switch (unit) {
    case 'd':
      totalDays = value;
      interval = '1h';
      break;
    case 'w':
      totalDays = value * 7;
      interval = '6h';
      break;
    case 'm':
      totalDays = value * 30;
      interval = '1d';
      break;
  }

  if (totalDays > 365) {
    return {
      isValid: false,
      message: '❌ Batas maksimal pelaporan grafik adalah 1 tahun (365 hari atau 12m)!'
    };
  }

  return { isValid: true, totalDays, interval, message: 'success' };
};

export const extractPhoneNumber = (jid) => {
  if (!jid || typeof jid !== 'string') return null;
  return jid.split('@')[0].split(':')[0];
};

export const validateSensorPayload = (payload) => {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { valid: false, reason: 'Payload must be an object' };
  }

  const { temp, humid, gas } = payload;

  if (typeof temp !== 'number' || !Number.isFinite(temp) || temp < -20 || temp > 100) {
    return { valid: false, reason: 'Invalid temp (expected number -20..100)' };
  }
  if (typeof humid !== 'number' || !Number.isFinite(humid) || humid < 0 || humid > 100) {
    return { valid: false, reason: 'Invalid humid (expected number 0..100)' };
  }
  if (typeof gas !== 'number' || !Number.isFinite(gas) || gas < 0) {
    return { valid: false, reason: 'Invalid gas (expected number >= 0)' };
  }

  return { valid: true };
};

export const validateDeviceConfigPayload = (payload) => {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { valid: false, reason: 'Payload must be an object' };
  }

  const { deviceId, THRESHOLD_TEMP, THRESHOLD_GAS, BUZZER_ALARM_ON } = payload;

  if (typeof deviceId !== 'string' || !deviceId.trim()) {
    return { valid: false, reason: 'Invalid deviceId' };
  }

  if (THRESHOLD_TEMP === undefined && THRESHOLD_GAS === undefined && BUZZER_ALARM_ON === undefined) {
    return { valid: false, reason: 'At least one config field is required' };
  }

  if (THRESHOLD_TEMP !== undefined) {
    if (typeof THRESHOLD_TEMP !== 'number' || !Number.isFinite(THRESHOLD_TEMP) || THRESHOLD_TEMP < -20 || THRESHOLD_TEMP > 100) {
      return { valid: false, reason: 'Invalid THRESHOLD_TEMP (expected number -20..100)' };
    }
  }

  if (THRESHOLD_GAS !== undefined) {
    if (typeof THRESHOLD_GAS !== 'number' || !Number.isFinite(THRESHOLD_GAS) || THRESHOLD_GAS < 0) {
      return { valid: false, reason: 'Invalid THRESHOLD_GAS (expected number >= 0)' };
    }
  }

  if (BUZZER_ALARM_ON !== undefined && typeof BUZZER_ALARM_ON !== 'boolean') {
    return { valid: false, reason: 'Invalid BUZZER_ALARM_ON (expected boolean)' };
  }

  return { valid: true };
};
