'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

type VoicePhase = 'idle' | 'permission' | 'consent' | 'starting' | 'listening' | 'stopping';
type SpeechResult = {
  isFinal: boolean;
  length: number;
  [index: number]: { transcript: string };
};
type SpeechResultEvent = { results: { length: number; [index: number]: SpeechResult } };
type SpeechRecognizer = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type SpeechWindow = Window & {
  SpeechRecognition?: new () => SpeechRecognizer;
  webkitSpeechRecognition?: new () => SpeechRecognizer;
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
};

interface VoiceInputOptions {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  onDraftReady?: () => void;
  onActiveChange?: (active: boolean) => void;
}

const WAVE_SAMPLES = 48;
const emptyWave = () => Array<number>(WAVE_SAMPLES).fill(0);
const recognizerConstructor = () => {
  if (typeof window === 'undefined') return undefined;
  const win = window as SpeechWindow;
  return win.SpeechRecognition ?? win.webkitSpeechRecognition;
};

const microphoneBlockedMessage = 'Quyền micro bị từ chối. Trên Chrome, bấm biểu tượng bên trái thanh địa chỉ → Quyền của trang web → Micro → Cho phép, rồi thử lại.';

async function microphonePermission(): Promise<PermissionState | 'unknown'> {
  // Not implemented on all browsers. A failed query does not mean denial;
  // getUserMedia remains the source of truth and can open the native prompt.
  if (!navigator.permissions?.query) return 'unknown';
  try {
    const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
    return status.state;
  } catch {
    return 'unknown';
  }
}

function speakError(code: string) {
  switch (code) {
    case 'not-allowed':
    case 'NotAllowedError':
    case 'SecurityError':
      return microphoneBlockedMessage;
    case 'service-not-allowed':
      return 'Trình duyệt đã chặn dịch vụ nhận dạng giọng nói. Hãy kiểm tra quyền của trình duyệt rồi thử lại.';
    case 'audio-capture':
    case 'NotFoundError':
    case 'NotReadableError':
      return 'Không thể kết nối micro. Hãy kiểm tra thiết bị và thử lại.';
    case 'network':
      return 'Dịch vụ nhận dạng giọng nói của trình duyệt không kết nối được.';
    case 'no-speech':
      return 'Chưa nghe thấy lời nói rõ ràng. Hãy thử lại.';
    case 'language-not-supported':
      return 'Trình duyệt chưa hỗ trợ nhận dạng tiếng Việt.';
    default:
      return 'Không thể nhận dạng giọng nói lúc này. Hãy thử lại hoặc nhập văn bản.';
  }
}

/**
 * Dictation only. The browser's SpeechRecognition provider may process speech
 * on its own servers; a deliberate mic click requests the browser's native
 * microphone permission, then we release that permission-test stream immediately.
 * Explicit speech-service consent is required before starting recognition.
 * We neither record nor upload microphone audio to AgriVision. AudioContext only
 * measures the current stream level for the waveform; it is never connected to
 * a speaker or saved. Recognition output is an editable draft, never auto-sent.
 */
export function useVoiceInput(options: VoiceInputOptions) {
  const { disabled = false } = options;
  const optionsRef = useRef(options);
  const [phase, setPhase] = useState<VoicePhase>('idle');
  const phaseRef = useRef<VoicePhase>('idle');
  const [error, setError] = useState('');
  const [finalText, setFinalText] = useState('');
  const [interimText, setInterimText] = useState('');
  const [meter, setMeter] = useState<number[]>(emptyWave);
  const mounted = useRef(true);
  const generation = useRef(0);
  const permissionConsented = useRef(false);
  const recognizer = useRef<SpeechRecognizer | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const context = useRef<AudioContext | null>(null);
  const animation = useRef<number | null>(null);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finalRef = useRef('');
  const interimRef = useRef('');
  const baseDraft = useRef('');
  const active = phase !== 'idle';

  useEffect(() => { optionsRef.current = options; }, [options]);
  useEffect(() => { optionsRef.current.onActiveChange?.(active); }, [active]);

  const changePhase = useCallback((next: VoicePhase) => {
    phaseRef.current = next;
    if (mounted.current) setPhase(next);
  }, []);

  const releaseMeter = useCallback(() => {
    if (animation.current !== null) cancelAnimationFrame(animation.current);
    animation.current = null;
    const oldStream = stream.current;
    stream.current = null;
    oldStream?.getTracks().forEach(track => track.stop());
    const oldContext = context.current;
    context.current = null;
    if (oldContext && oldContext.state !== 'closed') {
      void oldContext.close().catch(() => {});
    }
  }, []);

  /** Invalidates even a pending getUserMedia request; its late stream is stopped. */
  const release = useCallback(() => {
    generation.current++;
    if (stopTimer.current !== null) clearTimeout(stopTimer.current);
    stopTimer.current = null;
    const old = recognizer.current;
    recognizer.current = null;
    if (old) {
      old.onstart = old.onresult = old.onerror = old.onend = null;
      try { old.abort(); } catch { /* already ended */ }
    }
    releaseMeter();
  }, [releaseMeter]);

  const resetTranscript = useCallback(() => {
    finalRef.current = interimRef.current = '';
    if (mounted.current) {
      setFinalText('');
      setInterimText('');
      setMeter(emptyWave());
    }
  }, []);

  const reset = useCallback(() => {
    release();
    changePhase('idle');
    resetTranscript();
  }, [changePhase, release, resetTranscript]);

  const cancel = useCallback(() => {
    if (phaseRef.current === 'idle') return;
    reset();
    if (mounted.current) setError('');
  }, [reset]);

  const finish = useCallback((warning = '') => {
    if (phaseRef.current === 'idle') return;
    const completed = [finalRef.current.trim(), interimRef.current.trim()].filter(Boolean).join(' ');
    const hadInterim = Boolean(interimRef.current.trim());
    const prefix = baseDraft.current;
    reset();
    if (!mounted.current) return;
    if (completed) {
      const separator = prefix && !/\s$/.test(prefix) ? ' ' : '';
      optionsRef.current.onChange(prefix + separator + completed);
      setError(warning || (hadInterim ? 'Một phần văn bản còn tạm thời. Hãy kiểm tra trước khi gửi.' : ''));
      optionsRef.current.onDraftReady?.();
    } else {
      setError(warning || 'Chưa nhận được lời nói. Hãy thử lại.');
    }
  }, [reset]);

  const begin = useCallback(async () => {
    const Constructor = recognizerConstructor();
    if (window.isSecureContext === false) {
      reset();
      setError('Micro chỉ hoạt động trên kết nối an toàn (HTTPS hoặc localhost).');
      return;
    }
    if (!Constructor || typeof navigator.mediaDevices?.getUserMedia !== 'function') {
      reset();
      setError('Trình duyệt này chưa hỗ trợ nhập giọng nói. Hãy dùng Chrome, Edge hoặc bàn phím.');
      return;
    }
    const allowed = phaseRef.current === 'consent'
      || (permissionConsented.current && phaseRef.current === 'permission');
    if (optionsRef.current.disabled || !allowed) return;
    permissionConsented.current = true;
    baseDraft.current = optionsRef.current.value;
    resetTranscript();
    setError('');
    changePhase('starting');
    const id = ++generation.current;
    const valid = () => mounted.current && generation.current === id;
    // Create/resume the meter from the explicit click, before the permission wait.
    const win = window as SpeechWindow;
    const AudioCtor = win.AudioContext ?? win.webkitAudioContext;
    let ac: AudioContext | null = null;
    if (AudioCtor) {
      try {
        const audioContext = new AudioCtor();
        ac = audioContext;
        context.current = audioContext;
        void audioContext.resume().catch(() => {});
      } catch { /* recognition can still work without a meter */ }
    }
    let mic: MediaStream;
    try {
      mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
    } catch (err) {
      if (!valid()) return;
      const code = err instanceof Error ? err.name : 'audio-capture';
      if (code === 'NotAllowedError' || code === 'SecurityError') permissionConsented.current = false;
      finish(speakError(code));
      return;
    }
    // If permission arrived after a cancel/navigation, close without recording.
    if (!valid()) {
      mic.getTracks().forEach(track => track.stop());
      return;
    }
    stream.current = mic;
    if (ac) {
      try {
        const a = ac.createAnalyser();
        a.fftSize = 512;
        const source = ac.createMediaStreamSource(mic);
        source.connect(a); // No connection to speakers.
        const samples = new Uint8Array(a.fftSize);
        let history = emptyWave();
        let last = 0;
        const frame = (t: number) => {
          if (!valid()) return;
          if (t - last >= 45) {
            last = t;
            a.getByteTimeDomainData(samples);
            let sum = 0;
            for (const sample of samples) {
              const normalized = (sample - 128) / 128;
              sum += normalized * normalized;
            }
            const rms = Math.sqrt(sum / samples.length);
            const level = Math.min(1, Math.max(0, (rms - 0.007) * 7));
            history = [...history.slice(1), level];
            setMeter(history);
          }
          animation.current = requestAnimationFrame(frame);
        };
        animation.current = requestAnimationFrame(frame);
      } catch { /* show quiet waveform if audio metering isn't available */ }
    }
    try {
      const rec = new Constructor();
      recognizer.current = rec;
      rec.lang = 'vi-VN';
      rec.continuous = true;
      rec.interimResults = true;
      rec.onstart = () => {
        if (valid() && phaseRef.current === 'starting') changePhase('listening');
      };
      rec.onresult = event => {
        if (!valid()) return;
        const done: string[] = [];
        const working: string[] = [];
        for (let i = 0; i < event.results.length; i++) {
          const result = event.results[i];
          const text = result[0]?.transcript?.trim();
          if (text) (result.isFinal ? done : working).push(text);
        }
        finalRef.current = done.join(' ');
        interimRef.current = working.join(' ');
        setFinalText(finalRef.current);
        setInterimText(interimRef.current);
      };
      rec.onerror = e => {
        if (!valid()) return;
        // A user-requested stop may report aborted before the onend event.
        if (phaseRef.current === 'stopping' && e.error === 'aborted') {
          finish();
          return;
        }
        finish(speakError(e.error));
      };
      rec.onend = () => { if (valid()) finish(); };
      rec.start();
      // Some engines neither start nor emit onerror; avoid indefinite mic use.
      if (valid()) {
        stopTimer.current = setTimeout(() => {
          if (valid() && phaseRef.current === 'starting') finish('Trình duyệt chưa khởi động được nhận dạng giọng nói.');
        }, 12_000);
      }
    } catch (err) {
      if (valid()) finish(speakError(err instanceof Error ? err.name : 'unknown'));
    }
  }, [changePhase, finish, reset, resetTranscript]);

  const open = useCallback(async () => {
    if (optionsRef.current.disabled || phaseRef.current !== 'idle') return;
    if (window.isSecureContext === false) {
      setError('Micro chỉ hoạt động trên kết nối an toàn (HTTPS hoặc localhost).');
      return;
    }
    if (!recognizerConstructor() || typeof navigator.mediaDevices?.getUserMedia !== 'function') {
      setError('Trình duyệt này chưa hỗ trợ nhập giọng nói. Hãy dùng Chrome, Edge hoặc bàn phím.');
      return;
    }
    setError('');
    changePhase('permission');
    const id = ++generation.current;
    const valid = () => mounted.current && generation.current === id;
    // Query on each deliberate mic tap so revoked/denied permissions aren't
    // silently retried, and unknown/prompt states immediately use the native UI.
    const permission = await microphonePermission();
    if (!valid()) return;
    if (permission === 'denied') {
      permissionConsented.current = false;
      reset();
      setError(microphoneBlockedMessage);
      return;
    }
    if (permissionConsented.current) {
      // User already consented to the browser's transcription service in this
      // mounted session. Start real capture (and the permission prompt if needed).
      void begin();
      return;
    }
    if (permission !== 'granted') {
      try {
        // Only acquire the permission, never pass this stream to recognition
        // or AudioContext. Stop immediately, even if the user canceled meanwhile.
        const permissionStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        permissionStream.getTracks().forEach(track => track.stop());
      } catch (err) {
        if (!valid()) return;
        reset();
        setError(speakError(err instanceof Error ? err.name : 'audio-capture'));
        return;
      }
      if (!valid()) return;
    }
    // The native permission grant does not authorize remote transcription.
    // Keep the disclosure and an explicit second confirmation before recognition.
    changePhase('consent');
  }, [begin, changePhase, reset]);

  const stop = useCallback(() => {
    if (phaseRef.current !== 'listening' && phaseRef.current !== 'starting') return;
    if (!recognizer.current) {
      cancel(); // Still waiting for permission: no speech was submitted.
      return;
    }
    changePhase('stopping');
    releaseMeter();
    if (stopTimer.current !== null) clearTimeout(stopTimer.current);
    stopTimer.current = setTimeout(() => finish(), 1800);
    try { recognizer.current?.stop(); } catch { finish(); }
  }, [cancel, changePhase, finish, releaseMeter]);

  useEffect(() => {
    mounted.current = true;
    const hidden = () => {
      if (document.visibilityState === 'hidden') cancel();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && phaseRef.current !== 'idle') {
        e.preventDefault();
        cancel();
      }
    };
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', cancel);
    document.addEventListener('keydown', key);
    return () => {
      mounted.current = false;
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', cancel);
      document.removeEventListener('keydown', key);
      release();
    };
  }, [cancel, release]);

  useEffect(() => {
    if (disabled && phaseRef.current !== 'idle') cancel();
  }, [disabled, cancel]);

  return {
    active, phase, error, finalText, interimText, meter, disabled,
    open, begin, cancel, stop,
    dismissError: () => setError(''),
  };
}

export type VoiceInputController = ReturnType<typeof useVoiceInput>;
