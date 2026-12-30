import { pool } from '../config/db.js';

export const createWhatsappUserDevice = async (req, res) => {
  try {
    const whatsappChatId = String(req.body.whatsapp_chat_id || '').trim();
    const whatsappNumber = String(req.body.whatsapp_number || '').trim();
    const deviceId = String(req.body.device_id || '').trim();

    const invalidValues = ['[object Object]', 'undefined', 'null', ''];
    if (
      invalidValues.includes(whatsappChatId) ||
      invalidValues.includes(whatsappNumber) ||
      invalidValues.includes(deviceId)
    ) {
      return res.status(400).json({
        success: false,
        message: 'Invalid input format!'
      });
    }

    const dbClient = await pool.connect();
    let updatedPairing;
    try {
      await dbClient.query('BEGIN');
      await dbClient.query(
        'DELETE FROM user_devices WHERE whatsapp_chat_id = $1 AND device_id <> $2',
        [whatsappChatId, deviceId]
      );
      const { rows } = await dbClient.query(
        `INSERT INTO user_devices (device_id, whatsapp_chat_id, whatsapp_number)
         VALUES ($1, $2, $3)
         ON CONFLICT (device_id) DO UPDATE SET
           whatsapp_chat_id = EXCLUDED.whatsapp_chat_id,
           whatsapp_number = EXCLUDED.whatsapp_number,
           updated_at = NOW()
         RETURNING id, device_id, whatsapp_chat_id, whatsapp_number, created_at AS "createdAt", updated_at AS "updatedAt"`,
        [deviceId, whatsappChatId, whatsappNumber]
      );
      await dbClient.query('COMMIT');
      updatedPairing = rows[0];
    } catch (dbErr) {
      await dbClient.query('ROLLBACK');
      throw dbErr;
    } finally {
      dbClient.release();
    }

    return res.status(200).json({
      success: true,
      message: 'Device successfully paired!',
      data: updatedPairing
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: 'Internal Server Error!!',
      error: err.message
    });
  }
};

export const getAllWhatsappUserDevices = async (req, res) => {
  try {
    const { rows: pairings } = await pool.query(
      'SELECT whatsapp_number, whatsapp_chat_id, device_id FROM user_devices'
    );

    return res.status(200).json({
      success: true,
      pairings
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: 'Internal Server Error',
      error: err.message
    });
  }
};
