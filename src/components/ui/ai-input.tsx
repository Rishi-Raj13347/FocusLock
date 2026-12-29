"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, Mic, MicOff, Square } from "lucide-react";
import { cn } from "@/lib/utils";

interface AIInputProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  placeholder?: string;
  minChars?: number;
  rows?: number;
  submitLabel?: string;
  className?: string;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

/**
 * AI Input inspired by @kokonutd (21st.dev) with built-in Speech-to-Text
 * via the browser/WebView2 SpeechRecognition API.
 */
export function AIInput({
  value,
  onChange,
  onSubmit,
  placeholder = "Type your reason or tap the mic to dictate...",
  minChars,
  rows = 3,
  submitLabel,
  className,
}: AIInputProps) {
  const [listening, setListening] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  const [speechError, setSpeechError] = useState("");
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const baseTextRef = useRef("");

  useEffect(() => {
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    setSpeechSupported(Boolean(w.SpeechRecognition || w.webkitSpeechRecognition));
    return () => {
      recRef.current?.stop();
    };
  }, []);

  const toggleDictation = () => {
    setSpeechError("");
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      setSpeechError("Speech-to-text is unavailable in this WebView build.");
      return;
    }

    try {
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = "en-US";
      baseTextRef.current = value.trim() ? `${value.trim()} ` : "";

      rec.onresult = (ev) => {
        let transcript = "";
        for (let i = 0; i < ev.results.length; i++) {
          transcript += ev.results[i][0].transcript;
        }
        onChange((baseTextRef.current + transcript).trimStart());
      };
      rec.onerror = () => {
        setListening(false);
        setSpeechError("Mic permission denied or no speech detected.");
      };
      rec.onend = () => {
        setListening(false);
      };

      recRef.current = rec;
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
      setSpeechError("Could not start microphone dictation.");
    }
  };

  const count = value.trim().length;
  const ready = minChars === undefined || count >= minChars;

  return (
    <div
      className={cn(
        "clay-well relative overflow-hidden rounded-2xl border transition-colors",
        listening
          ? "border-[#e07a5f]/60 ring-2 ring-[#e07a5f]/25"
          : "border-white/[0.08] focus-within:border-white/[0.2]",
        className
      )}
    >
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && onSubmit) {
            e.preventDefault();
            onSubmit();
          }
        }}
        rows={rows}
        placeholder={placeholder}
        className="w-full resize-none bg-transparent px-4 pb-12 pt-3.5 text-[13.5px] leading-relaxed text-[#eef1f8] outline-none placeholder:text-[#6f7791]"
      />

      <div className="flex items-center justify-between border-t border-white/[0.06] bg-black/20 px-3 py-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleDictation}
            title={listening ? "Stop voice dictation" : "Dictate reason with voice"}
            className={cn(
              "flex h-8 items-center gap-1.5 rounded-xl border px-2.5 font-mono text-[11px] font-semibold transition-all",
              listening
                ? "border-[#e07a5f]/60 bg-[#e07a5f]/20 text-[#f5b4a2]"
                : "border-white/[0.1] bg-white/[0.04] text-[#a6aec7] hover:border-white/[0.2] hover:text-white"
            )}
          >
            {listening ? (
              <>
                <Square className="h-3 w-3 fill-current" />
                Listening...
              </>
            ) : speechSupported ? (
              <>
                <Mic className="h-3.5 w-3.5" />
                Voice
              </>
            ) : (
              <>
                <MicOff className="h-3.5 w-3.5 opacity-60" />
                Mic N/A
              </>
            )}
          </button>

          {minChars !== undefined && (
            <span
              className={cn(
                "font-mono text-[11px] tabular-nums",
                ready ? "text-[#79c496]" : "text-[#8b94b0]"
              )}
            >
              {count}/{minChars}
            </span>
          )}

          {speechError && (
            <span className="text-[11px] text-[#e27070]">{speechError}</span>
          )}
        </div>

        {onSubmit && (
          <button
            type="button"
            onClick={onSubmit}
            className="flex h-8 items-center gap-1.5 rounded-xl bg-gradient-to-br from-[#e7876c] to-[#cc654a] px-3 text-[12px] font-bold text-[#1a0d09] shadow transition-transform active:scale-95"
          >
            {submitLabel ?? "Send"}
            <ArrowUp className="h-3.5 w-3.5" strokeWidth={2.4} />
          </button>
        )}
      </div>
    </div>
  );
}
