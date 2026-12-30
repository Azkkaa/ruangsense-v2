import mqtt from 'mqtt';
import { logTraffic } from '../utils/logger.js';

const options = {
  reconnectPeriod: 5000
};

if (process.env.MQTT_USERNAME && process.env.MQTT_PASSWORD) {
  options.username = process.env.MQTT_USERNAME;
  options.password = process.env.MQTT_PASSWORD;
}

const mqttClient = mqtt.connect(process.env.MQTT_BROKER, options);

const rawPublish = mqttClient.publish.bind(mqttClient);
mqttClient.publish = (topic, message, opts, callback) => {
  const payload = typeof message === 'string' ? message : message.toString();
  logTraffic('OUT', 'MQTT', topic, payload);
  return rawPublish(topic, message, opts, callback);
};

mqttClient.on('connect', () => {
  logTraffic('OUT', 'MQTT', 'connected', { broker: process.env.MQTT_BROKER });
  mqttClient.subscribe('ruangsense-v2/device/+/status');
  mqttClient.subscribe('ruangsense-v2/device/+/sensor_data');
});

mqttClient.on('error', (err) => {
  logTraffic('IN', 'MQTT', 'error', { message: err.message });
});

export default mqttClient;
