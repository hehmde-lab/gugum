# syntax=docker/dockerfile:1
FROM --platform=$BUILDPLATFORM python:3.13-slim-bookworm AS dependencies
ARG TARGETARCH
RUN --mount=type=cache,target=/root/.cache/pip \
    --mount=type=bind,source=requirements.txt,target=/requirements.txt \
    case "$TARGETARCH" in arm64) arch=aarch64 ;; amd64) arch=x86_64 ;; *) exit 1 ;; esac && \
    python -m pip install --only-binary=:all: --target=/packages \
        --platform "manylinux_2_28_$arch" --platform "manylinux_2_17_$arch" \
        --platform "manylinux2014_$arch" -r /requirements.txt

FROM scratch AS models
ARG ZOO=48b10fa505aeb51fbd127fc60a5c660040e823b7
ADD --checksum=sha256:8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4 https://media.githubusercontent.com/media/opencv/opencv_zoo/${ZOO}/models/face_detection_yunet/face_detection_yunet_2023mar.onnx /models/yunet.onnx
ADD --checksum=sha256:0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79 https://media.githubusercontent.com/media/opencv/opencv_zoo/${ZOO}/models/face_recognition_sface/face_recognition_sface_2021dec.onnx /models/sface.onnx
ADD --checksum=sha256:c83b8120c50ccbd4c4f96edf53141bdd566ebb8f8e9227e415326aa1b1aba958 https://raw.githubusercontent.com/opencv/opencv_zoo/${ZOO}/models/face_detection_yunet/LICENSE /models/LICENSE.yunet
ADD --checksum=sha256:cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30 https://raw.githubusercontent.com/opencv/opencv_zoo/${ZOO}/models/face_recognition_sface/LICENSE /models/LICENSE.sface
ADD --checksum=sha256:4b82da9944b88577175ee23a459dce2e26e6e4be573def65b1055dc2d9720186 https://media.githubusercontent.com/media/opencv/opencv_zoo/${ZOO}/models/object_detection_nanodet/object_detection_nanodet_2022nov.onnx /models/nanodet.onnx
ADD --checksum=sha256:cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30 https://raw.githubusercontent.com/opencv/opencv_zoo/${ZOO}/models/object_detection_nanodet/LICENSE /models/LICENSE.nanodet
ADD --checksum=sha256:3afdc8bc63b50558d6e5770f5b799bb82455c2311183a2de43803f343a29d917 https://huggingface.co/Xenova/dinov2-small/resolve/c2bb04a51fab207c420665f1946016107bffc701/onnx/model_quantized.onnx /models/dinov2.onnx
ADD --checksum=sha256:279eb68638bdf23721b623ca14857bd2465f27d60b75e47b362f73823f8400b0 https://files.seeedstudio.com/sscma/model_zoo/detection/animal/animal_detection_float32.onnx /models/pets.onnx
ADD --checksum=sha256:babbc99aaae36eb5bb66a057bcfcfb7b8d4da092b1aa06b83cc917eb83063a7a https://raw.githubusercontent.com/Seeed-Studio/sscma-model-zoo/67c5d10027a3e8877818e197a1bde3989ef760b1/LICENSES /models/LICENSE.pets

FROM python:3.13-slim-bookworm AS runtime
ENV PYTHONPATH=/packages PYTHONDONTWRITEBYTECODE=1 OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 \
    OPENCV_IO_MAX_IMAGE_PIXELS=1638400 OPENCV_IO_MAX_IMAGE_WIDTH=1280 OPENCV_IO_MAX_IMAGE_HEIGHT=1280
WORKDIR /worker
COPY --link --from=dependencies /packages /packages
COPY --link --from=models --chmod=0555 /models /worker/models
COPY --link --from=models --chmod=0444 /models/LICENSE.nanodet /worker/models/LICENSE.dinov2
COPY --link MODEL-NOTICES.md ./
COPY --link *.py ./
USER 10001:10001
ENTRYPOINT ["python", "worker.py"]
