#!/usr/bin/env bash
# One-time setup for the anchor reel tool (CPU only, ~1.3 GB of models). Idempotent.
set -euo pipefail
cd "$(dirname "$0")"
PY=${PYTHON:-python3}
[ -d venv ] || $PY -m venv venv
venv/bin/pip install -q --upgrade pip
venv/bin/pip install -q torch torchvision --index-url https://download.pytorch.org/whl/cpu
venv/bin/pip install -q numpy opencv-python-headless librosa scipy numba tqdm onnxruntime pillow edge-tts fonttools
if [ ! -d Wav2Lip ]; then
  git clone -q --depth 1 https://github.com/Rudrabha/Wav2Lip.git
  # patches for current librosa / torch / numpy
  sed -i 's/librosa.filters.mel(hp.sample_rate, hp.n_fft, n_mels/librosa.filters.mel(sr=hp.sample_rate, n_fft=hp.n_fft, n_mels/' Wav2Lip/audio.py
  sed -i 's/torch.load(checkpoint_path)/torch.load(checkpoint_path, weights_only=False)/; s/torch.load(checkpoint_path,$/torch.load(checkpoint_path, weights_only=False,/' Wav2Lip/inference.py
  sed -i 's/torch.load(path_to_detector)/torch.load(path_to_detector, weights_only=False)/' Wav2Lip/face_detection/detection/sfd/sfd_detector.py
  sed -i 's/dtype=np.int)/dtype=int)/' Wav2Lip/face_detection/utils.py
fi
dl() { [ -s "$2" ] || curl -sSL -f -o "$2" "$1"; }
mkdir -p models
dl https://huggingface.co/camenduru/Wav2Lip/resolve/main/checkpoints/wav2lip_gan.pth Wav2Lip/checkpoints/wav2lip_gan.pth
dl https://huggingface.co/camenduru/Wav2Lip/resolve/main/face_detection/detection/sfd/s3fd.pth Wav2Lip/face_detection/detection/sfd/s3fd.pth
dl https://huggingface.co/facefusion/models-3.0.0/resolve/main/gfpgan_1.4.onnx models/gfpgan_1.4.onnx
echo "anchor-reel ready"
