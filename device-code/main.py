from helper import count_ppm, setup_mqtt, setup_lcd, load_config, reset_to_factory
from machine import Pin, ADC
from mqtt_config import Topic
from device_id import DEVICE_ID
import asyncio
import dht
import ujson
import machine
import time

client = None
t = Topic(device_id=DEVICE_ID)
payload = {
  "device_id": DEVICE_ID,
  "temp": 0,
  "humid": 0,
  "gas": 0
}

config_data = load_config()

reset_active = False
sensor_ready = False

def setup_sensor():
  dht_pin = 15
  mq2_pin = 34

  dhtSensor = dht.DHT22(Pin(dht_pin))
  mq2Sensor = ADC(Pin(mq2_pin))
  mq2Sensor.atten(ADC.ATTN_11DB)

  class Sensor:
    def __init__(self, dhtSensor, mq2Sensor):
      self.dhtSensor = dhtSensor
      self.mq2Sensor = mq2Sensor

  if dhtSensor and mq2Sensor:
    return Sensor(dhtSensor=dhtSensor, mq2Sensor=mq2Sensor)
  else:
    return False

def mqtt_callback(topic, msg):
  global config_data
  print(f"[MQTT Recv] Topik: {topic.decode()} | Pesan: {msg.decode()}")

  try:
    data = ujson.loads(msg.decode())
    updated = False
    keys_to_check = [ 
      "THRESHOLD_GAS", 
      "THRESHOLD_TEMP", 
      "BUZZER_ALARM_ON"
    ]

    for key in keys_to_check:
      if key in data:
        config_data[key] = data[key]
        updated = True
        print(f"[Config] {key} diperbarui menjadi: {data[key]}")

    if updated:
      with open("config.json", "w") as f:
        ujson.dump(config_data, f)
      print("[Config] config.json berhasil diperbarui secara lokal!")
  except Exception as e:
      print("[MQTT Callback] Gagal memproses perintah config:", e)

async def mqtt_listener():
  global client

  while True:
    if client is not None:
      try:
        client.check_msg()

      except OSError as e:
        print("[MQTT] Listener error:", e)

        try:
          print("[MQTT] Recreating MQTT client...")

          try:
            client.disconnect()
          except Exception:
            pass

          client = setup_mqtt()
          client.set_callback(mqtt_callback)
          client.connect()
          client.publish(t.status, b"online", retain=True)
          client.subscribe(t.command)

          print("[MQTT] Reconnected and subscribed again.")

        except Exception as reconnect_err:
          print("[MQTT] Reconnect failed:", reconnect_err)

      except Exception as e:
        print("[MQTT] Unexpected error:", repr(e))

    await asyncio.sleep(1)

async def read_sensor (sensor, oled, baseline):
  global sensor_ready

  if not sensor:
    print("Failed to connect sensor. check the connection!!")
    return

  if oled:
    oled.fill(0)
    oled.text("Initializing", 0, 16)
    oled.text("RuangSense-v2", 0, 32)
    oled.show()
    await asyncio.sleep(2)

  while True:
    try:
      # Read DHT
      try:
        sensor.dhtSensor.measure()
        payload['temp'] = round(sensor.dhtSensor.temperature(), 2)
        payload['humid'] = round(sensor.dhtSensor.humidity(), 2)
      except Exception as dht_err:
        print(f"[Warn] Failed to read DHT sensor: {dht_err}")
        payload['temp'] = payload.get('temp', 0)
        payload['humid'] = payload.get('humid', 0)

      # Read MQ2
      raw_val = sensor.mq2Sensor.read()
      payload['gas'] = round(count_ppm(raw_val, baseline), 1)

      sensor_ready = True

      if oled and not reset_active:
        oled.fill(0)
        oled.text("-- RuangSense --", 0, 0)
        oled.text(f"Temp : {payload['temp']} C", 0, 20)
        oled.text(f"Humid: {int(payload['humid'])} %", 0, 36)
        oled.text(f"Gas  : {payload['gas']} ppm", 0, 52)
        oled.show()

      print(f"[DHT] Temperature: {payload['temp']}°C | Humidity: {payload['humid']}%")
      print(f"[MQ-2] Concentration: {payload['gas']} ppm")
    except Exception as e:
      print(f"Failed to read full sensor!! Error:{e}")
    await asyncio.sleep(2)

async def send_telementry_sensor():
  global sensor_ready
  while True:
    if not sensor_ready:
      await asyncio.sleep(0.5)
      continue

    if client is not None:
      try:
        sensor_payload = {
            "device_id": payload["device_id"],
            "temp": payload["temp"],
            "humid": payload["humid"],
            "gas": payload["gas"]
        }
        print("[Telemetry] Sending sensor data:", sensor_payload)
        
        json_payload = ujson.dumps(sensor_payload).encode()
        client.publish(t.sensor_data, json_payload)
      except Exception as e:
        print("Failed to send sensor data:", e)
        await asyncio.sleep(2)
        machine.reset()
    await asyncio.sleep(8)

async def buzzer_control():
  buzzer = Pin(14, Pin.OUT)
  buzzer.value(1)

  while True:
    th_gas = config_data.get("THRESHOLD_GAS", 10)
    th_temp = config_data.get("THRESHOLD_TEMP", 34)
    is_buzzer_on = config_data.get("BUZZER_ALARM_ON", True)

    if not is_buzzer_on:
      buzzer.value(1)
      await asyncio.sleep(1)
      continue

    if payload["gas"] > th_gas or payload["temp"] > th_temp:
      buzzer.value(0)
      await asyncio.sleep(0.5)
      buzzer.value(1)
      await asyncio.sleep(0.5)
    else:
      buzzer.value(1)
      await asyncio.sleep(1)

led = Pin(2, Pin.OUT, value=0)
reset_btn = Pin(4, Pin.IN, Pin.PULL_UP)

async def check_reset_button(oled):
  global reset_active
  press_duration = 0
  while True:
    if reset_btn.value() == 0:
      reset_active = True
      press_duration += 1
      print(f"[RESET DETECTED] Button has been press: {press_duration} second(s)...")
      led.value(not led.value())
      if oled:
        oled.fill(0)
        oled.text("== RESET MODE ==", 0, 0)
        oled.text("Hold button...", 0, 24)
        oled.text(f"Reset in: {press_duration}s", 0, 44)
        oled.show()

      if press_duration >= 3:
        reset_to_factory(led, oled)
    else:
      if press_duration > 0:
        press_duration = 0
        reset_active = False
        led.value(0)
        print("[RESET CANCELLED] Button released before 3 seconds.")
        if oled:
          oled.fill(0)
          oled.show()
    await asyncio.sleep(1)

def calibrate_mq2_baseline(mq2_adc, samples=30, delay=0.2):
  total = 0

  for _ in range(samples):
    total += mq2_adc.read()
    time.sleep(delay)

  baseline = total / samples
  print("Baseline MQ-2:", baseline)
  return baseline

async def main():
  global client

  print("--- RuangSense v2: Monitoring System ---")

  oled = setup_lcd()
  sensor = setup_sensor()
  
  if not sensor:
    print("Failed to setup sensor!")
    return

  # print("[MQ-2] Warming up for 3 minutes...")
  if oled:
    oled.fill(0)
    oled.text("System OK!", 0, 0)
    oled.show()
    await asyncio.sleep(1)

  # await asyncio.sleep(180)

  print("[MQ-2] Calibrating baseline...")
  baseline = calibrate_mq2_baseline(sensor.mq2Sensor, samples=30, delay=0.2)
  try:
    client = setup_mqtt()
    client.set_callback(mqtt_callback)
    client.connect()
    print("[MQTT] Connected to Broker!")
    client.publish(t.status, b"online", retain=True)

    client.subscribe(t.command)
    print(f"[MQTT] Subscribe to {t.command.decode()}")

    await asyncio.gather(
      read_sensor(sensor, oled, baseline),
      buzzer_control(),
      mqtt_listener(),
      send_telementry_sensor(),
      check_reset_button(oled)
    )
  except asyncio.CancelledError:
    print("Tasks cancelled.")
  except Exception as e:
    print("Error:", e)
  finally:
    if client is not None:
      try:
        client.publish(t.status, b"offline", retain=True)
        client.disconnect()
      except Exception:
        pass

try:
  asyncio.run(main())
except KeyboardInterrupt:
  pass
