import express from 'express';
import { getSensorLogData, getTypeMonitoring } from '../controllers/sensorLogController.js';

const router = express.Router();

router.get('/:deviceId', getSensorLogData);
router.get('/:deviceId/:command', getTypeMonitoring);

export default router;
