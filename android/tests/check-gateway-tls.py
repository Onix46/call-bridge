"""Run with python3, OpenSSL and a JDK on PATH. All TLS traffic stays on loopback."""
import hashlib
import http.server
from pathlib import Path
import ssl
import subprocess
import tempfile
import threading

gateway_tls = Path(__file__).resolve().parents[1] / "app/src/main/java/ru/callbridge/app/GatewayTls.java"

class Health(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.end_headers()

    def log_message(self, *args):
        pass

with tempfile.TemporaryDirectory() as tmp:
    directory = Path(tmp)
    def run(*args):
        subprocess.run(args, cwd=directory, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)

    run("openssl", "req", "-new", "-x509", "-nodes", "-newkey", "rsa:2048", "-days", "1",
        "-subj", "/CN=Call Bridge test CA", "-keyout", "ca.key", "-out", "ca.pem")
    run("openssl", "req", "-new", "-nodes", "-newkey", "rsa:2048", "-subj", "/CN=gateway",
        "-keyout", "leaf.key", "-out", "leaf.csr")
    (directory / "extensions").write_text("subjectAltName=IP:127.0.0.1\nextendedKeyUsage=serverAuth\n")
    run("openssl", "x509", "-req", "-in", "leaf.csr", "-CA", "ca.pem", "-CAkey", "ca.key",
        "-CAcreateserial", "-out", "leaf.pem", "-days", "1", "-extfile", "extensions")
    der = ssl.PEM_cert_to_DER_cert((directory / "leaf.pem").read_text())
    fingerprint = hashlib.sha256(der).hexdigest()
    (directory / "Verify.java").write_text("""package ru.callbridge.app;
class Verify {
 public static void main(String[] args) throws Exception {
  boolean connected;
  try {connected = GatewayTls.open(args[0],"/health",args[1]).getResponseCode()==200;}
  catch(java.security.GeneralSecurityException | javax.net.ssl.SSLException rejected){connected=false;}
  if(connected!=Boolean.parseBoolean(args[2]))throw new AssertionError("Unexpected TLS result");
 }
}
""")
    run("javac", "-d", tmp, str(gateway_tls), "Verify.java")
    with http.server.HTTPServer(("127.0.0.1", 0), Health) as server:
        tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        tls.load_cert_chain(directory / "leaf.pem", directory / "leaf.key")
        server.socket = tls.wrap_socket(server.socket, server_side=True)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            for host, pin, expected in [
                ("127.0.0.1", fingerprint, True), ("localhost", fingerprint, False),
                ("127.0.0.1", "00" * 32, False), ("127.0.0.1", "", False),
                ("127.0.0.1", "malformed", False),
            ]:
                run("java", "-cp", tmp, "ru.callbridge.app.Verify", f"https://{host}:{server.server_port}",
                    pin, str(expected).lower())
        finally:
            server.shutdown()
print("Gateway certificate and hostname checks passed")
