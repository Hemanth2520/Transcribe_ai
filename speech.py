"""English transcripts from Sarvam batch jobs or locally hosted Whisper."""
from collections import Counter
from functools import lru_cache
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock
import json
import os
import re
import subprocess
from fastapi import HTTPException

lock = Lock()


def result(parts, duration, language, provider):
    turns, speakers = [], {}
    for start, end, label, text in parts:
        if not text.strip():
            continue
        speaker = speakers.setdefault(label, len(speakers) + 1)
        if (turns and turns[-1]['speaker']==speaker and len(turns[-1]['text'])<240
                and not turns[-1]['text'].endswith(('.', '!', '?'))):
            turns[-1]['text'] += " " + text.strip()
            continue
        turns.append(dict(start=round(float(start), 2), speaker=speaker, text=text.strip()))
    if not turns:
        raise HTTPException(422, "No speech detected.")
    # Select salient sentences, preserving their order and original wording.
    sentences = re.split(r'(?<=[.!?])\s+', ' '.join(t['text'] for t in turns))
    stop = set("this that there your from have with they will what just were about would think going then some been their really like".split())
    words = [[w for w in re.findall("[a-z]{4,}", s.lower()) if w not in stop] for s in sentences]
    counts = Counter(w for line in words for w in set(line))
    ranked = sorted(range(len(sentences)), key=lambda i: sum(counts[w] for w in set(words[i])) / max(1, len(words[i]))**0.6, reverse=True)
    summary = ' '.join(sentences[i] for i in sorted(ranked[:3]))
    actions = [s for s in sentences if re.search(r"\b(please|need to|i will|we will|i'll|we'll|must)\b", s, re.I)][:5]
    code = (language or "").split("-")[0]
    name = {"te":"Telugu","hi":"Hindi","en":"English"}.get(code,code)
    return dict(provider=provider, turns=turns, duration=float(duration),
                languages=[name] if name and name != 'unknown' else [],
                summary=summary, points=[sentences[i] for i in sorted(ranked[3:6])],
                actions=actions, extractive=True)


def sarvam_result(data):
    entries = (data.get('diarized_transcript') or {}).get('entries') or []
    parts = [(e['start_time_seconds'], e['end_time_seconds'], e['speaker_id'], e['transcript']) for e in entries]
    if not parts:
        parts = [(e['start'],e['end'],None,e['text']) for e in data.get('segments') or []]
    if not parts and data.get("transcript"):
        parts = [(0,data.get('duration') or 0,None,data['transcript'])]
    output = result(parts, max((p[1] for p in parts), default=0),data.get('language_code'),'sarvam')
    output['diarized'] = bool(entries)
    return output


def sarvam(audio, filename):
    secret = os.getenv("SARVAM_API_KEY")
    if not secret:
        raise HTTPException(503, "Set SARVAM_API_KEY in .env and restart FastAPI, or select local Whisper.")
    from sarvamai import SarvamAI
    with TemporaryDirectory() as temp:
        source = Path(temp)/("recording"+Path(filename).suffix.lower())
        source.write_bytes(audio)
        job = SarvamAI(api_subscription_key=secret).speech_to_text_job.create_job(
            model="saaras:v4", mode="translate", language_code="unknown",
            with_diarization=True, timestamp_granularity="segment")
        job.upload_files(file_paths=[str(source)])
        job.start()
        job.wait_until_complete(timeout=900)
        job.download_outputs(output_dir=temp)
        return sarvam_result(json.loads(next(Path(temp).rglob('*.json')).read_text()))


@lru_cache(maxsize=1)
def models():
    from pywhispercpp.model import Model
    import sherpa_onnx as so
    path = Path(os.getenv('WHISPER_MODEL','models/ggml-base.bin'))
    if not all(p.is_file() for p in (path,Path("models/model.onnx"),Path("models/speaker.onnx"))):
        raise HTTPException(503,"Install local models with bash download-models.sh, then retry.")
    whisper = Model(str(path.resolve()), n_threads=3, print_progress=False, print_realtime=False,
                    print_timestamps=False, redirect_whispercpp_logs_to=None)
    config = so.OfflineSpeakerDiarizationConfig(
        segmentation=so.OfflineSpeakerSegmentationModelConfig(
            pyannote=so.OfflineSpeakerSegmentationPyannoteModelConfig(model="models/model.onnx")),
        embedding=so.SpeakerEmbeddingExtractorConfig(model="models/speaker.onnx"),
        clustering=so.FastClusteringConfig(num_clusters=-1,threshold=0.5))
    return whisper, so.OfflineSpeakerDiarization(config)


def local(audio):
    import numpy as np
    # FFmpeg is restricted to the uploaded stream, including for playlist-like inputs.
    decoded = subprocess.run([os.getenv("FFMPEG_PATH") or next((str(x.resolve()) for x in Path("node_modules/@ffmpeg-installer").glob("*/ffmpeg.exe")), "ffmpeg"),"-v","error","-nostdin","-protocol_whitelist","pipe",
        "-i","pipe:0","-vn","-t","3601","-ac","1","-ar","16000","-f","f32le","pipe:1"],
        input=audio,capture_output=True,timeout=120)
    samples = np.frombuffer(decoded.stdout,dtype=np.float32)
    duration = len(samples)/16000
    if decoded.returncode or duration < .5 or np.max(np.abs(samples)) < .001:
        raise HTTPException(422,"No decodable speech. Check the file or convert it to WAV.")
    if duration > 3600:
        raise HTTPException(413,"Split local recordings into sections of up to one hour.")
    with lock:
        whisper, diarizer = models()
        (language,_),_ = whisper.auto_detect_language(samples,n_threads=3)
        spans = diarizer.process(samples).sort_by_start_time() if duration>2 else []
        segments = whisper.transcribe(samples, language=language, translate=language!='en',
            token_timestamps=True, max_len=75, split_on_word=True)
        parts=[]
        for segment in segments:
            start,end = segment.t0/100,segment.t1/100
            match=max(spans,key=lambda s:min(s.end,end)-max(s.start,start),default=None)
            parts.append((start,end,match.speaker if match else None,segment.text))
        output=result(parts,duration,language,'local')
        output['diarized']=bool(spans)
        return output
