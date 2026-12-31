#!/usr/bin/env python3
"""Lightweight localhost HTTP classifier for TennisMyLife Records AI v2 (MiniLM-L12-v2 INT8 ONNX)."""

import json
import os
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

MODEL_DIR = os.environ.get(
    "RECORDS_V2_MODEL_DIR",
    "/home/andre/TennisMyLife/RecordsAI-v2-multilingual",
)
HOST = os.environ.get("RECORDS_V2_HOST", "127.0.0.1")
PORT = int(os.environ.get("RECORDS_V2_PORT", "8766"))
MAX_LEN = 48
MAX_BODY_BYTES = 16 * 1024

meta_path = os.path.join(MODEL_DIR, "heads_meta.json")
with open(meta_path, "r", encoding="utf-8") as f:
    META = json.load(f)

HEADS = META["heads"]
CLASSES = META["classes"]

tok = Tokenizer.from_file(os.path.join(MODEL_DIR, "tokenizer.json"))
tok.enable_truncation(max_length=MAX_LEN)
pad_id = tok.token_to_id("<pad>")
if pad_id is None:
    pad_id = 0
tok.enable_padding(length=MAX_LEN, pad_id=pad_id)

opts = ort.SessionOptions()
opts.intra_op_num_threads = 2
opts.inter_op_num_threads = 1
SESS = ort.InferenceSession(
    os.path.join(MODEL_DIR, "int8.onnx"),
    sess_options=opts,
    providers=["CPUExecutionProvider"],
)
OUTPUT_NAMES = [f"logits_{h}" for h in HEADS]
INFER_LOCK = threading.Lock()


def softmax(x: np.ndarray) -> np.ndarray:
    e = np.exp(x - np.max(x))
    return e / np.sum(e)


def classify_text(question: str) -> dict:
    t0 = time.perf_counter()
    enc = tok.encode(question)
    input_ids = np.array([enc.ids], dtype=np.int64)
    attention_mask = np.array([enc.attention_mask], dtype=np.int64)

    with INFER_LOCK:
        outputs = SESS.run(
            OUTPUT_NAMES,
            {"input_ids": input_ids, "attention_mask": attention_mask},
        )

    result = {
        "model": "v2-multilingual-minilm-l12-int8",
        "elapsed_ms": round((time.perf_counter() - t0) * 1000.0, 2),
    }
    for head, logits in zip(HEADS, outputs):
        probs = softmax(logits[0].astype(np.float64))
        idx = int(np.argmax(probs))
        labels = CLASSES[head]
        result[head] = {
            "label": labels[idx],
            "confidence": round(float(probs[idx]), 4),
        }
    return result


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        # Keep logs quiet unless errors occur
        pass

    def _send_json(self, status: int, payload: dict):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            self._send_json(
                200,
                {
                    "status": "ok",
                    "model": "v2-multilingual-minilm-l12-int8",
                    "heads": HEADS,
                    "max_len": MAX_LEN,
                },
            )
            return
        self._send_json(404, {"error": "not found"})

    def do_POST(self):
        if self.path != "/classify":
            self._send_json(404, {"error": "not found"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self._send_json(400, {"error": "invalid content-length"})
            return
        if length <= 0 or length > MAX_BODY_BYTES:
            self._send_json(400, {"error": "invalid body size"})
            return
        try:
            raw = self.rfile.read(length)
            data = json.loads(raw.decode("utf-8"))
        except Exception:
            self._send_json(400, {"error": "invalid json"})
            return
        question = data.get("question")
        if not isinstance(question, str) or not question.strip():
            self._send_json(400, {"error": "question is required"})
            return
        if len(question) > 400:
            self._send_json(400, {"error": "question too long"})
            return
        try:
            out = classify_text(question.strip())
            self._send_json(200, out)
        except Exception as exc:
            sys.stderr.write(f"[serve_v2] classify error: {exc}\n")
            sys.stderr.flush()
            self._send_json(500, {"error": "classification failed"})


def main():
    # Warm up ONNX session once so first live request is fast
    classify_text("most grand slam titles")
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"[serve_v2] listening on http://{HOST}:{PORT} ({MODEL_DIR})", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
