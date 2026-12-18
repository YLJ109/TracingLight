export type CaptureDevices = MediaDevices & {
  setCaptureHandleConfig?: (config: {handle?: string; exposeOrigin?: boolean; permittedOrigins?: string[]}) => void;
};

export function singlePersonDetector() {
  return (window as Window & {
    FaceDetector?: new (options: { fastMode: boolean; maxDetectedFaces: number }) => {
      detect: (source: HTMLVideoElement) => Promise<unknown[]>;
    };
  }).FaceDetector;
}

// Only inspect the APIs. Access to the camera and tab is requested separately, after a click.
export function examDeviceSupport() {
  const devices: CaptureDevices | undefined = navigator.mediaDevices;
  return {
    secure: window.isSecureContext,
    camera: window.isSecureContext && typeof devices?.getUserMedia === 'function',
    detector: typeof singlePersonDetector() === 'function',
    share: window.isSecureContext && typeof devices?.getDisplayMedia === 'function' &&
      typeof devices.setCaptureHandleConfig === 'function' && typeof window.crypto?.randomUUID === 'function',
    fullscreen: document.fullscreenEnabled && typeof document.documentElement.requestFullscreen === 'function',
  };
}
