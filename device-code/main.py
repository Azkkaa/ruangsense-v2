from helper import count_ppm, setup_mqtt, setup_lcd, load_config, reset_to_factory
from machine import Pin, ADC
from mqtt_config import Topic
from device_id import DEVICE_ID
import asyncio
import dht
import gc
import ujson
import machine
import time

MAX_PUBLISH_FAILS = 5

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

led = Pin(2, Pin.OUT, value=0)
reset_btn = Pin(4, Pin.IN, Pin.PULL_UP)


def setup_sensor():
  dht_sensor = dht.DHT22(Pin(15))
  mq2_sensor = ADC(Pin(34))
  mq2_sensor.atten(ADC.ATTN_11DB)
  return dht_sensor, mq2_sensor


def is_valid_number(val):
  return isinstance(val, (int, float)) and not isinstance(val, bool)


def reconnect_mqtt():
  global client
  if client is not None:
    try:
      client.disconnect()
    except Exception:
      pass
    client = None

  gc.collect()
  new_client = setup_mqtt()
  new_client.set_callback(mqtt_callback)
  new_client.connect()
  new_client.publish(t.status, b"online", retain=True)
  new_client.subscribe(t.command)
  client = new_client


def mqtt_callback(topic, msg):
  global config_data
  try:
    try:
      data = ujson.loads(msg)
    except ValueError:
      print("[MQTT Callback] Invalid JSON payload")
      return

    if not isinstance(data, dict):
      print("[MQTT Callback] Payload must be a JSON object")
      return

    updated = False

    if "THRESHOLD_TEMP" in data:
      val = data["THRESHOLD_TEMP"]
      if is_valid_number(val) and 0 <= val <= 100:
        config_data["THRESHOLD_TEMP"] = val
        updated = True
      else:
        print("[Config] Rejected THRESHOLD_TEMP:", val)

    if "THRESHOLD_GAS" in data:
      val = data["THRESHOLD_GAS"]
      if is_valid_number(val) and val >= 0:
        config_data["THRESHOLD_GAS"] = val
        updated = True
      else:
        print("[Config] Rejected THRESHOLD_GAS:", val)

    if "BUZZER_ALARM_ON" in data:
      val = data["BUZZER_ALARM_ON"]
      if isinstance(val, bool):
        config_data["BUZZER_ALARM_ON"] = val
        updated = True
      else:
        print("[Config] Rejected BUZZER_ALARM_ON:", val)

    if updated:
      with open("config.json", "w") as f:
        ujson.dump(config_data, f)
      print("[Config] Updated config.json")
  except Exception as e:
    print("[MQTT Callback] Error:", e)
  finally:
    gc.collect()


async def mqtt_listener():
  while True:
    if client is not None:
      try:
        client.check_msg()
      except OSError as e:
        print("[MQTT] Listener error:", e)
        try:
          reconnect_mqtt()
          print("[MQTT] Reconnected")
        except Exception as reconnect_err:
          print("[MQTT] Reconnect failed:", reconnect_err)
        gc.collect()
      except Exception as e:
        print("[MQTT] Unexpected error:", repr(e))
    await asyncio.sleep(1)


async def read_sensor(dht_sensor, mq2_sensor, oled, baseline):
  global sensor_ready

  if oled:
    oled.fill(0)
    oled.text("Initializing", 0, 16)
    oled.text("RuangSense-v2", 0, 32)
    oled.show()
    await asyncio.sleep(2)

  last_display = None

  while True:
    try:
      try:
        dht_sensor.measure()
        payload["temp"] = round(dht_sensor.temperature(), 2)
        payload["humid"] = round(dht_sensor.humidity(), 2)
      except Exception as dht_err:
        print("[Warn] DHT read failed:", dht_err)

      payload["gas"] = round(count_ppm(mq2_sensor.read(), baseline), 1)
      sensor_ready = True

      if oled:
        if reset_active:
          last_display = None
        else:
          current = (payload["temp"], int(payload["humid"]), payload["gas"])
          if current != last_display:
            oled.fill(0)
            oled.text("-- RuangSense --", 0, 0)
            oled.text("Temp : {} C".format(current[0]), 0, 20)
            oled.text("Humid: {} %".format(current[1]), 0, 36)
            oled.text("Gas  : {} ppm".format(current[2]), 0, 52)
            oled.show()
            last_display = current
    except Exception as e:
      print("[Sensor] Read error:", e)
    await asyncio.sleep(2)


async def send_telementry_sensor():
  fail_count = 0

  while True:
    if not sensor_ready:
      await asyncio.sleep(0.5)
      continue

    try:
      if client is None:
        reconnect_mqtt()
      json_payload = ujson.dumps(payload).encode()
      client.publish(t.sensor_data, json_payload)
      json_payload = None
      fail_count = 0
      gc.collect()
    except Exception as e:
      fail_count += 1
      print("[Telemetry] Publish failed ({}/{}): {}".format(fail_count, MAX_PUBLISH_FAILS, e))
      try:
        reconnect_mqtt()
        print("[Telemetry] MQTT reconnected")
      except Exception as reconnect_err:
        print("[Telemetry] Reconnect failed:", reconnect_err)

      gc.collect()
      if fail_count >= MAX_PUBLISH_FAILS:
        print("[Telemetry] Max publish retries reached, rebooting...")
        await asyncio.sleep(1)
        machine.reset()

    await asyncio.sleep(8)


async def buzzer_control():
  buzzer = Pin(14, Pin.OUT)
  buzzer.value(1)

  while True:
    if not config_data.get("BUZZER_ALARM_ON", True):
      buzzer.value(1)
      await asyncio.sleep(1)
      continue

    th_gas = config_data.get("THRESHOLD_GAS", 10)
    th_temp = config_data.get("THRESHOLD_TEMP", 34)

    if payload["gas"] > th_gas or payload["temp"] > th_temp:
      buzzer.value(0)
      await asyncio.sleep(0.5)
      buzzer.value(1)
      await asyncio.sleep(0.5)
    else:
      buzzer.value(1)
      await asyncio.sleep(1)


async def check_reset_button(oled):
  global reset_active
  press_duration = 0

  while True:
    if reset_btn.value() == 0:
      reset_active = True
      press_duration += 1
      led.value(not led.value())
      if oled:
        oled.fill(0)
        oled.text("== RESET MODE ==", 0, 0)
        oled.text("Hold button...", 0, 24)
        oled.text("Reset in: {}s".format(press_duration), 0, 44)
        oled.show()

      if press_duration >= 3:
        reset_to_factory(led, oled)
    elif press_duration > 0:
      press_duration = 0
      reset_active = False
      led.value(0)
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
  print("[MQ-2] Baseline:", baseline)
  return baseline


async def main():
  oled = setup_lcd()
  dht_sensor, mq2_sensor = setup_sensor()

  if oled:
    oled.fill(0)
    oled.text("System OK!", 0, 0)
    oled.show()
    await asyncio.sleep(1)

  baseline = calibrate_mq2_baseline(mq2_sensor, samples=30, delay=0.2)

  try:
    reconnect_mqtt()
    print("[MQTT] Connected and subscribed")
    gc.collect()

    await asyncio.gather(
      read_sensor(dht_sensor, mq2_sensor, oled, baseline),
      buzzer_control(),
      mqtt_listener(),
      send_telementry_sensor(),
      check_reset_button(oled)
    )
  except asyncio.CancelledError:
    print("Tasks cancelled.")
  except Exception as e:
    print("[Main] Error:", e)
  finally:
    if client is not None:
      try:
        client.publish(t.status, b"offline", retain=True)
        client.disconnect()
      except Exception:
        pass
    gc.collect()


try:
  asyncio.run(main())
except KeyboardInterrupt:
  pass
