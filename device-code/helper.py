from machine import I2C, Pin
from umqtt.simple import MQTTClient
from mqtt_config import Topic, MQTT_BROKER
from device_id import DEVICE_ID
import ujson
import time
import machine
import ssd1306

def setup_mqtt():
  t = Topic(device_id=DEVICE_ID)
  client = MQTTClient(client_id=DEVICE_ID, server=MQTT_BROKER, keepalive=10)
  client.set_last_will(t.status, b"offline", retain=True, qos=1)
  return client

def count_ppm(raw_adc, baseline):
  if baseline <= 0:
    return 0

  ratio = raw_adc / baseline
  ppm = (ratio - 1.0) * 100

  if ppm < 0:
    ppm = 0

  return ppm

def setup_lcd():
  print("Initializing OLED Display...")
  try:
    i2c = I2C(0, scl=Pin(22), sda=Pin(21), freq=400000)
    devices = i2c.scan()
    if len(devices) == 0:
      print("No I2C devices found. Check connections.")
      return None
    return ssd1306.SSD1306_I2C(128, 64, i2c)
  except Exception:
    pass
  return None

def load_config():
  try:
    with open("config.json", "r") as f:
      return ujson.load(f)
  except OSError:
    default_config = {
      "WIFI_SSID": "",
      "WIFI_PASSWORD": "",
      "THRESHOLD_GAS_WARNING": 71,
      "THRESHOLD_GAS_DANGER": 151,
      "THRESHOLD_TEMP_WARNING": 34,
      "BUZZER_ALARM_ON": True
    }
    with open("config.json", "w") as f:
      ujson.dump(default_config, f)
    return default_config

def reset_to_factory(led, oled=None):
    print("\n[RESET] Menghapus Konfigurasi Wifi...")
    try:
        cfg = load_config()
        cfg["WIFI_SSID"] = ""
        cfg["WIFI_PASSWORD"] = ""
        
        with open("config.json", "w") as f:
            ujson.dump(cfg, f)
        print("[RESET] Konfigurasi Wifi di JSON Berhasil Dikosongkan!")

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
        print("Melakukan Restart Perangkat...")
        machine.reset()
    except Exception as e:
        print("Gagal Melakukan Konfigurasi:", e)