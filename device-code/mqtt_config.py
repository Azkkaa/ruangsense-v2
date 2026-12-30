MQTT_BROKER="broker.emqx.io"
class Topic:
  def __init__(self, device_id):
    self.status = f"ruangsense-v2/device/{device_id}/status".encode()
    self.command = f"ruangsense-v2/device/{device_id}/command".encode()
    self.sensor_data = f"ruangsense-v2/device/{device_id}/sensor_data".encode()