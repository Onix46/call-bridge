package ru.callbridge.app;

import java.io.ByteArrayInputStream;
import java.net.URL;
import java.security.KeyStore;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.Base64;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManagerFactory;

/** A QR invitation can carry the public CA of this installation. Only this connection trusts it. */
final class GatewayTls {
 static HttpsURLConnection open(String origin, String path, String ca) throws Exception {
  URL url = new URL(origin + path);
  if (!"https".equals(url.getProtocol())) throw new IllegalArgumentException("HTTPS required");
  HttpsURLConnection connection = (HttpsURLConnection) url.openConnection();
  connection.setInstanceFollowRedirects(false);
  connection.setConnectTimeout(5000);
  connection.setReadTimeout(5000);
  if (!ca.isEmpty()) {
   if (ca.length() > 3500) throw new IllegalArgumentException("Invalid gateway CA");
   byte[] der = Base64.getDecoder().decode(ca);
   ByteArrayInputStream input = new ByteArrayInputStream(der);
   X509Certificate root = (X509Certificate) CertificateFactory.getInstance("X.509").generateCertificate(input);
   if (input.available() != 0 || root.getBasicConstraints() < 0) throw new IllegalArgumentException("Invalid gateway CA");
   root.checkValidity();
   root.verify(root.getPublicKey());
   KeyStore store = KeyStore.getInstance(KeyStore.getDefaultType());
   store.load(null, null);
   store.setCertificateEntry("gateway", root);
   TrustManagerFactory trust = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
   trust.init(store);
   SSLContext tls = SSLContext.getInstance("TLS");
   tls.init(null, trust.getTrustManagers(), null);
   connection.setSSLSocketFactory(tls.getSocketFactory());
  }
  return connection;
 }
}
