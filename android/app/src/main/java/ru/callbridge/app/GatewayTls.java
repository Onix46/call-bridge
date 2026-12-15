package ru.callbridge.app;

import java.net.URL;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.GeneralSecurityException;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import javax.net.ssl.*;

/** Trust the exact gateway certificate selected in the local panel, only for this HTTPS connection. */
final class GatewayTls {
 static HttpsURLConnection open(String origin, String path, String fingerprint) throws Exception {
  URL url = new URL(origin + path);
  if (!"https".equals(url.getProtocol())) throw new IllegalArgumentException("HTTPS required");
  HttpsURLConnection connection = (HttpsURLConnection) url.openConnection();
  connection.setInstanceFollowRedirects(false);
  connection.setConnectTimeout(5000);
  connection.setReadTimeout(5000);
  if (!fingerprint.isEmpty()) {
   if (!fingerprint.matches("[0-9a-f]{64}")) throw new CertificateException("Invalid gateway fingerprint");
   byte[] pin = new byte[32];
   for (int i=0;i<pin.length;i++) pin[i]=(byte)Integer.parseInt(fingerprint.substring(2*i,2*i+2),16);
   SSLContext tls=SSLContext.getInstance("TLS");
   tls.init(null,new TrustManager[]{new GatewayTrust(pin)},null);
   connection.setSSLSocketFactory(tls.getSocketFactory());
  }
  return connection;
 }

 private static final class GatewayTrust implements X509TrustManager {
  private final byte[] fingerprint;
  GatewayTrust(byte[] fingerprint) { this.fingerprint=fingerprint; }
  public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
  public void checkClientTrusted(X509Certificate[] chain,String type) throws CertificateException {
   throw new CertificateException("Client authentication unsupported");
  }
  public void checkServerTrusted(X509Certificate[] chain,String type) throws CertificateException {
   if(chain==null||chain.length==0) throw new CertificateException("Missing gateway certificate");
   X509Certificate leaf=chain[0];
   try {
    byte[] actual=MessageDigest.getInstance("SHA-256").digest(leaf.getEncoded());
    if(!MessageDigest.isEqual(actual,fingerprint)) throw new CertificateException("Gateway certificate changed");
    leaf.checkValidity();
    KeyStore store=KeyStore.getInstance(KeyStore.getDefaultType());
    store.load(null,null);
    store.setCertificateEntry("gateway",leaf);
    TrustManagerFactory factory=TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
    factory.init(store);
    for(TrustManager manager:factory.getTrustManagers()){
     if(manager instanceof X509TrustManager){
      ((X509TrustManager)manager).checkServerTrusted(chain,type);
      return;
     }
    }
    throw new CertificateException("Missing platform trust manager");
   } catch(GeneralSecurityException | java.io.IOException e) { throw new CertificateException(e); }
  }
 }
}
