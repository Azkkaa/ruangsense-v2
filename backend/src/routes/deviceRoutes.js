import express from 'express';
import {
  createDevice,
  getDeviceId,
  getDeviceStatus
} from '../controllers/deviceController.js';

const router = express.Router();

router.get('/:deviceId', getDeviceId);
router.get('/:deviceId/status', getDeviceStatus);
router.post('/create', createDevice);

export default router;
