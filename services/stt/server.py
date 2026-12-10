import io
import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import BoundedSemaphore, Thread
from time import monotonic
from urllib.parse import urlsplit, parse_qs

import av
import numpy as np
from faster_whisper import WhisperModel

MODEL = None
MAX_BYTES = 4 * 1024 * 1024
RATE = 16000
SLOT = BoundedSemaphore(1)


def load_model():
    global MODEL
    MODEL = WhisperModel(os.getenv("STT_MODEL", "small"),
                         device=os.getenv("STT_DEVICE", "cpu"),
                         compute_type=os.getenv("STT_COMPUTE_TYPE", "int8"),
                         cpu_threads=int(os.getenv("STT_CPU_THREADS", "4")))


def decode(data):
    samples = []
    size = 0
    with av.open(io.BytesIO(data)) as container:
        resampler = av.AudioResampler(format="s16", layout="mono", rate=RATE)
        for frame in container.decode(audio=0):
            for item in resampler.resample(frame):
                size += item.samples
                if size > 61 * RATE:
                    raise ValueError("recording too long")
                samples.append(item.to_ndarray().flatten())
    if not samples:
        return np.empty(0, dtype=np.float32)
    return np.concatenate(samples).astype(np.float32) / 32768


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def answer(self, status, value):
        body = json.dumps(value).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        try:
            self.wfile.write(body)
        except OSError:
            pass

    def do_GET(self):
        if self.path != "/health":
            self.answer(404, {})
            return
        self.answer(200 if MODEL else 503, {"ready": MODEL is not None})

    def do_POST(self):
        url = urlsplit(self.path)
        if url.path != "/transcribe":
            return self.answer(404, {})
        if MODEL is None:
            return self.answer(503, {})
        if not SLOT.acquire(blocking=False):
            return self.answer(429, {})
        started = monotonic()
        try:
            self.connection.settimeout(10)
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= MAX_BYTES:
                return self.answer(413, {})
            audio = decode(self.rfile.read(length))
            if audio.size < RATE // 4 or float(np.max(np.abs(audio))) < 0.003:
                return self.answer(200, {"text": ""})
            language = parse_qs(url.query).get("lang", ["ko"])[0]
            segments, _ = MODEL.transcribe(audio, language="ko" if language == "ko" else None,
                                           vad_filter=True, beam_size=3)
            text = "".join(segment.text for segment in segments).strip()
            self.answer(200, {"text": text[:2000]})
        except Exception:
            self.answer(422, {})
        finally:
            SLOT.release()
            print("STT elapsed_ms=" + str(round((monotonic() - started) * 1000)), flush=True)


if __name__ == "__main__":
    Thread(target=load_model, daemon=True).start()
    ThreadingHTTPServer(("0.0.0.0", 8000), Handler).serve_forever()
