# Credits and licences

Debrief for desktop is built with the work of others. Thank you.

## Speech models

The app downloads these models from Hugging Face (Core and English Pro in the format prepared by the sherpa-onnx project).
Debrief shows them under its own names. We have not changed them.

| In the app          | Original model                                | Made by | Licence                       |
| ------------------- | --------------------------------------------- | ------- | ----------------------------- |
| Debrief Swift       | TinyASR (Hindi and English packs)             | Telegram | Apache 2.0                   |
| Debrief Swift       | Silero VAD                                    | Silero  | MIT                           |
| Debrief Core        | Nemotron 3.5 ASR Streaming 0.6B (int8, ONNX)  | NVIDIA  | OpenMDW 1.1                   |
| Debrief English Pro | Parakeet TDT 0.6B v3 (int8, ONNX)             | NVIDIA  | Creative Commons BY 4.0       |

- https://huggingface.co/nvidia/nemotron-3.5-asr-streaming-0.6b
- https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3 (https://creativecommons.org/licenses/by/4.0/)
- https://huggingface.co/TelegramMessenger/TinyASR (trained mainly on YODAS, https://creativecommons.org/licenses/by/3.0/)
- https://github.com/snakers4/silero-vad

## AI models

Downloaded from Hugging Face only when a teacher chooses one, unchanged, in the GGUF format (4-bit) prepared by ggml-org
(Gemma) and Unsloth (Qwen).

| In the app           | Original model      | Made by       | Licence    |
| -------------------- | ------------------- | ------------- | ---------- |
| Debrief AI Max       | Gemma 4 26B A4B QAT | Google        | Apache 2.0 |
| Debrief AI Balanced  | Gemma 4 E4B QAT     | Google        | Apache 2.0 |
| Debrief AI Quick     | Gemma 4 E2B QAT     | Google        | Apache 2.0 |
| Debrief AI Deep      | Qwen3.5 9B          | Alibaba Cloud | Apache 2.0 |
| Debrief AI Languages | Qwen3.5 4B          | Alibaba Cloud | Apache 2.0 |
| Debrief AI Mini      | Qwen3.5 2B          | Alibaba Cloud | Apache 2.0 |

They run in llama.cpp (MIT, © 2023-2026 The ggml authors), downloaded together with the first model:
https://github.com/ggml-org/llama.cpp

## Software inside the app

- TinyASR (Apache 2.0, unchanged, licence in `desktop/vendor/tinyasr`): https://github.com/dkaraush/tinyasr
- sherpa-onnx (Apache 2.0): https://github.com/k2-fsa/sherpa-onnx
- ONNX Runtime (MIT): https://github.com/microsoft/onnxruntime
- Tauri (MIT or Apache 2.0): https://tauri.app
- Symphonia (MPL 2.0, unchanged): https://github.com/pdeljanov/Symphonia
- Opus (BSD), as unsafe-libopus: https://opus-codec.org
- The other Rust libraries are listed in `desktop/Cargo.lock` and are used under their MIT, Apache 2.0, BSD, ISC, MPL 2.0
  or similar licences.
