"""KEY MASTER notifications: Web Push (RFC 8291 / 8292, only the `cryptography` package) and e-mail (stdlib smtplib).
Аня 2026-12-11: «письма и пуш на телефон» before launch."""
import base64, json, os, smtplib, ssl, struct, threading, time, urllib.parse, urllib.request, urllib.error
from email.message import EmailMessage
from email.utils import formataddr

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

APP_URL = os.getenv('KM_APP_URL', 'https://academy.anyakay.pl').rstrip('/')
SMTP_HOST = os.getenv('KM_SMTP_HOST', 'smtp.gmail.com')
SMTP_PORT = int(os.getenv('KM_SMTP_PORT', '465'))
SMTP_USER = os.getenv('KM_SMTP_USER', '')
SMTP_PASS = os.getenv('KM_SMTP_PASS', '').replace(' ', '')
MAIL_FROM_NAME = os.getenv('KM_MAIL_FROM_NAME', 'KEY MASTER · Anya Key')


def b64u(b):
    return base64.urlsafe_b64encode(b).rstrip(b'=').decode()


def ub64(s):
    s = str(s)
    return base64.urlsafe_b64decode(s + '=' * (-len(s) % 4))


# ------------------------------------------------------------------ VAPID
def new_vapid_pem():
    k = ec.generate_private_key(ec.SECP256R1())
    return k.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()


def vapid_public(pem):
    k = serialization.load_pem_private_key(pem.encode(), None)
    return b64u(k.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint))


def _vapid_header(pem, endpoint, subject):
    k = serialization.load_pem_private_key(pem.encode(), None)
    u = urllib.parse.urlparse(endpoint)
    head = b64u(json.dumps({'typ': 'JWT', 'alg': 'ES256'}).encode())
    body = b64u(json.dumps({'aud': f'{u.scheme}://{u.netloc}', 'exp': int(time.time()) + 12 * 3600, 'sub': subject}).encode())
    r, s = decode_dss_signature(k.sign(f'{head}.{body}'.encode(), ec.ECDSA(hashes.SHA256())))
    jwt = f'{head}.{body}.' + b64u(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))
    return f'vapid t={jwt}, k={vapid_public(pem)}'


# ------------------------------------------------------------------ RFC 8291 aes128gcm
def encrypt(payload: bytes, p256dh: str, auth: str) -> bytes:
    ua_pub = ub64(p256dh)
    ua_key = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), ua_pub)
    as_priv = ec.generate_private_key(ec.SECP256R1())
    as_pub = as_priv.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    shared = as_priv.exchange(ec.ECDH(), ua_key)
    ikm = HKDF(hashes.SHA256(), 32, ub64(auth), b'WebPush: info\x00' + ua_pub + as_pub).derive(shared)
    salt = os.urandom(16)
    cek = HKDF(hashes.SHA256(), 16, salt, b'Content-Encoding: aes128gcm\x00').derive(ikm)
    nonce = HKDF(hashes.SHA256(), 12, salt, b'Content-Encoding: nonce\x00').derive(ikm)
    ct = AESGCM(cek).encrypt(nonce, payload + b'\x02', None)
    return salt + struct.pack('!I', 4096) + bytes([len(as_pub)]) + as_pub + ct


def send_push(sub, data, pem, subject):
    """Returns HTTP status; 404/410 mean the subscription is gone."""
    body = encrypt(json.dumps(data, ensure_ascii=False).encode(), sub['p256dh'], sub['auth'])
    req = urllib.request.Request(sub['endpoint'], data=body, method='POST', headers={
        'TTL': str(4 * 24 * 3600), 'Urgency': 'normal', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream',
        'Authorization': _vapid_header(pem, sub['endpoint'], subject)})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code
    except Exception as e:
        print('push error', repr(e)); return 0


# ------------------------------------------------------------------ e-mail
def mail_ready():
    return bool(SMTP_USER and SMTP_PASS)


def send_mail(to, subject, title, text, url, button='Открыть'):
    if not (mail_ready() and to and '@' in to):
        return False
    m = EmailMessage()
    m['Subject'] = subject
    m['From'] = formataddr((MAIL_FROM_NAME, SMTP_USER))
    m['To'] = to
    link = APP_URL + url
    m.set_content(f'{title}\n\n{text}\n\n{link}\n\nKEY MASTER · Anya Key')
    esc = lambda s: str(s).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
    m.add_alternative(f'''<!doctype html><html><body style="margin:0;background:#F1E9E0;padding:28px 12px;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" style="max-width:480px;background:#FBF7F2;border-radius:22px;padding:30px 28px" cellpadding="0" cellspacing="0">
<tr><td style="font:600 11px Arial;letter-spacing:4px;color:#8A5A62">KEY MASTER</td></tr>
<tr><td style="padding-top:18px;font:400 24px Georgia,serif;color:#4E0C18;line-height:1.25">{esc(title)}</td></tr>
<tr><td style="padding-top:12px;font:400 15px Arial;color:#5B3A40;line-height:1.55">{esc(text)}</td></tr>
<tr><td style="padding-top:24px"><a href="{esc(link)}" style="display:inline-block;background:#5E1020;color:#FFF6EE;text-decoration:none;font:600 12px Arial;letter-spacing:3px;text-transform:uppercase;padding:15px 28px;border-radius:26px">{esc(button)}</a></td></tr>
<tr><td style="padding-top:26px;font:400 12px Arial;color:#A08A8D">Anya Key · академия востребованных lash-мастеров</td></tr>
</table></td></tr></table></body></html>''', subtype='html')
    try:
        with smtplib.SMTP_SSL(SMTP_HOST, SMTP_PORT, context=ssl.create_default_context(), timeout=20) as s:
            s.login(SMTP_USER, SMTP_PASS)
            s.send_message(m)
        return True
    except Exception as e:
        print('mail error', repr(e)); return False


def later(fn, *a, **kw):
    """Fire and forget: a slow mail server must never slow down the app."""
    threading.Thread(target=fn, args=a, kwargs=kw, daemon=True).start()
