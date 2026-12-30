# Credits and licences

Debrief for desktop is built with the work of others. Thank you.

## Speech models

The app downloads these models from Hugging Face, in the format prepared by the sherpa-onnx project. Debrief shows them
under its own names. We have not changed them.

| In the app          | Original model                                | Made by | Licence                       |
| ------------------- | --------------------------------------------- | ------- | ----------------------------- |
| Debrief Core        | Nemotron 3.5 ASR Streaming 0.6B (int8, ONNX)  | NVIDIA  | OpenMDW 1.1                   |
| Debrief English Pro | Parakeet TDT 0.6B v3 (int8, ONNX)             | NVIDIA  | Creative Commons BY 4.0       |
| Debrief Lite        | Whisper base (int8, ONNX)                     | OpenAI  | MIT                           |
| Debrief Mini        | Whisper tiny (int8, ONNX)                     | OpenAI  | MIT                           |

- https://huggingface.co/nvidia/nemotron-3.5-asr-streaming-0.6b
- https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3 (https://creativecommons.org/licenses/by/4.0/)
- https://github.com/openai/whisper

## Software inside the app

- sherpa-onnx (Apache 2.0): https://github.com/k2-fsa/sherpa-onnx
- ONNX Runtime (MIT): https://github.com/microsoft/onnxruntime
- Tauri (MIT or Apache 2.0): https://tauri.app
- Symphonia (MPL 2.0, unchanged): https://github.com/pdeljanov/Symphonia
- Opus (BSD), as unsafe-libopus: https://opus-codec.org
- The other Rust libraries are listed in `desktop/Cargo.lock` and are used under their MIT, Apache 2.0, BSD, ISC, MPL 2.0
  or similar licences.
