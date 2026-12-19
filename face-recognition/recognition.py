"""Local, CPU-only detection and encoding. No service or database access."""

import math
from pathlib import Path

import cv2
import numpy as np
from subjects import Observation, SubjectEncoder

MODEL = "yunet-2023mar-sface-2021dec-v1"
MAX_BYTES = 8 * 1024 * 1024
MAX_FACES = 64
MIN_SCORE = 0.55
MIN_LEAD = 0.10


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
        faces = self.faces(image)
        if not faces:
            self.detector.setScoreThreshold(0.75)
            try:
                retry = self.faces(image)
            finally:
                self.detector.setScoreThreshold(0.9)
            if len(retry) == 1:
                retry[0].fallback = True
                faces = retry
        return self.subjects.encode(image, faces)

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
