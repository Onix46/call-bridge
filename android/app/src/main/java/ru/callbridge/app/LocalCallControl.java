package ru.callbridge.app;

import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONObject;

final class LocalCallControl {
 private LocalCallControl() {}

 static JSONArray exchange(String base, String token, JSONArray calls) {
  HttpURLConnection connection = null;
  try {
   connection = (HttpURLConnection) new URL(base + "/call-control").openConnection();
   connection.setInstanceFollowRedirects(false);
   connection.setConnectTimeout(1500);
   connection.setReadTimeout(1500);
   connection.setRequestMethod("POST");
   connection.setRequestProperty("Authorization", "Bearer " + token);
   connection.setRequestProperty("Content-Type", "application/json");
   connection.setDoOutput(true);
   try (var stream = connection.getOutputStream()) {
    stream.write(new JSONObject().put("calls", calls).toString().getBytes(StandardCharsets.UTF_8));
   }
   if (connection.getResponseCode() != 200) return null;
   try (var stream = connection.getInputStream()) {
    var bytes = new java.io.ByteArrayOutputStream();
    byte[] buffer = new byte[1024];
    int count;
    while ((count = stream.read(buffer)) != -1) {
     if (bytes.size() + count > 4096) return null;
     bytes.write(buffer, 0, count);
    }
    return new JSONObject(new String(bytes.toByteArray(), StandardCharsets.UTF_8)).getJSONArray("commands");
   }
  } catch (Exception ignored) { return null; }
  finally { if (connection != null) connection.disconnect(); }
 }
}
