"""Local, CPU-only detection and comparison. No service or database access."""

from collections import defaultdict
from dataclasses import dataclass
from itertools import zip_longest
import math
import os
from pathlib import Path

import cv2
import numpy as np
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from subjects import Observation, SubjectEncoder

MODEL = "yunet-2023mar-sface-2021dec-v1"
MAX_BYTES = 8 * 1024 * 1024
MAX_FACES = 64
MIN_SCORE = 0.55
MIN_LEAD = 0.10
MIN_APPEARANCE = 0.78
MAX_CANDIDATES = 3


class Encoder:
    def __init__(self, threads=1):
        cv2.setNumThreads(threads)
        models = Path(__file__).parent / "models"
        self.detector = cv2.FaceDetectorYN.create(
            str(models / "yunet.onnx"), "", (320, 320), 0.9, 0.3, 5000
        )
        self.recognizer = cv2.FaceRecognizerSF.create(str(models / "sface.onnx"), "")
        self.subjects = SubjectEncoder(models, threads)

    def encode(self, data):
        if len(data) > MAX_BYTES or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
            raise ValueError("Invalid preview")
        image = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
        if image is None or max(image.shape[:2]) > 1280:
            raise ValueError("Invalid dimensions")
        return self.subjects.encode(image, self.faces(image))

    def faces(self, image):
        height, width = image.shape[:2]
        # Bound detector cost and keep large portrait faces within YuNet's scale.
        # Apply the resulting landmarks to the full preview for SFace.
        scale = min(1.0, 640 / max(width, height))
        frame = image
        if scale < 1:
            frame = cv2.resize(
                image,
                (max(1, round(width * scale)), max(1, round(height * scale))),
                interpolation=cv2.INTER_AREA,
            )
        rows, cols = frame.shape[:2]
        self.detector.setInputSize((cols, rows))
        _, faces = self.detector.detect(frame)
        results = []
        if faces is None:
            return results
        for face in faces[:MAX_FACES]:
            face[:14:2] *= width / cols
            face[1:14:2] *= height / rows
            x, y, w, h = face[:4].tolist()
            left, top = max(x, 0), max(y, 0)
            w = min(width, x + w) - left
            h = min(height, y + h) - top
            if min(w, h) < 36 or not np.isfinite(face).all():
                continue
            crop = self.recognizer.alignCrop(image, face)
            vector = self.recognizer.feature(crop).flatten()
            length = np.linalg.norm(vector)
            if not math.isfinite(length) or length <= 0:
                continue
            box = (left / width, top / height, w / width, h / height)
            results.append(Observation(box, face=vector / length))
        return results


class Vault:
    """Bind ciphertext to a single observation, collection, asset and model."""

    def __init__(self, key):
        if len(key) != 32:
            raise ValueError("Expected a 32-byte key")
        self.cipher = AESGCM(key)

    @staticmethod
    def context(collection, asset, face, model):
        return f"{model}:{collection}:{asset}:{face}".encode()

    def seal(self, collection, asset, face, vector, model=MODEL):
        nonce = os.urandom(12)
        return nonce + self.cipher.encrypt(
            nonce,
            vector.astype("<f4").tobytes(),
            self.context(collection, asset, face, model),
        )

    def open(self, collection, asset, face, ciphertext, model=MODEL):
        raw = self.cipher.decrypt(
            ciphertext[:12],
            ciphertext[12:],
            self.context(collection, asset, face, model),
        )
        return np.frombuffer(raw, dtype="<f4")


@dataclass(frozen=True)
class Match:
    level: str
    candidates: tuple[str, ...] = ()

    @property
    def suggestion(self):
        return self.candidates[0] if self.level == "STRONG" else None


@dataclass(frozen=True)
class Ranking:
    comparable: bool
    candidates: tuple[str, ...] = ()
    decisive: bool = False


def rank(vector, references, minimum):
    """Compare the best example per identity within one model's score scale."""
    if vector is None:
        return Ranking(False)
    scores = defaultdict(lambda: -1.0)
    for person, reference in references:
        if reference is not None:
            scores[person] = max(scores[person], float(vector @ reference))
    if not scores:
        return Ranking(False)
    ranked = sorted(scores, key=lambda person: (-scores[person], person))
    best = scores[ranked[0]]
    if best < minimum:
        return Ranking(True)
    close = tuple(
        p for p in ranked if scores[p] >= minimum and best - scores[p] < MIN_LEAD
    )
    decisive = len(ranked) == 1 or best - scores[ranked[1]] >= MIN_LEAD
    return Ranking(True, close, decisive)


def identify(face, appearance, references, rejected):
    """Preserve both leads on conflict. Rejections cannot promote a runner-up."""
    facial = rank(face, ((p, f) for p, f, _ in references), MIN_SCORE)
    visual = rank(appearance, ((p, a) for p, _, a in references), MIN_APPEARANCE)
    primary = facial if facial.comparable else visual
    # Interleave so neither model can crowd out the other's leading candidate.
    ordered = dict.fromkeys(
        person
        for pair in zip_longest(facial.candidates, visual.candidates)
        for person in pair
        if person is not None
    )
    candidates = tuple(p for p in ordered if p not in rejected)[:MAX_CANDIDATES]
    if not candidates:
        return Match("UNKNOWN")
    if primary.decisive and len(ordered) == 1:
        return Match("STRONG", candidates)
    return Match("UNCERTAIN", candidates)
