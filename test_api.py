import json
import unittest
from unittest.mock import patch, AsyncMock
from fastapi.testclient import TestClient
import api


class ProcessingTests(unittest.TestCase):
    def test_english_speaker_alignment(self):
        segments = [
            {"speaker": "A", "start": 0, "end": 1, "text": "నమస్కారం"},
            {"speaker": "B", "start": 1, "end": 2, "text": "कैसे हैं?"},
            {"speaker": "C", "start": 2, "end": 3, "text": "Fine."},
        ]
        notes = dict(languages=["Telugu", "Hindi", "English"],
                     translations=["Hello", "How are you?", "Fine."],
                     summary="The speakers exchanged greetings.", actions=[], points=[])
        for expected in [200, 502]:
            responses = [{"segments":segments}, {"choices":[{"message":{"content":json.dumps(notes)}}]}]
            with patch.object(api, "key", "test"), patch.object(api, "request", AsyncMock(side_effect=responses)):
                response = TestClient(api.app).post("/process", data={"provider":"openai"}, files={"file":("test.wav", b"mock")})
            self.assertEqual(response.status_code, expected)
            if expected == 200:
                turns = response.json()["turns"]
                self.assertEqual([t["text"] for t in turns], notes["translations"])
                self.assertEqual([t["speaker"] for t in turns], [1,2,3])
                self.assertEqual([t["start"] for t in turns], [0,1,2])
            notes["translations"].pop()

    def test_sarvam_job(self):
        import speech
        from pathlib import Path
        payload = {"language_code":"te-IN","diarized_transcript":{"entries":[
            {"speaker_id":"A","transcript":"Good morning.","start_time_seconds":0,"end_time_seconds":1},
            {"speaker_id":"B","transcript":"Please send the invitations.","start_time_seconds":2,"end_time_seconds":5}]}}
        with patch.dict("os.environ", {"SARVAM_API_KEY":"test"}), patch("sarvamai.SarvamAI") as client:
            job=client.return_value.speech_to_text_job.create_job
            job.return_value.download_outputs.side_effect=lambda output_dir:(Path(output_dir)/"out.json").write_text(json.dumps(payload))
            result=speech.sarvam(b"audio","sample.mp3")
            self.assertEqual(job.call_args.kwargs["mode"],"translate")
            self.assertTrue(job.call_args.kwargs["with_diarization"])
            self.assertEqual(result["languages"],["Telugu"])
            self.assertEqual(result["turns"][1]["speaker"],2)
            self.assertEqual(result["actions"],["Please send the invitations."])

    def test_no_implicit_cloud_fallback(self):
        with patch.dict("os.environ", {"SARVAM_API_KEY":""}), patch("api.request") as cloud:
            response=TestClient(api.app).post("/process",data={"provider":"sarvam"},files={"file":("sample.wav",b"audio")})
            self.assertEqual(response.status_code,503)
            cloud.assert_not_called()

    def test_original_transcripts(self):
        import httpx
        segments = [{"start": 0, "end": 1, "text": "Hello."}]
        for provider, model in [("groq", "whisper-large-v3"), ("groq-turbo", "whisper-large-v3-turbo"), ("deepgram", "nova-3")]:
            deep = provider == "deepgram"
            payload = ({"metadata": {"duration": 1}, "results": {"utterances": [
                {"start": 0, "end": 1, "speaker": 0, "transcript": "Hello."}]}}
                if deep else {"segments": segments, "language": "en"})
            with patch.dict("os.environ", {"GROQ_API_KEY": "test", "DEEPGRAM_API_KEY": "test"}), patch.object(
                    httpx.AsyncClient, "post", return_value=httpx.Response(200, json=payload)) as post:
                response = TestClient(api.app).post("/process", data={"provider": provider}, files={"file": ("a.wav", b"audio")})
                self.assertEqual(response.status_code, 200, response.text)
                self.assertEqual(post.call_args.kwargs["params" if deep else "data"]["model"], model)
                self.assertEqual(response.json()["diarized"], deep)
                self.assertEqual(response.json()["turns"][0]["text"], "Hello.")

    def test_invalid_uploads_and_cloud_errors(self):
        import httpx
        with patch.dict("os.environ", {"GROQ_API_KEY": ""}), patch.object(httpx.AsyncClient, "post") as post:
            def upload(audio):
                return TestClient(api.app).post("/process", data={"provider": "groq"}, files={"file": ("a.wav", audio)})
            self.assertEqual(upload(b"").status_code, 422)
            self.assertEqual(upload(b"audio").status_code, 503)
            post.assert_not_called()
            with patch.dict("os.environ", {"GROQ_API_KEY": "test"}):
                for status, data, expected in [(429, {}, 502), (200, {}, 502), (200, {"segments": []}, 422)]:
                    post.return_value = httpx.Response(status, json=data)
                    self.assertEqual(upload(b"audio").status_code, expected)
