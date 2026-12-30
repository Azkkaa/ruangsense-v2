import 'dotenv/config';
import crypto from 'crypto';

if (!globalThis.crypto) {
  globalThis.crypto = crypto;
}

import http from 'http';
import { Server } from 'socket.io';
import app from './src/app.js';
import connectDB from './src/config/db.js';
import mqttClient from './src/config/mqtt.js';
import { startListening } from './src/services/mqttHandler.js';
import { updateDeviceConfigSocket } from './src/controllers/deviceController.js';
import { initWhatsappBot } from './src/bot.js';
import { warmUpThresholdCache } from './src/services/deviceCacheService.js';
import { logTraffic } from './src/utils/logger.js';

const PORT = process.env.PORT;
const allowOrigin = process.env.ACCESS_CONTROL_ALLOW_ORIGIN;

const httpServer = http.createServer(app);

const io = new Server(httpServer, {
  cors: {
    origin: allowOrigin,
    methods: ['GET', 'POST']
  }
});

const originalTo = io.to.bind(io);
io.to = (room) => {
  const broadcaster = originalTo(room);
  const originalEmit = broadcaster.emit.bind(broadcaster);
  broadcaster.emit = (event, ...args) => {
    logTraffic('OUT', 'WS', event, { room, payload: args[0] });
    return originalEmit(event, ...args);
  };
  return broadcaster;
};

io.on('connection', (socket) => {
  logTraffic('IN', 'WS', 'connect', { socketId: socket.id });

  socket.on('join-device-room', (deviceId) => {
    socket.join(deviceId);
    logTraffic('IN', 'WS', 'join-device-room', { socketId: socket.id, deviceId });
  });

  socket.on('join-notif-room', (deviceId) => {
    socket.join(deviceId);
    logTraffic('IN', 'WS', 'join-notif-room', { socketId: socket.id, deviceId });
  });

  socket.on('leave-notif-room', (deviceId) => {
    socket.leave(deviceId);
    logTraffic('IN', 'WS', 'leave-notif-room', { socketId: socket.id, deviceId });
  });

  socket.on('leave-device-room', (deviceId) => {
    socket.leave(deviceId);
    logTraffic('IN', 'WS', 'leave-device-room', { socketId: socket.id, deviceId });
  });

  socket.on('update-device-config', (data) => {
    logTraffic('IN', 'WS', 'update-device-config', { socketId: socket.id, data });
    updateDeviceConfigSocket(data, mqttClient);
  });

  socket.on('disconnect', () => {
    logTraffic('IN', 'WS', 'disconnect', { socketId: socket.id });
  });
});

app.set('io', io);

const startServer = async () => {
  try {
    await connectDB();
    await warmUpThresholdCache();
    startListening(io);
    initWhatsappBot(io);

    httpServer.listen(PORT, () => {
      console.log(`[Starter] Server is listening on port ${PORT}...`);
    });
  } catch (err) {
    console.error('Failed to start the server:', err);
    process.exit(1);
  }
};

startServer();
