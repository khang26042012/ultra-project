'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, Check, Image as ImageIcon, RefreshCw, RotateCcw, X, Zap, ZapOff } from 'lucide-react';

interface CameraCaptureModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCapture: (base64Image: string, fileName: string) => void;
  onSwitchToUpload?: () => void;
}

type Facing = 'environment' | 'user';
type Dimensions = { width: number; height: number };
type Photo = Dimensions & { image: string };
type Phase = 'opening' | 'live' | 'processing' | 'review' | 'unavailable';
type TorchCapabilities = MediaTrackCapabilities & { torch?: boolean };
type TorchConstraint = MediaTrackConstraintSet & { torch: boolean };

const iconButton = 'grid min-h-11 min-w-11 shrink-0 place-items-center rounded-full text-neutral-200 transition-colors enabled:hover:bg-white/10 enabled:active:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-35';
const actionButton = 'flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-40';

function stopTracks(stream: MediaStream | null) {
  for (const track of stream?.getTracks() || []) {
    try { track.stop(); } catch {}
  }
}

function drawPhoto(source: CanvasImageSource, width: number, height: number, mirror: boolean, maxEdge?: number): Photo {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
    throw new Error('Invalid photo dimensions');
  }
  const ratio = maxEdge ? Math.min(1, maxEdge / Math.max(width, height)) : 1;
  const w = Math.max(1, Math.round(width * ratio));
  const h = Math.max(1, Math.round(height * ratio));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    if (mirror) { ctx.translate(w, 0); ctx.scale(-1, 1); }
    ctx.drawImage(source, 0, 0, w, h);
    const image = canvas.toDataURL('image/jpeg', .92);
    if (!image.startsWith('data:image/jpeg;base64,')) throw new Error('Unable to encode photo');
    return { image, width: w, height: h };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

async function readPhoto(file: File): Promise<Photo> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Unable to decode photo'));
      image.src = url;
    });
    return drawPhoto(image, image.naturalWidth, image.naturalHeight, false, 1600);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function cameraError(error: unknown) {
  const name = (error as { name?: string } | null)?.name;
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'Máy ảnh chưa được cấp quyền. Hãy cho phép truy cập trong cài đặt của trình duyệt rồi thử lại.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'Thiết bị không có máy ảnh khả dụng.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Máy ảnh có thể đang được ứng dụng khác sử dụng. Hãy thử lại.';
  }
  return 'Không thể mở máy ảnh. Bạn vẫn có thể chọn ảnh hoặc mở máy ảnh thiết bị.';
}

export default function CameraCaptureModal(props: CameraCaptureModalProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  // Session lifetime follows visibility, not inline parent callback identity.
  return mounted && props.isOpen ? createPortal(<CameraSession {...props} />, document.body) : null;
}

function CameraSession({ onClose, onCapture, onSwitchToUpload }: CameraCaptureModalProps) {
  const [phase, setPhase] = useState<Phase>('opening');
  const [facing, setFacing] = useState<Facing>('environment');
  const [mirror, setMirror] = useState(false);
  const [resolution, setResolution] = useState<Dimensions | null>(null);
  const [frameReady, setFrameReady] = useState(false);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [error, setError] = useState('');
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [torchPending, setTorchPending] = useState(false);
  const [notice, setNotice] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const nativeRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const alive = useRef(false);
  const closeCallback = useRef(onClose);
  closeCallback.current = onClose;

  const releaseHardware = useCallback(() => {
    const stream = streamRef.current;
    streamRef.current = null;
    stopTracks(stream);
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const invalidate = useCallback(() => {
    generation.current++;
    releaseHardware();
  }, [releaseHardware]);

  const dismiss = useCallback(() => {
    invalidate();
    closeCallback.current();
  }, [invalidate]);

  const startCamera = useCallback(async (requestedFacing: Facing, switching = false) => {
    invalidate();
    const ticket = generation.current;
    const current = () => alive.current && generation.current === ticket;
    if (!current()) return;
    setFacing(requestedFacing);
    setMirror(requestedFacing === 'user');
    setPhase('opening');
    setPhoto(null);
    setResolution(null);
    setFrameReady(false);
    setError('');
    setNotice('');
    setTorchOn(false);
    setTorchAvailable(false);
    setTorchPending(false);

    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Trình duyệt không hỗ trợ máy ảnh trực tiếp. Bạn có thể mở máy ảnh thiết bị hoặc chọn ảnh.');
      setPhase('unavailable');
      return;
    }
    const preferred = switching ? { exact: requestedFacing } : { ideal: requestedFacing };
    const constraints: MediaStreamConstraints[] = [
      { audio: false, video: { facingMode: preferred, width: { ideal: 3840 }, height: { ideal: 2160 } } },
      { audio: false, video: { facingMode: { ideal: requestedFacing }, width: { ideal: 1920 }, height: { ideal: 1080 } } },
      { audio: false, video: true },
    ];
    let stream: MediaStream | null = null;
    let lastError: unknown;
    for (const tier of constraints) {
      if (!current()) return;
      try {
        const acquired = await navigator.mediaDevices.getUserMedia(tier);
        // A stale permission result must never become another session's stream.
        if (!current() || !videoRef.current) {
          stopTracks(acquired);
          return;
        }
        if (!acquired.getVideoTracks().length) {
          stopTracks(acquired);
          throw new Error('No video track');
        }
        stream = acquired;
        break;
      } catch (err) {
        lastError = err;
        const name = (err as { name?: string } | null)?.name;
        // Do not prompt repeatedly for a denied permission or occupied device.
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError' ||
            name === 'SecurityError' || name === 'NotReadableError' || name === 'TrackStartError') break;
      }
    }
    if (!current()) { stopTracks(stream); return; }
    if (!stream) {
      setError(cameraError(lastError));
      setPhase('unavailable');
      return;
    }
    const video = videoRef.current;
    if (!video) { stopTracks(stream); return; }

    streamRef.current = stream;
    const track = stream.getVideoTracks()[0];
    try {
      const actualFacing = track.getSettings?.().facingMode;
      if (actualFacing === 'user' || actualFacing === 'environment') {
        setFacing(actualFacing);
        setMirror(actualFacing === 'user');
        if (switching && actualFacing !== requestedFacing) setNotice('Thiết bị không có máy ảnh ở hướng này.');
      }
      const capabilities = track.getCapabilities?.() as TorchCapabilities | undefined;
      setTorchAvailable(capabilities?.torch === true);
    } catch {
      setTorchAvailable(false);
    }
    track.addEventListener('ended', () => {
      if (!current() || streamRef.current !== stream) return;
      invalidate();
      setTorchAvailable(false);
      setTorchOn(false);
      setFrameReady(false);
      setResolution(null);
      setError('Máy ảnh đã ngắt kết nối. Hãy thử lại.');
      setPhase('unavailable');
    }, { once: true });

    try {
      video.srcObject = stream;
      await video.play();
      if (!current() || streamRef.current !== stream) return;
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        setResolution({ width: video.videoWidth, height: video.videoHeight });
      }
      setFrameReady(video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0);
      setPhase('live');
    } catch (err) {
      if (!current()) return;
      invalidate();
      setTorchAvailable(false);
      setTorchOn(false);
      setError(cameraError(err));
      setPhase('unavailable');
    }
  }, [invalidate]);

  useEffect(() => {
    alive.current = true;
    const oldOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); dismiss(); return; }
      if (event.key === 'Tab' && modalRef.current) {
        const items = Array.from(modalRef.current.querySelectorAll<HTMLButtonElement>('button:not([disabled])'));
        const first = items[0], last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    void startCamera('environment');
    return () => {
      alive.current = false;
      invalidate();
      document.body.style.overflow = oldOverflow;
      document.removeEventListener('keydown', onKeyDown);
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, [dismiss, invalidate, startCamera]);

  const updateDimensions = () => {
    const video = videoRef.current;
    if (!video || !streamRef.current || video.srcObject !== streamRef.current) return;
    if (video.videoWidth > 0 && video.videoHeight > 0) {
      setResolution({ width: video.videoWidth, height: video.videoHeight });
      setFrameReady(video.readyState >= 2);
    }
  };

  const toggleTorch = async () => {
    if (torchPending || !torchAvailable || phase !== 'live') return;
    const ticket = generation.current;
    const stream = streamRef.current;
    const track = stream?.getVideoTracks()[0];
    if (!track) return;
    setTorchPending(true);
    setNotice('');
    try {
      await track.applyConstraints({ advanced: [{ torch: !torchOn } as TorchConstraint] });
      if (generation.current === ticket && streamRef.current === stream) setTorchOn(!torchOn);
    } catch {
      if (generation.current === ticket) setNotice('Không thể bật hoặc tắt đèn trợ sáng.');
    } finally {
      if (generation.current === ticket) setTorchPending(false);
    }
  };

  const capture = () => {
    const video = videoRef.current;
    if (phase !== 'live' || !frameReady || !streamRef.current || !video ||
        video.readyState < 2 || video.videoWidth < 1 || video.videoHeight < 1) return;
    try {
      // The review image uses the same intrinsic frame and mirroring as preview.
      const result = drawPhoto(video, video.videoWidth, video.videoHeight, mirror, 4096);
      invalidate();
      setTorchAvailable(false);
      setTorchOn(false);
      setPhoto(result);
      setPhase('review');
      setNotice('');
    } catch {
      setNotice('Chưa thể chụp ảnh. Vui lòng thử lại.');
    }
  };

  const onFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    invalidate();
    const ticket = generation.current;
    setPhase('processing');
    setError('');
    setNotice('');
    setTorchAvailable(false);
    setTorchOn(false);
    try {
      const result = await readPhoto(file);
      if (!alive.current || generation.current !== ticket) return;
      setPhoto(result);
      setPhase('review');
    } catch {
      if (!alive.current || generation.current !== ticket) return;
      setError('Không thể đọc ảnh đã chọn. Hãy thử một ảnh khác.');
      setPhase('unavailable');
    }
  };

  const gallery = () => {
    if (onSwitchToUpload) {
      dismiss();
      onSwitchToUpload();
    } else {
      galleryRef.current?.click();
    }
  };

  const confirm = () => {
    if (!photo || phase !== 'review') return;
    invalidate();
    onCapture(photo.image, 'AgriVision_' + Date.now() + '.jpg');
    closeCallback.current();
  };

  const live = phase === 'live';
  const review = phase === 'review' && photo !== null;
  const preview = phase === 'opening' || live;
  const dimensions = review ? photo : resolution;
  const subtitle = dimensions && (review || live)
    ? dimensions.width.toLocaleString('vi-VN') + ' × ' + dimensions.height.toLocaleString('vi-VN') + ' px'
    : phase === 'processing' ? 'Đang đọc ảnh...' : phase === 'opening' ? 'Đang mở máy ảnh...' : 'Chưa có hình ảnh';

  return (
    <div className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/85 text-white sm:p-4">
      <div ref={modalRef} role="dialog" aria-modal="true" aria-labelledby="camera-modal-heading"
        data-testid="camera-dialog"
        className="relative flex h-full w-full min-h-0 flex-col overflow-hidden bg-[#111] shadow-2xl sm:h-[min(88dvh,860px)] sm:max-w-[720px] sm:rounded-[28px] sm:border sm:border-white/10">
        <input ref={nativeRef} type="file" accept="image/*" capture="environment" onChange={onFile} hidden />
        <input ref={galleryRef} type="file" accept="image/*" onChange={onFile} hidden />

        <header className="z-10 flex shrink-0 items-center justify-between gap-2 border-b border-white/8 bg-[#141414] px-4 pb-2 pt-[max(8px,env(safe-area-inset-top))]">
          <div className="min-w-0">
            <h2 id="camera-modal-heading" className="truncate text-base font-semibold tracking-tight">{review ? 'Xem lại ảnh' : 'Máy ảnh'}</h2>
            <p className="truncate text-xs text-neutral-400" aria-live="polite" data-testid="camera-resolution">{subtitle}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {live && torchAvailable && (
              <button type="button" onClick={toggleTorch} disabled={torchPending} aria-label={torchOn ? 'Tắt đèn trợ sáng' : 'Bật đèn trợ sáng'} aria-pressed={torchOn}
                className={iconButton + (torchOn ? ' bg-white text-black enabled:hover:bg-neutral-200' : '')}>
                {torchOn ? <Zap className="size-5" strokeWidth={1.8} /> : <ZapOff className="size-5" strokeWidth={1.8} />}
              </button>
            )}
            <button ref={closeRef} type="button" aria-label="Đóng camera" onClick={dismiss} className={iconButton}>
              <X className="size-6" strokeWidth={1.7} />
            </button>
          </div>
        </header>

        <div className="relative min-h-0 flex-1 overflow-hidden bg-[#080808]" data-testid="camera-viewfinder">
          {/* The video element stays mounted for asynchronous stream acquisition. */}
          <video ref={videoRef} autoPlay playsInline muted onLoadedMetadata={updateDimensions} onLoadedData={updateDimensions}
            onPlaying={updateDimensions} onResize={updateDimensions}
            aria-label="Hình ảnh trực tiếp từ máy ảnh"
            className={'absolute inset-0 size-full object-contain ' + (preview ? '' : 'invisible ') + (mirror ? '-scale-x-100' : '')} />

          {live && frameReady && (
            <>
              <div className="pointer-events-none absolute inset-0 grid place-items-center" aria-hidden="true">
                <div className="relative aspect-square" style={{ width: 'min(66%, 16rem, 43dvh)' }}>
                  <i className="absolute left-0 top-0 size-7 rounded-tl-lg border-l-2 border-t-2 border-white/75" />
                  <i className="absolute right-0 top-0 size-7 rounded-tr-lg border-r-2 border-t-2 border-white/75" />
                  <i className="absolute bottom-0 left-0 size-7 rounded-bl-lg border-b-2 border-l-2 border-white/75" />
                  <i className="absolute bottom-0 right-0 size-7 rounded-br-lg border-b-2 border-r-2 border-white/75" />
                </div>
              </div>
              <div className="pointer-events-none absolute inset-x-3 bottom-4 flex justify-center">
                <span className="rounded-full bg-black/55 px-3 py-1.5 text-center text-xs text-white/90">{notice || 'Giữ máy ổn định, lấy rõ phần lá'}</span>
              </div>
            </>
          )}

          {(phase === 'opening' || phase === 'processing' || (live && !frameReady)) && (
            <div className="absolute inset-0 grid place-items-center bg-black/70 text-center">
              <div role="status" className="flex flex-col items-center gap-3 px-6 text-sm text-neutral-300">
                <span className="size-8 animate-spin rounded-full border-2 border-white/20 border-t-white motion-reduce:animate-none" aria-hidden="true" />
                {phase === 'processing' ? 'Đang xử lý ảnh...' : 'Đang chờ máy ảnh...'}
              </div>
            </div>
          )}

          {review && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photo.image} alt="Ảnh xem trước" className="absolute inset-0 size-full object-contain" />
          )}

          {phase === 'unavailable' && (
            <div className="absolute inset-0 overflow-y-auto">
              <div className="mx-auto flex min-h-full max-w-sm flex-col items-center justify-center gap-3 p-5 text-center">
                <div className="grid size-12 place-items-center rounded-2xl border border-white/15 bg-white/5 text-neutral-300">
                  <Camera className="size-6" strokeWidth={1.5} />
                </div>
                <h3 className="text-lg font-semibold">Không mở được máy ảnh</h3>
                <p role="alert" className="text-sm leading-relaxed text-neutral-400">{error}</p>
                <button type="button" onClick={() => void startCamera(facing)} className={actionButton + ' mt-1 w-full border border-white/20 bg-white/5 hover:bg-white/10'}>
                  <RotateCcw className="size-4" aria-hidden="true" /> Thử lại
                </button>
                <button type="button" onClick={() => nativeRef.current?.click()} className={actionButton + ' w-full bg-white text-black hover:bg-neutral-200'}>
                  <Camera className="size-4" aria-hidden="true" /> Mở máy ảnh thiết bị
                </button>
                <button type="button" onClick={gallery} className={actionButton + ' w-full text-neutral-300 hover:bg-white/5'}>
                  <ImageIcon className="size-4" aria-hidden="true" /> Chọn ảnh từ thư viện
                </button>
              </div>
            </div>
          )}
        </div>

        <footer className="z-10 shrink-0 border-t border-white/8 bg-[#141414] px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          {review ? (
            <div className="mx-auto grid max-w-md grid-cols-2 gap-3">
              <button type="button" onClick={() => void startCamera(facing)} className={actionButton + ' border border-white/20 bg-white/5 hover:bg-white/10'}>
                <RotateCcw className="size-4" aria-hidden="true" /> Chụp lại
              </button>
              <button type="button" onClick={confirm} className={actionButton + ' bg-white text-black hover:bg-neutral-200'}>
                <Check className="size-4" aria-hidden="true" /> Dùng ảnh
              </button>
            </div>
          ) : phase === 'unavailable' ? (
            <p className="mx-auto py-1 text-center text-xs text-neutral-400">Bạn vẫn có thể gửi ảnh có sẵn.</p>
          ) : (
            <div className="mx-auto grid max-w-xs grid-cols-[1fr_auto_1fr] items-center gap-3">
              <button type="button" onClick={gallery} disabled={phase === 'processing'} className="flex min-h-[60px] min-w-11 flex-col items-center justify-center gap-1.5 rounded-xl px-2 text-neutral-300 hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-white disabled:opacity-35" aria-label="Chọn ảnh từ thư viện">
                <ImageIcon className="size-6" strokeWidth={1.6} />
                <span className="text-[11px]">Thư viện</span>
              </button>
              <button type="button" onClick={capture} disabled={!live || !frameReady} aria-label="Chụp ảnh"
                className="group grid size-[76px] shrink-0 place-items-center rounded-full border-2 border-white p-1.5 transition-opacity focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white enabled:active:scale-95 disabled:opacity-35">
                <span className="size-full rounded-full bg-white transition-colors group-hover:bg-neutral-200" />
              </button>
              <button type="button" onClick={() => void startCamera(facing === 'environment' ? 'user' : 'environment', true)} disabled={!live}
                aria-label="Đổi camera trước hoặc sau" className="flex min-h-[60px] min-w-11 flex-col items-center justify-center gap-1.5 rounded-xl px-2 text-neutral-300 hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-white disabled:opacity-35">
                <RefreshCw className="size-6" strokeWidth={1.6} />
                <span className="text-[11px]">Đổi camera</span>
              </button>
            </div>
          )}
        </footer>
      </div>
    </div>
  );
}
