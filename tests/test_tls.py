import shutil
import ssl
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import httpx
import pytest
from app.services.llm_adapter import tls_context


def test_untrusted_certificate_is_rejected(tmp_path, monkeypatch):
    openssl=shutil.which('openssl') or 'C:/Program Files/Git/usr/bin/openssl.exe'
    if not Path(openssl).exists():
        pytest.skip('OpenSSL не установлен для локального TLS-теста')
    certificate=tmp_path/'cert.pem';key=tmp_path/'key.pem'
    config=tmp_path/'openssl.cnf'
    config.write_text('[req]\ndistinguished_name=dn\nprompt=no\n[dn]\nCN=localhost\n',encoding='utf-8')
    result=subprocess.run([openssl,'req','-x509','-newkey','rsa:2048','-nodes','-config',config.as_posix(),'-keyout',key.as_posix(),'-out',certificate.as_posix(),'-days','1','-addext','subjectAltName=DNS:localhost,IP:127.0.0.1','-addext','basicConstraints=critical,CA:TRUE'],capture_output=True)
    assert result.returncode==0,result.stderr.decode(errors='replace')[-1000:]
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(200);self.end_headers();self.wfile.write(b'ok')
        def log_message(self,*args):pass
    server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
    context=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);context.load_cert_chain(certificate,key)
    server.socket=context.wrap_socket(server.socket,server_side=True)
    thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
    monkeypatch.delenv('GIGACHAT_CA_BUNDLE',raising=False)
    try:
        with pytest.raises(httpx.ConnectError):
            httpx.get(f'https://127.0.0.1:{server.server_port}',verify=tls_context(),timeout=3,trust_env=False)
        trusted=ssl.create_default_context(cafile=str(certificate))
        assert httpx.get(f'https://127.0.0.1:{server.server_port}',verify=trusted,timeout=3,trust_env=False).status_code==200
    finally:
        server.shutdown();server.server_close();thread.join()
