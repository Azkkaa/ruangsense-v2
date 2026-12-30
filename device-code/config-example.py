WIFI_SSID = ""
WIFI_PASSWORD = ""

DEVICE_ID="your-device-id"

MQTT_BROKER = "broker.emqx.io" # i requested u to use this broker
TOPIC_STATUS = ('ruangsense-v2/device/' + DEVICE_ID + '/status').encode()
TOPIC_SENSOR_DATA = ('ruangsense-v2/device/' + DEVICE_ID + '/sensor_data').encode()
TOPIC_COMMAND = ('ruangsense-v2/device/' + DEVICE_ID + '/command').encode()