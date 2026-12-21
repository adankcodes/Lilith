# Lilith

Lilith is a personal desktop assistant. Chat, speech recognition, and spoken replies run locally. For questions that benefit from current or externally verified information, Lilith can search through the locally hosted SearXNG service. She keeps sources out of normal replies and shows them when asked.

## What is included

- `main.py`: local FastAPI backend, SQLite conversation archive and long-term memory retrieval, and Ollama clients for chat and speech recognition.
- `ui/`: React and Electron desktop chat interface with typed chat, continuous wake-word listening, spoken replies, mute, and error states.
- Local conversation history is stored in `lilith.db` and is not included in source control.
- `archive/`: earlier Gmail, class-registration, data-analysis, and prototype work, preserved outside the active app.

## Offline requirements

Install and prepare these while connected, then Lilith's runtime conversation can work without internet:

1. Python 3.14.6 (64-bit Windows) with the packages in `requirements.txt`. Speech recognition runs through Ollama, so the Python environment does not need CTranslate2 or another native speech library.
2. Ollama with the configured model available locally. The default is `llama3.2:latest`; set `LILITH_MODEL` to another model already installed on the computer.
3. The Ollama speech model `frozenlab/qwen3-asr:0.6b` (about 1 GB) installed locally. The app sends short audio to Ollama on loopback; it does not load native Python speech libraries. The model needs an Ollama version with Qwen3A audio-projector support.
4. Docker Desktop for Lilith's local Kokoro speech service. The service uses the `af_bella` American English female voice.
5. Node.js and the UI dependencies in `ui/package-lock.json`.

Web search requires Docker Desktop running SearXNG and an internet connection. When Lilith decides a question needs a web check, the query goes to your local SearXNG service, which relays it to upstream search engines. Search terms are sent to those providers, so avoid sensitive queries. The local Ollama model uses the returned excerpts to draft a natural answer; sources are saved locally and shown when you ask for them.

Model files and Python/Node packages are not included in source control. On first launch, Docker builds Lilith's Kokoro speech service and downloads the 164 MB FP16 model and 28 MB voice pack into `models\kokoro`. Those files and the image remain local for later offline speech synthesis. Chat and speech recognition use Ollama at `127.0.0.1:11434`. Lilith chooses when to use SearXNG based on whether current or externally verified information would help; ordinary conversation and calculations remain local.

## Start Lilith

Once dependencies and models are installed, double-click `Start Lilith.bat` in this folder. The launcher runs without a persistent command window and starts Lilith's local backend and desktop window. The window's Minimize button sends it to the taskbar; the window's Close button exits Lilith completely. Closing the window using the title bar hides Lilith in the Windows system tray; use the tray menu to reopen or quit. In the app, turn on **Turn on wake word** to keep the microphone listener active and optionally enable **Start Lilith when I sign in to Windows**. These settings are saved locally.

When microphone listening is active, say “Wake up” to begin an open conversation, or click **Start conversation**. Lilith then processes each spoken turn until you say “Stop talking” or click **End conversation**. After that, it waits for the wake phrase or manual start again. The microphone switch and tray menu turn background listening fully on or off. Speech is transcribed locally; detected speech before the wake phrase is ignored.

To start local search, install Docker Desktop if needed, launch it, then run `Start SearXNG.bat` once from this folder. SearXNG listens only on `127.0.0.1:8080` and can be opened at `http://127.0.0.1:8080`.

You can ask naturally. Lilith decides whether to check SearXNG for current or externally verifiable information; ordinary conversation, creative requests, and calculations stay local. Ask “What sources did you use?” or “Show me the links” to see the sources for her most recent web check. Search queries leave this computer from SearXNG to its upstream search engines; the answer model and voice remain local.

Lilith keeps the complete conversation archive in `lilith.db`. Each reply receives the latest 48 message rows plus older exchanges retrieved from a local full-text index. Statements such as “remember that…”, personal preferences, profile details, and ongoing goals are also saved as durable memory notes and retrieved when relevant. The UI still displays only a recent slice of the archive. Chat generation requests an 8,192-token context from Ollama; older details are brought back from SQLite as needed instead of relying on one ever-growing prompt.

To inspect saved memory notes while Lilith's backend is running, open `http://127.0.0.1:8000/memory` in a browser on this computer. The SQLite database file is `lilith.db` in the project folder.

## Run in development

Prepare Python packages before going offline. From the project folder, create the Python 3.14 environment:

```powershell
Set-Location "C:\Users\Asus\OneDrive\Desktop\Lilith"
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

Ollama is already installed on this computer, and `llama3.2:latest` is available locally. Before going offline, install the speech model once:

```powershell
ollama pull frozenlab/qwen3-asr:0.6b
```

Keep Docker Desktop running for Bella's speech. The `Start Lilith.bat` launcher builds and starts the local Kokoro service automatically, downloading the model files on its first launch. Later launches reuse the locally stored image and model files. Docker Desktop can stay minimized, and its container runs independently of the launcher's command window.

Web search needs no API key. Install and launch Docker Desktop, then run `Start SearXNG.bat`; it creates a private random secret and starts the local SearXNG and Valkey containers. Search is available at `http://127.0.0.1:8080` while Docker Desktop is running.

Then start Ollama and run the backend:

```powershell
python -m uvicorn main:app --host 127.0.0.1 --port 8000
```

In a second terminal:

```powershell
cd ui
npm install
npm run dev
```

In a third terminal:

```powershell
cd ui
npm run electron
```

The Electron shell now starts the backend and Vite automatically, so the single `Start Lilith.bat` launcher is the normal path. The commands above are useful when you want to inspect or run each development service separately.

## Configuration

- `LILITH_MODEL`: local Ollama model name (default `llama3.2:latest`).
- `LILITH_ASR_MODEL`: local Ollama speech-recognition model (default `frozenlab/qwen3-asr:0.6b`).
- `LILITH_DB_PATH`: SQLite database path (default `lilith.db` in this folder).

Speech segments are recorded for at most 60 seconds, converted in the UI to 16 kHz mono WAV, then transcribed by the local Ollama model. Wake detection currently uses local speech transcription and checks for “Wake up”; it is not a small dedicated acoustic wake-word model. While enabled, the microphone remains active and detected speech is analyzed on-device to find the wake phrase.

The app currently answers questions, converses, speaks with the local Kokoro `af_bella` voice, and can optionally search the web.

## Archived work and credentials

The Gmail and Zoom automation scripts and their OAuth files are preserved under `archive/experiments/`. They are not imported by Lilith. Credential and token filenames are ignored by Git. The old Groq API key was removed from the source; revoke it in the Groq account because it appeared in a local source file. The archived Gmail token is no longer used by the app; revoke its Google access if you no longer need the old experiment.
