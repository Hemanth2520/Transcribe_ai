#!/usr/bin/env bash
set -eu
mkdir -p models work/weights
curl -fsSL --retry 3 https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin -o work/weights/ggml-base.bin
curl -fsSL --retry 3 https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-segmentation-models/sherpa-onnx-pyannote-segmentation-3-0.tar.bz2 -o work/weights/seg.tar.bz2
tar xjf work/weights/seg.tar.bz2 -C work/weights --strip-components=1 sherpa-onnx-pyannote-segmentation-3-0/model.onnx
curl -fsSL --retry 3 https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_zh-cn_16k-common.onnx -o work/weights/speaker.onnx
(cd work/weights && shasum -a 256 -c ../../weights.sha256)
cp work/weights/{ggml-base.bin,model.onnx,speaker.onnx} models/
