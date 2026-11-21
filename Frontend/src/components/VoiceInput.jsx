import { useRef, useState } from "react";
import "./VoiceInput.css";
import Icon from "./Icons";

const ERROR_MESSAGES = {
  "not-allowed": "Microphone access was blocked. Allow it in your browser settings.",
  "no-speech": "Didn’t catch anything. Try again.",
  "audio-capture": "No microphone found.",
  network: "Voice input needs an internet connection.",
};

const getRecognition = () =>
  typeof window !== "undefined" ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

function VoiceInput({ onTranscript, compact = false }) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const recognitionRef = useRef(null);

  const SpeechRecognition = getRecognition();
  if (!SpeechRecognition) return null; // Unsupported browser: hide the control

  const start = () => {
    setError("");
    const recognition = new SpeechRecognition();
    recognition.lang = "en-IN";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognitionRef.current = recognition;

    recognition.onstart = () => setListening(true);
    recognition.onresult = (event) => {
      let finalText = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) finalText += event.results[i][0].transcript;
      }
      if (finalText.trim()) onTranscript(finalText.trim());
    };
    recognition.onerror = (event) => {
      setError(ERROR_MESSAGES[event.error] || `Voice input error: ${event.error}`);
      setListening(false);
    };
    recognition.onend = () => {
      setListening(false);
      recognitionRef.current = null;
    };

    try {
      recognition.start();
    } catch {
      setListening(false);
    }
  };

  const stop = () => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setListening(false);
  };

  return (
    <span className="voice">
      <button
        type="button"
        className={`voice-btn ${listening ? "is-listening" : ""} ${compact ? "is-compact" : ""}`}
        onClick={listening ? stop : start}
        aria-pressed={listening}
        aria-label={listening ? "Stop dictation" : "Dictate with your voice"}
        title={listening ? "Stop dictation" : "Dictate with your voice"}
      >
        {listening ? (
          <span className="voice-wave" aria-hidden="true">
            <i /> <i /> <i /> <i />
          </span>
        ) : (
          <Icon name="mic" />
        )}
        {!compact && <span>{listening ? "Listening…" : "Dictate"}</span>}
      </button>
      {error && <span className="voice-error">{error}</span>}
    </span>
  );
}

export default VoiceInput;
