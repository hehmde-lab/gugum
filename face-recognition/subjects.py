"""Whole-subject detection and appearance features for private photo search."""

from dataclasses import dataclass
import cv2
import numpy as np

import pet_portraits

DETECTOR = "nanodet-2022nov-v1"
APPEARANCE = "dinov2-small-int8-224-v1"
SIDE = 416
# Leave a border around close-ups so the detector can localize large subjects.
CONTENT_SIDE = 320
COCO = {
    0: "person",
    14: "bird",
    15: "cat",
    16: "dog",
    17: "horse",
    18: "sheep",
    19: "cow",
    20: "elephant",
    21: "bear",
    22: "zebra",
    23: "giraffe",
}
MAX_SUBJECTS = 64
THRESHOLD = 0.45
Box = tuple[float, float, float, float]


@dataclass
class Observation:
    box: Box
    category: str = "person"
    face: np.ndarray | None = None
    appearance: np.ndarray | None = None
    fallback: bool = False
    detector: str = DETECTOR


def decode(outputs, padding, dimensions):
    """Decode the four NanoDet distance distributions for candidate locations."""
    boxes, scores, classes = [], [], []
    for cls, offsets in zip(outputs[::2], outputs[1::2], strict=True):
        cls = cls.reshape(-1, 80)
        side = int(np.sqrt(len(cls)))
        stride = SIDE // side
        winners = cls.argmax(axis=1)
        confidence = cls.max(axis=1)
        indices = np.flatnonzero(
            (confidence >= THRESHOLD) & np.isin(winners, list(COCO))
        )
        if not len(indices):
            continue
        logits = offsets.reshape(len(cls), 4, 8)[indices]
        weights = np.exp(logits - logits.max(axis=2, keepdims=True))
        distances = (weights @ np.arange(8)) / weights.sum(axis=2) * stride
        centers = (
            np.column_stack((indices % side, indices // side)) + 0.5
        ) * stride - 0.5
        lo = np.clip((centers - distances[:, :2] - padding) / dimensions, 0, 1)
        hi = np.clip((centers + distances[:, 2:] - padding) / dimensions, 0, 1)
        for index, start, size in zip(indices, lo, hi - lo, strict=True):
            if min(size * dimensions) < 14 or not np.isfinite(size).all():
                continue
            boxes.append([*start.tolist(), *size.tolist()])
            scores.append(float(confidence[index]))
            classes.append(int(winners[index]))
    if not boxes:
        return []
    # Normalized xywh boxes. Keep overlapping people and animals independently.
    groups = [int(category != 0) for category in classes]
    keep = cv2.dnn.NMSBoxesBatched(boxes, scores, groups, THRESHOLD, 0.5)
    return [(COCO[classes[i]], tuple(boxes[i])) for i in keep[:MAX_SUBJECTS]]


def pet_hint(outputs):
    """Weak NanoDet evidence can corroborate a portrait, never create one."""
    cat, dog = np.max(
        [cls.reshape(-1, 80)[:, 15:17].max(axis=0) for cls in outputs[::2]], axis=0
    )
    if not np.isfinite([cat, dog]).all() or max(cat, dog) < 0.15 or cat == dog:
        return None
    return "cat" if cat > dog else "dog"


def associate(faces, detections):
    """Associate a face only when its center unambiguously belongs to one body."""
    links = {}
    for i, (category, (x, y, w, h)) in enumerate(detections):
        if category != "person":
            continue
        for j, face in enumerate(faces):
            fx, fy, fw, fh = face.box
            if x <= fx + fw / 2 <= x + w and y <= fy + fh / 2 <= y + h * 0.68:
                links.setdefault(i, []).append(j)
    linked = [j for candidates in links.values() for j in candidates]
    for i, (category, box) in enumerate(detections):
        if i not in links:
            yield Observation(box, category), box
        elif len(links[i]) == 1 and linked.count(links[i][0]) == 1:
            yield faces[links[i][0]], box


class SubjectEncoder:
    def __init__(self, models, threads):
        import onnxruntime as ort

        ort.disable_telemetry_events()
        self.detector = cv2.dnn.readNet(str(models / "nanodet.onnx"))
        options = ort.SessionOptions()
        options.intra_op_num_threads = threads
        options.inter_op_num_threads = 1
        self.pets = ort.InferenceSession(
            str(models / "pets.onnx"), options, providers=["CPUExecutionProvider"]
        )
        self.model = ort.InferenceSession(
            str(models / "dinov2.onnx"), options, providers=["CPUExecutionProvider"]
        )

    def detect(self, image):
        """Return the baseline NanoDet boxes for offline detector comparisons."""
        detections, _ = self.detect_with_hint(image)
        return detections

    def detect_with_hint(self, image):
        height, width = image.shape[:2]
        scale = CONTENT_SIDE / max(height, width)
        w, h = max(1, round(width * scale)), max(1, round(height * scale))
        x, y = (SIDE - w) // 2, (SIDE - h) // 2
        canvas = np.zeros((SIDE, SIDE, 3), np.float32)
        canvas[y : y + h, x : x + w] = cv2.resize(image, (w, h))
        canvas -= (103.53, 116.28, 123.675)
        canvas /= (57.375, 57.12, 58.395)
        self.detector.setInput(cv2.dnn.blobFromImage(canvas))
        outputs = self.detector.forward(self.detector.getUnconnectedOutLayersNames())
        detections = decode(outputs, (x, y), (w, h))
        if any(category != "person" for category, _ in detections):
            return detections, None
        return detections, pet_hint(outputs)

    def describe(self, image, box):
        x, y, w, h = box
        height, width = image.shape[:2]
        crop = image[
            round(y * height) : round((y + h) * height),
            round(x * width) : round((x + w) * width),
        ]
        if min(crop.shape[:2]) < 36:
            return None
        # Keep the whole subject in the input, including markings and clothing.
        rgb = (
            cv2.resize(crop, (224, 224), interpolation=cv2.INTER_CUBIC)[
                :, :, ::-1
            ].astype(np.float32)
            / 255
        )
        rgb -= (0.485, 0.456, 0.406)
        rgb /= (0.229, 0.224, 0.225)
        tensor = np.ascontiguousarray(rgb.transpose(2, 0, 1)[None])
        hidden = self.model.run(["last_hidden_state"], {"pixel_values": tensor})[0]
        vector = hidden[0, 0]
        length = np.linalg.norm(vector)
        return vector / length if np.isfinite(length) and length > 0 else None

    def encode(self, image, faces):
        observations = list(faces)
        detections, hint = self.detect_with_hint(image)
        for subject, box in associate(faces, detections):
            if subject.face is None:
                if len(observations) >= MAX_SUBJECTS:
                    continue
                observations.append(subject)
            subject.appearance = self.describe(image, box)
        if hint and len(observations) < MAX_SUBJECTS:
            pet = pet_portraits.portrait(self.pets, image)
            if pet and pet[0] == hint:
                category, box = pet
                observations.append(
                    Observation(
                        box,
                        category,
                        appearance=self.describe(image, box),
                        detector=pet_portraits.MODEL,
                    )
                )
        return observations
