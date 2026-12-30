from helper import setup_lcd, load_config, reset_to_factory
import gc
import usocket as socket
import network
import machine
import time
import ujson

led = machine.Pin(2, machine.Pin.OUT)
led.value(0)

oled = setup_lcd()

HTML_FORM = """<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>RuangSense Setup</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 30px; background-color: #f4f4f9; color: #333; text-align: center; }
    .container { max-width: 400px; margin: auto; background: white; padding: 20px; border-radius: 10px; box-shadow: 0 4px 8px rgba(0,0,0,0.1); }
    input { width: 100%; padding: 12px; margin: 8px 0; box-sizing: border-box; border: 1px solid #ccc; border-radius: 5px; }
    button { width: 100%; padding: 12px; background-color: #2ecc71; color: white; border: none; border-radius: 5px; font-size: 16px; cursor: pointer; font-weight: bold;}
    button:hover { background-color: #27ae60; }
  </style>
</head>
<body>
  <div class="container">
    <h2>RuangSense v2 Connect</h2>
    <form action="/save" method="get">
      <label style="text-align: left; display: block; font-weight: bold;">Wi-Fi SSID:</label>
      <input type="text" name="ssid" placeholder="Nama Wi-Fi Tujuan" required>
      <label style="text-align: left; display: block; font-weight: bold;">Wi-Fi Password:</label>
      <input type="password" name="password" placeholder="Password Wi-Fi">
      <button type="submit">Connect</button>
    </form>
  </div>
</body>
</html>
"""


def is_configured(cfg):
  return cfg.get("WIFI_SSID") != ""


def update_wifi_config(ssid, password):
  cfg = load_config()
  cfg["WIFI_SSID"] = ssid
  cfg["WIFI_PASSWORD"] = password
  with open("config.json", "w") as f:
    ujson.dump(cfg, f)


def start_captive_portal():
  ap = network.WLAN(network.AP_IF)
  ap.active(True)
  ap.config(essid="RuangSense-Setup", authmode=0)

  dns_sock = None
  web_sock = None
  should_reset = False

  try:
    dns_sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    dns_sock.setblocking(False)
    dns_sock.bind(("0.0.0.0", 53))

    web_sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    web_sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    web_sock.setblocking(False)
    web_sock.bind(("", 80))
    web_sock.listen(5)

    if oled:
      oled.fill(0)
      oled.text("== WiFi SETUP ==", 0, 0)
      oled.text("Connect to AP:", 0, 20)
      oled.text("RuangSense", 0, 38)
      oled.text("-Setup", 0, 50)
      oled.show()

    gc.collect()
    last_blink = time.time()

    while True:
      if time.time() - last_blink >= 1:
        led.value(not led.value())
        last_blink = time.time()

      try:
        data, addr = dns_sock.recvfrom(1024)
        packet = data[:2] + b"\x81\x80\x00\x01\x00\x01\x00\x00\x00\x00" + data[12:]
        packet += b"\xc0\x0c\x00\x01\x00\x01\x00\x00\x00\x3c\x00\x04\xc0\xa8\x04\x01"
        dns_sock.sendto(packet, addr)
      except (OSError, IndexError, ValueError):
        pass

      try:
        conn, addr = web_sock.accept()
      except OSError:
        continue

      try:
        conn.settimeout(0.5)
        request = conn.recv(1024).decode("utf-8")

        if "GET /save" in request:
          query = request.split(" ")[1].split("?")[1]
          params = {}
          for p in query.split("&"):
            parts = p.split("=")
            params[parts[0]] = parts[1] if len(parts) == 2 else ""

          ssid = params.get("ssid", "").replace("+", " ").replace("%20", " ")
          password = params.get("password", "").replace("%20", " ")

          conn.send("HTTP/1.1 200 OK\r\nContent-Type: text/html\r\n\r\n")
          conn.send("<html><body><center><h2>Connected Saving! Restarting your device...</h2></center></body></html>")

          if oled:
            oled.fill(0)
            oled.text("Saving Config...", 0, 20)
            oled.text("Restarting...", 0, 40)
            oled.show()

          update_wifi_config(ssid, password)
          time.sleep(2)
          should_reset = True
          break
        else:
          conn.send("HTTP/1.1 200 OK\r\nContent-Type: text/html\r\n\r\n")
          conn.send(HTML_FORM)
      except (OSError, IndexError, ValueError):
        pass
      finally:
        try:
          conn.close()
        except OSError:
          pass
  finally:
    if web_sock is not None:
      try:
        web_sock.close()
      except OSError:
        pass
    if dns_sock is not None:
      try:
        dns_sock.close()
      except OSError:
        pass
    ap.active(False)
    led.value(0)
    gc.collect()

  if should_reset:
    machine.reset()


config_data = load_config()

if is_configured(config_data):
  print("Connecting to Wi-Fi:", config_data["WIFI_SSID"])

  if oled:
    oled.fill(0)
    oled.text("Connecting WiFi:", 0, 16)
    oled.text(config_data["WIFI_SSID"][:16], 0, 36)
    oled.show()

  sta_if = network.WLAN(network.STA_IF)
  sta_if.active(True)

  if sta_if.isconnected():
    sta_if.disconnect()
    time.sleep(1)

  sta_if.connect(config_data["WIFI_SSID"], config_data["WIFI_PASSWORD"])

  timeout = 30
  while timeout > 0:
    if sta_if.isconnected():
      break
    led.value(not led.value())
    time.sleep(1)
    timeout -= 1

  if sta_if.isconnected():
    print("Connected! IP:", sta_if.ifconfig()[0])
    if oled:
      oled.fill(0)
      oled.text("WiFi Connected!", 0, 16)
      oled.text(sta_if.ifconfig()[0], 0, 36)
      oled.show()
      time.sleep(1.5)
    led.value(1)
  else:
    print("Failed to connect. Status:", sta_if.status())
    led.value(0)
    if oled:
      oled.fill(0)
      oled.text("WiFi Timeout!", 0, 10)
      oled.text("Resetting Device", 0, 30)
      oled.text("Please wait...", 0, 50)
      oled.show()
    time.sleep(3)
    reset_to_factory(led, oled)
else:
  start_captive_portal()

gc.collect()
