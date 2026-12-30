import mqtt from 'mqtt';
import { logTraffic } from '../utils/logger.js';

const mqttClient = mqtt.connect(process.env.MQTT_BROKER);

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

export default mqttClient;
