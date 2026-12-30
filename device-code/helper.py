from machine import I2C, Pin
from umqtt.simple import MQTTClient
from mqtt_config import Topic, MQTT_BROKER, MQTT_PORT, MQTT_USER, MQTT_PASS
from device_id import DEVICE_ID
import gc
import ujson
import time
import machine
import ssd1306


def setup_mqtt():
  t = Topic(device_id=DEVICE_ID)
  user = MQTT_USER if MQTT_USER else None
  password = MQTT_PASS if (MQTT_USER and MQTT_PASS) else None
  client = MQTTClient(
    client_id=DEVICE_ID,
    server=MQTT_BROKER,
    port=MQTT_PORT,
    user=user,
    password=password,
    keepalive=10
  )
  client.set_last_will(t.status, b"offline", retain=True, qos=1)
  return client


def count_ppm(raw_adc, baseline):
  if baseline <= 0:
    return 0

  ppm = ((raw_adc / baseline) - 1.0) * 100
  return 0 if ppm < 0 else ppm


def setup_lcd():
  try:
    i2c = I2C(0, scl=Pin(22), sda=Pin(21), freq=400000)
    if len(i2c.scan()) == 0:
      return None
    return ssd1306.SSD1306_I2C(128, 64, i2c)
  except Exception:
    return None


def load_config():
  try:
    with open("config.json", "r") as f:
      return ujson.load(f)
  except (OSError, ValueError):
    default_config = {
      "WIFI_SSID": "",
      "WIFI_PASSWORD": "",
      "THRESHOLD_GAS": 10,
      "THRESHOLD_TEMP": 34,
      "BUZZER_ALARM_ON": True
    }
    with open("config.json", "w") as f:
      ujson.dump(default_config, f)
    gc.collect()
    return default_config


def reset_to_factory(led, oled=None):
  print("\n[RESET] Clearing Wi-Fi config...")
  try:
    cfg = load_config()
    cfg["WIFI_SSID"] = ""
    cfg["WIFI_PASSWORD"] = ""

    with open("config.json", "w") as f:
      ujson.dump(cfg, f)

    if oled:
      oled.fill(0)
      oled.text("== RESETTING ==", 0, 10)
      oled.text("Wifi Cleared!", 0, 30)
      oled.text("Restarting...", 0, 50)
      oled.show()

    for _ in range(10):
      led.value(not led.value())
      time.sleep(0.1)

    led.value(0)
    time.sleep(0.5)
    gc.collect()
    machine.reset()
  except Exception as e:
    print("[RESET] Error:", e)
