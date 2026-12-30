MQTT_BROKER = "broker.emqx.io"
MQTT_PORT = 1883
MQTT_USER = None
MQTT_PASS = None


class Topic:
  def __init__(self, device_id):
    prefix = "ruangsense-v2/device/" + device_id
    self.status = (prefix + "/status").encode()
    self.command = (prefix + "/command").encode()
    self.sensor_data = (prefix + "/sensor_data").encode()
