"""Conservative close-up fallback for photos without an animal detection."""

import cv2
import numpy as np

MODEL = "swift-yolo-pets-192-v1"
SIDE = 192
SPECIES = ("cat", "dog")


def portrait(model, image):
    blob = cv2.dnn.blobFromImage(image, 1 / 255, (SIDE, SIDE), swapRB=True)
    predictions = model.run(["output"], {"input": blob})[0][0]
    return decode_portrait(predictions)


def decode_portrait(predictions):
    # This export uses pixel centers and sizes, and percentages for both
    # objectness and class confidence. Reject competing pets in the frame.
    scores = predictions[:, 4:5] * predictions[:, 5:] / 10000
    indices = np.flatnonzero(scores.max(axis=1) >= 0.50)
    boxes, confidences, species = [], [], []
    for i in indices:
        if not np.isfinite(predictions[i]).all():
            continue
        x, y, w, h = predictions[i, :4] / SIDE
        left, top = max(0, x - w / 2), max(0, y - h / 2)
        width = min(1, x + w / 2) - left
        height = min(1, y + h / 2) - top
        if min(width, height) <= 0:
            continue
        boxes.append(tuple(map(float, (left, top, width, height))))
        confidences.append(float(scores[i].max()))
        species.append(SPECIES[scores[i].argmax()])
    if not boxes or len(set(species)) != 1:
        return None
    keep = cv2.dnn.NMSBoxes(boxes, confidences, 0.49, 0.5)
    if len(keep) != 1:
        return None
    best = keep[0]
    if confidences[best] < 0.75 or min(boxes[best][2:]) < 0.45:
        return None
    return species[best], boxes[best]
