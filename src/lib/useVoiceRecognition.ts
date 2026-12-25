import { useCallback, useEffect, useRef, useState } from 'react';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}
interface SpeechRecognitionErrorEventLike {
  readonly error: string;
}
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function mapSpeechError(code: string): string | null {
  if (code === 'aborted') return null;
  if (code === 'not-allowed' || code === 'service-not-allowed') {
    return 'Microphone permission denied. Allow microphone access to ask by voice.';
  }
  if (code === 'no-speech') {
    return 'No speech detected. Tap the mic and try again.';
  }
  if (code === 'audio-capture') {
    return 'No microphone detected on this device.';
  }
  if (code === 'network') {
    return 'Voice recognition requires an active internet connection.';
  }
  return 'Voice input stopped unexpectedly. Please try again.';
}

export function useVoiceRecognition(options: {
  onInterim?: (transcript: string) => void;
  onFinal?: (transcript: string) => void;
}) {
  const [supported] = useState<boolean>(() => getSpeechRecognitionCtor() !== null);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const onInterimRef = useRef(options.onInterim);
  const onFinalRef = useRef(options.onFinal);

  useEffect(() => {
    onInterimRef.current = options.onInterim;
    onFinalRef.current = options.onFinal;
  }, [options.onInterim, options.onFinal]);

  const stop = useCallback(() => {
    const rec = recognitionRef.current;
    if (rec) {
      try {
        rec.stop();
      } catch {
        // Already stopped
      }
    }
    setListening(false);
  }, []);

  useEffect(() => {
    return () => {
      const rec = recognitionRef.current;
      if (rec) {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.onstart = null;
        try {
          rec.abort();
        } catch {
          // Ignore teardown error
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  const start = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError('Voice input is not supported in this browser.');
      return;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    }

    setError(null);
    const rec = new Ctor();
    rec.lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;

    let emittedFinal = false;

    rec.onstart = () => {
      setListening(true);
    };

    rec.onresult = (event) => {
      let interim = '';
      let finalText = '';
      for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i];
        const text = result[0]?.transcript ?? '';
        if (result.isFinal) {
          finalText += text;
        } else {
          interim += text;
        }
      }
      const combined = `${finalText}${interim}`.trim();
      if (combined) {
        onInterimRef.current?.(combined);
      }
      const trimmedFinal = finalText.trim();
      if (trimmedFinal && !emittedFinal) {
        emittedFinal = true;
        onFinalRef.current?.(trimmedFinal);
      }
    };

    rec.onerror = (event) => {
      const msg = mapSpeechError(event.error);
      if (msg) setError(msg);
      setListening(false);
    };

    rec.onend = () => {
      setListening(false);
      if (recognitionRef.current === rec) {
        recognitionRef.current = null;
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      recognitionRef.current = null;
      setListening(false);
      setError('Unable to start microphone right now.');
    }
  }, []);

  const toggle = useCallback(() => {
    if (listening) {
      stop();
    } else {
      start();
    }
  }, [listening, start, stop]);

  return {
    supported,
    listening,
    error,
    clearError: useCallback(() => setError(null), []),
    start,
    stop,
    toggle,
  };
}
